import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { v18186PublicationFrom, serializeV18186, v18186ArtifactFrom, repriceE1V18186, buildE2V18186Artifact, buildE2V18186Categories } from '../lib/jevbench-v18186-release.mjs';
import { readJevbenchV18185ForBoard } from '../lib/jevbench-v18185-release.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.186';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(await readFile(`${prefix}-publication.json`));
if (manifest.review.verdict !== 'PENDING') throw new Error('Builder requires pending review');
// Rebuild generated projections from the digest-bound aggregate source and predecessor.
const previous = await readJevbenchV18185ForBoard();
async function input(entry) {
  const bytes = await readFile(entry.path);
  if (hash(bytes) !== entry.sha256) throw new Error(`Input digest: ${entry.path}`);
  return JSON.parse(bytes);
}
const addendum = await input(manifest.files.addendum);
const artifact = v18186ArtifactFrom(previous, addendum);
const epoch2 = buildE2V18186Artifact(previous, addendum);
const epoch2Categories = buildE2V18186Categories(previous.epoch2Categories, epoch2);
const categories = { ...previous.categories, revision: 'v1.8.186', results_sha256: hash(serializeV18186(artifact)) };
const boardArtifact = { ...artifact, systems: repriceE1V18186(previous.boardArtifact, addendum).systems };
for (const [key, value] of Object.entries({ results: artifact, categories, epoch2, epoch2_categories: epoch2Categories })) {
  const path = `${prefix}-${key.replaceAll('_', '-')}.json`, bytes = serializeV18186(value);
  await writeFile(path, bytes); manifest.files[key] = { path, sha256: hash(bytes) };
}
// Preserve all predecessor pool-size metadata; E1 changes in its revision and in the four repriced rows.
const oldData = JSON.parse(await readFile('data/jevbench-v1.8.185-alldata.json'));
const data = { ...oldData, artifact: boardArtifact, categoryView: { ...oldData.categoryView, revision: 'v1.8.186' },
  previousKeys: previous.artifact.systems.map(row => row.key),
  epochs: { e2: { artifact: epoch2, categoryView: jevbenchCategoryView('v1.8.186', epoch2.systems.map(row => row.key), { artifact: epoch2Categories }), previousKeys: [], extra: [], live: false } } };
const path = 'data/jevbench-v1.8.186-alldata.json', bytes = serializeV18186(data);
await writeFile(path, bytes); manifest.files.alldata = { path, sha256: hash(bytes) };
await writeFile(`${prefix}-publication.json`, serializeV18186(manifest));
await v18186PublicationFrom(previous, process.cwd(), { candidate: true });
console.log(JSON.stringify({ revision: 'v1.8.186', files: manifest.files, review: manifest.review }, null, 2));
