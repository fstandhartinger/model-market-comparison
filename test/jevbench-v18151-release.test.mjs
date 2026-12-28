import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV18150ForBoard } from '../lib/jevbench-v18150-release.mjs';
import { buildE2V18151Categories, E2_NEW_KEYS, readJevbenchV18151ForBoard, V18151_TEXT_CORRECTIONS } from '../lib/jevbench-v18151-release.mjs';

const previous = await readJevbenchV18150ForBoard();
const candidate = await readJevbenchV18151ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.151 appends four more rows on d1223 while preserving v1.8.150 and reference fit', () => {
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
    const note = V18151_TEXT_CORRECTIONS[row.key];
    if (note) {
      const text = previousMeasurement.disclosure.replace(note.from, note.to);
      assert.notEqual(text, previousMeasurement.disclosure);
      Object.assign(previousMeasurement, { disclosure: text, disclosures: [text], notes: text, underlying: text });
    }
    assert.deepEqual(updatedMeasurement, previousMeasurement);
    assert.deepEqual(candidate.epoch2Categories.systems[row.key], previous.epoch2Categories.systems[row.key]);
  }
});

test('v1.8.151 rows retain d1223 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "decido-1-max-26b-a4b": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.38445505999999996,
      "licence": "Apache-2.0",
      "pin": "decido-ai/decido-1-max-26b-a4b@5ec8523c2b35f24517d1257c17a0dba364941b07",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "lp-cyber-1.9b": {
      "answered": 1500,
      "over_10_s": 2,
      "cost": 0.0055922405145502644,
      "licence": "CC BY-NC 4.0",
      "pin": "listeningpost/LP-Cyber-1.9B@f38d41c8c3eac76b6a75b16908d81c15ca253a38",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "lp-cyber-4b": {
      "answered": 1500,
      "over_10_s": 3,
      "cost": 0.00908937913783058,
      "licence": "CC BY-NC 4.0",
      "pin": "listeningpost/LP-Cyber-4B@b1565eb324a91555ab6664c6b4f8d6032af32dce",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "lp-cyber-9b": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.023489312815033574,
      "licence": "CC BY-NC 4.0",
      "pin": "listeningpost/LP-Cyber-9B@f15e8c57ba3d8d5820743df40af6c65c37fed4b8",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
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
  const published = await readJevbenchV18151ForBoard();
  const data = await readJevAllDataInput('v1.8.151-e2');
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
    assert.throws(() => buildE2V18151Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
