import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readJevbenchLiveCategoryView } from '../lib/jevbench-a4-model-pages.mjs';
import { readJevbenchAgentFeed } from '../lib/jevbench-agent-feed.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';
import { CURRENT_JEVBENCH_VERSION } from '../lib/jevbench-current.mjs';
import { JEV_CLASS_REFERENCE_KEY } from '../lib/jevbench-jev-class.mjs';
import { isJevbenchV16ExcludedKey } from '../lib/jevbench-v16-public-scope.mjs';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// CR-780 (18 Nov 2026, Karpo-Decision-31B / customer UID 38270): /jev-models/jev-vs-<key> read the base revision's frozen
// category cells, so every row measured on a fresh draw showed "No per-category values" there while /jev-models#compare
// showed them. Both the comparison page and the system page now read the live board's cells.
test('fresh-draw rows get live category cells that the frozen base view lacks', async () => {
  // The SEO pages take their current roster from the feed. Category cells do not depend on SEO history.
  const { feed } = await readJevbenchAgentFeed();
  const systems = feed.systems.filter(({ key }) => !isJevbenchV16ExcludedKey(key));
  const keys = systems.map(({ key }) => key);
  const frozen = jevbenchCategoryView(CURRENT_JEVBENCH_VERSION, keys, { supplement: true });
  const fresh = [];
  for (const key of keys) {
    if (frozen?.systems?.[key]) continue;
    const live = await readJevbenchLiveCategoryView([key]);
    if (live?.systems?.[key]?.usecases) fresh.push(key);
  }
  assert.ok(fresh.length > 0, 'at least one current row has live-only category cells');
  if (keys.includes('karpo_decision_31b')) assert.ok(fresh.includes('karpo_decision_31b'));
  const pair = await readJevbenchLiveCategoryView([JEV_CLASS_REFERENCE_KEY, fresh[0]]);
  assert.ok(pair?.systems?.[fresh[0]]?.usecases, 'the Jev-vs pair view carries the rival cells');
});

test('a key without live cells yields null so callers keep the frozen fallback', async () => {
  assert.equal(await readJevbenchLiveCategoryView(['no-such-system-cr780']), null);
});

test('the comparison and system pages use the live view', () => {
  const cmp = src('components/JevComparisonPage.tsx');
  assert.match(cmp, /readJevbenchLiveCategoryView\(\[jev\.key,rival\.key\]\)/);
  assert.match(cmp, /categories=\{categories\}/);
  const page = src('app/jev-models/[system]/page.tsx');
  assert.match(page, /<LiveBreakdowns cats=\{cats\} systemKey=\{row\.key\} \/>/);
  assert.match(page, /readJevbenchLiveCategoryView\(\[seoRow\.key\]\)/);
});
