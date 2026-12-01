import { createHmac, timingSafeEqual } from 'node:crypto';
import { intakeAdvice, REVIEW_CONFIRMATION } from './priority-intake.mjs';
import { isPriorityCheckoutPaused, textCheckoutOffer, TEXT_CHECKOUT_PAUSED_MESSAGE } from './submission-shared.mjs';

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

// Populate only from the reviewed checkout qualification for this exact route.
const TEXT_CHECKOUT_OFFER = null;

function claimingTextCheckoutOffer() {
  const offer = textCheckoutOffer(TEXT_CHECKOUT_OFFER);
  if (!offer) return null;
  const { capacityPoolId, maxSessions } = TEXT_CHECKOUT_OFFER;
  if (typeof capacityPoolId !== 'string' || !/^[a-f0-9]{64}$/.test(capacityPoolId)
      || !Number.isSafeInteger(maxSessions) || maxSessions < 1) return null;
  return { ...offer, capacityPoolId, maxSessions };
}

export function currentTextCheckoutOffer() {
  const offer = claimingTextCheckoutOffer();
  if (!offer) return null;
  const { capacityPoolId, maxSessions, ...publicOffer } = offer;
  return publicOffer;
}

export function acceptedTextCheckoutOffer({ accessType, apiUrl, visibility, rankedOfferId, scoresOnly }) {
  const offer = claimingTextCheckoutOffer();
  return offer && accessType === 'open_weights' && !apiUrl && visibility === 'public' && rankedOfferId === offer.id
      && (offer.mode === 'scores_only') === (scoresOnly === true)
    ? offer : null;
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
}) {
  const paused = { status: 503, body: { checkoutPaused: true, error: TEXT_CHECKOUT_PAUSED_MESSAGE } };
  const offer = submission.benchmarks.includes('jevbench') ? acceptedTextCheckoutOffer(submission) : null;
  if (isPriorityCheckoutPaused(submission.benchmarks, Boolean(offer))) return paused;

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
    if (offer && !acceptedTextCheckoutOffer(submission)) return paused;
    prepared = await prepareRequest(submission, stripeMode, offer ?? undefined);
    if (offer && !acceptedTextCheckoutOffer(submission)) {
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
