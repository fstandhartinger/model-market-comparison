import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { COMPOSITE_DEFINITION } from '../lib/composite.mjs';
import { publicDataset, publicModel, retireLegacyAaFields } from '../lib/retired-aa-fields.mjs';

test('retireLegacyAaFields removes legacy AA data recursively and preserves independent benchmarks', () => {
  const input = {
    models: [{
      id: 'model-a', aa_model_id: 'internal-uuid', aa_metadata: { context_window_tokens: 1000 }, open_weights: true, deprecated: true,
      release_date: '2026-10-27',
      aa_speed: { output_tps: 10 },
      benchmarks: { aa_intelligence_index: 44, aa_coding_index: 33, aa_coding_agent_index: 70, aa_agentic_index: 80 },
      token_efficiency: { aa: { status: 'available', ratio: 20 }, openrouter: { ratio: 10 },
        attempts: [{ source: 'artificialanalysis.ai' }, { source: 'OpenRouter' }] },
    }, { id: 'vendor-model', release_date: '2026-11-03' }],
    sources: { artificialanalysis: '2026-11-04', openrouter_aa_relay: '2026-11-04' },
    source_status: { composite: { version: 'composite-v2-epoch-eci-aa5', collected_at: '2026-12-01', note: 'AA Intelligence slot' } },
    benchmark_results: {
      observations: [
        { id: 'legacy-observation', benchmark_id: 'aa-intelligence-index::snapshot', value: 44 },
        { id: 'retained-observation', benchmark_id: 'aa_agentic_index::snapshot-2026-11-04', value: 80 },
      ],
      historical: { estimates: [
        { id: 'legacy-estimate', benchmark_id: 'aa-coding-index::snapshot', value: 33 },
        { id: 'retained-estimate', benchmark_id: 'aa-agentic-index::snapshot', value: 80 },
      ], states: [{ benchmark_ids: ['aa-intelligence-index::snapshot', 'aa-coding-index::snapshot', 'aa-intelligence-index-cost::4.3.2'] }] },
      benchmark_kinds: { aa_intelligence_index: 'capability', aa_agentic_index: 'capability' },
      registry: [{ id: 'aa-intelligence-index::snapshot' }, { id: 'aa-coding-agent-index::1.4' }],
      coverage: { by_family: { aa_coding_index: { n: 1 }, retained: { n: 2 } } },
    },
  };

  const result = retireLegacyAaFields(input);
  assert.equal(result.models[0].aa_metadata, undefined);
  assert.equal(result.models[0].aa_speed, undefined);
  assert.equal(result.models[0].open_weights, undefined);
  assert.equal(result.models[0].deprecated, undefined);
  assert.equal(result.models[0].release_date, null);
  assert.equal(result.models[1].release_date, '2026-11-03');
  assert.equal(result.models[0].benchmarks.aa_intelligence_index, undefined);
  assert.equal(result.models[0].benchmarks.aa_coding_index, undefined);
  assert.equal(result.models[0].benchmarks.aa_coding_agent_index, 70);
  assert.equal(result.models[0].benchmarks.aa_agentic_index, 80);
  assert.equal(result.models[0].token_efficiency.aa, undefined);
  assert.deepEqual(result.models[0].token_efficiency.attempts.map((row) => row.source), ['OpenRouter']);
  assert.equal(result.models[0].aa_model_id, 'internal-uuid');
  assert.deepEqual(result.benchmark_results.observations.map((row) => row.id), ['retained-observation']);
  assert.deepEqual(result.benchmark_results.historical.estimates.map((row) => row.id), ['retained-estimate']);
  assert.deepEqual(result.benchmark_results.historical.states[0].benchmark_ids, ['aa-intelligence-index-cost::4.3.2'], 'independent cost-board IDs remain distinct from the retired index rows');
  assert.deepEqual(result.benchmark_results.benchmark_kinds, { aa_agentic_index: 'capability' });
  assert.deepEqual(result.benchmark_results.registry.map((row) => row.id), ['aa-coding-agent-index::1.4']);
  assert.deepEqual(result.benchmark_results.coverage.by_family, { retained: { n: 2 } });
  assert.equal(result.source_status.composite.version, COMPOSITE_DEFINITION.version);
  assert.equal(result.source_status.composite.collected_at, '2026-12-01');
  assert.doesNotMatch(result.source_status.composite.note, /AA Intelligence/);
  assert.equal(input.models[0].aa_metadata.context_window_tokens, 1000, 'input remains unchanged');
  assert.equal(input.models[0].release_date, '2026-10-27');

  const exported = publicDataset(result);
  assert.equal(exported.models[0].aa_model_id, undefined);
  assert.equal(exported.models[0].open_weights, undefined);
  assert.equal(exported.models[0].deprecated, undefined);
  assert.equal(exported.models[0].aa_metadata, undefined);
  assert.equal(exported.models[0].benchmarks.aa_intelligence_index, undefined);
  assert.equal(exported.models[0].token_efficiency.aa, undefined);
  assert.equal(result.models[0].aa_model_id, 'internal-uuid', 'internal historical crosswalk remains available');
  assert.equal(publicModel(result.models[0]).aa_model_id, undefined, 'single-model API export strips the internal crosswalk');
  assert.equal(publicModel({ id: 'model-b', open_weights: true, deprecated: true }).open_weights, undefined);
  assert.equal(publicModel({ id: 'model-b', open_weights: true, deprecated: true }).deprecated, undefined);
});

test('public serializer removes retired AA fields and IDs from the current dataset', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/dataset.json', import.meta.url), 'utf8'));
  const internal = retireLegacyAaFields(raw);
  const exported = publicDataset(internal);
  const retiredModelKeys = ['aa_metadata', 'aa_intelligence', 'aa_reference_price', 'aa_speed', 'open_weights', 'deprecated'];
  const retiredBenchmarks = ['aa_intelligence_index', 'aa_coding_index', 'aa_math_index', 'aa_livecodebench', 'aa_scicode',
    'aa_terminalbench_hard', 'aa_tau2', 'aa_gpqa', 'aa_mmlu_pro', 'aa_terminalbench_v2_1', 'aa_hle', 'aa_lcr', 'aa_tau_banking'];
  for (const [index, model] of exported.models.entries()) {
    for (const key of retiredModelKeys) assert.equal(Object.hasOwn(model, key), false, `${model.id}.${key}`);
    for (const key of retiredBenchmarks) assert.equal(Object.hasOwn(model.benchmarks || {}, key), false, `${model.id}.benchmarks.${key}`);
    assert.equal(model.token_efficiency?.aa, undefined, `${model.id}.token_efficiency.aa`);
    assert.equal(Object.hasOwn(model, 'aa_model_id'), false, `${model.id}.aa_model_id`);
    const sourceRow = raw.models[index];
    assert.equal(model.release_date, sourceRow.aa_model_id ? null : sourceRow.release_date, `${model.id}.release_date`);
  }
  for (const source of ['artificialanalysis', 'artificialanalysis_v4', 'aa_efficiency', 'aa_efficiency_v4']) {
    assert.equal(Object.hasOwn(exported.sources || {}, source), false, `sources.${source}`);
  }
  const legacyId = /^(?:aa[-_]intelligence[-_]index(?:[-_]v5)?(?:::|$)|aa[-_]coding[-_]index(?:::|$))/;
  const ids = [];
  const walk = (value, path = '$') => {
    if (typeof value === 'string') { if (legacyId.test(value)) ids.push(`${path}=${value}`); return; }
    if (Array.isArray(value)) return value.forEach((item, index) => walk(item, `${path}[${index}]`));
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
  };
  walk(exported.benchmark_results);
  assert.deepEqual(ids, []);
  // CR-933: the build now writes the projection itself, so the committed dataset is already public and idempotent.
  assert.equal(raw.models.some((model) => Object.hasOwn(model, 'aa_model_id')), false, 'committed dataset carries no legacy AA crosswalk');
  assert.deepEqual(exported, raw, 'the committed dataset equals its own public projection');
});
