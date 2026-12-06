import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire, register } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JEV_ARCHIVE_BOARD_VERSIONS, readJevArchiveBoardProps } from '../lib/jevbench-archive-board-input.mjs';
import { assembleJevBoard } from '../lib/jevbench-live-board.mjs';
import { JEV_LEGACY_ARCHIVE_VERSIONS } from '../lib/jevbench-archive-legacy-input.mjs';
import { jevArchiveComparisonCategories } from '../lib/jevbench-archive-board-view.mjs';
import { archiveProofVersions, JEV_ARCHIVE_FULL_PROOF } from './jevbench-archive-proof-sample.mjs';
register('./jevbench-archive-loader-hooks.mjs', import.meta.url);
const { GET, generateStaticParams, dynamic, dynamicParams } = await import('../app/api/jevbench/[version]/board/route.ts');
const { JevBenchArchiveBoard } = await import('../components/JevBenchArchiveBoard.tsx');
const { JevBenchV16Board, JevBenchV16ArchiveMethod, JEV_BOARD_REVISIONS } = await import('../components/JevBenchV16Board.tsx');
const BASE = 'd5e8e19ab914bf9120b572d55601a2c24c921ea7';
// These endpoints are force-static: exercise the actual production-build path against the immutable committed snapshot.
// Each cold cache still validates the complete predecessor chain. Dedicated release/fixture tests retain uncached mode.
const previousPhase = process.env.NEXT_PHASE;
before(() => { process.env.NEXT_PHASE = 'phase-production-build'; });
after(() => { if (previousPhase === undefined) delete process.env.NEXT_PHASE; else process.env.NEXT_PHASE = previousPhase; });
const normalize = value => JSON.parse(JSON.stringify(value));
const baselineBytes = await readFile(new URL('./fixtures/jevbench-archive-baseline.json', import.meta.url));
const baseline = JSON.parse(baselineBytes);
assert.equal(baseline.revision, BASE);
assert.equal(createHash('sha256').update(baselineBytes).digest('hex'), '5daac2fa29f9680bf5352ab74256c734513274207dc9d3f01e0c1d6bf622d7ab');

function compile(source, file, componentModules = null) {
  const require = createRequire(new URL('../' + file, import.meta.url));
  const code = ts.transpileModule(source, { compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  runInNewContext(code, { module, exports: module.exports, require: id => {
    if (componentModules?.has(id)) return componentModules.get(id);
    if (id === './JevBenchV16Board') return { JevBenchV16Board: Object.assign(() => null, { componentName: 'JevBenchV16Board' }), JEV_BOARD_REVISIONS };
    if (id.includes('/components/') || (file === 'components/JevBenchV16ReleaseRoute.tsx' && id.startsWith('./'))) return new Proxy({}, { get: (_, name) => {
      const fn = () => null; fn.componentName = String(name); return fn;
    } });
    if (id === 'next/navigation') return { notFound() { throw Error('notFound'); } };
    if (id.endsWith('/lib/seo')) return { seoTitle: value => value };
    return require(id);
  } });
  return module.exports;
}
function findBoard(node, componentName = 'JevBenchV16Board') {
  if (!node || typeof node !== 'object') return null;
  if (node.type?.componentName === componentName || node.type?.name === componentName) return node.props;
  for (const child of [node.props?.children].flat(Infinity)) {
    const result = findBoard(child, componentName); if (result) return result;
  }
  return null;
}
// Independent oracle: execute the hash-pinned ORIGINAL renderer to obtain the category props
// it passed to the compare component. Do not use the new route's projection helper as its own oracle.
const originalBoardFile = 'components/JevBenchV16Board.tsx';
const originalBoardSource = baseline.files[originalBoardFile];
const originalBoardAst = ts.createSourceFile(originalBoardFile, originalBoardSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const originalModules = new Map();
for (const stmt of originalBoardAst.statements.filter(ts.isImportDeclaration)) {
  const spec = stmt.moduleSpecifier.text;
  if (spec.startsWith('./') && !stmt.importClause?.isTypeOnly) {
    try { originalModules.set(spec, await import(new URL('../components/' + spec.slice(2) + '.tsx', import.meta.url))); }
    catch (e) { if (spec !== './jevClassView') throw e; originalModules.set(spec, await import('../components/jevClassView.ts')); }
  }
}
// CR-937 (page weight): the Languages table is drawn by JevLanguageTableControls from compact cell data (cells no longer repeat the
// row title in each tooltip), so the frozen original renderer's table is not comparable byte for byte. The original board's table
// is rendered as nothing and the new board's controls + table block is cut from its markup; the language table has its own proofs
// (jevbench-v163-language-render, jevbench-language-table-controls: cell strings equal the legacy ones, hover completion).
originalModules.set('./JevLanguageTableControls', { JevLanguageTableControls: () => null });
const withoutLanguageTable = html => html.replace(/<div class="mt-3 flex flex-wrap items-end gap-x-4[^"]*" data-bh-jev16-language-controls="true">[\s\S]*?<\/table><\/div>/, '');
const OriginalBoard = compile(originalBoardSource, originalBoardFile, originalModules).JevBenchV16Board;
// The original factories inherited the live category pool. Give the frozen renderer the
// historical pool so later live additions cannot change the comparison it expects.
const historicalAssembly = {
  assembleJevBoard: args => assembleJevBoard({ ...args, archive: true }),
};
async function originalPageProps(version) {
  const file = `app/jev-models/${version}/page.tsx`;
  const pageModules = new Map([['../../../lib/jevbench-live-board.mjs', historicalAssembly]]);
  const tree = await compile(baseline.files[file], file, pageModules).default();
  let props = findBoard(tree);
  if (!props) {
    const routeProps = findBoard(tree, 'JevBenchV16ReleaseRoute');
    assert.ok(routeProps, 'found original release route');
    const routeFile = 'components/JevBenchV16ReleaseRoute.tsx';
    const routeModules = new Map([['../lib/jevbench-live-board.mjs', historicalAssembly]]);
    const route = compile(baseline.files[routeFile], routeFile, routeModules);
    props = findBoard(await route.JevBenchV16ReleaseRoute(routeProps));
  }
  assert.ok(props, 'found original board');
  return props;
}
const legacyProps = new Map();
// Captured before CR-953 on both public hosts at 35461cf6. These two archives exposed
// the live-pool regression and must retain the deployed category payload byte for byte.
const deployedCategoryDigests = new Map([
  ['v1.8.10', '0f5bdaaffeb60d5f3d7a0dd5948150743b2b08ceae464ef18fc8bcd9765825ee'],
  ['v1.8.20', 'de5544e9c2fe20333d8a55ff64299b5f0412304819692b8057b7c8751e975aa1'],
]);
const frozenArchiveVersions = Object.keys(baseline.files).map(file => file.match(/^app\/jev-models\/(v[\d.]+)\/page\.tsx$/)?.[1]).filter(Boolean);
const proofVersions = archiveProofVersions(frozenArchiveVersions);
console.info(`Archive board proof: ${proofVersions.length} of ${frozenArchiveVersions.length} versions${JEV_ARCHIVE_FULL_PROOF ? ' (full)' : ' (sample; JEV_ARCHIVE_FULL_PROOF=1 for all)'}`);
for (const version of proofVersions) {
  test(`${version}: static JSON exactly preserves every original board prop and comparison category`, async () => {
    const file = `app/jev-models/${version}/page.tsx`;
    const source = baseline.files[file];
    const old = await originalPageProps(version);
    const props = await readJevArchiveBoardProps(version);
    assert.deepEqual(normalize(props), normalize(old));
    const response = await GET(new Request(`http://localhost/api/jevbench/${version}/board`), { params: Promise.resolve({ version }) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=3600');
    const json = await response.json();
    assert.deepEqual(json.props, normalize(old));
    const originalCompare = findBoard(OriginalBoard(old), 'JevCompareV15');
    assert.ok(originalCompare?.categories, 'found the original renderer comparison projection');
    assert.deepEqual(json.comparisonCategories, normalize(originalCompare.categories), 'all comparison cells and disclosures equal the original renderer');
    const expectedDigest = deployedCategoryDigests.get(version);
    if (expectedDigest) {
      const digest = createHash('sha256').update(JSON.stringify(json.comparisonCategories)).digest('hex');
      assert.equal(digest, expectedDigest, 'comparison categories equal the deployed predecessor');
    }
    const page = await readFile(new URL('../' + file, import.meta.url), 'utf8');
    assert.equal(page.replaceAll('JevBenchArchiveBoard', 'JevBenchV16Board').replace('components/JevBenchV16Board', 'components/JevBenchV16Board').replace(` version="${version}"`, ''), source, 'only wrapper import/name and version changed');
    legacyProps.set(version, old);
  });
}

test('static route publishes only the explicit archive allowlist', async () => {
  const frozenVersions = Object.keys(baseline.files).map(file => file.match(/^app\/jev-models\/(v[\d.]+)\/page\.tsx$/)?.[1]).filter(Boolean);
  assert.equal(frozenVersions.length, 86);
  for (const version of frozenVersions) assert.ok(JEV_ARCHIVE_BOARD_VERSIONS.includes(version), `${version} remains in the allowlist`);
  assert.equal(dynamic, 'force-static'); assert.equal(dynamicParams, false);
  assert.deepEqual(generateStaticParams(), [...JEV_ARCHIVE_BOARD_VERSIONS, ...JEV_LEGACY_ARCHIVE_VERSIONS].map(version => ({ version })));
  for (const version of ['board-open', '../v1.8.20', 'constructor', 'v9.9.9']) {
    assert.equal(await readJevArchiveBoardProps(version), null);
    assert.equal((await GET(new Request('http://localhost'), { params: Promise.resolve({ version }) })).status, 404);
  }
});

test('summary is useful without JavaScript and its loader receives only a version', async () => {
  const props = await readJevArchiveBoardProps('v1.8.20');
  const node = JevBenchArchiveBoard({ version: 'v1.8.20', ...props });
  const loader = node.props.children.at(-2);
  assert.deepEqual(loader.props, { version: 'v1.8.20' });
  const html = renderToStaticMarkup(node);
  assert.equal((html.match(/data-bh-jev-archive-row=/g) ?? []).length, 20);
  assert.ok(Buffer.byteLength(html) < 300_000);
  for (const text of ['Capability Score', 'Composite', 'Cost / 1,000 decisions', props.sha256, 'Load full board', '2026-11-22', 'data-bh-jev16-method', '/api/jevbench/v1.8.20/board']) assert.ok(html.includes(text));
});

test('client renderer preserves original full-board markup for every proved modern archive', async () => {
  const OldBoard = OriginalBoard;
  for (const version of proofVersions) {
    const props = legacyProps.get(version) ?? await originalPageProps(version);
    const response = await GET(new Request(`http://localhost/api/jevbench/${version}/board`), { params: Promise.resolve({ version }) });
    assert.equal(response.status, 200);
    const { props: transported, comparisonCategories: categories } = await response.json();
    const actual = withoutLanguageTable(renderToStaticMarkup(React.createElement(JevBenchV16Board, { ...transported, comparisonCategories: categories })));
    const expected = renderToStaticMarkup(React.createElement(OldBoard, props));
    if (actual !== expected) {
      let at = 0; while (at < actual.length && actual[at] === expected[at]) at++;
      assert.fail(`${version}: markup differs at ${at}; actual=${JSON.stringify(actual.slice(Math.max(0, at - 120), at + 300))}; expected=${JSON.stringify(expected.slice(Math.max(0, at - 120), at + 300))}`);
    }
    console.info('Full board markup identical after static JSON:', version);
  }
});

test('full-board browser module graph contains no Node built-ins or server-only modules', async () => {
  const { stat } = await import('node:fs/promises');
  const pending = [new URL('../components/JevBenchV16Board.tsx', import.meta.url)];
  const seen = new Set();
  while (pending.length) {
    const url = pending.pop();
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    const source = await readFile(url, 'utf8');
    const file = ts.createSourceFile(url.pathname, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    for (const stmt of file.statements.filter(ts.isImportDeclaration)) {
      if (stmt.importClause?.isTypeOnly) continue;
      const bindings = stmt.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings) && bindings.elements.length && bindings.elements.every(e => e.isTypeOnly) && !stmt.importClause.name) continue;
      const spec = stmt.moduleSpecifier.text;
      assert.ok(!spec.startsWith('node:') && spec !== 'server-only', `${url.pathname} imports ${spec}`);
      if (!spec.startsWith('.') || spec.endsWith('.json')) continue;
      let child;
      for (const suffix of ['', '.tsx', '.ts', '.mjs']) {
        const candidate = new URL(spec + suffix, url);
        try { if ((await stat(candidate)).isFile()) { child = candidate; break; } } catch {}
      }
      assert.ok(child, `resolved ${spec} from ${url.pathname}`);
      pending.push(child);
    }
  }
  assert.ok(seen.size > 20, 'traversed the full render graph');
});

test('server method exactly replaces the method suppressed after client loading', async () => {
  const props = await readJevArchiveBoardProps('v1.6.30');
  const comparisonCategories = normalize(jevArchiveComparisonCategories(props));
  const transported = { ...normalize(props), comparisonCategories };
  const complete = renderToStaticMarkup(React.createElement(JevBenchV16Board, transported));
  const lazyBoard = renderToStaticMarkup(React.createElement(JevBenchV16Board, { ...transported, hideMethod: true }));
  const serverMethod = renderToStaticMarkup(React.createElement(JevBenchV16ArchiveMethod, props));
  assert.ok(complete.includes(serverMethod));
  assert.equal(complete.replace(serverMethod, ''), lazyBoard);
});
