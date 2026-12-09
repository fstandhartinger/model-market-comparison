import { notFound } from 'next/navigation';
import { JevBenchArchiveBoard } from '../../../components/JevBenchArchiveBoard';
import { JevBenchReleaseVersionNav } from '../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../components/PageJsonLd';
import { readJevArchiveBoardProps } from '../../../lib/jevbench-archive-board-input.mjs';
import { jevMethodLabel } from '../../../lib/jev-decision-limit.mjs';
import { seoTitle } from '../../../lib/seo';

const version = 'v1.8.30';
const summary = 'Added pricing for the hosted APUS Reflex 2.2 evaluation on the 27 October draw.';
export const metadata = {
  title: seoTitle('JevBench v1.8.30 · APUS Reflex 2.2 pricing'),
  description: summary,
  alternates: { canonical: '/jev-models/v1.8.30' },
};

export default async function JevModelsV1830Page() {
  const board = await readJevArchiveBoardProps(version);
  if (!board) notFound();
  return <>
    <PageJsonLd meta={metadata} />
    <JevBenchReleaseVersionNav active={version} />
    <header className="bh-page-head" data-bh-jev16-release-header>
      <div className="bh-eyebrow">JevBench {version} · {jevMethodLabel(version)}</div>
      <h1 className="mt-1 text-3xl font-bold">JevBench v1.8.30 · APUS Reflex 2.2 pricing</h1>
      <p className="mt-3 max-w-3xl">{summary} Its benchmark cost is $0.07651 per 1,000 decisions under the Qwen3.5-27B market-reference floor, which puts it above the official cost cap.</p>
      <p className="bh-muted mt-2 text-xs break-all"><a href="/api/jevbench/v1.8.30">Aggregate results JSON</a> · SHA-256 {board.sha256} · <a href="/jev-models/v1.8.29">Previous v1.8.29</a></p>
    </header>
    <JevBenchArchiveBoard version={version} {...board} scope="all" />
    <JevHistoryLazy />
  </>;
}
