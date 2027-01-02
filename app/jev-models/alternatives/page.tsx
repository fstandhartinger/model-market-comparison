import type { Metadata } from 'next';
import Link from 'next/link';
import { readJevbenchSeoData } from '../../../lib/jevbench-seo.mjs';
import { jevIntentMetadata } from '../../../lib/jevbench-seo-metadata';
import { JevBenchRankingTable } from '../../../components/JevBenchRankingTable';
import { DatasetFaqJsonLd, JevFaq, JevIntentLinks, JevReleaseStamp, one, usdPerThousand, costBasisLabel, ApiBoardNote } from '../../../components/JevBenchSeoBlocks';
import { jevSystemPath } from '../../../lib/jev-system-slug.mjs';
import { JevReaxCta } from '../../../components/JevReaxCta';
import { DM_COMPARE_FALLBACK, DM_COMPARE_DISCLOSURE, dmCompareHref } from '../../../lib/dm-compare-links';

const PATH = '/jev-models/alternatives';
const DE_PATH = '/de/jev-models/alternativen';
export async function generateMetadata(): Promise<Metadata> {
  const data = await readJevbenchSeoData();
  return jevIntentMetadata({path: PATH, title: `Jev alternatives: open-weight and hosted models (${data.month})`, documentTitle: `Jev alternatives, open-weight and hosted (${data.month})`,
    description: `${data.month}: Jev alternatives compared on JevBench capability, calibration, speed and cost. Open-weight models with licences; hosted APIs listed apart.`, keywords: ['jev alternatives', 'best Jev alternative', 'JevBench'],
    languages: {en: PATH, de: DE_PATH, 'x-default': PATH}});
}
export default async function JevAlternativesPage() {
  const data = await readJevbenchSeoData();
  const bestOpen = data.openWeightAlternatives.find((r) => r.capability_eligible);
  const faq = [
    {question: 'What does JevBench compare?', answer: `JevBench ${data.artifact.revision} measures Jev-compatible decision models across Intelligence, Calibration, Speed and Cost. Capability is the mean of Intelligence and Calibration within the official cost and median-latency caps; Composite is secondary.`},
    {question: 'Which open-weight Jev-compatible alternative scores highest?', answer: bestOpen ? `${bestOpen.display} has the highest eligible Capability Score among open-weight Jev-compatible models: ${one(bestOpen.capability)}, rank #${bestOpen.rank} on the JevBench open-weights board.` : 'No eligible open-weight alternative has published evidence in this release.'},
    {question: 'What counts as an open-weight alternative?', answer: 'The published row must have public code or weights, a licence and a source link. Unknown evidence remains unclassified. Terms can differ between code, adapters and weights.'},
    {question: 'Are prices and latency directly measured?', answer: 'Each row labels measured, estimated or self-reported announced pricing. Latency comes from the published benchmark conditions and may include a disclosed adjustment. Neither is a guarantee for a different workload.'},
  ];
  return <>
    <DatasetFaqJsonLd path={PATH} artifact={data.artifact} faq={faq} />
    <header className="bh-page-head"><h1 className="text-3xl font-bold">Jev-compatible decision model alternatives ({data.month})</h1>
      <p className="bh-muted mt-3">{data.systems.length} decision models measured in JevBench {data.artifact.revision}; {data.openRanked.length} open-weights systems ranked by Capability. Jev 1.13.0 is the unranked reference ({one(data.reference.capability)} Capability); hosted API offerings use a separate board. Wrappers and subsidised listings are excluded from the ranking.</p>
      <JevReleaseStamp data={data}/><JevIntentLinks current="alternatives"/>
      <p className="mt-2 text-sm"><Link className="text-accent underline" href={DE_PATH} hrefLang="de" lang="de">Deutsche Version: Jev-kompatible Entscheidungsmodelle im Vergleich</Link></p>
    </header>
    <nav className="bh-panel mt-6 p-5" aria-labelledby="which-alternative"><h2 id="which-alternative" className="text-xl font-semibold">Which Jev alternative do you need?</h2>
      <ul className="mt-2 space-y-1">
        <li><a className="text-accent underline" href="#top-capability">Highest Capability Score on JevBench</a></li>
        <li><a className="text-accent underline" href="#open-weight">Open weights or public code you can self-host</a></li>
        <li><a className="text-accent underline" href="#fastest-cheapest">Most accurate, fastest or cheapest per decision</a></li>
        <li><a className="text-accent underline" href="#api">A hosted API that accepts Jev-compatible requests</a></li>
      </ul>
    </nav>
    <JevReaxCta group="guide" slug="alternatives" slot="a" />
    <section id="top-capability" className="bh-panel mt-6 p-5"><h2 className="text-xl font-semibold">Top 15 by Capability Score</h2>
      <JevBenchRankingTable rows={data.ranked.slice(0,15)}/>
      <ApiBoardNote rows={data.apiRows}/>
    </section>
    <JevReaxCta group="guide" slug="alternatives" slot="b" />
    <section id="open-weight" className="bh-panel mt-6 p-5"><h2 className="text-xl font-semibold">Open-weight Jev-compatible alternatives</h2>
      <p className="bh-muted mt-2">Only current-release measurements are shown; Jev 1.13.0 is the reference row that sets the official cost and latency caps. Jev 1.14.0, TypeSafe&apos;s current version, is shown on the open-weights board as a second unranked reference and is ranked on the API leaderboard. Rows outside the caps have no Capability rank. Read the licence and recorded setup before self-hosting.</p>
      <JevBenchRankingTable rows={[data.reference, ...data.openWeightAlternatives]}/>
      <ul className="mt-4 space-y-2">{data.openWeightAlternatives.map((r) => <li key={r.key}><Link href={jevSystemPath(r.key)} className="text-accent underline">{r.display}</Link>: {r.licence} · {r.speed?.hardware ?? r.endpoint_condition ?? r.speed?.measured_where ?? 'setup not stated'}{r.repo && <> · <a href={r.repo} className="text-accent underline">Published source or weights</a></>}</li>)}</ul>
    </section>
    <section id="fastest-cheapest" className="mt-6 grid gap-4 md:grid-cols-3">{[
      ['Most accurate (Intelligence axis)',data.winners.mostAccurate], ['Fastest (Speed axis)',data.winners.fastest], ['Cheapest per decision',data.winners.cheapest],
    ].map(([label,row]) => { const r = row as typeof data.winners.mostAccurate; return r && <article key={String(label)} className="bh-panel p-5"><h2 className="font-semibold">{String(label)}</h2><p><Link href={jevSystemPath(r.key)} className="text-accent underline">{r.display}</Link></p><p>Intelligence {one(r.axes.intelligence)} · Speed {one(r.axes.speed)}</p><p>{usdPerThousand(r.cost?.usd_per_1000)} ({costBasisLabel(r.cost?.kind)})</p></article>; })}</section>
    <p className="mt-4"><Link href="/jev-models/how-to-choose" className="text-accent underline">Choose by use case and measurement conditions</Link></p>
    <section id="api" className="bh-panel mt-6 p-5"><h2 className="text-xl font-semibold">Using these models through an API</h2>
      <p className="mt-2">Decision Models offers a Jev-compatible API; its comparison page lists hosted options and prices, checked on the date shown there.</p>
      <p className="mt-2"><a className="text-accent underline" href={dmCompareHref('alternatives')} rel="noopener" data-cta="bh-compare-dm">{DM_COMPARE_FALLBACK.label}</a></p>
      <p className="bh-muted mt-2 text-xs">{DM_COMPARE_DISCLOSURE}</p>
    </section>
    <JevFaq items={faq}/>
  </>;
}
