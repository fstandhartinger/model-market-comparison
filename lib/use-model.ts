// "Use this model" entry on JevBench (open weights) and ImageJevBench rows. Framing (27 Oct 2026): run open-weights decision
// models yourself instead of depending on a closed company; every open-weights row gets the same link, it never touches
// scores or ranks, and the page says that Decision Models is run by the same company. Public since CR-577 (Florian's GO); before that hidden until
// Florian's GO (not before the Decision Models unstealth). Flip USE_MODEL_PUBLIC to true to roll it out; until then it
// only renders in a tab opened with the unpublished ?bh-pv=<token> link. It lasts for that tab only (sessionStorage),
// always shows a PREVIEW banner, and any other ?bh-pv value or the banner's exit button switches it off (10 Oct 2026).

import slugs from '../data/use-model-slugs.json';
import optOutData from '../data/use-model-optout.json';

export const USE_MODEL_PUBLIC = true;
export const USE_MODEL_PARAM = 'bh-pv';
export const USE_MODEL_TOKEN = 'dm-use-7q';
/** sessionStorage key; the 9 Oct preview kept the same key in localStorage, which is now cleared on every visit. */
export const USE_MODEL_STORAGE_KEY = 'bh-use-model-preview';
export const USE_MODEL_HUB = 'https://decisionmodels.io/models';

export type UseModelBenchmark = 'jevbench' | 'imagejevbench';
/** Author-requested link removals only; benchmark results remain untouched. */
// Entries: { benchmark: 'jevbench' | 'imagejevbench', key: the exact row key }.
const optOuts = optOutData as { benchmark: UseModelBenchmark; key: string }[];

export type UseModelTarget = 'hub' | 'dedicated' | 'api' | 'local' | 'hardware';

/** Hub card anchors on decisionmodels.io/models/<slug> (workstream D owns the hub; renamed here if D names them differently). */
export const USE_MODEL_ANCHORS: Record<Exclude<UseModelTarget, 'hub'>, string> = {
  dedicated: 'dedicated', api: 'api', local: 'local', hardware: 'hardware',
};

const SLUGS: Record<UseModelBenchmark, Record<string, string>> = { jevbench: slugs.jevbench, imagejevbench: slugs.imagejevbench };

/** Benchmark system key -> hub slug, from the hub's own mapping (data/use-model-slugs.json, scripts/sync-use-model-slugs.mjs). */
export function useModelSlug(key: string, benchmark: UseModelBenchmark): string {
  return SLUGS[benchmark][key] ?? key.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '');
}

export function useModelHref(key: string, benchmark: UseModelBenchmark, target: UseModelTarget = 'hub'): string {
  const hash = target === 'hub' ? '' : `#${USE_MODEL_ANCHORS[target]}`;
  const slug = useModelSlug(key, benchmark);
  // Attribution for the Decision Models side (board #22 #28951): ref stays for the hub, utm_* for its analytics.
  return `${USE_MODEL_HUB}/${slug}?ref=${benchmark}&utm_source=benchmarkheaven&utm_medium=use-button&utm_campaign=bh-use-button&utm_content=${encodeURIComponent(slug)}${hash}`;
}

/** Page key of the click record: the board page the Use link sits on. */
export const useModelPage = (benchmark: UseModelBenchmark): 'jev-models' | 'image-jev-bench' => benchmark === 'imagejevbench' ? 'image-jev-bench' : 'jev-models';

/** What the Use links render: our own first-party redirect /go/use (funnel measurement S1, lib/use-go.mjs). It validates the
 *  target against the decisionmodels.io allowlist, records the click server-side and answers 302 to
 *  useModelHref(...) plus the UTC day label `dmd` (none under GPC/DNT). Nothing is stored on the visitor's device. The fragment (#dedicated, ...) travels inside `to`. */
export function useModelGoHref(key: string, benchmark: UseModelBenchmark, target: UseModelTarget = 'hub'): string {
  return `/go/use?to=${encodeURIComponent(useModelHref(key, benchmark, target))}&m=${encodeURIComponent(key)}&p=${useModelPage(benchmark)}&t=${target}`;
}

/** One-line disclosure shown in the hover panel and under each ranking while the entry is visible. */
export const USE_MODEL_DISCLOSURE = 'Decision Models is run by the same company as Benchmark Heaven. Every open-weights row gets the same link, whether or not we serve the model; it never affects scores or ranks.';

/** Open-weights rows the hub knows: hosted APIs, wrappers and the Jev reference cannot be hosted or run by the visitor,
 *  and a row the hub has no page for yet shows no button instead of a dead link. */
export function useModelEligible(row: { key: string; api_flag?: boolean; listing?: string }, benchmark: UseModelBenchmark): boolean {
  if (optOuts.some((entry) => entry.benchmark === benchmark && entry.key === row.key)) return false;
  if (row.api_flag) return false;
  if (row.listing && ['reference', 'wrapper', 'api_offering'].includes(row.listing)) return false;
  return row.key in SLUGS[benchmark];
}
