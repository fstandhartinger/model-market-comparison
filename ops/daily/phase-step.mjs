#!/usr/bin/env node
// Execute data-bearing daily modules inside the isolated staged checkout.
// The parent process owns timeout/exit handling; this child cannot publish Git.
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { writeJSONAtomic } from '../../lib/snapshot.mjs';
import { reviewLive } from './review-live.mjs';
import { buildLiveContractUnits, reviewLiveContracts } from './live-contracts.mjs';
import { dailyConcurrency } from './concurrency.mjs';
import { openReuseCache, reuseEnabled } from './reuse-cache.mjs';
import { benchmarkReviewBudget } from './step-budget.mjs';

// D249: the step's own clock. The parent kills this child at BENCHMARK_STEP_TIMEOUT_MS, and until
// now that kill discarded every review the step had already finished. `startedAt` is taken here, a
// few hundred milliseconds after the parent spawned us, so the deadline derived from it is if
// anything slightly conservative.
const startedAt = Date.now();
const [step, directory] = process.argv.slice(2);
if (!directory || !['capture', 'live', 'benchmarks'].includes(step)) throw new Error('Usage: node ops/daily/phase-step.mjs capture|live|benchmarks RUN_DIR');
const runDir = resolve(directory);
process.env.BH_WORKER_MAX_PRICE_PER_1M = '4';
process.env.BH_WORKER_REASONING_EFFORT = 'low';
process.env.BH_STATE = join(runDir, 'workers');
await mkdir(process.env.BH_STATE, { recursive: true });
// CR-73.2: the reuse log lives beside the runs, not inside one, so a run can recognise a unit
// whose inputs have not moved since the run before it. Off unless `BH_DAILY_REUSE=1`; with no
// directory it stays off, because a cache that cannot be read is never a hit.
const runId = runDir.split('/').filter(Boolean).at(-1) ?? null;
try {
  // An unusable BH_DAILY_REUSE fails the step with a step result, rather than guessing.
  const reuse = await openReuseCache({ dir: process.env.BH_DAILY_REUSE_DIR || null, enabled: step !== 'capture' && reuseEnabled() && !!process.env.BH_DAILY_REUSE_DIR });
  let result;
  if (step === 'capture') {
    const { refreshBenchmarks } = await import('./refresh-benchmarks.mjs');
    result = await refreshBenchmarks({ runDir, captureOnly: true });
  } else if (step === 'benchmarks') {
    const { refreshBenchmarks } = await import('./refresh-benchmarks.mjs');
    const budget = benchmarkReviewBudget({ startedAt });
    console.log(`benchmark review budget: admitting units until ${new Date(budget.deadlineAt).toISOString()}`);
    result = await refreshBenchmarks({ runDir, cache: reuse, runId, budget });
    if (result?.ok !== true) throw new Error('Benchmark refresh reported failure');
  } else {
    const verified = await reviewLive({ runDir, rawDir: resolve('data/raw'), batchSize: 10, maxPacketBytes: 50000 });
    if (!verified?.ok || !verified.evidence?.manifest?.coverage?.complete) throw new Error('Live primary-source verification failed');
    const manifest = verified.evidence.manifest;
    const verifier = await readFile('ops/daily/review-live.mjs', 'utf8');
    const codingParserSource = manifest.datasets.some(({ dataset }) => dataset === 'aa_coding_current')
      ? await readFile('lib/aa-coding-agents.mjs', 'utf8') : undefined;
    const limit = dailyConcurrency();
    // CR-73.2: the reviewer's own code is part of the reuse key — the packet builder and round
    // budget (gauntlet.mjs), the unit builder (live-contracts.mjs) and the family/price policy
    // (worker-policy.mjs) all shape what a critic is asked and by whom.
    // Unreadable for any reason → no reviewer version → no fingerprint → no reuse. A feature that
    // is off by default must never be able to fail a run it is not even taking part in.
    const reviewerSource = await Promise.all(['ops/daily/gauntlet.mjs', 'ops/daily/live-contracts.mjs', 'ops/rebuild-2026-09/bin/worker-policy.mjs']
      .map((file) => readFile(file, 'utf8'))).then((parts) => parts.join(''))
      .catch((error) => { console.warn(`WARN reuse disabled for this stage: ${error.message}`); return null; });
    const units = buildLiveContractUnits({ manifest, verified, verifier, codingParserSource, reviewerSource });
    // CR-73.3: the active source contract reviews are independent and each writes only its own
    // gauntlet directory, so they share the waiting; every decision below stays in
    // manifest order (see ops/daily/live-contracts.mjs).
    console.log(`live gauntlet: reviewing ${units.length} source contracts with concurrency ${limit}${reuse.stats().enabled ? ` (reuse of unchanged units on, ${reuse.stats().entries_loaded} prior decisions)` : ''}`);
    const { reviewed, retained, deterministic, reused, second_opinions, reuse_stats } = await reviewLiveContracts({
      runDir, rawDir: resolve('data/raw'), units, limit, cache: reuse, runId,
    });
    const covered = reviewed.reduce((n, r) => n + r.programmatic_rows, 0);
    if (covered !== manifest.coverage.required_rows) throw new Error('Live verification did not cover every source row');
    result = { ok: true, deterministic: verified.report, gauntlet: { contracts: reviewed.length, concurrency: limit, reuse: reuse_stats, reused_contracts: reused, programmatically_verified_rows: covered,
      model_reviewed_examples: reviewed.flatMap((r) => r.example_rows), complete: true, retained_contracts: retained, deterministic_fallback_contracts: deterministic, second_opinions: second_opinions ?? [],
      coverage_note: 'All rows verified programmatically against complete captured primary bodies. Different-model gauntlet verifies adapter contracts and explicit examples. No claim of full manual LLM numeric inspection.',
      reviews: reviewed.map((r) => ({ dataset: r.dataset, manifest: r.manifest })) } };

  }
  await writeJSONAtomic(join(runDir, 'reports', `${step}-step-result.json`), result);
  if (step === 'benchmarks') {
    // A complete registry census must accompany every benchmark transaction.
    const { writeSourceCoverage } = await import('./source-coverage.mjs');
    await writeSourceCoverage({ outDir: join(runDir, 'reports'), report: result });
    // CR-38.5: per-source health across all held runs (reports/source-health.{json,md}). Never fails the step.
    try {
      const { writeSourceHealth } = await import('./source-health.mjs');
      const health = await writeSourceHealth({ runsDir: dirname(runDir), outDir: join(runDir, 'reports') });
      const failing = health.sources.filter((s) => s.kind === 'failing');
      console.log(`source health: ${failing.length} failing source(s)${failing.length ? ': ' + failing.map((s) => `${s.id} since ${s.failing_since.slice(0, 10)}`).join(', ') : ''}`);
    } catch (error) { console.warn(`WARN source health not written: ${error.message}`); }
  }
  console.log(`${step} stage complete`);
} catch (error) {
  await writeJSONAtomic(join(runDir, 'reports', `${step}-step-result.json`), { ok: false, error: error.message });
  console.error(`DAILY ${step.toUpperCase()} FAILED: ${error.message}`);
  process.exitCode = 1;
}
