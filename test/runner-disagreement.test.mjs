import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LARGE_DISAGREEMENT_POINTS, MIN_SHARED_COHORT, RUNNER_PAIR_TABLE, runnerDisagreements } from '../lib/runner-disagreement.mjs';
import { buildBenchmarkView } from '../lib/benchmark-view.mjs';
import { scoreBenchmaxxing } from '../lib/benchmax.mjs';

// CR-68.5 (Florian 2026-09-17): same benchmark, two runners — a large disagreement is its own evidence
// line; versions that differ are never paired.

const view = buildBenchmarkView(JSON.parse(readFileSync(new URL('../data/dataset.json', import.meta.url), 'utf8')));
const registry = new Map(JSON.parse(readFileSync(new URL('../data/dataset.json', import.meta.url), 'utf8'))
  .benchmark_results.registry.map((e) => [e.id, e]));

test('every reviewed runner group names boards that exist and states its version equality', () => {
  assert.ok(RUNNER_PAIR_TABLE.groups.length >= 2);
  for (const group of RUNNER_PAIR_TABLE.groups) {
    assert.ok(group.runners.length >= 2, `${group.id} needs two runners`);
    assert.ok(group.version_equality.length >= 60, `${group.id} states why the versions are equal`);
    assert.match(group.reviewed_at, /^\d{4}-\d{2}-\d{2}$/);
    const runnerNames = new Set();
    for (const r of group.runners) {
      // The board id is either an exact registry id or the family of a re-dated snapshot board; either
      // way it must resolve to exactly one benchmark version, or the pairing would mix versions.
      const matches = [...registry.keys()].filter((id) => id === r.benchmark_id || id.startsWith(`${r.benchmark_id}::`));
      assert.equal(matches.length, 1, `${r.benchmark_id} resolves to exactly one registry version (got ${matches.join(', ')})`);
      assert.ok(r.runner && r.harness, `${r.benchmark_id} names its runner and harness`);
      assert.ok(!runnerNames.has(r.runner), `${group.id} lists each runner once`);
      runnerNames.add(r.runner);
    }
  }
});

test('the refusals are recorded with a reason, and no refused board pair is also a reviewed pair', () => {
  assert.ok(RUNNER_PAIR_TABLE.not_paired.length >= 5);
  const paired = new Set();
  for (const group of RUNNER_PAIR_TABLE.groups) for (const a of group.runners) for (const b of group.runners)
    if (a !== b) paired.add([a.benchmark_id, b.benchmark_id].sort().join('|'));
  for (const entry of RUNNER_PAIR_TABLE.not_paired) {
    assert.ok(entry.reason.length >= 40, `${entry.boards.join(' vs ')} states its reason`);
    assert.ok(!paired.has([...entry.boards].sort().join('|')), `${entry.boards.join(' vs ')} is refused, so it must not also be paired`);
  }
  // The two Terminal-Bench versions are the case the change request calls out by name.
  assert.ok(RUNNER_PAIR_TABLE.not_paired.some((e) => e.boards.includes('aa-terminal-bench::2.1') && e.boards.includes('aa-terminal-bench::4.0')
    && /version/i.test(e.reason)), 'Terminal-Bench 2.1 vs 4.0 is refused as a version difference');
});

test('both ranks are taken inside the shared cohort, and the gap is their difference', () => {
  // N321 (2 Jan 2027): check the shared-cohort rank-difference invariant across every live model
  // that appears on a reviewed runner pair instead of pinning one live model id.
  const compared = view.models.map((m) => ({ id: m.id, rows: runnerDisagreements(view, m.id) })).filter((x) => x.rows.length >= 1);
  assert.ok(compared.length >= 5, `expected live models on reviewed runner pairs, got ${compared.length}`);
  for (const { id, rows } of compared) {
    for (const d of rows) {
      assert.ok(d.sharedCohort >= MIN_SHARED_COHORT, `${id}/${d.id}: shared cohort ${d.sharedCohort}`);
      assert.ok(d.a.percentile >= 0 && d.a.percentile <= 100 && d.b.percentile >= 0 && d.b.percentile <= 100);
      assert.ok(Math.abs(d.gap - (d.a.percentile - d.b.percentile)) < 1e-9, `${id}/${d.id}: the gap is the rank difference`);
      assert.equal(d.large, Math.abs(d.gap) >= LARGE_DISAGREEMENT_POINTS);
      assert.notEqual(d.a.benchmarkId, d.b.benchmarkId, 'a pair is two different boards');
      assert.ok(d.a.runner !== d.b.runner, 'a pair is two different runners');
    }
    // Sorted worst first, so the evidence line leads with the biggest disagreement.
    for (let i = 1; i < rows.length; i += 1) assert.ok(Math.abs(rows[i - 1].gap) >= Math.abs(rows[i].gap));
  }
});

test('a large runner disagreement on a reviewed pair is flagged as large on a synthetic fixture', () => {
  const group = RUNNER_PAIR_TABLE.groups.find((g) => g.id === 'terminal-bench-2.1');
  assert.ok(group && group.runners.length >= 2);
  const peers = Array.from({ length: MIN_SHARED_COHORT + 4 }, (_, i) => `peer-${i}::max`);
  const mkScores = (targetVal) => [
    ...peers.map((modelId, i) => ({ modelId, value: 10 + i * 3, basis: 'measured', lowSample: false })),
    { modelId: 'target::max', value: targetVal, basis: 'measured', lowSample: false },
  ];
  const synthView = {
    models: [...peers, 'target::max'].map((id) => ({ id, family: id.split('::')[0] })),
    axes: [
      { id: 'a', benchmarkId: group.runners[0].benchmark_id, name: 'A', higherBetter: true, scores: mkScores(95) },
      { id: 'b', benchmarkId: group.runners[1].benchmark_id, name: 'B', higherBetter: true, scores: mkScores(5) },
    ],
  };
  const [tb] = runnerDisagreements(synthView, 'target::max');
  assert.ok(tb && tb.id === 'terminal-bench-2.1');
  assert.equal(tb.a.runner, group.runners[0].runner);
  assert.equal(tb.b.runner, group.runners[1].runner);
  assert.ok(tb.gap > LARGE_DISAGREEMENT_POINTS && tb.large, `expected large positive gap, got ${tb.gap}`);
});

test('a model measured on only one side of a pair produces no comparison', () => {
  // Percentiles are never filled in for a board the model was not run on.
  const onlyOne = view.models.map((m) => m.id).find((id) => {
    const rows = runnerDisagreements(view, id);
    return rows.length === 0;
  });
  assert.ok(onlyOne, 'the catalog has models with no reviewed pair at all');
  assert.deepEqual(runnerDisagreements(view, onlyOne), []);
  assert.deepEqual(runnerDisagreements(view, 'no-such-model::max'), []);
});

test('the report carries the disagreements, and they never change the score', () => {
  const scoredWithDisagreements = view.models
    .map((m) => ({ id: m.id, report: scoreBenchmaxxing(view, m.id) }))
    .filter(({ report }) => report.status === 'scored' && Array.isArray(report.runnerDisagreements) && report.runnerDisagreements.length >= 1);
  assert.ok(scoredWithDisagreements.length >= 1, 'at least one scored live model carries runner disagreements');
  for (const { id, report } of scoredWithDisagreements.slice(0, 10)) {
    assert.ok(Math.abs(report.score - (report.parts.gap + report.parts.jaggednessTerm)) < 1e-9,
      `${id}: published score is still exactly the gap plus the jaggedness term`);
  }
});

test('a large disagreement is rare enough to be worth its own line', () => {
  const flagged = view.models.filter((m) => runnerDisagreements(view, m.id).some((d) => d.large));
  assert.ok(flagged.length >= 1, 'at least one model carries the evidence line');
  assert.ok(flagged.length <= view.models.length * 0.1, `${flagged.length} of ${view.models.length} models — a flag, not a default`);
});
