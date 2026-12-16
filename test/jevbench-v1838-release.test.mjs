import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1837ForBoard } from '../lib/jevbench-v1837-release.mjs';
import { E2_NEW_KEYS, readJevbenchV1838ForBoard } from '../lib/jevbench-v1838-release.mjs';

const previous = await readJevbenchV1837ForBoard();
const candidate = await readJevbenchV1838ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('Gemini appends one hosted model while preserving the previous version and reference fit', () => {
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

test('Gemini keeps its service error, API cost, recorded usage, and sample floor', () => {
  for (const key of added) {
    const row = after.artifact.systems.find(item => item.key === key);
    assert.equal(row.epoch_conversion, 'e2');
    assert.equal(row.draw.id, 'v1.6-regular-20261209');
    assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
    assert.equal(row.status.rows, 1500);
    assert.equal(row.status.answered_ok, 1499);
    assert.equal(row.decision_limit.n_over_limit, 0);
    assert.equal(row.speed.n, 1500);
    assert.ok(row.cost.usd_per_1000 > 0);
    assert.ok(Math.abs(row.tokens_per_decision - 1387475 / 1500) < 1e-8);
    assert.equal(row.paid_fast_lane, false);
    assert.equal(row.model_pin, 'gemini-decision-2');
    assert.equal(row.endpoint_kind, 'api');
    assert.equal(row.api_flag, true);
    assert.equal(row.ranked, true);
    assert.equal(row.cost.kind, 'list');
    assert.equal(row.cost.usd_per_1000, 0.09249833333333334);
    assert.equal(row.speed.p50_s_raw, row.speed.p50_s_adjusted);
    assert.ok(!candidate.epoch2.v16.ranked_selfhosted.includes(key));
    const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.ok([...Object.values(languages), ...Object.values(usecases)].every(cell => cell.n - 1 >= 30));
    assert.equal(topics, undefined);
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV1838ForBoard();
  const data = await readJevAllDataInput('v1.8.38-e2');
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
