import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchV18126ForBoard } from '../lib/jevbench-v18126-release.mjs';
import { buildE2V18127Categories, E2_NEW_KEYS, readJevbenchV18127ForBoard, V18127_TEXT_CORRECTIONS } from '../lib/jevbench-v18127-release.mjs';

const previous = await readJevbenchV18126ForBoard();
const candidate = await readJevbenchV18127ForBoard(process.cwd(), { candidate: true });
const before = buildUnifiedJevbench(previous.artifact, previous.epoch2);
const after = buildUnifiedJevbench(candidate.artifact, candidate.epoch2);
const added = new Set(E2_NEW_KEYS);

test('v1.8.127 appends four more rows on d1223 and applies text-only corrections while preserving v1.8.126 and reference fit', () => {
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
    const updated = candidate.epoch2.systems.find(item => item.key === row.key);
    if (V18127_TEXT_CORRECTIONS[row.key]) {
      const { rank, ranks, disclosure, disclosures, notes, underlying, ...previousMeasurement } = row;
      const { rank: rankNow, ranks: ranksNow, disclosure: dNow, disclosures: dsNow, notes: nNow, underlying: uNow, ...updatedMeasurement } = updated;
      assert.deepEqual(updatedMeasurement, previousMeasurement);
      assert.notEqual(dNow, disclosure);
      assert.deepEqual(dsNow, [dNow]);
      assert.equal(nNow, dNow);
      assert.equal(uNow, dNow);
    } else {
      const { rank, ranks, ...previousMeasurement } = row;
      const { rank: rankNow, ranks: ranksNow, ...updatedMeasurement } = updated;
      assert.deepEqual(updatedMeasurement, previousMeasurement);
    }
    assert.deepEqual(candidate.epoch2Categories.systems[row.key], previous.epoch2Categories.systems[row.key]);
  }
  const jina = candidate.epoch2.systems.find(item => item.key === 'jina-decision-v1');
  assert.doesNotMatch(jina.disclosure, /there is no author statement on JevBench items/);
  assert.match(jina.disclosure, /requester of GitHub issue #261, whose GitHub profile says AI Research @ jina-ai/);
  assert.match(candidate.epoch2.systems.find(item => item.key === 'lingdt-decision-fast-1.1-fp8').disclosure, /HTTP 401.*no longer downloadable/);
  assert.match(candidate.epoch2.systems.find(item => item.key === 'laya-gliclass').disclosure, /HTTP 401.*no longer downloadable/);
  assert.match(candidate.epoch2.systems.find(item => item.key === 'polyphonic-v9').disclosure, /16548f3e.*HTTP 404/);
  assert.match(candidate.epoch2.systems.find(item => item.key === 'polyphonic-v11').disclosure, /5dc7214c.*HTTP 404/);
});

test('v1.8.127 rows retain d1223 coverage, cost estimate, 10-second count, priority flags, and breakdown floors', () => {
  const expected = {
    "embeddinggemma-2-typed-decision": {
      "answered": 1499,
      "over_10_s": 0,
      "cost": 0.008829746666666667,
      "licence": "Apache-2.0",
      "pin": "mrm8488/embeddinggemma-2-ft-typed-decision@3d0069b4c56d7a7f505feb53bee90694b2c07845",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "prism": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": null,
      "licence": "Gemma Terms of Use",
      "pin": "daruokta/prism@11da1357e62f7db7729a0aa067ae7d896dc2daba",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "unpriced",
      "paid": false,
      "ranked": false,
      "listing": "unranked",
      "not_ranked_because": "Unpriced: no frozen base-model list price or calibrated GPU-time reference exists for encoder-decoder base google/t5gemma-2-4b-4b (same rule as bongard-mini). Also a weight merge of two other teams' checkpoints (KaLM-Reranker-V1-Large-R2 and bongard-mini) without new backbone training."
    },
    "lgd-branch-4b": {
      "answered": 1497,
      "over_10_s": 0,
      "cost": 0.012028781084387343,
      "licence": "Apache-2.0",
      "pin": "dream-only/lgd-branch-4B@b59efce230f67a3c4b90455c3dc457738fbdd25c",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": true,
      "listing": "ranked",
      "not_ranked_because": null
    },
    "logits-sigma-1-duo": {
      "answered": 1498,
      "over_10_s": 1,
      "cost": 0.126635459549683,
      "licence": "Apache-2.0",
      "pin": "logitshq/Logits-Sigma-1-Duo@a0c1b6e8242916aafdcf9a5a49c1a952cb56e091",
      "endpoint": "gpu",
      "api": false,
      "timed": 1500,
      "kind": "estimate",
      "paid": false,
      "ranked": false,
      "listing": "ensemble",
      "not_ranked_because": "Pair of two existing decision models (KnowLine-31B-Gen1 with a Logits adapter and unchanged d3-ultra), averaged at runtime, so it is listed without a rank."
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
        assert.equal(row.axes.cost, null);
        assert.deepEqual(row.scores, { A: null, B: null, C: null });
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
  const published = await readJevbenchV18127ForBoard();
  const data = await readJevAllDataInput('v1.8.127-e2');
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
    assert.throws(() => buildE2V18127Categories(previous.epoch2Categories, undersampled, candidate.epoch2),
      /sample floor/);
  }
});
