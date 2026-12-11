import { JevBenchV16Board } from './JevBenchV16Board';
import type { readJevbenchV1831ForBoard } from '../lib/jevbench-v1831-release.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';

type EpochRelease = NonNullable<Awaited<ReturnType<typeof readJevbenchV1831ForBoard>>>;
export function JevPoolEpochBoard({ release }: { release: EpochRelease }) {
  return <>
    <header className="bh-page-head" data-bh-jev-e2-header>
      <div className="bh-eyebrow">JevBench v1.8.31 · Pool Epoch 2 (Dec 2026+)</div>
      <h1 className="text-3xl font-bold">JevBench — Pool Epoch 2</h1>
      <p className="mt-3">13 measured systems · 12 Composite-ranked · 11 inside the Jev-class caps · d1203 reference scale. APUS-Reflex-v2.3 and Vera Large 3o are statistically tied: 0.12 Capability points apart, well inside the equating uncertainty. The E1 leaders are being re-measured on E2 and will join in an upcoming addendum; until then this board covers 13 systems.</p>
      <p className="mt-2 text-sm"><a className="text-accent underline" href="#jev16-method">Method notes</a> · <a className="text-accent underline" href="/api/jevbench/v1.8.31/epoch-2">Aggregate JSON</a></p>
    </header>
    <JevBenchV16Board artifact={release.epoch2} sha256={release.epoch2Sha256}
      categories={release.epoch2Categories} categoriesSha256={release.epoch2CategoriesSha256}
      carry={{ ...release.carry, rows: [] }} carrySha256={release.carrySha256} previousKeys={[]} scope="all"
      allDataVersion="v1.8.31-e2"
      comparisonCategories={jevbenchCategoryView('v1.8.31', release.epoch2.systems.map((row: { key: string }) => row.key), { artifact: release.epoch2Categories })} />
  </>;
}
