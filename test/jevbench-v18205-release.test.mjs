import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV18204ForBoard } from '../lib/jevbench-v18204-release.mjs';
import { buildE2V18205Categories, E2_REMEASURED_KEYS, readJevbenchV18205ForBoard } from '../lib/jevbench-v18205-release.mjs';

const previous = await readJevbenchV18204ForBoard();
const candidate = await readJevbenchV18205ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const updated = new Set(E2_REMEASURED_KEYS);

test('v1.8.205 re-measures one row in place on d1223 while preserving every other v1.8.204 row and reference fit', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.equal(after.artifact.systems.length, before.artifact.systems.length);
  assert.deepEqual(after.shift, before.shift);
  assert.deepEqual(after.references, before.references);
  for (const [metric, view] of Object.entries(after.artifact.board)) {
    assert.deepEqual(view.order.filter(key => !updated.has(key)), before.artifact.board[metric].order.filter(key => !updated.has(key)));
  }
  assert.deepEqual(candidate.epoch2.systems.map(row => row.key), previous.epoch2.systems.map(row => row.key));
  assert.deepEqual(candidate.epoch2.addendum.new_keys, []);
  assert.deepEqual(candidate.epoch2.addendum.remeasured_keys, [...updated]);
  for (const row of previous.epoch2.systems.filter(item => !updated.has(item.key))) {
    const { rank, ranks, ...previousMeasurement } = row;
    const { rank: rankNow, ranks: ranksNow, ...updatedMeasurement } = candidate.epoch2.systems.find(item => item.key === row.key);
    assert.deepEqual(updatedMeasurement, previousMeasurement);
    assert.deepEqual(candidate.epoch2Categories.systems[row.key], previous.epoch2Categories.systems[row.key]);
  }
});

test('v1.8.205 rows retain d1223 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "piedecision-4b-v1.3": {
      "answered": 1500,
      "over_10_s": 0,
      "cost": 0.00717399621825343,
      "licence": "Apache-2.0",
      "pin": "letoan9319/PieDecision-4B-v1.3@abd52f928ccb32966cd6843e13197fed61fd5fe8",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    }
  };
  assert.deepEqual(E2_REMEASURED_KEYS, Object.keys(expected));
  const old = previous.epoch2.systems.find(item => item.key === E2_REMEASURED_KEYS[0]);
  const now = candidate.epoch2.systems.find(item => item.key === E2_REMEASURED_KEYS[0]);
  assert.deepEqual(now.remeasure.replaces, { board_release: 'v1.8.149', model_pin: old.model_pin, measured_on: '2026-12-28' });
  assert.equal(now.model_pin, old.model_pin);
  assert.equal(old.ranked, false);
  assert.equal(old.listing, 'partial');
  assert.equal(old.status.answered_ok, 1125);
  assert.equal(now.ranked, true);
  assert.equal(now.listing, 'ranked');
  assert.equal(now.not_ranked_because, null);
  assert.equal(now.status.answered_ok, 1500);
  assert.ok(now.rank >= 1 && now.ranks.capability >= 1);
  for (const text of [/Full-coverage re-evaluation \(2 January 2027\)/, /same byte-identical weights/, /cbdb29bf/, /87 of 1,500 items/, /18\.4% on the 87 cut items/, /45\.2% on the 1,413 whole items/, /0\.000000 max probability difference/, /jevbench\.github\.io/]) assert.match(now.disclosure, text);
  for (const key of E2_REMEASURED_KEYS) {
    const unified = after.artifact.systems.find(item => item.key === key);
    const archive = candidate.epoch2.systems.find(item => item.key === key);
    assert.equal(unified.epoch_conversion, 'e2');
    for (const row of [unified, archive]) {
      assert.equal(row.draw.id, 'v1.6-regular-20261223');
      assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
      assert.equal(row.status.rows, 1500);
      assert.equal(row.status.answered_ok, expected[key].answered);
      assert.equal(row.speed.n, expected[key].timed);
      assert.equal(row.decision_limit.n_over_limit, expected[key].over_10_s);
      if (expected[key].cost === null) {
        assert.equal(row.cost.usd_per_1000, null);
      } else {
        assert.ok(Math.abs(row.cost.usd_per_1000 - expected[key].cost) < 1e-12, `${key}: ${row.cost.usd_per_1000}`);
        assert.equal(row.cost.usd_per_1000, Math.min(row.cost.list_usd_per_1000 ?? Infinity, row.cost.gpu_time_usd_per_1000 ?? Infinity));
      }
      assert.equal(row.cost.kind, expected[key].kind);
      assert.equal(row.licence, expected[key].licence);
      const breakdowns = row.v16.breakdowns;
      for (const dimension of ['lang', 'usecase', 'type', 'subject']) {
        assert.ok(Object.values(breakdowns[dimension]).every(cell => cell.score !== null && cell.n >= 30));
      }
      assert.equal(row.paid_fast_lane, expected[key].paid);
      assert.equal(row.model_pin, expected[key].pin);
      assert.equal(row.priority_run, expected[key].paid);
      assert.equal(row.api_flag, expected[key].api);
      assert.equal(row.endpoint_kind, expected[key].endpoint);
      assert.equal(row.ranked, expected[key].ranked);
      assert.equal(row.listing, expected[key].listing);
      assert.equal(row.not_ranked_because ?? null, expected[key].not_ranked_because ?? null);
      if (!expected[key].ranked) {
        assert.equal(row.rank, null);
        assert.deepEqual(row.ranks, { A: null, B: null, C: null, capability: null });
      }
      assert.match(row.disclosure, /about 4–5 Capability points/);
    }
    const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.equal(Object.keys(topics).length, 7);
    assert.ok([...Object.values(languages), ...Object.values(usecases), ...Object.values(topics)].every(cell => cell.n >= 30));
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV18205ForBoard();
  const data = await readJevAllDataInput('v1.8.205-e2');
  if (candidate.manifest.review.verdict === 'PENDING') {
    assert.equal(published, null);
    assert.equal(data, null);
  } else {
    assert.deepEqual(published.epoch2, candidate.epoch2);
    assert.deepEqual(data.artifact, candidate.epoch2);
    const live = await readUnifiedJevbench();
    assert.equal(Object.keys(live.categoryView.systems[E2_REMEASURED_KEYS[0]].topics).length, 7);
    assert.ok([...updated].every(key => live.artifact.systems.some(row => row.key === key)));
  }
  for (const { path, sha256 } of Object.values(candidate.manifest.files)) {
    assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'), sha256);
  }
});

test('the category projection rejects a 29-item language, use-case or subject cell', async () => {
  const { path } = candidate.manifest.files.addendum;
  const source = JSON.parse(await readFile(path));
  for (const dimension of ['lang', 'usecase', 'subject']) {
    const undersampled = structuredClone(source);
    Object.values(undersampled.systems[0].v16.breakdowns[dimension])[0].n = 29;
    assert.throws(() => buildE2V18205Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
