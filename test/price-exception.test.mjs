// Board question #131986, deputy answer #131989 (7 Dec 2026): Kimi K3.1 Pro may serve as the decision-#10945 second
// opinion (producer or fresh critic) when no other family is viable, capped at $1/M in, $9/M out, 10 calls and USD 1
// per day, USD 5 per month, price read at call time. Measured case: the 2026-12-07 00:41 run lost `or` because the
// fresh critic had to differ from z-ai and deepseek and nothing else was left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { reviewArtifact, sha256 } from '../ops/daily/gauntlet.mjs';
import {
  PRICE_EXCEPTION_LIMITS, admitPriceExceptionCall, ledgerTotals, priceExceptionDigestLine, reservePriceExceptionCall,
  selectPriceExceptionWorker, settlePriceExceptionCall, worstCaseUsd,
} from '../ops/rebuild-2026-09/bin/price-exception.mjs';

const dataset = { models: [
  { id: 'kimi-k3.1-pro::default', family_key: 'kimi-k3.1-pro', org: 'Moonshot AI', benchmarks: { epoch_eci: 160.92 } },
  { id: 'glm-5.3-flash::default', family_key: 'glm-5.3-flash', org: 'Z.ai', benchmarks: { epoch_eci: 153.1 } },
  { id: 'deepseek-v4.1-flash::default', family_key: 'deepseek-v4.1-flash', org: 'DeepSeek', benchmarks: { epoch_eci: 154.2 } },
] };
const kimi = (prompt = '0.000000253', completion = '0.0000081') => ({ id: 'moonshotai/kimi-k3.1-pro', supported_parameters: ['response_format'], pricing: { prompt, completion } });

test('selection: only the exact allowlisted SKU, at a live price within its caps, from an allowed family', () => {
  const chosen = selectPriceExceptionWorker([kimi()], dataset, { purpose: '10945', critic: true, producers: ['z-ai/glm-5.3-flash', 'deepseek/deepseek-v4.1-flash'] });
  assert.equal(chosen.id, 'moonshotai/kimi-k3.1-pro');
  assert.equal(chosen.family, 'moonshotai');
  assert.equal(chosen.epoch_eci, 160.92);
  assert.ok(Math.abs(chosen.output_per_1m - 8.1) < 1e-9);
  assert.match(chosen.price_exception.approval, /#131986/);
  assert.throws(() => selectPriceExceptionWorker([{ ...kimi(), id: 'moonshotai/kimi-k3.1-pro:batch' }], dataset, { purpose: '10945' }), /not in the live catalog/);
  assert.throws(() => selectPriceExceptionWorker([kimi('0.000000253', '0.0000091')], dataset, { purpose: '10945' }), /above its cap/);
  assert.throws(() => selectPriceExceptionWorker([kimi('0.0000011')], dataset, { purpose: '10945' }), /above its cap/);
  assert.throws(() => selectPriceExceptionWorker([kimi()], dataset, { purpose: '10945', critic: true, producers: ['moonshotai/kimi-k3'] }), /must be avoided/);
  assert.throws(() => selectPriceExceptionWorker([kimi()], dataset, { purpose: '10945', avoidFamilies: ['moonshotai'] }), /must be avoided/);
  assert.throws(() => selectPriceExceptionWorker([kimi()], dataset, { purpose: 'bulk' }), /unsupported purpose/);
  assert.throws(() => selectPriceExceptionWorker([kimi()], { models: [] }, { purpose: '10945' }), /Epoch ECI/);
});

test('ledger: 10 calls/day, USD 1/day and USD 5/month, a corrupt ledger refuses', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  const lines = (n, usd, at = '2026-12-07T01:00:00Z') => Array.from({ length: n }, (_, i) => JSON.stringify({ type: 'reserve', id: `r${at}${i}`, at, reserved_usd: usd })).join('\n');
  assert.equal(admitPriceExceptionCall(ledgerTotals(lines(9, 0.01), now), 0.05).ok, true);
  assert.match(admitPriceExceptionCall(ledgerTotals(lines(10, 0.01), now), 0.05).reason, /daily call cap 10/);
  assert.match(admitPriceExceptionCall(ledgerTotals(lines(3, 0.32), now), 0.05).reason, /daily cap USD 1/);
  // Earlier days of the same month count toward the month only.
  const month = lines(9, 0.55, '2026-12-03T01:00:00Z');
  assert.equal(ledgerTotals(month, now).calls_today, 0);
  assert.match(admitPriceExceptionCall(ledgerTotals(month, now), 0.06).reason, /monthly cap USD 5/);
  assert.equal(ledgerTotals(lines(9, 0.55, '2026-11-30T23:00:00Z'), now).usd_month, 0, 'a new month starts at zero');
  // A settlement replaces the reservation's worst case with the actual charge.
  const settled = ledgerTotals([lines(1, 0.3), JSON.stringify({ type: 'settle', id: 'r2026-12-07T01:00:00Z0', at: '2026-12-07T01:01:00Z', actual_usd: 0.04 })].join('\n'), now);
  assert.ok(Math.abs(settled.usd_today - 0.04) < 1e-12);
  assert.throws(() => ledgerTotals('{not json', now));
  assert.throws(() => ledgerTotals(JSON.stringify({ type: 'reserve', id: 'x', at: '2026-12-07T01:00:00Z', reserved_usd: -1 }), now), /malformed/);
  assert.equal(admitPriceExceptionCall(ledgerTotals('', now), 0).ok, false, 'a zero bound is not a bound');
  assert.deepEqual(PRICE_EXCEPTION_LIMITS, { callsPerDay: 10, usdPerDay: 1, usdPerMonth: 5 });
  // 256 KiB packet, 32k completion tokens at 0.253/8.10: bounded well under the daily cap.
  const bound = worstCaseUsd({ inputBytes: 262_144, maxTokens: 32_768, inputPer1m: 0.253, outputPer1m: 8.1 });
  assert.ok(bound > 0.29 && bound < 0.31, String(bound));
});

test('reserve/settle on disk: the eleventh call of a day is refused and the digest names the month', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-price-exception-'));
  try {
    const path = join(dir, 'nested', 'ledger.jsonl');
    const now = () => new Date('2026-12-07T10:00:00Z');
    assert.equal(await priceExceptionDigestLine({ path, now: now() }), null, 'no line in a month without calls');
    for (let i = 0; i < 10; i++) {
      const { id } = await reservePriceExceptionCall(path, { model: 'moonshotai/kimi-k3.1-pro', purpose: '10945', reserveUsd: 0.2, now });
      await settlePriceExceptionCall(path, id, 0.05, { now });
    }
    await assert.rejects(reservePriceExceptionCall(path, { model: 'moonshotai/kimi-k3.1-pro', purpose: '10945', reserveUsd: 0.01, now }), /daily call cap 10/);
    const line = await priceExceptionDigestLine({ path, now: now() });
    assert.match(line, /#131986/);
    assert.match(line, /\$0\.5000 in 2026-12 over 10 call/);
    await writeFile(path, 'garbage\n');
    await assert.rejects(reservePriceExceptionCall(path, { model: 'moonshotai/kimi-k3.1-pro', purpose: '10945', reserveUsd: 0.01, now }));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// Gauntlet: the 7 Dec shape. GLM flags alone under a clean DeepSeek critic; DeepSeek gives the second opinion; the
// fresh critic can only be the price-exception model.
const rows = [{ id: 'or', value: 465 }];
const sources = [{ url: 'https://example.test/primary', sha256: sha256('or = 465'), fetched_at: '2026-12-07', locator: 'or', content: 'or = 465' }];
const qualification = (model) => model === 'moonshotai/kimi-k3.1-pro'
  ? { id: model, epoch_eci: 160.92, input_per_1m: 0.253, output_per_1m: 8.1, price_exception: { approval: 'board #131986', purpose: '10945' } }
  : { id: model, epoch_eci: 155, input_per_1m: 0.1, output_per_1m: 0.5 };
function scriptedRunner(script, calls) {
  let producerCall = 0, criticCall = 0;
  return async (args) => {
    calls.push(args);
    const out = args[args.indexOf('--out') + 1];
    const packet = await readFile(args[args.indexOf('--file') + 1], 'utf8');
    let model, object;
    if (args.includes('--critic')) {
      model = script.critics[criticCall++];
      object = { artifact_id: packet.match(/ARTIFACT_ID: (.*)/)[1], artifact_sha256: packet.match(/ARTIFACT_SHA256: (.*)/)[1],
        round: Number(packet.match(/ROUND: (\d+)/)[1]), verdict: 'pass', coverage_checked: ['or', 'c1'], errors_found: 0, findings: [], fixed: [], uncertainties: [], missing_evidence: [] };
    } else {
      const p = script.producers[producerCall++];
      model = p.model;
      object = { rows: [{ id: 'or', status: p.flag ? 'mismatch' : 'match', note: p.flag ? 'discount:0 missing (false claim)' : 'every compared field matches' }] };
    }
    const body = JSON.stringify(object) + '\n';
    await writeFile(out, body);
    await writeFile(out + '.meta.json', JSON.stringify({ actual_model: model, output_sha256: sha256(body), qualification: qualification(model) }));
  };
}

test('gauntlet: only the second-opinion calls carry --price-exception, and the exception receipt is accepted there', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-price-exception-gauntlet-'));
  try {
    const calls = [];
    const runner = scriptedRunner({ producers: [{ model: 'z-ai/glm-5.3-flash', flag: true }, { model: 'deepseek/deepseek-v4.1-flash', flag: false }],
      critics: ['deepseek/deepseek-v4.1-flash', 'moonshotai/kimi-k3.1-pro'] }, calls);
    const result = await reviewArtifact({ runDir: dir, artifactId: 'live-contract-or', rows, sources, criteria: ['c1'], runner, secondOpinion: true });
    assert.equal(result.accepted, true, result.errors.join('; '));
    assert.equal(calls.length, 4);
    const marked = calls.map((a) => a.includes('--price-exception') ? a[a.indexOf('--price-exception') + 1] : null);
    assert.deepEqual(marked, [null, null, '10945', '10945'], 'round 1 never, both second-opinion calls yes');
    assert.equal(result.second_opinion.second_critic, 'moonshotai/kimi-k3.1-pro');
    assert.match(result.second_opinion.outcome, /^accepted/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('gauntlet: an above-cap receipt outside a second opinion is still refused', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-price-exception-refused-'));
  try {
    const calls = [];
    const runner = scriptedRunner({ producers: [{ model: 'z-ai/glm-5.3-flash', flag: false }], critics: ['moonshotai/kimi-k3.1-pro'] }, calls);
    const result = await reviewArtifact({ runDir: dir, artifactId: 'plain', rows, sources, criteria: ['c1'], runner, secondOpinion: true });
    assert.equal(result.accepted, false);
    assert.match(result.errors.join(' '), /not qualified for unattended data work/);
    assert.equal(calls.length, 2, 'refusal is terminal, no retry');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// The real CLI, with synthetic HTTP: no network, no credentials.
const mock = `
import { createRequire, syncBuiltinESMExports } from 'node:module';
const require = createRequire(import.meta.url), fs = require('node:fs/promises'), originalRead = fs.readFile;
fs.readFile = async (path, ...rest) => String(path).endsWith('/data/dataset.json') ? ${JSON.stringify(JSON.stringify(dataset))} : originalRead(path, ...rest);
syncBuiltinESMExports();
const log = (entry) => require('node:fs').appendFileSync(process.env.MOCK_LOG, JSON.stringify(entry) + '\\n');
globalThis.fetch = async (url, options) => {
  if (String(url).endsWith('/models')) {
    log({ catalog: true });
    return Response.json({ data: [
      { id: 'z-ai/glm-5.3-flash', supported_parameters: ['response_format'], pricing: { prompt: '0.0000001', completion: '0.00000033' } },
      { id: 'deepseek/deepseek-v4.1-flash', supported_parameters: ['response_format'], pricing: { prompt: '0.00000014', completion: '0.00000028' } },
      { id: 'moonshotai/kimi-k3.1-pro', supported_parameters: ['response_format'], pricing: { prompt: '0.000000253', completion: '0.0000081' } },
      { id: 'moonshotai/kimi-k3.1-pro:batch', supported_parameters: ['response_format'], pricing: { prompt: '0.000000372', completion: '0.000005583' } },
    ] });
  }
  const request = JSON.parse(options.body);
  log({ model: request.model, max_price: request.provider?.max_price });
  if (process.env.WORKER_CASE === 'http402') return new Response(JSON.stringify({ error: { message: 'insufficient credits' } }), { status: 402 });
  return Response.json({ model: request.model, usage: { prompt_tokens: 15000, completion_tokens: 4000, cost: 0.0362 },
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ verdict: 'pass' }) } }] });
};
`;

test('worker CLI: the exception is a fallback only, reads a fresh price, records the spend and stops at the cap', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-price-exception-cli-'));
  try {
    const hook = join(dir, 'mock.mjs'), out = join(dir, 'review.json'), packet = join(dir, 'packet.md');
    const ledger = join(dir, 'ledger.jsonl'), mockLog = join(dir, 'mock.jsonl'), cache = join(dir, 'catalog-cache.json');
    await writeFile(hook, mock);
    await writeFile(packet, 'synthetic packet\n');
    // A run cache whose (stale) Kimi price is above the cap: the exception must not trust it.
    await writeFile(cache, JSON.stringify({ fetched_at: new Date().toISOString(), data: [
      { id: 'z-ai/glm-5.3-flash', supported_parameters: ['response_format'], pricing: { prompt: '0.0000001', completion: '0.00000033' } },
      { id: 'deepseek/deepseek-v4.1-flash', supported_parameters: ['response_format'], pricing: { prompt: '0.00000014', completion: '0.00000028' } },
      { id: 'moonshotai/kimi-k3.1-pro', supported_parameters: ['response_format'], pricing: { prompt: '0.000000253', completion: '0.00002' } },
    ] }));
    const base = ['--import', hook, 'ops/rebuild-2026-09/bin/worker-runner.mjs', '--critic', '--json', '--producer', 'z-ai/glm-5.3-flash,deepseek/deepseek-v4.1-flash', '--file', packet, '--out', out];
    const env = (extra = {}) => ({ ...process.env, BH_STATE: dir, OPEN_ROUTER_API_KEY: 'synthetic-test-key', BH_PRICE_EXCEPTION_LEDGER: ledger, MOCK_LOG: mockLog, BH_WORKER_CATALOG_CACHE: cache, BH_WORKER_MAX_PRICE_PER_1M: '4', BH_WORKER_FREE_ROUTER: '', ...extra });
    const run = (args, extra) => spawnSync(process.execPath, [...base, ...args, 'Review the packet.'], { encoding: 'utf8', timeout: 20000, env: env(extra) });

    const plain = run([]);
    assert.equal(plain.status, 1);
    assert.match(plain.stderr, /No supported viable worker model found/, 'without the flag nothing changes');

    const ok = run(['--price-exception', '10945']);
    assert.equal(ok.status, 0, ok.stderr);
    const meta = JSON.parse(await readFile(out + '.meta.json', 'utf8'));
    assert.equal(meta.actual_model, 'moonshotai/kimi-k3.1-pro');
    assert.equal(meta.price_exception.purpose, '10945');
    assert.equal(meta.price_exception.settled_usd, 0.0362);
    assert.equal(meta.price_exception_catalog.source, 'fetched', 'price read from a fresh catalog, not the run cache');
    assert.ok(Math.abs(meta.qualification.output_per_1m - 8.1) < 1e-9);
    const sent = (await readFile(mockLog, 'utf8')).trim().split('\n').map(JSON.parse).filter((e) => e.model);
    assert.deepEqual(sent.at(-1), { model: 'moonshotai/kimi-k3.1-pro', max_price: { prompt: 1, completion: 9 } });
    const totals = ledgerTotals(await readFile(ledger, 'utf8'));
    assert.equal(totals.calls_today, 1);
    assert.equal(totals.usd_today, 0.0362);

    // An error status bills nothing: the reservation is released.
    assert.equal(run(['--price-exception', '10945'], { WORKER_CASE: 'http402' }).status, 1);
    assert.equal(ledgerTotals(await readFile(ledger, 'utf8')).usd_today, 0.0362);

    // Fill the day to 10 calls: the next call is refused before any completion request.
    const at = new Date().toISOString();
    for (let i = 0; i < 8; i++) await writeFile(ledger, JSON.stringify({ type: 'reserve', id: `fill${i}`, at, reserved_usd: 0.01 }) + '\n', { flag: 'a' });
    const before = sent.length;
    const refused = run(['--price-exception', '10945']);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /price exception refused: daily call cap 10/);
    const after = (await readFile(mockLog, 'utf8')).trim().split('\n').map(JSON.parse).filter((e) => e.model);
    assert.equal(after.length, before + 1, 'only the 402 call was sent after the success; the refused call sent nothing');

    assert.equal(run(['--price-exception', 'bulk']).status, 1);
    assert.match(run(['--price-exception', '10945', '--model', 'moonshotai/kimi-k3.1-pro']).stderr, /cannot combine/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
