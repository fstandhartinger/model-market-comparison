import { JevBenchV16Board } from './JevBenchV16Board';
import type { readJevbenchV1831ForBoard } from '../lib/jevbench-v1831-release.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';

type EpochRelease = NonNullable<Awaited<ReturnType<typeof readJevbenchV1831ForBoard>>>;
export function JevPoolEpochBoard({ release }: { release: EpochRelease }) {
  const rev = release.artifact.revision;
  const { board, systems } = release.epoch2;
  const capabilityLeader = systems.find(row => row.key === board.capability.order[0]);
  const compositeLeader = systems.find(row => row.key === board.A.order[0]);
  return <>
    <header className="bh-page-head" data-bh-jev-e2-header>
      <div className="bh-eyebrow">JevBench {rev} · Pool Epoch 2 (Dec 2026+)</div>
      <h1 className="text-3xl font-bold">JevBench — Pool Epoch 2</h1>
      <p className="mt-3">{release.epoch2.roster_count} measured systems · {release.epoch2.n_ranked} Composite-ranked · {release.epoch2.board.capability.order.length} inside the Jev-class caps · d1203 reference scale. {rev === 'v1.8.31'
        ? 'APUS-Reflex-v2.3 and Vera Large 3o are statistically tied: 0.12 Capability points apart, well inside the equating uncertainty. The E1 leaders are being re-measured on E2 and will join in an upcoming addendum; until then this board covers 13 systems.'
        : rev === 'v1.8.32' || rev === 'v1.8.33'
          ? 'Torchcast Decision 31B v1.0 is #1 Capability / #2 Composite A (1.01 points ahead of Vera Large 3o, within equating uncertainty); Torchcast Decision 4B v1.3 is #1 Composite A. APUS-Reflex-v2.3 and Vera Large 3o at #2/#3 are statistically tied: 0.12 Capability points apart. Torchcast 4B, Torchcast 27B and VLX-Decide are within 0.34–0.80 Capability points, inside the equating uncertainty. Remaining E1 leaders and the 15 d1122 reruns are being re-measured for an upcoming addendum.'
          : <>
            {capabilityLeader && <>{capabilityLeader.display} leads Capability. </>}
            {compositeLeader && <>{compositeLeader.display} leads Composite A.</>}
          </>}</p>
      <p className="mt-2 text-sm"><a className="text-accent underline" href="#jev16-method">Method notes</a> · <a className="text-accent underline" href={`/api/jevbench/${rev}/epoch-2`}>Aggregate JSON</a></p>
    </header>
    <JevBenchV16Board artifact={release.epoch2} sha256={release.epoch2Sha256}
      categories={release.epoch2Categories} categoriesSha256={release.epoch2CategoriesSha256}
      carry={{ ...release.carry, rows: [] }} carrySha256={release.carrySha256} previousKeys={[]} scope="all"
      allDataVersion={`${rev}-e2`}
      comparisonCategories={jevbenchCategoryView(rev, release.epoch2.systems.map((row: { key: string }) => row.key), { artifact: release.epoch2Categories })} />
  </>;
}
