import { readJevbenchV1831ForBoard } from '../../lib/jevbench-v1831-release.mjs';
import { JevPoolEpochSwitcher } from '../../components/JevPoolEpochSwitcher';
import { JevPoolEpochBoard } from '../../components/JevPoolEpochBoard';
import type { Metadata } from 'next';
import { readCurrentJevbench, CURRENT_JEVBENCH_PAGE } from '../../lib/jevbench-current.mjs';
import { JevBenchV16ReleaseRoute } from '../../components/JevBenchV16ReleaseRoute';
import { JevHistoryLazy } from '../../components/JevHistoryLazy';
import { JevBenchMainJsonLd } from '../../components/JevBenchJsonLd';
import { seoTitle } from '../../lib/seo';

const OG_ART_REVISION = 'og4'; // Keep the live board share card evergreen across releases.

export async function generateMetadata(): Promise<Metadata> {
  const title = 'JevBench — AI decision model benchmark & leaderboard';
  const description = 'Compare AI decision models on accuracy, calibration, latency and cost. JevBench ranks open-weights decision models by the JevBench Capability Score.';
  const imageAlt = 'JevBench by Benchmark Heaven: evaluation of AI decision models and Jev-compatible systems across intelligence, calibration, speed, and cost.';
  const image = `https://benchmarkheaven.com/jev-models/opengraph-image?v=${OG_ART_REVISION}`;
  return {
    title: seoTitle(title), description,
    alternates: { canonical: '/jev-models' },
    openGraph: { type: 'website', siteName: 'Benchmark Heaven', locale: 'en_US', url: '/jev-models',
      title, description,
      images: [{ url: image, type: 'image/png', secureUrl: image, width: 1200, height: 630, alt: imageAlt }] },
    twitter: { card: 'summary_large_image', site: '@benchmarkheaven', creator: '@benchmarkheaven',
      title, description, images: [{ url: image, alt: imageAlt }] },
  };
}

export default async function JevModelsPage({ searchParams }: { searchParams?: Promise<{ epoch?: string }> }) {
  const epochRelease = await readJevbenchV1831ForBoard();
  const epoch = (await searchParams)?.epoch === 'e2' && epochRelease ? 'e2' : 'e1';
  if (epoch === 'e2' && epochRelease) return <>
    <JevPoolEpochSwitcher epoch="e2" />
    <div role="tabpanel" id="jev-epoch-panel" aria-labelledby="jev-epoch-e2"><JevPoolEpochBoard release={epochRelease} /></div>
    <JevHistoryLazy />
  </>;
  const release = await readCurrentJevbench();
  return <>
    {epochRelease && <JevPoolEpochSwitcher epoch="e1" />}
    <div role={epochRelease ? "tabpanel" : undefined} id={epochRelease ? "jev-epoch-panel" : undefined} aria-labelledby={epochRelease ? "jev-epoch-e1" : undefined}>
    <JevBenchV16ReleaseRoute live release={release} versionPath={CURRENT_JEVBENCH_PAGE} scope="open" />
    </div>
    <JevHistoryLazy />
    {/* CR-291: Dataset + BreadcrumbList + FAQPage JSON-LD from the current release; its FAQ is rendered visibly below the history. */}
    <JevBenchMainJsonLd />
  </>;
}
