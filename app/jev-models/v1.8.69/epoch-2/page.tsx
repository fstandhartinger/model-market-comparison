import { notFound } from 'next/navigation';
import { readJevbenchV1869ForBoard } from '../../../../lib/jevbench-v1869-release.mjs';
import { JevPoolEpochSwitcher } from '../../../../components/JevPoolEpochSwitcher';
import { JevPoolEpochBoard } from '../../../../components/JevPoolEpochBoard';
import { JevBenchReleaseVersionNav } from '../../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../../components/PageJsonLd';
import { seoTitle } from '../../../../lib/seo';

export const metadata = {
  title: seoTitle('JevBench v1.8.69 · Pool Epoch 2'),
  description: 'Separate Pool Epoch 2 (Dec 2026+) leaderboard, referenced to d1203. Pool Epoch 1 scores, costs and ranks are preserved.',
  alternates: { canonical: '/jev-models/v1.8.69/epoch-2' },
};

export default async function JevModelsV1869Epoch2Page() {
  const release = await readJevbenchV1869ForBoard();
  if (!release) notFound();
  return <>
    <PageJsonLd meta={metadata} />
    <JevBenchReleaseVersionNav active="v1.8.69" />
    <JevPoolEpochSwitcher epoch="e2" basePath="/jev-models/v1.8.69" />
    <div role="tabpanel" id="jev-epoch-panel" aria-labelledby="jev-epoch-e2">
      <JevPoolEpochBoard release={release} />
    </div>
    <JevHistoryLazy />
  </>;
}
