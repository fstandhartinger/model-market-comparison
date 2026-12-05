import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseOpenRouterPage, parseOpenRouterCache } from '../lib/openrouter-efficiency.mjs';
import { verifyOrEfficiency } from '../ops/daily/review-live.mjs';

const RUN_START = '2026-12-05T00:00:00Z';
const OBSERVED = '2026-12-05T00:01:00Z';

async function scene(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cr-944-cache-evidence-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const beforeDir = join(dir, 'before');
  await mkdir(beforeDir);
  await writeFile(join(beforeDir, 'openrouter-efficiency.json'), JSON.stringify({ models: {} }));
  const id = 'lab/model';
  const window = { start_date: '2026-12-03', end_date: '2026-12-04' };
  const query = (name, data) => ({ queryKey: ['model-page', name, { permaslug: 'lab/model-20261201', variant: 'standard' }], state: { status: 'success', data } });
  const payload = [query('providerTableEndpointStats', [{
    id: 'endpoint-1', provider_name: 'Provider', provider_slug: 'provider/eu',
    model_variant_slug: id, model_variant_permaslug: 'lab/model-20261201', variant: 'standard',
    pricing: { input_cache_read: '0.0000002' }, stats: { endpoint_id: 'endpoint-1' },
  }]), query('appStats', { model_chart: null })];
  const html = `<script>self.__next_f.push(${JSON.stringify([1, `a:${JSON.stringify(payload)}\n`])})</script>`;
  const receipt = (url, body) => ({ url, body, fetched_at: OBSERVED, sha256: createHash('sha256').update(body).digest('hex') });
  const page = receipt(`https://openrouter.ai/${id}`, html);
  const summary = { endpointId: 'endpoint-1', providerName: 'Provider', providerSlug: 'provider', cacheHitRate: 0, totalTokens: 10 };
  const cacheReceipt = receipt('https://openrouter.ai/api/effective-pricing', JSON.stringify({ data: {
    providerSummaries: [{ ...summary, unrelatedField: 'not evidence' }],
    endpointProviderSlugs: { 'endpoint-1': 'provider' }, inputChartData: [], outputChartData: [],
  } }));
  const parsed = parseOpenRouterPage(html, { or_model_id: id, ...window });
  const { joined, ...cache } = parseOpenRouterCache(JSON.parse(cacheReceipt.body), parsed.endpoints);
  const staged = {
    models: { [id]: { ...parsed, window, response_sha256: page.sha256, endpoints: joined,
      cache_attempt: { status: 'available', url: cacheReceipt.url },
      cache: { ...cache, response_sha256: cacheReceipt.sha256, provenance: {
        url: cacheReceipt.url, basis: 'measured', source: 'OpenRouter effective pricing statistics',
      } },
    } },
    attempts: { [id]: { http_status: 200, status: 'available', collected_at: OBSERVED } },
    coverage: { retained_model_pages: 1, pages_succeeded_this_run: 1 },
  };
  const src = { beforeDir, requireGet(url) {
    const r = [page, cacheReceipt].find((r) => r.url === url);
    assert.ok(r, `unexpected source ${url}`);
    return r;
  } };
  const save = () => writeFile(join(dir, 'openrouter-efficiency.json'), JSON.stringify(staged));
  await save();
  return { dir, src, staged, save, summary, cacheReceipt };
}

test('CR-944: fresh cache review emits the exact named primary fields, including a zero hit rate', async (t) => {
  const { dir, src, summary, cacheReceipt } = await scene(t);
  const rows = new Map();
  const result = await verifyOrEfficiency(dir, src, RUN_START, rows);
  assert.equal(result.or_efficiency.pages_verified, 1);
  const evidence = rows.get('or_efficiency');
  assert.equal(evidence.length, 1);
  assert.deepEqual(evidence[0].extract.cache_provider_summaries, [summary]);
  assert.equal(evidence[0].extract.cache_source.sha256, cacheReceipt.sha256);
  assert.equal(evidence[0].staged.endpoints[0].cache_hit_rate, 0);
});

test('CR-944: fresh cache review still rejects a staged rate that differs from captured evidence', async (t) => {
  const { dir, src, staged, save } = await scene(t);
  staged.models['lab/model'].endpoints[0].cache_hit_rate = 0.9;
  await save();
  await assert.rejects(verifyOrEfficiency(dir, src, RUN_START, new Map()), /endpoints\+cache.*mismatch/);
});
