import { readJevbenchSeoData } from '../lib/jevbench-seo.mjs';
import { escapeJsonLd, jevbenchMainJsonLd, jevbenchFaq, jevbenchUnifiedFaq } from '../lib/jevbench-seo-jsonld.mjs';
import { JevFaq } from './JevBenchSeoBlocks';
import type { JevV16ReleaseArtifact } from '../lib/jevbench-v16-release.mjs';
import { jevbenchRelease } from '../lib/jevbench-releases.mjs';

/** Lead wires this server component into the live board; Q&As are visible and match the JSON-LD. */
export async function JevBenchMainJsonLd({ unified }: { unified?: JevV16ReleaseArtifact } = {}) {
  const data = unified ? { artifact: unified, date: jevbenchRelease(unified.revision)?.date } : await readJevbenchSeoData();
  const faq = unified ? jevbenchUnifiedFaq(unified) : jevbenchFaq(data);
  const downloadPath = unified ? '/api/jevbench-alldata/board-unified' : undefined;
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html: escapeJsonLd(jevbenchMainJsonLd(data, { faq, downloadPath }))}}/>
    <JevFaq items={faq}/>
  </>;
}
