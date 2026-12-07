import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { assertReleaseHistory } from './helpers/release-history.mjs';
import {
  hasPublishedJevbenchV1825Release, readJevbenchV1825Candidate, readJevbenchV1825ForBoard,
  V1825_NEW_KEYS, V1825_NOTE, V1825_G_MED_DISCLOSURE, V1825_D1122_NOTE, V1825_NULL_COST_KEY, V1825_TEXT_EXCEPTIONS,
} from '../lib/jevbench-v1825-release.mjs';

const load = path => JSON.parse(readFileSync(path));
// Restore the enumerated text exceptions (not-ranked text and the d1122 equating sentences) to compare a carried row with v1.8.24.
const restore = row => {
  const out = structuredClone(row);
  for (const e of V1825_TEXT_EXCEPTIONS.filter(x => x.key === row.key)) {
    const [field, index] = e.path.split('.');
    if (index === undefined) out[field] = e.before; else out[field][Number(index)] = e.before;
  }
  return out;
};
const PENDING = /anchor runs are pending|while anchor runs|anchor runs (?:on|for) (?:this|that) draw are pending|anchor-runs-pending|not yet equated|until then|pending/i;
const data = (rev, kind) => load(`data/raw/benchmarks/jevbench/v1.8/jevbench-${rev}-${kind}.json`);
const NOTE = 'Measured on the 3 Dec 2026 draw, which is not equated to the reference scale. Shown unranked.';
const G = 'Cohort gap measured on a four-anchor field. The scores are specific to this draw and not 1:1 comparable with d1027 rows.';
const D1122_OLD = 'Measured on the 22 Nov 2026 draw, which is not yet equated to the reference scale; anchor runs for that draw are pending. Shown unranked until then.';
const D1122_NEW = 'Measured on the 22 Nov 2026 draw, which is not equated to the reference scale; no anchor runs are planned for that draw. Shown unranked.';
const OVER = '3 of 1,500 decisions exceeded the 10 s limit and count as wrong answers with zero calibration; all 1,500 stay in the denominator; all 1,500 requests returned valid answers.';
const REFUSED = '3 of 1,500 requests were refused by the server (HTTP 422); they are scored as wrong, and all 1,500 items stay in the score.';
const D1122 = ['basal-omni-2.0-mini-preview', 'decibel-30b-a3b-v0', 'decision-4b-v16', 'mica-v01-4b', 'sieve-31b-v4', 'starlord-27b-v2-2-preview', 'starlord-4b-v2.0-preview', 'starlord-4b-v2.2-preview', 'strands-decider-12b-gemma4-v2-2611', 'strands-decider-26b-a4b-gemma4-v2-2611', 'strands-decider-31b-gemma4-v2-2611', 'strands-decider-e2b-gemma4-v2-2611', 'strands-decider-e4b-gemma4-v2-2611', 'synaps-decision-1.0-27b-preview', 'turion-jev-4b', 'wepocketmodel1.0-4b'];
// Brief table: composite A to 2 dp, USD/1k to 4 dp (null = no public cost), >10 s count, HTTP 422 count.
const BRIEF = {
  'cue-reflex-4b-v0.3': { A: '28.00', usd: '0.0057', over: 0, refused: 3, display: 'Cue-Reflex-4B v0.3' },
  'apus-reflex-v2.3': { A: '57.07', usd: '0.0595', over: 3, refused: 0, display: 'APUS-Reflex-v2.3' },
  'starlord-4b-v2.3-preview': { A: '64.38', usd: '0.0093', over: 3, refused: 0, display: 'Starlord-4B-v2.3-preview' },
  'vlx-decide-1.0-27b': { A: '62.35', usd: '0.0485', over: 3, refused: 0, display: 'VLX-Decide-1.0-27B' },
  'apus-reflex2-2-d1203': { A: null, usd: null, over: 0, refused: 0, display: 'APUS_Reflex2.2 (3 Dec draw)' },
};

test('v1.8.25 adds exactly five unranked rows on the 3 Dec draw and keeps every carried rank and order list', () => {
  const current = data('v1.8.25', 'results');
  const previous = data('v1.8.24', 'results');
  assert.deepEqual(V1825_NEW_KEYS, Object.keys(BRIEF).sort());
  assert.equal(V1825_NOTE, NOTE);
  assert.equal(V1825_G_MED_DISCLOSURE, G);
  assert.equal(previous.systems.length, 371);
  assert.equal(current.systems.length, 376);
  assert.equal(current.roster_count, 376);
  const by = new Map(current.systems.map(row => [row.key, row]));
  for (const row of previous.systems) {
    const now = by.get(row.key);
    assert.ok(now, `${row.key} kept`);
    assert.deepEqual(D1122.includes(row.key) ? restore(now) : now, row, `${row.key} carried unchanged`);
    for (const field of ['rank', 'ranks', 'api_board_rank', 'open_board_rank']) assert.deepEqual(now[field], row[field]);
  }
  assert.deepEqual(current.not_measured, previous.not_measured);
  assert.deepEqual(current.board, previous.board, 'order lists and top fives unchanged');
  assert.equal(current.n_ranked, previous.n_ranked);
  assert.ok(!V1825_NEW_KEYS.includes('apus-reflex2-2'));
  assert.equal(by.get('apus-reflex2-2').draw.id, 'v1.6-regular-20261027', 'live apus-reflex2-2 row untouched');
});

test('v1.8.25 new rows carry the pinned numbers, the G_med flag and the approved disclosures', () => {
  const current = data('v1.8.25', 'results');
  const scored = load('r198/v1825/src/scored.json');
  for (const key of V1825_NEW_KEYS) {
    const row = current.systems.find(system => system.key === key);
    const source = scored[key]['v17-share'];
    const brief = BRIEF[key];
    for (const field of ['speed', 'decision_limit', 'support', 'axes', 'capability', 'scores', 'views', 'composite_ci95', 'jevbench_score', 'validity', 'intelligence', 'calibration']) assert.deepEqual(row[field], source[field], `${key} ${field}`);
    // d1203 small family cells withheld, custody #118203/#120333: the stored row keeps only family cells with n >= 30.
    const family = Object.fromEntries(Object.entries(source.v16.breakdowns.family).filter(([, cell]) => cell.n >= 30));
    assert.deepEqual(row.v16, { ...source.v16, breakdowns: { ...source.v16.breakdowns, family } }, `${key} v16`);
    for (const [dim, cells] of Object.entries(row.v16.breakdowns)) for (const cell of Object.values(cells)) assert.ok(cell.n >= 30, `${key} ${dim}: no stored cell under 30`);
    assert.equal(row.display, brief.display);
    assert.equal(row.ranked, false); assert.equal(row.rank, null); assert.equal(row.listing, 'unranked');
    assert.deepEqual(row.ranks, { A: null, B: null, C: null, capability: null });
    assert.equal(row.not_ranked_because, NOTE);
    for (const board of Object.values(current.board)) assert.ok(!board.order.includes(key), 'not on any order list');
    assert.equal(row.G_med_flag_gt10, true);
    assert.equal(row.draw.id, 'v1.6-regular-20261203');
    assert.equal(row.draw.status, 'anchor-runs-pending');
    assert.deepEqual(row.draw.offset, { I: 0, C: 0 });
    assert.equal(row.draw.g_med.toFixed(2), '40.19');
    assert.equal(row.v16.g_med_used.toFixed(2), '40.19');
    assert.equal(row.draw.g_med_flag_gt10, true);
    assert.ok(row.disclosure.endsWith(G) && row.disclosures.at(-1) === G);
    assert.equal(row.disclosure.includes(OVER), brief.over === 3);
    assert.equal(row.disclosure.includes(REFUSED), brief.refused === 3);
    assert.equal(row.decision_limit.n_over_limit, brief.over);
    assert.deepEqual(row.http_status, brief.refused ? { '200': 1497, '422': 3 } : { '200': 1500 });
    assert.equal(row.paid_fast_lane, true);
    assert.equal(row.endpoint_kind, 'gpu');
    // Composite A from the pinned results file; 7aa24bfa has no public composite (cost null), so its A is checked privately at intake.
    if (brief.usd) assert.equal(row.jevbench_score.toFixed(2), brief.A);
    const text = JSON.stringify(row);
    assert.ok(!/tokens|\/M\b|tok\/s|per million|throughput \d/i.test(text), `${key}: no token totals, per-M rates or throughput figures`);
    assert.ok(!/8,192|8192|window|truncat/i.test(row.disclosure), `${key}: no refusal cause`);
    assert.ok(!/custody|deputy|PREREG|#\d{4,}|\/home\/|fastlane-native/i.test(text), `${key}: no internal wording`);
  }
});

test('v1.8.25 cost strings: GPU-time method in words, 4-decimal USD/1k; 7aa24bfa has no public cost', () => {
  const rows = Object.fromEntries(data('v1.8.25', 'results').systems.filter(r => V1825_NEW_KEYS.includes(r.key)).map(r => [r.key, r]));
  for (const [key, brief] of Object.entries(BRIEF)) {
    const cost = rows[key].cost;
    if (brief.usd === null) {
      assert.equal(key, V1825_NULL_COST_KEY);
      assert.deepEqual(cost, { basis: 'Not priced: no public tariff and no public parameter count, so there is no cost axis, composite score or rank.', kind: 'unpriced', usage_estimated_rows: 0, usd_per_1000: null });
      assert.equal(rows[key].axes.cost, null);
      assert.equal(rows[key].jevbench_score, null);
      assert.ok(Object.values(rows[key].scores).every(v => v === null));
      assert.ok(Object.values(rows[key].composite_ci95).every(v => v === null));
      assert.ok(Object.values(rows[key].v16.ci95.composite).every(v => v === null));
      continue;
    }
    assert.equal(cost.kind, 'estimate');
    assert.equal(cost.usd_per_1000.toFixed(4), brief.usd);
    for (const term of ['GPU-time estimate (v1.8.0 method)', 'RTX PRO 6000', 'USD 1.5235/hour', '70% average load', "the method's throughput for the architecture class", 'lower than the base-model list-price estimate', `USD ${brief.usd} per 1,000 decisions`, 'Estimated, not a bill.']) assert.ok(cost.basis.includes(term), `${key}: ${term}`);
    assert.ok(!/tokens|\/M\b|tok\/s/.test(cost.basis));
  }
  assert.ok(rows['cue-reflex-4b-v0.3'].cost.basis.includes('(small gemma, 4B active)') && rows['cue-reflex-4b-v0.3'].cost.basis.includes('google/gemma-4-E4B-it at DeepInfra'));
  assert.ok(rows['apus-reflex-v2.3'].cost.basis.includes('(dense gemma, 31B active)') && rows['apus-reflex-v2.3'].cost.basis.includes('google/gemma-4-31b-it at OpenRouter'));
  assert.ok(rows['starlord-4b-v2.3-preview'].cost.basis.includes('(small qwen, 4B active)') && rows['starlord-4b-v2.3-preview'].cost.basis.includes('Qwen/Qwen3.5-4B at DeepInfra'));
  assert.ok(rows['vlx-decide-1.0-27b'].cost.basis.includes('(dense qwen, 27B active)') && rows['vlx-decide-1.0-27b'].cost.basis.includes('qwen/qwen3.5-27b at OpenRouter'));
});

test('v1.8.25 rewrites only the not-ranked text and the equating sentences of the 16 rows on the 22 Nov draw', () => {
  const current = data('v1.8.25', 'results');
  const previous = data('v1.8.24', 'results');
  assert.equal(V1825_D1122_NOTE, D1122_NEW);
  assert.deepEqual(previous.systems.filter(r => r.draw?.id === 'v1.6-regular-20261122').map(r => r.key).sort(), D1122);
  assert.deepEqual([...new Set(V1825_TEXT_EXCEPTIONS.map(e => e.key))].sort(), D1122);
  assert.deepEqual(V1825_TEXT_EXCEPTIONS.filter(e => e.path === 'not_ranked_because').map(e => e.key).sort(), D1122);
  for (const key of D1122) {
    const before = previous.systems.find(r => r.key === key), after = current.systems.find(r => r.key === key);
    assert.equal(before.not_ranked_because, D1122_OLD);
    assert.equal(after.not_ranked_because, D1122_NEW);
    assert.equal(after.ranked, false);
    assert.deepEqual(restore(after), before);
    assert.equal(after.draw.status, 'anchor-runs-pending', 'status enum unchanged');
    const visible = JSON.stringify({ ...after, draw: { ...after.draw, status: null } });
    assert.ok(!PENDING.test(visible), `${key}: no visible text says anchor runs are pending`);
    assert.ok(PENDING.test(JSON.stringify({ ...before, draw: { ...before.draw, status: null } })), `${key}: v1.8.24 text said so`);
  }
  for (const e of V1825_TEXT_EXCEPTIONS) {
    if (e.path === 'not_ranked_because') continue;
    assert.match(e.path, /^(disclosure|notes|underlying|disclosures\.\d+)$/);
    assert.ok(e.after.includes(D1122_NEW) || e.path.startsWith('disclosures.'), `${e.key}.${e.path}`);
  }
  assert.deepEqual(current.addendum.text_fixed_keys, D1122);
});

test('v1.8.25 registers the 3 Dec draw as anchor-runs-pending with offset 0 and its measured G_med', () => {
  const table = load('data/jevbench-draw-equating.json');
  const draw = table.draws.find(d => d.draw === 'v1.6-regular-20261203');
  // Newest draw at v1.8.25; later draws (6 Dec, CR-962) are appended after it.
  assert.equal(table.draws.filter(d => d.drawn_on <= '2026-12-03').at(-1), draw);
  assertReleaseHistory(assert, draw, ['v1.8.25']);
  assert.deepEqual({ label: draw.label, drawn_on: draw.drawn_on, status: draw.status, offset: draw.offset, offset_ci95: draw.offset_ci95, anchors: draw.anchors, joins_via: draw.joins_via, g_med: draw.g_med, g_med_flag_gt10: draw.g_med_flag_gt10 },
    { label: 'Fifth regular draw', drawn_on: '2026-12-03', status: 'anchor-runs-pending', offset: { I: 0, C: 0 }, offset_ci95: null, anchors: [], joins_via: 'v1.7-addendum', g_med: 40.185227417569216, g_med_flag_gt10: true });
  assert.ok(draw.g_med_note.includes('40.19') && draw.g_med_note.endsWith(G));
  // The 22 Nov draw entry is untouched.
  const d1122 = table.draws.find(d => d.draw === 'v1.6-regular-20261122');
  assert.equal(d1122.latest_release, 'v1.8.23');
  assert.ok(!d1122.releases.includes('v1.8.25'));
});

test('v1.8.25 public readers depend on the published review manifest', async () => {
  const candidate = await readJevbenchV1825Candidate();
  const visible = candidate.manifest.review.verdict === 'PASS';
  const approval = load('r198/v1825/inputs/APPROVAL.json').status;
  if (visible) {
    assert.ok(approval.startsWith('GO ('), approval);
    assert.match(candidate.manifest.review.receipt_sha256, /^[0-9a-f]{64}$/);
  } else {
    assert.deepEqual(candidate.manifest.review, { engine: 'PENDING', verdict: 'PENDING', receipt_sha256: null });
    assert.equal(approval, 'PENDING');
  }
  assert.equal(await hasPublishedJevbenchV1825Release(), visible);
  assert.equal(Boolean(await readJevbenchV1825ForBoard()), visible);
  assert.equal(Boolean(await readJevAllDataInput('v1.8.25')), visible);
  assert.equal(candidate.manifest.predecessor.revision, 'v1.8.24');
});
