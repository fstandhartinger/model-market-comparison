import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  IMAGEJEV_V04_CORE_MIN_CELL_N,
  IMAGEJEV_V04_CORE_PROVENANCE_DECISION,
  loadImageJevV04CoreFeed,
  validateImageJevV04CoreFeed,
} from '../lib/imagejev-v04-core-feed.mjs';

const rawText = await readFile(new URL('../data/imagejev-v04-core.json', import.meta.url), 'utf8');
const feedData = JSON.parse(rawText);
const copy = () => structuredClone(feedData);

test('committed Core v0.4 feed validates with >= 30 items per cell and mandatory provenance disclosure', () => {
  const valid = validateImageJevV04CoreFeed(feedData);
  assert.ok(valid, 'data/imagejev-v04-core.json must validate');
  assert.equal(valid.rows.length, 12);
  assert.equal(valid.items_sealed, 1200);
  assert.equal(valid.items_public, 300);
  assert.equal(valid.provenance.decision_key, IMAGEJEV_V04_CORE_PROVENANCE_DECISION);
  assert.equal(valid.provenance.synthetic_items, 1500);
  assert.equal(valid.provenance.real_photo_items, 0);
  for (const row of valid.rows) {
    for (const kind of ['image_type', 'use_case', 'language']) {
      for (const cell of row.breakdowns_sealed[kind]) {
        assert.ok(cell.n >= IMAGEJEV_V04_CORE_MIN_CELL_N, `${row.id} sealed ${kind}.${cell.id} n=${cell.n}`);
      }
      for (const cell of row.breakdowns_combined[kind]) {
        assert.ok(cell.n >= IMAGEJEV_V04_CORE_MIN_CELL_N, `${row.id} combined ${kind}.${cell.id} n=${cell.n}`);
      }
    }
  }
});

test('release gate: any breakdown cell below 30 scored items fails closed across image_type, use_case, and language', () => {
  assert.equal(IMAGEJEV_V04_CORE_MIN_CELL_N, 30);
  for (const kind of ['image_type', 'use_case', 'language']) {
    const mutated = copy();
    const cells = mutated.rows[0].breakdowns_sealed[kind];
    const delta = cells[0].n - 29;
    cells[0].n = 29;
    cells[0].correct = Math.min(cells[0].correct, 29);
    cells[1].n += delta;
    assert.equal(validateImageJevV04CoreFeed(mutated), null, `sealed ${kind} n=29 must fail closed`);
  }
  const badSum = copy();
  badSum.rows[0].breakdowns_sealed.use_case[0].n -= 1;
  assert.equal(validateImageJevV04CoreFeed(badSum), null, 'mismatched breakdown sum must fail closed');
});

test('provenance disclosure gate (imagejev-core-photo-floor-lift-1217): hiding generated vs real photo provenance fails closed', () => {
  const noRealPhoto = copy();
  noRealPhoto.provenance.disclosure = '1,500 generated synthetic items with imagejev-core-photo-floor-lift-1217.';
  assert.equal(validateImageJevV04CoreFeed(noRealPhoto), null, 'omitting real photo count must fail closed');

  const noGenerated = copy();
  noGenerated.provenance.disclosure = '0 real photos with imagejev-core-photo-floor-lift-1217.';
  assert.equal(validateImageJevV04CoreFeed(noGenerated), null, 'omitting generated wording must fail closed');

  const wrongKey = copy();
  wrongKey.provenance.decision_key = 'other-key';
  assert.equal(validateImageJevV04CoreFeed(wrongKey), null, 'wrong decision key must fail closed');

  const badCount = copy();
  badCount.provenance.synthetic_items = 1400;
  assert.equal(validateImageJevV04CoreFeed(badCount), null, 'synthetic + real_photo != total must fail closed');
});

test('loader fails closed on missing, malformed, or legacy v0.3 JSON', async () => {
  assert.equal(await loadImageJevV04CoreFeed(async () => { throw new Error('ENOENT'); }), null);
  assert.equal(await loadImageJevV04CoreFeed(async () => '{'), null);
  const legacy = await readFile(new URL('../data/imagejev-v03.json', import.meta.url), 'utf8');
  assert.equal(await loadImageJevV04CoreFeed(async () => legacy), null);
  assert.ok(await loadImageJevV04CoreFeed(async () => rawText));
});
