// CR-920 / N180: paid JevBench text capacity, shared by the checkout loader and the reservation transaction.
// One advisory lock per Stripe mode serializes EVERY text claim, whatever its readback pool, so the cross-pool pending
// count and the reservation happen in one critical section and simultaneous claims cannot exceed eligible_complete_orders.

export const LATEST_TEXT_ELIGIBILITY = `SELECT published_at, status, eligible_complete_orders, valid_until, readback_sha256, offer
  FROM fastlane_text_eligibility ORDER BY published_at DESC, id DESC LIMIT 1`;

// JevBench text orders of OTHER capacity pools that still hold a draw: paid and undelivered (the "open fast-lane request"
// status set used by the mail watcher and review tooling), or an unpaid checkout of an earlier pool that Stripe can still
// complete (session not expired, created within Stripe's 24 h maximum; 'checkout_failed' included because a session created
// before a failed save stays payable and the webhook accepts it). The current pool's own rows are counted by OWN_POOL_USED.
export const PENDING_PAID_TEXT = `SELECT count(*)::int AS n FROM bh_priority_evaluation_requests
  WHERE stripe_mode=$1 AND 'jevbench' = ANY(benchmarks)
    AND COALESCE(ranked_checkout_offer->>'capacityPoolId','') <> $2
    AND ((paid_at IS NOT NULL AND status IN ('paid','review_passed','refund_due','refund_pending') AND result_delivered_at IS NULL)
      OR (paid_at IS NULL AND ranked_checkout_offer IS NOT NULL AND checkout_expired_at IS NULL
          AND status IN ('checkout_pending','checkout_failed') AND created_at > now() - interval '24 hours'))`;

export const OWN_POOL_USED = `SELECT count(*) FILTER (WHERE paid_at IS NOT NULL OR checkout_expired_at IS NULL)::int AS used
  FROM bh_priority_evaluation_requests WHERE stripe_mode=$1 AND ranked_checkout_offer->>'capacityPoolId'=$2`;

export const UNDISPATCHED_CHECKOUT = `checkout_dispatch_started_at IS NULL AND checkout_session_id IS NULL
  AND checkout_url IS NULL AND checkout_expired_at IS NULL AND paid_at IS NULL AND payment_intent_id IS NULL
  AND status IN ('checkout_pending','checkout_failed')`;

const EXPIRE_ELAPSED_UNDISPATCHED = `UPDATE bh_priority_evaluation_requests SET checkout_expired_at=now(), status='checkout_failed', updated_at=now()
  WHERE stripe_mode=$1 AND ranked_checkout_offer->>'capacityPoolId'=$2
    AND ${UNDISPATCHED_CHECKOUT}
    AND jsonb_typeof(ranked_checkout_offer->'expiresAt')='number'
    AND (ranked_checkout_offer->'expiresAt') <= to_jsonb(floor(extract(epoch FROM statement_timestamp())))`;

/** Same freshness bound as evaluateTextEligibility (TEXT_ELIGIBILITY_MAX_AGE_MS). */
export const TEXT_CAPACITY_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** Same future-publication tolerance as evaluateTextEligibility (TEXT_ELIGIBILITY_CLOCK_SKEW_MS); CR-921 / BUG-CR920-1. */
export const TEXT_CAPACITY_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** The single lock key for all paid text claims in one Stripe mode (deliberately not per pool). */
export const textCapacityLockKey = (stripeMode) => `bh:fastlane-text-capacity:${stripeMode}`;

/** Takes the shared text-capacity lock. Must run inside an open transaction (xact lock). */
export async function lockTextCapacity(client, stripeMode) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [textCapacityLockKey(stripeMode)]);
}

/**
 * Checks, under the shared lock (call lockTextCapacity first, same transaction), that one more session may be sold from
 * `poolId`: the latest readback must still be this pool, eligible, inside admission's published_at window and unexpired, and
 * own-pool sessions + other pools' pending text must stay below eligible_complete_orders.
 * Returns { ok: true } or { ok: false, reason }.
 */
export async function checkTextCapacity(client, stripeMode, poolId) {
  const latest = (await client.query(LATEST_TEXT_ELIGIBILITY)).rows[0];
  if (!latest) return { ok: false, reason: 'no_row' };
  if (latest.readback_sha256 !== poolId) return { ok: false, reason: 'superseded_readback' };
  if (latest.status !== 'eligible') return { ok: false, reason: 'not_eligible' };
  const ms = (v) => v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : NaN;
  const now = Date.now();
  const publishedAt = ms(latest.published_at);
  if (!Number.isFinite(publishedAt) || publishedAt > now + TEXT_CAPACITY_CLOCK_SKEW_MS) return { ok: false, reason: 'invalid_published_at' };
  if (now - publishedAt > TEXT_CAPACITY_MAX_AGE_MS) return { ok: false, reason: 'stale_readback' };
  const validUntil = ms(latest.valid_until);
  if (!Number.isFinite(validUntil) || now >= validUntil) return { ok: false, reason: 'expired_readback' };
  const eligible = Number(latest.eligible_complete_orders);
  if (!Number.isSafeInteger(eligible) || eligible < 1) return { ok: false, reason: 'zero_eligible' };
  await client.query(EXPIRE_ELAPSED_UNDISPATCHED, [stripeMode, poolId]);
  const used = Number((await client.query(OWN_POOL_USED, [stripeMode, poolId])).rows[0].used);
  const pending = Number((await client.query(PENDING_PAID_TEXT, [stripeMode, poolId])).rows[0].n);
  if (!Number.isSafeInteger(used) || !Number.isSafeInteger(pending)) return { ok: false, reason: 'invalid_count' };
  if (used + pending >= eligible) return { ok: false, reason: 'capacity_reached' };
  return { ok: true, reason: 'ok', used, pending, eligible };
}
