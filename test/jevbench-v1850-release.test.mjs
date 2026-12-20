import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1849ForBoard } from '../lib/jevbench-v1849-release.mjs';
import { E2_NEW_KEYS, readJevbenchV1850ForBoard } from '../lib/jevbench-v1850-release.mjs';

const previous = await readJevbenchV1849ForBoard();
const candidate = await readJevbenchV1850ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.50 appends Starlord-27B-v2.6-EVoD-preview on d1216 while preserving v1.8.49 and reference fit', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + 1);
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

test('v1.8.50 row retains d1216 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  assert.deepEqual(E2_NEW_KEYS, ['starlord-27b-v2.6-evod-preview']);
  const expectedCosts = {
    'starlord-27b-v2.6-evod-preview': 0.12469228,
  };
  const expectedOver10 = {
    'starlord-27b-v2.6-evod-preview': 81,
  };
  for (const key of E2_NEW_KEYS) {
    const unified = after.artifact.systems.find(item => item.key === key);
    const archive = candidate.epoch2.systems.find(item => item.key === key);
    assert.equal(unified.epoch_conversion, 'e2');
    for (const row of [unified, archive]) {
      assert.equal(row.draw.id, 'v1.6-regular-20261216');
      assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
      assert.equal(row.status.rows, 1500);
      assert.equal(row.status.answered_ok, 1500);
      assert.equal(row.speed.n, 1500);
      assert.equal(row.decision_limit.n_over_limit, expectedOver10[key]);
      assert.ok(Math.abs(row.cost.usd_per_1000 - expectedCosts[key]) < 1e-12, `${key}: ${row.cost.usd_per_1000}`);
      assert.equal(row.cost.kind, 'estimate');
      assert.ok(Math.abs(row.cost.gpu_time_usd_per_1000 - 0.4034534830032159) < 1e-12);
      assert.equal(row.cost.usd_per_1000, Math.min(row.cost.list_usd_per_1000, row.cost.gpu_time_usd_per_1000));
      assert.equal(row.paid_fast_lane, true);
      assert.equal(row.priority_run, true);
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
  const published = await readJevbenchV1850ForBoard();
  const data = await readJevAllDataInput('v1.8.50-e2');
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
