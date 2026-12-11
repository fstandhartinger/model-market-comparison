import { notFound } from 'next/navigation';
import { readJevbenchV1831ForBoard } from '../../../lib/jevbench-v1831-release.mjs';
import { JevPoolEpochSwitcher } from '../../../components/JevPoolEpochSwitcher';
import { JevPoolEpochBoard } from '../../../components/JevPoolEpochBoard';
import { JevBenchArchiveBoard } from '../../../components/JevBenchArchiveBoard';
import { JevBenchReleaseVersionNav } from '../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { jevbenchCategoryView } from '../../../lib/jevbench-categories.mjs';
import { seoTitle } from '../../../lib/seo';

export const metadata = { title: seoTitle('JevBench v1.8.31 · Pool Epoch 2'),
  description: 'Separate Pool Epoch 2 (Dec 2026+) leaderboard, referenced to d1203. Pool Epoch 1 scores, costs and ranks are preserved.',
  alternates: { canonical: '/jev-models/v1.8.31' } };
export default async function JevModelsV1831Page({ searchParams }: { searchParams?: Promise<{ epoch?: string }> }) {
  const release = await readJevbenchV1831ForBoard();
  if (!release) notFound();
  const epoch = (await searchParams)?.epoch === 'e2' ? 'e2' : 'e1';
  return <>
    <JevBenchReleaseVersionNav active="v1.8.31" />
    <JevPoolEpochSwitcher epoch={epoch} basePath="/jev-models/v1.8.31" />
    <div role="tabpanel" id="jev-epoch-panel" aria-labelledby={`jev-epoch-${epoch}`}>
      {epoch === 'e2' ? <JevPoolEpochBoard release={release} /> : <>
        <header className="bh-page-head"><h1 className="text-3xl font-bold">JevBench v1.8.31 · Pool Epoch 1</h1>
          <p className="mt-3">The v1.6.0 reference scale, with every published score, cost and rank unchanged.</p>
          <a className="text-accent underline" href="/api/jevbench/v1.8.31">Aggregate results JSON</a>
        </header>
        <JevBenchArchiveBoard version="v1.8.31" artifact={release.boardArtifact} categories={release.categories} sha256={release.sha256}
          categoriesSha256={release.categoriesSha256} carry={{ ...release.carry, rows: [] }} carrySha256={release.carrySha256}
          previousKeys={release.previous.artifact.systems.map((row: { key: string }) => row.key)} scope="all"
          comparisonCategories={jevbenchCategoryView('v1.8.31', release.artifact.systems.map((row: { key: string }) => row.key), { artifact: release.categories })} />
      </>}
    </div>
    <JevHistoryLazy />
  </>;
}
