import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { readJevbenchV150Release, readJevbenchV151Release, readJevbenchV152Release } from '../lib/jevbench-v15-release.mjs';
import { jevV15Composite } from '../lib/jevbench-v15-preview.mjs';
import { jevV15BoardScore, jevV15SliderPresets, jevV15BoardRow, jevV15CompareRow, jevV15BoardSystem } from '../lib/jevbench-v15-board.mjs';
import { jevClassRows } from '../lib/jevbench-jev-class.mjs';
import { OFFICIAL_WEIGHTS } from '../lib/jevbench-axis-weights.mjs';

// CR-205 (Florian 27 Sep 2026): PR #68 let JevBench v1.5 ship with a reduced /jev-models page — the capability
// ranking, the capability-vs-cost/speed bubble charts, the interactive composite chart, the compare view, the
// costs/method/limits/credit sections and the revision history were gone. A JevBench release must keep the
// complete section structure on the live route AND on its versioned page; this file pins the required
// sections and their order for every /jev-models page so a release cannot silently drop one.

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [page, v150Page, v151Page, v152Page, v153Page, v154Page, v155Page, v156Page, v157Page, releaseComponent, boardSource, capabilityLazySource, page1422, page1421, page142, page141, page140, pageV1, v14BoardSource, v14CapabilitySource, v16Route] = await Promise.all([
  read('../app/jev-models/page.tsx'),
  read('../app/jev-models/v1.5.0/page.tsx'),
  read('../app/jev-models/v1.5.1/page.tsx'),
  read('../app/jev-models/v1.5.2/page.tsx'),
  read('../app/jev-models/v1.5.3/page.tsx'),
  read('../app/jev-models/v1.5.4/page.tsx'),
  read('../app/jev-models/v1.5.5/page.tsx'),
  read('../app/jev-models/v1.5.6/page.tsx'),
  read('../app/jev-models/v1.5.7/page.tsx'),
  read('../components/JevBenchV15ReleasePage.tsx'),
  read('../components/JevBenchV15View.tsx'),
  read('../components/JevCapabilityLazy.tsx'),
  read('../app/jev-models/v1.4.2.2/page.tsx'),
  read('../app/jev-models/v1.4.2.1/page.tsx'),
  read('../app/jev-models/v1.4.2/page.tsx'),
  read('../app/jev-models/v1.4.1/page.tsx'),
  read('../app/jev-models/v1.4/page.tsx'),
  read('../app/jev-models/v1/page.tsx'),
  read('../components/JevModelsV14.tsx'),
  read('../components/JevCapabilityChart.tsx'),
  read('../components/JevBenchV16ReleaseRoute.tsx'),
]);

const { artifact, sha256 } = await readJevbenchV150Release();
const { artifact: artifact151, sha256: sha256151 } = await readJevbenchV151Release();
const { artifact: artifact152, sha256: sha256152 } = await readJevbenchV152Release();
const ranked = artifact.systems.filter((s) => s.listing === 'ranked');

const ordered = (source, markers, where) => {
  let at = -1;
  for (const marker of markers) {
    const next = source.indexOf(marker);
    assert.ok(next > at, `${where}: "${marker}" must appear after position ${at} (found at ${next})`);
    at = next;
  }
};

test('CR-205: the live board and all frozen v1.5 pages render the complete release page', () => {
  for (const [name, source, loader] of [
    ['/jev-models/v1.5.0', v150Page, 'readJevbenchV150Release'],
    ['/jev-models/v1.5.1', v151Page, 'readJevbenchV151Release'],
    ['/jev-models/v1.5.2', v152Page, 'readJevbenchV152Release'],
    ['/jev-models/v1.5.3', v153Page, 'readJevbenchV153Release'],
    ['/jev-models/v1.5.4', v154Page, 'readJevbenchV154Release'],
    ['/jev-models/v1.5.5', v155Page, 'readJevbenchV155Release'],
    ['/jev-models/v1.5.6', v156Page, 'readJevbenchV156Release'],
    ['/jev-models/v1.5.7', v157Page, 'readJevbenchV157Release'],
  ]) {
    assert.match(source, new RegExp(`${loader}\\(\\)`), `${name} reads its frozen release artifact`);
    assert.match(source, /<JevBenchV15ReleasePage artifact=\{artifact\} sha256=\{sha256\}/, `${name} renders the full release page`);
    assert.ok(source.indexOf('<JevBenchV15ReleasePage') < source.indexOf('<JevHistoryLazy />'), `${name} ends with the lazy revision history`);
  }
  assert.match(page, /readCurrentJevbench\(\)/, 'the live v1.6 board reads the shared current release pointer');
  assert.match(page, /<JevBenchV16ReleaseRoute live release=\{release\} versionPath=\{CURRENT_JEVBENCH_PAGE\}/);
  assert.match(v16Route, /<JevBenchV16Board artifact=\{artifact\} sha256=\{sha256\}/, 'the current route renders the full v1.6.0 release board');
  assert.match(page, /versionPath=\{CURRENT_JEVBENCH_PAGE\}/);
  assert.match(page, /canonical: '\/jev-models'/);
  assert.match(v151Page, /canonical: '\/jev-models\/v1\.5\.1'/);
  assert.match(v151Page, /versionPath="\/jev-models\/v1\.5\.1"/);
  assert.match(v152Page, /canonical: '\/jev-models\/v1\.5\.2'/);
  assert.match(v152Page, /versionPath="\/jev-models\/v1\.5\.2"/);
});

test('CR-205: the v1.5 release page keeps every required section, in the v1.4.2.2 order', () => {
  // Header: official release banner, dataset/hash disclosure, ImageJevBench and version links.
  for (const marker of ['data-bh-jev15-release-header', 'data-bh-image-jev-link', 'data-bh-jev-version-share', 'data-bh-jev-meta']) {
    assert.match(releaseComponent, new RegExp(marker.replace(/[/.]/g, '\\$&')), `release header keeps ${marker}`);
  }
  assert.match(releaseComponent, /api\/jevbench\/\$\{artifact\.revision\}/);
  assert.match(releaseComponent, /readJevbenchV1422/); // the "new in v1.5.0" marker needs the previous release's keys
  assert.match(releaseComponent, /'@type': 'Dataset'|'@type': 'FAQPage'/); // the structured data the v1.4.2.2 page carried

  // The complete section order, restored from v1.4.2.2, inside JevBenchV15's render:
  const render = boardSource.slice(boardSource.indexOf('export function JevBenchV15View('));
  ordered(render, [
    '<JevCapabilityRanking',   // 1. capability bar chart
    '{guides}',
    '<JevBubbleCharts',       // 2. synchronized Capability-vs-cost and Capability-vs-speed charts
    'data-bh-jev15-whatif',   //    the What-If link to the weight sliders
    '<JevScoreChart',         // 3. main composite score chart (sliders, presets, View-by)
    '<Honorable',            // Jev wrappers are below the ranked charts, not in any ranking
    '<JevCompareV15',         // 4. direct comparison
    '<AxesTable',             // 5. full table
    '<HeadlineBars',          //    official option-A order with 95% bootstrap intervals (v1.5 addition)
    '<OptionsTable',          //    the three scoring options (v1.5 addition)
    '<Findings',              // 6. "What the run says"
    '<Guide',                 //    alternatives / self-hosting / scoring / submit
    '<Costs',                 //    "What a decision costs" + price rules
    '<Addendum', '<NotRanked',
    '<Method', '<Limits', '<Credit',
    '<JevCapabilityLazy',     //    the 3D capability/cost/latency view
    '<JevContextLazy',
    '/jev-models/v1.4.2.2',   //    link back to the previous frozen release
  ], 'JevBenchV15');

  // The composite chart re-scores with the v1.5 composite (gates apply even at weight 0) and keeps presets.
  assert.match(render, /scoreKind="v15"/);
  assert.match(render, /presets=\{jevV15SliderPresets\(a\)\}/);
  assert.match(render, /methodLink=\{\{ href: '#jev15-method'/);
  assert.match(render, /a\.revision === 'v1\.5\.1' \|\| a\.revision === 'v1\.5\.2' \|\| a\.revision === 'v1\.5\.3' \|\| a\.revision === 'v1\.5\.4' \|\| a\.revision === 'v1\.5\.5' \|\| a\.revision === 'v1\.5\.6' \|\| a\.revision === 'v1\.5\.7' \? ranked : a\.systems/);
  assert.match(capabilityLazySource, /\['v1\.5\.1', 'v1\.5\.2', 'v1\.5\.3', 'v1\.5\.4', 'v1\.5\.5', 'v1\.5\.6', 'v1\.5\.7'\]\.includes\(revision\) \? available\.filter\(\(row\) => row\.ranked\) : available/);

  // Content markers the v1.4.2.2 page carried, on v1.5 data.
  for (const marker of [
    'data-bh-jev15-findings', 'data-bh-jev15-capability-lead',
    'data-bh-jev-seo-guide', 'jev-alternatives-heading',
    'data-bh-jev-costs', 'data-bh-jev-price-rules', 'data-bh-jev-cost-rows', 'data-bh-jev15-cost-unit-panel',
    'data-bh-jev15-method', 'id="limits"', 'data-bh-jev15-latency-limit',
    'id="credit"', 'data-bh-jev-credits', 'data-bh-jev-credit-3d',
    'data-bh-jev15-addendum', 'data-bh-jev15-not-measured',
  ]) assert.ok(boardSource.includes(marker), `board keeps ${marker}`);
  assert.match(boardSource, /<JevCapabilityLazy revision=\{a\.revision\} only3d \/>/, 'the 3D view reads the same revision');
});

test('CR-209: v1.5.1 ranks every full-coverage addendum and preserves the frozen v1.5.0 artifact', () => {
  const expected = [
    'autojev-27b', 'autojev-27b-rtxpro6000-a2', 'decision-4b-v11', 'decision-4b-v12', 'eikos-27b',
    'imajev-4b-rtx5090-a2', 'jevk5-v0.3-4b', 'plumb-4b', 'surogate-rune-26b-a4b-v3-rtxpro6000-a2',
  ].sort();
  assert.equal(sha256, '6b2f6b058b36203c98ec5f585eb8376038bc905f11db944f4e0bcd29c278c643');
  assert.equal(artifact.revision, 'v1.5.0');
  assert.equal(artifact.n_ranked, 89);
  assert.equal(artifact151.parent_release.sha256, sha256);
  assert.match(sha256151, /^[0-9a-f]{64}$/);
  assert.equal(artifact151.revision, 'v1.5.1');
  assert.equal(artifact151.roster_count, 103);
  assert.equal(artifact151.n_ranked, 98);

  const addenda = artifact151.systems.filter((row) => row.addendum != null);
  assert.deepEqual(addenda.map((row) => row.key).sort(), expected);
  for (const row of addenda) {
    assert.equal(row.status.status, 'complete', `${row.key} completed the protocol`);
    assert.equal(row.status.rows, artifact151.sample.total, `${row.key} has the full sample`);
    assert.equal(row.status.missing, 0, `${row.key} has no missing rows`);
    assert.equal(row.full_coverage, true, `${row.key} has full coverage`);
    assert.equal(row.listing, 'ranked');
    assert.equal(row.ranked, true);
    assert.equal(row.rank, row.ranks.A);
    for (const option of ['A', 'B', 'C']) assert.ok(Number.isInteger(row.ranks[option]), `${row.key} has option ${option} rank`);
  }

  for (const option of ['A', 'B', 'C']) {
    const order = artifact151.board[option].order;
    assert.equal(order.length, 98);
    assert.equal(new Set(order).size, 98);
    for (let index = 0; index < order.length; index++) {
      const row = artifact151.systems.find((system) => system.key === order[index]);
      assert.equal(row.ranks[option], index + 1, `${option} rank for ${row.key}`);
      if (index) {
        const prior = artifact151.systems.find((system) => system.key === order[index - 1]);
        assert.ok(prior.scores[option] >= row.scores[option], `${option} order descends at ${prior.key}/${row.key}`);
      }
    }
    const adjacent = new Set(order.slice(1).map((key, index) => `${order[index]}\u0000${key}`));
    for (const marker of artifact151.board[option].markers) {
      assert.ok(adjacent.has(`${marker.upper}\u0000${marker.lower}`), `${option} marker remains an adjacent comparison`);
      assert.ok(!expected.includes(marker.upper) && !expected.includes(marker.lower), 'no addendum tie marker is inferred');
    }
  }

  assert.deepEqual(artifact151.board.A.order.slice(0, 5), ['cygnet', 'winnow-12b', 'jev-1.13.0', 'jevk5-v0.3-4b', 'plumb-4b']);
  assert.deepEqual(artifact151.board.B.order.slice(0, 5), ['winnow-12b', 'cygnet', 'jev-1.13.0', 'jev-omni', 'jevk5-v0.3-4b']);
  assert.deepEqual(artifact151.board.C.order.slice(0, 5), artifact.board.C.order.slice(0, 5));
  for (const preset of jevV15SliderPresets(artifact151)) {
    assert.equal(addenda.length, 9);
    for (const row of addenda) assert.ok(Number.isFinite(jevV15BoardScore(row.axes, preset.weights)), `${row.key} is sortable in ${preset.name}`);
  }

  const mica = artifact151.not_measured.find((row) => row.key === 'mica-v01-4b');
  assert.equal(mica.status, 'partial run');
  assert.equal(mica.rows, 1088);
  assert.equal(mica.missing, 536);
  assert.match(mica.reason, /three consecutive passthrough HTTP 400 refusals triggered exit 6/);
  const classifier = artifact151.systems.find((row) => row.key === 'classifier-dev-fast');
  assert.equal(classifier.listing, 'honorable_mention');
  assert.match(classifier.not_ranked_because, /runs on Jev/);
});

test('v1.5.2 adds the verified Nemotron A3 row and leaves every top five unchanged', () => {
  assert.match(sha256152, /^[0-9a-f]{64}$/);
  assert.equal(artifact152.revision, 'v1.5.2');
  assert.equal(artifact152.parent_release.sha256, sha256151);
  assert.equal(artifact152.n_ranked, 99);
  assert.equal(artifact152.roster_count, 104);
  const addenda = artifact152.systems.filter((row) => row.addendum != null);
  assert.equal(addenda.length, 10);
  for (const key of ['nemotron-diffusion-8b']) {
    const row = addenda.find((candidate) => candidate.key === key);
    assert.ok(row, `${key} is an A3 addendum`);
    assert.equal(row.addendum.id, 'A3');
    assert.equal(row.status.status, 'complete');
    assert.equal(row.status.rows, artifact152.sample.total);
    assert.equal(row.status.missing, 0);
    assert.equal(row.full_coverage, true);
    assert.equal(row.listing, 'ranked');
    assert.equal(row.ranked, true);
    assert.equal(row.rank, row.ranks.A);
  }
  for (const option of ['A', 'B', 'C']) {
    assert.deepEqual(artifact152.board[option].order.slice(0, 5), artifact151.board[option].order.slice(0, 5), `${option} top five stays unchanged`);
    assert.equal(artifact152.board[option].order.length, 99);
    for (let index = 0; index < artifact152.board[option].order.length; index++) {
      const row = artifact152.systems.find((candidate) => candidate.key === artifact152.board[option].order[index]);
      assert.equal(row.ranks[option], index + 1, `${option} rank for ${row.key}`);
    }
  }
});

test('CR-205: the frozen v1.4.2.2 page keeps its complete structure', () => {
  ordered(page1422, [
    '<JevBenchLegacyArchiveWidget version="v1.4.2.2" part="capability"', '<JevBoardIntentLinks', '<JevBenchLegacyArchiveWidget version="v1.4.2.2" part="bubbles"', '<JevBenchLegacyArchiveWidget version="v1.4.2.2" part="board"',
    'data-bh-jev14-findings', 'jev-alternatives-heading', 'data-bh-jev-costs', 'jev-not-measured',
    '<details id="method"', '<details id="limits"', '<details id="credit"',
    '<JevCapabilityLazy', '<JevContextLazy', '<JevHistoryLazy />',
  ], '/jev-models/v1.4.2.2');
});

test('CR-205: every older versioned page keeps its board and disclosures', () => {
  // v1.0 is exempt from the composite-chart requirement by design: it predates the JevBench Score and
  // intentionally publishes no composite; its own board + not-measured/method/limits/credit structure is pinned.
  // Every v1.4+ route must keep its full composite/compare/table board. The v1.4.0 release predates the
  // capability suite; v1.4.1+ pages must keep it. Frozen pages retain their release-specific presentation.
  const modernRoutes = [
    ['v1.4.2.1', page1421], ['v1.4.2', page142], ['v1.4.1', page141], ['v1.4', page140],
  ];
  for (const [name, source] of modernRoutes) {
    assert.match(source, /<JevBenchLegacyArchiveWidget version=\"[^\"]+\" part=\"board\" artifact=\{view\.artifact\}/, `${name} keeps the composite board`);
    assert.match(source, /data-bh-jev-version-share/, `${name} keeps the share/live links`);
  }
  for (const [name, source] of [['v1.4.2.1', page1421], ['v1.4.2', page142], ['v1.4.1', page141]]) {
    assert.match(source, /<JevBenchLegacyArchiveWidget version=\"[^\"]+\" part=\"capability\" systems=\{view\.systems\}/, `${name} keeps the capability charts`);
  }
  assert.match(page140, /data-bh-jev-frozen-version/, 'v1.4.0 remains its pinned historical release');
  ordered(v14BoardSource, [
    '<JevScoreChart', '<JevCompareV14', 'id="jev14-table"', '<JevAxesTable',
    'data-bh-jev14-api-note', '<section id="jev14-changes"',
  ], 'shared v1.4+ board');
  for (const marker of ['data-bh-jev14-capability-bars', 'data-bh-jev14-scatter', 'data-bh-jev14-capability-3d']) {
    assert.ok(v14CapabilitySource.includes(marker), `v1.4+ capability suite keeps ${marker}`);
  }
  ordered(pageV1, ['<JevModelsBoard', 'jev-not-measured', '<details id="method"', '<details id="limits"', '<details id="credit"'], '/jev-models/v1');
});

test('CR-205: fresh native v1.6.2 uses the complete shared board, both radars and historical catalogue', async () => {
  const route = await read('../app/jev-models/v1.6.2/page.tsx');
  const board = await read('../components/JevBenchV16Board.tsx');
  assert.match(route, /readOptionalJevbenchV162Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev162-history', '<JevHistoryLazy'], 'fresh native page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  for (const section of ['<JevBenchV16Charts', '<JevScoreChart', '<JevCompareV15', '<JevV15AllDataGrid', '<Method']) {
    assert.ok(board.includes(section), `shared v1.6 board keeps ${section}`);
  }
  const charts = await read('../components/JevBenchV16Charts.tsx');
  assert.match(charts, /<JevCapabilityRanking/);
  assert.match(charts, /<JevBubbleCharts/);
  assert.match(board, /<MethodBody \{\.\.\.props\} \/>/);
  assert.equal([...board.matchAll(/\bid="jev16-method"/g)].length, 1);
});

test('CR-205: fail-closed v1.6.3 addendum uses the complete shared board, wrappers below it and the historical catalogue', async () => {
  const route = await read('../app/jev-models/v1.6.3/page.tsx');
  assert.match(route, /readOptionalJevbenchV163Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev163-addendum-method', 'data-bh-jev163-wrappers', 'data-bh-jev163-history', '<JevHistoryLazy'], 'v1.6.3 addendum page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: v1.6.4 retains shared board, both wrappers below ranking, method and full history', async () => {
  const route = await read('../app/jev-models/v1.6.4/page.tsx');
  assert.match(route, /readOptionalJevbenchV164Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev164-addendum-method', 'data-bh-jev164-wrappers', 'data-bh-jev164-history', '<JevHistoryLazy'], 'v1.6.4 full addendum page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.5 regular draw uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.5/page.tsx');
  assert.match(route, /readOptionalJevbenchV165Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev165-method', 'data-bh-jev165-measurement-notes', '<JevHistoryLazy'], 'v1.6.5 regular-draw page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.6 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.6/page.tsx');
  assert.match(route, /readOptionalJevbenchV166Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev166-method', 'data-bh-jev166-measurement-notes', '<JevHistoryLazy'], 'v1.6.6 same-draw page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.7 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.7/page.tsx');
  assert.match(route, /readOptionalJevbenchV167Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev167-method', 'data-bh-jev167-measurement-notes', '<JevHistoryLazy'], 'v1.6.7 same-draw page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.8 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.8/page.tsx');
  assert.match(route, /readOptionalJevbenchV168Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev168-method', 'data-bh-jev168-measurement-notes', '<JevHistoryLazy'], 'v1.6.8 same-draw page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.9 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.9/page.tsx');
  assert.match(route, /readOptionalJevbenchV169Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev169-method', 'data-bh-jev169-measurement-notes', '<JevHistoryLazy'], 'v1.6.9 same-draw page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.10 first release on the second regular draw uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.10/page.tsx');
  assert.match(route, /readOptionalJevbenchV1610Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1610-method', 'data-bh-jev1610-measurement-notes', '<JevHistoryLazy'], 'v1.6.10 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.11 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.11/page.tsx');
  assert.match(route, /readOptionalJevbenchV1611Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1611-method', 'data-bh-jev1611-measurement-notes', '<JevHistoryLazy'], 'v1.6.11 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.12 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.12/page.tsx');
  assert.match(route, /readOptionalJevbenchV1612Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1612-method', 'data-bh-jev1612-measurement-notes', '<JevHistoryLazy'], 'v1.6.12 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.13 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.13/page.tsx');
  assert.match(route, /readOptionalJevbenchV1613Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1613-method', 'data-bh-jev1613-measurement-notes', '<JevHistoryLazy'], 'v1.6.13 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.14 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.14/page.tsx');
  assert.match(route, /readOptionalJevbenchV1614Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1614-method', 'data-bh-jev1614-measurement-notes', '<JevHistoryLazy'], 'v1.6.14 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
});

test('CR-205: fail-closed v1.6.15 three-row same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.15/page.tsx');
  assert.match(route, /readOptionalJevbenchV1615Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1615-method', 'data-bh-jev1615-measurement-notes', '<JevHistoryLazy'], 'v1.6.15 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the row that is deliberately not ranked must be named on the page, with the reason, and the page must
  // say what its composite in the full data table does NOT mean
  assert.match(route, /listed but not ranked/);
  assert.match(route, /reflex-instinct-0\.6b/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
  assert.match(route, /Noul table/);
  assert.match(route, /non-official/);
});

test('CR-205: fail-closed v1.6.16 one-row same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.16/page.tsx');
  assert.match(route, /readOptionalJevbenchV1616Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1616-method', 'data-bh-jev1616-measurement-notes', '<JevHistoryLazy'], 'v1.6.16 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the new row's two material caveats are on the page itself, not only in the notes
  assert.match(route, /RTX PRO 6000/);
  assert.match(route, /H100/);
  assert.match(route, /estimate/);
  assert.match(route, /Jev-class cost cap/);
  assert.match(route, /training data/);
  // the carried listed-not-ranked row keeps its explanation
  assert.match(route, /listed but not ranked/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
  assert.match(route, /Noul table/);
});

test('CR-205: fail-closed v1.6.17 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.17/page.tsx');
  assert.match(route, /readOptionalJevbenchV1617Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1617-method', 'data-bh-jev1617-measurement-notes', '<JevHistoryLazy'], 'v1.6.17 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // each added row's material caveat is on the page itself, not only in the notes
  assert.match(route, /four sittings/);
  assert.match(route, /re-submission/);
  assert.match(route, /RTX PRO 6000/);
  assert.match(route, /H100/);
  assert.match(route, /listed but not ranked/);
  assert.match(route, /#18975/);
  assert.match(route, /Jev-class cost cap/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
  assert.match(route, /Noul table/);
});

test('CR-205: fail-closed v1.6.18 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.18/page.tsx');
  assert.match(route, /readOptionalJevbenchV1618Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1618-method', 'data-bh-jev1618-measurement-notes', '<JevHistoryLazy'], 'v1.6.18 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // each added row's material caveat is on the page itself, not only in the notes
  assert.match(route, /Nimble-v4-max/);
  assert.match(route, /#19084/);
  assert.match(route, /no Cost, no Composite/);
  assert.match(route, /No top five changes/);
  assert.match(route, /listed but not ranked/);
  assert.match(route, /#18975/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
  assert.match(route, /Noul table/);
});

test('CR-205: fail-closed v1.6.20 price-only addendum uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.20/page.tsx');
  assert.match(route, /readOptionalJevbenchV1620Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1620-method', 'data-bh-jev1620-measurement-notes', '<JevHistoryLazy'], 'v1.6.20 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the price-only caveats that decide how this row may be read are on the page itself
  assert.match(route, /SubQ Snap/);
  assert.match(route, /#19174/);
  assert.match(route, /no model requests or new measurements/);
  assert.match(route, /waitlist/);
  assert.match(route, /ranked over the cap/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.21 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.21/page.tsx');
  assert.match(route, /readOptionalJevbenchV1621Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1621-method', 'data-bh-jev1621-measurement-notes', '<JevHistoryLazy'], 'v1.6.21 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the new row may be read are on the page itself
  assert.match(route, /d1-ultra \(Liquid AI\) joins the regular draw/);
  assert.match(route, /32,768-token input limit/);
  assert.match(route, /scored as wrong answers/);
  assert.match(route, /USD 0\.042 per million input tokens/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.22 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.22/page.tsx');
  assert.match(route, /readOptionalJevbenchV1622Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1622-method', 'data-bh-jev1622-measurement-notes', '<JevHistoryLazy'], 'v1.6.22 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the new rows may be read are on the page itself
  assert.match(route, /Four more evaluated systems join the regular draw/);
  assert.match(route, /CC BY-NC 4\.0 \(non-commercial\)/);
  assert.match(route, /floor of 0\.801/);
  assert.match(route, /RTX A6000/);
  assert.match(route, /English-only/);
  assert.match(route, /9 options \(it supports at most 8\)/);
  assert.match(route, /<strong>not ranked<\/strong>/);
  assert.match(route, /scored as wrong answers/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.23 price-only addendum uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.23/page.tsx');
  assert.match(route, /readOptionalJevbenchV1623Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1623-method', 'data-bh-jev1623-measurement-notes', '<JevHistoryLazy'], 'v1.6.23 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the repriced rows may be read are on the page itself
  assert.match(route, /Sage 1\.4 and Bespoke Nimble-v4 \/ v4-max are now priced and ranked/);
  assert.match(route, /no model was called again/);
  assert.match(route, /over the official cost cap/);
  assert.match(route, /above the official latency cap/);
  assert.match(route, /scored as wrong answers/);
  assert.match(route, /Sage 1\.3\.0 keeps its v1\.6\.1 row/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.24 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.24/page.tsx');
  assert.match(route, /readOptionalJevbenchV1624Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1624-method', 'data-bh-jev1624-measurement-notes', '<JevHistoryLazy'], 'v1.6.24 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the new rows may be read are on the page itself
  assert.match(route, /re-measured/);
  assert.match(route, /paid fast-lane orders/);
  assert.match(route, /not comparable/);
  assert.match(route, /Imajev-9B is over the official cost cap/);
  assert.match(route, /not ranked/);
  assert.match(route, /scored as wrong answers/);
  assert.match(route, /no fallback size answered/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.25 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.25/page.tsx');
  assert.match(route, /readOptionalJevbenchV1625Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1625-method', 'data-bh-jev1625-measurement-notes', '<JevHistoryLazy'], 'v1.6.25 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the new rows may be read are on the page itself
  assert.match(route, /paid fast-lane order/);
  assert.match(route, /counts input tokens its own way/);
  assert.match(route, /rounded to two decimals/);
  assert.match(route, /not directly comparable/);
  assert.match(route, /scored as wrong answers/);
  assert.match(route, /different inference recipe/);
  assert.match(route, /different model from the Jebadiah 27B row/);
  assert.match(route, /CC BY-NC 4\.0 \(non-commercial\)/);
  assert.match(route, /above the official cost cap/);
  assert.match(route, /gate of 0\.6/);
  assert.match(route, /which was not measured here/);
  assert.match(route, /JevBench had no StartLux row before/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.26 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.26/page.tsx');
  assert.match(route, /readOptionalJevbenchV1626Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1626-method', 'data-bh-jev1626-measurement-notes', '<JevHistoryLazy'], 'v1.6.26 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the new and re-priced rows may be read are on the page itself
  assert.match(route, /measured again on this draw/);
  assert.match(route, /listed but not ranked/);
  assert.match(route, /no price is invented/);
  assert.match(route, /above the official cost cap/);
  assert.match(route, /scored as a wrong answer/);
  assert.match(route, /not directly comparable/);
  assert.match(route, /CC BY-NC 4\.0 \(non-commercial\)/);
  assert.match(route, /replaces its historical measurement on the v1\.5 supplement page/);
  assert.match(route, /Nimble-v4-max re-priced/);
  assert.match(route, /USD 0\.04 per million input tokens/);
  assert.match(route, /no new measurement/);
  assert.match(route, /it is deprecated; its pricing page still lists it/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.27 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.27/page.tsx');
  assert.match(route, /readOptionalJevbenchV1627Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1627-method', 'data-bh-jev1627-measurement-notes', '<JevHistoryLazy'], 'v1.6.27 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the two new rows may be read are on the page itself
  assert.match(route, /Jev 1\.14\.0/);
  assert.match(route, /USD 0\.042 per million input tokens/);
  assert.match(route, /The Jev reference stays Jev 1\.13\.0/);
  assert.match(route, /jev-preview/);
  assert.match(route, /Speed is a lower bound/);
  assert.match(route, /CC BY-NC 4\.0 \(non-commercial\)/);
  assert.match(route, /scored as wrong answers/);
  assert.match(route, /not directly comparable/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.28 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.28/page.tsx');
  assert.match(route, /readOptionalJevbenchV1628Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1628-method', 'data-bh-jev1628-measurement-notes', '<JevHistoryLazy'], 'v1.6.28 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the two new rows may be read are on the page itself
  assert.match(route, /basal-omni-1\.0-ultra/);
  assert.match(route, /PurpleMIST-Flash-1\.0/);
  assert.match(route, /listed but not ranked/);
  assert.match(route, /Qwen\/Qwen3\.5-9B-Base/);
  assert.match(route, /not strictly comparable to the H100 \/ RTX 5090 rows/);
  assert.match(route, /scored as wrong answers/);
  assert.match(route, /offline input counts/);
  assert.match(route, /not directly comparable/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.29 same-draw addition uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.29/page.tsx');
  assert.match(route, /readOptionalJevbenchV1629Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1629-method', 'data-bh-jev1629-measurement-notes', '<JevHistoryLazy'], 'v1.6.29 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // the caveats that decide how the two new rows may be read are on the page itself
  assert.match(route, /Torchcast Decision 4B v1\.2/);
  assert.match(route, /Vega-U/);
  assert.match(route, /Both answered all 1,500 items and are ranked/);
  assert.match(route, /right-truncated/);
  assert.match(route, /Speed is not strictly comparable with v1\.1/);
  assert.match(route, /answered, not refused/);
  assert.match(route, /noncausal_full_attention/);
  assert.match(route, /not directly comparable/);
  assert.match(route, /#18761/);
  assert.match(route, /All data/);
});

test('CR-205: fail-closed v1.6.30 cost-rule release uses the shared board, its own method notes and the full history', async () => {
  const route = await read('../app/jev-models/v1.6.30/page.tsx');
  assert.match(route, /readOptionalJevbenchV1630Release\(\)/);
  assert.match(route, /if \(!release\) notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev1630-method', 'data-bh-jev1630-cost-table', 'data-bh-jev1630-measurement-notes', '<JevHistoryLazy'], 'v1.6.30 page');
  assert.match(route, /historicalCatalogue\(historical.artifact, historical.carry\)/);
  // what the release changes, and what it does not, is on the page itself
  assert.match(route, /JEVBENCH_COST_RULE/);
  assert.match(route, /same 1,485 items/);
  assert.match(route, /15 very long items/);
  assert.match(route, /Intelligence, Calibration, Speed and Capability are unchanged on all 57 rows/);
  assert.match(route, /still counts as a wrong answer/);
  assert.match(route, /v1\.6\.10 freeze[^<]*superseded/);
  assert.match(route, /byte-identical to v1\.6\.29/);
});

test('CR-205: v1.7.1 same-draw additions retain the complete shared board, method notes and history', async () => {
  const route = await read('../app/jev-models/v1.7.1/page.tsx');
  assert.match(route, /readJevbenchV171ForBoard\(\)/);
  assert.match(route, /if\(!release\)notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev171-method', '<JevHistoryLazy'], 'v1.7.1 page');
  assert.match(route, /previousKeys=/);
  assert.match(route, /categories=\{board.categories\}/);
  assert.match(route, /All carried scores and confidence intervals are retained/);
  assert.match(route, /Turion exceeds the official cost cap/);
});

test('CR-205: v1.7.2 same-draw additions retain the complete shared board, method notes and history', async () => {
  const route = await read('../app/jev-models/v1.7.2/page.tsx');
  assert.match(route, /readJevbenchV172ForBoard\(\)/);
  assert.match(route, /if\(!release\)notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev172-method', '<JevHistoryLazy'], 'v1.7.2 page');
  assert.match(route, /previousKeys=/);
  assert.match(route, /categories=\{board.categories\}/);
  assert.match(route, /All carried scores and confidence intervals are retained/);
  assert.match(route, /Jeetu Decider 2B joins on the same draw/);
});

test('CR-205: v1.7.3 GPU replacement retains the shared board, method notes and history', async () => {
  const route = await read('../app/jev-models/v1.7.3/page.tsx');
  assert.match(route, /readJevbenchV173ForBoard\(\)/);
  assert.match(route, /if\(!release\)notFound\(\)/);
  ordered(route, ['<JevBenchArchiveBoard', 'data-bh-jev173-method', '<JevHistoryLazy'], 'v1.7.3 page');
  assert.match(route, /previousKeys=/);
  assert.match(route, /categories=\{board.categories\}/);
  assert.match(route, /All 288 other rows retain their scores and confidence intervals/);
  assert.match(route, /Chon-1.0-E4B GPU scores and times replace its CPU measurement in full; classify-1 \(ScaleDown\) joins as a hosted API row/);
});

test('CR-205: v1.7.4 self-hosted addition retains shared board, method notes and history', async () => {
 const route=await read('../app/jev-models/v1.7.4/page.tsx');
 assert.match(route,/readJevbenchV174ForBoard\(\)/);assert.match(route,/if\(!release\)notFound\(\)/);
 ordered(route,['<JevBenchArchiveBoard','data-bh-jev174-method','<JevHistoryLazy'],'v1.7.4 page');
 assert.match(route,/previousKeys=/);assert.match(route,/categories=\{board.categories\}/);
 assert.match(route,/All 290 carried rows retain their scores and confidence intervals/);
 assert.match(route,/One new self-hosted row DOPEST 1.0 \(31B\); no method change/);
});

test('CR-205: the v1.8.26 copy revision preserves the shared archive board and history', async () => {
  const route = await read('../app/jev-models/v1.8.26/page.tsx');
  assert.match(route, /readJevArchiveBoardProps\(version\)/);
  assert.match(route, /if \(!board\) notFound\(\)/);
  ordered(route, ['<JevBenchReleaseVersionNav', 'data-bh-jev16-release-header', '<JevBenchArchiveBoard', '<JevHistoryLazy'], 'v1.8.26 page');
});

test('CR-205: v1.8.27 preserves the shared archive board and history', async () => {
  const route = await read('../app/jev-models/v1.8.27/page.tsx');
  assert.match(route, /readJevArchiveBoardProps\(version\)/);
  assert.match(route, /if \(!board\) notFound\(\)/);
  ordered(route, ['<JevBenchReleaseVersionNav', 'data-bh-jev16-release-header', '<JevBenchArchiveBoard', '<JevHistoryLazy'], 'v1.8.27 page');
});

test('CR-205: v1.8.31 keeps both static epoch boards and the shared structure', async () => {
  const [hub, hubE2, route, routeE2, e2] = await Promise.all([
    read('../app/jev-models/page.tsx'), read('../app/jev-models/epoch-2/page.tsx'),
    read('../app/jev-models/v1.8.31/page.tsx'), read('../app/jev-models/v1.8.31/epoch-2/page.tsx'),
    read('../components/JevPoolEpochBoard.tsx'),
  ]);
  for (const [label, src] of [['/jev-models', hub], ['/jev-models/epoch-2', hubE2], ['/jev-models/v1.8.31', route], ['/jev-models/v1.8.31/epoch-2', routeE2]]) {
    assert.doesNotMatch(src, /searchParams/, `${label} must stay static (no searchParams)`);
  }
  ordered(route, ['<PageJsonLd', '<JevBenchReleaseVersionNav', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevBenchArchiveBoard', '<JevHistoryLazy'], 'v1.8.31 E1 page');
  ordered(routeE2, ['<PageJsonLd', '<JevBenchReleaseVersionNav', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevPoolEpochBoard', '<JevHistoryLazy'], 'v1.8.31 E2 page');
  ordered(hubE2, ['<PageJsonLd', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevPoolEpochBoard', '<JevHistoryLazy'], 'hub E2 page');
  assert.match(e2, /<JevBenchV16Board/);
  assert.match(e2, /artifact=\{release.epoch2\}/);
  assert.match(e2, /comparisonCategories=/);
});

test('CR-205: v1.8.32 keeps both static epoch boards and the shared structure', async () => {
  const [hub, hubE2, route, routeE2, e2] = await Promise.all([
    read('../app/jev-models/page.tsx'), read('../app/jev-models/epoch-2/page.tsx'),
    read('../app/jev-models/v1.8.32/page.tsx'), read('../app/jev-models/v1.8.32/epoch-2/page.tsx'),
    read('../components/JevPoolEpochBoard.tsx'),
  ]);
  for (const [label, src] of [['/jev-models', hub], ['/jev-models/epoch-2', hubE2], ['/jev-models/v1.8.32', route], ['/jev-models/v1.8.32/epoch-2', routeE2]]) {
    assert.doesNotMatch(src, /searchParams/, `${label} must stay static (no searchParams)`);
  }
  ordered(route, ['<PageJsonLd', '<JevBenchReleaseVersionNav', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevBenchArchiveBoard', '<JevHistoryLazy'], 'v1.8.32 E1 page');
  ordered(routeE2, ['<PageJsonLd', '<JevBenchReleaseVersionNav', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevPoolEpochBoard', '<JevHistoryLazy'], 'v1.8.32 E2 page');
  ordered(hubE2, ['<PageJsonLd', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevPoolEpochBoard', '<JevHistoryLazy'], 'hub E2 page');
  assert.match(e2, /<JevBenchV16Board/);
  assert.match(e2, /artifact=\{release.epoch2\}/);
  assert.match(e2, /comparisonCategories=/);
});

test('CR-205: v1.8.33 keeps both static epoch boards and the shared structure', async () => {
  const [hub, hubE2, route, routeE2, e2] = await Promise.all([
    read('../app/jev-models/page.tsx'), read('../app/jev-models/epoch-2/page.tsx'),
    read('../app/jev-models/v1.8.33/page.tsx'), read('../app/jev-models/v1.8.33/epoch-2/page.tsx'),
    read('../components/JevPoolEpochBoard.tsx'),
  ]);
  for (const [label, src] of [['/jev-models', hub], ['/jev-models/epoch-2', hubE2], ['/jev-models/v1.8.33', route], ['/jev-models/v1.8.33/epoch-2', routeE2]]) {
    assert.doesNotMatch(src, /searchParams/, `${label} must stay static (no searchParams)`);
  }
  ordered(route, ['<PageJsonLd', '<JevBenchReleaseVersionNav', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevBenchArchiveBoard', '<JevHistoryLazy'], 'v1.8.33 E1 page');
  ordered(routeE2, ['<PageJsonLd', '<JevBenchReleaseVersionNav', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevPoolEpochBoard', '<JevHistoryLazy'], 'v1.8.33 E2 page');
  ordered(hubE2, ['<PageJsonLd', '<JevPoolEpochSwitcher', 'role="tabpanel"', '<JevPoolEpochBoard', '<JevHistoryLazy'], 'hub E2 page');
  assert.match(e2, /<JevBenchV16Board/);
  assert.match(e2, /artifact=\{release.epoch2\}/);
  assert.match(e2, /comparisonCategories=/);
});

test('CR-205: every versioned JevBench route is covered by this test', async () => {
  const entries = await readdir(new URL('../app/jev-models', import.meta.url), { withFileTypes: true });
  const versionDirs = entries.filter((e) => e.isDirectory() && /^v[\d.]+$/.test(e.name)).map((e) => e.name).sort();
  // The method-version URL is an alias of the fully tested first release, not a new board.
  const alias = await read('../app/jev-models/v1.6/page.tsx');
  assert.match(alias, /import \{ permanentRedirect \} from 'next\/navigation'/);
  assert.match(alias, /permanentRedirect\('\/jev-models\/v1\.6\.0'\)/);
  // A new versioned page must be added to the structure assertions above — not silently reduced.
  assert.deepEqual(versionDirs, ['v1', 'v1.4', 'v1.4.1', 'v1.4.2', 'v1.4.2.1', 'v1.4.2.2', 'v1.5.0', 'v1.5.1', 'v1.5.2', 'v1.5.3', 'v1.5.4', 'v1.5.5', 'v1.5.6', 'v1.5.7', 'v1.6', 'v1.6.0', 'v1.6.1', 'v1.6.2', 'v1.6.3', 'v1.6.4', 'v1.6.5', 'v1.6.6', 'v1.6.7', 'v1.6.8', 'v1.6.9', 'v1.6.10', 'v1.6.11', 'v1.6.12', 'v1.6.13', 'v1.6.14', 'v1.6.15', 'v1.6.16', 'v1.6.17', 'v1.6.18', 'v1.6.20', 'v1.6.21', 'v1.6.22', 'v1.6.23', 'v1.6.24', 'v1.6.25', 'v1.6.26', 'v1.6.27', 'v1.6.28', 'v1.6.29', 'v1.6.30', 'v1.6.31', 'v1.6.32', 'v1.6.33', 'v1.6.34', 'v1.6.35', 'v1.6.36', 'v1.6.37', 'v1.6.38', 'v1.6.39', 'v1.6.40', 'v1.6.42', 'v1.6.43', 'v1.7.0', 'v1.7.1', 'v1.7.2', 'v1.7.3', 'v1.7.4', 'v1.7.5', 'v1.7.6', 'v1.7.7', 'v1.7.8', 'v1.7.9', 'v1.7.10', 'v1.7.11', 'v1.7.12', 'v1.7.13', 'v1.7.14', 'v1.7.15', 'v1.7.16', 'v1.7.17', 'v1.7.18', 'v1.7.19', 'v1.7.20', 'v1.7.21', 'v1.7.22', 'v1.7.23', 'v1.8.0', 'v1.8.1', 'v1.8.2', 'v1.8.3', 'v1.8.4', 'v1.8.5', 'v1.8.6', 'v1.8.7', 'v1.8.8', 'v1.8.9', 'v1.8.10', 'v1.8.11', 'v1.8.12', 'v1.8.13', 'v1.8.14', 'v1.8.15', 'v1.8.16', 'v1.8.17', 'v1.8.18', 'v1.8.19', 'v1.8.20', 'v1.8.21', 'v1.8.22', 'v1.8.23', 'v1.8.24', 'v1.8.25', 'v1.8.26', 'v1.8.27', 'v1.8.28', 'v1.8.29', 'v1.8.30', 'v1.8.31', 'v1.8.32', 'v1.8.33', 'v1.8.34', 'v1.8.35', 'v1.8.36', 'v1.8.37', 'v1.8.38', 'v1.8.39', 'v1.8.40', 'v1.8.41', 'v1.8.42', 'v1.8.43', 'v1.8.44', 'v1.8.45', 'v1.8.46', 'v1.8.47', 'v1.8.48', 'v1.8.49', 'v1.8.50', 'v1.8.51', 'v1.8.52', 'v1.8.53', 'v1.8.54', 'v1.8.55', 'v1.8.56', 'v1.8.57', 'v1.8.58', 'v1.8.59', 'v1.8.60', 'v1.8.61', 'v1.8.62', 'v1.8.63', 'v1.8.64', 'v1.8.65', 'v1.8.66', 'v1.8.67', 'v1.8.68', 'v1.8.69', 'v1.8.70', 'v1.8.71', 'v1.8.72', 'v1.8.73', 'v1.8.74', 'v1.8.75', 'v1.8.76', 'v1.8.77', 'v1.8.78', 'v1.8.79', 'v1.8.80', 'v1.8.81', 'v1.8.82', 'v1.8.83', 'v1.8.84', 'v1.8.85', 'v1.8.86', 'v1.8.87', 'v1.8.88', 'v1.8.89', 'v1.8.90', 'v1.8.91', 'v1.8.92', 'v1.8.93', 'v1.8.94', 'v1.8.95', 'v1.8.96', 'v1.8.97', 'v1.8.98', 'v1.8.99', 'v1.8.100', 'v1.8.101', 'v1.8.102', 'v1.8.103', 'v1.8.104', 'v1.8.105', 'v1.8.106', 'v1.8.107', 'v1.8.108', 'v1.8.109', 'v1.8.110', 'v1.8.111', 'v1.8.112', 'v1.8.113', 'v1.8.114', 'v1.8.115', 'v1.8.116', 'v1.8.117', 'v1.8.118', 'v1.8.119', 'v1.8.120', 'v1.8.121', 'v1.8.122', 'v1.8.123', 'v1.8.124', 'v1.8.125', 'v1.8.126', 'v1.8.127', 'v1.8.128', 'v1.8.129', 'v1.8.130', 'v1.8.131', 'v1.8.132', 'v1.8.133', 'v1.8.134', 'v1.8.135', 'v1.8.136', 'v1.8.137', 'v1.8.138', 'v1.8.139', 'v1.8.140', 'v1.8.141', 'v1.8.142', 'v1.8.143', 'v1.8.144', 'v1.8.145', 'v1.8.146', 'v1.8.147', 'v1.8.148', 'v1.8.149', 'v1.8.150', 'v1.8.151', 'v1.8.152', 'v1.8.153', 'v1.8.154', 'v1.8.155', 'v1.8.156', 'v1.8.157', 'v1.8.158', 'v1.8.159', 'v1.8.160', 'v1.8.161', 'v1.8.162', 'v1.8.163', 'v1.8.164', 'v1.8.165', 'v1.8.166', 'v1.8.167', 'v1.8.168', 'v1.8.169', 'v1.8.170', 'v1.8.171', 'v1.8.172', 'v1.8.173', 'v1.8.174', 'v1.8.175', 'v1.8.176', 'v1.8.177', 'v1.8.178', 'v1.8.179', 'v1.8.180', 'v1.8.181', 'v1.8.182', 'v1.8.183', 'v1.8.184', 'v1.8.185', 'v1.8.186', 'v1.8.187', 'v1.8.188', 'v1.8.189', 'v1.8.190', 'v1.8.191', 'v1.8.192', 'v1.8.193', 'v1.8.194', 'v1.8.195', 'v1.8.196', 'v1.8.197', 'v1.8.198', 'v1.8.199', 'v1.8.200', 'v1.8.201', 'v1.8.202', 'v1.8.203', 'v1.8.204', 'v1.8.205', 'v1.8.206', 'v1.8.207', 'v1.8.208', 'v1.8.209', 'v1.8.210'].sort());
});

test('CR-205: the board sections are fed by the pinned v1.5 release artifact', async () => {
  assert.equal(sha256, '6b2f6b058b36203c98ec5f585eb8376038bc905f11db944f4e0bcd29c278c643');
  assert.equal(artifact.revision, 'v1.5.0');
  assert.equal(artifact.systems.length, 100);
  assert.equal(ranked.length, 89);

  // The composite chart's re-score must be the scorer's v1.5 composite (floor 50 = options A and B):
  // identical on every ranked system for the official weights, and it reproduces every published `views`
  // value — including "Intelligence only", whose zero-weight axes still gate.
  const same = (x, y) => x === y || (x != null && y != null && Math.abs(x - y) < 1e-9); // weight units may differ by a 1-ULP rounding
  for (const row of ranked) {
    assert.ok(same(jevV15BoardScore(row.axes, OFFICIAL_WEIGHTS), row.scores.A), `${row.key} option A`);
    assert.ok(same(jevV15BoardScore(row.axes, OFFICIAL_WEIGHTS), jevV15Composite(row.axes, artifact.options.A.weights, 50)), `${row.key} parity with the scorer`);
  }
  const presets = jevV15SliderPresets(artifact);
  assert.ok(presets.length >= artifact.views.length, 'every published view is offered as a preset');
  for (const name of artifact.views) {
    const preset = presets.find((p) => ranked.every((r) => same(jevV15BoardScore(r.axes, p.weights), r.views[name])));
    assert.ok(preset, `no slider preset reproduces the published "${name}" view for all ${ranked.length} ranked systems`);
  }

  // Capability ranking + bubble charts: the class reference system and in-class systems exist.
  const jevClass = jevClassRows(artifact.systems.map(jevV15BoardSystem));
  assert.equal(jevClass.reference.key, 'jev-1.13.0');
  assert.ok(jevClass.rows.some((r) => r.inClass && r.row.rank === 1), 'the in-class leader is plotted');
  assert.ok(jevClass.rows.filter((r) => r.inClass).length > 5);

  // Board rows and compare rows carry real values — no fabricated columns.
  const boardRows = artifact.systems.map((s) => jevV15BoardRow(s));
  assert.equal(boardRows.filter((r) => r.ranked).length, 89);
  const compare = jevV15CompareRow(ranked[0]);
  assert.ok(Object.values(compare.typeCc).every((c) => c.open !== null && c.sealed !== null));
  assert.ok(Object.values(compare.tierCc.sealed).every((v) => v !== null));
});

test('CR-205: v1.7.5 self-hosted addition retains shared board, method notes and history', async () => {
 const route=await read('../app/jev-models/v1.7.5/page.tsx');
 assert.match(route,/readJevbenchV175ForBoard\(\)/);assert.match(route,/if\(!release\)notFound\(\)/);
 ordered(route,['<JevBenchArchiveBoard','data-bh-jev175-method','<JevHistoryLazy'],'v1.7.5 page');
 assert.match(route,/previousKeys=/);assert.match(route,/categories=\{board.categories\}/);
 assert.match(route,/All 291 carried rows retain their scores and confidence intervals/);
 assert.match(route,/One new self-hosted row Sieve-31B-v2; no method change/);
});
test('CR-205: v1.7.6 self-hosted addition retains shared board, method notes and history', async () => {
 const route=await read('../app/jev-models/v1.7.6/page.tsx');
 assert.match(route,/readJevbenchV176ForBoard\(\)/);assert.match(route,/if\(!release\)notFound\(\)/);
 ordered(route,['<JevBenchArchiveBoard','data-bh-jev176-method','<JevHistoryLazy'],'v1.7.6 page');
 assert.match(route,/previousKeys=/);assert.match(route,/categories=\{board.categories\}/);
 assert.match(route,/All 292 carried rows retain their scores and confidence intervals/);
 assert.match(route,/One new self-hosted row Decisio 12B tuned commit \(variant of the Decisio family\); no method change/);
});

test('CR-205: v1.7.7 self-hosted addition retains shared board, method notes and history', async () => {
 const route=await read('../app/jev-models/v1.7.7/page.tsx');
 assert.match(route,/readJevbenchV177ForBoard\(\)/);assert.match(route,/if\(!release\)notFound\(\)/);
 ordered(route,['<JevBenchArchiveBoard','data-bh-jev177-method','<JevHistoryLazy'],'v1.7.7 page');
 assert.match(route,/previousKeys=/);assert.match(route,/categories=\{board.categories\}/);
 assert.match(route,/All 293 carried rows retain their scores and confidence intervals/);
 assert.match(route,/Two new self-hosted rows D1A Gemma 4 E4B and D1A Gemma 4 E2B; no method change/);
});

test('CR-205: v1.7.8 self-hosted addition retains shared board, method notes and history', async () => {
 const route=await read('../app/jev-models/v1.7.8/page.tsx');
 assert.match(route,/readJevbenchV178ForBoard\(\)/);assert.match(route,/if\(!release\)notFound\(\)/);
 ordered(route,['<JevBenchArchiveBoard','data-bh-jev178-method','<JevHistoryLazy'],'v1.7.8 page');
 assert.match(route,/previousKeys=/);assert.match(route,/categories=\{board.categories\}/);
 assert.match(route,/All 295 carried rows retain their scores and confidence intervals/);
 assert.match(route,/One new self-hosted row Jeff-1.1-Medium; no method change/);
});

test('CR-205: v1.7.9 addendum retains shared board, method notes and history', async () => {
 const route=await read('../app/jev-models/v1.7.9/page.tsx');
 assert.match(route,/readJevbenchV179ForBoard\(\)/);assert.match(route,/if\(!release\)notFound\(\)/);
 ordered(route,['<JevBenchArchiveBoard','data-bh-jev179-method','<JevHistoryLazy'],'v1.7.9 page');
 assert.match(route,/previousKeys=/);assert.match(route,/categories=\{board.categories\}/);
 assert.match(route,/GLiClass v4 9B; Myles-G 12B now priced at its public list price/);
 assert.match(route,/earlier releases showed a same-base ESTIMATE of USD 0.0264/);
});
