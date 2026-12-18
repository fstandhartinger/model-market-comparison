import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1843ForBoard } from '../lib/jevbench-v1843-release.mjs';
import { E2_NEW_KEYS, readJevbenchV1844ForBoard } from '../lib/jevbench-v1844-release.mjs';

const previous = await readJevbenchV1843ForBoard();
const candidate = await readJevbenchV1844ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.44 appends pplx-decider-v1.3/flash, kudhab, and Valen-Decision-1.5 (27B/9B/4B) on d1216 while preserving v1.8.43 and reference fit', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + 6);
  assert.deepEqual(after.shift, before.shift);
  assert.deepEqual(after.references, before.references);
  for (const [metric, view] of Object.entries(after.artifact.board)) {
    assert.deepEqual(view.order.filter(key => !added.has(key)), before.artifact.board[metric].order);
  }
  for (const row of previous.epoch2.systems) {
    const { rank, ranks, ...previousMeasurement } = row;
    const { rank: rankNow, ranks: ranksNow, ...updatedMeasurement } = candidate.epoch2.systems.find(item => item.key === row.key);
    assert.deepEqual(updatedMeasurement, previousMeasurement);
    assert.deepEqual(candidate.epoch2Categories.systems[row.key], previous.epoch2Categories.systems[row.key]);
  }
});

test('v1.8.44 rows retain d1216 coverage, cost estimates, non-priority flags, and breakdown floors', () => {
  assert.deepEqual(E2_NEW_KEYS, [
    'pplx-decider-v1.3',
    'pplx-decider-flash-v1.3',
    'kudhab',
    'valen-decision-1.5-27b',
    'valen-decision-1.5-9b',
    'valen-decision-1.5-4b',
  ]);
  const expectedCosts = {
    'pplx-decider-v1.3': 0.0378338296883736,
    'pplx-decider-flash-v1.3': 0.007233471574552436,
    'kudhab': 0.04868383840030407,
    'valen-decision-1.5-27b': 0.039058889230737394,
    'valen-decision-1.5-9b': 0.015875576904471663,
    'valen-decision-1.5-4b': 0.007055811957542961,
  };
  for (const key of E2_NEW_KEYS) {
    const unified = after.artifact.systems.find(item => item.key === key);
    const archive = candidate.epoch2.systems.find(item => item.key === key);
    assert.equal(unified.epoch_conversion, 'e2');
    for (const row of [unified, archive]) {
      assert.equal(row.draw.id, 'v1.6-regular-20261216');
      assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
      assert.equal(row.status.rows, 1500);
      assert.equal(row.status.answered_ok, 1497);
      assert.equal(row.speed.n, 1500);
      assert.equal(row.decision_limit.n_over_limit, 0);
      assert.ok(Math.abs(row.cost.usd_per_1000 - expectedCosts[key]) < 1e-12, `${key}: ${row.cost.usd_per_1000}`);
      assert.equal(row.paid_fast_lane, false);
      assert.equal(row.priority_run, false);
      assert.equal(row.api_flag, false);
      assert.equal(row.endpoint_kind, 'gpu');
      assert.equal(row.ranked, true);
    }
    const { languages, usecases } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.ok([...Object.values(languages), ...Object.values(usecases)].every(cell => cell.n >= 30));
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV1844ForBoard();
  const data = await readJevAllDataInput('v1.8.44-e2');
  if (candidate.manifest.review.verdict === 'PENDING') {
    assert.equal(published, null);
    assert.equal(data, null);
  } else {
    assert.deepEqual(published.epoch2, candidate.epoch2);
    assert.deepEqual(data.artifact, candidate.epoch2);
    const live = await readUnifiedJevbench();
    assert.ok([...added].every(key => live.artifact.systems.some(row => row.key === key)));
  }
  for (const { path, sha256 } of Object.values(candidate.manifest.files)) {
    assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'), sha256);
  }
});
