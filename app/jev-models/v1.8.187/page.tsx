import { notFound } from 'next/navigation';
import { readJevbenchV18187ForBoard } from '../../../lib/jevbench-v18187-release.mjs';
import { JevPoolEpochSwitcher } from '../../../components/JevPoolEpochSwitcher';
import { JevBenchArchiveBoard } from '../../../components/JevBenchArchiveBoard';
import { JevBenchReleaseVersionNav } from '../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../components/PageJsonLd';
import { jevbenchCategoryView } from '../../../lib/jevbench-categories.mjs';
import { seoTitle } from '../../../lib/seo';

export const metadata = {
  title: seoTitle('JevBench v1.8.187 · Pool Epoch 1'),
  description: 'JevBench v1.8.187 Pool Epoch 1 archive on the v1.6.0 scale, with every score, cost and rank as in v1.8.186, paired with the separate Pool Epoch 2 board.',
  alternates: { canonical: '/jev-models/v1.8.187' },
};

export default async function JevModelsV18187Page() {
  const release = await readJevbenchV18187ForBoard();
  if (!release) notFound();
  return <>
    <PageJsonLd meta={metadata} />
    <JevBenchReleaseVersionNav active="v1.8.187" />
    <JevPoolEpochSwitcher epoch="e1" basePath="/jev-models/v1.8.187" />
    <div role="tabpanel" id="jev-epoch-panel" aria-labelledby="jev-epoch-e1">
      <header className="bh-page-head" data-bh-jev16-release-header>
        <h1 className="text-3xl font-bold">JevBench v1.8.187 · Pool Epoch 1</h1>
        <p className="mt-3">The v1.6.0 reference scale, with every score, cost and rank as in v1.8.186. That release added a price and a rank to four rows from October.</p>
        <a className="text-accent underline" href="/api/jevbench/v1.8.187">Aggregate results JSON</a>
      </header>
      <JevBenchArchiveBoard version="v1.8.187" artifact={release.boardArtifact} categories={release.categories} sha256={release.sha256}
        categoriesSha256={release.categoriesSha256} carry={{ ...release.carry, rows: [] }} carrySha256={release.carrySha256}
        previousKeys={release.previous.artifact.systems.map((row: { key: string }) => row.key)} scope="all"
        comparisonCategories={jevbenchCategoryView('v1.8.187', release.artifact.systems.map((row: { key: string }) => row.key), { artifact: release.categories })} />
    </div>
    <JevHistoryLazy />
  </>;
}
