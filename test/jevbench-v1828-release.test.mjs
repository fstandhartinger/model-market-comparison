import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { readJevbenchV1827ForBoard } from '../lib/jevbench-v1827-release.mjs';
import { readJevbenchV1828ForBoard, v1828BoardInput, v1828PublicationFrom } from '../lib/jevbench-v1828-release.mjs';
import { assertJevbenchRowBreakdownFloor } from './helpers/jevbench-row-breakdown-floor.mjs';
import { assertReleaseHistory } from './helpers/release-history.mjs';
import { jevbenchCategoryView, validateCategoryArtifact } from '../lib/jevbench-categories.mjs';
import { readJevArchiveBoardProps } from '../lib/jevbench-archive-board-input.mjs';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';

const version = 'v1.8.28';
const previous = await readJevbenchV1827ForBoard();
const candidate = await v1828PublicationFrom(previous, process.cwd(), { candidate: true });
const keys = candidate.added.map(row => row.key);

test('the 3 Dec addendum carries the exact predecessor ranks, metrics and hosted APUS wording', async () => {
  assert.deepEqual(keys, ['minimodels-decision-hard-candy-gold']);
  assert.deepEqual(candidate.artifact.systems.filter(row => !keys.includes(row.key)), previous.artifact.systems);
  assert.deepEqual(candidate.artifact.board, previous.artifact.board);
  assert.deepEqual(candidate.artifact.method, previous.artifact.method);
  for (const row of candidate.added) {
    assert.equal(row.ranked, false);
    assert.deepEqual(row.ranks, { A: null, B: null, C: null, capability: null });
    assert.equal(row.v16.n_items, 1500);
  }
  assertJevbenchRowBreakdownFloor({ systems: candidate.added }, 'unranked 3 Dec additions');
  const { draws } = JSON.parse(await readFile('data/jevbench-draw-equating.json'));
  const draw = draws.find(entry => entry.draw === 'v1.6-regular-20261203');
  assertReleaseHistory(assert, draw, ['v1.8.25', 'v1.8.27', version]);
});

test('the addendum gate requires review and the exact predecessor results digest', async () => {
  const published = await readJevbenchV1828ForBoard();
  assert.equal(Boolean(published), candidate.manifest.review.verdict === 'PASS');
  await assert.rejects(v1828PublicationFrom({ ...previous, sha256: 'wrong' }, process.cwd(), { candidate: true }), /predecessor/);
});

test('archive categories keep old cells and omit subject topics only for approved rows', async () => {
  const predecessors = await readJevArchiveBoardProps('v1.8.27');
  const { artifact, categories } = v1828BoardInput(candidate, predecessors);
  assert.equal(categories.revision, artifact.revision);
  assert.deepEqual(Object.fromEntries(Object.entries(categories.systems).filter(([key]) => !keys.includes(key))), predecessors.categories.systems);
  assert.doesNotThrow(() => validateCategoryArtifact(categories, ['topics', 'usecases']));
  const exceptions = JSON.parse(await readFile('data/jevbench-breakdown-exceptions.json')).entries;
  for (const key of keys) {
    assert.equal(categories.systems[key].topics, undefined);
    assert.deepEqual(exceptions.find(row => row.key === key)?.dims, ['topics']);
  }
});

test('All-data exposes the paid unranked addition only when the reviewed candidate is published', async () => {
  const input = await readJevAllDataInput(version);
  if (candidate.manifest.review.verdict !== 'PASS') {
    assert.equal(input, null);
    return;
  }
  const board = await readJevArchiveBoardProps(version);
  const roster = [...new Set([...board.artifact.systems, ...board.artifact.not_measured].map(row => row.key))];
  assert.equal(JSON.stringify(input.artifact), JSON.stringify(board.artifact));
  assert.deepEqual(input.previousKeys, board.previousKeys);
  const categoryView = jevbenchCategoryView(version, roster, { artifact: board.categories });
  assert.equal(JSON.stringify(input.categoryView), JSON.stringify(categoryView));
  for (const key of keys) {
    assert.equal(input.artifact.systems.find(row => row.key === key)?.ranked, false);
    assert.ok(!input.previousKeys.includes(key));
  }
});
