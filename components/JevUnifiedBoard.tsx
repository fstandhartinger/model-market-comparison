import drawBridge from '../data/jevbench-draw-bridge.json';
import { Suspense, type ReactNode } from 'react';
import { JevBenchV16Board } from './JevBenchV16Board';
import { JevReleaseHistory } from './JevReleaseHistory';
import { type readUnifiedJevbench, UNIFIED_BOARD_VERSION } from '../lib/jevbench-unified.mjs';
import { jevbenchRelease } from '../lib/jevbench-releases.mjs';
import type { JevScope } from '../lib/jevbench-scope.mjs';

type UnifiedBoard = NonNullable<Awaited<ReturnType<typeof readUnifiedJevbench>>>;
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;

function EpochMethod({ board }: { board: UnifiedBoard }) {
  const { references, shift, artifact } = board;
  const min = Math.min(...references.map(row => row.e1Capability));
  const max = Math.max(...references.map(row => row.e1Capability));
  const rmse = (field: 'capabilityResidual' | 'compositeResidual') =>
    Math.sqrt(references.reduce((sum, row) => sum + row[field] ** 2, 0) / references.length).toFixed(2);
  return <section id="jev16-method" data-bh-jev16-method className="bh-panel mt-6 p-4 text-sm" aria-labelledby="jev-epoch-conversion-title">
    <div id="jev-epoch-conversion" />
    <h2 id="jev-epoch-conversion-title" className="text-lg font-semibold">How the epochs are combined</h2>
    <p className="mt-2">December-only results are converted to the Epoch 1 scale using {references.length} models measured on both pools.
      Systems measured in Epoch 1 retain their published scores. The comparison margins are 2.1 points for Composite A and 3.5 for Capability.
      Systems within the comparison margin share a rank number when either score uses an estimated scale conversion; details are in ⓘ.</p>
    <p className="mt-2">{drawBridge.method} {drawBridge.check.note} {drawBridge.limits}</p>
    <p className="mt-2">See the original measurements on <a className="text-accent underline" href={`/jev-models/${artifact.revision}`}>Pool Epoch 1</a> and{' '}
      <a className="text-accent underline" href={`/jev-models/${artifact.revision}/epoch-2`}>Pool Epoch 2</a>.</p>
    <details className="mt-3">
      <summary className="cursor-pointer text-accent">Conversion formula and reference results</summary>
      <p className="mt-2">Each converted axis adds the median of Epoch 1 minus Epoch 2 across the reference models.
        Intelligence {signed(shift.intelligence)}, Calibration {signed(shift.calibration)}, Speed {signed(shift.speed)} and Cost {signed(shift.cost)}.
        Adjusted axes are clipped to 0–100. Capability averages Intelligence and Calibration. Composite A, B and C use the published weighted harmonic means and quadratic floors.
        Cost in dollars, measured latency and the eligibility caps retain their original basis.</p>
      <p className="mt-2">The references span {min.toFixed(1)}–{max.toFixed(1)} on the Epoch 1 Capability scale. Outside that range, the conversion extrapolates. Six pairs share an exact model pin. Quyet uses the same hosted model identifier across both epochs.
        Residuals are measured Epoch 1 points minus estimated Epoch 1 points. The root mean square residual is {rmse('compositeResidual')} points for Composite A and {rmse('capabilityResidual')} for Capability.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full text-right tabular-nums">
          <caption className="sr-only">Reference model scores and conversion residuals</caption>
          <thead><tr className="border-b border-line">
            <th className="p-2 text-left" scope="col">Reference model</th>
            {['E1 Capability', 'E2 Capability', 'Capability residual', 'E1 Composite A', 'E2 Composite A', 'Composite A residual'].map(label =>
              <th className="p-2" key={label} scope="col">{label}</th>)}
          </tr></thead>
          <tbody>{references.map(row => <tr key={row.key} className="border-b border-line">
            <th className="p-2 text-left font-normal" scope="row">{row.display}{!row.pinned && ' (hosted)'}</th>
            <td className="p-2">{row.e1Capability.toFixed(2)}</td><td className="p-2">{row.e2Capability.toFixed(2)}</td>
            <td className="p-2">{signed(row.capabilityResidual)}</td>
            <td className="p-2">{row.e1Composite.toFixed(2)}</td><td className="p-2">{row.e2Composite.toFixed(2)}</td>
            <td className="p-2">{signed(row.compositeResidual)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </section>;
}

export function JevUnifiedBoard({ board, scope = 'all', ctaAfterHeader = null, ctaAfterBoard = null }: {
  board: UnifiedBoard; scope?: JevScope; ctaAfterHeader?: ReactNode; ctaAfterBoard?: ReactNode;
}) {
  const { artifact, categories, categoryView, carry, sha256, carrySha256, categoriesSha256 } = board;
  const date = jevbenchRelease(artifact.revision)?.date;
  const heading = scope === 'open' ? 'JevBench — open-weight decision model leaderboard'
    : scope === 'api' ? 'JevBench — hosted decision API benchmark' : 'JevBench — decision model benchmark & leaderboard';
  const intro = scope === 'open' ? 'Compare open-weight decision models run on our own hardware on accuracy, calibration, latency and cost.'
    : scope === 'api' ? 'Compare hosted decision APIs on accuracy, calibration, latency and cost on the unified Epoch 1 scale.'
      : 'Compare open-weight models and hosted APIs on decision accuracy, calibration, latency and cost.';
  const scopeMeta = scope === 'open' ? `${artifact.systems.length} measured open-weight systems · ${artifact.n_ranked} Composite-ranked · Epoch 1 scale`
    : scope === 'api' ? `${artifact.systems.length} measured API offerings · ${artifact.n_ranked} Composite-ranked · Epoch 1 scale`
      : `${artifact.systems.length} measured systems · ${artifact.n_ranked} Composite-ranked · Epoch 1 scale`;
  const allDataVersion = scope === 'all' ? UNIFIED_BOARD_VERSION : `${UNIFIED_BOARD_VERSION}-${scope}`;
  return <>
    <header className="bh-page-head" data-bh-jev16-release-header data-bh-jev16-live="true" data-bh-jev-board-scope={scope} data-bh-jev-unified-board>
      <div className="bh-eyebrow" data-bh-jev-frozen-version>JevBench · {artifact.revision}{date && <> released <time dateTime={date}>{date}</time></>}</div>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">{heading}</h1>
      <p className="mt-2 max-w-3xl text-lg" data-bh-jev-own>{intro}</p>
      <p className="bh-muted mt-3 text-sm" data-bh-jev-meta>{scopeMeta}</p>
      <nav className="mt-3 flex flex-wrap gap-3 text-sm" aria-label="JevBench resources">
        <a className="text-accent underline" href="#jev-epoch-conversion" data-bh-jev-how-it-works>How it works</a>
        <a className="text-accent underline" href="#jev-release-history" data-bh-jev-release-history-link>Release history</a>
        <a className="text-accent underline" href="/jev-models/methodology">Methodology</a>
        <a className="text-accent underline" href="/jev-models/data">Data &amp; JSON/CSV</a>
        <a className="text-accent underline" href="/image-jev-bench" data-bh-image-jev-link>ImageJevBench</a>
      </nav>
    </header>
    {ctaAfterHeader}
    <p className="bh-muted mt-3 text-sm">December-only results are converted to the Epoch 1 scale; details are in ⓘ.</p>
    <JevBenchV16Board artifact={artifact} sha256={sha256} categories={categories} categoriesSha256={categoriesSha256}
      carry={carry} carrySha256={carrySha256} scope={scope} live previousKeys={[]} comparisonCategories={categoryView}
      allDataVersion={allDataVersion} hideMethod />
    {ctaAfterBoard}
    <EpochMethod board={board} />
    <Suspense fallback={null}><JevReleaseHistory unified /></Suspense>
  </>;
}
