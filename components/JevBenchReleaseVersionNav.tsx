import { jevbenchRelease } from '../lib/jevbench-releases.mjs';
type JevRelease = 'v1.8.80' | 'v1.8.79' | 'v1.8.78' | 'v1.8.77' | 'v1.8.76' | 'v1.8.75' | 'v1.8.74' | 'v1.8.73' | 'v1.8.72' | 'v1.8.71' | 'v1.8.70' | 'v1.8.69' | 'v1.8.68' | 'v1.8.67' | 'v1.8.66' | 'v1.8.65' | 'v1.8.64' | 'v1.8.63' | 'v1.8.62' | 'v1.8.61' | 'v1.8.60' | 'v1.8.59' | 'v1.8.58' | 'v1.8.57' | 'v1.8.56' | 'v1.8.55' | 'v1.8.54' | 'v1.8.53' | 'v1.8.52' | 'v1.8.51' | 'v1.8.50' | 'v1.8.49' | 'v1.8.48' | 'v1.8.47' | 'v1.8.46' | 'v1.8.45' | 'v1.8.44' | 'v1.8.43' | 'v1.8.42' | 'v1.8.41' | 'v1.8.40' | 'v1.8.39' | 'v1.8.38' | 'v1.8.37' | 'v1.8.36' | 'v1.8.35' | 'v1.8.34' | 'v1.8.33' | 'v1.8.32' | 'v1.8.31' | 'v1.8.30' | 'v1.8.29' | 'v1.8.28' | 'v1.8.27' | 'v1.8.26' | 'v1.8.25' | 'v1.8.24' | 'v1.8.23' | 'v1.8.22' | 'v1.8.21' | 'v1.8.20' | 'v1.8.19' | 'v1.8.18' | 'v1.8.17' | 'v1.8.16' | 'v1.8.15' | 'v1.8.14' | 'v1.8.13' | 'v1.8.12' | 'v1.8.11' | 'v1.8.10' | 'v1.8.9' | 'v1.8.8' | 'v1.8.7' | 'v1.8.6' | 'v1.8.5' | 'v1.8.4' | 'v1.8.3' | 'v1.8.2' | 'v1.8.1' | 'v1.8.0' | 'v1.7.23' | 'v1.7.22' | 'v1.7.21' | 'v1.7.20' | 'v1.7.19' | 'v1.7.18' | 'v1.7.17' | 'v1.7.16' | 'v1.7.15' | 'v1.7.14' | 'v1.7.13' | 'v1.7.12' | 'v1.7.11' | 'v1.7.10' | 'v1.7.9' | 'v1.7.8' | 'v1.7.7' | 'v1.7.6' | 'v1.7.5' | 'v1.7.4' | 'v1.7.3' | 'v1.7.2' | 'v1.7.1' | 'v1.7.0' | 'v1.6.43' | 'v1.6.42' | 'v1.6.40' | 'v1.6.39' | 'v1.6.38' | 'v1.6.37' | 'v1.6.36' | 'v1.6.35' | 'v1.6.34' | 'v1.6.33' | 'v1.6.32' | 'v1.6.31' | 'v1.6.30' | 'v1.6.29' | 'v1.6.28' | 'v1.6.27' | 'v1.6.26' | 'v1.6.25' | 'v1.6.24' | 'v1.6.23' | 'v1.6.22' | 'v1.6.21' | 'v1.6.20' | 'v1.6.18' | 'v1.6.17' | 'v1.6.16' | 'v1.6.15' | 'v1.6.14' | 'v1.6.13' | 'v1.6.12' | 'v1.6.11' | 'v1.6.10' | 'v1.6.9' | 'v1.6.8' | 'v1.6.7' | 'v1.6.6' | 'v1.6.5' | 'v1.6.4' | 'v1.6.3' | 'v1.6.2' | 'v1.6.1' | 'v1.6.0' | 'v1.5.7' | 'v1.5.6' | 'v1.5.5';

/** Florian 10 Oct 2026: archived release pages keep their URL; the version tabs became this one-line bar. The live
 *  board (/jev-models) is always the merged board with every system's latest measurement; releases are listed in
 *  its Release history (lib/jevbench-releases.mjs). The fresh* flags of older callers are accepted and ignored. */
export async function JevBenchReleaseVersionNav({ active }: { active: JevRelease; fresh?: boolean; fresh163?: boolean; fresh164?: boolean; fresh165?: boolean; fresh166?: boolean; fresh167?: boolean }) {
  const r = jevbenchRelease(active);
  return <nav aria-label="JevBench release" className="bh-panel mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm" data-bh-jev-archive-bar={active}>
    <span className="font-semibold">Archived release JevBench {active}{r ? ` · ${r.date}` : ''}</span>
    <span className="bh-muted">shown as published</span>
    <a className="text-accent font-semibold underline" href="/jev-models" data-bh-jev-live-link>Current board (all systems) →</a>
    <a className="text-accent underline" href="/jev-models#jev-release-history">Release history</a>
  </nav>;
}
