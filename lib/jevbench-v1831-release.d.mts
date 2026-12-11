import type { JevV16ReleaseArtifact, JevV16Categories, JevV16Carry } from './jevbench-v16-release.mjs';

// Later point releases reuse the shared v1.6 board schema, as the existing release adapters do.
// Keep the TypeScript boundary bounded instead of inferring the entire predecessor chain through JS spreads.
export type V1831Release = {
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
export const V1831: 'v1.8.31';
export const E2_REFERENCE_DRAW: string;
export const E2_ANCHOR_KEYS: readonly string[];
export const E2_EXISTING_KEYS: readonly string[];
export const E2_UNPRICED_KEY: string;
export const E2_E1_NOTE: string;
export function serializeV1831(value: unknown): Uint8Array;
export function readJevbenchV1831ForBoard(root?: string, options?: { candidate?: boolean }): Promise<V1831Release | null>;
export function hasPublishedJevbenchV1831Release(root?: string): Promise<boolean>;
export function v1831PublicationFrom(previous: unknown, root?: string, options?: { candidate?: boolean }): Promise<V1831Release | null>;
export function v1831ArtifactFrom(previous: { artifact: JevV16ReleaseArtifact }): JevV16ReleaseArtifact;
export function withV1831EpochLabels<T extends { systems: unknown[] }>(artifact: T): T;
export function withV1831Epochs<T>(board: T, release: V1831Release): T;
export function v1831BoardInput(release: V1831Release): { artifact: JevV16ReleaseArtifact; categories: JevV16Categories };
export function readV1831AllData(root?: string, epoch?: 'e1' | 'e2'): Promise<{ artifact: JevV16ReleaseArtifact; categoryView: ReturnType<typeof import('./jevbench-categories.mjs').jevbenchCategoryView>; previousKeys: string[]; extra: JevV16ReleaseArtifact['systems']; live: boolean } | null>;
