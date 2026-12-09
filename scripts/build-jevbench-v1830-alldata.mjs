import { writeFile } from 'node:fs/promises';
import { readJevArchiveBoardProps } from '../lib/jevbench-archive-board-input.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';

const version = 'v1.8.30';
const board = await readJevArchiveBoardProps(version, process.cwd(), { candidate: true });
if (!board) throw new Error(`The ${version} publication gate is closed`);

const { artifact, categories, previousKeys } = board;
const keys = [...new Set([...artifact.systems, ...artifact.not_measured].map(row => row.key))];
const categoryView = jevbenchCategoryView(version, keys, { artifact: categories });
const output = process.argv[2] ?? `data/jevbench-${version}-alldata.json`;
await writeFile(output, JSON.stringify({ artifact, categoryView, previousKeys, extra: [], live: false }) + '\n');
