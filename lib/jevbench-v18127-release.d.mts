import type { JevV16ReleaseArtifact, JevV16Categories, JevV16Carry } from './jevbench-v16-release.mjs';

// Later point releases reuse the shared v1.6 board schema, as the existing release adapters do.
// Keep the TypeScript boundary bounded instead of inferring the entire predecessor chain through JS spreads.
export type V18127Release = {
  artifact: JevV16ReleaseArtifact;
  boardArtifact: JevV16ReleaseArtifact;
  bytes: Uint8Array;
  sha256: string;
  categories: JevV16Categories;
  categoriesSha256: string;
  carry: JevV16Carry;
  carrySha256: string;
  epoch2: JevV16ReleaseArtifact;
  epoch2Sha256: string;
  epoch2Categories: JevV16Categories;
  epoch2CategoriesSha256: string;
  previous: { artifact: JevV16ReleaseArtifact; sha256: string };
};
export const V18127: 'v1.8.127';
export const E2_REFERENCE_DRAW: string;
export const E2_NEW_DRAW: string;
export const E2_NEW_KEYS: readonly string[];
export function serializeV18127(value: unknown): Uint8Array;
export function readJevbenchV18127ForBoard(root?: string, options?: { candidate?: boolean }): Promise<V18127Release | null>;
export function hasPublishedJevbenchV18127Release(root?: string): Promise<boolean>;
export function v18127PublicationFrom(previous: unknown, root?: string, options?: { candidate?: boolean }): Promise<V18127Release | null>;
export function v18127ArtifactFrom(previous: { artifact: JevV16ReleaseArtifact }): JevV16ReleaseArtifact;
export function withV18127Epochs<T>(board: T, release: V18127Release): T;
export function v18127BoardInput(release: V18127Release): { artifact: JevV16ReleaseArtifact; categories: JevV16Categories };
export function readV18127AllData(root?: string, epoch?: 'e1' | 'e2'): Promise<{ artifact: JevV16ReleaseArtifact; categoryView: ReturnType<typeof import('./jevbench-categories.mjs').jevbenchCategoryView>; previousKeys: string[]; extra: JevV16ReleaseArtifact['systems']; live: boolean } | null>;
export function buildE2V18127Artifact(previous: unknown, source: unknown, equating: unknown, options?: { applyEquating?: boolean; offset?: { I: number; C: number } }): JevV16ReleaseArtifact;
export function buildE2V18127Categories(previous: unknown, source: unknown, artifact: unknown): JevV16Categories;
export const V18127_TEXT_CORRECTIONS: Record<string, { replace?: readonly [string, string]; append?: string }>;
