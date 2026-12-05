import { reconcileScoreModelIds, restoreReviewedMeasuredJoins } from './benchmark-scores.mjs';
import { joinCodingAgentV21Observations } from './coding-agent-join.mjs';

// Keep the build and its source-validation gate on the same identity pipeline.
// Preserve reconciliation diagnostics so the builder can still report withheld rows.
export function prepareBenchmarkScoreSnapshot(snapshot, models, identityMap) {
  const reconciled = reconcileScoreModelIds(restoreReviewedMeasuredJoins(snapshot, models, identityMap), models);
  return { ...reconciled, snapshot: joinCodingAgentV21Observations(reconciled.snapshot, models) };
}
