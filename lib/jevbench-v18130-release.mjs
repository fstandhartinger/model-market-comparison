import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { readJevbenchV18129ForBoard } from './jevbench-v18129-release.mjs';
import { buildE2V1853Categories } from './jevbench-v1853-release.mjs';
import { equateCohortRow } from './jevbench-cohort-merge.mjs';
import { copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';
import { JEV_V16_FROZEN_LIMITS } from './jevbench-jev-class.mjs';

export const V18130 = 'v1.8.130';
export const E2_REFERENCE_DRAW = 'v1.6-regular-20261203';
export const E2_NEW_DRAW = 'v1.6-regular-20261223';
export const E2_NEW_KEYS = Object.freeze(["horopter-1b", "horopter-0.4b", "karpo-decision-9b", "karpo-decision-4b", "karpo-decision-2b", "karpo-decision-0.8b"]);
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.130';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const serializeV18130 = value => Buffer.from(JSON.stringify(value) + '\n');
const check = (condition, label) => { if (!condition) throw new Error(`Invalid ${V18130} ${label}`); };
const reviewed = manifest => manifest.review?.verdict === 'PASS' && /^[a-f0-9]{64}$/.test(manifest.review.receipt_sha256 ?? '') && Boolean(manifest.review.engine) && !/pending|synthetic/i.test(manifest.review.engine);

/** E1 rows and all board orders remain the v1.8.34 measurements. */
export function v18130ArtifactFrom(previous) {
  return { ...previous.artifact, revision: V18130, label: `JevBench ${V18130} · Pool Epochs 1 and 2`,
    source_note: 'Pool Epoch 2 adds Horopter 1B, Horopter 0.4B, Karpo Decision 9B, Karpo Decision 4B, Karpo Decision 2B and Karpo Decision 0.8B on d1223.',
    addendum: { ...previous.artifact.addendum, predecessor: 'v1.8.129', new_keys: [], method_change: false } };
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

export function buildE2V18130Artifact(previous, addendum, equating, { applyEquating = true, offset } = {}) {
  check(addendum.systems.length === E2_NEW_KEYS.length && new Set(addendum.systems.map(row => row.key)).size === E2_NEW_KEYS.length && addendum.systems.every(row => E2_NEW_KEYS.includes(row.key)), 'new roster');
  check(!/"(?:family|probs_as_returned|gold|items|item_id|prompt)"\s*:/.test(JSON.stringify(addendum)), 'aggregate-only source');
  const receipt = equating.draws.find(draw => draw.draw === E2_NEW_DRAW);
  check(receipt && equating.reference_draw === E2_REFERENCE_DRAW, 'equating reference');
  const shift = applyEquating ? (offset ?? receipt.offset) : { I: 0, C: 0 };
  const rows = [...previous.epoch2.systems, ...E2_NEW_KEYS.map(key => {
    const raw = addendum.systems.find(row => row.key === key);
    const row = equateCohortRow(raw, shift, previous.epoch2.options);
    const disclosure = `${raw.disclosure} Measured on d1223 and equated to d1203 for Pool Epoch 2. ` +
      'Differences below about 4–5 Capability points are within equating uncertainty. Subject topics use sealed d1223 items.';
    return { ...row, published_scores: { axes: raw.axes, scores: raw.scores, capability: raw.capability },
      pool_epoch: 'e2', priority_run: raw.paid_fast_lane === true, ranked: raw.ranked, listing: raw.listing, not_ranked_because: raw.not_ranked_because ?? null, remeasured_in: V18130,
      disclosure, disclosures: [disclosure], notes: disclosure, underlying: disclosure,
      last_measured_on: raw.measured_on, measured_in: V18130,
      draw: { id: E2_NEW_DRAW, status: 'equated', epoch: 'e2', reference_draw: E2_REFERENCE_DRAW,
        offset: shift, offset_ci95: receipt.offset_ci95, g_med: addendum.G_med, measured_on: raw.measured_on, release: V18130,
        ci_basis: 'Measured on the draw before equating; offset uncertainty reported separately.' },
      v16: { ...row.v16, equated: applyEquating, equating_offset: shift } };
  })];
  return { ...previous.epoch2, ...rankE2(rows, previous.epoch2), revision: V18130,
    label: `JevBench ${V18130} · Pool Epoch 2`, n_ranked: rows.filter(row => row.ranked).length, roster_count: rows.length,
    source_sha256: addendum.source_sha256, epoch_equating: equating,
    addendum: { predecessor: 'v1.8.129', method_change: false, new_keys: E2_NEW_KEYS },
    v16: { ...previous.epoch2.v16, ranked_selfhosted: rows.filter(row => row.ranked && !row.api_flag).map(row => row.key) } };
}

export function buildE2V18130Categories(previousCategories, source, artifact) {
  const categories = buildE2V1853Categories(previousCategories, source, artifact);
  const added = Object.fromEntries(E2_NEW_KEYS.map(key => [key, categories.systems[key]]));
  const systems = { ...previousCategories.systems, ...added };
  const topics = categories.topics.map(topic => {
    const n = Math.max(...Object.values(systems).map(row => row.topics?.[topic.key]?.n ?? 0));
    return { ...topic, n, sealed: n };
  });
  return { ...categories, revision: V18130, topics, systems, results_sha256: hash(serializeV18130(artifact)) };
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
export async function v18130PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const manifest = await manifestAt(root);
  if (!manifest || (!candidate && !reviewed(manifest))) return null;
  check(manifest.revision === V18130 && previous?.artifact.revision === 'v1.8.129' && previous.sha256 === manifest.predecessor_results_sha256, 'predecessor');
  const artifact = v18130ArtifactFrom(previous);
  const bytes = serializeV18130(artifact); const sha256 = hash(bytes);
  const addendum = (await verifiedFile(root, manifest.files.addendum)).value;
  const equating = (await verifiedFile(root, manifest.files.equating)).value;
  check(equating.draws.find(draw => draw.draw === E2_NEW_DRAW)?.receipt_sha256 === manifest.equating_receipts['1223'], 'equating receipt');
  const epoch2 = buildE2V18130Artifact(previous, addendum, equating);
  const epoch2Categories = buildE2V18130Categories(previous.epoch2Categories, addendum, epoch2);
  const categories = copyRowPoolCategoryBounds(previous.categories, { ...previous.categories, revision: V18130, results_sha256: sha256 });
  const boardArtifact = { ...artifact, systems: previous.boardArtifact.systems };
  if (manifest.files.results) check(sha256 === manifest.files.results.sha256, 'results digest');
  if (manifest.files.epoch2) {
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2)).value, epoch2), 'E2 projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2_categories)).value, epoch2Categories), 'E2 category projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.categories)).value, categories), 'E1 category projection');
  }
  check(candidate || Boolean(manifest.files.results && manifest.files.alldata && manifest.files.epoch2), 'published file set');
  return { ...previous, previous, manifest, artifact, bytes, sha256, categories, categoriesSha256: hash(serializeV18130(categories)),
    epoch2, epoch2Categories, boardArtifact, epoch2Sha256: hash(serializeV18130(epoch2)), epoch2CategoriesSha256: hash(serializeV18130(epoch2Categories)) };
}
export async function readJevbenchV18130ForBoard(root = process.cwd(), options = {}) {
  const entry = await manifestWithHash(root);
  if (!entry || (!options.candidate && !reviewed(entry.manifest))) return null;
  const key = `${root}:${entry.sha256}:${Boolean(options.candidate)}`;
  let pending = releaseCache.get(key);
  if (!pending) {
    pending = (async () => v18130PublicationFrom(await readJevbenchV18129ForBoard(root), root, options))();
    releaseCache.set(key, pending);
    pending.catch(() => { if (releaseCache.get(key) === pending) releaseCache.delete(key); });
  }
  return pending;
}
export const hasPublishedJevbenchV18130Release = async (root = process.cwd()) => Boolean(await readJevbenchV18130ForBoard(root));
export async function readV18130AllData(root = process.cwd(), epoch = 'e1') {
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
export function withV18130Epochs(board, release) {
  const project = artifact => ({ ...artifact, pool_epoch: 'e1', restated_by: V18130, v18130_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged) };
}
export function v18130BoardInput(release) {
  return { artifact: release.boardArtifact, categories: release.categories };
}
