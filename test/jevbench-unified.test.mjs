import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildUnifiedJevbench, rankComparableRow, sharedRanks } from '../lib/jevbench-unified.mjs';
import { tokensPerDecision, withMeasurementDisplay } from "../lib/jevbench-measurement-display.mjs";
import { jevbenchUnifiedFaq, jevbenchMainJsonLd } from '../lib/jevbench-seo-jsonld.mjs';

const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.34';
const [e1, e2] = await Promise.all(['results', 'epoch2'].map(async name =>
  JSON.parse(await readFile(`${prefix}-${name}.json`, 'utf8'))));
const { artifact, shift, references } = buildUnifiedJevbench(e1, e2);
const unified = new Map(artifact.systems.map(row => [row.key, row]));

test('the unified board preserves direct Epoch 1 results and converts only December-only rows', () => {
  const direct = new Map(e1.systems.filter(row => row.pool_epoch !== 'e2').map(row => [row.key, row]));
  const keys = new Set([...direct.keys(), ...e2.systems.map(row => row.key)]);
  assert.deepEqual(new Set(unified.keys()), keys);
  assert.equal(artifact.systems.length, keys.size);
  assert.equal(direct.size, 371);
  for (const measured of direct.values()) {
    const row = unified.get(measured.key);
    for (const field of ['axes', 'scores', 'capability', 'views', 'cost', 'speed', 'composite_ci95']) {
      assert.deepEqual(row[field], measured[field], `${measured.key} ${field}`);
    }
    assert.equal(row.epoch_conversion, undefined);
    if (measured.ranked) assert.equal(row.listing, measured.listing);
  }
  const decemberOnly = e2.systems.filter(row => !direct.has(row.key));
  assert.equal(decemberOnly.length, 13);
  for (const measured of decemberOnly) {
    const row = unified.get(measured.key);
    assert.equal(row.epoch_conversion, 'e2');
    assert.equal(row.ranked, measured.ranked);
    assert.deepEqual(row.cost, measured.cost);
    assert.deepEqual(row.speed, measured.speed);
    assert.equal(row.composite_ci95, null);
  }
  assert.equal(unified.get('launchables-myles-g-12b').priority_run, true);
  assert.equal(unified.get('starlord-27b-v2.4').priority_run, true);
});

test('the reference deltas, all composite options and cap exclusions reproduce the release projection', () => {
  assert.equal(references.length, 7);
  assert.deepEqual(Object.fromEntries(Object.entries(shift).map(([axis, points]) => [axis, points.toFixed(2)])), {
    intelligence: '16.42', calibration: '9.02', cost: '6.25', speed: '3.40',
  });
  assert.equal(unified.get('launchables-myles-g-12b').rank, 13);
  const row = unified.get('starlord-27b-v2.4');
  assert.equal(row.rank, 20);
  assert.equal(row.ranks.capability, 1);
  assert.equal(row.scores.A.toFixed(2), '77.63');
  for (const key of ['A', 'B', 'C']) {
    assert.ok(Number.isFinite(row.scores[key]));
    assert.equal(artifact.board[key].order[row.ranks[key] - 1], row.key);
  }
  assert.equal(unified.get('gpt-6-luna').ranks.capability, null);
  assert.equal(unified.get('apus-reflex2-2-d1203').rank, null);
  assert.equal(artifact.n_ranked, artifact.board.A.order.length);
});

test('conversion ties apply only to adjacent official ranks involving a converted result', () => {
  for (const [metric, threshold] of [['A', 2.1], ['capability', 3.5]]) {
    const order = artifact.board[metric].order;
    const value = row => metric === 'A' ? row.scores.A : row.capability;
    let ties = 0;
    for (let i = 1; i < order.length; i++) {
      const row = unified.get(order[i]);
      const previous = unified.get(order[i - 1]);
      const gap = value(previous) - value(row);
      assert.ok(gap >= 0);
      const tie = [row, previous].some(entry => entry.epoch_conversion || entry.scale_estimate) && gap < threshold;
      assert.equal(row.epoch_ties?.[metric], tie ? previous.key : undefined);
      ties += Number(tie);
    }
    assert.ok(ties > 0);
  }
});

test('the public FAQ and structured data describe the same unified ranking and data download', () => {
  const faq = jevbenchUnifiedFaq(artifact);
  const json = jevbenchMainJsonLd({ artifact, date: '2026-12-14' }, { faq, downloadPath: '/api/jevbench-alldata/board-unified' });
  assert.match(faq[1].answer, /Starlord-27B-v2\.4/);
  assert.match(faq[2].answer, /hosted APIs appear together/);
  assert.match(faq[3].answer, /Epoch 2 and converted to the Epoch 1 scale/);
  assert.equal(json['@graph'][0].version, 'v1.8.34');
  assert.match(json['@graph'][0].distribution.contentUrl, /\/board-unified$/);
  assert.equal(json['@graph'][2].mainEntity[1].acceptedAnswer.text, faq[1].answer);
});

test('every priced and scored row is ranked with unchanged scores, and only incomparable rows stay unranked', () => {
  const source = new Map([...e2.systems, ...e1.systems].map(row => [row.key, row]));
  let promoted = 0;
  for (const row of artifact.systems) {
    const comparable = !['wrapper', 'ensemble', 'partial'].includes(row.listing) && Number.isFinite(row.cost?.usd_per_1000) && Number.isFinite(row.scores?.A);
    assert.equal(row.ranked, comparable, row.key);
    assert.equal(row.shared_ranks.A == null, !comparable, row.key);
    if (comparable && !source.get(row.key).ranked && !row.epoch_conversion) {
      promoted++;
      assert.ok(row.rank_note?.length > 20, row.key);
      assert.doesNotMatch(row.rank_note, /unranked|not ranked|next review/i, row.key);
      assert.equal(row.not_ranked_because, null);
      assert.deepEqual(row.scores, source.get(row.key).scores);
    }
  }
  assert.ok(promoted >= 25);
  const november = artifact.systems.filter(row => row.draw?.id === 'v1.6-regular-20261122');
  assert.equal(november.length, 16);
  assert.ok(november.every(row => row.scale_estimate === row.draw.id && /22 Nov 2026/.test(row.rank_note)));
  const wrapper = { key: 'w', ranked: false, listing: 'wrapper', cost: { usd_per_1000: 1 }, scores: { A: 50 }, capability: 50 };
  assert.equal(rankComparableRow(wrapper), wrapper);
  const ensemble = { ...wrapper, listing: 'ensemble' };
  assert.equal(rankComparableRow(ensemble), ensemble);
  const partial = { ...wrapper, listing: 'partial' };
  assert.equal(rankComparableRow(partial), partial);
  for (const row of artifact.systems) {
    if (row.support?.noul === 'unsupported') assert.equal(row.ranked, false, row.key);
  }
  const unpriced = { ...wrapper, listing: 'unranked', cost: { usd_per_1000: null } };
  assert.equal(rankComparableRow(unpriced), unpriced);
});

test('shared ranks compare with the first row of a tie group and skip the numbers it uses', () => {
  const rows = [90, 89, 88, 87, 80].map((value, i) => ({ key: String(i), value, epoch_conversion: 'e2' }));
  assert.deepEqual([...sharedRanks(rows, row => row.value, 2.1).values()], [1, 1, 1, 4, 5]);
  const direct = rows.map(({ epoch_conversion, ...row }) => row);
  assert.deepEqual([...sharedRanks(direct, row => row.value, 2.1).values()], [1, 2, 3, 4, 5]);
  const equal = [90, 90, 89].map((value, i) => ({ key: String(i), value }));
  assert.deepEqual([...sharedRanks(equal, row => row.value).values()], [1, 1, 3]);
  for (const [metric, view] of Object.entries(artifact.board)) {
    if (view.markers?.[0]?.tie) assert.equal(unified.get(view.markers[0].lower).shared_ranks[metric], 1, metric);
    const values = view.order.map(key => unified.get(key).shared_ranks[metric]);
    assert.ok(values.every((rank, i) => rank <= i + 1 && rank >= (values[i - 1] ?? 1)), metric);
  }
});

test('current leaders name every system that shares rank 1 and keep token usage', () => {
  for (const metric of ['A', 'capability']) {
    const tied = artifact.systems.filter(row => row.shared_ranks[metric] === 1);
    assert.ok(tied.length > 1);
    for (const row of tied) {
      assert.equal(row.leader_status[metric], 'Tie');
      assert.ok(artifact.board[metric].leader_wording.includes(row.display));
    }
    assert.match(artifact.board[metric].leader_wording, /tied within the comparison margin/);
  }
  assert.equal(unified.get('torchcast-decision-31b-v1.0').tokens_per_decision, 560794 / 1489);
  assert.ok(artifact.systems.every(row => Object.hasOwn(row, 'tokens_per_decision')));
});

test('Epoch 2 marks both headline comparisons using each score axis’s own interval', () => {
  const projected = withMeasurementDisplay(e2);
  assert.equal(projected.board.capability.markers[0].reason, 'overlapping-95-intervals');
  assert.equal(projected.board.A.markers[0].reason, 'overlapping-95-intervals');
  assert.deepEqual(projected.board.A.order, e2.board.A.order);
  const torchcast = projected.systems.find(row => row.key === 'torchcast-decision-4b-v1.3');
  assert.ok(Math.abs(torchcast.tokens_per_decision - 1202797 / 1500) < 0.1);
  assert.equal(tokensPerDecision({ cost: { basis: 'No eligible public tariff.' } }), null);
});
