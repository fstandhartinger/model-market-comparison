export type FollowupBenchmark = 'jevbench' | 'imagejevbench' | 'audiojevbench';
export type FollowupOption = { benchmark: FollowupBenchmark; key: string; name: string; rank: number };
export const FOLLOWUP_BENCHMARKS: readonly FollowupBenchmark[];
export const BENCHMARK_LABELS: Readonly<Record<FollowupBenchmark, string>>;
export const FAST_LANE_BENCHMARKS: readonly ('jevbench' | 'imagejevbench')[];
export const SPLIT_FAST_LANE_MESSAGE: string;
export const TEXT_CHECKOUT_PAUSED_MESSAGE: string;
export type TextCheckoutOffer =
  | { id: string; comparisonDate: string; expiresAt: number; mode?: never }
  | { id: string; mode: 'scores_only'; expiresAt: number; comparisonDate?: never; apiEndpoints?: true };
export type ClaimingTextCheckoutOffer = TextCheckoutOffer & { capacityPoolId: string; maxSessions: number };
export function textCheckoutOffer(
  offer: ({ id: string; closesAt: string } & ({ comparisonDate: string } | { mode: 'scores_only'; apiEndpoints?: boolean })) | null,
  now?: number,
): TextCheckoutOffer | null;
export function textOfferAdmitsApi(offer: TextCheckoutOffer | null | undefined): boolean;
export function textOfferForSubmission<T extends TextCheckoutOffer>(offer: T | null | undefined, submission: { benchmarks: readonly string[]; apiUrl?: string }): T | null;
export function isPriorityCheckoutPaused(benchmarks: readonly string[], textOfferAccepted?: boolean): boolean;
export const TOP_RANK_CUTOFF: number;
export function fastLaneSubset(benchmarks: readonly string[]): ('jevbench' | 'imagejevbench')[];
export function followupValue(o: { benchmark: string; key: string }): string;
export function outsideTopTen(rank: unknown): boolean;
export function slowScheduleNotice(rank: unknown): string | null;
