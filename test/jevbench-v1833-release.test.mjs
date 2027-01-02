import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readJevbenchV1832ForBoard } from '../lib/jevbench-v1832-release.mjs';
import * as releaseModule from '../lib/jevbench-v1833-release.mjs';
import { equateCohortRow, jevComposite } from '../lib/jevbench-cohort-merge.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';
import { jevV16ChartRow } from '../lib/jevbench-v15-board.mjs';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';

const previous = await readJevbenchV1832ForBoard();
const release = await releaseModule.readJevbenchV1833ForBoard(process.cwd(), { candidate: true });
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.';
const source = JSON.parse(await readFile(`${prefix}33-clef2.json`));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const get = key => release.epoch2.systems.find(row => row.key === key);

test('v1.8.33: pending publication fails closed and memoizes only the candidate', async () => {
  assert.equal(await releaseModule.readJevbenchV1833ForBoard(process.cwd(), { candidate: true }), release);
  if (release.manifest.review.verdict !== 'PASS') {
    assert.deepEqual(release.manifest.review, { verdict: 'PENDING', engine: 'pending-lead-review', receipt_sha256: '' });
    assert.equal(await releaseModule.hasPublishedJevbenchV1833Release(), false);
    assert.equal(await releaseModule.readJevbenchV1833ForBoard(), null);
    assert.equal(await releaseModule.readV1833AllData(), null);
    assert.equal(await releaseModule.readV1833AllData(process.cwd(), 'e2'), null);
    assert.equal(await readJevAllDataInput('v1.8.33'), null);
    assert.equal(await readJevAllDataInput('v1.8.33-e2'), null);
  } else {
    assert.equal(await releaseModule.hasPublishedJevbenchV1833Release(), true);
    assert.deepEqual((await releaseModule.readJevbenchV1833ForBoard()).artifact, release.artifact);
    const data = await releaseModule.readV1833AllData();
    assert.equal(await releaseModule.readV1833AllData(), data);
    assert.deepEqual((await readJevAllDataInput('v1.8.33-e2')).artifact, release.epoch2);
  }
  await assert.rejects(releaseModule.v1833PublicationFrom({ ...previous, sha256: 'wrong' }, process.cwd(), { candidate: true }), /predecessor/);
});

test('v1.8.33: all 380 E1 rows, scores, costs, ranks and orders match committed v1.8.32', async () => {
  const bytes = await readFile(`${prefix}32-results.json`);
  assert.equal(sha(bytes), 'b660cf452d448c43681be452e6e0652c6ffba54a201545ab1ce9b3a863e211b1');
  const before = JSON.parse(bytes), after = release.artifact;
  assert.equal(after.systems.length, 380);
  for (const field of ['systems', 'board', 'not_measured', 'n_ranked']) assert.deepEqual(after[field], before[field], field);
  for (const key of releaseModule.E2_NEW_KEYS) assert.equal(after.systems.filter(row => row.key === key).length, 0);
  assert.deepEqual(release.boardArtifact.systems, previous.boardArtifact.systems);
});

test('v1.8.33: 17 E2 systems, 16 Composite-ranked, 15 inside frozen caps, with complete ranks', () => {
  const e2 = release.epoch2;
  assert.equal(e2.roster_count, 17); assert.equal(e2.systems.length, 17);
  assert.equal(new Set(e2.systems.map(row => row.key)).size, 17);
  assert.equal(e2.n_ranked, 16); assert.equal(e2.systems.filter(row => row.ranked).length, 16);
  assert.equal(e2.board.capability.order.length, 15);
  const unpriced = get('apus-reflex2-2-d1203');
  assert.equal(unpriced.ranked, false); assert.equal(unpriced.cost.usd_per_1000, null);
  assert.ok(Object.values(unpriced.scores).every(value => value === null));
  assert.ok(Object.values(unpriced.ranks).every(value => value === null));
  assert.equal(get('utopia-r2-v2'), undefined);
  assert.equal(e2.board.capability.order[0], 'torchcast-decision-31b-v1.0');
  assert.equal(e2.board.A.order[0], 'torchcast-decision-4b-v1.3');
  for (const [metric, { order }] of Object.entries(e2.board)) {
    assert.equal(order.length, metric === 'capability' ? 15 : 16);
    order.forEach((key, index) => assert.equal(get(key).ranks[metric], index + 1));
  }
});

test('v1.8.33: all 16 predecessor E2 measurements and disclosures remain verbatim except recomputed ranks', () => {
  for (const old of previous.epoch2.systems) {
    const { rank: oldRank, ranks: oldRanks, ...oldMeasurement } = old;
    const { rank, ranks, ...measurement } = get(old.key);
    assert.deepEqual(measurement, oldMeasurement, old.key);
    assert.deepEqual(release.epoch2Categories.systems[old.key], previous.epoch2Categories.systems[old.key]);
  }
});

test('v1.8.33: exact Clef-2 d1209 values, raw metrics, frozen prices and pinned disclosures', () => {
  const raw = source.systems[0], row = get('clef-2');
  assert.equal(row.capability, 61.13169849134203);
  assert.deepEqual(row.scores, { A: 56.24192708845316, B: 52.29909678580814, C: 39.0568938114258 });
  assert.equal(row.ranks.capability, 10); assert.equal(row.ranks.A, 10);
  assert.equal(row.axes.intelligence, 46.740569151627156); assert.equal(row.axes.calibration, 75.5228278310569);
  assert.deepEqual(row.published_scores, { axes: raw.axes, scores: raw.scores, capability: raw.capability });
  assert.equal(raw.capability, 59.094938732032915);
  assert.deepEqual(raw.scores, { A: 47.82362983606773, B: 43.99848507355751, C: 33.21085405282481 });
  for (const field of ['cost', 'speed', 'decision_limit', 'intelligence', 'calibration', 'status']) assert.deepEqual(row[field], raw[field]);
  assert.equal(row.cost.usd_per_1000, 0.013886308839801853); assert.equal(row.axes.cost, 65.72239540010213);
  assert.equal(row.axes.speed, 81.30267627224578);
  assert.equal(row.speed.p50_s_raw, 0.26065843749984197); assert.equal(row.speed.p50_s_adjusted, 0.671316874999684);
  assert.equal(row.speed.p95_s_adjusted, 1.103582508799809);
  assert.equal(row.status.answered_ok, 1500); assert.equal(row.decision_limit.n_over_limit, 0);
  assert.deepEqual(row.v16.breakdowns, raw.v16.breakdowns);
  assert.deepEqual(row.draw.offset, { I: 3.0613593143942417, C: 1.0121602042239886 });
  const receipt = release.epoch2.epoch_equating.draws.find(draw => draw.draw === releaseModule.E2_NEW_DRAW);
  assert.equal(receipt.receipt_sha256, '35741168f904e2b68be26cd65e6d598fe71eea197d080a84eeccfeed02b1b311');
  assert.deepEqual(row.draw.offset_ci95, receipt.offset_ci95);
  assert.equal(row.draw.id, 'v1.6-regular-20261209'); assert.equal(row.draw.reference_draw, 'v1.6-regular-20261203');
  assert.equal(row.draw.status, 'equated'); assert.equal(row.draw.epoch, 'e2');
  assert.equal(row.draw.g_med, 45.52833044812263); assert.equal(row.draw.release, 'v1.8.33');
  assert.equal(row.draw.ci_basis, 'Measured on the draw before equating; offset uncertainty reported separately.');
  for (const field of ['measured_on', 'last_measured_on']) assert.equal(row[field], '2026-12-14');
  assert.equal(row.draw.measured_on, '2026-12-14'); assert.equal(row.measured_in, 'v1.8.33'); assert.equal(row.paid_fast_lane, false);
  assert.equal(row.model_pin, 'Cloudflare/clef-2@0fe0dd34811ce7402715d7f37ea48ae3147394df');
  assert.equal(row.base_model, 'Qwen/Qwen4-35B-A3B'); assert.equal(row.repo, 'https://huggingface.co/Cloudflare/clef-2');
  assert.equal(row.display, 'Cloudflare Clef-2'); assert.equal(row.author, 'Cloudflare'); assert.equal(row.licence, 'Apache-2.0');
  assert.equal(row.endpoint_kind, 'gpu'); assert.equal(row.api_flag, false); assert.equal(row.api_subset, false);
  for (const text of [row.model_pin, '35B core, 3B active', '20B n-gram embedding', '2B MTP', '1,500/1,500', '0 of 1,500 > 10 s', '37,999.67 tok/s', 'v1.8.0 MoE Qwen 3B-active', 'd1209 equated onto d1203', 'subject-topic radar is omitted']) assert.ok(row.disclosure.includes(text), text);
  for (const [metric, option] of Object.entries(release.epoch2.options)) {
    const weights = Object.fromEntries(Object.entries(option.weights).map(([axis, weight]) => [axis, weight / 100]));
    assert.ok(Math.abs(row.scores[metric] - jevComposite(row.axes, weights, option.intelligence_floor)) < 1e-12);
  }
  const chart = jevV16ChartRow(row); assert.equal(chart.draw.release, 'v1.8.33'); assert.equal(chart.draw.measured_on, '2026-12-14');
});

test('v1.8.33: every one of 17 × 43 category cells has integer n≥30 and raw measured competence', () => {
  const categories = release.epoch2Categories;
  assert.equal(categories.topics, undefined);
  for (const row of release.epoch2.systems) {
    for (const [dim, count, raw] of [['languages', 23, 'lang'], ['usecases', 20, 'usecase']]) {
      const cells = categories.systems[row.key][dim]; assert.equal(Object.keys(cells).length, count);
      for (const [key, cell] of Object.entries(cells)) {
        assert.ok(Number.isInteger(cell.n) && cell.n >= 30 && Number.isFinite(cell.competence));
        if (releaseModule.E2_NEW_KEYS.includes(row.key)) {
          assert.equal(cell.competence, row.v16.breakdowns[raw][key].score);
          assert.equal(cell.n, row.v16.breakdowns[raw][key].n);
        }
      }
    }
  }
  for (const dim of ['languages', 'usecases']) for (const cell of categories[dim]) {
    assert.equal(cell.n, Math.max(...Object.values(categories.systems).map(row => row[dim][cell.key].n)));
  }
  const view = jevbenchCategoryView('v1.8.33', release.epoch2.systems.map(row => row.key), { artifact: categories });
  assert.equal(Object.keys(view.systems).length, 17); assert.equal(Object.keys(view.missing).length, 0);
  assert.deepEqual(view.dims.map(dim => dim.key), ['usecases']);
});

test('v1.8.33: manifest digests are exact; new rows have no family or sealed per-item fields', async () => {
  for (const entry of Object.values(release.manifest.files)) {
    const bytes = await readFile(entry.path); assert.equal(sha(bytes), entry.sha256);
    assert.ok(!/"(?:probs_as_returned|item_id|gold|prompt)"\s*:/.test(bytes.toString()), entry.path);
    // E1 is immutable and already contains legacy family cells; no new E2/source row carries them.
    if (/-(clef2|categories|epoch2-categories)\.json$/.test(entry.path)) assert.ok(!/"family"\s*:/.test(bytes.toString()), entry.path);
  }
  for (const key of releaseModule.E2_NEW_KEYS) assert.ok(!/"family"\s*:/.test(JSON.stringify(get(key))), key);
  assert.equal(release.epoch2.systems.filter(row => Object.hasOwn(row.v16.breakdowns, 'family')).length, 7);
  assert.equal(release.manifest.files.clef2.sha256, 'bc67e36a38ba228301f603e9b71ba68654ba33760f9922d322ea37c2220140fa');
});

test('v1.8.33: frozen v1.8.32 artifacts and All-data retain the 16-system archived snapshot', async () => {
  const manifestBytes = await readFile(`${prefix}32-publication.json`);
  const frozen = JSON.parse(manifestBytes);
  for (const entry of Object.values(frozen.files)) assert.equal(sha(await readFile(entry.path)), entry.sha256);
  assert.equal(frozen.files.epoch2.sha256, '0a2ccfcbba3a0ee8377de863aefd54300fac123a7fed231863512ec8d1c6a635');
  assert.equal(frozen.files.alldata.sha256, 'f506d2c76ff36528e0f051347efe08afd8534db497560760ce56c35993b473ae');
  const oldData = JSON.parse(await readFile(frozen.files.alldata.path));
  const data = JSON.parse(await readFile(release.manifest.files.alldata.path));
  assert.equal(oldData.epochs.e2.artifact.systems.length, 16);
  assert.deepEqual(data.artifact.systems, oldData.artifact.systems);
  assert.deepEqual({ ...data.categoryView, revision: oldData.categoryView.revision }, oldData.categoryView);
  assert.deepEqual(data.epochs.e2.artifact, release.epoch2);
});

test('v1.8.33: Top 5 unchanged for Capability and Composite A/B/C, equated, raw and all LOO offsets', () => {
  const metrics = ['capability', 'A', 'B', 'C'];
  const top = (rows, metric) => rows.filter(row => row.ranked && (metric !== 'capability' || (row.cost.usd_per_1000 <= 0.064594655 && row.speed.p50_s_adjusted <= 1.232957)))
    .sort((a, b) => (metric === 'capability' ? b.capability - a.capability : b.scores[metric] - a.scores[metric]) || a.key.localeCompare(b.key)).slice(0, 5).map(row => row.key);
  for (const metric of metrics) assert.deepEqual(release.epoch2.board[metric].order.slice(0, 5), previous.epoch2.board[metric].order.slice(0, 5));
  // Use raw metrics for every row, not just the new addition.
  const raw = rows => rows.map(row => ({ ...row, ...(row.published_scores ?? {}) }));
  for (const metric of metrics) assert.deepEqual(top(raw(release.epoch2.systems), metric), top(raw(previous.epoch2.systems), metric), `raw ${metric}`);
  const receipt = release.epoch2.epoch_equating.draws.find(draw => draw.draw.endsWith('1209'));
  for (const options of [{ applyEquating: false }, ...Object.values(receipt.sensitivity_leave_one_out).map(offset => ({ offset }))]) {
    const e2 = releaseModule.buildE2V1833Artifact(previous, source, release.epoch2.epoch_equating, options);
    for (const metric of metrics) assert.deepEqual(e2.board[metric].order.slice(0, 5), previous.epoch2.board[metric].order.slice(0, 5));
  }
});

const require = createRequire(import.meta.url), ts = require('typescript'), React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
async function compiled(path, substitutions = {}) {
  const code = ts.transpileModule(await readFile(path, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const module = { exports: {} };
  runInNewContext(code, { module, exports: module.exports, require: name => substitutions[name] ?? require(name), Response, Request, URL, URLSearchParams, Uint8Array }, { filename: path });
  return module.exports;
}

test('v1.8.33: real static pages and board render accurate counts, leaders and versioned links', async () => {
  const tabs = await compiled('components/JevPoolEpochSwitcher.tsx');
  let boardProps;
  const board = await compiled('components/JevPoolEpochBoard.tsx', {
    './JevBenchV16Board': { JevBenchV16Board: props => { boardProps = props; return React.createElement('div', { 'data-e2': props.artifact.systems.length }); } },
    '../lib/jevbench-categories.mjs': { jevbenchCategoryView },
  });
  const html = renderToStaticMarkup(React.createElement(board.JevPoolEpochBoard, { release }));
  for (const pattern of [/17 measured systems/, /16 Composite-ranked/, /15 inside/, /Capability\.<\/strong> Torchcast Decision 31B v1\.0 and APUS-Reflex-v2\.3 are tied within the reported 95% intervals\./, /Composite A\.<\/strong> Torchcast Decision 4B \(v1\.3\) and Torchcast Decision 31B v1\.0 are tied within the reported 95% intervals\./, /v1.8.33\/epoch-2/]) assert.match(html, pattern);
  assert.equal(boardProps.allDataVersion, 'v1.8.33-e2');
  for (const epoch of ['e1', 'e2']) {
    const path = `app/jev-models/v1.8.33/${epoch === 'e2' ? 'epoch-2/' : ''}page.tsx`;
    const relative = epoch === 'e2' ? '../../../..' : '../../..';
    const page = await compiled(path, {
      [`${relative}/lib/jevbench-v1833-release.mjs`]: { readJevbenchV1833ForBoard: async () => release },
      'next/navigation': { notFound: () => { throw new Error('NOT_FOUND'); } },
      [`${relative}/components/JevPoolEpochSwitcher`]: tabs,
      [`${relative}/components/JevPoolEpochBoard`]: board,
      [`${relative}/components/JevBenchArchiveBoard`]: { JevBenchArchiveBoard: () => React.createElement('div', { 'data-e1': true }) },
      [`${relative}/components/JevBenchReleaseVersionNav`]: { JevBenchReleaseVersionNav: () => null },
      [`${relative}/components/JevHistoryLazy`]: { JevHistoryLazy: () => null },
      [`${relative}/components/PageJsonLd`]: { PageJsonLd: () => null },
      [`${relative}/lib/jevbench-categories.mjs`]: { jevbenchCategoryView },
      [`${relative}/lib/seo`]: { seoTitle: value => value },
    });
    assert.ok(page.metadata.description.length <= 160);
    assert.doesNotMatch(await readFile(path, 'utf8'), /searchParams/);
    const rendered = renderToStaticMarkup(await page.default());
    assert.match(rendered, /role="tablist"/);
    assert.match(rendered, epoch === 'e2' ? /data-e2="17"/ : /data-e1="true"/);
  }
});

test('v1.8.33: force-static APIs serve exact candidate epochs and digests, pending routes return 404', async () => {
  for (const epoch of ['e1', 'e2']) {
    const path = `app/api/jevbench/v1.8.33/${epoch === 'e2' ? 'epoch-2/' : ''}route.ts`;
    const name = `${epoch === 'e2' ? '../../../../..' : '../../../..'}/lib/jevbench-v1833-release.mjs`;
    const api = await compiled(path, { [name]: { ...releaseModule, readJevbenchV1833ForBoard: async () => release } });
    assert.equal(api.dynamic, 'force-static');
    const response = await api.GET(); assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Content-SHA256'), epoch === 'e2' ? release.epoch2Sha256 : release.sha256);
    assert.deepEqual(await response.json(), epoch === 'e2' ? release.epoch2 : release.artifact);
    const pending = await compiled(path, { [name]: { ...releaseModule, readJevbenchV1833ForBoard: async () => null } });
    assert.equal((await pending.GET()).status, 404);
  }
});

test('v1.8.33: live E2 reader selects candidate when published and otherwise falls back to v1.8.32', async () => {
  for (const published of [null, release]) {
    let used;
    const page = await compiled('app/jev-models/epoch-2/page.tsx', {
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
      '../../../lib/jevbench-v1833-release.mjs': { readJevbenchV1833ForBoard: async () => published },
      '../../../lib/jevbench-v1832-release.mjs': { readJevbenchV1832ForBoard: async () => previous },
      '../../../lib/jevbench-v1831-release.mjs': { readJevbenchV1831ForBoard: async () => previous.previous },
      'next/navigation': { notFound: () => { throw new Error('NOT_FOUND'); } },
      '../../../components/JevPoolEpochSwitcher': { JevPoolEpochSwitcher: () => null },
      '../../../components/JevPoolEpochBoard': { JevPoolEpochBoard: ({ release }) => { used = release; return null; } },
      '../../../components/JevHistoryLazy': { JevHistoryLazy: () => null },
      '../../../components/PageJsonLd': { PageJsonLd: () => null },
      '../../../lib/seo': { seoTitle: value => value },
    });
    renderToStaticMarkup(await page.default()); assert.equal(used, published ?? previous);
  }
});

test('v1.8.33: middleware redirects both epoch selectors with CORS and preserves /go/', async () => {
  const { NextResponse } = require('next/server');
  const { middleware } = await compiled('middleware.ts', {
    'next/server': { NextResponse },
    './lib/visit-counter': { countRequest: () => { throw new Error('analytics must not run for epoch redirects'); } },
    './lib/umami-pageview.mjs': { clientIdentity: () => null, documentPageview: () => null, sendPageview: async () => {} },
  });
  for (const base of ['/jev-models/v1.8.33', '/api/jevbench/v1.8.33']) {
    for (const epoch of ['e1', 'e2']) {
      const nextUrl = new URL(`https://benchmarkheaven.com${base}?epoch=${epoch}&keep=yes`);
      nextUrl.clone = () => { const url = new URL(nextUrl); url.clone = nextUrl.clone; return url; };
      const response = middleware({ nextUrl, method: 'GET', headers: new Headers({ host: 'benchmarkheaven.com' }) });
      assert.equal(response.status, 307);
      const location = new URL(response.headers.get('location'));
      assert.equal(location.pathname, base + (epoch === 'e2' ? '/epoch-2' : ''));
      assert.equal(location.searchParams.has('epoch'), false); assert.equal(location.searchParams.get('keep'), 'yes');
      if (base.startsWith('/api/')) assert.equal(response.headers.get('access-control-allow-origin'), '*');
    }
  }
  const response = middleware({ nextUrl: new URL('https://benchmarkheaven.com/go/example'), headers: new Headers({ host: 'benchmarkheaven.com' }), method: 'GET' });
  assert.equal(response.headers.get('x-middleware-next'), '1');
});

test('v1.8.33: withV1833Epochs preserves pool_epoch e1 for live /jev-models notes and notes gate v1.8.32 archive', async () => {
  const projected = releaseModule.withV1833Epochs(
    { published: { revision: 'v1.6.1', restated_by: 'v1.8.32' }, merged: { revision: 'v1.6.1', restated_by: 'v1.8.32' } },
    release,
  );
  for (const key of ['published', 'merged']) {
    assert.equal(projected[key].pool_epoch, 'e1');
    assert.equal(projected[key].restated_by, 'v1.8.33');
    assert.equal(projected[key].v1833_sha256, release.sha256);
  }
  const notes = await compiled('components/JevPoolEpochNotes.tsx');
  const v31Html = renderToStaticMarkup(React.createElement(notes.JevPoolEpochNotes, { epoch: 'e2', revision: 'v1.8.32' }));
  const v32Html = renderToStaticMarkup(React.createElement(notes.JevPoolEpochNotes, { epoch: 'e2', revision: 'v1.8.33' }));
  assert.doesNotMatch(v31Html, /From v1\.8\.33/);
  assert.match(v32Html, /From v1\.8\.33/);
  const v31Archive = renderToStaticMarkup(React.createElement(notes.JevPoolEpochNotes, { epoch: 'e2', revision: 'v1.8.31' }));
  assert.doesNotMatch(v31Archive, /From v1\.8\.33/);
});

test('v1.8.33: joint LOO sensitivity re-equates every affected predecessor and new row consistently', () => {
  const top = (rows, metric) => rows.filter(row => row.ranked && (metric !== 'capability' || (row.cost.usd_per_1000 <= 0.064594655 && row.speed.p50_s_adjusted <= 1.232957)))
    .sort((a, b) => (metric === 'capability' ? b.capability - a.capability : b.scores[metric] - a.scores[metric]) || a.key.localeCompare(b.key)).slice(0, 5).map(row => row.key);
  const draws = release.epoch2.epoch_equating.draws;
  const shifts = draw => [draw.offset, ...Object.values(draw.sensitivity_leave_one_out ?? {})];
  const d06 = draws.find(draw => draw.draw.endsWith('1206')), d09 = draws.find(draw => draw.draw.endsWith('1209'));
  let scenarios = 0;
  for (const shift06 of shifts(d06)) for (const shift09 of shifts(d09)) {
    const project = rows => rows.map(row => {
      if (!row.ranked) return row;
      const shift = row.draw.id === d06.draw ? shift06 : row.draw.id === d09.draw ? shift09 : null;
      return shift ? equateCohortRow({ ...row, ...(row.published_scores ?? {}) }, shift, release.epoch2.options) : row;
    });
    for (const metric of ['capability', 'A', 'B', 'C']) assert.deepEqual(top(project(release.epoch2.systems), metric), top(project(previous.epoch2.systems), metric), metric);
    scenarios++;
  }
  assert.equal(scenarios, shifts(d06).length * shifts(d09).length);
});

test('v1.8.33: builders reject forbidden aggregate keys, wrong roster and insufficient category samples', () => {
  const build = value => releaseModule.buildE2V1833Artifact(previous, value, release.epoch2.epoch_equating);
  assert.throws(() => build({ ...source, systems: [] }), /new roster/);
  assert.throws(() => build({ ...source, systems: [{ ...source.systems[0], key: 'other' }] }), /new roster/);
  assert.throws(() => build({ ...source, family: {} }), /aggregate-only/);
  const small = structuredClone(source); Object.values(small.systems[0].v16.breakdowns.lang)[0].n = 29;
  assert.throws(() => releaseModule.buildE2V1833Categories(previous.epoch2Categories, small, release.epoch2), /sample floor/);
});
