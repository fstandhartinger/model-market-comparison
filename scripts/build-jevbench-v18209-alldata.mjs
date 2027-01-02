import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { v18209PublicationFrom, serializeV18209, v18209ArtifactFrom, buildE2V18209Artifact, buildE2V18209Categories } from '../lib/jevbench-v18209-release.mjs';
import { readJevbenchV18208ForBoard } from '../lib/jevbench-v18208-release.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';
const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.209';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(await readFile(`${prefix}-publication.json`));
if (manifest.review.verdict !== 'PENDING') throw new Error('Builder requires pending review');
// Rebuild generated projections from the digest-bound aggregate source and predecessor.
const previous = await readJevbenchV18208ForBoard();
async function input(entry) {
  const bytes = await readFile(entry.path);
  if (hash(bytes) !== entry.sha256) throw new Error(`Input digest: ${entry.path}`);
  return JSON.parse(bytes);
}
const addendum = await input(manifest.files.addendum), equating = await input(manifest.files.equating);
const artifact = v18209ArtifactFrom(previous);
const epoch2 = buildE2V18209Artifact(previous, addendum, equating);
const epoch2Categories = buildE2V18209Categories(previous.epoch2Categories, addendum, epoch2);
const categories = { ...previous.categories, revision: 'v1.8.209', results_sha256: hash(serializeV18209(artifact)) };
const boardArtifact = { ...artifact, systems: previous.boardArtifact.systems };
for (const [key, value] of Object.entries({ results: artifact, categories, epoch2, epoch2_categories: epoch2Categories })) {
  const path = `${prefix}-${key.replaceAll('_', '-')}.json`, bytes = serializeV18209(value);
  await writeFile(path, bytes); manifest.files[key] = { path, sha256: hash(bytes) };
}
// Preserve all predecessor pool-size metadata; only the revision changes for E1.
const oldData = JSON.parse(await readFile('data/jevbench-v1.8.208-alldata.json'));
const data = { ...oldData, artifact: boardArtifact, categoryView: { ...oldData.categoryView, revision: 'v1.8.209' },
  previousKeys: previous.artifact.systems.map(row => row.key),
  epochs: { e2: { artifact: epoch2, categoryView: jevbenchCategoryView('v1.8.209', epoch2.systems.map(row => row.key), { artifact: epoch2Categories }), previousKeys: [], extra: [], live: false } } };
const path = 'data/jevbench-v1.8.209-alldata.json', bytes = serializeV18209(data);
await writeFile(path, bytes); manifest.files.alldata = { path, sha256: hash(bytes) };
await writeFile(`${prefix}-publication.json`, serializeV18209(manifest));
await v18209PublicationFrom(previous, process.cwd(), { candidate: true });
console.log(JSON.stringify({ revision: 'v1.8.209', files: manifest.files, review: manifest.review }, null, 2));
