import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { readJevbenchV1831ForBoard } from './jevbench-v1831-release.mjs';
import { equateCohortRow } from './jevbench-cohort-merge.mjs';
import { copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';
import { JEV_V16_FROZEN_LIMITS } from './jevbench-jev-class.mjs';

export const V1832 = 'v1.8.32';
export const E2_REFERENCE_DRAW = 'v1.6-regular-20261203';
export const E2_NEW_DRAW = 'v1.6-regular-20261209';
export const E2_NEW_KEYS = Object.freeze(['torchcast-decision-31b-v1.0', 'torchcast-decision-4b-v1.3', 'arcbright-elf-1-12b-r2']);
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.32';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const serializeV1832 = value => Buffer.from(JSON.stringify(value) + '\n');
const check = (condition, label) => { if (!condition) throw new Error(`Invalid ${V1832} ${label}`); };
const reviewed = manifest => manifest.review?.verdict === 'PASS' && /^[a-f0-9]{64}$/.test(manifest.review.receipt_sha256 ?? '') && Boolean(manifest.review.engine) && !/pending|synthetic/i.test(manifest.review.engine);

/** E1 rows and all board orders remain exactly the v1.8.31 snapshot. */
export function v1832ArtifactFrom(previous) {
  return { ...previous.artifact, revision: V1832, label: `JevBench ${V1832} · Pool Epochs 1 and 2`,
    source_note: 'Pool Epoch 2 open-weight leaders addendum; Pool Epoch 1 scores, costs and ranks are unchanged.',
    addendum: { ...previous.artifact.addendum, predecessor: 'v1.8.31', new_keys: [], method_change: false } };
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

export function buildE2V1832Artifact(previous, owpod, equating, { applyEquating = true, offset } = {}) {
  check(owpod.systems.length === 3 && new Set(owpod.systems.map(row => row.key)).size === 3 && owpod.systems.every(row => E2_NEW_KEYS.includes(row.key)), 'new roster');
  check(!/"(?:family|probs_as_returned|gold|items|item_id|prompt)"\s*:/.test(JSON.stringify(owpod)), 'aggregate-only source');
  const receipt = equating.draws.find(draw => draw.draw === E2_NEW_DRAW);
  check(receipt && equating.reference_draw === E2_REFERENCE_DRAW, 'equating reference');
  const shift = applyEquating ? (offset ?? receipt.offset) : { I: 0, C: 0 };
  const rows = [...previous.epoch2.systems, ...E2_NEW_KEYS.map(key => {
    const metadata = previous.artifact.systems.find(row => row.key === key);
    check(metadata, `E1 metadata ${key}`);
    const scored = owpod.systems.find(row => row.key === key);
    const raw = { ...metadata, ...scored, base_model: metadata.base_model ?? (key === 'torchcast-decision-4b-v1.3' ? 'Qwen/Qwen3.5-4B' : undefined) };
    const row = equateCohortRow(raw, shift, previous.epoch2.options);
    const pin = key === 'torchcast-decision-31b-v1.0'
      ? 'torchcast-ai/torchcast-decision-31b@1e267fc9409654a3ac91c123265c21cddce73a3b'
      : key === 'torchcast-decision-4b-v1.3'
        ? 'torchcast-ai/torchcast-decision-4b@004acea2e23056bc79415cfa69b9f3ea4254e6d0 (tag v1.3.0)'
        : 'arcbright/elf-1-12b@1018696022ae3fdd9cb8a93e3e972f69c11184c1; ELF_TRUNCATE=1';
    const disclosure = `Measured on d1209, pinned to ${pin}. 1,500/1,500 decisions complete; 0 of 1,500 > 10 s. d1209 equated onto d1203 for Pool Epoch 2; differences below about 2–3 Capability points are within equating uncertainty. Subject-topic labels are not verified; the subject-topic radar is omitted.`;
    return { ...row, published_scores: { axes: raw.axes, scores: raw.scores, capability: raw.capability },
      pool_epoch: 'e2', ranked: true, listing: 'ranked', not_ranked_because: null, remeasured_in: V1832,
      disclosure, disclosures: [disclosure], notes: disclosure, underlying: disclosure,
      last_measured_on: '2026-12-12', measured_on: '2026-12-12', paid_fast_lane: false,
      draw: { id: E2_NEW_DRAW, status: 'equated', epoch: 'e2', reference_draw: E2_REFERENCE_DRAW,
        offset: shift, offset_ci95: receipt.offset_ci95, g_med: owpod.G_med, measured_on: '2026-12-12', release: V1832,
        ci_basis: 'Measured on the draw before equating; offset uncertainty reported separately.' },
      v16: { ...row.v16, equated: applyEquating, equating_offset: shift } };
  })];
  return { ...previous.epoch2, ...rankE2(rows, previous.epoch2), revision: V1832,
    label: `JevBench ${V1832} · Pool Epoch 2`, n_ranked: 15, roster_count: 16,
    source_sha256: owpod.source_sha256, epoch_equating: equating,
    addendum: { predecessor: 'v1.8.31', method_change: false, new_keys: E2_NEW_KEYS },
    v16: { ...previous.epoch2.v16, ranked_selfhosted: rows.filter(row => row.ranked).map(row => row.key) } };
}

export function buildE2V1832Categories(previousCategories, anchors, artifact) {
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
  return { benchmark: 'JevBench', kind: 'category-aggregates', revision: V1832, pool_epoch: 'e2', min_n: 30, display_min_n: 30,
    metric: previousCategories.metric, labelling: previousCategories.labelling,
    rules: ['Counts in the category key are the maximum per-system count across E2 draws; each score shows its own n. Pool splits are not supplied by these aggregate receipts.'],
    lane_note: 'Use-case and language competence are raw per-draw aggregates; every shown cell has n ≥ 30. Subject-topic labels are unverified and the subject-topic radar is omitted.',
    usecases: taxonomy('usecases'), languages: taxonomy('languages'), systems,
    lanes: Object.fromEntries(artifact.systems.map(row => [row.key, row.v16.lane])), results_sha256: hash(serializeV1832(artifact)) };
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
export async function v1832PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const manifest = await manifestAt(root);
  if (!manifest || (!candidate && !reviewed(manifest))) return null;
  check(manifest.revision === V1832 && previous?.artifact.revision === 'v1.8.31' && previous.sha256 === manifest.predecessor_results_sha256, 'predecessor');
  const artifact = v1832ArtifactFrom(previous);
  const bytes = serializeV1832(artifact); const sha256 = hash(bytes);
  const owpod = (await verifiedFile(root, manifest.files.owpod)).value;
  const equating = (await verifiedFile(root, manifest.files.equating)).value;
  check(equating.draws.find(draw => draw.draw === E2_NEW_DRAW)?.receipt_sha256 === manifest.equating_receipts['1209'], 'equating receipt');
  const epoch2 = buildE2V1832Artifact(previous, owpod, equating);
  const epoch2Categories = buildE2V1832Categories(previous.epoch2Categories, owpod, epoch2);
  const categories = copyRowPoolCategoryBounds(previous.categories, { ...previous.categories, revision: V1832, results_sha256: sha256 });
  const boardArtifact = { ...artifact, systems: previous.boardArtifact.systems };
  if (manifest.files.results) check(sha256 === manifest.files.results.sha256, 'results digest');
  if (manifest.files.epoch2) {
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2)).value, epoch2), 'E2 projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2_categories)).value, epoch2Categories), 'E2 category projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.categories)).value, categories), 'E1 category projection');
  }
  check(candidate || Boolean(manifest.files.results && manifest.files.alldata && manifest.files.epoch2), 'published file set');
  return { ...previous, previous, manifest, artifact, bytes, sha256, categories, categoriesSha256: hash(serializeV1832(categories)),
    epoch2, epoch2Categories, boardArtifact, epoch2Sha256: hash(serializeV1832(epoch2)), epoch2CategoriesSha256: hash(serializeV1832(epoch2Categories)) };
}
export async function readJevbenchV1832ForBoard(root = process.cwd(), options = {}) {
  const entry = await manifestWithHash(root);
  if (!entry || (!options.candidate && !reviewed(entry.manifest))) return null;
  const key = `${root}:${entry.sha256}:${Boolean(options.candidate)}`;
  let pending = releaseCache.get(key);
  if (!pending) {
    pending = (async () => v1832PublicationFrom(await readJevbenchV1831ForBoard(root), root, options))();
    releaseCache.set(key, pending);
    pending.catch(() => { if (releaseCache.get(key) === pending) releaseCache.delete(key); });
  }
  return pending;
}
export const hasPublishedJevbenchV1832Release = async (root = process.cwd()) => Boolean(await readJevbenchV1832ForBoard(root));
export async function readV1832AllData(root = process.cwd(), epoch = 'e1') {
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
export function withV1832Epochs(board, release) {
  const project = artifact => ({ ...artifact, pool_epoch: 'e1', restated_by: V1832, v1832_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged) };
}
export function v1832BoardInput(release) {
  return { artifact: release.boardArtifact, categories: release.categories };
}
