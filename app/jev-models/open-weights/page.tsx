import type { Metadata } from 'next';
import { JevUnifiedBoard } from '../../../components/JevUnifiedBoard';
import { readUnifiedJevbench, scopeUnifiedJevbench } from '../../../lib/jevbench-unified.mjs';
import { readCurrentJevbench } from '../../../lib/jevbench-current.mjs';
import { JevBenchV16ReleaseRoute } from '../../../components/JevBenchV16ReleaseRoute';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { seoTitle } from '../../../lib/seo';

const OG_ART_REVISION = 'og4';

// Florian, 17 Dec 2026: dedicated open-weights view of the unified JevBench board on the Epoch 1 scale.
export async function generateMetadata(): Promise<Metadata> {
  const title = 'JevBench — open-weight decision model leaderboard';
  const description = 'Compare open-weight AI decision models run on our own hardware on accuracy, calibration, latency and cost on the unified JevBench Epoch 1 scale.';
  const imageAlt = 'JevBench by Benchmark Heaven: open-weight AI decision models evaluated across intelligence, calibration, speed, and cost.';
  const image = `https://benchmarkheaven.com/jev-models/opengraph-image?v=${OG_ART_REVISION}`;
  return {
    title: seoTitle(title), description,
    alternates: { canonical: '/jev-models/open-weights' },
    openGraph: { type: 'website', siteName: 'Benchmark Heaven', locale: 'en_US', url: '/jev-models/open-weights',
      title, description,
      images: [{ url: image, type: 'image/png', secureUrl: image, width: 1200, height: 630, alt: imageAlt }] },
    twitter: { card: 'summary_large_image', site: '@benchmarkheaven', creator: '@benchmarkheaven',
      title, description, images: [{ url: image, alt: imageAlt }] },
  };
}

export default async function JevModelsOpenWeightsPage() {
  const unified = await readUnifiedJevbench();
  const scoped = unified ? scopeUnifiedJevbench(unified, 'open') : null;
  const fallbackRelease = scoped ? null : await readCurrentJevbench();
  const version = scoped ? scoped.artifact.revision : fallbackRelease!.artifact.revision;
  const url = 'https://benchmarkheaven.com/jev-models/open-weights';
  const jsonLd = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': `${url}#page`, url, name: 'JevBench: open-weight decision models', isPartOf: { '@id': 'https://benchmarkheaven.com/#website' } },
    { '@type': 'Dataset', name: 'JevBench open-weight decision model leaderboard', url, version,
      description: 'JevBench results for self-hosted open-weight decision models on the unified Epoch 1 scale.',
      creator: { '@type': 'Organization', name: 'Benchmark Heaven', url: 'https://benchmarkheaven.com' }, isAccessibleForFree: true,
      distribution: { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: 'https://benchmarkheaven.com/api/jevbench-alldata/board-unified-open' } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Benchmark Heaven', item: 'https://benchmarkheaven.com' },
      { '@type': 'ListItem', position: 2, name: 'JevBench', item: 'https://benchmarkheaven.com/jev-models' },
      { '@type': 'ListItem', position: 3, name: 'Open-weight models', item: url },
    ] },
  ] };
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
    {scoped ? <JevUnifiedBoard board={scoped} scope="open" /> : <JevBenchV16ReleaseRoute live scope="open" release={fallbackRelease!} versionPath="/jev-models/open-weights" />}
    <JevHistoryLazy />
  </>;
}
