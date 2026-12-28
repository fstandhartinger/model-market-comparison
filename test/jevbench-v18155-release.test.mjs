import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV18154ForBoard } from '../lib/jevbench-v18154-release.mjs';
import { buildE2V18155Categories, E2_NEW_KEYS, readJevbenchV18155ForBoard } from '../lib/jevbench-v18155-release.mjs';

const previous = await readJevbenchV18154ForBoard();
const candidate = await readJevbenchV18155ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.155 appends five more rows on d1223 while preserving v1.8.154 and reference fit', () => {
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

test('v1.8.155 rows retain d1223 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "jpt-0.8b": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.0046231091150793656,
      "licence": "CC BY-NC 4.0",
      "pin": "kirp/jpt-0.8b@1431c0509bbc10772cd59964cc7af5835c8720d6",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "jpt-9b": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.01690694109537354,
      "licence": "CC BY-NC 4.0",
      "pin": "kirp/jpt-9b@9fda2c7f123d36c4789c46c93737e80fc3a6c9fe",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "bielik-one-4b": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.014133988588112115,
      "licence": "Apache-2.0",
      "pin": "speakleash/Bielik-One-4B-r1@567d29b0f15df28794acf0f6187f9216860d4551",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "bielik-one-7b-v3.0": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": null,
      "licence": "Apache-2.0",
      "pin": "speakleash/Bielik-One-7B-v3.0-r1@d2ed2c8cfb243ce8dd91f05ab5b6d7c365b9ad4b",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "unpriced",
      "paid": false,
      "ranked": false,
      "listing": "unranked",
      "not_ranked_because": "Unpriced: we found no public API list price for the base model speakleash/Bielik-Minitron-7B-v3.0-Instruct, and we have no calibrated GPU-time class for Llama models; no price is invented."
    },
    "bielik-one-11b-v3.1": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": null,
      "licence": "Apache-2.0",
      "pin": "speakleash/Bielik-One-11B-v3.1-r1@75a2d83890e3c68bf7fac2fe5bbe2bff6372036c",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "unpriced",
      "paid": false,
      "ranked": false,
      "listing": "unranked",
      "not_ranked_because": "Unpriced: we found no public API list price for the base model speakleash/Bielik-11B-v3.1-Instruct, and we have no calibrated GPU-time class for Llama models; no price is invented."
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
      if (expected[key].cost === null) {
        assert.equal(row.cost.usd_per_1000, null);
      } else {
        assert.ok(Math.abs(row.cost.usd_per_1000 - expected[key].cost) < 1e-12, `${key}: ${row.cost.usd_per_1000}`);
        assert.equal(row.cost.usd_per_1000, Math.min(row.cost.list_usd_per_1000 ?? Infinity, row.cost.gpu_time_usd_per_1000 ?? Infinity));
      }
      assert.equal(row.cost.kind, expected[key].kind);
      assert.equal(row.licence, expected[key].licence);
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
      assert.equal(row.listing, expected[key].listing);
      assert.equal(row.not_ranked_because ?? null, expected[key].not_ranked_because ?? null);
      if (!expected[key].ranked) {
        assert.equal(row.rank, null);
        assert.deepEqual(row.ranks, { A: null, B: null, C: null, capability: null });
      }
      assert.match(row.disclosure, /about 4–5 Capability points/);
    }
    const { languages, usecases, topics } = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(languages).length, 23);
    assert.equal(Object.keys(usecases).length, 20);
    assert.equal(Object.keys(topics).length, 7);
    assert.ok([...Object.values(languages), ...Object.values(usecases), ...Object.values(topics)].every(cell => cell.n >= 30));
  }
});

test('the published downloads and current board match their digest-bound candidate', async () => {
  const published = await readJevbenchV18155ForBoard();
  const data = await readJevAllDataInput('v1.8.155-e2');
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
    assert.throws(() => buildE2V18155Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
