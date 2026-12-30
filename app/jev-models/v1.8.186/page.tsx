import { notFound } from 'next/navigation';
import { readJevbenchV18186ForBoard } from '../../../lib/jevbench-v18186-release.mjs';
import { JevPoolEpochSwitcher } from '../../../components/JevPoolEpochSwitcher';
import { JevBenchArchiveBoard } from '../../../components/JevBenchArchiveBoard';
import { JevBenchReleaseVersionNav } from '../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../components/PageJsonLd';
import { jevbenchCategoryView } from '../../../lib/jevbench-categories.mjs';
import { seoTitle } from '../../../lib/seo';

export const metadata = {
  title: seoTitle('JevBench v1.8.186 · Pool Epoch 1'),
  description: 'JevBench v1.8.186 Pool Epoch 1 archive on the v1.6.0 scale. Four rows that had no price now have an estimated price and a rank; every other score and cost is unchanged. Paired with the separate Pool Epoch 2 board.',
  alternates: { canonical: '/jev-models/v1.8.186' },
};

export default async function JevModelsV18186Page() {
  const release = await readJevbenchV18186ForBoard();
  if (!release) notFound();
  return <>
    <PageJsonLd meta={metadata} />
    <JevBenchReleaseVersionNav active="v1.8.186" />
    <JevPoolEpochSwitcher epoch="e1" basePath="/jev-models/v1.8.186" />
    <div role="tabpanel" id="jev-epoch-panel" aria-labelledby="jev-epoch-e1">
      <header className="bh-page-head" data-bh-jev16-release-header>
        <h1 className="text-3xl font-bold">JevBench v1.8.186 · Pool Epoch 1</h1>
        <p className="mt-3">The v1.6.0 reference scale. Four rows measured in October had no price and now have one, so they are ranked: jevora-9b-v1, Kev-9B v2, PurpleMIST-Flash-1.0 and RYOTIDE-Gemma. No model was measured again. Every other score and cost is unchanged; ranks below the four rows move down.</p>
        <a className="text-accent underline" href="/api/jevbench/v1.8.186">Aggregate results JSON</a>
      </header>
      <JevBenchArchiveBoard version="v1.8.186" artifact={release.boardArtifact} categories={release.categories} sha256={release.sha256}
        categoriesSha256={release.categoriesSha256} carry={{ ...release.carry, rows: [] }} carrySha256={release.carrySha256}
        previousKeys={release.previous.artifact.systems.map((row: { key: string }) => row.key)} scope="all"
        comparisonCategories={jevbenchCategoryView('v1.8.186', release.artifact.systems.map((row: { key: string }) => row.key), { artifact: release.categories })} />
    </div>
    <JevHistoryLazy />
  </>;
}
