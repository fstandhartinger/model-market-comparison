import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { readJevbenchV18204ForBoard } from './jevbench-v18204-release.mjs';
import { buildE2V1853Categories } from './jevbench-v1853-release.mjs';
import { equateCohortRow } from './jevbench-cohort-merge.mjs';
import { copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';
import { JEV_V16_FROZEN_LIMITS } from './jevbench-jev-class.mjs';

export const V18205 = 'v1.8.205';
export const E2_REFERENCE_DRAW = 'v1.6-regular-20261203';
export const E2_NEW_DRAW = 'v1.6-regular-20261223';
export const E2_REMEASURED_KEYS = Object.freeze(["piedecision-4b-v1.3"]);
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.205';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const serializeV18205 = value => Buffer.from(JSON.stringify(value) + '\n');
const check = (condition, label) => { if (!condition) throw new Error(`Invalid ${V18205} ${label}`); };
const reviewed = manifest => manifest.review?.verdict === 'PASS' && /^[a-f0-9]{64}$/.test(manifest.review.receipt_sha256 ?? '') && Boolean(manifest.review.engine) && !/pending|synthetic/i.test(manifest.review.engine);

/** E1 rows and all board orders remain the v1.8.34 measurements. */
export function v18205ArtifactFrom(previous) {
  return { ...previous.artifact, revision: V18205, label: `JevBench ${V18205} · Pool Epochs 1 and 2`,
    source_note: 'Pool Epoch 2 re-measures PieDecision-4B-v1.3 on d1223 with full 1,500/1,500 coverage after the author\'s serving-code fix (cbdb29bf); weights are unchanged. No row is added.',
    addendum: { ...previous.artifact.addendum, predecessor: 'v1.8.204', new_keys: [], method_change: false } };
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

export function buildE2V18205Artifact(previous, addendum, equating, { applyEquating = true, offset } = {}) {
  check(addendum.systems.length === E2_REMEASURED_KEYS.length && new Set(addendum.systems.map(row => row.key)).size === E2_REMEASURED_KEYS.length && addendum.systems.every(row => E2_REMEASURED_KEYS.includes(row.key)), 're-measured roster');
  check(!/"(?:family|probs_as_returned|gold|items|item_id|prompt)"\s*:/.test(JSON.stringify(addendum)), 'aggregate-only source');
  const receipt = equating.draws.find(draw => draw.draw === E2_NEW_DRAW);
  check(receipt && equating.reference_draw === E2_REFERENCE_DRAW, 'equating reference');
  const shift = applyEquating ? (offset ?? receipt.offset) : { I: 0, C: 0 };
  const EXPECTED_REPLACED = Object.freeze({ 'piedecision-4b-v1.3': 'v1.8.149' });
  const measured = new Map(E2_REMEASURED_KEYS.map(key => {
    const old = previous.epoch2.systems.find(row => row.key === key);
    check(old && old.draw.id === E2_NEW_DRAW && old.measured_in === EXPECTED_REPLACED[key] && old.paid_fast_lane === false, `replaced row ${key}`);
    const raw = addendum.systems.find(row => row.key === key);
    const row = equateCohortRow(raw, shift, previous.epoch2.options);
    const disclosure = `${raw.disclosure} Measured on d1223 and equated to d1203 for Pool Epoch 2. ` +
      'Differences below about 4–5 Capability points are within equating uncertainty. Subject topics use sealed d1223 items.';
    return [key, { ...row, published_scores: { axes: raw.axes, scores: raw.scores, capability: raw.capability },
      pool_epoch: 'e2', priority_run: raw.paid_fast_lane === true, ranked: raw.ranked, listing: raw.listing, not_ranked_because: raw.not_ranked_because ?? null, remeasured_in: V18205,
      disclosure, disclosures: [disclosure], notes: disclosure, underlying: disclosure,
      last_measured_on: raw.measured_on, measured_in: V18205,
      draw: { id: E2_NEW_DRAW, status: 'equated', epoch: 'e2', reference_draw: E2_REFERENCE_DRAW,
        offset: shift, offset_ci95: receipt.offset_ci95, g_med: addendum.G_med, measured_on: raw.measured_on, release: V18205,
        ci_basis: 'Measured on the draw before equating; offset uncertainty reported separately.' },
      remeasure: { kind: 'same weights (abd52f92), author serving-code fix cbdb29bf adding noul criteria support for full 1,500/1,500 coverage',
        replaces: { board_release: old.measured_in, model_pin: old.model_pin, measured_on: old.measured_on } },
      v16: { ...row.v16, equated: applyEquating, equating_offset: shift } }];
  }));
  const rows = previous.epoch2.systems.map(row => measured.get(row.key) ?? row);
  return { ...previous.epoch2, ...rankE2(rows, previous.epoch2), revision: V18205,
    label: `JevBench ${V18205} · Pool Epoch 2`, n_ranked: rows.filter(row => row.ranked).length, roster_count: rows.length,
    source_sha256: addendum.source_sha256, epoch_equating: equating,
    addendum: { predecessor: 'v1.8.204', method_change: false, new_keys: [], remeasured_keys: E2_REMEASURED_KEYS },
    v16: { ...previous.epoch2.v16, ranked_selfhosted: rows.filter(row => row.ranked && !row.api_flag).map(row => row.key) } };
}

export function buildE2V18205Categories(previousCategories, source, artifact) {
  const categories = buildE2V1853Categories(previousCategories, source, artifact);
  const updated = Object.fromEntries(E2_REMEASURED_KEYS.map(key => [key, categories.systems[key]]));
  const systems = { ...previousCategories.systems, ...updated };
  const topics = categories.topics.map(topic => {
    const n = Math.max(...Object.values(systems).map(row => row.topics?.[topic.key]?.n ?? 0));
    return { ...topic, n, sealed: n };
  });
  return { ...categories, revision: V18205, topics, systems, results_sha256: hash(serializeV18205(artifact)) };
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
export async function v18205PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const manifest = await manifestAt(root);
  if (!manifest || (!candidate && !reviewed(manifest))) return null;
  check(manifest.revision === V18205 && previous?.artifact.revision === 'v1.8.204' && previous.sha256 === manifest.predecessor_results_sha256, 'predecessor');
  const artifact = v18205ArtifactFrom(previous);
  const bytes = serializeV18205(artifact); const sha256 = hash(bytes);
  const addendum = (await verifiedFile(root, manifest.files.addendum)).value;
  const equating = (await verifiedFile(root, manifest.files.equating)).value;
  check(equating.draws.find(draw => draw.draw === E2_NEW_DRAW)?.receipt_sha256 === manifest.equating_receipts['1223'], 'equating receipt');
  const epoch2 = buildE2V18205Artifact(previous, addendum, equating);
  const epoch2Categories = buildE2V18205Categories(previous.epoch2Categories, addendum, epoch2);
  const categories = copyRowPoolCategoryBounds(previous.categories, { ...previous.categories, revision: V18205, results_sha256: sha256 });
  const boardArtifact = { ...artifact, systems: previous.boardArtifact.systems };
  if (manifest.files.results) check(sha256 === manifest.files.results.sha256, 'results digest');
  if (manifest.files.epoch2) {
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2)).value, epoch2), 'E2 projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2_categories)).value, epoch2Categories), 'E2 category projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.categories)).value, categories), 'E1 category projection');
  }
  check(candidate || Boolean(manifest.files.results && manifest.files.alldata && manifest.files.epoch2), 'published file set');
  return { ...previous, previous, manifest, artifact, bytes, sha256, categories, categoriesSha256: hash(serializeV18205(categories)),
    epoch2, epoch2Categories, boardArtifact, epoch2Sha256: hash(serializeV18205(epoch2)), epoch2CategoriesSha256: hash(serializeV18205(epoch2Categories)) };
}
export async function readJevbenchV18205ForBoard(root = process.cwd(), options = {}) {
  const entry = await manifestWithHash(root);
  if (!entry || (!options.candidate && !reviewed(entry.manifest))) return null;
  const key = `${root}:${entry.sha256}:${Boolean(options.candidate)}`;
  let pending = releaseCache.get(key);
  if (!pending) {
    pending = (async () => v18205PublicationFrom(await readJevbenchV18204ForBoard(root), root, options))();
    releaseCache.set(key, pending);
    pending.catch(() => { if (releaseCache.get(key) === pending) releaseCache.delete(key); });
  }
  return pending;
}
export const hasPublishedJevbenchV18205Release = async (root = process.cwd()) => Boolean(await readJevbenchV18205ForBoard(root));
export async function readV18205AllData(root = process.cwd(), epoch = 'e1') {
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
export function withV18205Epochs(board, release) {
  const project = artifact => ({ ...artifact, pool_epoch: 'e1', restated_by: V18205, v18205_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged) };
}
export function v18205BoardInput(release) {
  return { artifact: release.boardArtifact, categories: release.categories };
}
