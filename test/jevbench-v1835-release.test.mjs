import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1834ForBoard } from '../lib/jevbench-v1834-release.mjs';
import { buildE2V1835Artifact, buildE2V1835Categories, E2_NEW_KEYS, readJevbenchV1835ForBoard } from '../lib/jevbench-v1835-release.mjs';

const previous = await readJevbenchV1834ForBoard();
const candidate = await readJevbenchV1835ForBoard(process.cwd(), { candidate: true });
const source = JSON.parse(await readFile(candidate.manifest.files.addendum.path));
const get = key => candidate.epoch2.systems.find(row => row.key === key);

test('the Forge addendum preserves predecessor measurements and adds two December rows', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  const measurement = ({ rank, ranks, ...row }) => row;
  for (const row of previous.epoch2.systems) {
    assert.deepEqual(measurement(get(row.key)), measurement(row));
    assert.deepEqual(candidate.epoch2Categories.systems[row.key], previous.epoch2Categories.systems[row.key]);
  }
  for (const metric of ['capability', 'A', 'B', 'C']) {
    assert.deepEqual(candidate.epoch2.board[metric].order.slice(0, 5), previous.epoch2.board[metric].order.slice(0, 5));
  }
  assert.equal(candidate.epoch2.systems.length, 22);
  assert.equal(candidate.epoch2.n_ranked, 21);
  for (const raw of source.systems) {
    const row = get(raw.key);
    assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
    assert.equal(row.draw.id, 'v1.6-regular-20261209');
    assert.deepEqual(row.published_scores, { axes: raw.axes, scores: raw.scores, capability: raw.capability });
    assert.deepEqual(row.cost, raw.cost);
    assert.deepEqual(row.speed, raw.speed);
    assert.equal(row.status.answered_ok, 1500);
    assert.equal(row.decision_limit.n_over_limit, 0);
    assert.equal(row.paid_fast_lane, false);
  }
  assert.deepEqual(E2_NEW_KEYS.map(key => get(key).capability.toFixed(2)), ['58.17', '48.98']);
  assert.deepEqual(E2_NEW_KEYS.map(key => get(key).scores.A.toFixed(2)), ['48.84', '19.11']);
});

test('both Forge rows meet the published breakdown sample floor', () => {
  const tainted = structuredClone(source);
  tainted.systems[0].family = {};
  assert.throws(() => buildE2V1835Artifact(previous, tainted, candidate.epoch2.epoch_equating), /aggregate-only source/);
  const undersized = structuredClone(source);
  Object.values(undersized.systems[0].v16.breakdowns.usecase)[0].n = 29;
  assert.throws(() => buildE2V1835Categories(previous.epoch2Categories, undersized, candidate.epoch2), /sample floor/);
  for (const key of E2_NEW_KEYS) {
    const row = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(row.languages).length, 23);
    assert.equal(Object.keys(row.usecases).length, 20);
    assert.ok([...Object.values(row.languages), ...Object.values(row.usecases)].every(cell => cell.n >= 30));
    assert.equal(row.topics, undefined);
  }
});

test('the unified board adds both Forge conversions without changing the reference fit or leaders', async () => {
  const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
  const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + 2);
  assert.deepEqual(after.shift, before.shift);
  assert.deepEqual(after.references, before.references);
  for (const metric of ['capability', 'A', 'B', 'C']) {
    assert.deepEqual(after.artifact.board[metric].order.slice(0, 5), before.artifact.board[metric].order.slice(0, 5));
  }
  for (const key of E2_NEW_KEYS) {
    const row = after.artifact.systems.find(model => model.key === key);
    assert.equal(row.epoch_conversion, 'e2');
    assert.deepEqual(row.cost, get(key).cost);
    assert.deepEqual(row.speed, get(key).speed);
  }
  if (candidate.manifest.review.verdict === 'PASS') {
    const live = await readUnifiedJevbench();
    if (live.artifact.revision === after.artifact.revision) {
      assert.deepEqual(live.artifact.board, after.artifact.board);
    }
    assert.ok(E2_NEW_KEYS.every(key => live.artifact.systems.some(row => row.key === key)));
  }
});

test('the versioned download and board expose the digest-bound release when published', async () => {
  const published = await readJevbenchV1835ForBoard();
  const data = await readJevAllDataInput('v1.8.35-e2');
  if (candidate.manifest.review.verdict === 'PENDING') {
    assert.equal(published, null);
    assert.equal(data, null);
  } else {
    assert.deepEqual(published.epoch2, candidate.epoch2);
    assert.deepEqual(data.artifact, candidate.epoch2);
  }
  for (const { path, sha256 } of Object.values(candidate.manifest.files)) {
    assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'), sha256);
  }
});
