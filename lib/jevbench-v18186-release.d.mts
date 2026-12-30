import type { JevV16ReleaseArtifact, JevV16Categories, JevV16Carry } from './jevbench-v16-release.mjs';

// Later point releases reuse the shared v1.6 board schema, as the existing release adapters do.
// Keep the TypeScript boundary bounded instead of inferring the entire predecessor chain through JS spreads.
export type V18186Release = {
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
export const V18186: 'v1.8.186';
export const E1_REPRICED_KEYS: readonly string[];
export const E2_RELABELLED_KEYS: readonly string[];
export function serializeV18186(value: unknown): Uint8Array;
export function readJevbenchV18186ForBoard(root?: string, options?: { candidate?: boolean }): Promise<V18186Release | null>;
export function hasPublishedJevbenchV18186Release(root?: string): Promise<boolean>;
export function v18186PublicationFrom(previous: unknown, root?: string, options?: { candidate?: boolean }): Promise<V18186Release | null>;
export function v18186ArtifactFrom(previous: { artifact: JevV16ReleaseArtifact }, addendum: unknown): JevV16ReleaseArtifact;
export function repriceE1V18186(artifact: JevV16ReleaseArtifact, addendum: unknown): JevV16ReleaseArtifact;
export function withV18186Epochs<T>(board: T, release: V18186Release): T;
export function v18186BoardInput(release: V18186Release): { artifact: JevV16ReleaseArtifact; categories: JevV16Categories };
export function readV18186AllData(root?: string, epoch?: 'e1' | 'e2'): Promise<{ artifact: JevV16ReleaseArtifact; categoryView: ReturnType<typeof import('./jevbench-categories.mjs').jevbenchCategoryView>; previousKeys: string[]; extra: JevV16ReleaseArtifact['systems']; live: boolean } | null>;
export function buildE2V18186Artifact(previous: unknown, addendum: unknown): JevV16ReleaseArtifact;
export function buildE2V18186Categories(previous: unknown, artifact: unknown): JevV16Categories;
