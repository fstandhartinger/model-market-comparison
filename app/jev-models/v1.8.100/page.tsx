import { notFound } from 'next/navigation';
import { readJevbenchV18100ForBoard } from '../../../lib/jevbench-v18100-release.mjs';
import { JevPoolEpochSwitcher } from '../../../components/JevPoolEpochSwitcher';
import { JevBenchArchiveBoard } from '../../../components/JevBenchArchiveBoard';
import { JevBenchReleaseVersionNav } from '../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../components/PageJsonLd';
import { jevbenchCategoryView } from '../../../lib/jevbench-categories.mjs';
import { seoTitle } from '../../../lib/seo';

export const metadata = {
  title: seoTitle('JevBench v1.8.100 · Pool Epoch 1'),
  description: 'JevBench v1.8.100 Pool Epoch 1 archive on the v1.6.0 scale, with every published score, cost and rank unchanged, paired with the separate Pool Epoch 2 board.',
  alternates: { canonical: '/jev-models/v1.8.100' },
};

export default async function JevModelsV18100Page() {
  const release = await readJevbenchV18100ForBoard();
  if (!release) notFound();
  return <>
    <PageJsonLd meta={metadata} />
    <JevBenchReleaseVersionNav active="v1.8.100" />
    <JevPoolEpochSwitcher epoch="e1" basePath="/jev-models/v1.8.100" />
    <div role="tabpanel" id="jev-epoch-panel" aria-labelledby="jev-epoch-e1">
      <header className="bh-page-head" data-bh-jev16-release-header>
        <h1 className="text-3xl font-bold">JevBench v1.8.100 · Pool Epoch 1</h1>
        <p className="mt-3">The v1.6.0 reference scale, with every published score, cost and rank unchanged.</p>
        <a className="text-accent underline" href="/api/jevbench/v1.8.100">Aggregate results JSON</a>
      </header>
      <JevBenchArchiveBoard version="v1.8.100" artifact={release.boardArtifact} categories={release.categories} sha256={release.sha256}
        categoriesSha256={release.categoriesSha256} carry={{ ...release.carry, rows: [] }} carrySha256={release.carrySha256}
        previousKeys={release.previous.artifact.systems.map((row: { key: string }) => row.key)} scope="all"
        comparisonCategories={jevbenchCategoryView('v1.8.100', release.artifact.systems.map((row: { key: string }) => row.key), { artifact: release.categories })} />
    </div>
    <JevHistoryLazy />
  </>;
}
