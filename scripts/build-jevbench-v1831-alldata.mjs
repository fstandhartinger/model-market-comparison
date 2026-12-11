import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readJevbenchV1830ForBoard, readV1830AllData, v1830BoardInput } from '../lib/jevbench-v1830-release.mjs';
import { v1831ArtifactFrom, withV1831EpochLabels, buildE2Artifact, buildE2Categories, serializeV1831 } from '../lib/jevbench-v1831-release.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';
import { withRowPoolCategoryRows, copyRowPoolCategoryBounds } from '../lib/jevbench-api-full-addenda.mjs';

const prefix = 'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.31';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
// Aggregate-only builder; never reads an evaluation input, gold file or per-item result.
const manifest = JSON.parse(await readFile(`${prefix}-publication.json`, 'utf8'));
async function input(entry) {
  const bytes = await readFile(entry.path);
  if (hash(bytes) !== entry.sha256) throw new Error(`Input digest: ${entry.path}`);
  return JSON.parse(bytes);
}
const previous = await readJevbenchV1830ForBoard();
const previousData = await readV1830AllData();
const [anchors, equating] = await Promise.all([input(manifest.files.anchors), input(manifest.files.equating)]);
const artifact = v1831ArtifactFrom(previous);
const epoch2 = buildE2Artifact(previous, anchors, equating);
const epoch2Categories = buildE2Categories(previous.categories, anchors, epoch2);
const bounded = withRowPoolCategoryRows({ ...previous.categories, systems: {} }, previous.categories.systems, previousData.categoryView.rowCategoryPoolSizes ?? {});
const previousBoard = v1830BoardInput(previous, { categories: bounded });
const categories = copyRowPoolCategoryBounds(previousBoard.categories, { ...previousBoard.categories, revision: 'v1.8.31', results_sha256: hash(serializeV1831(artifact)) });
const boardArtifact = { ...artifact, systems: withV1831EpochLabels(previousBoard.artifact).systems };
const files = { results: artifact, categories, epoch2, epoch2_categories: epoch2Categories };
for (const [key, value] of Object.entries(files)) {
  const path = `${prefix}-${key.replaceAll('_', '-')}.json`; const bytes = serializeV1831(value);
  await writeFile(path, bytes); manifest.files[key] = { path, sha256: hash(bytes) };
}
const data = { artifact: boardArtifact, categoryView: jevbenchCategoryView('v1.8.31', [...artifact.systems, ...artifact.not_measured].map(row => row.key), { artifact: categories }),
  previousKeys: previous.artifact.systems.map(row => row.key), extra: [], live: false,
  epochs: { e2: { artifact: epoch2, categoryView: jevbenchCategoryView('v1.8.31', epoch2.systems.map(row => row.key), { artifact: epoch2Categories }),
    previousKeys: [], extra: [], live: false } } };
const path = 'data/jevbench-v1.8.31-alldata.json'; const bytes = serializeV1831(data);
await writeFile(path, bytes); manifest.files.alldata = { path, sha256: hash(bytes) };
await writeFile(`${prefix}-publication.json`, serializeV1831(manifest));
console.log(JSON.stringify({ revision: 'v1.8.31', files: manifest.files, review: manifest.review }, null, 2));
