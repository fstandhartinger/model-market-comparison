import { Pool, type PoolClient } from 'pg';
import type { ClaimingTextCheckoutOffer } from './submission-shared.mjs';
import { ACCOUNTS_SCHEMA_SQL, INTAKE_REVIEW_SCHEMA_SQL, MODEL_SUBMISSIONS_SCHEMA_SQL, TEXT_ELIGIBILITY_SCHEMA_SQL } from './accounts-schema.mjs';
import { activeStripeConfig } from './priority-checkout';
import { resolveTextCheckoutOffer } from './priority-evaluation.mjs';
import { DUPLICATE_STATUSES, DUPLICATE_WINDOW_HOURS, findDuplicate, payableRow } from './priority-intake.mjs';

type Submission = {
  submissionId: string; email: string; modelName: string; modelLink: string; codeLink: string;
  accessType: 'open_weights' | 'api_endpoint'; accessInstructions: string; notes: string;
  pricingTier: 'api_or_small_open' | 'large_open_gpu'; benchmarks: string[];
  visibility: 'public' | 'private'; quote: { currency: 'usd'; unitAmount: number; quantity: number; totalAmount: number };
  apiUrl?: string; apiPublic?: boolean; confirmDuplicate?: boolean; requestReview?: boolean;
};

let pool: Pool | null = null;
let ready: Promise<void> | null = null;

function privateHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

export async function accountsDb(): Promise<Pool> {
  const url = process.env.ACCOUNTS_DATABASE_URL;
  if (!url) throw new Error('Accounts database is not configured');
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      ssl: privateHost(new URL(url).hostname) ? false : { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }
  ready ??= pool.query(ACCOUNTS_SCHEMA_SQL).then(() => pool!.query(MODEL_SUBMISSIONS_SCHEMA_SQL))
    .then(() => pool!.query(INTAKE_REVIEW_SCHEMA_SQL)).then(() => undefined).catch((err) => { ready = null; throw err; });
  await ready;
  return pool;
}

const sameSubmission = (row: Record<string, unknown>, input: Submission) =>
  row.email === input.email && row.model_name === input.modelName && row.model_link === input.modelLink &&
  row.code_link === input.codeLink && row.access_type === input.accessType &&
  row.access_instructions === input.accessInstructions && row.notes === input.notes &&
  row.pricing_tier === input.pricingTier && JSON.stringify(row.benchmarks) === JSON.stringify(input.benchmarks) &&
  row.visibility === input.visibility && Number(row.base_amount) === input.quote.totalAmount;

export class PrioritySubmissionConflict extends Error {}

// CR-920 / N180: the paid-text gate. Newest readback first; published_at ties break on the append-only id.
const LATEST_TEXT_ELIGIBILITY = `SELECT published_at, status, eligible_complete_orders, valid_until, readback_sha256, offer
  FROM fastlane_text_eligibility ORDER BY published_at DESC, id DESC LIMIT 1`;
// JevBench text orders of other capacity pools that still hold a draw: paid and undelivered (the "open fast-lane request"
// status set used by the mail watcher and review tooling), or an unpaid checkout of an earlier pool that Stripe can still
// complete (session not expired, created within Stripe's 24 h maximum; 'checkout_failed' included because a session created
// before a failed save stays payable and the webhook accepts it). Orders of the current readback's own pool are
// counted by the capacity lock in preparePriorityRequest, not here.
const PENDING_PAID_TEXT = `SELECT count(*)::int AS n FROM bh_priority_evaluation_requests
  WHERE stripe_mode=$1 AND 'jevbench' = ANY(benchmarks)
    AND COALESCE(ranked_checkout_offer->>'capacityPoolId','') <> $2
    AND ((paid_at IS NOT NULL AND status IN ('paid','review_passed','refund_due','refund_pending') AND result_delivered_at IS NULL)
      OR (paid_at IS NULL AND ranked_checkout_offer IS NOT NULL AND checkout_expired_at IS NULL
          AND status IN ('checkout_pending','checkout_failed') AND created_at > now() - interval '24 hours'))`;
// The table DDL runs once per process on this path only; a failure closes paid text and is retried on the next request.
let textGateReady: Promise<void> | null = null;
const TEXT_GATE_TIMEOUT_MS = 4_000;

/** Current claiming text offer, or null (paused). Never throws; every error, timeout or missing config is a closed gate. */
export async function loadTextCheckoutOffer(): Promise<ClaimingTextCheckoutOffer | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TEXT_GATE_TIMEOUT_MS); });
  const load = (async () => {
    const mode = activeStripeConfig()?.mode;
    if (!mode) return null;
    const p = await accountsDb();
    textGateReady ??= p.query(TEXT_ELIGIBILITY_SCHEMA_SQL).then(() => undefined).catch((err) => { textGateReady = null; throw err; });
    await textGateReady;
    return await resolveTextCheckoutOffer({
      readLatestRow: async () => (await p.query(LATEST_TEXT_ELIGIBILITY)).rows[0] ?? null,
      countPendingPaidText: async (row: { readback_sha256: string }) =>
        Number((await p.query(PENDING_PAID_TEXT, [mode, row.readback_sha256])).rows[0].n),
    }) as ClaimingTextCheckoutOffer | null;
  })().catch((err) => {
    // Closed either way; log only the error class/code so a permanently closed gate (e.g. DDL ownership) is visible.
    console.warn('[text-gate] closed: loader error', (err as { code?: string })?.code ?? (err as Error)?.name ?? 'unknown');
    return null;
  });
  try { return await Promise.race([load, guard]); } finally { clearTimeout(timer); }
}

const UNDISPATCHED_CHECKOUT = `checkout_dispatch_started_at IS NULL AND checkout_session_id IS NULL
  AND checkout_url IS NULL AND checkout_expired_at IS NULL AND paid_at IS NULL AND payment_intent_id IS NULL
  AND status IN ('checkout_pending','checkout_failed')`;

export async function preparePriorityRequest(input: Submission, stripeMode: 'test' | 'live', offer?: ClaimingTextCheckoutOffer) {
  const p = await accountsDb();
  if (!offer) return preparePriorityRow(p, input, stripeMode);

  const client = await p.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    // Keep distinct submissions and concurrent site revisions on the same capacity pool in one queue.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [`bh:fastlane-capacity:${stripeMode}:${offer.capacityPoolId}`]);
    const existing = await client.query(
      'SELECT * FROM bh_priority_evaluation_requests WHERE submission_id=$1 FOR UPDATE', [input.submissionId]);
    let row;
    if (existing.rows[0]) {
      row = await reusePriorityRow(client, existing.rows[0], input, stripeMode, offer);
    } else {
      // A restart before Stripe dispatch can leave a claim behind. An elapsed, undispatched
      // row can be closed under the pool lock; a concurrent dispatch must pass its row fence.
      await client.query(
        `UPDATE bh_priority_evaluation_requests SET checkout_expired_at=now(), status='checkout_failed', updated_at=now()
         WHERE stripe_mode=$1 AND ranked_checkout_offer->>'capacityPoolId'=$2
           AND ${UNDISPATCHED_CHECKOUT}
           AND jsonb_typeof(ranked_checkout_offer->'expiresAt')='number'
           AND (ranked_checkout_offer->'expiresAt') <= to_jsonb(floor(extract(epoch FROM statement_timestamp())))`,
        [stripeMode, offer.capacityPoolId],
      );
      const capacity = await client.query(
        `SELECT count(*) FILTER (WHERE paid_at IS NOT NULL OR checkout_expired_at IS NULL)::int AS used
         FROM bh_priority_evaluation_requests
         WHERE stripe_mode=$1 AND ranked_checkout_offer->>'capacityPoolId'=$2`,
        [stripeMode, offer.capacityPoolId],
      );
      // CR-920: maxSessions is derived from live state (headroom left after other pools' pending paid text), so it is not
      // a fixed per-pool value any more; this pool's own sessions are counted here, never in that pending count.
      const { used } = capacity.rows[0];
      if (used >= offer.maxSessions) {
        throw new PrioritySubmissionConflict('This Fast Lane offer has reached capacity. The regular queue is available.');
      }
      row = await preparePriorityRow(client, input, stripeMode, offer);
    }
    await client.query('COMMIT');
    return row;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function preparePriorityRow(
  db: Pool | PoolClient, input: Submission, stripeMode: 'test' | 'live', offer?: ClaimingTextCheckoutOffer,
) {
  const inserted = await db.query(
    `INSERT INTO bh_priority_evaluation_requests
      (submission_id, email, model_name, model_link, code_link, access_type, access_instructions, notes,
       benchmarks, visibility, pricing_tier, unit_amount, quantity, base_amount, stripe_mode, ranked_checkout_offer)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)
     ON CONFLICT (submission_id) DO NOTHING
     RETURNING id, checkout_url, status`,
    [input.submissionId, input.email, input.modelName, input.modelLink, input.codeLink, input.accessType,
      input.accessInstructions, input.notes, input.benchmarks, input.visibility, input.pricingTier,
      input.quote.unitAmount, input.quote.quantity, input.quote.totalAmount, stripeMode, offer ? JSON.stringify(offer) : null],
  );
  if (inserted.rows[0]) return { id: inserted.rows[0].id as string, checkoutUrl: inserted.rows[0].checkout_url as string | null, status: inserted.rows[0].status as string };

  const existing = await db.query('SELECT * FROM bh_priority_evaluation_requests WHERE submission_id = $1', [input.submissionId]);
  return reusePriorityRow(db, existing.rows[0], input, stripeMode, offer);
}

async function reusePriorityRow(
  db: Pool | PoolClient, row: Record<string, unknown> | undefined, input: Submission,
  stripeMode: 'test' | 'live', offer?: ClaimingTextCheckoutOffer,
) {
  if (!row || !sameSubmission(row, input) || row.stripe_mode !== stripeMode) throw new PrioritySubmissionConflict('This submission ID belongs to a different request. Refresh and try again.');
  const savedOffer = row.ranked_checkout_offer as ClaimingTextCheckoutOffer | null;
  if (savedOffer?.id !== offer?.id || savedOffer?.comparisonDate !== offer?.comparisonDate
      || savedOffer?.expiresAt !== offer?.expiresAt || savedOffer?.mode !== offer?.mode
      || savedOffer?.capacityPoolId !== offer?.capacityPoolId) {
    throw new PrioritySubmissionConflict('This request has a different checkout offer. Refresh the page to start again.');
  }
  if (row.checkout_expired_at) throw new PrioritySubmissionConflict('This checkout session expired. Start a new submission.');
  if (row.checkout_url && row.status === 'checkout_pending') return { id: row.id as string, checkoutUrl: row.checkout_url as string, status: row.status as string };
  if (row.status !== 'checkout_pending' && row.status !== 'checkout_failed') throw new PrioritySubmissionConflict('This request is already paid or closed. Contact us if you need help.');
  const reset = await db.query(`UPDATE bh_priority_evaluation_requests SET status='checkout_pending', updated_at=now()
    WHERE id=$1 AND status IN ('checkout_pending','checkout_failed') AND checkout_expired_at IS NULL`, [row.id]);
  if (reset.rowCount !== 1) throw new PrioritySubmissionConflict('This request is already paid or closed. Contact us if you need help.');
  return { id: row.id as string, checkoutUrl: null, status: 'checkout_pending' };
}

/** Duplicate-payment guard: same lower(email) + same normalised model link, ordered/paid in the last 24 h. */
export async function findRecentDuplicate(input: Submission) {
  const p = await accountsDb();
  const rows = await p.query(
    `SELECT submission_id, email, model_name, model_link, code_link, status, checkout_session_id, created_at
     FROM bh_priority_evaluation_requests
     WHERE lower(email) = lower($1) AND created_at > now() - make_interval(hours => $2) AND status = ANY($3::text[])`,
    [input.email, DUPLICATE_WINDOW_HOURS, DUPLICATE_STATUSES],
  );
  return findDuplicate(rows.rows, input);
}

/** Stores a request that needs manual review: no Stripe session, status awaiting_review. Idempotent on submission_id. */
export async function holdPriorityRequestForReview(input: Submission, stripeMode: 'test' | 'live', intake: Record<string, unknown>) {
  const p = await accountsDb();
  const check = JSON.stringify({ ...intake, checkedAt: new Date().toISOString() });
  const inserted = await p.query(
    `INSERT INTO bh_priority_evaluation_requests
      (submission_id, email, model_name, model_link, code_link, access_type, access_instructions, notes,
       benchmarks, visibility, pricing_tier, unit_amount, quantity, base_amount, stripe_mode, status, intake_check)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'awaiting_review',$16::jsonb)
     ON CONFLICT (submission_id) DO NOTHING
     RETURNING id`,
    [input.submissionId, input.email, input.modelName, input.modelLink, input.codeLink, input.accessType,
      input.accessInstructions, input.notes, input.benchmarks, input.visibility, input.pricingTier,
      input.quote.unitAmount, input.quote.quantity, input.quote.totalAmount, stripeMode, check],
  );
  if (inserted.rows[0]) return { id: inserted.rows[0].id as string };
  const existing = await p.query('SELECT * FROM bh_priority_evaluation_requests WHERE submission_id = $1', [input.submissionId]);
  const row = existing.rows[0] as Record<string, unknown> | undefined;
  if (!row || !sameSubmission(row, input) || row.stripe_mode !== stripeMode || row.status !== 'awaiting_review') {
    throw new PrioritySubmissionConflict('This submission ID belongs to a different request. Refresh and try again.');
  }
  await p.query("UPDATE bh_priority_evaluation_requests SET intake_check=$2::jsonb, updated_at=now() WHERE id=$1 AND intake_approved_at IS NULL", [row.id, check]);
  return { id: row.id as string };
}

/** Approved review-first request for /pay/<id>?token=. null unless the id, token and approval all match (payableRow). */
export async function findPayableRequest(id: string, token: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return null;
  const p = await accountsDb();
  const res = await p.query('SELECT * FROM bh_priority_evaluation_requests WHERE id=$1', [id]);
  return payableRow(res.rows[0] as Record<string, unknown> | undefined ?? null, id, token) as Record<string, unknown> | null;
}

/** awaiting_review -> checkout_pending for an approved request (idempotent: an existing live session is returned). */
export async function prepareApprovedRequest(row: Record<string, unknown>) {
  const p = await accountsDb();
  const id = row.id as string;
  if (row.status === 'checkout_pending' && row.checkout_url) return { id, checkoutUrl: row.checkout_url as string, status: 'checkout_pending' };
  const moved = await p.query(
    `UPDATE bh_priority_evaluation_requests SET status='checkout_pending', updated_at=now()
     WHERE id=$1 AND status IN ('awaiting_review','checkout_pending') AND checkout_session_id IS NULL AND intake_approved_at IS NOT NULL
     RETURNING id`, [id]);
  if (!moved.rows[0]) {
    const again = await p.query('SELECT status, checkout_url FROM bh_priority_evaluation_requests WHERE id=$1', [id]);
    if (again.rows[0]?.checkout_url && again.rows[0].status === 'checkout_pending') return { id, checkoutUrl: again.rows[0].checkout_url as string, status: 'checkout_pending' };
    throw new PrioritySubmissionConflict('This payment link is no longer valid. Contact us if you need help.');
  }
  return { id, checkoutUrl: null, status: 'checkout_pending' };
}

/** A failed session creation puts an approved request back so the same link can be tried again. */
export async function revertApprovedRequest(requestId: string) {
  const p = await accountsDb();
  await p.query(
    `UPDATE bh_priority_evaluation_requests SET status='awaiting_review', updated_at=now()
     WHERE id=$1 AND status='checkout_pending' AND checkout_session_id IS NULL AND intake_approved_at IS NOT NULL`, [requestId]);
}

export async function saveCheckoutSession(requestId: string, sessionId: string, checkoutUrl: string) {
  const p = await accountsDb();
  await p.query(
    `UPDATE bh_priority_evaluation_requests SET checkout_session_id=$2, checkout_url=$3, updated_at=now()
     WHERE id=$1 AND status='checkout_pending'`,
    [requestId, sessionId, checkoutUrl],
  );
}

export async function markCheckoutFailed(requestId: string) {
  const p = await accountsDb();
  await p.query(
    `UPDATE bh_priority_evaluation_requests SET status='checkout_failed', updated_at=now()
     WHERE id=$1 AND status='checkout_pending' AND checkout_session_id IS NULL`,
    [requestId],
  );
}

export async function beginTextCheckoutDispatch(requestId: string): Promise<boolean> {
  const p = await accountsDb();
  const result = await p.query(
    `UPDATE bh_priority_evaluation_requests
     SET checkout_dispatch_started_at=COALESCE(checkout_dispatch_started_at, now())
     WHERE id=$1 AND checkout_expired_at IS NULL AND paid_at IS NULL
       AND status IN ('checkout_pending','checkout_failed')
       AND ranked_checkout_offer->>'capacityPoolId' IS NOT NULL`,
    [requestId],
  );
  return result.rowCount === 1;
}

export async function abandonTextCheckoutBeforeDispatch(requestId: string): Promise<boolean> {
  const p = await accountsDb();
  const result = await p.query(
    `UPDATE bh_priority_evaluation_requests SET checkout_expired_at=now(), status='checkout_failed', updated_at=now()
     WHERE id=$1 AND ${UNDISPATCHED_CHECKOUT}
       AND ranked_checkout_offer->>'capacityPoolId' IS NOT NULL`,
    [requestId],
  );
  return result.rowCount === 1;
}

export async function recordUnpaidCheckoutExpiry(
  requestId: string, mode: 'test' | 'live', eventAt: string, session: Record<string, unknown>,
) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
      || session.mode !== 'payment' || session.status !== 'expired' || session.payment_status !== 'unpaid'
      || session.client_reference_id !== requestId || typeof session.id !== 'string' || !session.id.startsWith('cs_')
      || !Number.isSafeInteger(session.expires_at)) return false;
  const metadata = session.metadata as Record<string, unknown> | null;
  const scoresOnly = metadata?.jevbench_scores_only_offer !== undefined;
  if (scoresOnly && metadata?.jevbench_ranked_offer !== undefined) return false;
  const offerId = scoresOnly ? metadata?.jevbench_scores_only_offer : metadata?.jevbench_ranked_offer;
  if (typeof offerId !== 'string' || !/^[a-f0-9]{64}$/.test(offerId)) return false;
  const p = await accountsDb();
  const result = await p.query(
    `UPDATE bh_priority_evaluation_requests SET checkout_expired_at=$4::timestamptz, checkout_session_id=$3,
       checkout_url=NULL, status='checkout_failed', updated_at=now()
     WHERE id=$1 AND stripe_mode=$2 AND (checkout_session_id IS NULL OR checkout_session_id=$3)
       AND checkout_expired_at IS NULL AND paid_at IS NULL AND payment_intent_id IS NULL
       AND status IN ('checkout_pending','checkout_failed')
       AND ranked_checkout_offer->>'id'=$5 AND ranked_checkout_offer->>'expiresAt'=$6
       AND COALESCE(ranked_checkout_offer->>'mode','ranked')=$7
       AND ranked_checkout_offer->>'capacityPoolId' IS NOT NULL`,
    [requestId, mode, session.id, eventAt, offerId, String(session.expires_at), scoresOnly ? 'scores_only' : 'ranked'],
  );
  return result.rowCount === 1;
}

type CheckoutEvent = {
  eventId: string; eventType: string; requestId: string; mode: 'test' | 'live';
  // ISO time from the signed event's `created` field; the 48-hour delivery clock starts here.
  paidAt: string;
  session: {
    id?: unknown; mode?: unknown; status?: unknown; payment_status?: unknown; currency?: unknown;
    amount_subtotal?: unknown; amount_total?: unknown; payment_intent?: unknown;
    client_reference_id?: unknown; metadata?: Record<string, unknown> | null;
  };
};

export async function recordPaidCheckout(input: CheckoutEvent): Promise<'recorded' | 'duplicate' | 'already_paid'> {
  const { session } = input;
  const requestId = input.requestId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) throw new Error('Invalid request reference');
  if (typeof input.eventId !== 'string' || !input.eventId.startsWith('evt_') || input.eventId.length > 128) throw new Error('Invalid webhook event reference');
  if (input.eventType !== 'checkout.session.completed' || session.mode !== 'payment' || session.status !== 'complete' || session.payment_status !== 'paid') throw new Error('Checkout session is not a completed payment');
  if (session.metadata?.priority_request_id !== requestId || session.client_reference_id !== requestId) throw new Error('Checkout reference does not match');
  if (session.currency !== 'usd' || typeof session.amount_subtotal !== 'number' || !Number.isSafeInteger(session.amount_subtotal) || typeof session.amount_total !== 'number' || !Number.isSafeInteger(session.amount_total)) throw new Error('Checkout amount is invalid');
  const paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : '';
  if (!paymentIntent.startsWith('pi_')) throw new Error('Checkout payment reference is invalid');
  if (typeof session.id !== 'string' || !session.id.startsWith('cs_')) throw new Error('Checkout session reference is invalid');
  if (typeof input.paidAt !== 'string' || Number.isNaN(Date.parse(input.paidAt))) throw new Error('Checkout payment time is invalid');

  const p = await accountsDb();
  const client: PoolClient = await p.connect();
  try {
    await client.query('BEGIN');
    const request = await client.query(
      'SELECT id, stripe_mode, checkout_session_id, base_amount, status, payment_intent_id FROM bh_priority_evaluation_requests WHERE id=$1 FOR UPDATE',
      [requestId],
    );
    const row = request.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new Error('Priority request was not found');
    if (row.stripe_mode !== input.mode) throw new Error('Payment mode does not match request');
    if (Number(row.base_amount) !== session.amount_subtotal || session.amount_total < session.amount_subtotal) throw new Error('Payment amount does not match request');
    if (row.checkout_session_id && row.checkout_session_id !== session.id) throw new Error('Checkout session does not match request');
    if (row.payment_intent_id && row.payment_intent_id !== paymentIntent) throw new Error('Payment intent does not match request');

    const event = await client.query(
      `INSERT INTO bh_priority_eval_webhook_events (event_id, event_type, request_id)
       VALUES ($1,$2,$3) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
      [input.eventId, input.eventType, requestId],
    );
    if (event.rowCount === 0) {
      await client.query('COMMIT');
      return 'duplicate';
    }
    if (row.status === 'paid' || row.status === 'review_passed' || row.status === 'completed') {
      await client.query('COMMIT');
      return 'already_paid';
    }
    if (row.status !== 'checkout_pending' && row.status !== 'checkout_failed') throw new Error('Request is not awaiting payment');
    await client.query(
      `UPDATE bh_priority_evaluation_requests SET status='paid', checkout_session_id=$2, payment_intent_id=$3,
       amount_total=$4, notification_status='pending', paid_at=COALESCE(paid_at, $5::timestamptz), updated_at=now()
       WHERE id=$1`,
      [requestId, session.id, paymentIntent, session.amount_total, input.paidAt],
    );
    // CR-251: a /submit submission waiting on this payment joins the queue in the same transaction. If the visitor
    // already switched to the regular queue but still paid, the submission is marked as fast lane instead.
    await client.query(
      `UPDATE bh_model_submissions SET
         status=CASE WHEN status='awaiting_payment' THEN 'queued' ELSE status END,
         fast_lane=true, queued_at=COALESCE(queued_at, now()), updated_at=now()
       WHERE priority_request_id=$1 AND status IN ('awaiting_payment','queued')`,
      [requestId],
    );
    await client.query('COMMIT');
    return 'recorded';
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    throw err;
  } finally {
    client.release();
  }
}

/** The /submit record linked to a priority request (for the success/cancel URLs), or null. */
export async function linkedSubmissionUuid(requestId: string): Promise<string | null> {
  const p = await accountsDb();
  const res = await p.query(
    'SELECT s.submission_id FROM bh_model_submissions s JOIN bh_priority_evaluation_requests r ON r.model_submission_id = s.id WHERE r.id=$1', [requestId]);
  return (res.rows[0]?.submission_id as string | undefined) ?? null;
}
