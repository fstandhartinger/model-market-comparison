import { createHash } from 'node:crypto';
import { copyRowPoolCategoryBounds } from './jevbench-api-full-addenda.mjs';
import { readJevbenchV1825ForBoard, v1825BoardInput } from './jevbench-v1825-release.mjs';
import publication from './jevbench-v1826-copy.json' with { type: 'json' };

const release = 'v1.8.26';
const keys = ['apus-reflex2-1', 'apus-reflex2-2'];
const paths = ['cost.basis', 'disclosure', 'disclosures.1', 'not_ranked_because', 'notes', 'underlying'];
const hash = (value) => createHash('sha256').update(value).digest('hex');

export function applyV1826Copy(artifact, changes = publication.changes) {
  const validPairs = new Set(keys.flatMap(key => paths.map(path => `${key}:${path}`)));
  for (const { key, path } of changes) {
    if (!validPairs.delete(`${key}:${path}`)) throw new Error('Invalid v1.8.26 copy field');
  }
  if (validPairs.size) throw new Error('Incomplete v1.8.26 copy');
  for (const key of keys) {
    if (artifact.systems.filter(row => row.key === key).length !== 1) throw new Error('Invalid v1.8.26 copy roster');
  }
  const systems = artifact.systems.map(row => {
    if (!keys.includes(row.key)) return row;
    if (row.ranked !== false || row.rank !== null || row.axes?.cost !== null ||
        row.cost?.usd_per_1000 !== null || row.jevbench_score !== null ||
        Object.values(row.ranks).some(rank => rank !== null)) throw new Error('Invalid v1.8.26 copy score or rank');
    const revised = structuredClone(row);
    for (const change of changes.filter(change => change.key === row.key)) {
      const [name, child] = change.path.split('.');
      const parent = child === undefined ? revised : revised[name];
      const field = child ?? name;
      if (parent[field] !== change.before || typeof change.after !== 'string' ||
          hash(change.before) !== change.before_sha256 || hash(change.after) !== change.after_sha256) {
        throw new Error('Invalid v1.8.26 copy text');
      }
      parent[field] = change.after;
    }
    return revised;
  });
  return { ...artifact, systems };
}

export function v1826PublicationFrom(previous, { candidate = false } = {}) {
  if (publication.revision !== release) throw new Error('Invalid v1.8.26 copy revision');
  if (!candidate && (publication.review.verdict !== 'PASS' ||
      !/^[a-f0-9]{64}$/.test(publication.review.receipt_sha256 ?? ''))) return null;
  if (!previous || previous.artifact.revision !== 'v1.8.25' ||
      previous.sha256 !== publication.predecessor_results_sha256) throw new Error('Invalid v1.8.26 copy predecessor');
  const artifact = { ...applyV1826Copy(previous.artifact), revision: release };
  const bytes = Buffer.from(JSON.stringify(artifact) + '\n');
  return { ...previous, artifact, bytes, sha256: hash(bytes), manifest: publication };
}

export async function readJevbenchV1826ForBoard(root = process.cwd()) {
  if (publication.review.verdict !== 'PASS') return null;
  const previous = await readJevbenchV1825ForBoard(root);
  return previous ? v1826PublicationFrom(previous) : null;
}

export async function hasPublishedJevbenchV1826Release(root = process.cwd()) {
  try {
    return Boolean(await readJevbenchV1826ForBoard(root));
  } catch {
    return false;
  }
}

export function withV1826Copy(board, publication) {
  const project = (artifact) => ({ ...applyV1826Copy(artifact), restated_by: release, v1826_sha256: publication.sha256 });
  return { ...board, published: project(board.published), merged: project(board.merged), restated_by: release };
}

export function v1826BoardInput(release, chain) {
  const { artifact, categories } = v1825BoardInput(release, chain);
  const archiveCategories = copyRowPoolCategoryBounds(categories, { ...categories, revision: artifact.revision });
  return { artifact, categories: archiveCategories };
}
