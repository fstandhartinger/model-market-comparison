// CR-777 (self-heal 2026-11-18): the daily npm-test step on a large host runs
// the suite with the same parallelism as the merge-queue gate lane.
//
// Both 18 Nov runs were killed at the 60 min npm-test cap with zero failing tests: at
// package.json's --test-concurrency=4 the suite grew from 2835 s (16 Nov) to 3165 s (17 Nov)
// to more than 3600 s (18 Nov) as per-release JevBench tests landed (v1.8.13-v1.8.15).
// The merge-queue gate lane on LeChonk has run the identical suite at concurrency 12 since
// 2 Nov (decision bh-gates-lane-test-concurrency-39197; ~1200 s) under the rule "if the suite
// outgrows its cap: shard / parallelise, never raise the timeout". This module applies the
// same rule, with the same exact-script guard, to the daily run. Every test still runs; only
// how many test files run side by side changes. A small host (Sandy fallback) keeps `npm test`.
import { availableParallelism } from 'node:os';

export const DEFAULT_TEST_SCRIPT = 'node --test --test-concurrency=4 test/';
export const LARGE_HOST_TEST_CONCURRENCY = 12;
export const LARGE_HOST_MIN_CPUS = 32;
// CR-1046 (22 Dec 2026): the gate lane has run the suite with the site's own build-time release memo since 16 Dec
// (4,762 tests, 0 failed, 1,211 s instead of 4,465 s). Without it one process validates the same published releases
// several hundred times, and the 22 Dec run was killed at the 60 min cap with zero failing tests. Every test still runs.
export const LARGE_HOST_TEST_ENV = Object.freeze({ NEXT_PHASE: 'phase-production-build' });

/**
 * The command the daily npm-test step runs (in the step's unchanged isolated environment).
 * @param {string|undefined} script package.json scripts.test of the candidate checkout
 * @param {{cpus?: number}} [options]
 * @returns {{file: string, args: string[], concurrency: number|null}}
 */
export function dailyTestCommand(script, { cpus = availableParallelism() } = {}) {
  if (script !== DEFAULT_TEST_SCRIPT || !Number.isInteger(cpus) || cpus < LARGE_HOST_MIN_CPUS) {
    return { file: 'npm', args: ['test'], concurrency: null };
  }
  // CR-1313 (2 Jan 2027, #176332/#176340): on a large host run ops/daily/run-test-suite.mjs under the same
  // NEXT_PHASE=phase-production-build release memo and total concurrency 12, sharing one --test-isolation=none
  // process across pure read-only test/jevbench-v18*-release.test.mjs files while all other files run isolated.
  const memo = Object.entries(LARGE_HOST_TEST_ENV).map(([key, value]) => `${key}=${value}`);
  return {
    file: 'env',
    args: [...memo, 'node', 'ops/daily/run-test-suite.mjs', `--concurrency=${LARGE_HOST_TEST_CONCURRENCY}`],
    concurrency: LARGE_HOST_TEST_CONCURRENCY,
  };
}
