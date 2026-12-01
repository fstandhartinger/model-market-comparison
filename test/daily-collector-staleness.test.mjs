// bh-daily-collectors-fix (7 Oct 2026): collector staleness alerts, retired collector entries, and human-action
// cards that `~/bin/notify` actually accepts (an ask owned by a reply job, never replayed from `pending`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, chmod, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planNotifications, staleCollectorDigestLines, staleCollectorHumanTodo, staleCollectorHandoff, COLLECTOR_CARD_DAYS, COLLECTOR_OWNER_JOB } from '../ops/daily/policy.mjs';
import { prepareReplyJob } from '../ops/daily/notify.mjs';
import { updateCollectorHealth, staleSources } from '../ops/daily/source-health.mjs';
import { executeNotifications } from '../ops/daily/notify.mjs';

const stale = (id, days, extra = {}) => ({ id, kind: 'collector', last_ok: '2026-09-22', failing_since: '2026-09-23', reason: 'HTTP 404', stale_days: days, ...extra });

test('a collector failing 3+ days is one digest line; benchmark sources are not collector lines', () => {
  assert.deepEqual(staleCollectorDigestLines([stale('fetch-x', 2)]), []);
  const lines = staleCollectorDigestLines([stale('fetch-x', 3), { ...stale('vals-index::2', 9), kind: 'benchmark' }]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Collector fetch-x failing for 3 days \(last good 2026-09-22\); previous snapshot kept: HTTP 404$/);
});

test('from 7 days a collector becomes one human-action card per failure episode, in the shape notify accepts', () => {
  assert.equal(staleCollectorHumanTodo([stale('fetch-x', COLLECTOR_CARD_DAYS - 1)]), null);
  const todo = staleCollectorHumanTodo([stale('fetch-y', 8), stale('fetch-x', 7)]);
  assert.deepEqual(todo.collectors, ['fetch-x', 'fetch-y']);
  assert.equal(todo.key, 'collector-stale:fetch-x@2026-09-23|fetch-y@2026-09-23');
  const lines = todo.text.split('\n');
  assert.equal(lines[0], '🧑 DU BIST DRAN');
  assert.equal(lines[2], '🧑 Für dich');
  assert.match(todo.text, /^- Benchmark Heaven collector fetch-x has failed for 7 days$/m);
  for (const field of [/^  Why: /m, /^  Steps:$/m, /^  1\. /m, /^  Time: \d+ min$/m]) assert.match(todo.text, field);
  const plan = (notified) => planNotifications({ status_ok: true, notified, stale_sources: [stale('fetch-x', 7)], now: 1_800_000_000_000 });
  assert.deepEqual(plan({}).sends.filter((s) => s.kind === 'collector-stale').map((s) => s.key), ['collector-stale:fetch-x@2026-09-23']);
  assert.equal(plan({ 'collector-stale:fetch-x@2026-09-23': '2026-10-01' }).sends.some((s) => s.kind === 'collector-stale'), false, 'once per episode');
});

test('retired collectors are dropped by name; a live collector a partial run skipped keeps its failure history', () => {
  let state = { collectors: {
    'fetch-published': { last_ok: '2026-09-20', failing_since: null, last_error: null },
    'fetch-lumina-ledger': { last_ok: '2026-09-22', failing_since: '2026-09-23', last_error: 'HTTP 404' },
    'fetch-aa': { last_ok: '2026-09-20', failing_since: '2026-09-21', last_error: 'HTTP 500' },
    'fetch-coding-v1.5': { last_ok: '2026-10-22', failing_since: '2026-10-23', last_error: 'AA_CODING_AGENT_VERSION_CHANGED' },
    'fetch-da': { last_ok: '2026-10-04', failing_since: '2026-10-05', last_error: 'HTTP 500' },
  } };
  // A prices-only run skips fetch-da and preserves its history, while all explicitly retired collectors are removed.
  state = updateCollectorHealth(state, [{ name: 'fetch-or', ok: true }], '2026-10-07');
  assert.deepEqual(Object.keys(state.collectors).sort(), ['fetch-da', 'fetch-or']);
  assert.equal(state.collectors['fetch-da'].failing_since, '2026-10-05');
  assert.deepEqual(staleSources({ collectors: state.collectors, day: '2026-10-07' }).map((x) => [x.id, x.stale_days]), [['fetch-da', 3]]);
});

async function stubNotify(dir) {
  const bin = join(dir, 'notify'), log = join(dir, 'calls.jsonl');
  await writeFile(bin, `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), jobdir: process.env.AGENT_BOARD_JOBDIR ?? null, source: process.env.NOTIFY_SOURCE ?? null }) + '\\n');\n`);
  await chmod(bin, 0o755);
  return { bin, calls: async () => (await readFile(log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(JSON.parse) };
}

test('a human-action card goes out as an ask owned by a reply job; stale pending cards are not replayed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-collector-card-'));
  try {
    const stateDir = join(dir, 'state'), replyRoot = join(dir, 'jobs');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(stateDir, { recursive: true });
    // What 1-7 Oct left behind: a refused quarantine card, retried every run although the arm is no longer quarantined.
    await writeFile(join(stateDir, 'daily-state.json'), JSON.stringify({ notified: {}, failure_streak: 0, pending: [
      { kind: 'quarantine', key: 'quarantine:vulcanbench-frontier::4@v3.17', text: '🧑 DU BIST DRAN\n\nold card', onSent: { notified_key: 'quarantine:vulcanbench-frontier::4@v3.17' } },
    ] }));
    const stub = await stubNotify(dir);
    const env = { BH_NOTIFY: stub.bin, BH_TODO_REPLY_ROOT: replyRoot, HOME: dir };
    const result = await executeNotifications({ stateDir, env, now: Date.parse('2026-10-07T09:00:00Z'),
      context: { status_ok: true, top5: null, quarantined_arms: [], stale_sources: [stale('fetch-mistral-catalog', 7)] } });
    assert.deepEqual(result.sent, ['collector-stale']);
    const calls = await stub.calls();
    assert.equal(calls.length, 1, 'the stale quarantine card was dropped, not replayed');
    assert.deepEqual(calls[0].argv.slice(0, 3), ['now', '--ask', '960']);
    assert.match(calls[0].argv[3], /collector fetch-mistral-catalog has failed for 7 days/);
    assert.equal(calls[0].source, 'benchmarkheaven-daily');
    assert.match(calls[0].jobdir, /\/bh-daily-collector-stale-reply-2026-10-07-[0-9a-f]{10}$/);
    assert.match(await readFile(join(calls[0].jobdir, 'PROMPT.md'), 'utf8'), /notify ack <reply_message_id>/);
    const state = JSON.parse(await readFile(join(stateDir, 'daily-state.json'), 'utf8'));
    assert.deepEqual(state.pending, []);
    assert.ok(state.notified['collector-stale:fetch-mistral-catalog@2026-09-23']);
    assert.equal((await readdir(replyRoot)).length, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('two cards the same day get separate reply jobs, and a retry keeps an appended reply', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-reply-job-'));
  try {
    const env = { BH_TODO_REPLY_ROOT: dir };
    const now = Date.parse('2026-10-07T05:17:00Z');
    const a = await prepareReplyJob({ kind: 'collector-stale', key: 'collector-stale:a@2026-09-30', text: 'card A' }, { env, now });
    const b = await prepareReplyJob({ kind: 'collector-stale', key: 'collector-stale:a@2026-09-30|b@2026-09-30', text: 'card B' }, { env, now });
    assert.notEqual(a, b);
    await writeFile(join(a, 'PROMPT.md'), (await readFile(join(a, 'PROMPT.md'), 'utf8')) + '\n## Reply\nyes\n');
    assert.equal(await prepareReplyJob({ kind: 'collector-stale', key: 'collector-stale:a@2026-09-30', text: 'card A again' }, { env, now }), a);
    const prompt = await readFile(join(a, 'PROMPT.md'), 'utf8');
    assert.match(prompt, /card A\n/);
    assert.match(prompt, /## Reply\nyes/);
    assert.doesNotMatch(prompt, /card A again/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// Reliability review N7 (27 Oct 2026): days 3-6 went only to the discontinued digest, so fetch-ovhcloud-catalog
// failed 20 -> 27 Oct before anyone acted. Days 3-6 are now one board handoff to the owning job.
test('days 3-6 are one board handoff to the owning job per failure episode; day 7 is the card, not a handoff', () => {
  assert.equal(staleCollectorHandoff([stale('fetch-x', 2)]), null);
  assert.equal(staleCollectorHandoff([stale('fetch-x', COLLECTOR_CARD_DAYS)]), null, 'day 7 belongs to the card');
  const h = staleCollectorHandoff([stale('fetch-ovhcloud-catalog', 6, { failing_since: '2026-10-21' }), stale('fetch-x', 3), stale('fetch-y', 7), { ...stale('vals-index::2', 4), kind: 'benchmark' }]);
  assert.deepEqual(h.collectors, ['fetch-ovhcloud-catalog', 'fetch-x']);
  assert.equal(h.key, 'collector-handoff:fetch-ovhcloud-catalog@2026-10-21|fetch-x@2026-09-23');
  assert.equal(h.owner, COLLECTOR_OWNER_JOB);
  assert.equal(h.thread, 8);
  assert.match(h.text, new RegExp(`^@${COLLECTOR_OWNER_JOB} `));
  assert.match(h.text, /^- fetch-ovhcloud-catalog: failing for 6 days \(last good 2026-09-22\); cause: HTTP 404$/m);
  assert.doesNotMatch(h.text, /DU BIST DRAN|fetch-y/);
  const plan = (days, notified = {}) => planNotifications({ status_ok: false, rc: 1, notified, stale_sources: [stale('fetch-x', days)], now: 1_800_000_000_000 });
  for (const days of [3, 4, 5, 6]) {
    const kinds = plan(days).sends.map((s) => s.kind);
    assert.ok(kinds.includes('collector-handoff'), `day ${days} hands off, even from a failed run`);
    assert.ok(!kinds.includes('collector-stale'), `day ${days} is no card`);
  }
  const send = plan(3).sends.find((s) => s.kind === 'collector-handoff');
  assert.deepEqual(send.board, { thread: 8, to: COLLECTOR_OWNER_JOB });
  assert.equal(plan(4, { [send.key]: '2026-10-01' }).sends.some((s) => s.kind === 'collector-handoff'), false, 'once per episode');
  assert.deepEqual(plan(7).sends.filter((s) => s.kind.startsWith('collector')).map((s) => s.kind), ['collector-stale']);
});

async function stubBoard(dir, { fail = false } = {}) {
  const bin = join(dir, 'agent-board'), log = join(dir, 'board.jsonl');
  await writeFile(bin, `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), as: process.env.AGENT_BOARD_NAME }) + '\\n');\n${fail ? "process.stderr.write('board locked'); process.exit(1);\n" : ''}`);
  await chmod(bin, 0o755);
  return { bin, calls: async () => (await readFile(log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(JSON.parse) };
}

test('a collector handoff is posted to the board, not sent to Telegram; a failed post is retried by replanning only', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-collector-handoff-'));
  try {
    const stateDir = join(dir, 'state');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(stateDir, { recursive: true });
    const notifyStub = await stubNotify(dir);
    const context = (days) => ({ status_ok: true, top5: null, quarantined_arms: [], stale_sources: days ? [stale('fetch-ovhcloud-catalog', days)] : [] });
    // 1. The board is down: nothing is recorded as sent, the entry is kept pending.
    const down = await stubBoard(join(dir), { fail: true });
    let env = { BH_NOTIFY: notifyStub.bin, BH_AGENT_BOARD: down.bin, HOME: dir };
    let result = await executeNotifications({ stateDir, env, now: Date.parse('2026-10-23T05:17:00Z'), context: context(3) });
    assert.deepEqual(result.failed.map((f) => f.kind), ['collector-handoff']);
    assert.match(result.failed[0].reason, /^agent_board_failed:/);
    let state = JSON.parse(await readFile(join(stateDir, 'daily-state.json'), 'utf8'));
    assert.equal(state.notified['collector-handoff:fetch-ovhcloud-catalog@2026-09-23'], undefined);
    // 2. The collector recovered before the board came back: the stale pending handoff is not replayed.
    await rm(join(dir, 'board.jsonl'), { force: true });
    result = await executeNotifications({ stateDir, env, now: Date.parse('2026-10-24T05:17:00Z'), context: context(0) });
    assert.deepEqual(result.sent, []);
    assert.equal((await down.calls()).length, 0);
    // 3. Failing again with a working board: exactly one post, addressed to the owner as a handoff.
    const up = await stubBoard(join(dir, 'state'));
    env = { ...env, BH_AGENT_BOARD: up.bin };
    result = await executeNotifications({ stateDir, env, now: Date.parse('2026-10-25T05:17:00Z'), context: context(4) });
    assert.deepEqual(result.sent, ['collector-handoff']);
    const [call] = await up.calls();
    // CR-711: subcommand first (the LeChonk relay rejects global options such as --as); identity via AGENT_BOARD_NAME.
    assert.deepEqual(call.argv.slice(0, 6), ['post', '8', '--kind', 'handoff', '--to', COLLECTOR_OWNER_JOB]);
    assert.ok(!call.argv.includes('--as'));
    assert.equal(call.as, 'ops:benchmarkheaven-daily');
    assert.match(call.argv[6], /fetch-ovhcloud-catalog: failing for 4 days/);
    assert.deepEqual(await notifyStub.calls(), [], 'no Telegram message for days 3-6');
    state = JSON.parse(await readFile(join(stateDir, 'daily-state.json'), 'utf8'));
    assert.ok(state.notified['collector-handoff:fetch-ovhcloud-catalog@2026-09-23']);
    // 4. Next day, same episode: no second post.
    result = await executeNotifications({ stateDir, env, now: Date.parse('2026-10-26T05:17:00Z'), context: context(5) });
    assert.deepEqual(result.sent, []);
    assert.equal((await up.calls()).length, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// Reliability review N11 (28 Oct 2026): `notify` routed each day-7 card to board #15 (ROUTED_TO_BOARD_ID=) but exited
// non-zero, so the key never reached `notified` and every re-run asked again (5 identical asks on #15 in 3.7 h).
async function scriptedNotify(dir, body) {
  const bin = join(dir, 'notify'), log = join(dir, 'calls.log');
  await writeFile(bin, `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, 'x');\n${body}\n`);
  await chmod(bin, 0o755);
  return { bin, calls: async () => (await readFile(log, 'utf8').catch(() => '')).length };
}

test('a card notify routed to the board (or queued) is sent even when notify exits non-zero, and is not re-planned', async () => {
  const cases = [
    ['routed', `console.log('ROUTED_TO_BOARD_ID=1'); process.exit(1);`, { routed_board_id: 1 }],
    ['queued', `console.log('QUEUED: outbox ob-7 (cap: pacing). Do not resend.'); process.exit(75);`, { queued_outbox_id: 'ob-7' }],
  ];
  for (const [name, body, extra] of cases) {
    const dir = await mkdtemp(join(tmpdir(), `bh-notify-${name}-`));
    try {
      const stateDir = join(dir, 'state');
      const stub = await scriptedNotify(dir, body);
      const env = { BH_NOTIFY: stub.bin, BH_TODO_REPLY_ROOT: join(dir, 'jobs'), BH_NOTIFY_LOG: join(dir, 'none.jsonl'), HOME: dir };
      const run = (now) => executeNotifications({ stateDir, env, now,
        context: { status_ok: true, top5: null, quarantined_arms: [], stale_sources: [stale('fetch-mistral-catalog', 7)] } });
      const first = await run(Date.parse('2026-10-28T05:17:00Z'));
      assert.deepEqual(first.sent, ['collector-stale'], name);
      assert.deepEqual(first.failed, [], name);
      const state = JSON.parse(await readFile(join(stateDir, 'daily-state.json'), 'utf8'));
      assert.ok(state.notified['collector-stale:fetch-mistral-catalog@2026-09-23'], name);
      assert.deepEqual(state.pending, [], name);
      const again = await run(Date.parse('2026-10-28T07:17:00Z'));
      assert.equal(again.plan.sends.some((s) => s.kind === 'collector-stale'), false, `${name}: not re-planned`);
      assert.equal(await stub.calls(), 1, `${name}: notify called once`);
      const { sendNotify } = await import('../ops/daily/notify.mjs');
      assert.deepEqual(await sendNotify('x', { bin: stub.bin, env }), { sent: true, ...extra });
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

test('a notify timeout counts as sent only if the notify log shows this reply job routed after the send began', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-notify-timeout-'));
  try {
    const { sendNotify } = await import('../ops/daily/notify.mjs');
    const logPath = join(dir, 'log.jsonl'), jobDir = join(dir, 'jobs', 'reply');
    const timeout = async () => { const e = new Error('Command failed: notify now --ask 960 ...'); e.killed = true; e.signal = 'SIGTERM'; e.stdout = ''; e.stderr = ''; throw e; };
    const env = { BH_NOTIFY_LOG: logPath };
    const at = 1_800_000_000_000;
    await writeFile(logPath, JSON.stringify({ ts: (at - 3_600_000) / 1000, level: 'routed-board', job_dir: jobDir, board_entry_id: 5 }) + '\n');
    const stale = await sendNotify('x', { execImpl: timeout, replyJobDir: jobDir, env, now: () => at });
    assert.equal(stale.sent, false, 'an older routing of the same job does not count');
    assert.match(stale.reason, /^notify_failed \(timeout\):/);
    await writeFile(logPath, JSON.stringify({ ts: (at + 5000) / 1000, level: 'routed-board', job_dir: join(dir, 'other'), board_entry_id: 6 }) + '\n'
      + JSON.stringify({ ts: (at + 5000) / 1000, level: 'routed-board', job_dir: jobDir, board_entry_id: 7 }) + '\n', { flag: 'a' });
    assert.deepEqual(await sendNotify('x', { execImpl: timeout, replyJobDir: jobDir, env, now: () => at }), { sent: true, routed_board_id: 7 });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a real notify failure stays unsent and its reason is the stderr tail, not the command line', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bh-notify-fail-'));
  try {
    const { sendNotify } = await import('../ops/daily/notify.mjs');
    const stub = await scriptedNotify(dir, `console.log('NOT SENT: pacing cap'); console.error('notify: refused: ' + 'card too long'); process.exit(2);`);
    const result = await sendNotify('secret card body', { bin: stub.bin, env: { BH_NOTIFY_LOG: join(dir, 'none.jsonl') } });
    assert.equal(result.sent, false);
    assert.equal(result.reason, 'notify_failed (exit 2):notify: refused: card too long');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
