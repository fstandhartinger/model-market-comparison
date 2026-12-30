import type { JevV16ReleaseArtifact, JevV16Categories, JevV16Carry } from './jevbench-v16-release.mjs';

// Later point releases reuse the shared v1.6 board schema, as the existing release adapters do.
// Keep the TypeScript boundary bounded instead of inferring the entire predecessor chain through JS spreads.
export type V18183Release = {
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
export const V18183: 'v1.8.183';
export const E2_REFERENCE_DRAW: string;
export const E2_NEW_DRAW: string;
export const E2_NEW_KEYS: readonly string[];
export function serializeV18183(value: unknown): Uint8Array;
export function readJevbenchV18183ForBoard(root?: string, options?: { candidate?: boolean }): Promise<V18183Release | null>;
export function hasPublishedJevbenchV18183Release(root?: string): Promise<boolean>;
export function v18183PublicationFrom(previous: unknown, root?: string, options?: { candidate?: boolean }): Promise<V18183Release | null>;
export function v18183ArtifactFrom(previous: { artifact: JevV16ReleaseArtifact }): JevV16ReleaseArtifact;
export function withV18183Epochs<T>(board: T, release: V18183Release): T;
export function v18183BoardInput(release: V18183Release): { artifact: JevV16ReleaseArtifact; categories: JevV16Categories };
export function readV18183AllData(root?: string, epoch?: 'e1' | 'e2'): Promise<{ artifact: JevV16ReleaseArtifact; categoryView: ReturnType<typeof import('./jevbench-categories.mjs').jevbenchCategoryView>; previousKeys: string[]; extra: JevV16ReleaseArtifact['systems']; live: boolean } | null>;
export function buildE2V18183Artifact(previous: unknown, source: unknown, equating: unknown, options?: { applyEquating?: boolean; offset?: { I: number; C: number } }): JevV16ReleaseArtifact;
export function buildE2V18183Categories(previous: unknown, source: unknown, artifact: unknown): JevV16Categories;
