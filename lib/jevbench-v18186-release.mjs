import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { readJevbenchV18185ForBoard } from './jevbench-v18185-release.mjs';
import { rescoreJevAxes } from './jevbench-cohort-merge.mjs';
import { copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';

export const V18186 = 'v1.8.186';
export const E1_REPRICED_KEYS = Object.freeze(['jevora-9b-v1', 'kev-9b-v2', 'purplemist-flash-1.0', 'ryotide-gemma']);
export const E2_RELABELLED_KEYS = Object.freeze(['lp-decision-31b']);
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.186';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const serializeV18186 = value => Buffer.from(JSON.stringify(value) + '\n');
const check = (condition, label) => { if (!condition) throw new Error(`Invalid ${V18186} ${label}`); };
const reviewed = manifest => manifest.review?.verdict === 'PASS' && /^[a-f0-9]{64}$/.test(manifest.review.receipt_sha256 ?? '') && Boolean(manifest.review.engine) && !/pending|synthetic/i.test(manifest.review.engine);
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-12;

/** The v1.8.0 cost rule: min(list price, GPU time on the rented RTX PRO 6000), input and output tokens at the same rate. */
export function checkedCost(entry) {
  const { usage, gpu_class: gpu, list_rates_per_m: [rateIn, rateOut], cost } = entry;
  const list = (usage.input_tokens * rateIn + usage.output_tokens * rateOut) / usage.n_items / 1000;
  const gpuTime = 1.5235 * (usage.input_tokens + usage.output_tokens) / usage.n_items * 1000 / (3600 * gpu.tok_s * 0.70);
  check(usage.n_items === 1485 && near(cost.list_usd_per_1000, list) && near(cost.gpu_time_usd_per_1000, gpuTime) &&
    cost.usd_per_1000 === Math.min(cost.list_usd_per_1000, cost.gpu_time_usd_per_1000) && cost.kind === 'estimate', `price ${entry.key}`);
  return cost;
}

const score = (row, metric) => metric === 'capability' ? row.capability : row.scores[metric];
const orderOf = (rows, metric) => rows.filter(row => row.ranked)
  .sort((a, b) => score(b, metric) - score(a, metric) || a.key.localeCompare(b.key)).map(row => row.key);

/** Epoch 1: the four rows get a price, a Cost axis, composites and ranks. Every other row keeps all its values; only ranks move. */
export function repriceE1V18186(artifact, addendum) {
  check(isDeepStrictEqual(addendum.repriced.map(entry => entry.key), [...E1_REPRICED_KEYS]), 'repriced roster');
  const entries = new Map(addendum.repriced.map(entry => [entry.key, entry]));
  for (const [metric, view] of Object.entries(artifact.board)) check(isDeepStrictEqual(orderOf(artifact.systems, metric), view.order), `${metric} order before repricing`);
  let seen = 0;
  const priced = artifact.systems.map(row => {
    const entry = entries.get(row.key);
    if (!entry) return row;
    seen += 1;
    check(row.model_pin === entry.model_pin && row.cost.kind === 'unpriced' && row.listing === 'listed' && row.ranked === false, `unpriced row ${row.key}`);
    const cost = checkedCost(entry);
    const axis = Math.min(100, Math.max(0, 100 - 30 * Math.log10(cost.usd_per_1000 / 0.001)));
    const rescored = rescoreJevAxes({ ...row.axes, cost: axis }, artifact.options);
    check(rescored.capability === row.capability, `Capability ${row.key}`);
    return { ...row, ...rescored, cost, composite_ci95: null, ranked: true, listing: 'ranked', not_ranked_because: null, repriced_in: V18186,
      v16: { ...row.v16, ci95: { ...row.v16.ci95, composite: null } } };
  });
  check(seen === E1_REPRICED_KEYS.length, 'repriced rows present');
  const board = Object.fromEntries(Object.entries(artifact.board).map(([metric, view]) => [metric, { ...view, order: orderOf(priced, metric) }]));
  const places = Object.fromEntries(Object.entries(board).map(([metric, view]) => [metric, new Map(view.order.map((key, i) => [key, i + 1]))]));
  const systems = priced.map(row => {
    const ranks = { ...row.ranks, ...Object.fromEntries(Object.keys(board).map(metric => [metric, places[metric].get(row.key) ?? null])) };
    return { ...row, ranks, rank: ranks[artifact.headline] };
  });
  return { ...artifact, systems, board, n_ranked: systems.filter(row => row.ranked).length };
}

export function v18186ArtifactFrom(previous, addendum) {
  return { ...repriceE1V18186(previous.artifact, addendum), revision: V18186, label: `JevBench ${V18186} · Pool Epochs 1 and 2`,
    source_note: 'Four Pool Epoch 1 rows that had no price now have an estimated price and a rank: jevora-9b-v1, Kev-9B v2, PurpleMIST-Flash-1.0 and RYOTIDE-Gemma. No model was measured again.',
    addendum: { ...previous.artifact.addendum, predecessor: 'v1.8.185', new_keys: [], method_change: false, repriced_keys: [...E1_REPRICED_KEYS] } };
}

/** Epoch 2: measurements, scores and ranks stay; one row names the licence of the revision that was measured. */
export function buildE2V18186Artifact(previous, addendum) {
  check(isDeepStrictEqual(addendum.relabelled.map(entry => entry.key), [...E2_RELABELLED_KEYS]), 'relabelled roster');
  const labels = new Map(addendum.relabelled.map(entry => [entry.key, entry]));
  let seen = 0;
  const systems = previous.epoch2.systems.map(row => {
    const label = labels.get(row.key);
    if (!label) return row;
    seen += 1;
    check(row.model_pin === label.model_pin, `relabelled pin ${row.key}`);
    return { ...row, licence: label.licence, repo: label.repo };
  });
  check(seen === labels.size, 'relabelled rows present');
  return { ...previous.epoch2, systems, revision: V18186, label: `JevBench ${V18186} · Pool Epoch 2`,
    addendum: { predecessor: 'v1.8.185', method_change: false, new_keys: [], remeasured_keys: [], relabelled_keys: [...E2_RELABELLED_KEYS] } };
}

export function buildE2V18186Categories(previousCategories, artifact) {
  return { ...previousCategories, revision: V18186, results_sha256: hash(serializeV18186(artifact)) };
}

const releaseCache = new Map();
const allDataCache = new Map();

async function manifestWithHash(root) {
  try {
    const bytes = await readFile(`${root}/${prefix}-publication.json`);
    return { manifest: JSON.parse(bytes), sha256: hash(bytes) };
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function verifiedFile(root, entry) {
  check(entry && entry.path.startsWith('data/') && !entry.path.includes('..'), 'manifest path');
  const bytes = await readFile(`${root}/${entry.path}`);
  check(hash(bytes) === entry.sha256, `${entry.path} digest`);
  return { bytes, sha256: entry.sha256, value: JSON.parse(bytes) };
}
export async function v18186PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const manifest = (await manifestWithHash(root))?.manifest;
  if (!manifest || (!candidate && !reviewed(manifest))) return null;
  check(manifest.revision === V18186 && previous?.artifact.revision === 'v1.8.185' && previous.sha256 === manifest.predecessor_results_sha256, 'predecessor');
  const addendum = (await verifiedFile(root, manifest.files.addendum)).value;
  const artifact = v18186ArtifactFrom(previous, addendum);
  const bytes = serializeV18186(artifact); const sha256 = hash(bytes);
  const epoch2 = buildE2V18186Artifact(previous, addendum);
  const epoch2Categories = buildE2V18186Categories(previous.epoch2Categories, epoch2);
  const categories = copyRowPoolCategoryBounds(previous.categories, { ...previous.categories, revision: V18186, results_sha256: sha256 });
  const boardArtifact = { ...artifact, systems: repriceE1V18186(previous.boardArtifact, addendum).systems };
  if (manifest.files.results) check(sha256 === manifest.files.results.sha256, 'results digest');
  if (manifest.files.epoch2) {
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2)).value, epoch2), 'E2 projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.epoch2_categories)).value, epoch2Categories), 'E2 category projection');
    check(isDeepStrictEqual((await verifiedFile(root, manifest.files.categories)).value, categories), 'E1 category projection');
  }
  check(candidate || Boolean(manifest.files.results && manifest.files.alldata && manifest.files.epoch2), 'published file set');
  return { ...previous, previous, manifest, artifact, bytes, sha256, categories, categoriesSha256: hash(serializeV18186(categories)), repricing: addendum,
    epoch2, epoch2Categories, boardArtifact, epoch2Sha256: hash(serializeV18186(epoch2)), epoch2CategoriesSha256: hash(serializeV18186(epoch2Categories)) };
}
export async function readJevbenchV18186ForBoard(root = process.cwd(), options = {}) {
  const entry = await manifestWithHash(root);
  if (!entry || (!options.candidate && !reviewed(entry.manifest))) return null;
  const key = `${root}:${entry.sha256}:${Boolean(options.candidate)}`;
  let pending = releaseCache.get(key);
  if (!pending) {
    pending = (async () => v18186PublicationFrom(await readJevbenchV18185ForBoard(root), root, options))();
    releaseCache.set(key, pending);
    pending.catch(() => { if (releaseCache.get(key) === pending) releaseCache.delete(key); });
  }
  return pending;
}
export const hasPublishedJevbenchV18186Release = async (root = process.cwd()) => Boolean(await readJevbenchV18186ForBoard(root));
export async function readV18186AllData(root = process.cwd(), epoch = 'e1') {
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
export function withV18186Epochs(board, release) {
  const project = artifact => ({ ...repriceE1V18186(artifact, release.repricing), pool_epoch: 'e1', restated_by: V18186, v18186_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged) };
}
export function v18186BoardInput(release) {
  return { artifact: release.boardArtifact, categories: release.categories };
}
