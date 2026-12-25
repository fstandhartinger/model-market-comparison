// CR-1145: Partition the built /app tree (excluding node_modules, copied from the deps stage)
// into disjoint /stage/<bucket> directories so Docker COPY --link layers for closed JevBench
// versions stay byte-identical and cached across deploys on sandy-prod.
import {
  chmodSync,
  copyFileSync,
  lstatSync,
  lutimesSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const IMMUTABLE_MTIME = new Date('2020-01-01T00:00:00.000Z');

export const IMMUTABLE_LAYER_BUCKETS = Object.freeze([
  'v1-0-7',
  'v1-8-000',
  'v1-8-030',
  'v1-8-060',
  'v1-8-080',
  'v1-8-100',
  'v1-8-110',
  'v1-8-120',
  'v1-8-130',
  'v1-8-140',
  'v1-8-150',
]);

export const DOCKER_LAYER_BUCKETS = Object.freeze([...IMMUTABLE_LAYER_BUCKETS, 'rest']);

const API_JEVBENCH_PREFIX = '.next/server/app/api/jevbench/';
const RAW_JEVBENCH_PREFIX = 'data/raw/benchmarks/jevbench/';

export function bucketForV18Minor(minor) {
  if (!Number.isInteger(minor) || minor < 0) return 'rest';
  if (minor < 30) return 'v1-8-000';
  if (minor < 60) return 'v1-8-030';
  if (minor < 80) return 'v1-8-060';
  if (minor < 100) return 'v1-8-080';
  if (minor < 160) return `v1-8-${Math.floor(minor / 10) * 10}`;
  return 'rest';
}

/**
 * Map a POSIX relative path under /app to its destination bucket name,
 * or null if the path belongs to node_modules (staged separately from deps).
 */
export function classifyRelativePath(rel) {
  const norm = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm === 'node_modules' || norm.startsWith('node_modules/')) return null;

  // 1. Raw JevBench data files (closed historical versions never change).
  if (norm.startsWith(RAW_JEVBENCH_PREFIX)) {
    const sub = norm.slice(RAW_JEVBENCH_PREFIX.length);
    const m18 = sub.match(/^v1\.8\/jevbench-v1\.8\.(\d+)-/);
    if (m18) return bucketForV18Minor(Number(m18[1]));
    if (/^v1(?:\.[0-7][^/]*)?\//.test(sub)) return 'v1-0-7';
    return 'rest';
  }

  // 2. Per-version JevBench alldata snapshots in data/.
  const mAlldata = norm.match(/^data\/jevbench-v1\.8\.(\d+)-alldata\.json$/);
  if (mAlldata) return bucketForV18Minor(Number(mAlldata[1]));

  // 3. Prerendered force-static JevBench API responses (.body and .meta only).
  // Route .js/.json manifests embed per-build chunk/build IDs and stay in 'rest'.
  if (norm.startsWith(API_JEVBENCH_PREFIX) && (norm.endsWith('.body') || norm.endsWith('.meta'))) {
    const sub = norm.slice(API_JEVBENCH_PREFIX.length);
    // CR-1147: v1.3/history is rebuilt from the live record on every release; in the lowest version layer it made
    // every layer above unpack again (~4 GB per deploy).
    if (/^v1\.3\/history\./.test(sub)) return 'rest';
    const m18 = sub.match(/^v1\.8\.(\d+)(?:[./]|$)/);
    if (m18) return bucketForV18Minor(Number(m18[1]));
    if (/^v1\.[0-7](?:[./-]|$)/.test(sub)) return 'v1-0-7';
    return 'rest';
  }

  return 'rest';
}

function moveEntry(src, dst, isSymlink) {
  mkdirSync(path.dirname(dst), { recursive: true });
  try {
    renameSync(src, dst);
  } catch (err) {
    if (err?.code !== 'EXDEV') throw err;
    if (isSymlink) {
      symlinkSync(readlinkSync(src), dst);
      unlinkSync(src);
    } else {
      const mode = lstatSync(src).mode & 0o777;
      copyFileSync(src, dst);
      chmodSync(dst, mode);
      unlinkSync(src);
    }
  }
}

function normalizeTreeBottomUp(dirPath) {
  const entries = readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      normalizeTreeBottomUp(full);
    } else if (entry.isSymbolicLink()) {
      lutimesSync(full, IMMUTABLE_MTIME, IMMUTABLE_MTIME);
    } else {
      const st = lstatSync(full);
      chmodSync(full, (st.mode & 0o111) ? 0o755 : 0o644);
      utimesSync(full, IMMUTABLE_MTIME, IMMUTABLE_MTIME);
    }
  }
  chmodSync(dirPath, 0o755);
  utimesSync(dirPath, IMMUTABLE_MTIME, IMMUTABLE_MTIME);
}

export function stageDockerLayers(appDir, stageDir) {
  const absApp = path.resolve(appDir);
  const absStage = path.resolve(stageDir);
  if (absStage === absApp || absStage.startsWith(absApp + path.sep)) {
    throw new Error(`stageDir (${absStage}) must not be inside appDir (${absApp})`);
  }

  rmSync(absStage, { recursive: true, force: true });
  for (const bucket of DOCKER_LAYER_BUCKETS) {
    mkdirSync(path.join(absStage, bucket), { recursive: true });
  }

  const stats = Object.fromEntries(DOCKER_LAYER_BUCKETS.map((b) => [b, { files: 0, bytes: 0 }]));
  const emptyDirs = [];

  function walk(currentDir, relPrefix) {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    if (entries.length === 0 && relPrefix) {
      emptyDirs.push(relPrefix);
      return;
    }
    for (const entry of entries) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (rel === 'node_modules') continue;
      const src = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(src, rel);
      } else {
        const bucket = classifyRelativePath(rel);
        if (!bucket) continue;
        const isLink = entry.isSymbolicLink();
        const size = isLink ? 0 : lstatSync(src).size;
        moveEntry(src, path.join(absStage, bucket, rel), isLink);
        stats[bucket].files += 1;
        stats[bucket].bytes += size;
      }
    }
  }

  walk(absApp, '');

  for (const rel of emptyDirs) {
    mkdirSync(path.join(absStage, 'rest', rel), { recursive: true });
  }

  for (const bucket of IMMUTABLE_LAYER_BUCKETS) {
    normalizeTreeBottomUp(path.join(absStage, bucket));
  }

  return stats;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [, , appDir = '/app', stageDir = '/stage'] = process.argv;
  const stats = stageDockerLayers(appDir, stageDir);
  let totalFiles = 0;
  let totalBytes = 0;
  for (const bucket of DOCKER_LAYER_BUCKETS) {
    const { files, bytes } = stats[bucket];
    totalFiles += files;
    totalBytes += bytes;
    if (files > 0 || bucket === 'rest') {
      console.log(`[stage-docker-layers] ${bucket}: ${files} files, ${(bytes / 1e6).toFixed(1)} MB`);
    }
  }
  console.log(`[stage-docker-layers] total: ${totalFiles} files, ${(totalBytes / 1e9).toFixed(3)} GB`);
}
