import type { Metadata } from 'next';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageJevV04CoreSection } from '../../../components/ImageJevV04CoreSection';
import { PageJsonLd } from '../../../components/PageJsonLd';
import { loadImageJevV04CoreFeed } from '../../../lib/imagejev-v04-core-feed.mjs';
import { seoTitle } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

async function readFeed() {
  const file = path.join(process.cwd(), 'data', 'imagejev-v04-core.json');
  return loadImageJevV04CoreFeed(() => readFile(file, 'utf8'));
}

export async function generateMetadata(): Promise<Metadata> {
  const feed = await readFeed();
  const measured = feed?.data_kind === 'measured';
  return {
    title: seoTitle(measured ? `ImageJevBench Core v0.4 (${feed.revision}) — separate scale` : 'ImageJevBench Core v0.4 — separate scale'),
    description: measured
      ? `ImageJevBench Core v0.4 (${feed.items_sealed.toLocaleString('en-US')} sealed + ${feed.items_public.toLocaleString('en-US')} public generated synthetic items across 14 image types, 5 use cases and 14 languages; ${feed.rows.length} measured systems). Separate scale from v0.3.`
      : 'Separate ImageJevBench Core v0.4 board. Results are not available yet.',
    alternates: { canonical: '/image-jev-bench/v0.4-core' },
    robots: measured ? { index: true, follow: true } : { index: false, follow: false, nocache: true },
  };
}

export default async function ImageJevV04CorePage() {
  const feed = await readFeed();
  return <>
    <header className="bh-page-head max-w-5xl">
      <p className="bh-eyebrow">Image benchmark · Core v0.4 · separate scale</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">ImageJevBench Core v0.4</h1>
      <p className="bh-muted mt-3">Fresh 1,200-sealed + 300-public Core evaluation pool covering all 14 image types, 5 TypeSafe use cases and 14 languages. Separate scale from v0.3.</p>
      <nav className="mt-3 flex flex-wrap gap-4" aria-label="ImageJevBench boards">
        <a href="/image-jev-bench" className="text-accent underline">Open ImageJevBench v0.3.0 (ranked board)</a>
        <a href="/image-jev-bench/v0.4" className="text-accent underline">Open v0.4-A Reasoning (300 items)</a>
      </nav>
    </header>
    {feed ? <ImageJevV04CoreSection feed={feed} /> : <p className="bh-muted mt-6" data-bh-imagejev-v04-core-unavailable>Results are not available yet.</p>}
    <PageJsonLd meta={await generateMetadata()} />
  </>;
}
