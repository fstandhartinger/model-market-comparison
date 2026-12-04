// CR-251: constants and tiny pure helpers shared by the /submit form (browser) and the server. No node imports.
export const FOLLOWUP_BENCHMARKS = Object.freeze(['jevbench', 'imagejevbench', 'audiojevbench']);
export const BENCHMARK_LABELS = Object.freeze({ jevbench: 'JevBench', imagejevbench: 'ImageJevBench', audiojevbench: 'AudioJevBench' });
/** The fast lane covers these two; AudioJevBench joins the regular queue. */
export const FAST_LANE_BENCHMARKS = Object.freeze(['jevbench', 'imagejevbench']);
export const SPLIT_FAST_LANE_MESSAGE = 'Place separate Fast Lane orders for JevBench and ImageJevBench. Select one benchmark to continue to checkout.';
export const TEXT_CHECKOUT_PAUSED_MESSAGE = 'Paid JevBench text evaluations are temporarily paused. You can still submit to the free queue or choose ImageJevBench on its own for paid evaluation.';

// One reviewed offer can open public JevBench text checkout. Self-hosted (open-weight) submissions always qualify; API-served
// submissions qualify only when a scores-only offer carries apiEndpoints: true (CR-931, default off).
export function textCheckoutOffer(offer, now = Date.now()) {
  if (!offer || !/^[a-f0-9]{64}$/.test(offer.id)) return null;
  const closesAt = Date.parse(offer.closesAt);
  // Stripe allows expiration from 30 minutes to 24 hours after session creation.
  const remaining = closesAt - now;
  if (!Number.isFinite(remaining) || remaining <= 35 * 60 * 1000 || remaining > 24 * 60 * 60 * 1000) return null;
  const expiresAt = Math.floor(closesAt / 1000);
  if (offer.mode === 'scores_only' && !Object.hasOwn(offer, 'comparisonDate')) {
    return { id: offer.id, mode: offer.mode, expiresAt, ...(offer.apiEndpoints === true ? { apiEndpoints: true } : {}) };
  }
  if (Object.hasOwn(offer, 'mode') || !/^\d{4}-\d{2}-\d{2}$/.test(offer.comparisonDate)) return null;
  const comparisonDate = Date.parse(offer.comparisonDate);
  if (!Number.isFinite(comparisonDate) || comparisonDate <= closesAt
      || new Date(comparisonDate).toISOString().slice(0, 10) !== offer.comparisonDate) return null;
  return { id: offer.id, comparisonDate: offer.comparisonDate, expiresAt };
}

export const isPriorityCheckoutPaused = (benchmarks, textOfferAccepted = false) =>
  benchmarks.includes('jevbench') && (!textOfferAccepted || benchmarks.includes('imagejevbench'));
// N183: the one rule /submit uses to offer paid JevBench text checkout for a submission. test/n183-offer-consistency pins it
// to the server's acceptedTextCheckoutOffer for every submission type /submit offers, so the form can never show an option
// that checkout refuses (Inola BF38CC72, #116536).
export const textOfferAdmitsApi = (offer) => offer?.mode === 'scores_only' && offer.apiEndpoints === true;
export function textOfferForSubmission(offer, { benchmarks, apiUrl }) {
  if (!offer || !Array.isArray(benchmarks) || !benchmarks.includes('jevbench')) return null;
  return typeof apiUrl !== 'string' || apiUrl.trim() === '' || textOfferAdmitsApi(offer) ? offer : null;
}
/** Models ranked below this get the slower-schedule notice. */
export const TOP_RANK_CUTOFF = 10;

export const fastLaneSubset = (benchmarks) => FAST_LANE_BENCHMARKS.filter((b) => Array.isArray(benchmarks) && benchmarks.includes(b));
export const followupValue = (o) => `${o.benchmark}:${o.key}`;

/** True when the earlier version sits outside the top 10 and the slower re-evaluation schedule applies. */
export const outsideTopTen = (rank) => Number.isInteger(rank) && rank > TOP_RANK_CUTOFF;

export function slowScheduleNotice(rank) {
  if (!outsideTopTen(rank)) return null;
  return `Heads-up: the earlier version is ranked #${rank}, outside the top 10 on the composite score. We re-evaluate the top 10 with every release and the rest of the leaderboard on a slower schedule, so the new version may take a while. We apologise — otherwise we couldn't keep up with the number of submissions and our short release cycles. If you need it sooner, choose the fast lane below.`;
}
