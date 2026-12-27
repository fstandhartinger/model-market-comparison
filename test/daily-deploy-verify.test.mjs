import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { matchesPublishedSnapshot } from '../ops/daily/daily.mjs';
import { DEPLOY_VERIFY_TIMEOUT_MS, PUBLIC_HOSTS, waitForPublicSnapshot } from '../ops/daily/deploy-verify.mjs';

const MIN = 60_000;
const expected = { generated_at: '2026-12-27T08:01:02.329Z', models: [{ id: 'new' }] };
const old = { generated_at: '2026-12-26T05:41:43.838Z', models: [{ id: 'old' }] };

// `liveAt` maps each host to the minute from which it serves the new snapshot.
function site(liveAt) {
  let clock = 0;
  const calls = [];
  return {
    calls, minutes: () => clock / MIN,
    options: {
      matches: (published) => matchesPublishedSnapshot(published, expected),
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      fetchImpl: async (url, init) => {
        const host = new URL(url).host;
        calls.push({ host, path: new URL(url).pathname, method: init?.method ?? 'GET' });
        return { ok: true, status: 200, json: async () => ({ ...(clock >= liveAt[host] * MIN ? expected : old), _source: 'bundled' }) };
      },
    },
  };
}
const both = (minute) => Object.fromEntries(PUBLIC_HOSTS.map((host) => [host, minute]));

test('CR-1179: a deployment that lands after 34 minutes, as on 27 Dec 2026, is verified', async () => {
  const s = site(both(34));
  await waitForPublicSnapshot(s.options);
  assert.ok(s.minutes() >= 34 && s.minutes() < 35, String(s.minutes()));
  assert.ok(s.calls.every((c) => c.method === 'GET' && c.path === '/api/dataset'), 'the wait only reads the public dataset');
  // The former 30 min limit reproduces the failure of that run.
  await assert.rejects(waitForPublicSnapshot({ ...site(both(34)).options, timeoutMs: 30 * MIN }), /Webhook deploy verification failed \(.*snapshot mismatch\)/);
});

test('CR-1179: a deployment that never lands still fails, at the limit', async () => {
  const s = site(both(Infinity));
  await assert.rejects(waitForPublicSnapshot(s.options), /Webhook deploy verification failed \(model-market-comparison\.app\.mintapis\.com: snapshot mismatch\); no duplicate deployment queued/);
  assert.equal(s.minutes(), DEPLOY_VERIFY_TIMEOUT_MS / MIN);
});

test('CR-1179: one host on the new snapshot is not enough', async () => {
  await assert.rejects(waitForPublicSnapshot(site({ ...both(1), [PUBLIC_HOSTS[0]]: Infinity }).options), /benchmarkheaven\.com: snapshot mismatch/);
});

test('CR-1179: a passing HTTP or network error is retried, a lasting one is reported', async () => {
  const s = site(both(2));
  let failures = 3;
  await waitForPublicSnapshot({ ...s.options, fetchImpl: async (...args) => {
    if (failures-- > 0) return { ok: false, status: 502 };
    return s.options.fetchImpl(...args);
  } });
  await assert.rejects(waitForPublicSnapshot({ ...site(both(2)).options, fetchImpl: async () => { throw new Error('connect refused'); } }), /failed \(connect refused\)/);
});

test('CR-1179: the daily run uses this wait, before it records live_verified', async () => {
  const source = await readFile(new URL('../ops/daily/daily.mjs', import.meta.url), 'utf8');
  assert.match(source, /await waitForPublicSnapshot\(\{ matches: \(published\) => matchesPublishedSnapshot\(published, expectedPublicSnapshot\) \}\);\n\s*report\.live_verified = true;/);
  assert.equal(DEPLOY_VERIFY_TIMEOUT_MS, 45 * MIN);
});
