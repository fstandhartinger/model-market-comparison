import assert from 'node:assert/strict';
import test from 'node:test';
import { readJevbenchV1829ForBoard } from '../lib/jevbench-v1829-release.mjs';
import { readJevbenchV1830ForBoard, v1830PublicationFrom } from '../lib/jevbench-v1830-release.mjs';
import { readJevArchiveBoardProps } from '../lib/jevbench-archive-board-input.mjs';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';
import { JEV_V16_CLASS_OPTIONS, jevClassRows } from '../lib/jevbench-jev-class.mjs';
import { jevbenchScopeArtifact } from '../lib/jevbench-scope.mjs';

const version = 'v1.8.30';
const key = 'apus-reflex2-2';
const previous = await readJevbenchV1829ForBoard();
const candidate = await v1830PublicationFrom(previous, process.cwd(), { candidate: true });
const before = previous.artifact;
const after = candidate.artifact;

test('only APUS pricing and ranks change, with stable predecessor rank order', () => {
  const ignoreRanks = ({ rank, ranks, ...row }) => row;
  assert.deepEqual(after.systems.map(row => row.key), before.systems.map(row => row.key));
  assert.deepEqual(after.systems.filter(row => row.key !== key).map(ignoreRanks),
    before.systems.filter(row => row.key !== key).map(ignoreRanks));
  assert.deepEqual(after.method, before.method);
  assert.equal(after.n_ranked, before.n_ranked + 1);
  for (const [metric, { order }] of Object.entries(after.board)) {
    assert.deepEqual(order.filter(entry => entry !== key), before.board[metric].order);
    const rows = new Map(after.systems.map(row => [row.key, row]));
    order.forEach((entry, index) => assert.equal(rows.get(entry).ranks[metric], index + 1));
  }
  const row = after.systems.find(row => row.key === key);
  assert.equal(row.cost.usd_per_1000, 0.07650692075218268);
  assert.equal(row.cost.common_basis.n_items, 1489);
  assert.equal(row.listing, 'ranked_over_cap');
  assert.equal(row.paid_fast_lane, true);
  assert.equal(row.draw.id, 'v1.6-regular-20261027');
  assert.equal(row.v16.n_items, 1500);
  assert.ok(Math.abs(row.scores.A - 51.47506353249052) < 1e-12);
  assert.match(row.cost.basis, /market-reference floor.*exceeds the official cost cap/);
  const api = jevbenchScopeArtifact(after, 'api');
  assert.equal(jevClassRows(api.systems, JEV_V16_CLASS_OPTIONS).rows.find(item => item.row.key === key).inClass, false);
  assert.deepEqual(row.v16.breakdowns, before.systems.find(previous => previous.key === key).v16.breakdowns);
});

test('release and All-data share the publication gate and the same archive inputs', async () => {
  await assert.rejects(v1830PublicationFrom({ ...previous, sha256: 'wrong' }, process.cwd(), { candidate: true }), /predecessor/);
  const published = await readJevbenchV1830ForBoard();
  const data = await readJevAllDataInput(version);
  if (candidate.manifest.review.verdict !== 'PASS') {
    assert.equal(published, null);
    assert.equal(data, null);
    return;
  }
  assert.equal(published.sha256, candidate.sha256);
  const archive = await readJevArchiveBoardProps(version);
  assert.deepEqual(data.artifact, archive.artifact);
  assert.ok(data.previousKeys.includes(key));
  const keys = [...new Set([...archive.artifact.systems, ...archive.artifact.not_measured].map(row => row.key))];
  assert.deepEqual(data.categoryView, jevbenchCategoryView(version, keys, { artifact: archive.categories }));
  const cells = archive.categories.systems[key];
  assert.equal(cells.topics, undefined);
  for (const dim of ['languages', 'usecases']) {
    assert.ok(Object.keys(cells[dim]).length > 0);
    for (const cell of Object.values(cells[dim])) assert.ok(cell.n >= 30 && (cell.coverage_n ?? cell.n) >= 30);
  }
});
