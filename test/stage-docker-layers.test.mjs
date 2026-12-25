import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DOCKER_LAYER_BUCKETS,
  IMMUTABLE_LAYER_BUCKETS,
  IMMUTABLE_MTIME,
  bucketForV18Minor,
  classifyRelativePath,
  stageDockerLayers,
} from '../scripts/stage-docker-layers.mjs';

test('classifyRelativePath routes closed JevBench raw, alldata, and prerendered API payloads', () => {
  assert.equal(classifyRelativePath('node_modules'), null);
  assert.equal(classifyRelativePath('node_modules/next/package.json'), null);

  // v1.0 - v1.7 closed bucket
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/v1/jevbench-v1.json'), 'v1-0-7');
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/v1.4.2.2/results.json'), 'v1-0-7');
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/v1.7/jevbench-v1.7.23-results.json'), 'v1-0-7');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.7.23.body'), 'v1-0-7');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.5-supplement.meta'), 'v1-0-7');

  // v1.8 buckets
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.0-results.json'), 'v1-8-000');
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.29-results.json'), 'v1-8-000');
  assert.equal(classifyRelativePath('data/jevbench-v1.8.30-alldata.json'), 'v1-8-030');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.59/epoch-2.body'), 'v1-8-030');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.60.meta'), 'v1-8-060');
  assert.equal(classifyRelativePath('data/jevbench-v1.8.80-alldata.json'), 'v1-8-080');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.99/board.body'), 'v1-8-080');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.105/epoch-2.body'), 'v1-8-100');
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.105-publication.json'), 'v1-8-100');
  assert.equal(classifyRelativePath('data/jevbench-v1.8.110-alldata.json'), 'v1-8-110');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.159.body'), 'v1-8-150');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.160.body'), 'rest');
  assert.equal(bucketForV18Minor(-1), 'rest');

  // Mutable or per-build hashed files stay in rest
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/latest.body'), 'rest');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/latest.meta'), 'rest');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/base-models.body'), 'rest');
  // CR-1147: still grows with every release, so it must not sit in the closed v1.0-v1.7 layer
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.3/history.body'), 'rest');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.3/history.meta'), 'rest');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.3.body'), 'v1-0-7');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.90/route.js'), 'rest');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.90/route.js.nft.json'), 'rest');
  assert.equal(classifyRelativePath('.next/server/app/api/jevbench/v1.8.90/route_client-reference-manifest.js'), 'rest');
  assert.equal(classifyRelativePath('.next/server/app/jev-models/v1.8.90/epoch-2.html'), 'rest');
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/multimodal-preview/foo.json'), 'rest');
  assert.equal(classifyRelativePath('data/raw/benchmarks/jevbench/jev-system-links.json'), 'rest');
  assert.equal(classifyRelativePath('data/dataset.json'), 'rest');
  assert.equal(classifyRelativePath('package.json'), 'rest');
});

function walkFiles(base, relPrefix = '', out = new Map()) {
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const full = path.join(base, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, rel, out);
    } else if (entry.isSymbolicLink()) {
      out.set(rel, { type: 'symlink', target: readlinkSync(full), mtimeMs: lstatSync(full).mtimeMs });
    } else {
      out.set(rel, { type: 'file', content: readFileSync(full, 'utf8'), mtimeMs: lstatSync(full).mtimeMs });
    }
  }
  return out;
}

test('stageDockerLayers partitions files disjointly, preserves symlinks/empty dirs, and pins immutable mtimes', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'bh-stage-layers-'));
  const appDir = path.join(root, 'app');
  const stageDir = path.join(root, 'stage');
  try {
    const files = {
      'node_modules/next/index.js': 'keep-in-app',
      'package.json': '{"name":"bh"}\n',
      'data/dataset.json': '{"models":[]}\n',
      'data/jevbench-v1.8.90-alldata.json': '{"v":"1.8.90"}\n',
      'data/raw/benchmarks/jevbench/v1.7/jevbench-v1.7.1-results.json': '{"v":"1.7.1"}\n',
      'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.105-results.json': '{"v":"1.8.105"}\n',
      '.next/BUILD_ID': 'abc123',
      '.next/server/app/api/jevbench/v1.8.90.body': '{"body":"90"}\n',
      '.next/server/app/api/jevbench/v1.8.90.meta': '{"status":200}\n',
      '.next/server/app/api/jevbench/v1.8.90/route.js': 'chunk-hash-1',
      '.next/server/app/api/jevbench/latest.body': '{"latest":true}\n',
    };
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(appDir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    mkdirSync(path.join(appDir, 'empty-dir'), { recursive: true });
    symlinkSync('dataset.json', path.join(appDir, 'data/dataset-link.json'));

    const stats = stageDockerLayers(appDir, stageDir);
    assert.equal(stats['v1-0-7'].files, 1);
    assert.equal(stats['v1-8-080'].files, 3);
    assert.equal(stats['v1-8-100'].files, 1);
    assert.equal(stats.rest.files, 6);

    // node_modules remains untouched in appDir and absent from every staged bucket
    assert.equal(readFileSync(path.join(appDir, 'node_modules/next/index.js'), 'utf8'), 'keep-in-app');

    // Disjoint union across all buckets reproduces every non-node_modules file + symlink
    const union = new Map();
    for (const bucket of DOCKER_LAYER_BUCKETS) {
      const bMap = walkFiles(path.join(stageDir, bucket));
      for (const [rel, info] of bMap.entries()) {
        assert.equal(union.has(rel), false, `duplicate staged file across buckets: ${rel}`);
        assert.equal(rel.startsWith('node_modules'), false);
        if (IMMUTABLE_LAYER_BUCKETS.includes(bucket)) {
          assert.equal(info.mtimeMs, IMMUTABLE_MTIME.getTime(), `mtime not pinned for ${bucket}/${rel}`);
        }
        union.set(rel, info);
      }
      if (IMMUTABLE_LAYER_BUCKETS.includes(bucket)) {
        assert.equal(lstatSync(path.join(stageDir, bucket)).mtimeMs, IMMUTABLE_MTIME.getTime());
      }
    }

    for (const [rel, content] of Object.entries(files)) {
      if (rel.startsWith('node_modules/')) continue;
      assert.equal(union.get(rel)?.content, content, `mismatch for ${rel}`);
    }
    assert.deepEqual(
      { type: union.get('data/dataset-link.json')?.type, target: union.get('data/dataset-link.json')?.target },
      { type: 'symlink', target: 'dataset.json' },
    );
    assert.equal(lstatSync(path.join(stageDir, 'rest/empty-dir')).isDirectory(), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Dockerfile COPY --link layers match DOCKER_LAYER_BUCKETS in order and precede SOURCE_COMMIT', () => {
  const dockerfile = readFileSync(path.join(process.cwd(), 'Dockerfile'), 'utf8');
  const lines = dockerfile.split(/\r?\n/);
  const stageCopies = lines
    .map((line, idx) => ({ line: line.trim(), idx }))
    .filter(({ line }) => line.startsWith('COPY --link --from=build /stage/'));

  assert.deepEqual(
    stageCopies.map(({ line }) => line),
    DOCKER_LAYER_BUCKETS.map((b) => `COPY --link --from=build /stage/${b} /app`),
  );

  const depsCopyIdx = lines.findIndex((l) => l.trim() === 'COPY --link --from=deps /app/node_modules /app/node_modules');
  const sourceCommitArgIdx = lines.findIndex((l) => l.trim().startsWith('ARG SOURCE_COMMIT='));
  const lastStageCopyIdx = stageCopies[stageCopies.length - 1].idx;
  assert.ok(depsCopyIdx >= 0 && depsCopyIdx < stageCopies[0].idx, 'deps node_modules layer must precede /stage layers');
  assert.ok(sourceCommitArgIdx > lastStageCopyIdx, 'ARG SOURCE_COMMIT must come after all COPY --link layers');
});
