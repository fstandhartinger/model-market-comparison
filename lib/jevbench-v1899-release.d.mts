import type { JevV16ReleaseArtifact, JevV16Categories, JevV16Carry } from './jevbench-v16-release.mjs';

// Later point releases reuse the shared v1.6 board schema, as the existing release adapters do.
// Keep the TypeScript boundary bounded instead of inferring the entire predecessor chain through JS spreads.
export type V1899Release = {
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
export const V1899: 'v1.8.99';
export const E2_REFERENCE_DRAW: string;
export const E2_NEW_DRAW: string;
export const E2_NEW_KEYS: readonly string[];
export function serializeV1899(value: unknown): Uint8Array;
export function readJevbenchV1899ForBoard(root?: string, options?: { candidate?: boolean }): Promise<V1899Release | null>;
export function hasPublishedJevbenchV1899Release(root?: string): Promise<boolean>;
export function v1899PublicationFrom(previous: unknown, root?: string, options?: { candidate?: boolean }): Promise<V1899Release | null>;
export function v1899ArtifactFrom(previous: { artifact: JevV16ReleaseArtifact }): JevV16ReleaseArtifact;
export function withV1899Epochs<T>(board: T, release: V1899Release): T;
export function v1899BoardInput(release: V1899Release): { artifact: JevV16ReleaseArtifact; categories: JevV16Categories };
export function readV1899AllData(root?: string, epoch?: 'e1' | 'e2'): Promise<{ artifact: JevV16ReleaseArtifact; categoryView: ReturnType<typeof import('./jevbench-categories.mjs').jevbenchCategoryView>; previousKeys: string[]; extra: JevV16ReleaseArtifact['systems']; live: boolean } | null>;
export function buildE2V1899Artifact(previous: unknown, source: unknown, equating: unknown, options?: { applyEquating?: boolean; offset?: { I: number; C: number } }): JevV16ReleaseArtifact;
export function buildE2V1899Categories(previous: unknown, source: unknown, artifact: unknown): JevV16Categories;
