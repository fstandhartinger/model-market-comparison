import { jevMethodLabel } from '../../../lib/jev-decision-limit.mjs';
import { seoTitle } from '../../../lib/seo';
import { notFound } from 'next/navigation';
import { readJevbenchV1825ForBoard, v1825BoardInput } from '../../../lib/jevbench-v1825-release.mjs';
import { JevBenchArchiveBoard } from '../../../components/JevBenchArchiveBoard';
import { JevBenchReleaseVersionNav } from '../../../components/JevBenchReleaseVersionNav';
import { readJevbenchV157Release, withPublicAdapterIds } from '../../../lib/jevbench-v15-release.mjs';
import { readJevbenchV161Release } from '../../../lib/jevbench-v16-release.mjs';
import { assembleJevBoard } from '../../../lib/jevbench-live-board.mjs';
import apiA4 from '../../../data/jevbench-api-a4-equated.json';
import { JevHistoryLazy } from '../../../components/JevHistoryLazy';
import { PageJsonLd } from '../../../components/PageJsonLd';
export const metadata = {title:seoTitle('JevBench v1.8.25: five new unranked rows on the 3 Dec draw'),description:'Five new unranked rows on the 3 Dec draw, which is not equated to the reference scale. The 22 Nov draw rows now state that no anchor runs are planned.',alternates:{canonical:'/jev-models/v1.8.25'}};
export default async function JevModelsV1825Page() {
 const release=await readJevbenchV1825ForBoard();if(!release)notFound();
 const [base,previous]=await Promise.all([readJevbenchV161Release(),readJevbenchV157Release()]);
 const chain=await assembleJevBoard({release:{artifact:base.artifact,categories:base.categories,carry:base.carry},previous,live:true,apiA4});
 const board=v1825BoardInput(release,chain);
 const notes=(release.artifact as unknown as {measurement_notes:string[]}).measurement_notes.slice(-1);
 return <><PageJsonLd meta={metadata}/><JevBenchReleaseVersionNav active="v1.8.25"/>
 <header className="bh-page-head" data-bh-jev16-release-header><div className="bh-eyebrow">JevBench v1.8.25 · {jevMethodLabel('v1.8.25')}</div>
 <h1 className="mt-1 text-3xl font-bold">JevBench v1.8.25: five new unranked rows on the 3 Dec draw</h1>
 <p className="mt-3 max-w-3xl">Added Cue-Reflex-4B v0.3, APUS-Reflex-v2.3, Starlord-4B-v2.3-preview, VLX-Decide-1.0-27B and APUS_Reflex2.2 (3 Dec draw): five unranked rows on the 3 Dec draw, which is not equated to the reference scale. The 22 Nov draw rows now state that no anchor runs are planned for that draw.</p>
 <p className="bh-muted mt-2 text-xs break-all"><a href="/api/jevbench/v1.8.25">Aggregate results JSON</a> · SHA-256 {release.sha256} · <a href="/jev-models/v1.8.24">Previous v1.8.24</a></p></header>
 <JevBenchArchiveBoard version="v1.8.25" artifact={withPublicAdapterIds(board.artifact)} sha256={release.sha256} categories={board.categories} categoriesSha256={release.categoriesSha256} carry={{...release.carry,rows:[]}} carrySha256={release.carrySha256} previousKeys={release.artifact.systems.filter((row: {remeasured_in?: string; new_in?: string})=>row.remeasured_in!=='v1.8.25' && row.new_in!=='v1.8.25').map((row: {key: string})=>row.key)} scope="all" />
 <section className="mt-10 max-w-4xl" data-bh-jev1825-method><h2 className="text-2xl font-bold">What changed in v1.8.25</h2>{notes.map((note,i)=><p className="mt-2" key={i}>{note}</p>)}</section><JevHistoryLazy/></>;
}
