import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_TEST_SCRIPT, LARGE_HOST_MIN_CPUS, dailyTestCommand } from '../ops/daily/test-command.mjs';
import { SHARED_CHUNK_SIZE, SHARED_MIN_RELEASE, chunkArray, collectTestFiles, isPureV18ReleaseTest, partitionTestFiles, runTestSuite, supportsIsolationNone, v18ReleaseNumber } from '../ops/daily/run-test-suite.mjs';

// CR-777 (self-heal 2026-11-18): the daily npm-test step was killed at its 60 min cap with zero failing tests.
// CR-1313 (2 Jan 2027): pure read-only v1.8.37+ release tests share bounded --test-isolation=none chunks under the same cap.
test('daily npm-test: a large host runs the exact package suite via run-test-suite at total concurrency 12', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.test, DEFAULT_TEST_SCRIPT, 'guard follows the real package script');
  assert.deepEqual(dailyTestCommand(pkg.scripts.test, { cpus: 64 }), {
    file: 'env',
    args: ['NEXT_PHASE=phase-production-build', 'node', 'ops/daily/run-test-suite.mjs', '--concurrency=12'],
    concurrency: 12,
  });
  assert.deepEqual(dailyTestCommand(pkg.scripts.test, { cpus: LARGE_HOST_MIN_CPUS }).concurrency, 12);
});

test('daily npm-test: a small host, a changed script or an unknown CPU count keeps npm test', () => {
  const npm = { file: 'npm', args: ['test'], concurrency: null };
  assert.deepEqual(dailyTestCommand(DEFAULT_TEST_SCRIPT, { cpus: LARGE_HOST_MIN_CPUS - 1 }), npm);
  assert.deepEqual(dailyTestCommand('node --test --test-concurrency=4 test/ test/extra/', { cpus: 64 }), npm);
  assert.deepEqual(dailyTestCommand(undefined, { cpus: 64 }), npm);
  assert.deepEqual(dailyTestCommand(DEFAULT_TEST_SCRIPT, { cpus: Number.NaN }), npm);
});

test('daily npm-test: the step keeps its 60 min cap and the isolated environment', async () => {
  const src = await readFile(new URL('../ops/daily/daily.mjs', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => l.includes("command('npm-test'"));
  // CR-785: the cap is the named constant the N132 budget finding judges the duration against; it stays 60 min.
  assert.match(line, /testCommand\.file, testCommand\.args, work, NPM_TEST_TIMEOUT_MS, isolatedEnvironment\);$/);
  assert.match(src, /^export const NPM_TEST_TIMEOUT_MS = 3_600_000;$/m);
  assert.match(src, /dailyTestCommand\(testScript\)/);
});

test('CR-1313: partitionTestFiles covers 100% of test/ with zero overlap, numeric v1.8.37+ order and bounded chunks', () => {
  const { all, shared, isolated } = partitionTestFiles();
  assert.equal(all.length, collectTestFiles().length);
  assert.equal(shared.length + isolated.length, all.length);
  const union = new Set([...shared, ...isolated]);
  assert.equal(union.size, all.length);
  assert.ok(shared.length >= 150, `expected >=150 pure v1.8.37+ release tests, got ${shared.length}`);
  assert.ok(shared.every((f) => v18ReleaseNumber(f) >= SHARED_MIN_RELEASE));
  for (let i = 1; i < shared.length; i++) {
    assert.ok(v18ReleaseNumber(shared[i - 1]) < v18ReleaseNumber(shared[i]), 'shared files sorted numerically');
  }
  assert.ok(isolated.includes('test/jevbench-v1810-release.test.mjs'), 'pre-v1.8.37 release tests stay in parallel isolated pool');
  assert.equal(isPureV18ReleaseTest('test/jevbench-v18999-release.test.mjs', 'import test from "node:test";'), true);
  assert.equal(isPureV18ReleaseTest('test/jevbench-v1820-release.test.mjs', 'import test from "node:test";'), false);
  assert.equal(isPureV18ReleaseTest('test/jevbench-v18999-release.test.mjs', 'process.env.FOO = "1";'), false);
  assert.equal(isPureV18ReleaseTest('test/jevbench-v18999-release.test.mjs', 'await writeFile("x", "y");'), false);
  assert.equal(isPureV18ReleaseTest('test/jevbench-v18999-release.test.mjs', 'process.chdir("/tmp");'), false);
  assert.equal(isPureV18ReleaseTest('test/other.test.mjs', 'import test from "node:test";'), false);
  assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(SHARED_CHUNK_SIZE, 60);
  assert.equal(supportsIsolationNone('26.8.1'), true);
  assert.equal(supportsIsolationNone('22.8.0'), true);
  assert.equal(supportsIsolationNone('20.19.4'), false);
});

test('CR-1313: runTestSuite runs shared chunks and isolated files and fails closed on a failure in either group', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-daily-suite-'));
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  try {
    await mkdir(join(dir, 'test'), { recursive: true });
    await writeFile(join(dir, 'test/jevbench-v18991-release.test.mjs'), 'import test from "node:test"; import assert from "node:assert/strict"; test("ok1", () => assert.equal(globalThis.process["env"].NEXT_PHASE, "phase-production-build"));\n');
    await writeFile(join(dir, 'test/jevbench-v18992-release.test.mjs'), 'import test from "node:test"; import assert from "node:assert/strict"; test("ok2", () => assert.equal(1, 1));\n');
    await writeFile(join(dir, 'test/jevbench-v18993-release.test.mjs'), 'import test from "node:test"; import assert from "node:assert/strict"; test("ok3", () => assert.equal(2, 2));\n');
    await writeFile(join(dir, 'test/other.test.mjs'), 'import test from "node:test"; import assert from "node:assert/strict"; test("iso", () => assert.equal(process.env.NEXT_PHASE, "phase-production-build"));\n');
    const p = partitionTestFiles(dir);
    assert.deepEqual(p.shared, ['test/jevbench-v18991-release.test.mjs', 'test/jevbench-v18992-release.test.mjs', 'test/jevbench-v18993-release.test.mjs']);
    assert.deepEqual(p.isolated, ['test/other.test.mjs']);
    assert.equal(await runTestSuite({ root: dir, concurrency: 4, chunkSize: 2, env: childEnv }), 0);

    // Fail closed when a test in chunk 2 fails
    await writeFile(join(dir, 'test/jevbench-v18993-release.test.mjs'), 'import test from "node:test"; import assert from "node:assert/strict"; test("boom", () => assert.equal(1, 2));\n');
    assert.notEqual(await runTestSuite({ root: dir, concurrency: 4, chunkSize: 2, env: childEnv }), 0);

    // Fail closed when an isolated-group test fails
    await writeFile(join(dir, 'test/jevbench-v18993-release.test.mjs'), 'import test from "node:test"; import assert from "node:assert/strict"; test("ok3", () => assert.equal(2, 2));\n');
    await writeFile(join(dir, 'test/other.test.mjs'), 'import test from "node:test"; import assert from "node:assert/strict"; test("iso-boom", () => assert.equal(1, 2));\n');
    assert.notEqual(await runTestSuite({ root: dir, concurrency: 4, chunkSize: 2, env: childEnv }), 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
