import type { ClaimingTextCheckoutOffer, TextCheckoutOffer } from './submission-shared.mjs';

export type PriorityBenchmark = 'jevbench' | 'imagejevbench';
export type PriorityTier = 'api_or_small_open' | 'large_open_gpu';
export type PriorityQuote = { currency: 'usd'; unitAmount: number; quantity: number; totalAmount: number };
export type PrioritySubmission = {
  submissionId: string; email: string; modelName: string; modelLink: string; codeLink: string;
  accessType: 'open_weights' | 'api_endpoint'; accessInstructions: string; notes: string;
  pricingTier: PriorityTier; benchmarks: PriorityBenchmark[]; visibility: 'public' | 'private'; quote: PriorityQuote;
  apiUrl: string; apiPublic: boolean; confirmDuplicate: boolean; requestReview: boolean; rankedOfferId?: string; scoresOnly?: true;
};
export function quotePriorityEvaluation(input: { benchmarks: PriorityBenchmark[]; pricingTier: PriorityTier }): PriorityQuote | null;
export function validatePrioritySubmission(body: unknown): { ok: true; value: PrioritySubmission } | { ok: false; error: string };
export type TextEligibilityRow = {
  published_at: Date | string; status: string; eligible_complete_orders: number; valid_until: Date | string;
  readback_sha256: string; offer: unknown;
};
export type TextEligibilityDecision = { open: boolean; reason: string; offer?: ClaimingTextCheckoutOffer };
export const TEXT_ELIGIBILITY_MAX_AGE_MS: number;
export const TEXT_ELIGIBILITY_CLOCK_SKEW_MS: number;
export function evaluateTextEligibility(row: TextEligibilityRow | null | undefined, pendingPaidText: number, now?: number): TextEligibilityDecision;
export function resolveTextCheckoutGate(deps: {
  readLatestRow: () => Promise<TextEligibilityRow | null>;
  countPendingPaidText: (row: TextEligibilityRow) => Promise<number>;
  now?: number;
}): Promise<TextEligibilityDecision>;
export function resolveTextCheckoutOffer(deps: Parameters<typeof resolveTextCheckoutGate>[0]): Promise<ClaimingTextCheckoutOffer | null>;
export function loadTextCheckoutOfferSafely(load?: () => Promise<ClaimingTextCheckoutOffer | null>): Promise<ClaimingTextCheckoutOffer | null>;
export function currentTextCheckoutOffer(loaded: ClaimingTextCheckoutOffer | null | undefined): TextCheckoutOffer | null;
export function acceptedTextCheckoutOffer(input: Pick<PrioritySubmission, 'accessType' | 'apiUrl' | 'visibility' | 'rankedOfferId' | 'scoresOnly'>, loaded: ClaimingTextCheckoutOffer | null | undefined): ClaimingTextCheckoutOffer | null;
export function startPriorityCheckout(input: {
  submission: PrioritySubmission;
  stripeMode: 'test' | 'live';
  stripeKey: string;
  origin: string;
  requestId: string;
  prepareRequest: (submission: PrioritySubmission, mode: 'test' | 'live', offer?: ClaimingTextCheckoutOffer) => Promise<{ id: string; checkoutUrl: string | null }>;
  createSession: (input: {
    id: string; email: string; modelName: string; benchmarks: PriorityBenchmark[];
    visibility: 'public' | 'private'; quote: PriorityQuote; origin: string; key: string; offer?: TextCheckoutOffer;
  }) => Promise<{ id: string; url: string }>;
  saveSession: (requestId: string, sessionId: string, url: string) => Promise<unknown>;
  markFailed: (requestId: string) => Promise<unknown>;
  beginDispatch?: (requestId: string) => Promise<boolean>;
  abandonBeforeDispatch?: (requestId: string) => Promise<boolean>;
  isConflict: (error: unknown) => boolean;
  loadTextOffer?: () => Promise<ClaimingTextCheckoutOffer | null>;
  findDuplicate?: (submission: PrioritySubmission) => Promise<{ existing_status: string; created_at: string } | null>;
  checkIntake?: (submission: PrioritySubmission) => Promise<{ outcome: 'ok' | 'needs_review' | 'over_cap'; code: string; message: string }>;
  holdForReview?: (submission: PrioritySubmission, mode: 'test' | 'live', intake: Record<string, unknown>) => Promise<unknown>;
  logFailure: (failure: { requestId: string; phase: 'duplicate' | 'intake' | 'hold' | 'prepare' | 'stripe' | 'save'; errorType: string; markFailedError?: true }) => void;
}): Promise<
  | { status: 200; body: { url: string } }
  | { status: 200; body: { intake: { outcome: string; code: string; message: string; canRequestReview: boolean; reviewLabel?: string } } }
  | { status: 200; body: { reviewFirst: true; intake: { outcome: string; code: string; message: string }; message: string } }
  | { status: 409; body: { duplicate: true; existing_status: string; created_at: string } }
  | { status: 409; body: { error: string } }
  | { status: 502; body: { error: string; requestId: string } }
  | { status: 503; body: { checkoutPaused: true; error: string } }
>;
export function verifyStripeSignature(payload: Buffer, header: string | null, secret: string | null, nowSeconds?: number, toleranceSeconds?: number): boolean;
export function paidAtFromStripeEvent(created: unknown, nowSeconds?: number): string | null;
export const PRIORITY_PRICES_CENTS: Readonly<Record<PriorityTier, number>>;
export const PRIORITY_BENCHMARKS: readonly PriorityBenchmark[];
