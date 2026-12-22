// CR-66.2: the publish gate (critic check of the staged dataset, outside this repo under
// $BH_DAILY_HOME/gate) used to run only as git hooks inside daily.mjs's 120 s git timeout, and a
// manual `bash ops/daily/run.sh` skipped it. daily.mjs now calls both stages explicitly with their
// own timeout and publishes only on a PASS verdict bound to the committed dataset bytes and commit.
// The hooks remain as a second line; they reuse this result for the same dataset and commit.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
// D249.2: the stage runs through `runStep`, whose timeout signals the child's process group. A gate
// stage is the heaviest child in the pipeline — `npm test`, `next build`, `build-dataset` — and
// killing only the `node gate.mjs` wrapper left those writing into the staging checkout whose commit
// the verdict is about. `exec` stays for the `git show` below: that one reads bytes, not a stage.
import { runStep } from './step-process.mjs';

const exec = promisify(execFile);
export const GATE_TIMEOUT_MS = 7 * 60_000;
// The gate's internal per-stage deadline; must stay below the process timeout.
export const GATE_STAGE_BUDGET_MS = 5 * 60_000;

export const gatePath = (home) => join(home, 'gate', 'gate.mjs');

/** Whether this run must pass the gate: always when the gate is installed or BH_GATE_REQUIRED=1. */
export function gateRequirement({ home, env = process.env }) {
  const installed = Boolean(home) && existsSync(gatePath(home));
  return { installed, required: installed || env.BH_GATE_REQUIRED === '1' };
}

/** Run one gate stage (`precommit` before the commit, `prepush` before the push) in the staging checkout. */
export async function runGateStage(stage, { home, work, env = process.env, timeoutMs = GATE_TIMEOUT_MS }) {
  const begin = Date.now();
  try {
    const { stderr } = await runStep(process.execPath, [gatePath(home), stage], {
      cwd: work, timeout: timeoutMs, killSignal: 'SIGTERM', maxBuffer: 32_000_000,
      env: { ...env, BH_GATE_REQUIRED: '1', BH_DAILY_HOME: home, BH_GATE_STAGE_BUDGET_MS: String(Math.min(GATE_STAGE_BUDGET_MS, timeoutMs - 30_000)) },
    });
    return { stage, ok: true, duration_ms: Date.now() - begin, log: stderr.slice(-2000) };
  } catch (error) {
    const reason = error.timedOut ? `timed out after ${timeoutMs} ms` : error.signal ? `terminated by ${error.signal}` : error.message;
    return { stage, ok: false, duration_ms: Date.now() - begin, log: [error.stderr, reason].filter(Boolean).join('\n').slice(-2000) };
  }
}

/**
 * The decision to publish. A verdict counts only when it is PASS and bound to the exact committed
 * dataset (sha256 of HEAD:data/dataset.json) and, when it names one, the same commit.
 */
export function assessVerdict(verdict, { datasetSha256, commit, required }) {
  if (!verdict) return required ? { ok: false, reason: 'publish gate verdict missing' } : { ok: true, reason: 'publish gate not installed and not required' };
  if (verdict.verdict !== 'PASS') return { ok: false, reason: `publish gate verdict ${verdict.verdict ?? 'invalid'}: ${(verdict.reasons || []).slice(0, 3).join(' | ')}` };
  if (verdict.dataset_sha256 !== datasetSha256) return { ok: false, reason: 'publish gate verdict belongs to a different dataset' };
  if (verdict.commit && commit && verdict.commit !== commit) return { ok: false, reason: `publish gate verdict belongs to commit ${verdict.commit.slice(0, 7)}` };
  return { ok: true, reason: 'PASS' };
}

export const readVerdict = (runDir) => readFile(join(runDir, 'gate', 'verdict.json'), 'utf8').then(JSON.parse).catch(() => null);

/**
 * CR-1055: how often stage 2 is asked again when no critic model answered at all. On 22 Dec 2026 the one
 * reachable critic outside the collector's family ended with `finish_reason: length`, so a candidate that
 * had passed every deterministic check was dropped although nothing had been reviewed.
 */
export const CRITIC_REASKS = 2;

/**
 * True only for "nobody reviewed it": gates passed, the collector answered, no critic model completed, and
 * the missing critic verdict is the sole problem of every sampled row. A critic FAIL, a value that differs
 * from its source, a gate error or a missing verdict is a decision and is never asked again. A re-ask cannot
 * publish by itself: publication still needs a PASS bound to the committed dataset (assessVerdict).
 */
export function criticUnanswered(verdict) {
  const { producer, critic } = verdict?.models ?? {};
  return verdict?.verdict === 'FAIL' && verdict.gates?.ok === true && Boolean(producer?.actual_model)
    && Boolean(critic) && !critic.key && !critic.actual_model
    && Array.isArray(verdict.rows) && verdict.rows.length > 0
    && verdict.rows.every((row) => !row.critic && row.problems?.length === 1 && row.problems[0] === 'no critic verdict');
}

/**
 * Stage 1 before committing, stage 2 before pushing. `commit()` creates the local staging commit and
 * returns its sha; `push()` publishes it and is called only after a bound PASS.
 */
export async function gatedPublish({ home, work, runDir, env = process.env, commit, push, run = runGateStage, timeoutMs = GATE_TIMEOUT_MS }) {
  const { installed, required } = gateRequirement({ home, env });
  const gate = { installed, required, stages: [] };
  if (!installed) {
    if (required) return { published: false, gate, error: `BH_GATE_REQUIRED=1 but no gate at ${gatePath(home)}` };
    const sha = await commit();
    const pushed = await push(sha);
    return { published: true, commit: pushed ?? sha, gate: { ...gate, decision: assessVerdict(null, { required }) } };
  }
  const first = await run('precommit', { home, work, env, timeoutMs });
  gate.stages.push(first);
  if (!first.ok) {
    gate.verdict = await readVerdict(runDir);
    return { published: false, gate, error: `publish gate stage 1 failed: ${gate.verdict?.reasons?.[0] ?? first.log.split('\n').filter(Boolean).at(-1) ?? 'no verdict'}` };
  }
  const sha = await commit();
  let second = await run('prepush', { home, work, env, timeoutMs });
  gate.stages.push(second);
  let verdict = await readVerdict(runDir);
  for (let reask = 1; reask <= CRITIC_REASKS && !second.ok && criticUnanswered(verdict); reask++) {
    await copyFile(join(runDir, 'gate', 'verdict.json'), join(runDir, 'gate', `verdict-unanswered-${reask}.json`));
    second = await run('prepush', { home, work, env, timeoutMs });
    gate.stages.push(second);
    verdict = await readVerdict(runDir);
  }
  gate.verdict = verdict;
  const datasetSha256 = createHash('sha256').update((await exec('git', ['show', 'HEAD:data/dataset.json'], { cwd: work, maxBuffer: 1e9, encoding: 'buffer' })).stdout).digest('hex');
  gate.decision = assessVerdict(verdict, { datasetSha256, commit: sha, required });
  gate.dataset_sha256 = datasetSha256;
  if (!second.ok || !gate.decision.ok) return { published: false, commit: sha, gate, error: `publish gate refused: ${gate.decision.ok ? second.log.split('\n').filter(Boolean).at(-1) : gate.decision.reason}` };
  const pushed = await push(sha, datasetSha256);
  return { published: true, commit: pushed ?? sha, gate };
}
