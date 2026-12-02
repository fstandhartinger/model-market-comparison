// CR-920 / N180 (Deputy #109154): cross-pool capacity counting and reservation are serialized under ONE lock.
// Unit part runs everywhere (fake client). The concurrency part needs a disposable Postgres: set BH_TEST_PG_URL
// (it creates and drops its own schema); it is skipped otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ACCOUNTS_SCHEMA_SQL, TEXT_ELIGIBILITY_SCHEMA_SQL } from '../lib/accounts-schema.mjs';
import { checkTextCapacity, lockTextCapacity, PENDING_PAID_TEXT, OWN_POOL_USED, LATEST_TEXT_ELIGIBILITY, TEXT_CAPACITY_CLOCK_SKEW_MS, TEXT_CAPACITY_MAX_AGE_MS, textCapacityLockKey } from '../lib/text-capacity.mjs';
import { evaluateTextEligibility, TEXT_ELIGIBILITY_CLOCK_SKEW_MS, TEXT_ELIGIBILITY_MAX_AGE_MS } from '../lib/priority-evaluation.mjs';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const HOUR = 3_600_000;

function fakeClient({ latest, used = 0, pending = 0 }) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql === LATEST_TEXT_ELIGIBILITY) return { rows: latest ? [latest] : [] };
      if (sql === OWN_POOL_USED) return { rows: [{ used }] };
      if (sql === PENDING_PAID_TEXT) return { rows: [{ n: pending }] };
      return { rows: [] };
    },
  };
}
const row = (over = {}) => ({ readback_sha256: B, status: 'eligible', eligible_complete_orders: 3,
  published_at: new Date(Date.now() - HOUR), valid_until: new Date(Date.now() + 6 * HOUR), ...over });

test('one lock key per Stripe mode for every pool, never per pool', async () => {
  assert.equal(textCapacityLockKey('live'), 'bh:fastlane-text-capacity:live');
  assert.notEqual(textCapacityLockKey('live'), textCapacityLockKey('test'));
  const c = fakeClient({});
  await lockTextCapacity(c, 'live');
  assert.match(c.calls[0].sql, /pg_advisory_xact_lock\(hashtextextended\(\$1, 0\)\)/);
  assert.deepEqual(c.calls[0].params, ['bh:fastlane-text-capacity:live']);
  assert.ok(!c.calls[0].params[0].includes(A) && !c.calls[0].params[0].includes(B));
});

test('capacity counts own pool + other pools against eligible, inside one critical section', async () => {
  assert.deepEqual((await checkTextCapacity(fakeClient({ latest: row(), used: 1, pending: 1 }), 'live', B)).ok, true);
  assert.equal((await checkTextCapacity(fakeClient({ latest: row(), used: 2, pending: 1 }), 'live', B)).reason, 'capacity_reached');
  assert.equal((await checkTextCapacity(fakeClient({ latest: row(), used: 0, pending: 3 }), 'live', B)).reason, 'capacity_reached');
  assert.equal((await checkTextCapacity(fakeClient({ latest: row() }), 'live', A)).reason, 'superseded_readback');
  assert.equal((await checkTextCapacity(fakeClient({ latest: null }), 'live', B)).reason, 'no_row');
  assert.equal((await checkTextCapacity(fakeClient({ latest: row({ status: 'no_eligible_draw' }) }), 'live', B)).reason, 'not_eligible');
  assert.equal((await checkTextCapacity(fakeClient({ latest: row({ valid_until: new Date(Date.now() - 1) }) }), 'live', B)).reason, 'expired_readback');
  assert.equal((await checkTextCapacity(fakeClient({ latest: row({ published_at: new Date(Date.now() - TEXT_ELIGIBILITY_MAX_AGE_MS - 1000) }) }), 'live', B)).reason, 'stale_readback');
  assert.equal((await checkTextCapacity(fakeClient({ latest: row({ eligible_complete_orders: 0 }) }), 'live', B)).reason, 'zero_eligible');
  const c = fakeClient({ latest: row(), used: 0, pending: 0 });
  await checkTextCapacity(c, 'live', B);
  assert.deepEqual(c.calls.filter((x) => x.sql === PENDING_PAID_TEXT || x.sql === OWN_POOL_USED).map((x) => x.params), [['live', B], ['live', B]]);
});

// CR-921 / BUG-CR920-1 (codex-burst #109680, Deputy #109690): the locked recheck applies admission's published_at window,
// so a backwards clock step cannot let the reservation accept a readback the loader rejects at the same instant.
test('BUG-CR920-1: locked recheck rejects a publication beyond the admission clock-skew tolerance', async (t) => {
  const NOW = Date.parse('2026-12-10T12:00:00Z');
  t.mock.method(Date, 'now', () => NOW);
  assert.equal(TEXT_CAPACITY_CLOCK_SKEW_MS, TEXT_ELIGIBILITY_CLOCK_SKEW_MS);
  assert.equal(TEXT_CAPACITY_MAX_AGE_MS, TEXT_ELIGIBILITY_MAX_AGE_MS);
  const at = (published) => ({ readback_sha256: B, status: 'eligible', eligible_complete_orders: 7, published_at: new Date(published),
    valid_until: new Date(NOW + 6 * HOUR), offer: { id: 'a'.repeat(64), mode: 'scores_only', closesAt: new Date(NOW + 2 * HOUR).toISOString() } });
  const beyond = at(NOW + TEXT_ELIGIBILITY_CLOCK_SKEW_MS + 1);
  assert.deepEqual(evaluateTextEligibility(beyond, 0, NOW), { open: false, reason: 'invalid_published_at' });
  assert.deepEqual(await checkTextCapacity(fakeClient({ latest: beyond }), 'live', B), { ok: false, reason: 'invalid_published_at' });
  // At the boundary both sides still accept; a malformed timestamp is refused by both.
  const edge = at(NOW + TEXT_ELIGIBILITY_CLOCK_SKEW_MS);
  assert.equal(evaluateTextEligibility(edge, 0, NOW).open, true);
  assert.equal((await checkTextCapacity(fakeClient({ latest: edge }), 'live', B)).ok, true);
  const bad = at(NaN);
  assert.equal(evaluateTextEligibility(bad, 0, NOW).reason, 'invalid_published_at');
  assert.equal((await checkTextCapacity(fakeClient({ latest: bad }), 'live', B)).reason, 'invalid_published_at');
});

test('preparePriorityRequest takes the shared lock before the existing-row lookup and the capacity check', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../lib/priority-evaluation-db.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function preparePriorityRequest'), src.indexOf('async function preparePriorityRow'));
  const lock = fn.indexOf('await lockTextCapacity(client, stripeMode)');
  assert.ok(lock > fn.indexOf("BEGIN ISOLATION LEVEL READ COMMITTED"));
  assert.ok(lock < fn.indexOf('FOR UPDATE') && lock < fn.indexOf('checkTextCapacity(client'));
  assert.ok(fn.indexOf('checkTextCapacity(client') < fn.indexOf('preparePriorityRow(client'));
  assert.doesNotMatch(src, /bh:fastlane-capacity:\$\{stripeMode\}:\$\{offer\.capacityPoolId\}/); // the per-pool lock is gone
});

const PG_URL = process.env.BH_TEST_PG_URL;
test('real Postgres: simultaneous claims across distinct pool hashes never exceed eligible_complete_orders', { skip: !PG_URL && 'BH_TEST_PG_URL not set' }, async () => {
  const { default: pg } = await import('pg');
  const schema = `cr920_${Date.now()}`;
  const pool = new pg.Pool({ connectionString: PG_URL, max: 20, options: `-c search_path=${schema}` });
  try {
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(ACCOUNTS_SCHEMA_SQL);
    await pool.query(TEXT_ELIGIBILITY_SCHEMA_SQL);
    const insertOrder = (c, poolId, extra = '') => c.query(
      `INSERT INTO bh_priority_evaluation_requests (submission_id, email, model_name, access_type, access_instructions, benchmarks,
         visibility, pricing_tier, unit_amount, quantity, base_amount, stripe_mode, ranked_checkout_offer${extra ? ', paid_at, status' : ''})
       VALUES ($1, 'a@example.com', 'M', 'open_weights', 'public weights', ARRAY['jevbench'], 'public', 'large_open_gpu', 9900, 1, 9900,
         'live', $2::jsonb${extra})`,
      [randomUUID(), JSON.stringify({ id: 'c'.repeat(64), expiresAt: Math.floor(Date.now() / 1000) + 7200, capacityPoolId: poolId, maxSessions: 1 })]);
    // Old pool A: one paid, undelivered order (pending for pool B).
    await insertOrder(pool, A, ", now(), 'paid'");
    // Latest readback: pool B with 3 eligible complete orders -> exactly 2 new sessions may exist in total.
    await pool.query(`INSERT INTO fastlane_text_eligibility (published_at, source_entry, route_id, status, eligible_complete_orders, valid_until, readback_sha256)
      VALUES (now(), 't', 'r', 'eligible', 3, now() + interval '6 hours', $1)`, [B]);
    const claim = async (poolId, holdMs = 20, afterCheck = () => {}) => {
      const c = await pool.connect();
      try {
        await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        await lockTextCapacity(c, 'live');
        const cap = await checkTextCapacity(c, 'live', poolId);
        if (!cap.ok) { await c.query('ROLLBACK'); return cap.reason; }
        afterCheck();
        await c.query('SELECT pg_sleep($1)', [holdMs / 1000]); // widen the window a real checkout has between count and insert
        await insertOrder(c, poolId);
        await c.query('COMMIT');
        return 'claimed';
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    };
    const results = await Promise.all([...Array(10)].map((_, i) => claim(i % 2 ? A : B)));
    assert.equal(results.filter((r) => r === 'claimed').length, 2, JSON.stringify(results));
    assert.ok(results.filter((_, i) => i % 2).every((r) => r === 'superseded_readback'), 'claims on the superseded pool A never reserve');
    const total = (await pool.query(`SELECT count(*)::int AS n FROM bh_priority_evaluation_requests WHERE paid_at IS NOT NULL OR checkout_expired_at IS NULL`)).rows[0].n;
    assert.ok(total <= 3, `committed text sessions ${total} exceed eligible 3`);
    // A new readback (pool A2) now sees pool B's 2 open sessions + the paid A order as pending: 3 >= 3 -> closed.
    const A2 = 'd'.repeat(64);
    await pool.query(`INSERT INTO fastlane_text_eligibility (published_at, source_entry, route_id, status, eligible_complete_orders, valid_until, readback_sha256)
      VALUES (now() + interval '1 second', 't', 'r', 'eligible', 3, now() + interval '6 hours', $1)`, [A2]);
    const again = await Promise.all([...Array(6)].map((_, i) => claim(i % 2 ? B : A2)));
    assert.equal(again.filter((r) => r === 'claimed').length, 0, JSON.stringify(again));
    // Deputy #109154 interleaving: a claim on pool P1 is in flight (counted, not yet committed) when a newer readback P2 is
    // published and a P2 claim starts. 3 sessions are already pending; both readbacks say 4 -> only ONE more may exist.
    const P1 = 'e'.repeat(64), P2 = 'f'.repeat(64);
    const publish = (h, offsetS) => pool.query(`INSERT INTO fastlane_text_eligibility (published_at, source_entry, route_id, status,
      eligible_complete_orders, valid_until, readback_sha256) VALUES (now() + make_interval(secs => $2), 't', 'r', 'eligible', 4,
      now() + interval '6 hours', $1)`, [h, offsetS]);
    await publish(P1, 2);
    // Deterministic: P2 is published only after the P1 claim has passed its capacity check (and before it commits).
    let checked; const passedCheck = new Promise((r) => { checked = r; });
    const first = claim(P1, 400, () => checked());
    await passedCheck;
    await publish(P2, 3);
    const interleaved = await Promise.all([first, claim(P2, 0)]);
    assert.equal(interleaved.filter((r) => r === 'claimed').length, 1, JSON.stringify(interleaved));
  } finally {
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await pool.end();
  }
});
