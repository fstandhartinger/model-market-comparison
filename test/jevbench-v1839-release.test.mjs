import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1838ForBoard } from '../lib/jevbench-v1838-release.mjs';
import { E2_NEW_KEYS, readJevbenchV1839ForBoard } from '../lib/jevbench-v1839-release.mjs';

const previous = await readJevbenchV1838ForBoard();
const candidate = await readJevbenchV1839ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.39 appends four d1216 self-hosted models while preserving v1.8.38 and reference fit', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + 4);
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

test('v1.8.39 rows carry d1216 metadata, valid usage/cost, 10s limit counts, and breakdown sample floors', () => {
  for (const key of added) {
    const row = after.artifact.systems.find(item => item.key === key);
    assert.equal(row.epoch_conversion, 'e2');
    assert.equal(row.draw.id, 'v1.6-regular-20261216');
    assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
    assert.equal(row.status.rows, 1500);
    assert.equal(row.status.answered_ok, 1497);
    assert.equal(row.speed.n, 1500);
    assert.ok(row.cost.usd_per_1000 > 0);
    assert.ok(row.tokens_per_decision > 0);
    assert.equal(row.paid_fast_lane, false);
    assert.equal(row.endpoint_kind, 'gpu');
    assert.equal(row.ranked, true);
    if (key.startsWith('apus-reflex-2.1')) {
      assert.ok(row.decision_limit.n_over_limit === 105 || row.decision_limit.n_over_limit === 107);
    } else {
      assert.equal(row.decision_limit.n_over_limit, 0);
    }
    const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.ok([...Object.values(languages), ...Object.values(usecases)].every(cell => cell.n - 3 >= 30));
    assert.equal(topics, undefined);
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV1839ForBoard();
  const data = await readJevAllDataInput('v1.8.39-e2');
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
