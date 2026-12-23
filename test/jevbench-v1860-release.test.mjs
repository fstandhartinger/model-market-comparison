import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1859ForBoard } from '../lib/jevbench-v1859-release.mjs';
import { buildE2V1860Categories, E2_NEW_KEYS, readJevbenchV1860ForBoard } from '../lib/jevbench-v1860-release.mjs';

const previous = await readJevbenchV1859ForBoard();
const candidate = await readJevbenchV1860ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.60 appends four rows on d1221 while preserving v1.8.59 and reference fit', () => {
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

test('v1.8.60 rows retain d1221 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "yuris-decision": {
      "answered": 1500,
      "over_10_s": 1,
      "cost": 0.11709233307195967,
      "licence": "Apache-2.0",
      "pin": "onyul-ai/YURIS-Decision@a789843dbc89bb66486ef855a28df3987657da5c",
      "endpoint": "gpu"
    },
    "duumvir-decider-31b": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.09781880306327974,
      "licence": "Apache-2.0",
      "pin": "tardellirs/duumvir-decider@924958a9bc008a470ea459c8d83432155f5b5299",
      "endpoint": "gpu"
    },
    "apus-reflex-2.2-loop": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.05258168546375573,
      "licence": "Apache-2.0",
      "pin": "gump2049/APUS-Reflex-2.2-Loop@46de2b92cfe2d58448e331230a08410d7d743020",
      "endpoint": "gpu"
    },
    "apus-reflex-2.2-think": {
      "answered": 1497,
      "over_10_s": 107,
      "cost": 0.4215943011368757,
      "licence": "Apache-2.0",
      "pin": "gump2049/APUS-Reflex-2.2-Think@8ca503b0cb244227992de9e1fd5a6cdb8032ce39",
      "endpoint": "gpu"
    }
  };
  assert.deepEqual(E2_NEW_KEYS, Object.keys(expected));
  for (const key of E2_NEW_KEYS) {
    const unified = after.artifact.systems.find(item => item.key === key);
    const archive = candidate.epoch2.systems.find(item => item.key === key);
    assert.equal(unified.epoch_conversion, 'e2');
    for (const row of [unified, archive]) {
      assert.equal(row.draw.id, 'v1.6-regular-20261221');
      assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
      assert.equal(row.status.rows, 1500);
      assert.equal(row.status.answered_ok, expected[key].answered);
      assert.equal(row.speed.n, 1500);
      assert.equal(row.decision_limit.n_over_limit, expected[key].over_10_s);
      assert.ok(Math.abs(row.cost.usd_per_1000 - expected[key].cost) < 1e-12, `${key}: ${row.cost.usd_per_1000}`);
      assert.equal(row.cost.kind, 'estimate');
      assert.equal(row.licence, expected[key].licence);
      assert.equal(row.cost.usd_per_1000, Math.min(row.cost.list_usd_per_1000 ?? Infinity, row.cost.gpu_time_usd_per_1000 ?? Infinity));
      const breakdowns = row.v16.breakdowns;
      for (const dimension of ['lang', 'usecase', 'type', 'subject']) {
        assert.ok(Object.values(breakdowns[dimension]).every(cell => cell.score !== null && cell.n >= 30));
      }
      assert.equal(row.paid_fast_lane, false);
      assert.equal(row.model_pin, expected[key].pin);
      assert.equal(row.priority_run, false);
      assert.equal(row.api_flag, false);
      assert.equal(row.endpoint_kind, expected[key].endpoint);
      assert.equal(row.ranked, true);
    }
    const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.equal(Object.keys(topics).length, 7);
    assert.ok([...Object.values(languages), ...Object.values(usecases), ...Object.values(topics)].every(cell => cell.n >= 30));
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV1860ForBoard();
  const data = await readJevAllDataInput('v1.8.60-e2');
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
    assert.throws(() => buildE2V1860Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
