import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readJevbenchV1830ForBoard } from '../lib/jevbench-v1830-release.mjs';
import * as releaseModule from '../lib/jevbench-v1831-release.mjs';
import { jevComposite } from '../lib/jevbench-cohort-merge.mjs';
import { JEV_V16_FROZEN_LIMITS, JEV_V16_CLASS_OPTIONS, jevClassRows } from '../lib/jevbench-jev-class.mjs';
import { jevV16ChartRow } from '../lib/jevbench-v15-board.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';

const previous = await readJevbenchV1830ForBoard();
const release = await releaseModule.v1831PublicationFrom(previous, process.cwd(), { candidate: true });
const before = previous.artifact; const after = release.artifact; const e2 = release.epoch2;
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const get = key => e2.systems.find(row => row.key === key);

test('v1.8.31: E1 keeps every score, axis, cost, rank and ranked order exactly', () => {
  assert.equal(previous.sha256, '24cbab4afe42f353b2a6de684078f0b5fbf1703605b5139ed059d869c03dc048');
  assert.deepEqual(after.systems.map(row => row.key), before.systems.map(row => row.key));
  assert.deepEqual(after.board, before.board);
  assert.deepEqual(after.not_measured, before.not_measured);
  assert.equal(after.n_ranked, before.n_ranked);
  const projection = artifact => artifact.systems.map(({ key, axes, capability, scores, cost, rank, ranks, v16 }) => ({ key, axes, capability, scores, cost, rank, ranks, breakdowns: v16.breakdowns }));
  assert.equal(sha(projection(before)), sha(projection(after)));
  for (const old of before.systems) {
    const row = after.systems.find(row => row.key === old.key);
    if (!releaseModule.E2_EXISTING_KEYS.includes(row.key)) assert.deepEqual(row, old);
    else { assert.equal(row.ranked, false); assert.match(row.not_ranked_because, /Pool Epoch 2.*not equated.*v1.6.0/); }
  }
  for (const key of releaseModule.E2_ANCHOR_KEYS) assert.deepEqual(after.systems.find(row => row.key === key), before.systems.find(row => row.key === key));
});

test('v1.8.31: exactly 13 distinct E2 systems, 12 ranked and one unpriced', () => {
  assert.deepEqual(new Set(e2.systems.map(row => row.key)), new Set([...releaseModule.E2_ANCHOR_KEYS, ...releaseModule.E2_EXISTING_KEYS]));
  assert.equal(e2.systems.length, 13); assert.equal(e2.n_ranked, 12);
  assert.equal(e2.systems.filter(row => row.ranked).length, 12);
  assert.equal(e2.reference_draw, 'v1.6-regular-20261203'); assert.equal(e2.G_med, 40.185227417569216);
  const row = get('apus-reflex2-2-d1203');
  assert.equal(row.ranked, false); assert.equal(row.cost.usd_per_1000, null); assert.equal(row.axes.cost, null);
  assert.equal(row.jevbench_score, null); assert.ok(Object.values(row.scores).every(value => value === null));
  assert.equal(row.rank, null); assert.ok(Object.values(row.ranks).every(value => value === null));
  for (const { order } of Object.values(e2.board)) assert.ok(!order.includes(row.key));
  assert.ok(e2.systems.filter(row => row.key.startsWith('apus') || ['minimodels-decision-hard-candy-gold', 'vlx-decide-1.0-27b', 'starlord-4b-v2.3-preview', 'cue-reflex-4b-v0.3'].includes(row.key)).every(row => row.paid_fast_lane));
  assert.doesNotMatch(JSON.stringify({ after, e2, categories: release.epoch2Categories }), /utopia-r2-v2/);
});

test('v1.8.31: raw d1203 scores, costs and breakdowns are retained; anchors obey 10 s rule', () => {
  for (const key of releaseModule.E2_EXISTING_KEYS.filter(key => key !== 'vera-large-3o')) {
    const old = before.systems.find(row => row.key === key); const row = get(key);
    for (const field of ['axes', 'scores', 'capability', 'speed', 'cost', 'decision_limit']) assert.deepEqual(row[field], old[field], `${key}: ${field}`);
    assert.deepEqual(row.v16.breakdowns, old.v16.breakdowns);
    assert.deepEqual(release.epoch2Categories.systems[key], previous.categories.systems[key]);
  }
  for (const [key, capability, failures] of [['torchcast-decision-27b', 68.7858, 3], ['h2o-lightning-4b', 61.5533, 0], ['quyet-1-0-large', 61.2064, 0], ['decider-12b', 58.6446, 3]]) {
    const row = get(key); assert.ok(Math.abs(row.capability - capability) < 0.00005);
    assert.equal(row.decision_limit.limit_s, 10); assert.equal(row.decision_limit.n_over_limit, failures);
    assert.match(row.disclosure, new RegExp(`${failures} of 1,500.*failed`));
    assert.equal(row.v16.n_items, 1500);
  }
});

test('v1.8.31: Vera uses additive d1206→d1203 offsets and retains raw published scores', () => {
  const row = get('vera-large-3o'); const raw = before.systems.find(row => row.key === 'vera-large-3o');
  assert.equal(row.axes.intelligence, raw.axes.intelligence + 0.5091244057944664);
  assert.equal(row.axes.calibration, raw.axes.calibration + 0.909134296559138);
  assert.equal(row.capability, (row.axes.intelligence + row.axes.calibration) / 2);
  assert.equal(row.capability, 73.65814177794107);
  assert.deepEqual(row.published_scores, { axes: raw.axes, scores: raw.scores, capability: raw.capability });
  assert.deepEqual(row.cost, raw.cost); assert.deepEqual(row.speed, raw.speed); assert.deepEqual(row.v16.breakdowns, raw.v16.breakdowns);
  for (const [metric, option] of Object.entries(e2.options)) {
    const weights = Object.fromEntries(Object.entries(option.weights).map(([axis, weight]) => [axis, weight / 100]));
    assert.ok(Math.abs(row.scores[metric] - jevComposite(row.axes, weights, option.intelligence_floor)) < 1e-12);
  }
  assert.equal(row.v16.equated, true);
  assert.ok(Math.abs(get('apus-reflex-v2.3').capability - row.capability) < 0.12);
  const d1209 = e2.epoch_equating.draws.find(draw => draw.draw.endsWith('1209'));
  assert.deepEqual(d1209.offset, { I: 3.0613593143942417, C: 1.0121602042239886 });
});

test('v1.8.31: E2 uses identical frozen caps and ranking rules; unpriced/over-cap rows have no Capability rank', () => {
  assert.deepEqual(JEV_V16_FROZEN_LIMITS, { cost: 0.06459465517241379, latency: 1.2329566404223442 });
  const view = jevClassRows(e2.systems.map(jevV16ChartRow), JEV_V16_CLASS_OPTIONS);
  const eligible = view.rows.filter(item => item.inClass && item.row.ranked).map(item => item.row.key);
  assert.deepEqual(e2.board.capability.order, eligible);
  assert.equal(e2.board.capability.order.length, 11);
  assert.equal(get('minimodels-decision-hard-candy-gold').ranks.capability, null);
  for (const [metric, { order }] of Object.entries(e2.board)) {
    order.forEach((key, index) => assert.equal(get(key).ranks[metric], index + 1));
    for (let i = 1; i < order.length; i++) {
      const metricOf = row => metric === 'capability' ? row.capability : row.scores[metric];
      assert.ok(metricOf(get(order[i - 1])) >= metricOf(get(order[i])));
    }
  }
});

test('v1.8.31: every E2 language/use-case cell is measured at n≥30 and no subject-topic radar is fabricated', () => {
  const categories = release.epoch2Categories;
  assert.equal(categories.min_n, 30); assert.equal(categories.topics, undefined);
  for (const row of e2.systems) {
    for (const [dim, expected] of [['languages', 23], ['usecases', 20]]) {
      const cells = Object.values(categories.systems[row.key][dim]); assert.equal(cells.length, expected);
      assert.ok(cells.every(cell => cell.n >= 30 && (cell.coverage_n ?? cell.n) >= 30 && Number.isFinite(cell.competence)));
      if (releaseModule.E2_ANCHOR_KEYS.includes(row.key)) assert.equal(Math.min(...cells.map(cell => cell.n)), dim === 'languages' ? 37 : 39);
    }
  }
  const view = jevbenchCategoryView('v1.8.31', e2.systems.map(row => row.key), { artifact: categories });
  assert.equal(view.minN, 30); assert.equal(view.radarMinN, 30);
  assert.deepEqual(view.dims.map(dim => dim.key), ['usecases']); assert.equal(Object.keys(view.missing).length, 0);
  assert.equal(Object.keys(view.systems).length, 13);
});

test('v1.8.31: E1 draw records and existing releases are retained verbatim; new E2 offsets are isolated', async () => {
  const current = JSON.parse(await readFile('data/jevbench-draw-equating.json'));
  const { pool_epochs, ...e1 } = current;
  assert.equal(sha(e1), 'fc6503374622fbb16346e74e380ee0b7d43dd0a83073837ae8b68690751a716a');
  assert.deepEqual(pool_epochs.e2, e2.epoch_equating);
});

test('v1.8.31: immutable artifacts and All-data contain the same E1 and E2 boards; pending review is fail-closed', async () => {
  const data = JSON.parse(await readFile('data/jevbench-v1.8.31-alldata.json'));
  const oldData = JSON.parse(await readFile('data/jevbench-v1.8.30-alldata.json'));
  assert.deepEqual({ ...data.categoryView, revision: oldData.categoryView.revision }, oldData.categoryView);
  assert.deepEqual(data.artifact, release.boardArtifact); assert.deepEqual(data.epochs.e2.artifact, e2);
  assert.deepEqual(data.epochs.e2.categoryView, jevbenchCategoryView('v1.8.31', e2.systems.map(row => row.key), { artifact: release.epoch2Categories }));
  for (const entry of Object.values(release.manifest.files)) {
    const bytes = await readFile(entry.path); assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256);
  }
  if (release.manifest.review.verdict !== 'PASS') {
    assert.equal(await releaseModule.readJevbenchV1831ForBoard(), null);
    assert.equal(await releaseModule.readV1831AllData(), null);
    assert.equal(await releaseModule.readV1831AllData(process.cwd(), 'e2'), null);
  }
  await assert.rejects(releaseModule.v1831PublicationFrom({ ...previous, sha256: 'wrong' }, process.cwd(), { candidate: true }), /predecessor/);
});

const require = createRequire(import.meta.url); const ts = require('typescript'); const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
async function compiled(path, substitutions = {}) {
  const code = ts.transpileModule(await readFile(new URL(path, import.meta.url), 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const module = { exports: {} };
  runInNewContext(code, { module, exports: module.exports, require: name => substitutions[name] ?? require(name), Response, Request, URL, Uint8Array }, { filename: path });
  return module.exports;
}

test('v1.8.31: the E2 detail page keeps the accessible epoch tabs and the hub dispatches to the unified board', async () => {
  const tabs = await compiled('../components/JevPoolEpochSwitcher.tsx');
  let boardProps;
  const e2Component = await compiled('../components/JevPoolEpochBoard.tsx', {
    './JevBenchV16Board': { JevBenchV16Board: props => { boardProps = props; return React.createElement('div', { 'data-real-e2-board-input': props.artifact.systems.length }); } },
    '../lib/jevbench-categories.mjs': { jevbenchCategoryView },
  });
  const hub = await compiled('../app/jev-models/page.tsx', {
    '../../lib/jevbench-unified.mjs': { readUnifiedJevbench: async () => ({ artifact: release.artifact }) },
    '../../components/JevUnifiedBoard': { JevUnifiedBoard: ({ board }) => React.createElement('div', { 'data-unified-revision': board.artifact.revision }) },
    '../../lib/jevbench-current.mjs': { readCurrentJevbench: async () => previous, CURRENT_JEVBENCH_PAGE: '/jev-models/v1.6.1' },
    '../../components/JevBenchV16ReleaseRoute': { JevBenchV16ReleaseRoute: () => React.createElement('div', { 'data-e1-existing-board': true }) },
    '../../components/JevHistoryLazy': { JevHistoryLazy: () => null },
    '../../components/JevBenchJsonLd': { JevBenchMainJsonLd: () => null },
    '../../lib/seo': { seoTitle: value => value },
  });
  const e2Page = await compiled('../app/jev-models/epoch-2/page.tsx', {
    'next/navigation': { notFound: () => { throw new Error('NOT_FOUND'); } },
    '../../../lib/jevbench-v18210-release.mjs': { readJevbenchV18210ForBoard: async () => null },
    '../../../lib/jevbench-v18209-release.mjs': { readJevbenchV18209ForBoard: async () => null },
    '../../../lib/jevbench-v18208-release.mjs': { readJevbenchV18208ForBoard: async () => null },
    '../../../lib/jevbench-v18207-release.mjs': { readJevbenchV18207ForBoard: async () => null },
    '../../../lib/jevbench-v18206-release.mjs': { readJevbenchV18206ForBoard: async () => null },
    '../../../lib/jevbench-v18205-release.mjs': { readJevbenchV18205ForBoard: async () => null },
    '../../../lib/jevbench-v18204-release.mjs': { readJevbenchV18204ForBoard: async () => null },
    '../../../lib/jevbench-v18203-release.mjs': { readJevbenchV18203ForBoard: async () => null },
    '../../../lib/jevbench-v18202-release.mjs': { readJevbenchV18202ForBoard: async () => null },
    '../../../lib/jevbench-v18201-release.mjs': { readJevbenchV18201ForBoard: async () => null },
    '../../../lib/jevbench-v18200-release.mjs': { readJevbenchV18200ForBoard: async () => null },
    '../../../lib/jevbench-v18199-release.mjs': { readJevbenchV18199ForBoard: async () => null },
    '../../../lib/jevbench-v18198-release.mjs': { readJevbenchV18198ForBoard: async () => null },
    '../../../lib/jevbench-v18197-release.mjs': { readJevbenchV18197ForBoard: async () => null },
    '../../../lib/jevbench-v18196-release.mjs': { readJevbenchV18196ForBoard: async () => null },
    '../../../lib/jevbench-v18195-release.mjs': { readJevbenchV18195ForBoard: async () => null },
    '../../../lib/jevbench-v18194-release.mjs': { readJevbenchV18194ForBoard: async () => null },
    '../../../lib/jevbench-v18193-release.mjs': { readJevbenchV18193ForBoard: async () => null },
    '../../../lib/jevbench-v18192-release.mjs': { readJevbenchV18192ForBoard: async () => null },
    '../../../lib/jevbench-v18191-release.mjs': { readJevbenchV18191ForBoard: async () => null },
    '../../../lib/jevbench-v18190-release.mjs': { readJevbenchV18190ForBoard: async () => null },
    '../../../lib/jevbench-v18189-release.mjs': { readJevbenchV18189ForBoard: async () => null },
    '../../../lib/jevbench-v18188-release.mjs': { readJevbenchV18188ForBoard: async () => null },
    '../../../lib/jevbench-v18187-release.mjs': { readJevbenchV18187ForBoard: async () => null },
    '../../../lib/jevbench-v18186-release.mjs': { readJevbenchV18186ForBoard: async () => null },
    '../../../lib/jevbench-v18185-release.mjs': { readJevbenchV18185ForBoard: async () => null },
    '../../../lib/jevbench-v18184-release.mjs': { readJevbenchV18184ForBoard: async () => null },
    '../../../lib/jevbench-v18183-release.mjs': { readJevbenchV18183ForBoard: async () => null },
    '../../../lib/jevbench-v18182-release.mjs': { readJevbenchV18182ForBoard: async () => null },
    '../../../lib/jevbench-v18181-release.mjs': { readJevbenchV18181ForBoard: async () => null },
    '../../../lib/jevbench-v18180-release.mjs': { readJevbenchV18180ForBoard: async () => null },
    '../../../lib/jevbench-v18179-release.mjs': { readJevbenchV18179ForBoard: async () => null },
    '../../../lib/jevbench-v18178-release.mjs': { readJevbenchV18178ForBoard: async () => null },
    '../../../lib/jevbench-v18177-release.mjs': { readJevbenchV18177ForBoard: async () => null },
    '../../../lib/jevbench-v18176-release.mjs': { readJevbenchV18176ForBoard: async () => null },
    '../../../lib/jevbench-v18175-release.mjs': { readJevbenchV18175ForBoard: async () => null },
    '../../../lib/jevbench-v18174-release.mjs': { readJevbenchV18174ForBoard: async () => null },
    '../../../lib/jevbench-v18173-release.mjs': { readJevbenchV18173ForBoard: async () => null },
    '../../../lib/jevbench-v18172-release.mjs': { readJevbenchV18172ForBoard: async () => null },
    '../../../lib/jevbench-v18171-release.mjs': { readJevbenchV18171ForBoard: async () => null },
    '../../../lib/jevbench-v18170-release.mjs': { readJevbenchV18170ForBoard: async () => null },
    '../../../lib/jevbench-v18169-release.mjs': { readJevbenchV18169ForBoard: async () => null },
    '../../../lib/jevbench-v18168-release.mjs': { readJevbenchV18168ForBoard: async () => null },
    '../../../lib/jevbench-v18167-release.mjs': { readJevbenchV18167ForBoard: async () => null },
    '../../../lib/jevbench-v18166-release.mjs': { readJevbenchV18166ForBoard: async () => null },
    '../../../lib/jevbench-v18165-release.mjs': { readJevbenchV18165ForBoard: async () => null },
    '../../../lib/jevbench-v18164-release.mjs': { readJevbenchV18164ForBoard: async () => null },
    '../../../lib/jevbench-v18163-release.mjs': { readJevbenchV18163ForBoard: async () => null },
    '../../../lib/jevbench-v18162-release.mjs': { readJevbenchV18162ForBoard: async () => null },
    '../../../lib/jevbench-v18161-release.mjs': { readJevbenchV18161ForBoard: async () => null },
    '../../../lib/jevbench-v18160-release.mjs': { readJevbenchV18160ForBoard: async () => null },
    '../../../lib/jevbench-v18159-release.mjs': { readJevbenchV18159ForBoard: async () => null },
    '../../../lib/jevbench-v18158-release.mjs': { readJevbenchV18158ForBoard: async () => null },
    '../../../lib/jevbench-v18157-release.mjs': { readJevbenchV18157ForBoard: async () => null },
    '../../../lib/jevbench-v18156-release.mjs': { readJevbenchV18156ForBoard: async () => null },
    '../../../lib/jevbench-v18155-release.mjs': { readJevbenchV18155ForBoard: async () => null },
    '../../../lib/jevbench-v18154-release.mjs': { readJevbenchV18154ForBoard: async () => null },
    '../../../lib/jevbench-v18153-release.mjs': { readJevbenchV18153ForBoard: async () => null },
    '../../../lib/jevbench-v18152-release.mjs': { readJevbenchV18152ForBoard: async () => null },
    '../../../lib/jevbench-v18151-release.mjs': { readJevbenchV18151ForBoard: async () => null },
    '../../../lib/jevbench-v18150-release.mjs': { readJevbenchV18150ForBoard: async () => null },
    '../../../lib/jevbench-v18149-release.mjs': { readJevbenchV18149ForBoard: async () => null },
    '../../../lib/jevbench-v18148-release.mjs': { readJevbenchV18148ForBoard: async () => null },
    '../../../lib/jevbench-v18147-release.mjs': { readJevbenchV18147ForBoard: async () => null },
    '../../../lib/jevbench-v18146-release.mjs': { readJevbenchV18146ForBoard: async () => null },
    '../../../lib/jevbench-v18145-release.mjs': { readJevbenchV18145ForBoard: async () => null },
    '../../../lib/jevbench-v18144-release.mjs': { readJevbenchV18144ForBoard: async () => null },
    '../../../lib/jevbench-v18143-release.mjs': { readJevbenchV18143ForBoard: async () => null },
    '../../../lib/jevbench-v18142-release.mjs': { readJevbenchV18142ForBoard: async () => null },
    '../../../lib/jevbench-v18141-release.mjs': { readJevbenchV18141ForBoard: async () => null },
    '../../../lib/jevbench-v18140-release.mjs': { readJevbenchV18140ForBoard: async () => null },
    '../../../lib/jevbench-v18139-release.mjs': { readJevbenchV18139ForBoard: async () => null },
    '../../../lib/jevbench-v18138-release.mjs': { readJevbenchV18138ForBoard: async () => null },
    '../../../lib/jevbench-v18137-release.mjs': { readJevbenchV18137ForBoard: async () => null },
    '../../../lib/jevbench-v18136-release.mjs': { readJevbenchV18136ForBoard: async () => null },
    '../../../lib/jevbench-v18135-release.mjs': { readJevbenchV18135ForBoard: async () => null },
    '../../../lib/jevbench-v18134-release.mjs': { readJevbenchV18134ForBoard: async () => null },
    '../../../lib/jevbench-v18133-release.mjs': { readJevbenchV18133ForBoard: async () => null },
    '../../../lib/jevbench-v18132-release.mjs': { readJevbenchV18132ForBoard: async () => null },
    '../../../lib/jevbench-v18131-release.mjs': { readJevbenchV18131ForBoard: async () => null },
    '../../../lib/jevbench-v18130-release.mjs': { readJevbenchV18130ForBoard: async () => null },
    '../../../lib/jevbench-v18129-release.mjs': { readJevbenchV18129ForBoard: async () => null },
    '../../../lib/jevbench-v18128-release.mjs': { readJevbenchV18128ForBoard: async () => null },
    '../../../lib/jevbench-v18127-release.mjs': { readJevbenchV18127ForBoard: async () => null },
    '../../../lib/jevbench-v18126-release.mjs': { readJevbenchV18126ForBoard: async () => null },
    '../../../lib/jevbench-v18125-release.mjs': { readJevbenchV18125ForBoard: async () => null },
    '../../../lib/jevbench-v18124-release.mjs': { readJevbenchV18124ForBoard: async () => null },
    '../../../lib/jevbench-v18123-release.mjs': { readJevbenchV18123ForBoard: async () => null },
    '../../../lib/jevbench-v18122-release.mjs': { readJevbenchV18122ForBoard: async () => null },
    '../../../lib/jevbench-v18121-release.mjs': { readJevbenchV18121ForBoard: async () => null },
    '../../../lib/jevbench-v18120-release.mjs': { readJevbenchV18120ForBoard: async () => null },
    '../../../lib/jevbench-v18119-release.mjs': { readJevbenchV18119ForBoard: async () => null },
    '../../../lib/jevbench-v18118-release.mjs': { readJevbenchV18118ForBoard: async () => null },
    '../../../lib/jevbench-v18117-release.mjs': { readJevbenchV18117ForBoard: async () => null },
    '../../../lib/jevbench-v18116-release.mjs': { readJevbenchV18116ForBoard: async () => null },
    '../../../lib/jevbench-v18115-release.mjs': { readJevbenchV18115ForBoard: async () => null },
    '../../../lib/jevbench-v18114-release.mjs': { readJevbenchV18114ForBoard: async () => null },
    '../../../lib/jevbench-v18113-release.mjs': { readJevbenchV18113ForBoard: async () => null },
    '../../../lib/jevbench-v18112-release.mjs': { readJevbenchV18112ForBoard: async () => null },
    '../../../lib/jevbench-v18111-release.mjs': { readJevbenchV18111ForBoard: async () => null },
    '../../../lib/jevbench-v18110-release.mjs': { readJevbenchV18110ForBoard: async () => null },
    '../../../lib/jevbench-v18109-release.mjs': { readJevbenchV18109ForBoard: async () => null },
    '../../../lib/jevbench-v18108-release.mjs': { readJevbenchV18108ForBoard: async () => null },
    '../../../lib/jevbench-v18107-release.mjs': { readJevbenchV18107ForBoard: async () => null },
    '../../../lib/jevbench-v18106-release.mjs': { readJevbenchV18106ForBoard: async () => null },
    '../../../lib/jevbench-v18105-release.mjs': { readJevbenchV18105ForBoard: async () => null },
    '../../../lib/jevbench-v18104-release.mjs': { readJevbenchV18104ForBoard: async () => null },
    '../../../lib/jevbench-v18103-release.mjs': { readJevbenchV18103ForBoard: async () => null },
    '../../../lib/jevbench-v18102-release.mjs': { readJevbenchV18102ForBoard: async () => null },
    '../../../lib/jevbench-v18101-release.mjs': { readJevbenchV18101ForBoard: async () => null },
    '../../../lib/jevbench-v18100-release.mjs': { readJevbenchV18100ForBoard: async () => null },
    '../../../lib/jevbench-v1899-release.mjs': { readJevbenchV1899ForBoard: async () => null },
    '../../../lib/jevbench-v1898-release.mjs': { readJevbenchV1898ForBoard: async () => null },
    '../../../lib/jevbench-v1897-release.mjs': { readJevbenchV1897ForBoard: async () => null },
    '../../../lib/jevbench-v1896-release.mjs': { readJevbenchV1896ForBoard: async () => null },
    '../../../lib/jevbench-v1895-release.mjs': { readJevbenchV1895ForBoard: async () => null },
    '../../../lib/jevbench-v1894-release.mjs': { readJevbenchV1894ForBoard: async () => null },
    '../../../lib/jevbench-v1893-release.mjs': { readJevbenchV1893ForBoard: async () => null },
    '../../../lib/jevbench-v1892-release.mjs': { readJevbenchV1892ForBoard: async () => null },
    '../../../lib/jevbench-v1891-release.mjs': { readJevbenchV1891ForBoard: async () => null },
    '../../../lib/jevbench-v1890-release.mjs': { readJevbenchV1890ForBoard: async () => null },
    '../../../lib/jevbench-v1889-release.mjs': { readJevbenchV1889ForBoard: async () => null },
    '../../../lib/jevbench-v1888-release.mjs': { readJevbenchV1888ForBoard: async () => null },
    '../../../lib/jevbench-v1887-release.mjs': { readJevbenchV1887ForBoard: async () => null },
    '../../../lib/jevbench-v1886-release.mjs': { readJevbenchV1886ForBoard: async () => null },
    '../../../lib/jevbench-v1885-release.mjs': { readJevbenchV1885ForBoard: async () => null },
    '../../../lib/jevbench-v1884-release.mjs': { readJevbenchV1884ForBoard: async () => null },
    '../../../lib/jevbench-v1883-release.mjs': { readJevbenchV1883ForBoard: async () => null },
    '../../../lib/jevbench-v1882-release.mjs': { readJevbenchV1882ForBoard: async () => null },
    '../../../lib/jevbench-v1881-release.mjs': { readJevbenchV1881ForBoard: async () => null },
    '../../../lib/jevbench-v1880-release.mjs': { readJevbenchV1880ForBoard: async () => null },
    '../../../lib/jevbench-v1879-release.mjs': { readJevbenchV1879ForBoard: async () => null },
    '../../../lib/jevbench-v1878-release.mjs': { readJevbenchV1878ForBoard: async () => null },
    '../../../lib/jevbench-v1877-release.mjs': { readJevbenchV1877ForBoard: async () => null },
    '../../../lib/jevbench-v1876-release.mjs': { readJevbenchV1876ForBoard: async () => null },
    '../../../lib/jevbench-v1875-release.mjs': { readJevbenchV1875ForBoard: async () => null },
    '../../../lib/jevbench-v1874-release.mjs': { readJevbenchV1874ForBoard: async () => null },
    '../../../lib/jevbench-v1873-release.mjs': { readJevbenchV1873ForBoard: async () => null },
    '../../../lib/jevbench-v1872-release.mjs': { readJevbenchV1872ForBoard: async () => null },
    '../../../lib/jevbench-v1871-release.mjs': { readJevbenchV1871ForBoard: async () => null },
    '../../../lib/jevbench-v1870-release.mjs': { readJevbenchV1870ForBoard: async () => null },
    '../../../lib/jevbench-v1869-release.mjs': { readJevbenchV1869ForBoard: async () => null },
    '../../../lib/jevbench-v1868-release.mjs': { readJevbenchV1868ForBoard: async () => null },
    '../../../lib/jevbench-v1867-release.mjs': { readJevbenchV1867ForBoard: async () => null },
    '../../../lib/jevbench-v1866-release.mjs': { readJevbenchV1866ForBoard: async () => null },
    '../../../lib/jevbench-v1865-release.mjs': { readJevbenchV1865ForBoard: async () => null },
    '../../../lib/jevbench-v1864-release.mjs': { readJevbenchV1864ForBoard: async () => null },
    '../../../lib/jevbench-v1863-release.mjs': { readJevbenchV1863ForBoard: async () => null },
    '../../../lib/jevbench-v1862-release.mjs': { readJevbenchV1862ForBoard: async () => null },
    '../../../lib/jevbench-v1861-release.mjs': { readJevbenchV1861ForBoard: async () => null },
    '../../../lib/jevbench-v1860-release.mjs': { readJevbenchV1860ForBoard: async () => null },
    '../../../lib/jevbench-v1859-release.mjs': { readJevbenchV1859ForBoard: async () => null },
    '../../../lib/jevbench-v1858-release.mjs': { readJevbenchV1858ForBoard: async () => null },
    '../../../lib/jevbench-v1857-release.mjs': { readJevbenchV1857ForBoard: async () => null },
    '../../../lib/jevbench-v1856-release.mjs': { readJevbenchV1856ForBoard: async () => null },
    '../../../lib/jevbench-v1855-release.mjs': { readJevbenchV1855ForBoard: async () => null },
    '../../../lib/jevbench-v1854-release.mjs': { readJevbenchV1854ForBoard: async () => null },
    '../../../lib/jevbench-v1853-release.mjs': { readJevbenchV1853ForBoard: async () => null },
    '../../../lib/jevbench-v1852-release.mjs': { readJevbenchV1852ForBoard: async () => null },
    '../../../lib/jevbench-v1851-release.mjs': { readJevbenchV1851ForBoard: async () => null },
    '../../../lib/jevbench-v1850-release.mjs': { readJevbenchV1850ForBoard: async () => null },
    '../../../lib/jevbench-v1849-release.mjs': { readJevbenchV1849ForBoard: async () => null },
    '../../../lib/jevbench-v1848-release.mjs': { readJevbenchV1848ForBoard: async () => null },
    '../../../lib/jevbench-v1847-release.mjs': { readJevbenchV1847ForBoard: async () => null },
    '../../../lib/jevbench-v1846-release.mjs': { readJevbenchV1846ForBoard: async () => null },
    '../../../lib/jevbench-v1845-release.mjs': { readJevbenchV1845ForBoard: async () => null },
    '../../../lib/jevbench-v1844-release.mjs': { readJevbenchV1844ForBoard: async () => null },
    '../../../lib/jevbench-v1843-release.mjs': { readJevbenchV1843ForBoard: async () => null },
    '../../../lib/jevbench-v1842-release.mjs': { readJevbenchV1842ForBoard: async () => null },
    '../../../lib/jevbench-v1841-release.mjs': { readJevbenchV1841ForBoard: async () => null },
    '../../../lib/jevbench-v1840-release.mjs': { readJevbenchV1840ForBoard: async () => null },
    '../../../lib/jevbench-v1839-release.mjs': { readJevbenchV1839ForBoard: async () => null },
    '../../../lib/jevbench-v1838-release.mjs': { readJevbenchV1838ForBoard: async () => null },
    '../../../lib/jevbench-v1837-release.mjs': { readJevbenchV1837ForBoard: async () => null },
    '../../../lib/jevbench-v1836-release.mjs': { readJevbenchV1836ForBoard: async () => null },
    '../../../lib/jevbench-v1835-release.mjs': { readJevbenchV1835ForBoard: async () => null },
    '../../../lib/jevbench-v1834-release.mjs': { readJevbenchV1834ForBoard: async () => null },
    '../../../lib/jevbench-v1833-release.mjs': { readJevbenchV1833ForBoard: async () => null },
    '../../../lib/jevbench-v1832-release.mjs': { readJevbenchV1832ForBoard: async () => null },
    '../../../lib/jevbench-v1831-release.mjs': { readJevbenchV1831ForBoard: async () => release },
    '../../../components/JevPoolEpochSwitcher': tabs,
    '../../../components/JevPoolEpochBoard': e2Component,
    '../../../components/JevHistoryLazy': { JevHistoryLazy: () => null },
    '../../../components/PageJsonLd': { PageJsonLd: () => null },
    '../../../lib/seo': { seoTitle: value => value },
  });
  const hubHtml = renderToStaticMarkup(await hub.default());
  assert.match(hubHtml, /data-unified-revision="v1\.8\.31"/);
  assert.doesNotMatch(hubHtml, /data-e1-existing-board|role="tablist"/);
  const html = renderToStaticMarkup(await e2Page.default());
  assert.match(html, /role="tablist"/); assert.match(html, /aria-selected="true"/); assert.match(html, /aria-labelledby="jev-epoch-e2"/);
  assert.match(html, /href="\/jev-models"/);
  assert.match(html, /href="\/jev-models\/v1\.8\.31"/);
  assert.match(html, /href="\/jev-models\/v1\.8\.31\/epoch-2"/);
  assert.match(html, /href="\/api\/jevbench\/v1\.8\.31\/epoch-2"/);
  assert.match(html, /12 Composite-ranked · 11 inside the Jev-class caps/);
  assert.match(html, /Capability\.<\/strong> APUS-Reflex-v2\.3 and Vera Large 3o are tied within the reported 95% intervals\./);
  assert.match(html, /href="#jev16-method"/);
  assert.match(html, /data-real-e2-board-input="13"/); assert.doesNotMatch(html, /data-e1-existing-board/);
  assert.deepEqual(boardProps.artifact, e2); assert.equal(boardProps.allDataVersion, 'v1.8.31-e2');
  assert.equal(boardProps.scope, 'all'); assert.equal(Object.keys(boardProps.comparisonCategories.systems).length, 13);
  const source = await readFile('components/JevBenchV16Board.tsx', 'utf8');
  for (const component of ['JevBenchV16Charts', 'JevScoreChart', 'JevCompareV15', 'LanguageView', 'JevV15AllDataGrid', 'Method']) assert.ok(source.includes(`<${component}`));
  const notes = await compiled('../components/JevPoolEpochNotes.tsx');
  const noteHtml = renderToStaticMarkup(React.createElement(notes.JevPoolEpochNotes, { epoch: 'e2', revision: 'v1.8.31' }));
  for (const pattern of [/7–10/, /2–3/, /0.12/, /40.19/, /45.53/, /15 d1122/, /Subject-topic radar is omitted/, /score_v16/, /0\.15/]) assert.match(noteHtml, pattern);
});

test('v1.8.31: static API routes are force-static and return each immutable epoch with its digest', async () => {
  const apiE1 = await compiled('../app/api/jevbench/v1.8.31/route.ts', {
    '../../../../lib/jevbench-v1831-release.mjs': { ...releaseModule, readJevbenchV1831ForBoard: async () => release },
  });
  const apiE2 = await compiled('../app/api/jevbench/v1.8.31/epoch-2/route.ts', {
    '../../../../../lib/jevbench-v1831-release.mjs': { ...releaseModule, readJevbenchV1831ForBoard: async () => release },
  });
  for (const [mod, expected, digest] of [[apiE1, after, release.sha256], [apiE2, e2, release.epoch2Sha256]]) {
    assert.equal(mod.dynamic, 'force-static');
    const response = await mod.GET();
    assert.equal(response.status, 200); assert.equal(response.headers.get('X-Content-SHA256'), digest); assert.deepEqual(await response.json(), expected);
  }
  const mw = await readFile('middleware.ts', 'utf8');
  assert.match(mw, /path === "\/jev-models" \|\| path === "\/jev-models\/v1\.8\.31"/);
  assert.match(mw, /path === "\/api\/jevbench\/v1\.8\.31"/);
});
