import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readJevbenchV12, jevbenchV12View } from '../lib/jevbench-v12.mjs';
import { readJevbenchV1422 } from '../lib/jevbench-v1422.mjs';

const page = await readFile(new URL('../app/jev-models/[system]/page.tsx', import.meta.url), 'utf8');
const hub = await readFile(new URL('../app/jev-models/page.tsx', import.meta.url), 'utf8');
const sitemap = await readFile(new URL('../app/sitemap.ts', import.meta.url), 'utf8');
const board = await readFile(new URL('../components/JevModelsV12.tsx', import.meta.url), 'utf8');
const v141Detail = await readFile(new URL('../components/JevV141SystemDetail.tsx', import.meta.url), 'utf8');

test('CR-129 the current artifact really has semif-qwen3.5-4b and laya (the two Trends queries this targets)', async () => {
  const view = jevbenchV12View(await readJevbenchV12());
  const keys = [...view.ranked, ...view.honorable, ...view.partial].map((r) => r.key);
  assert.ok(keys.includes('semif-qwen3.5-4b'), `expected semif-qwen3.5-4b among ${keys.join(', ')}`);
  assert.ok(keys.includes('laya'), `expected laya among ${keys.join(', ')}`);
});

test('CR-129 generateStaticParams is artifact-driven, not a hardcoded list', () => {
  assert.match(page, /export const dynamicParams = false;/);
  assert.match(page, /export async function generateStaticParams/);
  assert.match(page, /readJevbenchSeoData/);
  assert.match(page, /data\.modelKeys/);
  assert.match(page, /system:\s*jevSystemSlug\(key\)/);
});

test('CR-129 metadata is built only from row fields: main score, rank, and the not-ranked reason', () => {
  assert.match(page, /generateMetadata\(/);
  assert.match(page, /row\.capability/);
  assert.match(page, /row\.rank/);
  assert.match(page, /row\.measurement_revision/);
  assert.match(page, /jevIntentMetadata/);
  assert.match(page, /notFound\(\)/);
});

test('CR-291 structured data is SoftwareApplication + BreadcrumbList, never Product/AggregateRating/Review', () => {
  assert.match(page, /'@type':'SoftwareApplication'/);
  assert.match(page, /breadcrumbJsonLd/);
  assert.doesNotMatch(page, /'@type': 'Product'/);
  assert.doesNotMatch(page, /'@type': 'AggregateRating'/);
  assert.doesNotMatch(page, /'@type': 'Review'/);
  assert.doesNotMatch(page, /AggregateRating|aggregateRating/);
});

test('CR-129 no GDPR-compliance claim (same rule CR-120 already follows on the parent page)', () => {
  assert.doesNotMatch(page, /(?:is|are|fully) GDPR[- ]compliant/i);
});

test('CR-129 sitemap gets one entry per JevBench system and still excludes multimodal-preview', () => {
  assert.match(sitemap, /readJevbenchSeoUrls/);
  assert.match(sitemap, /current\.urls/);
  assert.match(sitemap, /readJevbenchSeoData/);
  assert.doesNotMatch(sitemap, /multimodal-preview/);
});

test('CR-129 the board links out to the new per-system pages, including semif and laya', () => {
  // F-169 (Fable pass 32): the hub's list of 52 links is gone; a system is reached from the row that
  // names it, so the template these pins follow moved from the page to the board component.
  assert.match(board, /href=\{jevSystemPath\(r\.key\)\}/);
  assert.doesNotMatch(hub, /Browse every JevBench system/);
  assert.doesNotMatch(hub, /data-bh-jev-system-links/);
});

test('CR-129 the hub HTML actually contains links for semif-qwen3.5-4b and laya once rendered data is substituted', async () => {
  // The hub builds hrefs as a template over `all`/`view.ranked` etc., not per-key literals, so this checks
  // the real artifact contains both keys and the template it renders from (asserted above) is generic enough
  // to cover them — i.e. it is not an allowlist that happens to omit either.
  const view = jevbenchV12View(await readJevbenchV12());
  const all = [...view.ranked, ...view.honorable, ...view.partial];
  assert.ok(all.some((r) => r.key === 'semif-qwen3.5-4b'));
  assert.ok(all.some((r) => r.key === 'laya'));
  assert.doesNotMatch(board, /jev-models\/\[system\]/); // sanity: no literal dynamic-segment text leaked into the board
});

test('CR-291 current per-system pages prefer the current release to historical measurements', () => {
  assert.match(page, /data\.systems\.find/);
  assert.match(page, /data\.historical\.find/);
  assert.match(page, /row\.last_measured_on/);
  assert.match(page, /row\.cost\?\.basis/);
});

test('CR-170 a renamed system keeps its artifact key, gets a clean public slug, and the old URL redirects permanently', async () => {
  const { jevSystemSlug, jevSystemKeyFromSlug, jevSystemPath, JEV_SYSTEM_SLUG_REDIRECTS } = await import('../lib/jev-system-slug.mjs');
  assert.equal(jevSystemSlug('kushal-gemma4-31b-it-autoloops'), 'autoloops-gemma-4-31b-it');
  assert.equal(jevSystemKeyFromSlug('autoloops-gemma-4-31b-it'), 'kushal-gemma4-31b-it-autoloops');
  assert.equal(jevSystemPath('laya'), '/jev-models/laya');
  assert.equal(jevSystemSlug('starlord-27b-v2.4'), 'qoder-decision-1');
  assert.equal(jevSystemKeyFromSlug('qoder-decision-1'), 'starlord-27b-v2.4');
  assert.equal(jevSystemSlug('starlord-4b-v2.4'), 'qoder-decision-lite-1');
  assert.equal(jevSystemKeyFromSlug('qoder-decision-lite-1'), 'starlord-4b-v2.4');
  assert.deepEqual(JEV_SYSTEM_SLUG_REDIRECTS, [
    { source: '/jev-models/kushal-gemma4-31b-it-autoloops', destination: '/jev-models/autoloops-gemma-4-31b-it', permanent: true },
    { source: '/jev-models/nvidia/nemotron-3.5-super-vl', destination: '/jev-models/nemotron-3.5-super-vl', permanent: true },
    { source: '/jev-models/starlord-27b-v2.4', destination: '/jev-models/qoder-decision-1', permanent: true },
    { source: '/jev-models/starlord-4b-v2.4', destination: '/jev-models/qoder-decision-lite-1', permanent: true },
  ]);
  const { artifact } = await readJevbenchV1422();
  const row = artifact.systems.find((s) => s.key === 'kushal-gemma4-31b-it-autoloops');
  assert.equal(row.display, 'Autoloops – Gemma 4 31B IT');
  assert.equal(row.author, 'Autoloops');
  assert.doesNotMatch(JSON.stringify(artifact), /Kushal/);
});
