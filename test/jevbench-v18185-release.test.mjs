import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV18184ForBoard } from '../lib/jevbench-v18184-release.mjs';
import { buildE2V18185Categories, E2_REMEASURED_KEYS, readJevbenchV18185ForBoard } from '../lib/jevbench-v18185-release.mjs';

const previous = await readJevbenchV18184ForBoard();
const candidate = await readJevbenchV18185ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const updated = new Set(E2_REMEASURED_KEYS);

test('v1.8.185 re-measures one row in place on d1223 while preserving every other v1.8.184 row and reference fit', () => {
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

test('v1.8.185 rows retain d1223 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "rwkv7-decision-2.9b": {
      "answered": 1500,
      "over_10_s": 0,
      "cost": null,
      "licence": "Apache-2.0",
      "pin": "RWKV-Agent-Lab/RWKV7-Decision-2.9B@a16967bf3d92478806c9842e6c7afb3a75dfafdb",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "unpriced",
      "paid": false,
      "ranked": false,
      "listing": "unranked",
      "not_ranked_because": "Unpriced: we found no public API list price for the base model RWKV/RWKV7-G1l-2.9B-20261031, and we have no calibrated GPU-time class for RWKV models; no price is invented."
    }
  };
  assert.deepEqual(E2_REMEASURED_KEYS, Object.keys(expected));
  const old = previous.epoch2.systems.find(item => item.key === E2_REMEASURED_KEYS[0]);
  const now = candidate.epoch2.systems.find(item => item.key === E2_REMEASURED_KEYS[0]);
  assert.deepEqual(now.remeasure.replaces, { board_release: 'v1.8.159', model_pin: old.model_pin, measured_on: '2026-12-28' });
  assert.notEqual(now.model_pin, old.model_pin);
  assert.ok(Math.abs(now.capability - old.capability) < 0.1);
  for (const text of [/Second measurement, 30 December 2026/, /byte-identical to v1\.0/, /rounding of the new reader, not a better or worse model/, /31 of 1,500 items/, /distilled from TypeSafe Jev 1\.14/, /No cost and no rank/]) assert.match(now.disclosure, text);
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
  const published = await readJevbenchV18185ForBoard();
  const data = await readJevAllDataInput('v1.8.185-e2');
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
    assert.throws(() => buildE2V18185Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
