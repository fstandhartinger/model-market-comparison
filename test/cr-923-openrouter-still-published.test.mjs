// CR-923 (daily self-heal 2026-12-03). Two failures of the 2026-12-03 daily candidate:
//  1. OpenRouter withdrew google/gemini-2.5-flash from its model catalog on 2026-12-02, but its own benchmark runs
//     stay on openrouter.ai/benchmarks. Once the preceding dataset lost the offer, ingestion rejected the rows
//     ("no OpenRouter offer in the catalog"), and the retained 2026-09-16 states bridged them back onto
//     gemini-2.5-flash::non-reasoning as "no longer published" estimates — which they are not.
//  2. OpenRouter added ":tee" SKUs of existing models (z-ai/glm-5.3-flash:tee, deepseek/deepseek-v4.1-flash-1017:tee).
//     The GLM one lost its only offer because its id never matched the AA row's exact alias; the DeepSeek one
//     minted a separate "-tee" family. A ":tee" SKU is a serving tier of the same model, like ":free".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildOpenRouterBenchmarkObservations } from '../lib/openrouter-benchmark-scores.mjs';
import { buildState, datedEstimates } from '../lib/benchmark-history.mjs';

const VERSION = 'snapshot-2026-09-15';
const SOURCE = { url: 'https://openrouter.ai/benchmarks', retrieved_at: '2026-12-03T00:00:31.204Z', published_at: null,
  sha256: 'a'.repeat(64), file: 'data/raw/benchmarks/daily-evidence/x/y.gz' };
const offer = (slug) => ({ source: 'OpenRouter', platform: 'OpenRouter', or_model_id: slug, or_canonical_slug: `${slug}-20260101` });

test('CR-923: a still-published run without a catalog offer is rejected with its one-row locator, marked still published', () => {
  const models = [{ id: 'gem::non-reasoning', family_key: 'gem', variant: 'non-reasoning', benchmarks: {}, offers: [] },
    { id: 'solo::default', family_key: 'solo', variant: 'default', benchmarks: {}, offers: [offer('vendor/solo')] }];
  const row = { source: 'openrouter', model_permaslug: 'google/gem', display_name: 'Google: Gem', benchmark_type: 'gpqa_diamond',
    accuracy: 0.72, total_tasks: 198, avg_cost_per_task: 0.05, last_run_timestamp: '2026-09-01T00:00:00.000Z' };
  const result = buildOpenRouterBenchmarkObservations({ own_data: [row] }, models, SOURCE, VERSION, []);
  assert.deepEqual(result.observations, [], 'nothing is attached or published for a permaslug no catalog row can hold');
  assert.equal(result.rejected.length, 1);
  assert.match(result.rejected[0].reason, /no OpenRouter offer in the catalog/);
  assert.equal(result.rejected[0].still_published, true);
  assert.equal(result.rejected[0].locator, 'own_data row model_permaslug=google/gem, benchmark_type=gpqa_diamond');
  assert.equal(result.rejected[0].withheld, undefined, 'not a withheld (wrong-model) run');
});

test('CR-923: a still-published source row gets no "no longer published" estimate on its board or its cost twin', () => {
  const board = 'openrouter-gpqa-diamond::snapshot-2026-09-15', cost = 'openrouter-gpqa-diamond-cost::snapshot-2026-09-15';
  const entry = (id) => ({ id, family: id.split('::')[0], scoring: { unit: 'fraction', higher_better: true } });
  const registry = { entries: [entry(board), entry(cost)] };
  const locator = 'own_data row model_permaslug=google/gem, benchmark_type=gpqa_diamond';
  const retained = (benchmark_id, source_id, value, source_locator, model_id = null) => ({
    id: `${benchmark_id}|${source_id}`, benchmark_id, basis: 'measured', value,
    subject: { source_id, name: source_id, model_id, variant: model_id ? 'non-reasoning' : null, harness: null },
    source: { url: 'https://openrouter.ai/benchmarks', retrieved_at: '2026-09-15', locator: source_locator },
  });
  const anchors = (id, offset) => ['a', 'b', 'c', 'd'].map((n, i) => retained(id, n, 0.5 + i / 10 + offset, `own_data row model_permaslug=v/${n}, benchmark_type=gpqa_diamond`));
  const old = [...anchors(board, 0), ...anchors(cost, 0),
    retained(board, 'Google: Gem', 0.72, locator, 'gem::non-reasoning'), retained(cost, 'Google: Gem', 0.05, locator, 'gem::non-reasoning')];
  const states = [buildState(old, { state_id: 'S1', source: 'fixture', collected_at: '2026-09-16T00:00:00.000Z' })];
  const live = [...anchors(board, 0.01), ...anchors(cost, 0.01)];
  assert.equal(datedEstimates(live, registry, states).length, 2, 'without the signal both boards report it as no longer published');
  assert.deepEqual(datedEstimates(live, registry, states, [], [], [], [locator]), [], 'a still-published row is never "no longer published"');
  // Only the exact source row: another model's retained row on the same boards still becomes an estimate.
  assert.equal(datedEstimates(live, registry, states, [], [], [], ['own_data row model_permaslug=google/other, benchmark_type=gpqa_diamond']).length, 2);
  // A board-scoped (non OpenRouter-row) locator is not accepted as proof of publication.
  assert.equal(datedEstimates(live, registry, states, [], [], [], ['source row 9']).length, 2);
});

test('CR-923 live: an OpenRouter ":tee" SKU never mints its own catalog family', async () => {
  const ds = JSON.parse(await readFile(new URL('../data/dataset.json', import.meta.url), 'utf8'));
  for (const model of ds.models) {
    if (!model.offers.some((o) => /:tee$/i.test(o.or_model_id ?? ''))) continue;
    assert.ok(!/-tee$/i.test(model.family_key), `${model.id}: a TEE serving tier of an OpenRouter model is not a separate family`);
  }
});
