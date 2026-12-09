import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { equateCohortRow } from './jevbench-cohort-merge.mjs';
import { copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';
import { JEV_V16_FROZEN_LIMITS } from './jevbench-jev-class.mjs';
import { readJevbenchV1829ForBoard, v1829BoardInput } from './jevbench-v1829-release.mjs';

const version = 'v1.8.30';
const key = 'apus-reflex2-2';
const source = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.30-publication.json';
const summary = 'Added pricing for the hosted APUS Reflex 2.2 evaluation on the 27 October draw.';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const costBasis = 'APUS lists USD 0.0095 per million input tokens and free output. JevBench applies the Qwen3.5-27B market-reference floor using the base model reported by APUS. The resulting cost exceeds the official cost cap.';
const isPublished = (manifest) => manifest.review?.verdict === 'PASS' && /^[a-f0-9]{64}$/.test(manifest.review.receipt_sha256 ?? '');

function priceRow(row, pricing, options) {
  const { cost, axis, rawComposite, intervals, baseModel } = pricing;
  if (row.ranked !== false || row.axes.cost !== null || !row.paid_fast_lane ||
      row.draw?.id !== 'v1.6-regular-20261027' || row.draw.status !== 'equated' ||
      cost.usd_per_1000 <= JEV_V16_FROZEN_LIMITS.cost || !Number.isFinite(axis)) {
    throw new Error('Invalid v1.8.30 APUS pricing basis');
  }
  const raw = { ...row, axes: { ...row.published_scores.axes, cost: axis },
    capability: row.published_scores.capability, scores: rawComposite };
  const equated = equateCohortRow(raw, row.draw.offset, options);
  for (const axis of ['intelligence', 'calibration', 'speed']) {
    if (equated.axes[axis] !== row.axes[axis]) throw new Error('APUS performance axis changed');
  }
  const disclosures = [...row.disclosures.filter(note => note !== row.cost.basis), costBasis];
  const disclosure = disclosures.join(' ');
  return {
    ...equated,
    cost: { ...cost, basis: costBasis },
    base_model: baseModel,
    composite_ci95: intervals,
    v16: { ...row.v16, ci95: { ...row.v16.ci95, composite: intervals } },
    disclosure, disclosures, notes: disclosure, underlying: disclosure,
    ranked: true, listing: 'ranked_over_cap', not_ranked_because: null,
  };
}

function applyV1830Pricing(artifact, pricing) {
  const byKey = new Map(artifact.systems.map(row => [row.key, row]));
  if (!byKey.has(key)) throw new Error('Missing v1.8.30 APUS predecessor row');
  const priced = priceRow(byKey.get(key), pricing, artifact.options);
  const position = {};
  const board = Object.fromEntries(Object.entries(artifact.board).map(([metric, view]) => {
    const score = row => metric === 'capability' ? row.capability : row.scores[metric];
    const order = [...view.order];
    const index = order.findIndex(other => score(byKey.get(other)) < score(priced));
    order.splice(index === -1 ? order.length : index, 0, key);
    position[metric] = new Map(order.map((entry, i) => [entry, i + 1]));
    return [metric, { ...view, order }];
  }));
  const systems = artifact.systems.map(previous => {
    const row = previous.key === key ? priced : previous;
    if (!row.ranked) return row;
    const ranks = Object.fromEntries(Object.entries(position).map(([metric, ranks]) => [metric, ranks.get(row.key)]));
    return { ...row, rank: ranks[artifact.headline], ranks };
  });
  return { ...artifact, systems, board, n_ranked: artifact.n_ranked + 1,
    measurement_notes: [...artifact.measurement_notes, summary] };
}

async function readManifest(root) {
  try {
    return JSON.parse(await readFile(`${root}/${source}`, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function v1830PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const manifest = await readManifest(root);
  if (!manifest || (!candidate && !isPublished(manifest))) return null;
  if (manifest.revision !== version || previous?.artifact.revision !== 'v1.8.29' ||
      previous.sha256 !== manifest.predecessor_results_sha256) throw new Error('Invalid v1.8.30 predecessor');
  const artifact = {
    ...applyV1830Pricing(previous.artifact, manifest.pricing),
    revision: version,
    label: `JevBench ${version} · APUS Reflex 2.2 pricing`,
    source_note: summary,
    source_sha256: manifest.scored_sha256,
    addendum: { predecessor: previous.artifact.revision, new_keys: [], repriced_keys: [key], method_change: false,
      cost_basis: previous.artifact.addendum.cost_basis },
  };
  const bytes = Buffer.from(JSON.stringify(artifact) + '\n');
  const sha256 = hash(bytes);
  if (!candidate && sha256 !== manifest.files.results.sha256) throw new Error('Invalid v1.8.30 results digest');
  return { ...previous, previous, artifact, bytes, sha256, manifest };
}

export async function readJevbenchV1830ForBoard(root = process.cwd()) {
  const manifest = await readManifest(root);
  if (!manifest || !isPublished(manifest)) return null;
  return v1830PublicationFrom(await readJevbenchV1829ForBoard(root), root);
}

export async function hasPublishedJevbenchV1830Release(root = process.cwd()) {
  return Boolean(await readJevbenchV1830ForBoard(root));
}

export async function readV1830AllData(root = process.cwd()) {
  const manifest = await readManifest(root);
  if (!manifest || !isPublished(manifest)) return null;
  const bytes = await readFile(`${root}/data/jevbench-${version}-alldata.json`);
  if (hash(bytes) !== manifest.files.alldata.sha256) throw new Error('Invalid v1.8.30 All-data digest');
  return JSON.parse(bytes);
}

export function v1830BoardInput(release, chain) {
  const previous = v1829BoardInput(release.previous, chain);
  const projected = applyV1830Pricing(previous.artifact, release.manifest.pricing);
  const categories = copyRowPoolCategoryBounds(previous.categories, {
    ...previous.categories, revision: version, results_sha256: release.sha256,
  });
  return { artifact: { ...release.artifact, systems: projected.systems }, categories };
}

export function withV1830Pricing(board, release) {
  const project = (artifact) => ({ ...applyV1830Pricing(artifact, release.manifest.pricing), restated_by: version,
    v1830_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged) };
}
