import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV1858ForBoard } from '../lib/jevbench-v1858-release.mjs';
import { buildE2V1859Categories, E2_NEW_KEYS, readJevbenchV1859ForBoard } from '../lib/jevbench-v1859-release.mjs';

const previous = await readJevbenchV1858ForBoard();
const candidate = await readJevbenchV1859ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.59 appends ten rows on d1221 while preserving v1.8.58 and reference fit', () => {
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

test('v1.8.59 rows retain d1221 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "cogent-large": {
      "answered": 1500,
      "over_10_s": 0,
      "cost": 0.0074793333333333335,
      "licence": "GPL-3.0",
      "pin": "eyed-labs/cogent-large@9b5698601f5f4c62f2ed8acee508ad604cf7b3b3",
      "endpoint": "cpu"
    },
    "tetractys-nano-v3.1.0": {
      "answered": 1463,
      "over_10_s": 0,
      "cost": 0.004443565849206349,
      "licence": "Apache-2.0",
      "pin": "nbKPS/Tetractys-Nano@c2addcead687ce6a241fefa431c0c0e0c6944494",
      "endpoint": "gpu"
    },
    "sleabhac": {
      "answered": 1500,
      "over_10_s": 3,
      "cost": 0.07014096,
      "licence": "Apache-2.0",
      "pin": "plantwaterer/sleabhac@16c4ae279e6391d684ef486853f5b1b9e119b634",
      "endpoint": "gpu"
    },
    "if-yfxj-27b-v4": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.03853780891747822,
      "licence": "CC BY-NC 4.0",
      "pin": "peng12345/IF-YFXJ-27B-v4@b198fc66c61bed69c864f35243352eb4e596d904",
      "endpoint": "gpu"
    },
    "if-yfxj-32b-v2": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.04973557919621749,
      "licence": "Apache-2.0",
      "pin": "peng12345/IF-YFXJ-32B-v2@ee1b7f7c7680d599e32be8d3b89f6572fb2c093d",
      "endpoint": "gpu"
    },
    "classone-gemma4-e2b-r2": {
      "answered": 1500,
      "over_10_s": 3,
      "cost": 0.005270991596560847,
      "licence": "Apache-2.0",
      "pin": "devops-thiago/classone-gemma4-e2b@2ba24ffa7716c132485c6b441b0a34bb723749ac",
      "endpoint": "gpu"
    },
    "classone-gemma4-e4b-r2": {
      "answered": 1500,
      "over_10_s": 3,
      "cost": 0.0073167418708261845,
      "licence": "Apache-2.0",
      "pin": "devops-thiago/classone-gemma4-e4b@b4f6cf185ffe0dd4b1c9ec5040932d1171d64bf9",
      "endpoint": "gpu"
    },
    "classone-qwen3.5-2b-r2": {
      "answered": 1500,
      "over_10_s": 0,
      "cost": 0.005701585898148148,
      "licence": "Apache-2.0",
      "pin": "devops-thiago/classone-qwen3.5-2b@1c7ddace3d493f7d6875995a052a98486e6cc9f0",
      "endpoint": "gpu"
    },
    "classone-qwen3.5-4b-r2": {
      "answered": 1500,
      "over_10_s": 0,
      "cost": 0.008628689146451844,
      "licence": "Apache-2.0",
      "pin": "devops-thiago/classone-qwen3.5-4b@4c491d8a8fc9a70e2e817371b01e848a5bb3bf73",
      "endpoint": "gpu"
    },
    "classone-qwen3.5-9b-r2": {
      "answered": 1500,
      "over_10_s": 0,
      "cost": 0.020850984592983884,
      "licence": "Apache-2.0",
      "pin": "devops-thiago/classone-qwen3.5-9b@d23eff79fab871e68424197b96b9fbd88f22bd7e",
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
  const published = await readJevbenchV1859ForBoard();
  const data = await readJevAllDataInput('v1.8.59-e2');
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
    assert.throws(() => buildE2V1859Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
