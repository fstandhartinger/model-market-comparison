import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { retireLegacyAaFields } from '../lib/retired-aa-fields.mjs';
import { buildBenchmarkView, cohortOf, currentSnapshotAxisId, distribution, isRankableScore, latestScores, normalize, profileAnomalies, rankingPosition, rankingTopValue, selectBenchmarkView, sortRankingScores } from '../lib/benchmark-view.mjs';

const row = (id, value, extra = {}) => ({ id, modelId: id, subjectId: id, value, date: '2026-09-10', basis: 'measured', lowSample: false, ...extra });
test('radar preserves zero, reverses lower-better, and withholds missing or uninformative ranges', () => {
  const stats = { n: 20, min: -10, max: 30 };
  assert.equal(normalize(0, stats, true), 25);
  assert.equal(normalize(0, stats, false), 75);
  assert.equal(normalize(-10, stats, true), 0);
  for (const value of [null, undefined, NaN, Infinity]) assert.equal(normalize(value, stats, true), null);
  assert.equal(normalize(20, { n: 1, min: 20, max: 20 }, true), null);
  assert.equal(normalize(20, { n: 20, min: 20, max: 20 }, true), null);
  assert.equal(normalize(20, stats, null), null);
});
test('observation selection prefers measured and latest, never highest or vendor-derived claims', () => {
  const rows = [row('old', 99, { modelId: 'a', date: '2025-01-01' }), row('new', 40, { modelId: 'a' }), row('vendor', 100, { modelId: 'a', basis: 'self_reported', derived: true, date: '2026-10-01' })];
  assert.equal(latestScores(rows)[0].value, 40);
  assert.equal(latestScores(rows, 'all')[0].value, 40);
  assert.equal(latestScores(rows, 'self_reported')[0].value, 100);
});
test('preliminary scores stay visible but never enter rank, position, or ranking scale', () => {
  const measured = row('measured', 40), preliminary = row('preliminary', 99, { basis: 'preliminary' });
  const rows = [preliminary, measured];
  assert.equal(isRankableScore(preliminary), false);
  assert.deepEqual(sortRankingScores(rows, true).map((r) => r.id), ['measured', 'preliminary']);
  assert.equal(rankingPosition(rows, measured, true), 1);
  assert.equal(rankingPosition(rows, preliminary, true), null);
  assert.equal(rankingTopValue(rows, true), 40);
  assert.equal(rankingPosition(rows, measured, null), null);
});
test('peer distribution excludes unmatched identities, claims, low battle counts, and duplicate source identities', () => {
  const models = ['a','b','clone','c','d'].map((id) => ({ id, family: id }));
  const scores = [row('a', 0), row('b', 10), row('clone', 10, { subjectId: 'b' }), row('c', 900, { basis: 'self_reported' }), row('d', 500, { lowSample: true }), row('unmatched', 1000, { modelId: null })];
  assert.deepEqual(distribution({ scores }, models), { n: 2, families: 2, mean: 5, sd: 5, min: 0, max: 10 });
});
function fixture({ target = 100, lower = false, allStrong = false, peerCount = 20, familyCount = 10, axesCount = 6 } = {}) {
  const models = [{ id: 'target', family: 'target' }, ...Array.from({ length: peerCount }, (_, i) => ({ id: `p${i}`, family: `f${i % familyCount}` }))];
  const axes = Array.from({ length: axesCount }, (_, i) => {
    const scores = [row('target', i === 0 || allStrong ? target : 0), ...models.slice(1).map((m, i) => row(m.id, i % 2 ? -1 : 1))];
    const axis = { id: `axis${i}`, family: `bench${i}`, scores, higherBetter: i === 0 ? !lower : true };
    return { ...axis, stats: distribution(axis, models) };
  });
  return { models, axes };
}
test('profile flags require both relative strength and peer deviation and expose independently computable inputs', () => {
  const view = fixture(), result = profileAnomalies(view, 'target');
  assert.equal(result.flags.length, 1);
  const f = result.flags[0];
  assert.equal(f.direction, 'strong'); assert.equal(f.profileN, 5); assert.equal(f.peers, 21);
  assert.ok(Math.abs(f.mean - 100 / 21) < 1e-10);
  assert.ok(Math.abs(f.z - (100 - f.mean) / f.sd) < 1e-10);
  assert.equal(f.baseline, 0); assert.equal(f.gap, f.z);
  assert.equal(profileAnomalies(fixture({ allStrong: true }), 'target').flags.length, 0);
  assert.equal(profileAnomalies(fixture({ target: -100 }), 'target').flags[0].direction, 'weak');
  assert.equal(profileAnomalies(fixture({ target: -100, lower: true }), 'target').flags[0].direction, 'strong');
});
test('tiny peer groups, narrow family coverage, and insufficient model profile never trigger flags', () => {
  for (const settings of [{ peerCount: 18 }, { familyCount: 8 }, { axesCount: 5 }]) assert.equal(profileAnomalies(fixture(settings), 'target').flags.length, 0);
  const view = fixture({ axesCount: 5 }); view.axes.push({ ...view.axes[1], id: 'other-version' });
  assert.equal(profileAnomalies(view, 'target').flags.length, 0, 'repeating another version is not another benchmark family');
});
test('explicit CoT settings, dataset splits, and harnesses create separate evaluation axes', () => {
  const make = (configuration, harness = null) => ({ id: 'test', benchmark_id: 'test::v2', subject: { harness }, protocol: `protocol; source row: ${JSON.stringify({ configuration })}` });
  assert.notEqual(cohortOf(make('with CoT')), cohortOf(make('without CoT')));
  assert.notEqual(cohortOf(make('validation')), cohortOf(make('test')));
  assert.notEqual(cohortOf(make(null, 'Codex')), cohortOf(make(null, 'Claude Code')));
});
test('two harnesses of one model stay separate axes and rows, never merged', () => {
  const observation = (harness, value) => ({
    id: `realswe:${harness}`, benchmark_id: 'realswe::snapshot-2026-09-12',
    subject: { model_id: null, source_id: `realswe:${harness}`, name: 'GPT-6 Astra', harness, variant: null },
    value, unit: 'percent', basis: 'measured', protocol: 'Real-SWE public leaderboard',
    confidence_interval: { level: 0.95, lower: value, upper: value },
    source: { url: 'https://realswe.withspecific.com/', retrieved_at: '2026-09-12', published_at: null, file: 'evidence' },
  });
  const ds = {
    models: [],
    sources: { artificialanalysis: '2026-09-01', designarena: '2026-09-01' },
    benchmark_results: {
      registry: [{ id: 'realswe::snapshot-2026-09-12', family: 'realswe', name: 'Real-SWE', version: 'snapshot-2026-09-12',
        category: 'Coding', one_sentence_description: 'Resolution rate on a public sample.', scoring: { unit: 'percent', higher_better: true },
        primary_url: 'https://realswe.withspecific.com/' }],
      observations: [observation('Codex CLI', 20), observation('Claude Code', 30)],
      collections: [],
    },
  };
  const axes = buildBenchmarkView(ds).axes.filter((a) => a.benchmarkId === 'realswe::snapshot-2026-09-12');
  assert.equal(axes.length, 2, 'each harness is its own axis');
  assert.deepEqual(axes.map((a) => a.cohort).sort(), ['Claude Code', 'Codex CLI']);
  for (const axis of axes) {
    assert.equal(axis.scores.length, 1);
    assert.equal(axis.scores[0].harness, axis.cohort);
    assert.equal(axis.scores[0].modelId, null);
  }
});
test('public view preserves retained registry identities, values and dated snapshots without mutating data', async () => {
  const ds = retireLegacyAaFields(JSON.parse(await readFile('data/dataset.json', 'utf8')));
  const before = JSON.stringify(ds);
  const view = buildBenchmarkView(ds), ids = new Set(view.axes.map((a) => a.benchmarkId));
  for (const b of ds.benchmark_results.registry) assert.ok(ids.has(b.id), b.id);
  const byId = new Map(ds.benchmark_results.observations.map((o) => [o.id, o]));
  let count = 0;
  for (const a of view.axes) for (const r of a.scores) {
    if (r.id.startsWith('snapshot:')) continue;
    const original = byId.get(r.id); count++;
    assert.equal(r.value, original.value); assert.equal(a.benchmarkId, original.benchmark_id);
    assert.equal(r.date, original.source.retrieved_at); assert.equal(view.sources[r.source].url, original.source.url);
  }
  assert.equal(count, byId.size);
  const modelsById = new Map(ds.models.map((m) => [m.id, m]));
  for (const [family, source, url] of [
    ['aa_agentic_index', 'openrouter_aa_relay', 'https://openrouter.ai/benchmarks'],
    ['frontend', 'designarena', 'https://www.designarena.ai/leaderboard/webapps'],
    ['fullstack', 'designarena', 'https://www.designarena.ai/leaderboard/fullstack'],
  ]) {
    const axis = view.axes.find((a) => a.benchmarkId === `${family}::snapshot-${ds.sources[source]}`);
    assert.ok(axis?.scores.length, family);
    for (const score of axis.scores) {
      const model = modelsById.get(score.modelId);
      assert.equal(score.value, source === 'designarena' ? model.designarena[family].elo : model.benchmarks[family]);
      assert.equal(score.date, ds.sources[source]);
      assert.equal(view.sources[score.source].url, url);
    }
  }
  const old = view.axes.filter((a) => a.benchmarkId === 'aa-coding-agent-index::1.4');
  const current = view.axes.filter((a) => a.benchmarkId === 'aa-coding-agent-index::1.5');
  assert.ok(old.length && current.length);
  assert.ok(old.flatMap((a) => a.scores).every((r) => r.date === '2026-09-09'));
  const selected = selectBenchmarkView(view, ['gpt-5.6-sol::high']);
  assert.ok(selected.axes.flatMap((a) => a.scores).every((r) => r.modelId === 'gpt-5.6-sol::high'));
  assert.deepEqual(selected.axes.map((a) => a.stats), view.axes.map((a) => a.stats), 'peers independent of selection');
  // Guards against shipping the whole matrix instead of the selected model's rows (that is megabytes).
  // The ceiling tracks the registry: 2026-09-16 raised from 500 KB with CR-34.2's twelve OpenRouter boards, to
  // 560 KB in iteration 81 (SWE-rebench, GSO and τ^τ-bench's six harness axes add ~1 KB of axis metadata each), and
  // to 575 KB in iteration 113 (CR-81/82: ArXivMath/BrokenArXiv 08/2026 and WeirdML v3 join as their own axes), and
  // to 625 KB in iteration 114 (CR-82.3/82.4: VulcanBench Frontier v4 and four KernelBench-CUDA problem axes), and
  // to 650 KB for CR-98's 40 explicitly versioned/vendor-snapshot Step-5 rows (no catalog-wide score rows leak in), and
  // to 675 KB for CR-85.2's 19 DeepSeek-V4.1-Flash model-card axes, and to 700 KB for CR-117's 17
  // MiMo-V2.6-Pro launch axes (axis metadata only; each carries one vendor row), and to 725 KB in iteration 165
  // (CR-37.1: MLS-Bench-Lite joins as seven harness-cohort axes, ~1 KB of axis metadata each; 699.5 → 707.0 KB), and
  // to 740 KB for CR-123's 16 Claude Opus 5.5 launch axes (707.0 → 716.6 KB; axis metadata only, one vendor row each),
  // and to 750 KB for CR-126's five GPT-6 Sol/Luna launch axes (719.4 → 727.2 KB; four capability axes with one or
  // two vendor rows each, plus the AutomationBench cost-per-task axis).
  // CR-128 adds 27 independently sourced benchmark axes; selected model score rows remain bounded.
  // D256 (2026-09-29): the absolute ceiling had drifted from the thing it guards. At 799.2 KB against
  // 800 KB the margin was 0.1 %, and on the 29th an ordinary day of value movement — no new axis, the
  // same 490 — pushed a daily run's copy to 801.0 KB and turned this suite red, which the publish gate
  // reads as "no source may publish". So the invariant is asserted directly and the absolute number
  // becomes the bloat tripwire it was meant to be, with real headroom:
  //   * the selected payload is a small fraction of the whole matrix (13.8 MB) — that is what "did not
  //     ship the whole matrix" means, and it cannot drift with either side's growth;
  //   * the selected model's own score rows are kilobytes, not the hundreds of KB of axis metadata
  //     (39 rows / 20.8 KB today) — a leak of other models' rows shows up here first;
  //   * 900 KB as the absolute ceiling: ~13 % over today's 799.2 KB, so an axis-metadata regression is
  //     still caught while a day's values are not.
  // CR-760 (2026-11-16): main had grown to 895.1 KB (0.5 % margin) through new axes since D256; AA's Coding Agent
  // Index v2.1 adds one more axis (907.9 KB, 4.9 % of the 18.4 MB matrix). Same reasoning as D256: the ceiling
  // moves to 1,000 KB (~10 % over today); the fraction and own-rows checks above are unchanged.
  const full = JSON.stringify(view).length, payload = JSON.stringify(selected).length;
  const scoreRowBytes = selected.axes.reduce((n, a) => n + JSON.stringify(a.scores).length, 0);
  assert.ok(payload < full * 0.15, `initial benchmark payload bounded to selected models: ${payload} of ${full}`);
  assert.ok(scoreRowBytes < 120_000, `selected score rows are the selected model's only: ${scoreRowBytes} bytes`);
  assert.ok(payload < 1_000_000, `initial benchmark payload bounded to selected models: ${payload}`);
  assert.equal(JSON.stringify(ds), before);
});

test('Real-SWE lower-bound provenance is attached to both quality and cost rows', async () => {
  const ds = JSON.parse(await readFile('data/dataset.json', 'utf8'));
  const view = buildBenchmarkView(ds);
  const rowById = (benchmarkId, suffix) => view.axes.filter((a) => a.benchmarkId === benchmarkId)
    .flatMap((a) => a.scores).find((r) => r.id.endsWith(`:${suffix}`));
  for (const suffix of ['grok', 'kimi']) {
    const quality = rowById('realswe::snapshot-2026-09-12', suffix);
    const cost = rowById('realswe-cost::snapshot-2026-09-12', suffix);
    assert.equal(quality?.costLowerBound, true, `${suffix} quality row exposes the lower-bound cost`);
    assert.equal(cost?.costLowerBound, true, `${suffix} cost row is marked as a lower bound`);
    assert.match(cost?.costNote ?? '', /actual cost may be higher/);
  }
  assert.equal(rowById('realswe::snapshot-2026-09-12', 'grok')?.costIncompleteUsageRuns, 3);
  assert.equal(rowById('realswe::snapshot-2026-09-12', 'kimi')?.costUnmeasuredRequests, 4);
});

// CR-36.2: one Compare entry per model; each benchmark takes the best of its reasoning variants and names it.
import { compareFamilies, selectFamilyBenchmarkView } from '../lib/benchmark-view.mjs';
function familyFixture() {
  const models = [
    { id: 'fable::max', name: 'Claude Fable 5.1 (Adaptive Reasoning, Max Effort)', org: 'Anthropic', family: 'fable', variant: 'max', released: '2026-09-01' },
    { id: 'fable::high', name: 'Claude Fable 5.1 (Adaptive Reasoning, High Effort)', org: 'Anthropic', family: 'fable', variant: 'high', released: '2026-09-01' },
    { id: 'astra::xhigh', name: 'GPT-6 Astra (xhigh)', org: 'OpenAI', family: 'astra', variant: 'xhigh', released: '2026-09-03' },
    { id: 'old', name: 'Opus 4.7 (medium)', org: 'Anthropic', family: 'opus47', variant: 'medium', historical: true, deprecated: true },
  ];
  const aa = { id: 'aa', family: 'aa_agentic_index', name: 'AA Agentic Index', higherBetter: true, scores: [row('fable::max', 53, { modelId: 'fable::max' }), row('fable::high', 51, { modelId: 'fable::high' }), row('astra::xhigh', 52, { modelId: 'astra::xhigh' })] };
  const swe = { id: 'swe', family: 'swe', higherBetter: true, scores: [row('s1', 70, { modelId: 'fable::max' }), row('s2', 74, { modelId: 'fable::high' }), row('s3', 99, { modelId: 'fable::high', basis: 'self_reported', derived: true })] };
  const cost = { id: 'cost', family: 'cost', higherBetter: false, scores: [row('c1', 2, { modelId: 'fable::max' }), row('c2', 3, { modelId: 'fable::high' })] };
  const unknown = { id: 'unk', family: 'unk', higherBetter: null, scores: [row('u1', 5, { modelId: 'fable::high' }), row('u2', 9, { modelId: 'fable::max' })] };
  return { models, axes: [aa, swe, cost, unknown], indexAxes: [], missing: [{ model_id: 'fable::high', benchmark_id: 'x' }, { model_id: 'fable::max', benchmark_id: 'y' }] };
}
test('compare families: one entry per model, representative = strongest current variant, variant detail dropped from the name', () => {
  const fams = compareFamilies(familyFixture());
  assert.equal(fams.length, 3);
  const fable = fams.find((f) => f.family === 'fable');
  assert.deepEqual([fable.id, fable.name, fable.score, fable.variants.length, fable.current], ['fable::max', 'Claude Fable 5.1', 53, 2, true]);
  assert.equal(fable.scoreLabel, 'AA Agentic Index');
  assert.equal(fams.find((f) => f.family === 'astra').name, 'GPT-6 Astra');
  assert.equal(fams.find((f) => f.family === 'opus47').current, false);
});
test('family view: best-of per benchmark, direction-aware, measured before claims, variant named, one entry per picked model', () => {
  const view = selectFamilyBenchmarkView(familyFixture(), ['fable::high', 'fable::max', 'astra::xhigh']);
  assert.deepEqual(view.picks, ['fable::max', 'astra::xhigh']);
  const rows = (id) => view.axes.find((a) => a.id === id).scores.filter((r) => r.modelId === 'fable::max');
  // Higher-better: the high variant's measured 74 beats max's 70; its self-reported 99 travels along but is not measured.
  assert.equal(latestScores(rows('swe'))[0].value, 74);
  assert.equal(latestScores(rows('swe'))[0].variantLabel, 'high');
  assert.equal(latestScores(rows('swe'))[0].bestOf, 2);
  // Lower-better: 2 (max) wins.
  assert.equal(latestScores(rows('cost'))[0].value, 2);
  assert.equal(latestScores(rows('cost'))[0].variantId, 'fable::max');
  // Unknown direction: no "best" — the representative's own row.
  assert.equal(latestScores(rows('unk'))[0].value, 9);
  // No variant row survives under its own id; the representative carries the family name.
  assert.ok(view.axes.every((a) => a.scores.every((r) => r.modelId !== 'fable::high')));
  assert.equal(view.models.find((m) => m.id === 'fable::max').name, 'Claude Fable 5.1');
  assert.deepEqual(view.missing.map((m) => m.model_id), ['fable::max']);
});

test('a stale dated snapshot axis resolves to the current day of the same axis (old result links 404ed)', () => {
  const ids = ['epoch_eci::snapshot-2026-10-07', 'epoch_eci_software::snapshot-2026-10-07', 'aa-lcr::1.1'];
  assert.equal(currentSnapshotAxisId('epoch_eci::snapshot-2026-10-02', ids), 'epoch_eci::snapshot-2026-10-07');
  assert.equal(currentSnapshotAxisId('epoch_eci_software::snapshot-2026-09-28', ids), 'epoch_eci_software::snapshot-2026-10-07');
  assert.equal(currentSnapshotAxisId('epoch_eci::snapshot-2026-10-07', ids), null);
  assert.equal(currentSnapshotAxisId('aa-lcr::1.1@@Published', ids), null);
  assert.equal(currentSnapshotAxisId('fullstack::snapshot-2026-10-02', ids), null);
});
