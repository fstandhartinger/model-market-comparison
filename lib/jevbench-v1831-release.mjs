import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { readJevbenchV1830ForBoard, readV1830AllData, v1830BoardInput } from './jevbench-v1830-release.mjs';
import { equateCohortRow } from './jevbench-cohort-merge.mjs';
import { copyRowPoolCategoryBounds, withRowPoolCategoryRows } from './jevbench-api-full-addenda.mjs';
import { JEV_V16_FROZEN_LIMITS } from './jevbench-jev-class.mjs';

export const V1831 = 'v1.8.31';
export const E2_REFERENCE_DRAW = 'v1.6-regular-20261203';
export const E2_ANCHOR_KEYS = Object.freeze(['torchcast-decision-27b', 'h2o-lightning-4b', 'quyet-1-0-large', 'decider-12b']);
export const E2_EXISTING_KEYS = Object.freeze(['apus-reflex-v2.3', 'minimodels-decision-hard-candy-gold', 'vlx-decide-1.0-27b', 'starlord-4b-v2.3-preview', 'cue-reflex-4b-v0.3', 'hs-decide-1-flash', 'herb-150m-v1.1.3', 'apus-reflex2-2-d1203', 'vera-large-3o']);
export const E2_UNPRICED_KEY = 'apus-reflex2-2-d1203';
export const E2_E1_NOTE = 'Pool Epoch 2 (Dec 2026+): ranked in the Epoch 2 view when priced; not equated onto the Pool Epoch 1 v1.6.0 reference scale.';
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.31';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const serializeV1831 = value => Buffer.from(JSON.stringify(value) + '\n');
const check = (condition, label) => { if (!condition) throw new Error(`Invalid ${V1831} ${label}`); };
const reviewed = manifest => manifest.review?.verdict === 'PASS' && /^[a-f0-9]{64}$/.test(manifest.review.receipt_sha256 ?? '') && Boolean(manifest.review.engine) && !/pending|synthetic/i.test(manifest.review.engine);

export function withV1831EpochLabels(artifact) {
  return { ...artifact, systems: artifact.systems.map(row => E2_EXISTING_KEYS.includes(row.key)
    ? { ...row, pool_epoch: 'e2', not_ranked_because: `${E2_E1_NOTE}${row.key === E2_UNPRICED_KEY ? ' This row remains unranked in E2: no public tariff or public parameter count; cost and Composite are unavailable.' : ''}` }
    : row) };
}

/** E1 scores, costs, rank values and every published order are carried verbatim. */
export function v1831ArtifactFrom(previous) {
  return { ...withV1831EpochLabels(previous.artifact), revision: V1831,
    label: `JevBench ${V1831} · Pool Epochs 1 and 2`, pool_epoch: 'e1',
    pool_epoch_label: 'Pool Epoch 1 (Oct–Nov 2026)',
    source_note: 'Added a separate Pool Epoch 2 (Dec 2026+) board; Pool Epoch 1 scores, costs and ranks are unchanged.',
    addendum: { predecessor: 'v1.8.30', new_keys: [], method_change: false, new_pool_epoch: 'e2', cost_basis: previous.artifact.addendum.cost_basis } };
}

function rankE2(rows, template) {
  const board = Object.fromEntries(Object.entries(template.board).map(([metric, view]) => [metric, {
    ...view, markers: [], order: rows.filter(row => row.ranked && (metric !== 'capability' ||
      (row.cost.usd_per_1000 <= JEV_V16_FROZEN_LIMITS.cost && row.speed.p50_s_adjusted <= JEV_V16_FROZEN_LIMITS.latency)))
      .sort((a, b) => (metric === 'capability' ? b.capability - a.capability : b.scores[metric] - a.scores[metric]) || a.key.localeCompare(b.key)).map(row => row.key),
  }]));
  return { board, systems: rows.map(row => {
    const ranks = Object.fromEntries(Object.entries(board).map(([metric, view]) => [metric, view.order.includes(row.key) ? view.order.indexOf(row.key) + 1 : null]));
    return { ...row, ranks, rank: ranks[template.headline] };
  }) };
}

export function buildE2Artifact(previous, anchors, equating, { applyEquating = true, offset } = {}) {
  const existing = new Map(previous.artifact.systems.map(row => [row.key, row]));
  const anchorRows = new Map(anchors.systems.map(row => [row.key, row]));
  const d1206 = equating.draws.find(draw => draw.draw === 'v1.6-regular-20261206');
  check(d1206 && equating.reference_draw === E2_REFERENCE_DRAW, 'E2 reference/equating');
  const rows = [...E2_ANCHOR_KEYS, ...E2_EXISTING_KEYS].map(key => {
    const anchor = anchorRows.get(key);
    check(existing.has(key) && (!E2_ANCHOR_KEYS.includes(key) || anchor), `E2 source row ${key}`);
    let row = anchor ? { ...existing.get(key), ...anchor } : { ...existing.get(key) };
    const draw = anchor ? { id: E2_REFERENCE_DRAW, measured_on: '2026-12-03', g_med: anchors.G_med, release: V1831 } : { ...row.draw };
    const shift = draw.id === d1206.draw && applyEquating ? (offset ?? d1206.offset) : { I: 0, C: 0 };
    row = equateCohortRow(row, shift, previous.artifact.options);
    const priced = key !== E2_UNPRICED_KEY;
    const epochNote = `Pool Epoch 2: ${draw.id === E2_REFERENCE_DRAW ? 'd1203 reference draw (zero offset)' : 'd1206 equated onto d1203; differences below about 2–3 Capability points are within equating uncertainty'}.`;
    const inherited = String(row.disclosure ?? row.notes ?? '').replace(/(?:This draw is not yet equated[^.]*\.|Anchor runs are pending[^.]*\.|Not ranked[^.]*\.)/gi, '').trim();
    const timeout = row.decision_limit?.n_over_limit ?? 0;
    const disclosure = anchor ? `Measured on d1203 for Pool Epoch 2. ${timeout} of 1,500 decisions exceeded 10 s and were counted as failed under the 10 s decision-time rule. Subject-topic labels are not verified; the subject-topic radar is omitted.` : `${inherited} ${epochNote}`;
    return { ...row, pool_epoch: 'e2', ranked: priced, listing: priced ? 'ranked' : 'unranked',
      not_ranked_because: priced ? null : 'Unpriced: no public tariff and no public parameter count. No Composite or rank.',
      disclosure, disclosures: anchor ? [disclosure] : [...(row.disclosures ?? []), epochNote], notes: disclosure, underlying: disclosure,
      ...(anchor ? {
        last_measured_on: '2026-12-03', measured_on: '2026-12-03', paid_fast_lane: false } : {}),
      draw: { ...draw, epoch: 'e2', status: draw.id === E2_REFERENCE_DRAW ? 'reference' : 'equated',
        reference_draw: E2_REFERENCE_DRAW, offset: shift,
        ...(draw.id === d1206.draw ? { offset_ci95: d1206.offset_ci95, ci_basis: 'Measured on the draw before equating; offset uncertainty reported separately.' } : {}) },
      v16: { ...row.v16, equated: draw.id === d1206.draw && applyEquating, equating_offset: shift } };
  });
  const ranked = rankE2(rows, previous.artifact);
  const common = Object.fromEntries(['benchmark', 'protocol', 'headline', 'options', 'bootstrap', 'tier_weights', 'types', 'sealed_share_of_intelligence', 'noul_method', 'views', 'method', 'provisional', 'status'].map(key => [key, previous.artifact[key]]));
  return { ...common, ...ranked, source_sha256: anchors.source_sha256, revision: V1831, pool_epoch: 'e2', pool_epoch_label: 'Pool Epoch 2 (Dec 2026+)',
    label: `JevBench ${V1831} · Pool Epoch 2`, G_med: anchors.G_med, n_ranked: 12, roster_count: 13, not_measured: [],
    addendum: { predecessor: 'v1.8.30', method_change: false, new_pool_epoch: 'e2', new_keys: E2_ANCHOR_KEYS },
    reference_draw: E2_REFERENCE_DRAW, epoch_equating: equating, source_note: 'Separate harder reserve pool from d1203 onward; not equated onto E1.',
    measurement_notes: ['E2 uses its own d1203 reference scale. Cross-draw differences below about 2–3 Capability points are within equating uncertainty.'],
    v16: { counts: { P: 300, S: 1200, selfhosted_input: 1500, api_input: 1500 }, release: E2_REFERENCE_DRAW,
      capability_formula: 'mean(Intelligence, Calibration)',
      g_med_rule: 'Each row uses the published G_med of its own draw: d1203 40.185227417569216; d1206 40.189792598132314; d1209 45.52833044812263.',
      item_sets: previous.artifact.v16.item_sets.filter(set => ['S', 'P'].includes(set.set)).map(set => ({ ...set, name: set.set === 'P' ? 'Shared E1 public set' : 'Draw-specific E2 sealed reserve', answered_by: 'every E2 system' })),
      equating: { reference_draw: E2_REFERENCE_DRAW, offsets: { I: 0, C: 0 }, min_pool: 4, pool_note: 'Four strong anchors; E2 draw offsets are recorded in epoch_equating.', rule: 'Add each draw offset to Intelligence and Calibration, clip to [0,100], then recompute Capability and Composite A/B/C.' },
      ranked_selfhosted: rows.filter(row => row.ranked).map(row => row.key) } };
}

export function buildE2Categories(previousCategories, anchors, artifact) {
  const anchorMap = new Map(anchors.systems.map(row => [row.key, row]));
  const systems = Object.fromEntries(artifact.systems.map(row => {
    const anchor = anchorMap.get(row.key);
    const cells = anchor ? Object.fromEntries([['languages', 'lang'], ['usecases', 'usecase']].map(([dim, raw]) => [dim,
      Object.fromEntries(Object.entries(anchor.v16.breakdowns[raw]).map(([key, cell]) => [key, { competence: cell.score, n: cell.n }]))]))
      : Object.fromEntries(['languages', 'usecases'].map(dim => [dim, previousCategories.systems[row.key][dim]]));
    for (const dim of ['languages', 'usecases']) {
      check(Object.keys(cells[dim]).length === (dim === 'languages' ? 23 : 20), `E2 ${row.key} ${dim} count`);
      check(Object.values(cells[dim]).every(cell => Number.isInteger(cell.n) && cell.n >= 30 && (cell.coverage_n ?? cell.n) >= 30), `E2 ${row.key} ${dim} sample floor`);
    }
    return [row.key, cells];
  }));
  const taxonomy = dim => previousCategories[dim].map(({ key, label, covers }) => ({ key, label, covers,
    n: Math.max(...Object.values(systems).map(row => row[dim][key]?.n ?? 0)), open: null, sealed: null }));
  return { benchmark: 'JevBench', kind: 'category-aggregates', revision: V1831, pool_epoch: 'e2', min_n: 30, display_min_n: 30,
    metric: previousCategories.metric, labelling: previousCategories.labelling,
    rules: ['Counts in the category key are the maximum per-system count across E2 draws; each score shows its own n. Pool splits are not supplied by these aggregate receipts.'],
    lane_note: 'Use-case and language competence are raw per-draw aggregates; every shown cell has n ≥ 30. Subject-topic labels are unverified and the subject-topic radar is omitted.',
    usecases: taxonomy('usecases'), languages: taxonomy('languages'), systems,
    lanes: Object.fromEntries(artifact.systems.map(row => [row.key, row.v16.lane])), results_sha256: hash(serializeV1831(artifact)) };
}

const releaseCache = new Map();
const allDataCache = new Map();

async function manifestWithHash(root) {
  try {
    const bytes = await readFile(`${root}/${prefix}-publication.json`);
    return { manifest: JSON.parse(bytes), sha256: hash(bytes) };
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function manifestAt(root) {
  return (await manifestWithHash(root))?.manifest ?? null;
}
async function verifiedFile(root, entry) {
  check(entry && entry.path.startsWith('data/') && !entry.path.includes('..'), 'manifest path');
  const bytes = await readFile(`${root}/${entry.path}`);
  check(hash(bytes) === entry.sha256, `${entry.path} digest`);
  return { bytes, sha256: entry.sha256, value: JSON.parse(bytes) };
}
export async function v1831PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const manifest = await manifestAt(root);
  if (!manifest || (!candidate && !reviewed(manifest))) return null;
  check(manifest.revision === V1831 && previous?.artifact.revision === 'v1.8.30' && previous.sha256 === manifest.predecessor_results_sha256, 'predecessor');
  const artifact = v1831ArtifactFrom(previous);
  const bytes = serializeV1831(artifact); const sha256 = hash(bytes);
  const anchors = (await verifiedFile(root, manifest.files.anchors)).value;
  const equating = (await verifiedFile(root, manifest.files.equating)).value;
  for (const draw of equating.draws) check(draw.receipt_sha256 === manifest.equating_receipts[draw.draw.slice(-4)], 'equating receipt');
  const epoch2 = buildE2Artifact(previous, anchors, equating);
  const epoch2Categories = buildE2Categories(previous.categories, anchors, epoch2);
  // Restore the verified predecessor's per-row pool bounds before projecting its category cells.
  const previousAllData = await readV1830AllData(root);
  const bounded = withRowPoolCategoryRows({ ...previous.categories, systems: {} }, previous.categories.systems, previousAllData.categoryView.rowCategoryPoolSizes ?? {});
  const previousBoard = v1830BoardInput(previous, { categories: bounded });
  const categories = copyRowPoolCategoryBounds(previousBoard.categories, { ...previousBoard.categories, revision: V1831, results_sha256: sha256 });
  const boardArtifact = { ...artifact, systems: withV1831EpochLabels(previousBoard.artifact).systems };
  if (manifest.files.results) check(sha256 === manifest.files.results.sha256, 'results digest');
  if (manifest.files.epoch2) {
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2)).value, epoch2), 'E2 projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2_categories)).value, epoch2Categories), 'E2 category projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.categories)).value, categories), 'E1 category projection');
  }
  check(candidate || Boolean(manifest.files.results && manifest.files.alldata && manifest.files.epoch2), 'published file set');
  return { ...previous, previous, manifest, artifact, bytes, sha256, categories, categoriesSha256: hash(serializeV1831(categories)),
    epoch2, epoch2Categories, boardArtifact, epoch2Sha256: hash(serializeV1831(epoch2)), epoch2CategoriesSha256: hash(serializeV1831(epoch2Categories)) };
}
export async function readJevbenchV1831ForBoard(root = process.cwd(), options = {}) {
  const entry = await manifestWithHash(root);
  if (!entry || (!options.candidate && !reviewed(entry.manifest))) return null;
  const key = `${root}:${entry.sha256}:${Boolean(options.candidate)}`;
  let pending = releaseCache.get(key);
  if (!pending) {
    pending = (async () => v1831PublicationFrom(await readJevbenchV1830ForBoard(root), root, options))();
    releaseCache.set(key, pending);
    pending.catch(() => { if (releaseCache.get(key) === pending) releaseCache.delete(key); });
  }
  return pending;
}
export const hasPublishedJevbenchV1831Release = async (root = process.cwd()) => Boolean(await readJevbenchV1831ForBoard(root));
export async function readV1831AllData(root = process.cwd(), epoch = 'e1') {
  const entry = await manifestWithHash(root);
  if (!entry || !reviewed(entry.manifest)) return null;
  const key = `${root}:${entry.manifest.files.alldata.sha256}`;
  let pending = allDataCache.get(key);
  if (!pending) {
    pending = verifiedFile(root, entry.manifest.files.alldata).then(file => file.value);
    allDataCache.set(key, pending);
    pending.catch(() => { if (allDataCache.get(key) === pending) allDataCache.delete(key); });
  }
  const data = await pending;
  return epoch === 'e2' ? data.epochs.e2 : data;
}
export function withV1831Epochs(board, release) {
  const project = artifact => ({ ...withV1831EpochLabels(artifact), restated_by: V1831, v1831_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged) };
}
export function v1831BoardInput(release) {
  return { artifact: release.boardArtifact, categories: release.categories };
}
