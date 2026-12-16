import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1835ForBoard } from '../lib/jevbench-v1835-release.mjs';
import {
  buildE2V1836Artifact, buildE2V1836Categories, readJevbenchV1836ForBoard,
} from '../lib/jevbench-v1836-release.mjs';

const key = 'starlord-4b-v2.4';
const previous = await readJevbenchV1835ForBoard();
const candidate = await readJevbenchV1836ForBoard(process.cwd(), { candidate: true });
const source = JSON.parse(await readFile(candidate.manifest.files.addendum.path));
const added = source.systems[0];
const measurement = ({ rank, ranks, ...row }) => row;
const findE2 = key => candidate.epoch2.systems.find(row => row.key === key);

test('the priority addendum preserves predecessor measurements and their order', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.deepEqual(source.systems.map(row => row.key), [key]);
  assert.equal(candidate.epoch2.systems.length, previous.epoch2.systems.length + 1);
  assert.equal(candidate.epoch2.n_ranked, previous.epoch2.n_ranked + 1);
  for (const row of previous.epoch2.systems) {
    assert.deepEqual(measurement(findE2(row.key)), measurement(row));
    assert.deepEqual(candidate.epoch2Categories.systems[row.key], previous.epoch2Categories.systems[row.key]);
  }
  for (const [metric, view] of Object.entries(candidate.epoch2.board)) {
    assert.deepEqual(view.order.filter(entry => entry !== key), previous.epoch2.board[metric].order);
  }

  const row = findE2(key);
  assert.equal(row.draw.id, 'v1.6-regular-20261209');
  assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
  assert.deepEqual(row.published_scores, { axes: added.axes, scores: added.scores, capability: added.capability });
  assert.deepEqual(row.cost, added.cost);
  assert.deepEqual(row.speed, added.speed);
  assert.equal(row.status.answered_ok, 1500);
  assert.equal(row.speed.n, 1500);
  assert.equal(row.decision_limit.n_over_limit, 3);
  assert.equal(row.paid_fast_lane, true);
});

test('public sources contain aggregates and every new breakdown meets the sample floor', () => {
  const contaminated = structuredClone(source);
  contaminated.systems[0].family = {};
  assert.throws(() => buildE2V1836Artifact(previous, contaminated, candidate.epoch2.epoch_equating), /aggregate-only source/);
  const undersized = structuredClone(source);
  Object.values(undersized.systems[0].v16.breakdowns.usecase)[0].n = 29;
  assert.throws(() => buildE2V1836Categories(previous.epoch2Categories, undersized, candidate.epoch2), /sample floor/);
  const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
  assert.equal(Object.keys(languages).length, 23);
  assert.equal(Object.keys(usecases).length, 20);
  assert.ok([...Object.values(languages), ...Object.values(usecases)].every(cell => cell.n - 3 >= 30));
  assert.equal(topics, undefined);
});

test('the unified board retains the reference fit and marks the converted priority result', async () => {
  const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
  const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + 1);
  assert.deepEqual(after.shift, before.shift);
  assert.deepEqual(after.references, before.references);
  for (const [metric, view] of Object.entries(after.artifact.board)) {
    assert.deepEqual(view.order.filter(entry => entry !== key), before.artifact.board[metric].order);
  }
  const row = after.artifact.systems.find(row => row.key === key);
  assert.equal(row.epoch_conversion, 'e2');
  assert.equal(row.priority_run, true);
  assert.deepEqual(row.cost, added.cost);
  assert.deepEqual(row.speed, added.speed);
  if (candidate.manifest.review.verdict === 'PASS') {
    const live = await readUnifiedJevbench();
    if (live.artifact.systems.length === after.artifact.systems.length) {
    assert.deepEqual(live.artifact.board, after.artifact.board);
    }
    assert.ok(live.artifact.systems.some(row => row.key === key && row.priority_run));
  }
});

test('the versioned download and board expose the digest-bound release when published', async () => {
  const published = await readJevbenchV1836ForBoard();
  const data = await readJevAllDataInput('v1.8.36-e2');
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
