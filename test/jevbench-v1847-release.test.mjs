import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { baseModelFor } from '../lib/jev-base-model.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1846ForBoard } from '../lib/jevbench-v1846-release.mjs';
import { E2_NEW_KEYS, readJevbenchV1847ForBoard } from '../lib/jevbench-v1847-release.mjs';

const previous = await readJevbenchV1846ForBoard();
const candidate = await readJevbenchV1847ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.47 appends H2O-Lightning-27B v2.0 (default and JevBench mode) on d1216 while preserving v1.8.46 and reference fit', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + 2);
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

test('v1.8.47 rows retain d1216 coverage, cost estimates, 10-second counts, licence, base-model citations, and breakdown floors', () => {
  assert.deepEqual(E2_NEW_KEYS, ['h2o-lightning-27b-v2.0', 'h2o-lightning-27b-v2.0-jevbench']);
  const expectedCosts = {
    'h2o-lightning-27b-v2.0': 1.4972188854646968,
    'h2o-lightning-27b-v2.0-jevbench': 0.045552794386667546,
  };
  const expectedOver10 = {
    'h2o-lightning-27b-v2.0': 214,
    'h2o-lightning-27b-v2.0-jevbench': 3,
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
      assert.equal(row.paid_fast_lane, false);
      assert.equal(row.priority_run, false);
      assert.equal(row.api_flag, false);
      assert.equal(row.endpoint_kind, 'gpu');
      assert.equal(row.ranked, true);
      assert.match(row.licence, /H2O Model Non-Commercial Licence v1\.1/);
      assert.match(row.disclosure, /H2O Model Non-Commercial Licence v1\.1/);
    }
    const baseEntry = baseModelFor('jevbench', key);
    assert.equal(baseEntry.status, 'disclosed', key);
    assert.equal(baseEntry.label, 'Qwen/Qwen3.8-27B', key);
    const { languages, usecases } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.ok([...Object.values(languages), ...Object.values(usecases)].every(cell => cell.n >= 30));
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV1847ForBoard();
  const data = await readJevAllDataInput('v1.8.47-e2');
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
