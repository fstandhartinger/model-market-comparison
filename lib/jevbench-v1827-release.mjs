import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { apiFullAddendumCategoryBounds, withRowPoolCategoryRows } from './jevbench-api-full-addenda.mjs';
import { readJevbenchV1826ForBoard, v1826BoardInput } from './jevbench-v1826-release.mjs';

const version = 'v1.8.27';
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.27';
const keys = ['herb-150m-v1.1.3', 'hs-decide-1-flash'];
const newKeys = new Set(keys);
const dimensions = ['languages', 'usecases'];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const approvedFiles = {
  results: '27f46dded7a7b85facb02cda0b4b8ab1a89e8344495060b780121942ac11aef4',
  categories: '63b30ebdcb2b038b85fcdda6754172b247e8435df773b53855881ac02a7d1109',
};

function same(actual, expected, context) {
  if (!isDeepStrictEqual(actual, expected)) throw new Error(`Invalid ${version} ${context}`);
}

async function load(root, name) {
  const bytes = await readFile(`${root}/${prefix}-${name}.json`);
  return { bytes, sha256: hash(bytes), value: JSON.parse(bytes) };
}

function categoryBounds(categories, key) {
  return Object.fromEntries(dimensions.map(dim => [
    dim, Object.fromEntries(Object.entries(categories.systems[key][dim]).map(([entry, cell]) => [entry, cell.n])),
  ]));
}

function validateAdditions(artifact, categories, previous) {
  same(artifact.revision, version, 'results revision');
  same(categories.revision, version, 'categories revision');
  same(artifact.addendum.new_keys, keys, 'approved row keys');
  same(artifact.addendum.method_change, false, 'method change flag');
  same(artifact.addendum.predecessor, previous.artifact.revision, 'predecessor revision');
  same(artifact.systems.filter(row => !newKeys.has(row.key)), previous.artifact.systems, 'carried rows');
  for (const field of ['board', 'method', 'n_ranked', 'not_measured', 'protocol', 'sample', 'tier_weights']) {
    same(artifact[field], previous.artifact[field], field);
  }
  same(artifact.roster_count, previous.artifact.roster_count + keys.length, 'row count');
  const added = artifact.systems.filter(row => newKeys.has(row.key));
  same(added.map(row => row.key), keys, 'published additions');
  const existingCategories = Object.fromEntries(Object.entries(categories.systems).filter(([key]) => !newKeys.has(key)));
  const existingLanes = Object.fromEntries(Object.entries(categories.lanes).filter(([key]) => !newKeys.has(key)));
  same(existingCategories, previous.categories.systems, 'carried category rows');
  same(existingLanes, previous.categories.lanes, 'carried category lanes');
  for (const row of added) {
    if (row.ranked !== false || row.rank !== null || Object.values(row.ranks).some(rank => rank !== null) ||
        row.listing !== 'unranked' || row.api_flag !== false || row.draw.id !== 'v1.6-regular-20261203' ||
        row.v16.n_items !== 1500 || row.v16.equated !== null || row.decision_limit.limit_s !== 10 ||
        row.decision_limit.treatment !== 'share') throw new Error(`Invalid ${version} row ${row.key}`);
    const cells = categories.systems[row.key];
    same(Object.keys(cells).sort(), dimensions, 'category dimensions');
    same(categories.lanes[row.key], 'selfhosted', 'category lane');
    same(Object.keys(cells.languages).length, 23, 'language count');
    same(Object.keys(cells.usecases).length, 20, 'use-case count');
    for (const dim of dimensions) {
      if (Object.values(cells[dim]).some(cell => !Number.isInteger(cell.n) || cell.n < 30 ||
          (cell.coverage_n ?? cell.n) < 30)) throw new Error(`Invalid ${version} breakdown count`);
    }
    const rowBreakdowns = row.v16.breakdowns;
    if (Object.keys(rowBreakdowns.topic ?? {}).length || Object.keys(rowBreakdowns.topics ?? {}).length) {
      throw new Error(`Invalid ${version} subject topics`);
    }
  }
  return added;
}

function readPublication(root) {
  return load(root, 'publication').catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
}

function independentlyReviewed(manifest) {
  const review = manifest.review;
  return review?.verdict === 'PASS' && hex.test(review.receipt_sha256 ?? '') &&
    Boolean(review.engine) && !/pending|synthetic/i.test(review.engine);
}

export async function readV1827AllData(root = process.cwd()) {
  const publication = await readPublication(root);
  if (!publication || !independentlyReviewed(publication.value)) return null;
  const bytes = await readFile(`${root}/data/jevbench-${version}-alldata.json`);
  same(hash(bytes), publication.value.files.alldata.sha256, 'All-data digest');
  return JSON.parse(bytes);
}

export async function v1827PublicationFrom(previous, root = process.cwd(), { candidate = false } = {}) {
  const publication = await readPublication(root);
  if (!publication) return null;
  const manifest = publication.value;
  if (!candidate && !independentlyReviewed(manifest)) return null;
  if (!previous) throw new Error(`Missing ${version} predecessor`);
  same(manifest.revision, version, 'publication revision');
  same(manifest.predecessor, { revision: 'v1.8.26', results_sha256: previous.sha256 }, 'predecessor');
  const [results, categories] = await Promise.all(['results', 'categories'].map(name => load(root, name)));
  same(results.sha256, manifest.files.results.sha256, 'results digest');
  same(categories.sha256, manifest.files.categories.sha256, 'categories digest');
  same({ results: results.sha256, categories: categories.sha256 }, approvedFiles, 'approved payload digests');
  same(categories.value.results_sha256, results.sha256, 'category results digest');
  const added = validateAdditions(results.value, categories.value, previous);
  return {
    ...previous, previous, added, artifact: results.value, bytes: results.bytes, sha256: results.sha256,
    manifest, manifestSha256: publication.sha256, categories: categories.value, categoriesSha256: categories.sha256,
  };
}

export async function readJevbenchV1827ForBoard(root = process.cwd()) {
  const previous = await readJevbenchV1826ForBoard(root);
  return previous ? v1827PublicationFrom(previous, root) : null;
}

export async function hasPublishedJevbenchV1827Release(root = process.cwd()) {
  try {
    return Boolean(await readJevbenchV1827ForBoard(root));
  } catch {
    return false;
  }
}

function addCategories(base, release, revision) {
  const systems = { ...base.systems, ...Object.fromEntries(keys.map(key => [key, release.categories.systems[key]])) };
  const oldBounds = Object.entries(apiFullAddendumCategoryBounds(base) ?? {}).filter(([key]) => !newKeys.has(key));
  const bounds = Object.fromEntries([...oldBounds, ...keys.map(key => [key, categoryBounds(release.categories, key)])]);
  const lanes = { ...base.lanes, ...Object.fromEntries(keys.map(key => [key, release.categories.lanes[key]])) };
  return withRowPoolCategoryRows({ ...base, revision, lanes, systems: {} }, systems, bounds);
}

function addRows(base, release) {
  const { added, artifact } = release;
  const systems = [...base.systems, ...added].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return { ...base, systems, roster_count: artifact.roster_count, measurement_notes: artifact.measurement_notes };
}

export function v1827BoardInput(release, chain) {
  const previous = v1826BoardInput(release.previous, chain);
  return {
    artifact: { ...release.artifact, systems: addRows(previous.artifact, release).systems },
    categories: addCategories(previous.categories, release, version),
  };
}

export function withV1827Addendum(board, release) {
  const project = (artifact) => ({ ...addRows(artifact, release), restated_by: version, v1827_sha256: release.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged),
    categories: addCategories(board.categories, release, board.categories.revision) };
}
