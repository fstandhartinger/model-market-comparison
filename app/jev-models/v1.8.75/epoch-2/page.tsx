import { notFound } from 'next/navigation';
import { readJevbenchV1875ForBoard } from '../../../../lib/jevbench-v1875-release.mjs';
import { JevPoolEpochSwitcher } from '../../../../components/JevPoolEpochSwitcher';
import { JevPoolEpochBoard } from '../../../../components/JevPoolEpochBoard';
import { JevBenchReleaseVersionNav } from '../../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../../components/PageJsonLd';
import { seoTitle } from '../../../../lib/seo';

export const metadata = {
  title: seoTitle('JevBench v1.8.75 · Pool Epoch 2'),
  description: 'Separate Pool Epoch 2 (Dec 2026+) leaderboard, referenced to d1203. Pool Epoch 1 scores, costs and ranks are preserved.',
  alternates: { canonical: '/jev-models/v1.8.75/epoch-2' },
};

export default async function JevModelsV1875Epoch2Page() {
  const release = await readJevbenchV1875ForBoard();
  if (!release) notFound();
  return <>
    <PageJsonLd meta={metadata} />
    <JevBenchReleaseVersionNav active="v1.8.75" />
    <JevPoolEpochSwitcher epoch="e2" basePath="/jev-models/v1.8.75" />
    <div role="tabpanel" id="jev-epoch-panel" aria-labelledby="jev-epoch-e2">
      <JevPoolEpochBoard release={release} />
    </div>
    <JevHistoryLazy />
  </>;
}
