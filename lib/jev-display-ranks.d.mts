type DisplayRow = { key: string; display: string; ranked: boolean; rank?: number | null; shared_ranks?: Partial<Record<string, number | null>>; jevbench_score?: number | null; score?: number | null; capability?: number | null; listing: string; cost?: { usd_per_1000?: number | null }; epoch_conversion?: string; epoch_ties?: Partial<Record<string, string>>; leader_status?: Partial<Record<string, string>>; draw?: { release?: string; status?: string } | null; draw_tag?: { release?: string } | null };
export const DISPLAY_RANK_NOTE: string;
export function displayRankLast(row: DisplayRow): boolean;
export function displayRanks<T extends DisplayRow>(rows: T[], scoreOf: (row: T) => number | null | undefined, metric?: string, revision?: string): { ordered: T[]; ranks: Map<string, string> };
