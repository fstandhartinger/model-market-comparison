import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { readJevbenchV1833ForBoard } from '../lib/jevbench-v1833-release.mjs';
import { buildE2V1834Artifact, buildE2V1834Categories, E2_NEW_KEYS, readJevbenchV1834ForBoard } from '../lib/jevbench-v1834-release.mjs';

const previous = await readJevbenchV1833ForBoard();
const candidate = await readJevbenchV1834ForBoard(process.cwd(), { candidate: true });
const source = JSON.parse(await readFile(candidate.manifest.files.addendum.path));
const get = key => candidate.epoch2.systems.find(row => row.key === key);

test('v1.8.34 publication and All data follow the manifest verdict', async () => {
  const published = await readJevbenchV1834ForBoard();
  const data = await readJevAllDataInput('v1.8.34-e2');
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

test('v1.8.34 preserves the previous measurements and ranks the new rows in E2 only', () => {
  for (const field of ['systems', 'board', 'n_ranked', 'not_measured']) {
    assert.deepEqual(candidate.artifact[field], previous.artifact[field]);
  }
  const measurement = ({ rank, ranks, ...row }) => row;
  for (const row of previous.epoch2.systems) {
    assert.deepEqual(measurement(get(row.key)), measurement(row));
    assert.deepEqual(candidate.epoch2Categories.systems[row.key], previous.epoch2Categories.systems[row.key]);
  }
  assert.equal(candidate.epoch2.systems.length, 20);
  assert.equal(candidate.epoch2.n_ranked, 19);
  assert.equal(candidate.epoch2.board.capability.order.length, 18);
  for (const raw of source.systems) {
    const row = get(raw.key);
    assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
    assert.equal(row.draw.id, 'v1.6-regular-20261209');
    assert.deepEqual(row.published_scores, { axes: raw.axes, scores: raw.scores, capability: raw.capability });
    assert.deepEqual(row.cost, raw.cost);
    assert.deepEqual(row.speed, raw.speed);
    assert.equal(row.paid_fast_lane, raw.key === 'starlord-27b-v2.4');
  }
  const paid = get('starlord-27b-v2.4');
  assert.equal(paid.decision_limit.n_over_limit, 5);
  assert.equal(paid.speed.n, 1500);
  assert.equal(paid.status.answered_ok, 1500);
  assert.equal(paid.cost.usd_per_1000, 0.048971441694363134);
  assert.equal(paid.published_scores.capability, 76.56860265453666);
  assert.equal(candidate.epoch2.board.A.order[paid.ranks.A - 1], paid.key);
});

test('v1.8.34 rejects incomplete category coverage or per-item source fields', () => {
  const build = value => buildE2V1834Artifact(previous, value, candidate.epoch2.epoch_equating);
  const tainted = structuredClone(source);
  tainted.systems[0].family = {};
  assert.throws(() => build(tainted), /aggregate-only source/);
  const tooSmall = structuredClone(source);
  Object.values(tooSmall.systems[0].v16.breakdowns.usecase)[0].n = 29;
  assert.throws(() => buildE2V1834Categories(previous.epoch2Categories, tooSmall, candidate.epoch2), /sample floor/);
  for (const key of E2_NEW_KEYS) {
    const row = candidate.epoch2Categories.systems[key];
    assert.equal(Object.keys(row.languages).length, 23);
    assert.equal(Object.keys(row.usecases).length, 20);
    assert.ok([...Object.values(row.languages), ...Object.values(row.usecases)].every(cell => cell.n >= 30));
    assert.equal(row.topics, undefined);
  }
});


test('v1.8.34 renders Capability and Composite interval ties without claiming a unique leader', async () => {
  const require = createRequire(import.meta.url);
  const ts = require('typescript');
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const jsx = await readFile('components/JevPoolEpochBoard.tsx', 'utf8');
  const code = ts.transpileModule(jsx, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const module = { exports: {} };
  const stubs = {
    './JevBenchV16Board': { JevBenchV16Board: () => null },
    '../lib/jevbench-categories.mjs': { jevbenchCategoryView: () => ({}) },
  };
  runInNewContext(code, { module, exports: module.exports, require: name => stubs[name] ?? require(name) });
  const { JevPoolEpochBoard } = module.exports;
  const render = release => renderToStaticMarkup(React.createElement(JevPoolEpochBoard, { release }));
  const current = render(candidate);
  assert.match(current, /Torchcast Decision 31B v1\.0 and Starlord-27B-v2\.4 are tied/);
  assert.match(current, /Torchcast Decision 4B \(v1\.3\) and Torchcast Decision 31B v1\.0 are tied/);
  assert.doesNotMatch(current, /leads Capability|leads Composite A|#1/);
  const changed = structuredClone(candidate);
  const order = changed.epoch2.board.capability.order;
  [order[0], order[1]] = [order[1], order[0]];
  assert.match(render(changed), /Starlord-27B-v2\.4 and Torchcast Decision 31B v1\.0 are tied/);
});
