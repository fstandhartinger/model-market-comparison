#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { verifyScoreEvidence } from '../lib/benchmark-score-evidence.mjs';
import { buildBenchmarkResults, reconcileScoreModelIds, restoreReviewedMeasuredJoins } from '../lib/benchmark-scores.mjs';
import { buildHeadlineObservations } from '../lib/headline-history.mjs';
import { readHistory } from './build-benchmark-history.mjs';
const read = async (file) => JSON.parse(await readFile(file, 'utf8'));
const sha256 = async (file) => createHash('sha256').update(await readFile(file)).digest('hex');
const registry = await read('data/raw/benchmarks/registry.json');
const snapshot = await read('data/raw/benchmarks/scores.json');
const approvals = await read('data/raw/benchmarks/score-approvals.json');
const checked = await verifyScoreEvidence(snapshot, registry, { approvals });
const dataset = await read('data/dataset.json');
// CR-933: no legacy AA input. The Agentic Index joins through the reviewed relay map, retained Agentic rows are
// re-keyed to their relay measurement key, and the comparison uses the same public projection the builder writes.
const { agenticAttachmentFromIdentity } = await import('../lib/aa-agentic-index.mjs');
const { rekeyRetainedAgenticRows } = await import('../lib/benchmark-history.mjs');
const { retireLegacyAaFields } = await import('../lib/retired-aa-fields.mjs');
const aaAgentic = await agenticAttachmentFromIdentity({ rawDir: 'data/raw', modelRows: dataset.models });
const retainedHistory = await readHistory();
const history = { ...retainedHistory, states: rekeyRetainedAgenticRows(retainedHistory.states, aaAgentic.nameToKey) };
const designarena = await read('data/raw/designarena.json');
const epochEci = await read('data/raw/epoch-eci.json');
const lock = await read('data/raw/benchmarks/ingestion-lock.json');
const headlineObservations = buildHeadlineObservations({
  designarena: { ...designarena, sha256: await sha256('data/raw/designarena.json') },
  epochEci,
  modelRows: dataset.models,
  agentic: { ...aaAgentic, source_file: lock.openrouter_aa_relay.source_file },
});
// CR-64: the per-benchmark kind map is copied from the taxonomy by build-dataset, not derived from scores; check it on its own.
// CR-65.7: likewise the judged-benchmark list, copied from data/benchmark-caveats.json.
const { benchmark_kinds: kinds, judged_benchmarks: judged, ...builtResults } = dataset.benchmark_results;
// CR-933: both lists pass through the public projection, which leaves out the retired AA headline identities.
const expectedLists = retireLegacyAaFields({ benchmark_results: {
  benchmark_kinds: (await read('data/benchmark-taxonomy.json')).benchmark_kinds,
  judged_benchmarks: Object.keys((await read('data/benchmark-caveats.json')).judged).sort(),
} }).benchmark_results;
if (!isDeepStrictEqual(kinds, expectedLists.benchmark_kinds)) throw new Error('Dataset benchmark kinds differ from the taxonomy; run data:build');
if (!isDeepStrictEqual(judged, expectedLists.judged_benchmarks)) throw new Error('Dataset judged benchmarks differ from benchmark-caveats.json; run data:build');
const joinedSnapshot = restoreReviewedMeasuredJoins(snapshot, dataset.models, await read('data/raw/benchmarks/identity-map.json'));
const rebuilt = buildBenchmarkResults(reconcileScoreModelIds(joinedSnapshot, dataset.models).snapshot, registry, dataset.models, history.states.length ? history : null, headlineObservations);
const { benchmark_kinds: _kinds, judged_benchmarks: _judged, ...publicRebuilt } = retireLegacyAaFields({ benchmark_results: rebuilt }).benchmark_results;
if (!isDeepStrictEqual(publicRebuilt, builtResults)) throw new Error('Built benchmark data differs from validated scores; run data:build');
console.log('Benchmark source/build guard:', checked);
