import type { JevV15Artifact } from './jevbench-v15-preview.mjs';

export function withMeasurementDisplay<T extends Pick<JevV15Artifact, 'systems' | 'board'>>(artifact: T, margins?: Partial<Record<'A' | 'B' | 'C' | 'capability', number>>, priorCost?: Record<string, { new_cost: number; usage?: { tokens_per_decision?: number } }>): T;
export function tokensPerDecision(row: { tokens_per_decision?: number | null; price?: { basis?: unknown }; cost?: { basis?: unknown } }): number | null;
