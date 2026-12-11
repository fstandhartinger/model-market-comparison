import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { imageJevBoardSystems, imageJevCompareRows } from '../lib/imagejev-board.mjs';
import { withTs20 } from '../lib/imagejev-ts20.mjs';
import { withheldCells, scoredTotal } from '../lib/imagejev-sample-floor.mjs';
const read = p => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const a = read('../data/imagejev-v03.json');
const key = 'h2o_lightning_4b_v141_d7f1_image';
const row = a.ranking.find(r => r.key === key);

test('CR-599: same-weight second read has scores and no rank in artifact and board adapters', () => {
  assert.equal(row.ranked, false);
  assert.equal(row.rank, null);
  assert.equal(row.listing, 'unranked');
  assert.equal(row.name, 'H2O-Lightning-4B v1.4.1 @d7f1b05a (image)');
  assert.match(row.not_ranked_because, /same weights \(c9b6290d\).*0.65 -> 1.0.*BM25.*transformers 5.20.2.*second read/);
  for (const rows of [imageJevBoardSystems(a), imageJevCompareRows(a)]) {
    const r = rows.find(r => r.key === key);
    assert.equal(r.rank, null);
    assert.equal(r.listing, 'unranked');
  }
  assert.ok(a.ranking.indexOf(row) > a.ranking.findLastIndex(r => r.ranked));
  assert.equal(row.tracks.core.capability, 71.83726300566951);
  assert.equal(row.tracks.core.composite.score, 68.5137371492465);
  assert.equal(row.tracks.core.cost.usd_per_1000, 0.0285248427972811);
  assert.equal(row.tracks.core.speed.raw_p50_s, 0.0862887115000035);
  assert.equal(row.tracks.core.failures, 0);
});

test('CR-599: published reread stays unranked through the later new-weights field refresh', () => {
  const existing = a.ranking.filter(r => r.key !== key && r.key !== 'minimodels_vision_one' && r.key !== 'minimodels_optical' && r.key !== 'minimodels_optical_v1_1'); // CR-866, CR-892, CR-974: rows that existed before the new ranked rows
  assert.equal(existing.length, 67);
  // CR-769 display fix: only the v1.0.7 predecessor's display name changed; hash with it swapped back keeps the pin.
  assert.equal(existing.find(r => r.key === 'h2o_lightning_31b_image').name, 'H2O-Lightning-31B v1.0.7 (image)');
  const pinned = existing.map(r => r.key === 'h2o_lightning_31b_image' ? { ...r, name: 'H2O-Lightning-31B (image)' } : r);
  const hash = createHash('sha256').update(JSON.stringify(pinned)).digest('hex');
  // CR-769: re-pinned after the normal new-weights field refresh; all rows use current field metadata; predecessor and reread scores stay unchanged.
  // CR-664 (2 Nov 2026): re-pinned after the wording fix in the measurement_source of the two Jev rows (alias jev-latest/jev-preview now point to 1.14.0).
  // The alias-reversal pin in cr-664 is refreshed with the same later field update.
  // CR-866: re-pinned after the next normal field refresh (new ranked row); only equating-driven fields, ranks and source hashes moved (verify-release proof).
  // CR-892: re-pinned after the next normal field refresh (Minimodels Optical, new ranked row); only equating-driven fields, ranks and source hashes moved (verify-release proof).
  // CR-974: re-pinned after the next normal field refresh (Minimodels Optical 1.1, new ranked row); only equating-driven fields, ranks and source hashes moved.
  assert.equal(hash, 'e2c106802b6952a3dbefc69be7e9380b6dc1da562c2502927a688fb2b808b269');
  assert.equal(existing.filter(r => r.ranked).length, 65);
});

test('CR-599: no TS20 values are borrowed; permanent exception and revision-specific cell text', () => {
  const ts = read('../data/imagejev-ts20-categories.json');
  assert.equal(ts.systems[key], undefined);
  assert.equal(ts.summary[key], undefined);
  assert.ok(ts.systems.h2o_lightning_4b_v141_image);
  const cats = withTs20(a.categories, ts);
  assert.equal(cats.systems[key].typesafe, undefined);
  assert.equal(cats.missing[key], 'not measured for this revision (temperature refit); ranked TS20 is on the @cc18ee33 row');
  const exceptions = read('../data/jevbench-breakdown-exceptions.json').entries.filter(e => e.key === key);
  assert.equal(exceptions.length, 1);
  assert.deepEqual(exceptions[0].dims, ['typesafe']);
  assert.equal(exceptions[0].decision, 'board #31072');
  assert.match(exceptions[0].reason, /Permanent/);
  const compare = readFileSync(new URL('../components/JevCompareV15.tsx', import.meta.url), 'utf8');
  // v1.8.10 fast path: the row reason now comes through dimMissing (a per-dimension reason first, then the row's cats.missing reason).
  assert.match(compare, /texts: cells.map\(\(v, i\).*(cats.missing\[pair\[i\].key\]|dimMissing\(cats, pair\[i\].key, dim.key\))/);
  assert.match(compare, /const dimMissing = .*cats\.missingDims\?\.\[key\]\?\.\[dim\] \?\? cats\.missing\[key\];/);
  assert.match(compare, /const absent = pair.filter\(\(r\) => !categories!.systems\[r.key\]\?\.\[dim.key\]\)/);
});

test('CR-599: pinned provenance, full image coverage, refit disclosure and unchanged top-five addendum', () => {
  assert.match(row.repo, /d7f1b05aa0b4e789b3896116f309ef842440e260$/);
  assert.equal(row.licence, 'Apache-2.0');
  for (const text of ['temperature 1.0', 'MAX_LEN 40960', 'GPU_UTIL 0.70', '1,048,576', 'transformers 5.20.2', 'vLLM 0.30.0', '@b05cc29a', '1,500 of 1,500 answered', 'state_selection_items: 0 of 1,500', 'effort_log_match true', '12,210', '1,493', '3,961']) assert.ok(row.measurement_source.includes(text), text);
  assert.match(row.pricing_note, /USD 1.19 per GPU-hour/);
  assert.match(row.pricing_note, /USD 2.661 per hour/);
  const cov = read('../data/raw/benchmarks/jevbench/multimodal-preview/answered-coverage-v0.3.json').systems[key];
  assert.equal(cov.source.output_sha256, '1918cf93c071c43a921d0b7e1231683736826ba9e3e5ea5f2abee598e933642d');
  assert.equal(cov.source.public_score_sha256, row.source_sha256);
  for (const dim of ['capabilities', 'usecases']) {
    assert.equal(scoredTotal(a.categories, key, dim, cov), 1500);
    for (const c of Object.values(cov.cells[dim])) assert.equal(c[0], c[1]);
  }
  const page = readFileSync(new URL('../components/ImageJevV03Page.tsx', import.meta.url), 'utf8');
  assert.match(page, /28 Oct 2026 addendum, unranked second read/);
  assert.match(page, /@d7f1b05a Capability 71.84, composite 68.51; @cc18ee33 Capability 66.16, composite 66.58 \(deltas \+5.68 and \+1.93 points\)/);
  assert.match(page, /all top-five lists unchanged/);
});

test('CR-599 (critic F1): the Capability headline lists the second read below every ranked in-class row', async () => {
  const { imageJevCapabilityLimits } = await import('../lib/imagejev-board.mjs');
  const { jevClassRows } = await import('../lib/jevbench-jev-class.mjs');
  const { jevBelowRankedLast, JEV_BELOW_RANKED_KEYS } = await import('../lib/jev-below-ranked.mjs');
  const { jevFoldWithPinned } = await import('../lib/jevbench-scope.mjs');
  assert.deepEqual([...JEV_BELOW_RANKED_KEYS], [key]);
  const sys = imageJevBoardSystems(a); const lim = imageJevCapabilityLimits(a);
  const cls = jevClassRows(sys, { limits: lim, factor: lim.factor, referenceLabel: lim.referenceLabel });
  const inside = jevBelowRankedLast(cls.rows.filter((r) => r.inClass));
  const at = inside.findIndex((r) => r.row.key === key);
  assert.ok(at >= 0, 'second read is in class');
  assert.equal(at, inside.length - 1);
  assert.ok(inside.slice(0, at).every((r) => r.row.key !== key));
  const without = cls.rows.filter((r) => r.inClass && r.row.key !== key).map((r) => r.row.key);
  assert.deepEqual(inside.slice(0, -1).map((r) => r.row.key), without, 'every other row keeps its order');
  const { head } = jevFoldWithPinned(inside, 10, () => false);
  assert.ok(head.every((r) => r.row.key !== key), 'not inside the visible top ten');
  assert.ok(inside.some((r) => r.row.key === 'h2o_lightning_4b_v141_image' && r.row.ranked), 'ranked @cc18ee33 row stays in class after the new 31B entry moves it beyond the first ten');
  assert.equal(head.length, 10);
  assert.ok(head.every((r) => r.row.ranked), 'the visible top ten are exactly ten ranked rows');
});
