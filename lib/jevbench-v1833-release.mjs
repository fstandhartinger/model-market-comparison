import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { readJevbenchV1832ForBoard } from './jevbench-v1832-release.mjs';
import { equateCohortRow } from './jevbench-cohort-merge.mjs';
import { copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';
import { JEV_V16_FROZEN_LIMITS } from './jevbench-jev-class.mjs';

export const V1833 = 'v1.8.33';
export const E2_REFERENCE_DRAW = 'v1.6-regular-20261203';
export const E2_NEW_DRAW = 'v1.6-regular-20261209';
export const E2_NEW_KEYS = Object.freeze(['clef-2']);
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.33';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const serializeV1833 = value => Buffer.from(JSON.stringify(value) + '\n');
const check = (condition, label) => { if (!condition) throw new Error(`Invalid ${V1833} ${label}`); };
const reviewed = manifest => manifest.review?.verdict === 'PASS' && /^[a-f0-9]{64}$/.test(manifest.review.receipt_sha256 ?? '') && Boolean(manifest.review.engine) && !/pending|synthetic/i.test(manifest.review.engine);

/** E1 rows and all board orders remain exactly the v1.8.32 snapshot. */
export function v1833ArtifactFrom(previous) {
  return { ...previous.artifact, revision: V1833, label: `JevBench ${V1833} · Pool Epochs 1 and 2`,
    source_note: 'Pool Epoch 2 Cloudflare Clef-2 addendum; Pool Epoch 1 scores, costs and ranks are unchanged.',
    addendum: { ...previous.artifact.addendum, predecessor: 'v1.8.32', new_keys: [], method_change: false } };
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

export function buildE2V1833Artifact(previous, clef2, equating, { applyEquating = true, offset } = {}) {
  check(clef2.systems.length === 1 && new Set(clef2.systems.map(row => row.key)).size === 1 && clef2.systems.every(row => E2_NEW_KEYS.includes(row.key)), 'new roster');
  check(!/"(?:family|probs_as_returned|gold|items|item_id|prompt)"\s*:/.test(JSON.stringify(clef2)), 'aggregate-only source');
  const receipt = equating.draws.find(draw => draw.draw === E2_NEW_DRAW);
  check(receipt && equating.reference_draw === E2_REFERENCE_DRAW, 'equating reference');
  const shift = applyEquating ? (offset ?? receipt.offset) : { I: 0, C: 0 };
  const rows = [...previous.epoch2.systems, ...E2_NEW_KEYS.map(key => {
    // Clef-2 is new to E2 and has no E1 metadata row.
    const metadata = { key, display: 'Cloudflare Clef-2', author: 'Cloudflare',
      repo: 'https://huggingface.co/Cloudflare/clef-2', licence: 'Apache-2.0',
      base_model: 'Qwen/Qwen4-35B-A3B', model_pin: 'Cloudflare/clef-2@0fe0dd34811ce7402715d7f37ea48ae3147394df',
      endpoint_kind: 'gpu', api_flag: false, api_subset: false, measured_in: V1833,
      measured_on: '2026-12-14', last_measured_on: '2026-12-14', paid_fast_lane: false };
    const scored = clef2.systems.find(row => row.key === key);
    const raw = { ...scored, ...metadata };
    const row = equateCohortRow(raw, shift, previous.epoch2.options);
    const disclosure = `Measured on d1209, pinned to ${metadata.model_pin}. Qwen4-35B-A3B backbone: 35B core, 3B active, plus 20B n-gram embedding and 2B MTP parameters. 1,500/1,500 decisions complete; 0 of 1,500 > 10 s. Cost uses the v1.8.0 MoE Qwen 3B-active GPU-time estimate (37,999.67 tok/s), lower than the Cloudflare Workers AI list-price leg. d1209 equated onto d1203 for Pool Epoch 2; differences below about 2–3 Capability points are within equating uncertainty. Subject-topic labels are not verified; the subject-topic radar is omitted.`;
    return { ...row, published_scores: { axes: raw.axes, scores: raw.scores, capability: raw.capability },
      pool_epoch: 'e2', ranked: true, listing: 'ranked', not_ranked_because: null, remeasured_in: V1833,
      disclosure, disclosures: [disclosure], notes: disclosure, underlying: disclosure,
      last_measured_on: '2026-12-14', measured_on: '2026-12-14', paid_fast_lane: false,
      draw: { id: E2_NEW_DRAW, status: 'equated', epoch: 'e2', reference_draw: E2_REFERENCE_DRAW,
        offset: shift, offset_ci95: receipt.offset_ci95, g_med: clef2.G_med, measured_on: '2026-12-14', release: V1833,
        ci_basis: 'Measured on the draw before equating; offset uncertainty reported separately.' },
      v16: { ...row.v16, equated: applyEquating, equating_offset: shift } };
  })];
  return { ...previous.epoch2, ...rankE2(rows, previous.epoch2), revision: V1833,
    label: `JevBench ${V1833} · Pool Epoch 2`, n_ranked: 16, roster_count: 17,
    source_sha256: clef2.source_sha256, epoch_equating: equating,
    addendum: { predecessor: 'v1.8.32', method_change: false, new_keys: E2_NEW_KEYS },
    v16: { ...previous.epoch2.v16, ranked_selfhosted: rows.filter(row => row.ranked).map(row => row.key) } };
}

export function buildE2V1833Categories(previousCategories, anchors, artifact) {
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
  return { benchmark: 'JevBench', kind: 'category-aggregates', revision: V1833, pool_epoch: 'e2', min_n: 30, display_min_n: 30,
    metric: previousCategories.metric, labelling: previousCategories.labelling,
    rules: ['Counts in the category key are the maximum per-system count across E2 draws; each score shows its own n. Pool splits are not supplied by these aggregate receipts.'],
    lane_note: 'Use-case and language competence are raw per-draw aggregates; every shown cell has n ≥ 30. Subject-topic labels are unverified and the subject-topic radar is omitted.',
    usecases: taxonomy('usecases'), languages: taxonomy('languages'), systems,
    lanes: Object.fromEntries(artifact.systems.map(row => [row.key, row.v16.lane])), results_sha256: hash(serializeV1833(artifact)) };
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
export async function v1833PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const manifest = await manifestAt(root);
  if (!manifest || (!candidate && !reviewed(manifest))) return null;
  check(manifest.revision === V1833 && previous?.artifact.revision === 'v1.8.32' && previous.sha256 === manifest.predecessor_results_sha256, 'predecessor');
  const artifact = v1833ArtifactFrom(previous);
  const bytes = serializeV1833(artifact); const sha256 = hash(bytes);
  const clef2 = (await verifiedFile(root, manifest.files.clef2)).value;
  const equating = (await verifiedFile(root, manifest.files.equating)).value;
  check(equating.draws.find(draw => draw.draw === E2_NEW_DRAW)?.receipt_sha256 === manifest.equating_receipts['1209'], 'equating receipt');
  const epoch2 = buildE2V1833Artifact(previous, clef2, equating);
  const epoch2Categories = buildE2V1833Categories(previous.epoch2Categories, clef2, epoch2);
  const categories = copyRowPoolCategoryBounds(previous.categories, { ...previous.categories, revision: V1833, results_sha256: sha256 });
  const boardArtifact = { ...artifact, systems: previous.boardArtifact.systems };
  if (manifest.files.results) check(sha256 === manifest.files.results.sha256, 'results digest');
  if (manifest.files.epoch2) {
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2)).value, epoch2), 'E2 projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2_categories)).value, epoch2Categories), 'E2 category projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.categories)).value, categories), 'E1 category projection');
  }
  check(candidate || Boolean(manifest.files.results && manifest.files.alldata && manifest.files.epoch2), 'published file set');
  return { ...previous, previous, manifest, artifact, bytes, sha256, categories, categoriesSha256: hash(serializeV1833(categories)),
    epoch2, epoch2Categories, boardArtifact, epoch2Sha256: hash(serializeV1833(epoch2)), epoch2CategoriesSha256: hash(serializeV1833(epoch2Categories)) };
}
export async function readJevbenchV1833ForBoard(root = process.cwd(), options = {}) {
  const entry = await manifestWithHash(root);
  if (!entry || (!options.candidate && !reviewed(entry.manifest))) return null;
  const key = `${root}:${entry.sha256}:${Boolean(options.candidate)}`;
  let pending = releaseCache.get(key);
  if (!pending) {
    pending = (async () => v1833PublicationFrom(await readJevbenchV1832ForBoard(root), root, options))();
    releaseCache.set(key, pending);
    pending.catch(() => { if (releaseCache.get(key) === pending) releaseCache.delete(key); });
  }
  return pending;
}
export const hasPublishedJevbenchV1833Release = async (root = process.cwd()) => Boolean(await readJevbenchV1833ForBoard(root));
export async function readV1833AllData(root = process.cwd(), epoch = 'e1') {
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
export function withV1833Epochs(board, release) {
  const project = artifact => ({ ...artifact, pool_epoch: 'e1', restated_by: V1833, v1833_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged) };
}
export function v1833BoardInput(release) {
  return { artifact: release.boardArtifact, categories: release.categories };
}
