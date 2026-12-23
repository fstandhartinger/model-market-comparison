import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1867ForBoard } from '../lib/jevbench-v1867-release.mjs';
import { buildE2V1868Categories, E2_NEW_KEYS, readJevbenchV1868ForBoard } from '../lib/jevbench-v1868-release.mjs';

const previous = await readJevbenchV1867ForBoard();
const candidate = await readJevbenchV1868ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.68 appends four more rows on d1223 while preserving v1.8.67 and reference fit', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  assert.equal(after.artifact.systems.length, before.artifact.systems.length + added.size);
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

test('v1.8.68 rows retain d1223 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "darwin-27b-rsi-decision": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.0392751608599649,
      "licence": "Apache-2.0",
      "pin": "FINAL-Bench/Darwin-27B-RSI-Decision@3c1f243987b516264123bed816b306f1c14d39a2",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true
    },
    "stealth-sheep-27b": {
      "answered": 1500,
      "over_10_s": 3,
      "cost": 0.04754093780965964,
      "licence": "Apache-2.0",
      "pin": "yabel/stealth-sheep-27b@049bac41fc067d4a49e3e4b85b47bc5a27d5ad2b",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true
    },
    "matilda-decision-v1": {
      "answered": 1500,
      "over_10_s": 3,
      "cost": 0.047283961063904534,
      "licence": "Apache-2.0",
      "pin": "Maincode/Matilda-Decision-v1@be4954283ee026a279b01ffe21b7579b10d4465d",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true
    },
    "fovea-2.6b-v0.2": {
      "answered": 1500,
      "over_10_s": 0,
      "cost": 0.028882530091222006,
      "licence": "Apache-2.0",
      "pin": "hectormh/fovea-2.6b@a709cca23c2cd540e091a94ce79270c4205ccc2d",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true
    }
  };
  assert.deepEqual(E2_NEW_KEYS, Object.keys(expected));
  for (const key of E2_NEW_KEYS) {
    const unified = after.artifact.systems.find(item => item.key === key);
    const archive = candidate.epoch2.systems.find(item => item.key === key);
    assert.equal(unified.epoch_conversion, 'e2');
    for (const row of [unified, archive]) {
      assert.equal(row.draw.id, 'v1.6-regular-20261223');
      assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
      assert.equal(row.status.rows, 1500);
      assert.equal(row.status.answered_ok, expected[key].answered);
      assert.equal(row.speed.n, expected[key].timed);
      assert.equal(row.decision_limit.n_over_limit, expected[key].over_10_s);
      assert.ok(Math.abs(row.cost.usd_per_1000 - expected[key].cost) < 1e-12, `${key}: ${row.cost.usd_per_1000}`);
      assert.equal(row.cost.kind, expected[key].kind);
      assert.equal(row.licence, expected[key].licence);
      assert.equal(row.cost.usd_per_1000, Math.min(row.cost.list_usd_per_1000 ?? Infinity, row.cost.gpu_time_usd_per_1000 ?? Infinity));
      const breakdowns = row.v16.breakdowns;
      for (const dimension of ['lang', 'usecase', 'type', 'subject']) {
        assert.ok(Object.values(breakdowns[dimension]).every(cell => cell.score !== null && cell.n >= 30));
      }
      assert.equal(row.paid_fast_lane, expected[key].paid);
      assert.equal(row.model_pin, expected[key].pin);
      assert.equal(row.priority_run, expected[key].paid);
      assert.equal(row.api_flag, expected[key].api);
      assert.equal(row.endpoint_kind, expected[key].endpoint);
      assert.equal(row.ranked, expected[key].ranked);
    }
    const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.equal(Object.keys(topics).length, 7);
    assert.ok([...Object.values(languages), ...Object.values(usecases), ...Object.values(topics)].every(cell => cell.n >= 30));
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV1868ForBoard();
  const data = await readJevAllDataInput('v1.8.68-e2');
  if (candidate.manifest.review.verdict === 'PENDING') {
    assert.equal(published, null);
    assert.equal(data, null);
  } else {
    assert.deepEqual(published.epoch2, candidate.epoch2);
    assert.deepEqual(data.artifact, candidate.epoch2);
    const live = await readUnifiedJevbench();
    assert.equal(Object.keys(live.categoryView.systems[E2_NEW_KEYS[0]].topics).length, 7);
    assert.ok([...added].every(key => live.artifact.systems.some(row => row.key === key)));
  }
  for (const { path, sha256 } of Object.values(candidate.manifest.files)) {
    assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'), sha256);
  }
});

test('the category projection rejects a 29-item language, use-case or subject cell', async () => {
  const { path } = candidate.manifest.files.addendum;
  const source = JSON.parse(await readFile(path));
  for (const dimension of ['lang', 'usecase', 'subject']) {
    const undersampled = structuredClone(source);
    Object.values(undersampled.systems[0].v16.breakdowns[dimension])[0].n = 29;
    assert.throws(() => buildE2V1868Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
