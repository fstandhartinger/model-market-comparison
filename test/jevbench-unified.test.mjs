import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildUnifiedJevbench } from '../lib/jevbench-unified.mjs';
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
    for (const field of ['axes', 'scores', 'capability', 'views', 'cost', 'speed', 'ranked', 'listing', 'composite_ci95']) {
      assert.deepEqual(row[field], measured[field], `${measured.key} ${field}`);
    }
    assert.equal(row.epoch_conversion, undefined);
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
  assert.equal(unified.get('launchables-myles-g-12b').rank, 7);
  const row = unified.get('starlord-27b-v2.4');
  assert.equal(row.rank, 13);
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
      const tie = Boolean(row.epoch_conversion || previous.epoch_conversion) && gap < threshold;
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

test('current leaders carry comparable-score caveats and token usage through the unified download', () => {
  const capability = artifact.board.capability;
  assert.equal(capability.markers[0].reason, 'epoch-conversion-margin');
  assert.match(capability.leader_wording, /tied within the epoch conversion margin/);
  assert.equal(unified.get(capability.order[0]).leader_status.capability, 'Tie');
  const composite = artifact.board.A;
  assert.equal(composite.markers[0].reason, 'draws-not-equated');
  assert.match(composite.leader_wording, /draws have yet to be equated/);
  assert.equal(unified.get(composite.order[0]).leader_status.A, 'Equating pending');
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
