import { createHmac, timingSafeEqual } from 'node:crypto';
import { intakeAdvice, REVIEW_CONFIRMATION } from './priority-intake.mjs';
import { isPriorityCheckoutPaused, textCheckoutOffer, SPLIT_FAST_LANE_MESSAGE, TEXT_CHECKOUT_PAUSED_MESSAGE } from './submission-shared.mjs';

export const PRIORITY_PRICES_CENTS = Object.freeze({
  api_or_small_open: 4900,
  large_open_gpu: 9900,
});

export const PRIORITY_BENCHMARKS = Object.freeze(['jevbench', 'imagejevbench']);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET_PATTERNS = [
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}\b/i,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}/i,
  /\b(?:api|access|secret)[\s_-]*key\s*[:=]\s*[^\s,;]{8,}/i,
];

// CR-920 / N180: paid JevBench text checkout is state-driven. The latest fastlane_text_eligibility row (published by the
// Reserve/Release readback) decides; there is no code constant and no override. Anything unexpected keeps checkout closed.
export const TEXT_ELIGIBILITY_MAX_AGE_MS = 12 * 60 * 60 * 1000;
export const TEXT_ELIGIBILITY_CLOCK_SKEW_MS = 5 * 60 * 1000;
const SHA256 = /^[a-f0-9]{64}$/;
const toMs = (v) => v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : NaN;

/**
 * Pure gate. `row` is the latest fastlane_text_eligibility row (snake_case, as read from the database) and
 * `pendingPaidText` the live count of paid, undelivered JevBench text orders. Returns { open, reason, offer? }; the offer
 * is the claiming offer (capacityPoolId = readback hash, maxSessions = headroom). Every doubt is closed.
 */
export function evaluateTextEligibility(row, pendingPaidText, now = Date.now()) {
  const closed = (reason) => ({ open: false, reason });
  if (!row || typeof row !== 'object') return closed('no_row');
  if (row.status === 'no_eligible_draw') return closed('no_eligible_draw');
  if (row.status !== 'eligible') return closed('invalid_status');
  const publishedAt = toMs(row.published_at);
  if (!Number.isFinite(publishedAt) || publishedAt > now + TEXT_ELIGIBILITY_CLOCK_SKEW_MS) return closed('invalid_published_at');
  if (now - publishedAt > TEXT_ELIGIBILITY_MAX_AGE_MS) return closed('stale_readback');
  const validUntil = toMs(row.valid_until);
  if (!Number.isFinite(validUntil)) return closed('invalid_valid_until');
  if (now >= validUntil) return closed('expired_readback');
  const eligible = row.eligible_complete_orders;
  if (!Number.isSafeInteger(eligible) || eligible < 0) return closed('invalid_eligible_count');
  if (typeof row.readback_sha256 !== 'string' || !SHA256.test(row.readback_sha256)) return closed('invalid_readback_hash');
  if (!Number.isSafeInteger(pendingPaidText) || pendingPaidText < 0) return closed('invalid_pending_count');
  if (eligible === 0) return closed('zero_eligible');
  if (eligible < pendingPaidText + 1) return closed('no_headroom');
  if (!row.offer || typeof row.offer !== 'object' || Array.isArray(row.offer)) return closed('invalid_offer');
  const offer = textCheckoutOffer(row.offer, now);
  if (!offer) return closed('invalid_offer');
  // A Stripe session may not stay payable after the readback that sold it expires.
  if (offer.expiresAt * 1000 > validUntil) return closed('offer_outlives_readback');
  return {
    open: true,
    reason: 'eligible',
    offer: { ...offer, capacityPoolId: row.readback_sha256, maxSessions: eligible - pendingPaidText },
  };
}

/**
 * Async loader around evaluateTextEligibility. `readLatestRow()` returns the newest row by published_at (or null) and
 * `countPendingPaidText(row)` the live pending count. Never throws: any failure is a closed gate.
 */
export async function resolveTextCheckoutGate({ readLatestRow, countPendingPaidText, now = Date.now() }) {
  try {
    const row = await readLatestRow();
    if (!row) return { open: false, reason: 'no_row' };
    // A readback that is closed on its own (stale, expired, no draw, zero eligible, bad offer) needs no database count.
    const preliminary = evaluateTextEligibility(row, 0, now);
    if (!preliminary.open) return preliminary;
    return evaluateTextEligibility(row, await countPendingPaidText(row), now);
  } catch {
    return { open: false, reason: 'loader_error' };
  }
}

export async function resolveTextCheckoutOffer(deps) {
  const gate = await resolveTextCheckoutGate(deps);
  return gate.open ? gate.offer : null;
}

// Re-validates a loaded claiming offer (shape, capacity fields, closing window) before it is trusted anywhere.
function claimingTextCheckoutOffer(candidate, now = Date.now()) {
  try {
    if (!candidate || typeof candidate !== 'object') return null;
    const { id, mode, comparisonDate, expiresAt, capacityPoolId, maxSessions, apiEndpoints } = candidate;
    if (!Number.isSafeInteger(expiresAt)) return null;
    const offer = textCheckoutOffer({
      id, closesAt: new Date(expiresAt * 1000).toISOString(),
      ...(mode !== undefined ? { mode } : {}), ...(comparisonDate !== undefined ? { comparisonDate } : {}),
      ...(apiEndpoints !== undefined ? { apiEndpoints } : {}),
    }, now);
    if (!offer || typeof capacityPoolId !== 'string' || !SHA256.test(capacityPoolId)
        || !Number.isSafeInteger(maxSessions) || maxSessions < 1) return null;
    return { ...offer, capacityPoolId, maxSessions };
  } catch { return null; }
}

// `loaded` is the result of the async loader (resolveTextCheckoutOffer / the database loader); absent or invalid = closed.
export function currentTextCheckoutOffer(loaded) {
  const offer = claimingTextCheckoutOffer(loaded);
  if (!offer) return null;
  const { capacityPoolId, maxSessions, ...publicOffer } = offer;
  return publicOffer;
}

export function acceptedTextCheckoutOffer({ accessType, apiUrl, visibility, rankedOfferId, scoresOnly }, loaded) {
  const offer = claimingTextCheckoutOffer(loaded);
  // CR-931: API-served models qualify only under a scores-only offer that explicitly carries apiEndpoints: true.
  const route = (accessType === 'open_weights' && !apiUrl)
    || (offer?.apiEndpoints === true && accessType === 'api_endpoint' && typeof apiUrl === 'string' && apiUrl !== '');
  return offer && route && visibility === 'public' && rankedOfferId === offer.id
      && (offer.mode === 'scores_only') === (scoresOnly === true)
    ? offer : null;
}

// Runs the loader only for paid text, and never lets it throw into a caller.
export async function loadTextCheckoutOfferSafely(loadTextOffer) {
  if (typeof loadTextOffer !== 'function') return null;
  try { return await loadTextOffer(); } catch { return null; }
}

const text = (v) => typeof v === 'string' ? v.trim() : '';
const cleanField = (v, max, { multiline = false } = {}) => {
  const s = text(v).replace(multiline ? /\r\n?/g : /$^/, '\n');
  const invalidControls = multiline
    ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
    : /[\u0000-\u001f\u007f]/;
  return s.length <= max && !invalidControls.test(s) ? s : null;
};

function allowedLink(value) {
  const s = text(value);
  if (!s) return '';
  if (s.length > 2048) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (!['huggingface.co', 'hf.co', 'github.com', 'www.github.com'].includes(host)) return null;
    return u.toString();
  } catch { return null; }
}

function allowedApiUrl(value) {
  const s = text(value);
  if (!s) return '';
  if (s.length > 2048) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch { return null; }
}

export function quotePriorityEvaluation({ benchmarks, pricingTier }) {
  if (!Array.isArray(benchmarks) || benchmarks.length < 1 || benchmarks.some((x) => !PRIORITY_BENCHMARKS.includes(x))) return null;
  const unique = [...new Set(benchmarks)];
  if (unique.length !== benchmarks.length) return null;
  const unitAmount = PRIORITY_PRICES_CENTS[pricingTier];
  if (!unitAmount) return null;
  return { currency: 'usd', unitAmount, quantity: unique.length, totalAmount: unitAmount * unique.length };
}

export function validatePrioritySubmission(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Enter a valid request.' };
  if (text(body.website)) return { ok: false, error: 'Unable to accept this request.' }; // honeypot
  const submissionId = text(body.submissionId);
  if (!UUID.test(submissionId)) return { ok: false, error: 'Refresh the page and try again.' };
  const email = text(body.email).toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  const modelName = cleanField(body.modelName, 120);
  const accessInstructions = cleanField(body.accessInstructions, 800, { multiline: true });
  const notes = cleanField(body.notes ?? '', 1200, { multiline: true });
  if (!modelName || !modelName.length) return { ok: false, error: 'Enter the model name.' };
  if (!accessInstructions || accessInstructions.length < 4) return { ok: false, error: 'Tell us how to access the model.' };
  if (notes === null) return { ok: false, error: 'Keep notes under 1,200 characters and remove control characters.' };
  if ([modelName, accessInstructions, notes].some((s) => SECRET_PATTERNS.some((p) => p.test(s)))) {
    return { ok: false, error: 'Do not enter API keys or access tokens. We will arrange encrypted handover after review.' };
  }
  const modelLink = allowedLink(body.modelLink);
  const codeLink = allowedLink(body.codeLink);
  if (modelLink === null || codeLink === null) return { ok: false, error: 'Use HTTPS links to Hugging Face or GitHub.' };
  const accessType = body.accessType;
  if (!['open_weights', 'api_endpoint'].includes(accessType)) return { ok: false, error: 'Choose how the model is served.' };
  const pricingTier = body.pricingTier;
  if (!Object.hasOwn(PRIORITY_PRICES_CENTS, pricingTier)) return { ok: false, error: 'Choose a pricing tier.' };
  const benchmarks = body.benchmarks;
  const quote = quotePriorityEvaluation({ benchmarks, pricingTier });
  if (!quote) return { ok: false, error: 'Choose one or both benchmarks.' };
  const visibility = body.visibility;
  if (!['public', 'private'].includes(visibility)) return { ok: false, error: 'Choose public or private results.' };
  if (body.termsAccepted !== true) return { ok: false, error: 'Please accept the evaluation terms.' };
  // Intake fields: the API URL is only ever probed (never stored here); a customer who typed a key cannot claim "public".
  const apiUrl = allowedApiUrl(body.apiUrl);
  if (apiUrl === null) return { ok: false, error: 'Use a full https:// API URL without a username or password.' };
  return {
    ok: true,
    value: {
      submissionId, email, modelName, modelLink, codeLink, accessType, accessInstructions, notes, pricingTier, benchmarks, visibility, quote,
      apiUrl, apiPublic: body.apiPublic === true && body.apiKeySubmitted !== true,
      confirmDuplicate: body.confirmDuplicate === true, requestReview: body.requestReview === true,
      ...(typeof body.rankedOfferId === 'string' && /^[a-f0-9]{64}$/.test(body.rankedOfferId)
        ? { rankedOfferId: body.rankedOfferId } : {}),
      ...(body.scoresOnly === true ? { scoresOnly: true } : {}),
    },
  };
}

export async function startPriorityCheckout({
  submission, stripeMode, stripeKey, origin, requestId, prepareRequest, createSession,
  saveSession, markFailed, isConflict, logFailure, beginDispatch, abandonBeforeDispatch,
  // Optional intake hooks (fast-lane SLA): without them the behaviour is the original checkout.
  findDuplicate, checkIntake, holdForReview,
  // CR-920: async source of the current claiming text offer. Absent = paid text stays closed.
  loadTextOffer,
}) {
  const paused = { status: 503, body: { checkoutPaused: true, error: TEXT_CHECKOUT_PAUSED_MESSAGE } };
  // Image-only orders never touch the text gate, so a failing loader cannot affect them.
  const offer = submission.benchmarks.includes('jevbench')
    ? acceptedTextCheckoutOffer(submission, await loadTextCheckoutOfferSafely(loadTextOffer)) : null;
  const stillOpen = async () => {
    const again = acceptedTextCheckoutOffer(submission, await loadTextCheckoutOfferSafely(loadTextOffer));
    return Boolean(again) && again.id === offer.id && again.capacityPoolId === offer.capacityPoolId;
  };
  if (isPriorityCheckoutPaused(submission.benchmarks, Boolean(offer))) {
    return offer ? { status: 503, body: { checkoutPaused: true, error: SPLIT_FAST_LANE_MESSAGE } } : paused;
  }

  let prepared = null;
  let phase = 'prepare';
  try {
    if (findDuplicate && !submission.confirmDuplicate) {
      phase = 'duplicate';
      const duplicate = await findDuplicate(submission);
      if (duplicate) return { status: 409, body: { duplicate: true, existing_status: duplicate.existing_status, created_at: duplicate.created_at } };
    }
    if (checkIntake) {
      phase = 'intake';
      const intake = await checkIntake(submission);
      if (intake.outcome !== 'ok' || submission.requestReview) {
        if (offer) {
          return { status: 200, body: { intake: {
            outcome: intake.outcome,
            code: intake.code,
            message: 'This Fast Lane offer uses automatic intake. You can send this model to the regular queue.',
            canRequestReview: false,
          } } };
        }
        if (!submission.requestReview) return { status: 200, body: intakeAdvice(intake) };
        phase = 'hold';
        await holdForReview(submission, stripeMode, intake);
        return { status: 200, body: { reviewFirst: true, intake: { outcome: intake.outcome, code: intake.code, message: intake.message }, message: REVIEW_CONFIRMATION } };
      }
      phase = 'prepare';
    }
    if (offer && !await stillOpen()) return paused;
    prepared = await prepareRequest(submission, stripeMode, offer ?? undefined);
    if (offer && !await stillOpen()) {
      if (!prepared.checkoutUrl) await abandonBeforeDispatch?.(prepared.id);
      return paused;
    }
    if (prepared.checkoutUrl) return { status: 200, body: { url: prepared.checkoutUrl } };

    // The durable marker and abandonment compete on the same Accounts row.
    // Once marked, Stripe may have a live session even if no response is saved.
    if (offer && !await beginDispatch?.(prepared.id)) return paused;
    phase = 'stripe';
    const checkout = await createSession({
      id: prepared.id,
      email: submission.email,
      modelName: submission.modelName,
      benchmarks: submission.benchmarks,
      visibility: submission.visibility,
      quote: submission.quote,
      origin,
      key: stripeKey,
      ...(offer ? { offer } : {}),
    });
    phase = 'save';
    await saveSession(prepared.id, checkout.id, checkout.url);
    return { status: 200, body: { url: checkout.url } };
  } catch (error) {
    let markFailedError = false;
    if (prepared && !prepared.checkoutUrl) {
      try { await markFailed(prepared.id); } catch { markFailedError = true; }
    }
    if (isConflict(error)) return { status: 409, body: { error: error.message } };

    const failure = {
      requestId,
      phase,
      errorType: error instanceof Error ? error.name : 'unknown',
      ...(markFailedError ? { markFailedError: true } : {}),
    };
    try { logFailure(failure); } catch {}
    return {
      status: 502,
      body: {
        error: 'Checkout could not be started. Please try again. Reference: ' + requestId,
        requestId,
      },
    };
  }
}

export function verifyStripeSignature(payload, header, secret, nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = 300) {
  if (!Buffer.isBuffer(payload) || typeof header !== 'string' || typeof secret !== 'string' || !secret.startsWith('whsec_')) return false;
  if (header.length > 4096) return false;
  const fields = header.split(',').map((part) => part.split('=', 2));
  const timestamp = fields.find(([k]) => k === 't')?.[1];
  const signatures = fields.filter(([k]) => k === 'v1').map(([, v]) => v).filter((v) => /^[0-9a-f]{64}$/i.test(v || ''));
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) return false;
  const ts = Number(timestamp);
  if (!Number.isSafeInteger(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(Buffer.concat([Buffer.from(`${timestamp}.`), payload])).digest();
  return signatures.some((sig) => {
    const actual = Buffer.from(sig, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

// The payment clock starts at the signed Checkout event's creation time (seconds since the epoch).
// A missing or implausible value returns null so the caller never invents a payment time.
export function paidAtFromStripeEvent(created, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof created !== 'number' || !Number.isSafeInteger(created)) return null;
  if (created < 1_700_000_000 || created > nowSeconds + 300) return null;
  return new Date(created * 1000).toISOString();
}
