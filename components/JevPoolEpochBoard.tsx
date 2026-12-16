import { withMeasurementDisplay } from '../lib/jevbench-measurement-display.mjs';
import { JevBenchV16Board } from './JevBenchV16Board';
import type { readJevbenchV1831ForBoard } from '../lib/jevbench-v1831-release.mjs';
import { jevbenchCategoryView } from '../lib/jevbench-categories.mjs';

type EpochRelease = NonNullable<Awaited<ReturnType<typeof readJevbenchV1831ForBoard>>>;
export function JevPoolEpochBoard({ release }: { release: EpochRelease }) {
  const rev = release.artifact.revision;
  const { board, systems } = withMeasurementDisplay(release.epoch2);
  const capabilityLeader = systems.find(row => row.key === board.capability.order[0]);
  const compositeLeader = systems.find(row => row.key === board.A.order[0]);
  return <>
    <header className="bh-page-head" data-bh-jev-e2-header>
      <div className="bh-eyebrow">JevBench {rev} · Pool Epoch 2 (Dec 2026+)</div>
      <h1 className="text-3xl font-bold">JevBench — Pool Epoch 2</h1>
      <p className="mt-3">{release.epoch2.roster_count} measured systems · {release.epoch2.n_ranked} Composite-ranked · {board.capability.order.length} inside the Jev-class caps · d1203 reference scale.</p>
      {capabilityLeader && <p className="bh-muted mt-2 text-sm" data-bh-jev-capability-leader>
        <strong>Capability.</strong> {board.capability.leader_wording ?? `${capabilityLeader.display} leads Capability.`}
      </p>}
      {compositeLeader && <p className="bh-muted mt-2 text-sm" data-bh-jev-composite-leader>
        <strong>Composite A.</strong> {board.A.leader_wording ?? `${compositeLeader.display} leads Composite A.`}
      </p>}
      <p className="mt-2 text-sm"><a className="text-accent underline" href="#jev16-method">Method notes</a> · <a className="text-accent underline" href={`/api/jevbench/${rev}/epoch-2`}>Aggregate JSON</a></p>
    </header>
    <JevBenchV16Board artifact={release.epoch2} sha256={release.epoch2Sha256}
      categories={release.epoch2Categories} categoriesSha256={release.epoch2CategoriesSha256}
      carry={{ ...release.carry, rows: [] }} carrySha256={release.carrySha256} previousKeys={[]} scope="all"
      allDataVersion={`${rev}-e2`}
      comparisonCategories={jevbenchCategoryView(rev, release.epoch2.systems.map((row: { key: string }) => row.key), { artifact: release.epoch2Categories })} />
  </>;
}
