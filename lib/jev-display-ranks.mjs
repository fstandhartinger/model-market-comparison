// Display positions only. Published scores, eligibility and official ranks remain in the artifact.
export const DISPLAY_RANK_NOTE = 'Numbers show score positions within each group; ties share a number. Measurement and scale-conversion details are in ⓘ.';
export const displayRankLast = row => row.listing === 'wrapper' || row.listing === 'ensemble' || row.listing === 'partial' || !Number.isFinite(row.cost?.usd_per_1000) ||
  !Number.isFinite(row.jevbench_score ?? row.score ?? row.capability ?? row.scores?.A);
export function displayRanks(rows, scoreOf, metric = 'A', revision) {
  const ordered = [...rows].sort((a, b) => Number(displayRankLast(a)) - Number(displayRankLast(b)) ||
    (scoreOf(b) ?? -Infinity) - (scoreOf(a) ?? -Infinity) || a.display.localeCompare(b.display));
  const ranks = new Map();
  let first;
  let rank = 1;
  const publishedRank = row => row.shared_ranks?.[metric] ?? (metric === 'A' ? row.rank : null);
  ordered.forEach((row, index) => {
    const sameGroup = first && displayRankLast(first) === displayRankLast(row);
    const tied = sameGroup && (Number.isFinite(scoreOf(row)) && scoreOf(row) === scoreOf(first) ||
      publishedRank(row) != null && publishedRank(row) === publishedRank(first));
    if (!tied) { first = row; rank = index + 1; }
    ranks.set(row.key, String(row.shared_ranks?.[metric] ?? rank));
  });
  return { ordered, ranks };
}
