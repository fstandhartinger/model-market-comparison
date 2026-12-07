import { notFound } from 'next/navigation';
import { JevBenchArchiveBoard } from '../../../components/JevBenchArchiveBoard';
import { JevBenchReleaseVersionNav } from '../../../components/JevBenchReleaseVersionNav';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../components/PageJsonLd';
import { readJevArchiveBoardProps } from '../../../lib/jevbench-archive-board-input.mjs';
import { jevMethodLabel } from '../../../lib/jev-decision-limit.mjs';
import { seoTitle } from '../../../lib/seo';

const version = 'v1.8.29';
const summary = 'Added unranked results for Vera Large 3o on the 6 Dec draw. Subject-topic breakdowns are omitted because the draw has no verified subject-topic labels.';
export const metadata = {
  title: seoTitle('JevBench v1.8.29 · Vera Large 3o results'),
  description: summary,
  alternates: { canonical: '/jev-models/v1.8.29' },
};

export default async function JevModelsV1829Page() {
  const board = await readJevArchiveBoardProps(version);
  if (!board) notFound();
  return <>
    <PageJsonLd meta={metadata} />
    <JevBenchReleaseVersionNav active={version} />
    <header className="bh-page-head" data-bh-jev16-release-header>
      <div className="bh-eyebrow">JevBench {version} · {jevMethodLabel(version)}</div>
      <h1 className="mt-1 text-3xl font-bold">JevBench v1.8.29 · Vera Large 3o results</h1>
      <p className="mt-3 max-w-3xl">{summary}</p>
      <p className="bh-muted mt-2 text-xs break-all"><a href="/api/jevbench/v1.8.29">Aggregate results JSON</a> · SHA-256 {board.sha256} · <a href="/jev-models/v1.8.28">Previous v1.8.28</a></p>
    </header>
    <JevBenchArchiveBoard version={version} {...board} scope="all" />
    <JevHistoryLazy />
  </>;
}
