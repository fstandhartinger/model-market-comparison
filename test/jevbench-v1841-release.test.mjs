import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1840ForBoard } from '../lib/jevbench-v1840-release.mjs';
import { baseModelFor } from '../lib/jev-base-model.mjs';
import { E2_NEW_KEYS, readJevbenchV1841ForBoard } from '../lib/jevbench-v1841-release.mjs';

const previous = await readJevbenchV1840ForBoard();
const candidate = await readJevbenchV1841ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.41 appends LP-Decision-31B and H2O-Lightning-4B v2.0 rows on d1216 while preserving v1.8.40 and reference fit', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + 3);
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

test('v1.8.41 rows carry d1216 metadata, valid usage/cost, expected over-10s counts, and breakdown floors >= 30', () => {
  const expected = {
    'lp-decision-31b': 4,
    'h2o-lightning-4b-v2.0': 1,
    'h2o-lightning-4b-v2.0-jevbench': 1,
  };
  for (const [key, over10] of Object.entries(expected)) {
    const row = after.artifact.systems.find(item => item.key === key);
    assert.ok(row, `missing row ${key}`);
    assert.equal(row.epoch_conversion, 'e2');
    assert.equal(row.draw.id, 'v1.6-regular-20261216');
    assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
    assert.equal(row.status.rows, 1500);
    assert.equal(row.status.answered_ok, 1500);
    assert.equal(row.speed.n, 1500);
    assert.equal(row.decision_limit.n_over_limit, over10);
    assert.ok(row.cost.usd_per_1000 > 0);
    assert.ok(row.tokens_per_decision > 0);
    assert.equal(row.paid_fast_lane, false);
    assert.equal(row.api_flag, false);
    assert.equal(row.endpoint_kind, 'gpu');
    assert.equal(row.ranked, true);
    const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.ok([...Object.values(languages), ...Object.values(usecases)].every(cell => cell.n >= 30));
    assert.equal(topics, undefined);
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV1841ForBoard();
  const data = await readJevAllDataInput('v1.8.41-e2');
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

test('CR-1011 cites disclosed base models for all v1.8.41 rows and pairs H2O in-sample label with 1 Dec author statement', () => {
  const expectedBase = {
    'lp-decision-31b': {
      label: 'google/gemma-4-31B-it',
      url: 'https://huggingface.co/listeningpost/LP-Decision-31B/blob/3127381cbc6299d4079c7cd786d2af12ecf477a1/README.md',
    },
    'h2o-lightning-4b-v2.0': {
      label: 'Qwen/Qwen3.5-4B',
      url: 'https://huggingface.co/h2oai/h2o-lightning-4b/blob/2e0521ad2d941b98d276bc205c67382a2ceacb3a/README.md',
    },
    'h2o-lightning-4b-v2.0-jevbench': {
      label: 'Qwen/Qwen3.5-4B',
      url: 'https://huggingface.co/h2oai/h2o-lightning-4b/blob/2e0521ad2d941b98d276bc205c67382a2ceacb3a/README.md',
    },
  };
  for (const [key, want] of Object.entries(expectedBase)) {
    const entry = baseModelFor('jevbench', key);
    assert.equal(entry.status, 'disclosed', key);
    assert.equal(entry.label, want.label, key);
    assert.ok(entry.sources.some(source => source.url === want.url), key);
  }
  for (const key of ['h2o-lightning-4b-v2.0', 'h2o-lightning-4b-v2.0-jevbench']) {
    const row = after.artifact.systems.find(item => item.key === key);
    assert.ok(row, key);
    assert.match(row.disclosure, /231 public JevBench items remain labelled in-sample/);
    assert.match(row.disclosure, /Author's statement \(1 Dec 2026\):/);
    assert.match(row.disclosure, /generic sentence matches/);
  }
});
