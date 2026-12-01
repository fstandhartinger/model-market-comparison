#!/usr/bin/env node
// A daily refresh is a transaction: only a fully checked staging commit can publish.
import { isDeepStrictEqual } from 'node:util';
import { cp, mkdir, readFile, writeFile, appendFile, stat, symlink, rm, readdir } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { getHeapStatistics } from 'node:v8';
import { writeJSONAtomic } from '../../lib/snapshot.mjs';
import { BOARD_REGISTRY_INCONSISTENT } from '../../lib/live-source.mjs';
import { AA_INDEX_PINNED_MAJOR, AA_INDEX_VERSION_CHANGED } from '../../lib/aa-index-version.mjs';
import { AA_RETENTION_LAST_DAY, aaLegacyApiRetiredMessage, aaRetirementRetentionAllowed, isAaRetainedSnapshot } from '../../lib/aa-legacy-api.mjs';
import { CODING_AGENT_FILE, CODING_AGENT_ROSTER_SHRANK, CODING_AGENT_SOURCE_KEY, CODING_AGENT_VERSION, CODING_AGENT_VERSION_CHANGED, FROZEN_CODING_AGENT_FILES, codingAgentShrinkRetentionAllowed } from '../../lib/aa-coding-agents.mjs';
import { COMMIT_TRAILER, assessCommitScope, npmTestRecord, parseScope, parseStatusPorcelain, pricesScopeViolations, selectProducerCritic, sourceFreshnessErrors, staleCollectorDigestLines } from './policy.mjs';
import { executeNotifications } from './notify.mjs';
import { compactPublishedRun } from './compact-run.mjs';
import { pruneStaleRuns } from './prune-runs.mjs';
import { GATE_TIMEOUT_MS, gatedPublish } from './publish-gate.mjs';
import { staleSources, updateCollectorHealth } from './source-health.mjs';
import { profileRunDir } from './profile-run.mjs';
import { dailyConcurrency } from './concurrency.mjs';
import { dailyTestCommand } from './test-command.mjs';
import { BENCHMARK_STEP_TIMEOUT_MS } from './step-budget.mjs';
// D249.2: steps run through `runStep`, not `promisify(execFile)` — a timeout has to signal the
// child's process group, or the step's workers outlive the kill and keep writing into a run
// directory the next stage is already reading. See ops/daily/step-process.mjs.
import { runStep } from './step-process.mjs';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// The npm-test hang guard (CR-631/CR-777). N132: the notify pass compares each run's npm-test duration with this cap.
export const NPM_TEST_TIMEOUT_MS = 3_600_000;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));
const redact = (value) => {
  let result = String(value);
  for (const [key, secret] of Object.entries(process.env)) if (/KEY|TOKEN|SECRET|PASSWORD/.test(key) && secret?.length > 7) result = result.split(secret).join('[REDACTED]');
  return result;
};
const slim = (ds) => ds && ({ models: ds.models.map((m) => ({ id: m.id, family_key: m.family_key, family_name: m.family_name, display_name: m.display_name, benchmarks: { aa_intelligence_index: m.benchmarks?.aa_intelligence_index } })), benchmark_results: { divergences: ds.benchmark_results?.divergences || [] } });

export function matchesPublishedSnapshot(published, expected) {
  if (!published || typeof published !== 'object' || Array.isArray(published)) return false;
  const { _source, ...snapshot } = published;
  return ['bundled', 'postgres'].includes(_source) && isDeepStrictEqual(snapshot, expected);
}

// Price refreshes skip fetch-aa but still publish a rebuilt dataset with the
// legacy source snapshots. Apply the same approval window at publication time.
export function assertDailyAaPublicationAllowed(dataset, at = new Date()) {
  const legacySources = ['artificialanalysis', 'artificialanalysis_v4', 'aa_efficiency', 'aa_efficiency_v4'];
  if (at.toISOString().slice(0, 10) > AA_RETENTION_LAST_DAY
      && legacySources.some((key) => dataset.sources?.[key] != null)) {
    throw new Error(`Daily publication still contains retired AA fields. The retention approval ended after ${AA_RETENTION_LAST_DAY} UTC.`);
  }
}

// D255: recognise the single DesignArena determination the daily may withhold instead of failing the
// whole day closed. Three things must hold together, or the run fails closed as before: the step's
// output carries the collector's marker, this run's own sidecar records that determination with at
// least one contradicted identity, and the staged board file is byte-identical to the one this run
// copied from the published snapshot — the capture must not have landed.
export async function readDesignArenaInconsistency({ sourcesDir, runDir, work, error, read = readFile }) {
  if (!new RegExp(`\\b${BOARD_REGISTRY_INCONSISTENT}\\b`).test(String(error?.message ?? ''))) return null;
  const file = join(sourcesDir, 'designarena-board-inconsistency.json');
  let record;
  try { record = JSON.parse(await read(file, 'utf8')); }
  catch { return null; }
  if (record?.source !== 'designarena' || record?.determination !== BOARD_REGISTRY_INCONSISTENT) return null;
  const boards = Array.isArray(record.boards) ? record.boards : [];
  if (!boards.length || !boards.every((b) => Array.isArray(b.contradicted) && b.contradicted.length)) return null;
  const staged = await read(join(work, 'data/raw/designarena.json')).catch(() => null);
  const published = await read(join(runDir, 'before/raw/designarena.json')).catch(() => null);
  if (!staged || !published || hash(staged) !== hash(published)) return null;
  const names = boards.flatMap((b) => b.contradicted.map((c) => `${b.board}:${c.id}`)).join(', ');
  return { record, file, reason: `DesignArena board rows absent while the source's own registry still serves them as active for that category (${names}); today's capture is withheld and the published board of ${record.retained_collected_at ?? 'unknown date'} stays with its own date.` };
}

// CR-542 (2026-10-23): AA replaced Coding Agent Index v1.5 by v2.0 (new component set). The pinned
// collector refuses such a page before its atomic write, as it must: a different index version is a
// methodology review, never a silent update. What it may not do is cost every other source its day.
// Withhold only when the step's output carries the collector's version-change marker AND the staged
// current-version file is byte-identical to the copy this run took of the published snapshot. Since
// CR-545 the collector is pinned to v2.0 and v1.5 is a frozen file like v1.4. Any other failure
// (network, partial board, absent or mixed version statements, changed components) still fails closed.
// review-live.mjs re-derives the version change from the captured page bytes independently.
export async function readCodingAgentVersionChange({ runDir, work, error, read = readFile }) {
  const match = String(error?.message ?? '').match(new RegExp(`\\b${CODING_AGENT_VERSION_CHANGED} \\(page states v([0-9.]+), collector pinned to v([0-9.]+)\\)`));
  if (!match) return null;
  const staged = await read(join(work, 'data/raw', CODING_AGENT_FILE)).catch(() => null);
  const published = await read(join(runDir, 'before/raw', CODING_AGENT_FILE)).catch(() => null);
  if (!staged || !published || hash(staged) !== hash(published)) return null;
  const retainedCollectedAt = JSON.parse(published.toString('utf8')).collected_at ?? null;
  return { page_version: match[1], pinned_version: match[2], retained_collected_at: retainedCollectedAt,
    reason: `AA Coding Agent Index page now states v${match[1]}; the v${match[2]} collector does not adopt a new index version without methodology review. The published v${match[2]} snapshot of ${retainedCollectedAt ?? 'unknown date'} stays with its own date.` };
}

// CR-709 (2026-11-07): AA's v2.0 board lost a published row (pure removal, no new identity). The collector refuses
// it before its atomic write; withhold only with the collector's roster-shrink marker AND a staged file byte-identical
// to this run's copy of the published snapshot AND that snapshot at most CODING_AGENT_SHRINK_RETENTION_DAYS old.
// Any other failure (larger drop, new identities, invalid rows, older snapshot) still fails the run closed.
// review-live.mjs re-derives the removal from the captured page bytes and the starting snapshot.
export async function readCodingAgentRosterShrink({ runDir, work, error, runStart, read = readFile }) {
  const match = String(error?.message ?? '').match(new RegExp(`\\b${CODING_AGENT_ROSTER_SHRANK} \\(([0-9]+) of ([0-9]+) published rows; removed ([0-9a-zA-Z_,.:-]+)\\)`));
  if (!match) return null;
  const staged = await read(join(work, 'data/raw', CODING_AGENT_FILE)).catch(() => null);
  const published = await read(join(runDir, 'before/raw', CODING_AGENT_FILE)).catch(() => null);
  if (!staged || !published || hash(staged) !== hash(published)) return null;
  const retainedCollectedAt = JSON.parse(published.toString('utf8')).collected_at ?? null;
  if (!codingAgentShrinkRetentionAllowed(runStart, retainedCollectedAt)) return null;
  const removed = match[3].split(',');
  return { rows: Number(match[1]), previous_count: Number(match[2]), removed, retained_collected_at: retainedCollectedAt,
    reason: `AA Coding Agent v${CODING_AGENT_VERSION} board now lists ${match[1]} of the ${match[2]} published rows (removed ${removed.join(', ')}); a removal is reviewed, not published as a smaller board. The published v${CODING_AGENT_VERSION} snapshot of ${retainedCollectedAt} stays with its own date.` };
}

// CR-629 (2026-10-31): the same withheld path for the AA Intelligence Index (v4.x → v5.0 on 2026-10-28). fetch-aa
// stops before any write when the leaderboard names another major index version; the API snapshot and the
// token-efficiency snapshot (measured on the same index tasks) both keep their published bytes and dates. Withhold
// only with the marker AND both staged files byte-identical to this run's copy of the published snapshot; any other
// failure still fails the run closed. review-live.mjs re-derives the version change from the captured page bytes.
export const AA_INDEX_FILES = ['artificialanalysis.json', 'aa-efficiency.json'];
export const AA_INDEX_V4_FROZEN_FILES = ['artificialanalysis-v4.json', 'aa-efficiency-v4.json'];
export async function readAaIndexVersionChange({ runDir, work, error, read = readFile }) {
  const match = String(error?.message ?? '').match(new RegExp(`\\b${AA_INDEX_VERSION_CHANGED} \\(page states v([0-9.]+), collector pinned to v([0-9]+)\\.x\\)`));
  if (!match || match[2] !== AA_INDEX_PINNED_MAJOR) return null;
  const dates = [];
  for (const file of AA_INDEX_FILES) {
    const staged = await read(join(work, 'data/raw', file)).catch(() => null);
    const published = await read(join(runDir, 'before/raw', file)).catch(() => null);
    if (!staged || !published || hash(staged) !== hash(published)) return null;
    dates.push(JSON.parse(published.toString('utf8')).collected_at ?? null);
  }
  const retainedCollectedAt = dates[0];
  return { page_version: match[1], pinned_version: `${match[2]}.x`, retained_collected_at: retainedCollectedAt, efficiency_collected_at: dates[1],
    reason: `AA leaderboard now states Intelligence Index v${match[1]}; the v${match[2]}.x collector does not adopt a new index methodology without review. The published AA snapshot of ${retainedCollectedAt ?? 'unknown date'} (and its token-efficiency snapshot) stays with its own date.` };
}

// CR-693 (2026-11-05): AA retired its legacy Data API route (410 Gone since 2026-11-04 23:59 UTC). The same withheld path
// as CR-629: only with the collector's marker AND both staged AA files byte-identical to this run's copy of the published
// snapshot. Any other failure still fails the run closed. review-live.mjs re-derives the retirement from the captured 410.
export async function readAaLegacyApiRetired({ runDir, work, error, runStart, read = readFile }) {
  if (!String(error?.message ?? '').includes(aaLegacyApiRetiredMessage())) return null;
  const before = await read(join(runDir, 'reports/dataset-before.json'), 'utf8').then(JSON.parse).catch(() => null);
  if (!aaRetirementRetentionAllowed(runStart, before?.generated_at)) return null;
  const dates = [];
  for (const file of AA_INDEX_FILES) {
    const staged = await read(join(work, 'data/raw', file)).catch(() => null);
    const published = await read(join(runDir, 'before/raw', file)).catch(() => null);
    if (!staged || !published || hash(staged) !== hash(published)) return null;
    dates.push(JSON.parse(published.toString('utf8')).collected_at ?? null);
  }
  if (!isAaRetainedSnapshot(dates[0], dates[1])) return null;
  return { retained_collected_at: dates[0], efficiency_collected_at: dates[1],
    reason: `AA retired its legacy Data API route (HTTP 410); the supported replacement needs a Pro key or a reviewed Free-tier migration. The published AA snapshot of ${dates[0] ?? 'unknown date'} (and its token-efficiency snapshot) stays with its own date.` };
}

export async function linkDryRunDependencies(repo, work) {
  await symlink(join(repo, 'node_modules'), join(work, 'node_modules'), 'dir');
  // The repository's node_modules/ pattern ignores directories, not symlinks.
  // Keep this dry-run convenience local to the disposable clone's Git excludes.
  await appendFile(join(work, '.git/info/exclude'), '\n/node_modules\n');
}

// CR-73.2: the reuse log is production evidence like the capture directory — build, tests,
// typecheck, prerender and the gate must never read or write it (CR-66.4's rule, one entry wider).
// The run's worker catalog copy is production state too: a test that spawned a worker would qualify against it.
export const ISOLATED_STEP_UNSET = ['BH_EVIDENCE_DIR', 'BH_STATE', 'BH_DAILY_REUSE', 'BH_DAILY_REUSE_DIR', 'BH_WORKER_CATALOG_CACHE'];
export function isolatedStepEnvironment(environment) {
  const env = { ...environment };
  for (const key of ISOLATED_STEP_UNSET) delete env[key];
  return env;
}

export async function runDaily({ repo = ROOT, home = '/opt/benchmarkheaven-daily', runDir, dryRun = false, scope = 'full' } = {}) {
  repo = resolve(repo); home = resolve(home);
  // CR-66.7: `prices` refreshes OpenRouter and the provider catalogs only (see policy.mjs).
  scope = parseScope(scope);
  const full = scope === 'full';
  const started = new Date().toISOString(), day = started.slice(0, 10);
  runDir = resolve(runDir || join(home, 'runs', `${started.replace(/[:.]/g, '-')}-${process.pid}`));
  const work = join(runDir, 'work'), reports = join(runDir, 'reports');
  await mkdir(reports, { recursive: true });
  await mkdir(join(runDir, 'sources'), { recursive: true });
  await mkdir(home, { recursive: true });
  const report = { started_at: started, run_dir: runDir, dry_run: dryRun, scope, steps: [], published: false, exit_code: 1 };
  report.retained_sources = [];
  let before, after, top5 = null;
  // CR-73.2: the reuse log lives beside the runs so a run can recognise a unit whose inputs have
  // not moved. A dry run reads and writes its own log — it may be running over an overlay of
  // uncommitted work, and an outcome accepted over that must never be reused by a publishing run.
  const reuseDir = join(home, 'state', dryRun ? 'reuse-dry' : 'reuse');
  const environment = { ...process.env, BH_EVIDENCE_DIR: join(runDir, 'sources'), BH_STATE: join(runDir, 'workers'), BH_WORKER_CATALOG_CACHE: join(runDir, 'workers', 'openrouter-catalog.json'), BH_DAILY_REUSE_DIR: reuseDir, BH_WORKER_MAX_PRICE_PER_1M: '4', BH_WORKER_REASONING_EFFORT: 'low', BH_WORKER_DISABLE_OPTIONAL_REASONING: '0', BH_WORKER_FREE_ROUTER: '1' };
  for (const key of ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_API_BASE', 'CODEX_API_KEY']) delete environment[key];
  const command = async (name, file, args, cwd = work, timeout = 600_000, env = environment) => {
    const begin = Date.now();
    try {
      const { stdout, stderr } = await runStep(file, args, { cwd, env, timeout, killSignal: 'SIGTERM', maxBuffer: 32_000_000 });
      await writeFile(join(reports, `${name.replace(/[^a-z0-9-]/gi, '-')}.log`), redact(stdout + stderr));
      report.steps.push({ name, ok: true, duration_ms: Date.now() - begin, started_at: new Date(begin).toISOString(), finished_at: new Date().toISOString() });
      console.log(`OK ${name}`);
      return stdout.trimEnd();
    } catch (error) {
      // D249.1: on a timeout the child is SIGTERMed and its *stderr* is all that is recorded, so a run
      // killed on the clock was reported by its last non-fatal line — for two days pipeline-streak.json
      // blamed a retained benchmark for a step that had simply run out of time. Every reader of this
      // field takes the tail (`slice(-1800)`, `slice(-3000)`), so the timeout is stated last, where a
      // tail cannot cut it off.
      const detail = redact([error.stdout, error.stderr, error.message,
        error.timedOut ? `TIMEOUT: ${name} was killed after ${Date.now() - begin} ms against its ${timeout} ms limit; the lines above are its output at that moment, not the reason it failed.` : '',
        !error.timedOut && error.signal ? `${name} terminated by ${error.signal}` : '',
      ].filter(Boolean).join('\n'));
      await writeFile(join(reports, `${name.replace(/[^a-z0-9-]/gi, '-')}.log`), detail);
      report.steps.push({ name, ok: false, duration_ms: Date.now() - begin, started_at: new Date(begin).toISOString(), finished_at: new Date().toISOString(), error: detail.slice(-3000) });
      throw new Error(`${name} FAILED: ${detail.slice(-1800)}`);
    }
  };
  // Hooks reuse the explicit gate result, but a hook that must re-run a stage needs the gate's timeout.
  const git = (name, args, cwd = repo) => command(name, 'git', args, cwd, ['commit-data', 'push-data'].includes(name) ? GATE_TIMEOUT_MS : 120_000);
  // CR-66.4: build, tests, typecheck, prerender and the gate must not write into this run's production
  // evidence (tests used to append /fixture/ captures to sources/live-manifest.jsonl).
  const isolatedEnvironment = isolatedStepEnvironment(environment);
  const status = async (name, cwd) => parseStatusPorcelain(await git(name, ['status', '--porcelain=v1', '--untracked-files=all'], cwd));
  console.log(`Benchmark Heaven daily ${started}: ${runDir}${dryRun ? ' (dry run)' : ''}${full ? '' : ` (scope ${scope})`}`);
  try {
    // The primary checkout belongs to the interactive/UX writer. Publication is based on
    // origin/main and happens entirely from the disposable staging clone, so local edits can
    // neither enter the candidate nor block a refresh. A concurrent remote update is still
    // rejected by Git's ordinary non-fast-forward push check.
    const dirty = await status('primary-status', repo);
    report.primary_checkout = { dirty_paths: dirty.map((entry) => entry.path), ignored_for_publication: !dryRun };
    await git('fetch-main', ['fetch', 'origin', 'main']);
    const base = await git('base', ['rev-parse', 'origin/main']);
    report.base = base;
    // D217 (recurring; twice in five days): the github.com credential helper in ~/.gitconfig has vanished
    // under this account more than once, and a `git fetch` of a public repo succeeds without it — so the
    // first thing that notices is the push, after a ~73-minute collection, and the whole day's work is lost
    // to a message about a username. A no-op `--dry-run` push does authenticate, so the credential is proved
    // here, in a second, before anything is collected. `GIT_TERMINAL_PROMPT=0` keeps it from ever waiting on
    // a terminal that is not there. A dry run publishes nothing, so there it is a warning, not a failure.
    try {
      await command('push-credential', 'git', ['push', '--dry-run', 'origin', `${base}:refs/heads/main`], repo, 120_000,
        { ...environment, GIT_TERMINAL_PROMPT: '0' });
    } catch (error) {
      const reason = `push-credential: the daily cannot authenticate to GitHub, so a publishing run would lose its work at the push. Check credential.https://github.com.helper in ~/.gitconfig (see /opt/mmc-daily/README.md). ${error.message.slice(-400)}`;
      if (!dryRun) throw new Error(reason);
      report.warnings = report.warnings || [];
      report.warnings.push(reason);
    }
    await command('clone', 'git', ['clone', '--no-hardlinks', repo, work], repo, 120_000);
    await git('detach-stage', ['checkout', '--detach', base], work);
    const overlayHashes = new Map();
    if (dryRun) {
      for (const entry of dirty) {
        const target = resolve(work, entry.path);
        if (!target.startsWith(work + sep)) throw new Error('Unsafe dry-run overlay path');
        if (entry.code.includes('D')) { await rm(target, { recursive: true, force: true }); overlayHashes.set(entry.path, null); continue; }
        await mkdir(dirname(target), { recursive: true });
        await cp(join(repo, entry.path), target, { recursive: true });
        if ((await stat(target)).isFile()) overlayHashes.set(entry.path, hash(await readFile(target)));
      }
      await linkDryRunDependencies(repo, work);
    } else await command('npm-ci', 'npm', ['ci', '--no-audit', '--no-fund'], work, 900_000);
    before = await readJSON(join(work, 'data/dataset.json'));
    await writeJSONAtomic(join(reports, 'dataset-before.json'), before);
    await cp(join(work, 'data/raw'), join(runDir, 'before/raw'), { recursive: true });
    const legacy = hash(await readFile(join(work, 'data/raw/aa-coding-agents.json')));
    // CR-545: superseded Coding Agent versions (v1.5) are frozen like v1.4; nothing in the run may rewrite them.
    const frozenCoding = await Promise.all(FROZEN_CODING_AGENT_FILES.map(async (file) => [file, hash(await readFile(join(work, 'data/raw', file)))]));
    // CR-634: the frozen AA Intelligence Index v4.x snapshot (and its token efficiency) feeds the v4→v5 estimates and
    // the frozen Coding/Math Index; nothing in the run may rewrite it.
    const frozenAaV4 = await Promise.all(AA_INDEX_V4_FROZEN_FILES.map(async (file) => [file, hash(await readFile(join(work, 'data/raw', file)))]));
    // Preserve independent source receipts even if worker selection or a core collector/review fails.
    // This phase uses the existing robots/rate-limited capturers and cannot update scores.
    if (full) await command('capture-benchmarks', process.execPath, ['ops/daily/phase-step.mjs', 'capture', runDir], work, 3_900_000);
    // Workers only review benchmark sources; a prices run has none to review (the publish gate checks the offers).
    if (full) {
      const catalog = JSON.parse(await command('worker-catalog', process.execPath, ['ops/rebuild-2026-09/bin/pick-worker-models.mjs', '--json']));
      report.workers = selectProducerCritic(catalog);
      await writeJSONAtomic(join(reports, 'worker-catalog.json'), catalog);
      await writeJSONAtomic(join(reports, 'workers.json'), report.workers);
    }
    for (const source of full ? ['aa', 'da', 'or'] : ['or-prices']) {
      const step = `fetch-${source.replace('-prices', '')}`;
      try {
        await command(step, process.execPath, ['scripts/fetch-live.mjs', source], work, 1_800_000);
      } catch (error) {
        // D255: the one DesignArena failure that is not a decision the collector is allowed to make.
        // Its sidecar is written only by the code path that found the board contradicting the source's
        // own registry; the board snapshot is untouched, so withholding it keeps the last verified
        // board with its own date and lets every other contract publish. Any other failure — a
        // corroborated withdrawal, a malformed response, an HTTP or access change — still fails the
        // run closed, as does this one for any source other than DesignArena.
        // CR-629: a new AA Intelligence Index major version keeps the published AA snapshot (see readAaIndexVersionChange).
        const aaIndex = source === 'aa' ? await readAaIndexVersionChange({ runDir, work, error }) : null;
        if (aaIndex) {
          for (const key of ['artificialanalysis', 'aa_efficiency']) report.retained_sources.push({ source: key, step, reason: aaIndex.reason, page_version: aaIndex.page_version, retained_collected_at: key === 'artificialanalysis' ? aaIndex.retained_collected_at : aaIndex.efficiency_collected_at });
          report.warnings = report.warnings || [];
          report.warnings.push(`${step} withheld: ${aaIndex.reason}`);
          console.warn(`WARN ${step}: AA states Intelligence Index v${aaIndex.page_version}; keeping the published v${aaIndex.pinned_version} snapshot (${aaIndex.retained_collected_at ?? 'unknown date'})`);
          continue;
        }
        const aaRetired = source === 'aa' ? await readAaLegacyApiRetired({ runDir, work, error, runStart: started }) : null;
        if (aaRetired) {
          for (const key of ['artificialanalysis', 'aa_efficiency']) report.retained_sources.push({ source: key, step, reason: aaRetired.reason, retained_collected_at: key === 'artificialanalysis' ? aaRetired.retained_collected_at : aaRetired.efficiency_collected_at });
          report.warnings = report.warnings || [];
          report.warnings.push(`${step} withheld: ${aaRetired.reason}`);
          console.warn(`WARN ${step}: AA legacy Data API answers 410; keeping the published AA snapshot (${aaRetired.retained_collected_at ?? 'unknown date'})`);
          continue;
        }
        const retained = source === 'da' ? await readDesignArenaInconsistency({ sourcesDir: join(runDir, 'sources'), runDir, work, error }) : null;
        if (!retained) throw error;
        report.retained_sources.push({ source: 'designarena', step, reason: retained.reason, determination: retained.record.determination, sidecar: retained.file });
        report.warnings = report.warnings || [];
        report.warnings.push(`${step} withheld: ${retained.reason}`);
        console.warn(`WARN ${step}: keeping the previously published board (${retained.record.retained_collected_at ?? 'unknown date'})`);
      }
    }
    // CR-66.1: bounded OpenRouter withdrawals publish; the run report names every one with its date.
    report.openrouter_withdrawals = (await readJSON(join(work, 'data/raw/openrouter.json'))).withdrawal_run ?? null;
    if (full) {
      try {
        await command(`fetch-coding-v${CODING_AGENT_VERSION}`, process.execPath, ['scripts/fetch-aa-coding-agents.mjs']);
      } catch (error) {
        const changed = await readCodingAgentVersionChange({ runDir, work, error });
        const shrank = changed ? null : await readCodingAgentRosterShrink({ runDir, work, error, runStart: started });
        if (!changed && !shrank) throw error;
        if (shrank) {
          report.retained_sources.push({ source: CODING_AGENT_SOURCE_KEY, step: `fetch-coding-v${CODING_AGENT_VERSION}`, reason: shrank.reason, removed: shrank.removed, retained_collected_at: shrank.retained_collected_at });
          report.warnings = report.warnings || [];
          report.warnings.push(`fetch-coding-v${CODING_AGENT_VERSION} withheld: ${shrank.reason}`);
          console.warn(`WARN fetch-coding-v${CODING_AGENT_VERSION}: AA board lost ${shrank.removed.length} published row(s); keeping the published snapshot (${shrank.retained_collected_at})`);
        } else {
          report.retained_sources.push({ source: CODING_AGENT_SOURCE_KEY, step: `fetch-coding-v${CODING_AGENT_VERSION}`, reason: changed.reason, page_version: changed.page_version, retained_collected_at: changed.retained_collected_at });
          report.warnings = report.warnings || [];
          report.warnings.push(`fetch-coding-v${CODING_AGENT_VERSION} withheld: ${changed.reason}`);
          console.warn(`WARN fetch-coding-v${CODING_AGENT_VERSION}: AA states v${changed.page_version}; keeping the published v${changed.pinned_version} snapshot (${changed.retained_collected_at ?? 'unknown date'})`);
        }
      }
      // Epoch is an independently dated attachment. Its collector writes atomically, so any network,
      // HTTP, layout or validation failure leaves the last verified snapshot byte-for-byte intact.
      // Keep publishing the other sources, but name the retained source in this run's report.
      try {
        await command('fetch-epoch-eci', process.execPath, ['scripts/fetch-epoch-eci.mjs']);
      } catch (error) {
        const reason = error.message.slice(0, 300);
        report.retained_sources.push({ source: 'epoch_eci', step: 'fetch-epoch-eci', reason });
        report.warnings = report.warnings || [];
        report.warnings.push(`fetch-epoch-eci skipped: ${reason}`);
        console.warn('WARN fetch-epoch-eci: keeping the previous snapshot');
      }
      // CR-35.5: rebuild the Epoch hub-provenance sidecar from the newest captured metadata CSV
      // (non-fatal — provenance only, never blocks publication).
      try {
        await command('build-epoch-provenance', process.execPath, ['scripts/build-epoch-provenance.mjs']);
      } catch (error) {
        report.warnings = report.warnings || [];
        report.warnings.push(`build-epoch-provenance skipped: ${error.message.slice(0, 300)}`);
        console.warn(`WARN build-epoch-provenance: keeping the previous snapshot`);
      }
    }
    // R4.10: refresh the OpenRouter provider data-policy table daily. Deliberately
    // non-fatal: it drives one filter, and the collector hard-fails on any layout change
    // it cannot verify against the page's own counts. Aborting the whole price and
    // benchmark publication because a secondary table moved would be the worse outcome —
    // the previous snapshot stays in place and its date is visible in `sources`.
    try {
      await command('fetch-data-policy', process.execPath, ['scripts/fetch-openrouter-data-policy.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-data-policy skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-data-policy: keeping the previous snapshot`);
    }
    if (full) {
      // CR-34.1: OpenRouter Benchmarks API (raw capture; non-fatal — a key or terms change must
      // never block the price/benchmark publication; the previous snapshot stays).
      try {
        await command('fetch-openrouter-benchmarks', process.execPath, ['scripts/fetch-openrouter-benchmarks.mjs']);
      } catch (error) {
        report.warnings = report.warnings || [];
        report.warnings.push(`fetch-openrouter-benchmarks skipped: ${error.message.slice(0, 300)}`);
        console.warn(`WARN fetch-openrouter-benchmarks: keeping the previous snapshot`);
      }
      // CR-37.2's Lumina Bench ledger step is retired (7 Oct 2026, bh-daily-collectors-fix): Lumina became its own
      // voxel/3D/gamedev index, and the ledger manifest (404 since 23 Sep) and the /data page that announced the
      // pause (404 by 7 Oct) are both gone, with no successor in its sitemap. The last ledger stays committed as a
      // dated discovery record (data/raw/lumina-ledger.json availability.state = retired_by_source).
    }
    // R9.1: provider-meta is hand-curated; its date comes from a cross-check of `country` against the table
    // just fetched (dated by that table). New disagreements exit non-zero → a warning, curated values stay.
    try {
      await command('check-provider-meta', process.execPath, ['scripts/check-provider-meta.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`check-provider-meta: ${error.message.slice(0, 300)}`);
      console.warn(`WARN check-provider-meta: see the step log`);
    }
    // R9.1: curated provider catalogs get executable collectors one by one. Non-fatal for the
    // same reason as the data policy: the collector fails closed and the old date stays visible.
    try {
      await command('fetch-chutes-catalog', process.execPath, ['scripts/fetch-chutes-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-chutes-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-chutes-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-nebius-catalog', process.execPath, ['scripts/fetch-nebius-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-nebius-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-nebius-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-mistral-catalog', process.execPath, ['scripts/fetch-mistral-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-mistral-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-mistral-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-scaleway-catalog', process.execPath, ['scripts/fetch-scaleway-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-scaleway-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-scaleway-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-tensorx-catalog', process.execPath, ['scripts/fetch-tensorx-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-tensorx-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-tensorx-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-t-systems-catalog', process.execPath, ['scripts/fetch-t-systems-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-t-systems-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-t-systems-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-trustedtokens-catalog', process.execPath, ['scripts/fetch-trustedtokens-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-trustedtokens-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-trustedtokens-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-ovhcloud-catalog', process.execPath, ['scripts/fetch-ovhcloud-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-ovhcloud-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-ovhcloud-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-ionos-catalog', process.execPath, ['scripts/fetch-ionos-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-ionos-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-ionos-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-stackit-catalog', process.execPath, ['scripts/fetch-stackit-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-stackit-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-stackit-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-inceptron-catalog', process.execPath, ['scripts/fetch-inceptron-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-inceptron-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-inceptron-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-azure-foundry-catalog', process.execPath, ['scripts/fetch-azure-foundry-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-azure-foundry-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-azure-foundry-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-aws-bedrock-catalog', process.execPath, ['scripts/fetch-aws-bedrock-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-aws-bedrock-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-aws-bedrock-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-google-vertex-catalog', process.execPath, ['scripts/fetch-google-vertex-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-google-vertex-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-google-vertex-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-claude-api-catalog', process.execPath, ['scripts/fetch-claude-api-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-claude-api-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-claude-api-catalog: keeping the previous snapshot`);
    }
    try {
      await command('fetch-github-copilot-catalog', process.execPath, ['scripts/fetch-github-copilot-catalog.mjs']);
    } catch (error) {
      report.warnings = report.warnings || [];
      report.warnings.push(`fetch-github-copilot-catalog skipped: ${error.message.slice(0, 300)}`);
      console.warn(`WARN fetch-github-copilot-catalog: keeping the previous snapshot`);
    }
    // 17 Sep: 100 min, not 60. Normal runs take 9–18 min; with a slow paid producer and the only eligible
    // different-family critic timing out (dry run 17 Sep 01:21, killed at 60 min in the last of 7 contracts), the
    // bounded retries need longer. The 3 h run cap still holds; CR-66.3 (free worker chain) is the real fix.
    if (full) {
      await command('review-live', process.execPath, ['ops/daily/phase-step.mjs', 'live', runDir], work, 6_000_000);
      // Same reason, same bound: on 17 Sep each paid producer call took 2–5 min (1 min on 16 Sep) and this step ran past 45 min.
      // 140 min (was 100): the free max-effort critic needs 100–270 s per review; the 06:07 run of 17 Sep was killed at
      // 100 min. Live review (~25 min) + this + build/gate/publish (~5 min) still fits gated-run's 3 h limit.
      // D249: the number lives in step-budget.mjs, because the step now derives its own soft
      // deadline from it. Two hardcoded copies of one timeout is the bug that killed the
      // 2026-09-24 self-heal chain (see coordination/self-heal.sh); this one is imported.
      await command('refresh-benchmarks', process.execPath, ['ops/daily/phase-step.mjs', 'benchmarks', runDir], work, BENCHMARK_STEP_TIMEOUT_MS);
    }
    if (hash(await readFile(join(work, 'data/raw/aa-coding-agents.json'))) !== legacy) throw new Error('Legacy Coding Agent v1.4 changed: refusing publication');
    for (const [file, sha] of frozenCoding) if (hash(await readFile(join(work, 'data/raw', file))) !== sha) throw new Error(`Frozen Coding Agent snapshot ${file} changed: refusing publication`);
    for (const [file, sha] of frozenAaV4) if (hash(await readFile(join(work, 'data/raw', file))) !== sha) throw new Error(`Frozen AA v4.x snapshot ${file} changed: refusing publication`);
    // Benchmark evidence validation and category scoring can exceed the default V8 heap on Sandy.
    const datasetHeapMiB = 3072;
    const datasetNodeArgs = getHeapStatistics().heap_size_limit < datasetHeapMiB * 1024 ** 2
      ? [`--max-old-space-size=${datasetHeapMiB}`] : [];
    await command('build-dataset', process.execPath, [...datasetNodeArgs, 'scripts/build-dataset.mjs']);
    // CR-592: 30 min for build and test. The suite needed 868 s of the 900 s cap on a quiet
    // 27 Oct run; on 28 Oct two publishes died at the cap under ordinary shared-host load —
    // build 1099/1200 s, test killed twice at 900 s with zero failing tests, so every daily
    // publication had become a coin flip against the wall-clock. The 3 h run cap still bounds a
    // genuinely hung step.
    // CR-636 (31 Oct 2026): the build takes 25-26 min on Sandy (05:17, 08:37) and hit the 30 min cap on a loaded host (10:01).
    await command('npm-build', 'npm', ['run', 'build'], work, 3_600_000, isolatedEnvironment);
    // CR-631 (31 Oct 2026): the suite sums ~97 test-minutes (JevBench release-history and board tests take 2-7 min each)
    // and ran into the 30 min cap at concurrency 4 on a loaded Sandy; the cap is a hang guard, not a speed target.
    // CR-777 (self-heal 2026-11-18): on a large host (LeChonk) the suite runs at the merge-queue gate lane's concurrency 12
    // (decision bh-gates-lane-test-concurrency-39197): at 4 it outgrew this cap with zero failing tests. The cap is unchanged.
    const testScript = JSON.parse(await readFile(join(work, 'package.json'), 'utf8')).scripts?.test;
    const testCommand = dailyTestCommand(testScript);
    report.npm_test_concurrency = testCommand.concurrency;
    await command('npm-test', testCommand.file, testCommand.args, work, NPM_TEST_TIMEOUT_MS, isolatedEnvironment);
    await command('typecheck', 'npx', ['tsc', '--noEmit', '-p', '.'], work, 600_000, isolatedEnvironment);
    await command('prerender', process.execPath, ['--test', 'test/production/prerender.mjs'], work, 600_000, isolatedEnvironment);
    after = await readJSON(join(work, 'data/dataset.json'));
    // CR-67.2: a withheld live contract (prior snapshot kept) is named in the report and keeps its published date.
    const live = await readJSON(join(reports, 'live-step-result.json')).catch(() => null);
    report.retained_contracts = live?.gauntlet?.retained_contracts ?? [];
    report.deterministic_fallback_contracts = live?.gauntlet?.deterministic_fallback_contracts ?? [];
    // Decision #10945: every different-family second opinion on a live contract, rescued or not.
    report.second_opinions = live?.gauntlet?.second_opinions ?? [];
    report.unverified_providers = (after.providers ?? []).filter((p) => p.metadata_unverified).map((p) => p.provider);
    // Plain notices for the daily digest (gate.mjs finalize appends them): what published in a degraded but honest way.
    report.notices = [
      ...report.unverified_providers.map((p) => `New provider "${p}" published without verified metadata (not in EU/non-US filters) — add it to data/raw/provider-meta.json`),
      ...report.retained_contracts.map((r) => `${r.dataset}: today's capture withheld after a review dispute; previous snapshot kept with its date`),
      ...report.deterministic_fallback_contracts.map((r) => `${r.dataset}: reviewer models gave no usable answer; accepted on the full-row source verification`),
      ...report.second_opinions.map((r) => `${r.dataset}: only producer ${r.first_producer} flagged it under a clean critic pass; second opinion ${r.second_producer ?? 'unavailable'} → ${r.outcome}`),
    ];
    const retainedSources = [...report.retained_contracts.map((r) => r.source), ...report.retained_sources.map((r) => r.source)];
    const stale = sourceFreshnessErrors({ scope: report.scope, day, before, after, retained: retainedSources }); // `scope` is the commit scope below
    if (stale.length) throw new Error(stale.join('; '));
    top5 = JSON.parse(await command('top5', process.execPath, ['scripts/top5.mjs', '5']));
    await writeJSONAtomic(join(reports, 'dataset-after.json'), after);
    const changed = [];
    for (const entry of await status('stage-status', work)) {
      if (dryRun && overlayHashes.has(entry.path) && !entry.path.startsWith('data/')) {
        const current = await readFile(join(work, entry.path)).then(hash).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
        if (current === overlayHashes.get(entry.path)) continue;
      }
      changed.push(entry.path);
    }
    const extra = await readJSON(join(reports, 'commit-paths.json')).catch((e) => { if (e.code === 'ENOENT') return {}; throw e; });
    const scope = assessCommitScope(changed, extra.extra_allowed || []);
    if (!scope.ok) throw new Error(`Daily commit scope rejected: ${scope.rejected.join(', ')}`);
    const outsidePrices = full ? [] : pricesScopeViolations(scope.allowed);
    if (outsidePrices.length) throw new Error(`Prices-only run changed benchmark or efficiency sources: ${outsidePrices.slice(0, 10).join(', ')}`);
    report.changed_paths = scope.allowed;
    if (!dryRun && scope.allowed.length) {
      assertDailyAaPublicationAllowed(after);
      await git('stage-data', ['add', '--', ...scope.allowed], work);
      const userName = await git('git-name', ['config', 'user.name']);
      const userEmail = await git('git-email', ['config', 'user.email']);
      // CR-66.2: the publish gate runs explicitly around commit and push; only a PASS bound to this
      // commit's dataset publishes. The git hooks stay as a second line (and reuse this result).
      const gated = await gatedPublish({
        home, work, runDir, env: isolatedEnvironment,
        commit: async () => {
          await git('commit-data', ['-c', `user.name=${userName}`, '-c', `user.email=${userEmail}`, 'commit', '-m', full ? `Refresh Benchmark Heaven data ${day}\n\nSource-backed daily gauntlet and build/tests/typecheck passed.\n\n${COMMIT_TRAILER}` : `Refresh Benchmark Heaven prices ${day}\n\nPrices-only run: OpenRouter and provider catalogs; benchmark and efficiency sources unchanged. Build/tests/typecheck and the publish gate passed.\n\n${COMMIT_TRAILER}`], work);
          return git('candidate-commit', ['rev-parse', 'HEAD'], work);
        },
        push: async (_sha, datasetSha256) => {
          const remoteUrl = await git('remote-url', ['remote', 'get-url', 'origin']);
          // The staging commit descends from the fetched origin/main base. If a concurrent writer
          // (e.g. the UX workstream) pushed to origin/main first, withPushRetry reconciles it —
          // but only ever pushes the exact bytes the gate already verified (datasetSha256 below).
          return withPushRetry({ git, remoteUrl, work, verifyDatasetSha256: datasetSha256,
            beforePush: () => assertDailyAaPublicationAllowed(after) });
        },
      });
      report.gate = { ...gated.gate, verdict: gated.gate.verdict ? { verdict: gated.gate.verdict.verdict, dataset_sha256: gated.gate.verdict.dataset_sha256, commit: gated.gate.verdict.commit ?? null, reasons: (gated.gate.verdict.reasons || []).slice(0, 5), decided_at: gated.gate.verdict.decided_at ?? null } : null };
      for (const stage of gated.gate.stages) report.steps.push({ name: `gate-${stage.stage}`, ok: stage.ok, duration_ms: stage.duration_ms, ...(stage.ok ? {} : { error: redact(stage.log) }) });
      if (!gated.published) throw new Error(gated.error);
      const sha = gated.commit;
      report.published = true; report.commit = sha;
      // CR-636: a Coolify webhook build of the site takes ~19 min (31 Oct: 02:37->02:56, 07:57->08:16, 12:30->12:4x); the
      // 10 min wait failed a run whose data then went live as gated. Wait up to 30 min.
      const deadline = Date.now() + 1_800_000;
      let last = '';
      const pending = new Set(['benchmarkheaven.com', 'model-market-comparison.app.mintapis.com']);
      while (pending.size && Date.now() < deadline) {
        for (const host of pending) {
          try {
            const response = await fetch(`https://${host}/api/dataset?t=${Date.now()}`, { signal: AbortSignal.timeout(20_000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const published = await response.json();
            if (matchesPublishedSnapshot(published, after)) pending.delete(host);
            else last = `${host}: snapshot mismatch`;
          } catch (error) { last = error.message; }
        }
        if (pending.size) await new Promise((done) => setTimeout(done, 20_000));
      }
      if (pending.size) throw new Error(`Webhook deploy verification failed (${last}); no duplicate deployment queued`);
      report.live_verified = true;
    }
    report.exit_code = 0;
  } catch (error) { report.error = redact(error.message); console.error(`DAILY FAILED: ${report.error}`); }
  report.finished_at = new Date().toISOString();
  const workerFiles = await readdir(join(runDir, 'workers')).catch((e) => { if (e.code === 'ENOENT') return []; throw e; });
  const calls = [];
  for (const file of workerFiles.filter((f) => /^worker(?:-failure)?-.*\.json$/.test(f))) {
    const receipt = await readJSON(join(runDir, 'workers', file));
    calls.push({ receipt: file, role: receipt.mode, actual_model: receipt.actual_model ?? null,
      requested_model: receipt.requested_model, status: receipt.status ?? 'complete',
      returned_cost_usd: Number.isFinite(receipt.usage?.cost) ? receipt.usage.cost : null, reasoning: receipt.reasoning });
  }
  report.worker_calls = { calls, returned_cost_usd: calls.reduce((sum, r) => sum + (r.returned_cost_usd ?? 0), 0),
    calls_without_returned_cost: calls.filter((r) => r.returned_cost_usd === null).length,
    note: 'Sum of returned charges only, including charged failed completions where reported. Missing charges and owner subscription usage are not estimated.' };
  await writeJSONAtomic(join(reports, 'worker-calls.json'), report.worker_calls);
  if (after) report.dataset_sha256 = hash(await readFile(join(work, 'data/dataset.json')));
  try { report.storage = await compactPublishedRun({ runDir, published: report.published, liveVerified: report.live_verified, dryRun }); }
  catch (error) { report.storage = { applied: false, error: redact(error.message) }; console.error(`DAILY STORAGE CLEANUP FAILED: ${report.storage.error}`); }
  // D194: the staging trees of failed and dry runs are kept for investigation, but not forever —
  // unbounded, they filled the disk to 91 % and the watchdog then refused every agent's build.
  // A dry run never deletes another run's evidence.
  try { report.run_retention = dryRun ? { applied: false, reason: 'dry-run' } : await pruneStaleRuns({ home }); }
  catch (error) { report.run_retention = { applied: false, error: redact(error.message) }; console.error(`DAILY RUN RETENTION FAILED: ${report.run_retention.error}`); }
  // CR-66.9: name secondary sources whose last good data is 3+ days old.
  try {
    const statePath = join(home, 'state', 'collector-health.json');
    const previous = await readJSON(statePath).catch(() => ({ collectors: {} }));
    const health = updateCollectorHealth(previous, report.steps, day);
    if (!dryRun) await writeJSONAtomic(statePath, health);
    const benchmarks = await readJSON(join(reports, 'source-health.json')).catch(() => null);
    report.stale_sources = staleSources({ collectors: health.collectors, benchmarks, day });
    // bh-daily-collectors-fix (7 Oct 2026): a collector failing 3+ days is one line in the publish digest
    // (gate.mjs finalize appends report.notices); from 7 days the notify pass below raises one card.
    report.notices = [...(report.notices ?? []), ...staleCollectorDigestLines(report.stale_sources)];
    // D204: reviewed-but-unpublished score rows. They are not a stale *source* — no source is failing —
    // so nothing above counts them, and 72 of them passed unseen on 2026-09-25.
    report.quarantined_scores = benchmarks?.quarantine?.batches ? benchmarks.quarantine : null;
    // F-209 / D225: an arm the collector quarantined — one board published a protocol revision the
    // registry has not reviewed, so that arm published nothing and every other source published
    // normally. It is named on every run it stays quarantined, and the notify pass below raises a
    // human todo on the third consecutive one.
    report.quarantined_arms = benchmarks?.quarantined_arms?.length ? benchmarks.quarantined_arms : null;
    // D252: arms that retained because no worker could be selected — the review never ran. Not a stale
    // source (26 of the 28 on 2026-09-28 11:23 had been good that morning) and not a quarantine, so
    // nothing above sees it, and that run reported itself green after reviewing essentially nothing.
    report.review_capacity = benchmarks?.review_capacity?.arms ? benchmarks.review_capacity : null;
  } catch (error) { report.stale_sources = null; console.error(`SOURCE HEALTH FAILED: ${redact(error.message)}`); }
  const summary = [
    `STATUS: ${report.exit_code === 0 ? 'ok' : 'problem'}`,
    `Benchmark Heaven ${day}${full ? '' : ' — nur Preise (OpenRouter, Anbieterkataloge)'}${dryRun ? ' — vollstaendiger Testlauf ohne Push/Telegram' : ''}`,
    `Lauf: ${runDir}`,
    report.workers ? `Erste Auswahl: ${report.workers.producer.id}; Kritiker: ${report.workers.critic.id}` : full ? 'Worker-Auswahl nicht abgeschlossen.' : 'Keine Worker (Preislauf).',
    `Modelle mit Abschluss: ${[...new Set(calls.filter((r) => r.status === 'complete').map((r) => r.actual_model))].filter(Boolean).join(', ') || 'keine'}; gemeldete Kosten: $${report.worker_calls.returned_cost_usd.toFixed(4)} (${report.worker_calls.calls_without_returned_cost} Aufrufe ohne Kostenangabe).`,
    `Schritte: ${report.steps.filter((s) => s.ok).length} erfolgreich; ${report.steps.filter((s) => !s.ok).length} fehlgeschlagen.`,
    `Publikation: ${report.published ? report.commit : dryRun ? 'Testlauf' : 'keine'}; Live-Pruefung: ${report.live_verified ? 'OK' : 'nicht erfolgt'}.`,
    ...(() => {
      const w = report.openrouter_withdrawals;
      if (!w) return [];
      const lines = [...w.withdrawn_models.map((m) => m.id), ...w.withdrawn_endpoints.map((e) => `${e.model_id} ${e.identity}`)];
      const back = [...w.restored_models.map((m) => m.id), ...w.restored_endpoints.map((e) => `${e.model_id} ${e.identity}`)];
      return [
        ...(lines.length ? [`OpenRouter zurueckgezogen (${w.date}): ${lines.length} — ${lines.slice(0, 20).join('; ')}${lines.length > 20 ? ' …' : ''}`] : []),
        ...(back.length ? [`OpenRouter wieder da: ${back.join('; ')}`] : []),
      ];
    })(),
    ...(report.retained_contracts?.length ? [`Zurueckgehalten (Quelle strittig, alter Stand bleibt): ${report.retained_contracts.map((r) => `${r.dataset} (${r.restored.map((f) => `${f.file} vom ${String(f.retained_collected_at).slice(0, 10)}`).join(', ')}; ${String(r.reasons?.[0] ?? '').slice(0, 200)})`).join('; ')}`] : []),
    ...(report.retained_sources?.length ? [`Veraltete externe Quelle (alter gepruefter Stand bleibt): ${report.retained_sources.map((r) => `${r.source}: ${r.reason.split('\n').filter(Boolean).at(-1).slice(0, 300)}`).join('; ')}`] : []),
    ...(report.deterministic_fallback_contracts?.length ? [`Ohne Modellpruefung (Pruefer-Antwort unbrauchbar, deterministische Vollpruefung gilt): ${report.deterministic_fallback_contracts.map((r) => r.dataset).join(', ')}`] : []),
    ...(report.unverified_providers?.length ? [`Neue Anbieter ohne gepruefte Metadaten (nicht in EU-/Nicht-US-Filtern): ${report.unverified_providers.join(', ')}`] : []),
    // Iteration 134: the reason belongs in the receipt. fetch-mistral-catalog sat here for four days
    // as a name and a date while the state file held "Mistral pricing: no priced chat models" — the
    // sentence that names the cause and would have been acted on the first morning.
    ...(report.stale_sources?.length ? [`Veraltete Quellen (>= 3 Tage): ${report.stale_sources.length} — ${report.stale_sources.map((x) => `${x.id} (zuletzt gut: ${x.last_ok ?? 'nie'}${x.stale_days == null ? '' : `, seit ${x.stale_days} Tagen`}): ${x.reason ?? 'Grund nicht aufgezeichnet'}`).join('; ')}`] : []),
    ...(report.quarantined_arms?.length ? [`Arm stillgelegt (Quellprotokoll ungeprueft, alter Stand bleibt, alle anderen Quellen veroeffentlicht): ${report.quarantined_arms.map((a) => `${a.id} (${a.consecutive_quarantined_runs}. Lauf in Folge, seit ${String(a.quarantined_since ?? '').slice(0, 10) || 'unbekannt'}): ungeprueft ${(a.unreviewed_protocols ?? []).join(', ')}; geprueft ${(a.reviewed_protocols ?? []).join(', ') || 'keine Liste'}${a.escalate ? '; ESKALATION: Aufgabe fuer Florian gemeldet' : ''}`).join('; ')}`] : []),
    ...(report.review_capacity ? [`Ohne Pruefer zurueckgehalten (kein Worker waehlbar, alter Stand bleibt): ${report.review_capacity.arms} Arm(e), davon ${report.review_capacity.reviewless} in jeder Runde; ${report.review_capacity.rounds_lost} Runde(n) endeten vor dem ersten Modellaufruf — ${report.review_capacity.sources.slice(0, 20).join(', ')}${report.review_capacity.sources.length > 20 ? ' …' : ''}`] : []),
    ...(report.quarantined_scores ? [`Zurueckgehaltene Score-Zeilen (geprueft, nicht veroeffentlicht): ${report.quarantined_scores.rows} in ${report.quarantined_scores.batches} Batch(es)${report.quarantined_scores.unknown_batches?.length ? `; Anzahl unbekannt fuer ${report.quarantined_scores.unknown_batches.join(', ')}` : ''}`] : []),
    report.error ? `FEHLER: ${report.error.split('\n').filter(Boolean).at(-1).slice(0, 800)}` : 'Build, Tests, Typpruefung und Quellpruefung erfolgreich.',
  ].join('\n') + '\n';
  await writeFile(join(home, 'last-summary.txt'), summary);
  await writeFile(join(reports, 'summary.txt'), summary);
  // CR-73.1: every run profiles itself — stage and worker timing next to the report that
  // produced it, so a change to the pipeline can be compared against the run before it.
  try {
    const timing = await profileRunDir(runDir, report);
    await writeJSONAtomic(join(reports, 'profile.json'), timing);
    report.profile = { wall_min: timing.run.wall_min, worker_calls: timing.workers.calls, worker_min: timing.workers.serial_min,
      worker_share_of_wall: timing.workers.share_of_wall, worker_concurrency: timing.workers.concurrency, configured_concurrency: dailyConcurrency(),
      failed_worker_min: timing.workers.failed_min, top_stages: timing.critical_path.slice(0, 5) };
  } catch (error) { report.profile = { error: redact(String(error.message)) }; }
  // CR-73.2: every reuse is visible in the run report with its provenance, so a reader can tell a
  // fresh review from a reused decision without opening a step result.
  try {
    const liveStep = await readJSON(join(reports, 'live-step-result.json')).catch(() => null);
    const benchStep = await readJSON(join(reports, 'benchmarks-step-result.json')).catch(() => null);
    const units = [...(liveStep?.gauntlet?.reused_contracts ?? []).map((r) => ({ kind: 'live-contract', id: r.dataset, ...r })),
      ...(benchStep?.reused_units ?? []).map((r) => ({ kind: 'vendor-source', id: r.url, ...r }))];
    report.reuse = { dir: reuseDir, enabled: liveStep?.gauntlet?.reuse?.enabled ?? benchStep?.reuse?.enabled ?? false,
      live_contracts: liveStep?.gauntlet?.reuse ?? null, benchmarks: benchStep?.reuse ?? null,
      reused_units: units.map((u) => ({ kind: u.kind, id: u.id, fingerprint: u.fingerprint, accepted_run_id: u.accepted_run_id, accepted_at: u.accepted_at, captures: u.captures })) };
  } catch (error) { report.reuse = { error: redact(String(error.message)) }; }
  // N132: the npm-test duration is recorded on every run that reached the step (also a killed one) and judged against its
  // cap by the notify pass; a failed run hands over its failing step and error for the first-failure finding on #8.
  // CR-800: set before run-report.json is written, so the report itself carries npm_test (20 Nov: it was null there).
  report.npm_test = npmTestRecord(report.steps, { capMs: NPM_TEST_TIMEOUT_MS, concurrency: report.npm_test_concurrency ?? null });
  await writeJSONAtomic(join(reports, 'run-report.json'), report);
  // The step that ended the run is the one its error names (`<step> FAILED: ...`); a tolerated collector failure earlier in
  // the run (kept snapshot) is also `ok: false` and must not be blamed. No name -> no guess.
  const failedStep = report.error?.match(/^([\w.-]+) FAILED:/)?.[1] ?? null;
  const context = { status_ok: report.exit_code === 0, rc: report.exit_code, top5: top5 ? { current: top5 } : null, datasets: { before: slim(before), after: slim(after) },
    quarantined_arms: report.quarantined_arms ?? [], stale_sources: report.stale_sources ?? [],
    npm_test: report.npm_test, published: report.published === true, failed_step: failedStep,
    error: report.error ? redact(String(report.error)).slice(-1500) : null, run_dir: runDir };
  await writeJSONAtomic(join(reports, 'notify-context.json'), context);
  await executeNotifications({ context, stateDir: join(home, 'state'), dryRun }).catch((e) => console.error(`NOTIFICATION FAILED: ${redact(e.message)}`));
  console.log(summary);
  return report;
}

// A concurrent writer (e.g. the UX workstream) can push to origin/main while this run's build,
// tests and gate were still running. A plain push then fails non-fast-forward even though the
// candidate commit itself is fine. Fetch the new tip and rebase the staging commit onto it, then
// retry — bounded so a real content conflict fails the run instead of looping or guessing a
// resolution. Returns the sha that was actually pushed (may differ from the pre-rebase local HEAD).
//
// A rebase git calls "clean" (no reported conflict) is not automatically safe to publish: if the
// concurrent commit touched data/dataset.json itself on lines that don't overlap the candidate's
// patch, git merges both silently and the result is bytes the gate never saw — only the commit's
// *parent* is guaranteed unchanged, not always its tree. So after every rebase this re-hashes
// data/dataset.json in the working tree and refuses to push unless it still matches the exact
// bytes the gate's PASS verdict was bound to (verifyDatasetSha256, from gatedPublish's own hash);
// a mismatch resets back to the pre-rebase commit and fails loud rather than publish unreviewed
// content. Skipped when verifyDatasetSha256 is not given (gate not installed/required).
const NON_FAST_FORWARD_PUSH = /\[rejected\]|non-fast-forward|fetch first/i;
export async function withPushRetry({ git, remoteUrl, work, attempts = 5, verifyDatasetSha256 = null, beforePush }) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    beforePush?.();
    try {
      await git('push-data', ['push', remoteUrl, 'HEAD:refs/heads/main'], work);
      return await git('push-data-rev', ['rev-parse', 'HEAD'], work);
    } catch (error) {
      if (attempt === attempts || !NON_FAST_FORWARD_PUSH.test(error.message)) throw error;
      await git('push-data-fetch', ['fetch', remoteUrl, 'main'], work);
      try {
        await git('push-data-rebase', ['rebase', 'FETCH_HEAD'], work);
      } catch (rebaseError) {
        await git('push-data-rebase-abort', ['rebase', '--abort'], work).catch(() => {});
        throw new Error(`push-data: rebase conflict on attempt ${attempt} (real content conflict, not a race): ${rebaseError.message}`);
      }
      if (verifyDatasetSha256) {
        const actual = hash(await readFile(join(work, 'data/dataset.json')));
        if (actual !== verifyDatasetSha256) {
          await git('push-data-rebase-undo', ['reset', '--hard', 'ORIG_HEAD'], work).catch(() => {});
          throw new Error(`push-data: rebase attempt ${attempt} silently merged a concurrent data/dataset.json change — gate-verified ${verifyDatasetSha256.slice(0, 12)}, working tree now ${actual.slice(0, 12)}; refusing to push content the gate never saw`);
        }
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2), option = (key) => { const index = argv.indexOf(key); if (index < 0) return undefined; if (!argv[index + 1] || argv[index + 1].startsWith('--')) throw new Error(`Missing ${key} value`); return argv[index + 1]; };
  runDaily({ repo: option('--repo'), home: option('--home'), runDir: option('--run-dir'), dryRun: argv.includes('--dry-run'), scope: option('--scope') ?? 'full' })
    .then((result) => { process.exitCode = result.exit_code; }).catch((error) => { console.error(`DAILY FATAL: ${redact(error.message)}`); process.exitCode = 1; });
}
