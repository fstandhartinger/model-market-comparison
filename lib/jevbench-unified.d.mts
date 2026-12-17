import type { JevV16ReleaseArtifact, JevV16Categories, JevV16Carry } from './jevbench-v16-release.mjs';
import type { jevbenchCategoryView } from './jevbench-categories.mjs';
import type { JevScope } from './jevbench-scope.mjs';

export const UNIFIED_BOARD_VERSION: 'board-unified';
/** Extra fields on every unified board row. */
export type UnifiedRankFields = {
  shared_ranks: Record<'A' | 'B' | 'C' | 'capability', number | null>;
  rank_note?: string | null;
  scale_estimate?: string;
};
export type UnifiedJevbenchBoard = {
  artifact: JevV16ReleaseArtifact;
  shift: { intelligence: number; calibration: number; speed: number; cost: number };
  references: Array<{ key: string; display: string; pinned: boolean; e1Capability: number; e2Capability: number; e1Composite: number;
    e2Composite: number; capabilityResidual: number; compositeResidual: number }>;
  categories: JevV16Categories;
  categoryView: ReturnType<typeof jevbenchCategoryView>;
  carry: JevV16Carry;
  sha256: string;
  carrySha256: string;
  categoriesSha256: string;
};
export function readUnifiedJevbench(root?: string): Promise<UnifiedJevbenchBoard | null>;
export function scopeUnifiedJevbench(unified: UnifiedJevbenchBoard, scope?: JevScope): UnifiedJevbenchBoard;
