import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { JEV_LIVE_LICENCE_LABELS } from '../lib/jev-live-licence-labels.mjs';
import { JEV_V16_FROZEN_LIMITS } from '../lib/jevbench-jev-class.mjs';
import { readJevbenchV18185ForBoard } from '../lib/jevbench-v18185-release.mjs';
import { E1_REPRICED_KEYS, E2_RELABELLED_KEYS, readJevbenchV18186ForBoard, repriceE1V18186, withV18186Epochs } from '../lib/jevbench-v18186-release.mjs';

const previous = await readJevbenchV18185ForBoard();
const candidate = await readJevbenchV18186ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.boardArtifact, previous.epoch2).artifact;
const after = buildUnifiedJevbench(candidate.boardArtifact, candidate.epoch2).artifact;
const repriced = new Set(E1_REPRICED_KEYS);
const find = (artifact, key) => artifact.systems.find(row => row.key === key);
const without = (row, fields) => Object.fromEntries(Object.entries(row).filter(([field]) => !fields.includes(field)));
const PLACES = ['rank', 'ranks', 'shared_ranks', 'epoch_ties', 'leader_status'];

test('v1.8.186 prices four October rows with the v1.8.0 GPU-time rule and ranks them', () => {
  // USD per 1,000 decisions, GPU time and list price.
  const expected = { 'jevora-9b-v1': [0.010151, 0.045913], 'kev-9b-v2': [0.012319, 0.061265], 'purplemist-flash-1.0': [0.010429, 0.047171], 'ryotide-gemma': [0.004566, 0.012172] };
  assert.deepEqual([...E1_REPRICED_KEYS], Object.keys(expected));
  for (const key of E1_REPRICED_KEYS) {
    const old = find(previous.boardArtifact, key);
    assert.equal(old.cost.kind, 'unpriced');
    for (const artifact of [candidate.artifact, candidate.boardArtifact, after]) {
      const row = find(artifact, key);
      assert.deepEqual([row.cost.gpu_time_usd_per_1000, row.cost.list_usd_per_1000].map(usd => Number(usd.toFixed(6))), expected[key]);
      assert.equal(row.cost.usd_per_1000, row.cost.gpu_time_usd_per_1000);
      assert.ok(row.cost.usd_per_1000 < JEV_V16_FROZEN_LIMITS.cost);
      assert.ok(Math.abs(row.axes.cost - (100 - 30 * Math.log10(row.cost.usd_per_1000 / 0.001))) < 1e-10);
      assert.ok(['A', 'B', 'C'].every(metric => Number.isFinite(row.scores[metric]) && artifact.board[metric].order.includes(key)));
      assert.deepEqual([row.ranked, row.listing, row.not_ranked_because], [true, 'ranked', null]);
      assert.equal(row.rank_note, undefined);
      assert.doesNotMatch(JSON.stringify(row), /UNPRICED|unpriced|hosted-API|a fixed reasoning setting/i);
      for (const field of ['intelligence', 'calibration', 'speed', 'capability', 'decision_limit', 'draw', 'status', 'model_pin', 'previous', 'validity']) assert.deepEqual(row[field], old[field], `${key} ${field}`);
      for (const axis of ['intelligence', 'calibration', 'speed']) assert.equal(row.axes[axis], old.axes[axis]);
    }
    const { usage } = candidate.repricing.repriced.find(row => row.key === key);
    assert.ok(Math.abs(find(after, key).tokens_per_decision - (usage.input_tokens + usage.output_tokens) / 1485) < 1e-3);
  }
});

test('every other row keeps its values and its order; only places below the four rows move', () => {
  for (const [now, then] of [[candidate.artifact, previous.artifact], [candidate.boardArtifact, previous.boardArtifact], [after, before]]) {
    assert.deepEqual(now.systems.map(row => row.key), then.systems.map(row => row.key));
    assert.equal(now.n_ranked, then.n_ranked + 4);
    for (const [metric, view] of Object.entries(now.board)) {
      assert.deepEqual(view.order.filter(key => !repriced.has(key)), then.board[metric].order);
      assert.deepEqual(view.order.slice(0, 5), then.board[metric].order.slice(0, 5));
    }
  }
  const labels = new Set(E2_RELABELLED_KEYS);
  for (const [now, then] of [[candidate.boardArtifact, previous.boardArtifact], [after, before]]) {
    for (const row of now.systems.filter(item => !repriced.has(item.key) && !labels.has(item.key))) assert.deepEqual(without(row, PLACES), without(find(then, row.key), PLACES));
  }
  assert.equal(before.systems.filter(row => !row.ranked).length - after.systems.filter(row => !row.ranked).length, 4);
});

test('Epoch 2 changes only the licence label and link of LP-Decision-31B', () => {
  const restore = row => E2_RELABELLED_KEYS.includes(row.key) ? { ...row, licence: find(previous.epoch2, row.key).licence, repo: find(previous.epoch2, row.key).repo } : row;
  assert.deepEqual(candidate.epoch2.systems.map(restore), previous.epoch2.systems);
  assert.deepEqual(candidate.epoch2.board, previous.epoch2.board);
  for (const key of E2_RELABELLED_KEYS) for (const field of ['licence', 'repo']) {
    assert.equal(find(candidate.epoch2, key)[field], JEV_LIVE_LICENCE_LABELS[key][field]);
    assert.notEqual(find(previous.epoch2, key)[field], find(candidate.epoch2, key)[field]);
  }
  assert.deepEqual(candidate.epoch2Categories.systems, previous.epoch2Categories.systems);
  assert.deepEqual(candidate.categories.systems, previous.categories.systems);
});

test('repricing refuses a changed price, another revision, a priced row and a second run', () => {
  const change = edit => { const addendum = structuredClone(candidate.repricing); edit(addendum.repriced[0]); return () => repriceE1V18186(previous.boardArtifact, addendum); };
  assert.throws(change(row => { row.cost.usd_per_1000 = 0.009; }), /price jevora-9b-v1/);
  assert.throws(change(row => { row.usage.output_tokens = 1; }), /price jevora-9b-v1/);
  assert.throws(change(row => { row.model_pin = 'other@0'; }), /unpriced row jevora-9b-v1/);
  assert.throws(() => repriceE1V18186(candidate.boardArtifact, candidate.repricing), /unpriced row jevora-9b-v1/);
  const board = withV18186Epochs({ published: previous.artifact, merged: previous.boardArtifact }, candidate);
  assert.deepEqual(board.published.systems, candidate.artifact.systems);
  assert.deepEqual(board.merged.board, candidate.artifact.board);
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV18186ForBoard();
  const data = await readJevAllDataInput('v1.8.186');
  if (candidate.manifest.review.verdict === 'PENDING') {
    assert.equal(published, null);
    assert.equal(data, null);
  } else {
    assert.deepEqual(published.artifact, candidate.artifact);
    assert.deepEqual(data.artifact, candidate.boardArtifact);
    assert.deepEqual((await readJevAllDataInput('v1.8.186-e2')).artifact, candidate.epoch2);
    const live = await readUnifiedJevbench();
    for (const key of E1_REPRICED_KEYS) assert.equal(find(live.artifact, key).ranked, true);
  }
  for (const { path, sha256 } of Object.values(candidate.manifest.files)) {
    assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'), sha256);
  }
});
