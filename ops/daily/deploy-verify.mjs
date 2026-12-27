// CR-1180 (self-heal 2026-12-27): wait for the Coolify webhook deployment of a published commit.
//
// The wait was 30 min (CR-636), sized for builds on the production host. Since 25 Dec 2026 Coolify builds the
// site on LeChonk, and the merge queue has waited 45 min for the same deployment since that day. The daily run
// did not follow: on 27 Dec commit 0b0c1a0a0 was pushed at 08:59, its image build ran about 29 min under load,
// the run gave up at 09:29 and both hosts were seen serving the gated data at 09:32:53. Keep this limit equal
// to WEBHOOK_TIMEOUT in the merge queue. It bounds the wait only: both hosts must still serve exactly the
// expected snapshot, and a deployment that never arrives still fails the run.
export const DEPLOY_VERIFY_TIMEOUT_MS = 2_700_000;
export const DEPLOY_VERIFY_POLL_MS = 20_000;
export const PUBLIC_HOSTS = Object.freeze(['benchmarkheaven.com', 'model-market-comparison.app.mintapis.com']);

/**
 * Resolves once every host serves a dataset accepted by `matches`; throws when the limit passes first.
 * It only reads the public dataset route and never requests a deployment.
 */
export async function waitForPublicSnapshot({
  matches, hosts = PUBLIC_HOSTS, timeoutMs = DEPLOY_VERIFY_TIMEOUT_MS, pollMs = DEPLOY_VERIFY_POLL_MS,
  fetchImpl = fetch, now = Date.now, sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
}) {
  const deadline = now() + timeoutMs;
  let last = '';
  const pending = new Set(hosts);
  while (pending.size && now() < deadline) {
    for (const host of pending) {
      try {
        const response = await fetchImpl(`https://${host}/api/dataset?t=${now()}`, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (matches(await response.json())) pending.delete(host);
        else last = `${host}: snapshot mismatch`;
      } catch (error) { last = error.message; }
    }
    if (pending.size) await sleep(pollMs);
  }
  if (pending.size) throw new Error(`Webhook deploy verification failed (${last}); no duplicate deployment queued`);
}
