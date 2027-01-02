// CR-1313 (#176332/#176340): run the daily npm-test suite with bounded shared-process release-memo chunks
// for pure read-only test/jevbench-v18<N>-release.test.mjs files (N >= 37) so daily npm-test stays safely
// below the unchanged 3600 s cap (CR-631/CR-777). Every test file in test/ still runs; zero assertions change.
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_CONCURRENCY = 12;
export const SHARED_MIN_RELEASE = 37;
export const SHARED_CHUNK_SIZE = 60;
const TEST_FILE_RE = /(?:^|\/)(?:test|test-.+|.+[-_.]test)\.(?:c|m)?js$/;
const V18_RELEASE_TEST_RE = /^test\/jevbench-v18(\d+)-release\.test\.mjs$/;
const UNSAFE_ISOLATION_RE = /\b(?:process\.env|process\.chdir|writeFile|writeFileSync|appendFile|appendFileSync|mkdtemp|mkdtempSync|mkdir|mkdirSync|unlink|unlinkSync|rm|rmSync|rename|renameSync)\b/;

export function supportsIsolationNone(version = process.versions.node) {
  const [major = 0, minor = 0] = String(version).replace(/^v/, '').split('.').map(Number);
  return Number.isInteger(major) && Number.isInteger(minor) && (major > 22 || (major === 22 && minor >= 8));
}

export function collectTestFiles(root = process.cwd(), dir = 'test') {
  const out = [];
  const walk = (absDir) => {
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const abs = join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const rel = relative(root, abs).split(sep).join('/');
        if (TEST_FILE_RE.test(rel)) out.push(rel);
      }
    }
  };
  walk(join(root, dir));
  return out.sort();
}

export function v18ReleaseNumber(relPath) {
  const m = V18_RELEASE_TEST_RE.exec(relPath);
  return m ? Number(m[1]) : null;
}

export function isPureV18ReleaseTest(relPath, source) {
  const n = v18ReleaseNumber(relPath);
  return n !== null && n >= SHARED_MIN_RELEASE && !UNSAFE_ISOLATION_RE.test(source);
}

export function chunkArray(items, size = SHARED_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export function partitionTestFiles(root = process.cwd(), dir = 'test') {
  const all = collectTestFiles(root, dir);
  const shared = [];
  const isolated = [];
  for (const rel of all) {
    const n = v18ReleaseNumber(rel);
    if (n !== null && n >= SHARED_MIN_RELEASE) {
      const source = readFileSync(join(root, rel), 'utf8');
      if (isPureV18ReleaseTest(rel, source)) {
        shared.push(rel);
        continue;
      }
    }
    isolated.push(rel);
  }
  shared.sort((a, b) => v18ReleaseNumber(a) - v18ReleaseNumber(b));
  if (shared.length + isolated.length !== all.length) {
    throw new Error(`Test partition mismatch: ${shared.length} + ${isolated.length} !== ${all.length}`);
  }
  return { all, shared, isolated };
}

function parseArgs(argv) {
  let concurrency = DEFAULT_CONCURRENCY;
  let dir = 'test';
  let chunkSize = SHARED_CHUNK_SIZE;
  for (const arg of argv) {
    if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (!Number.isInteger(n) || n < 1 || n > 64) throw new Error(`Invalid --concurrency: ${arg}`);
      concurrency = n;
    } else if (arg.startsWith('--chunk-size=')) {
      const n = Number(arg.slice('--chunk-size='.length));
      if (!Number.isInteger(n) || n < 1 || n > 200) throw new Error(`Invalid --chunk-size: ${arg}`);
      chunkSize = n;
    } else if (arg.startsWith('--dir=')) {
      dir = arg.slice('--dir='.length);
      if (!dir || dir.includes('..')) throw new Error(`Invalid --dir: ${arg}`);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { concurrency, dir, chunkSize };
}

export async function runTestSuite({
  root = process.cwd(),
  dir = 'test',
  concurrency = DEFAULT_CONCURRENCY,
  chunkSize = SHARED_CHUNK_SIZE,
  env = process.env,
  nodeVersion = process.versions.node,
} = {}) {
  const { all, shared, isolated } = partitionTestFiles(root, dir);
  const runEnv = { ...env, NEXT_PHASE: env.NEXT_PHASE || 'phase-production-build' };

  if (!supportsIsolationNone(nodeVersion) || shared.length === 0) {
    console.log(`daily-test-suite: ${all.length} files isolated @ concurrency ${concurrency}`);
    const p = spawn(process.execPath, ['--test', `--test-concurrency=${concurrency}`, dir], { cwd: root, env: runEnv, stdio: 'inherit' });
    return await new Promise((resolve) => {
      const forward = (sig) => { try { p.kill(sig); } catch {} };
      process.on('SIGTERM', forward);
      process.on('SIGINT', forward);
      p.on('exit', (code, signal) => {
        process.off('SIGTERM', forward);
        process.off('SIGINT', forward);
        resolve(signal ? 1 : (code ?? 1));
      });
    });
  }

  const chunks = chunkArray(shared, chunkSize);
  const isolatedConcurrency = Math.max(1, concurrency - 1);
  console.log(`daily-test-suite: ${all.length} files (${shared.length} shared-memo in ${chunks.length} chunk(s) of <=${chunkSize} + ${isolated.length} isolated @ concurrency ${isolatedConcurrency}, total ${concurrency})`);

  const activeChildren = new Set();
  let stopped = false;
  const spawnTracked = (args, bufferOutput) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: runEnv,
      stdio: bufferOutput ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
    });
    activeChildren.add(child);
    const out = [];
    const err = [];
    if (bufferOutput) {
      child.stdout.on('data', (c) => out.push(c));
      child.stderr.on('data', (c) => err.push(c));
    }
    return new Promise((resolve) => {
      const done = (res) => { activeChildren.delete(child); resolve(res); };
      child.on('error', (error) => done({ code: 1, signal: null, error, stdout: Buffer.concat(out), stderr: Buffer.concat(err) }));
      child.on('exit', (code, signal) => done({ code: code ?? 1, signal, error: null, stdout: Buffer.concat(out), stderr: Buffer.concat(err) }));
    });
  };

  const forward = (sig) => {
    stopped = true;
    for (const c of activeChildren) { try { c.kill(sig); } catch {} }
  };
  process.on('SIGTERM', forward);
  process.on('SIGINT', forward);
  try {
    const runSharedChunks = async () => {
      const outs = [];
      const errs = [];
      let code = 0;
      let signal = null;
      let error = null;
      for (const chunk of chunks) {
        if (stopped) { code = 1; break; }
        const res = await spawnTracked(['--test', '--test-isolation=none', ...chunk], true);
        if (res.stdout.length) outs.push(res.stdout);
        if (res.stderr.length) errs.push(res.stderr);
        if (res.error && !error) error = res.error;
        if (res.signal && !signal) signal = res.signal;
        if ((res.signal || res.code !== 0) && code === 0) code = res.code || 1;
      }
      return { code, signal, error, stdout: Buffer.concat(outs), stderr: Buffer.concat(errs) };
    };

    const sharedPromise = runSharedChunks();
    const isolatedPromise = isolated.length > 0
      ? spawnTracked(['--test', `--test-concurrency=${isolatedConcurrency}`, ...isolated], false)
      : Promise.resolve({ code: 0, signal: null, error: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) });
    const [sharedRes, isolatedRes] = await Promise.all([sharedPromise, isolatedPromise]);
    if (sharedRes.stdout.length) process.stdout.write(sharedRes.stdout);
    if (sharedRes.stderr.length) process.stderr.write(sharedRes.stderr);
    if (sharedRes.error) console.error(sharedRes.error);
    if (isolatedRes.error) console.error(isolatedRes.error);
    if (sharedRes.signal || sharedRes.code !== 0) return sharedRes.code || 1;
    if (isolatedRes.signal || isolatedRes.code !== 0) return isolatedRes.code || 1;
    return 0;
  } finally {
    process.off('SIGTERM', forward);
    process.off('SIGINT', forward);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { concurrency, dir, chunkSize } = parseArgs(process.argv.slice(2));
  const code = await runTestSuite({ concurrency, dir, chunkSize });
  process.exit(code);
}
