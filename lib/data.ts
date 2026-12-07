import type { Dataset, ModelRow, Offer, ScoreKey } from "./types";
import bundled from "../data/dataset.json";
import { loadFromDb } from "./db";
import { isFreeRoute } from "./free-route.mjs";
import { retireLegacyAaFields } from "./retired-aa-fields.mjs";
import { unstable_noStore as noStore } from "next/cache";

let cache: { at: number; data: Dataset } | null = null;
const TTL = 5 * 60 * 1000;

/** Server-side dataset from Postgres when seeded, otherwise the bundled snapshot.
 * Retired AA source measurements are stripped before site/API consumers receive it;
 * the UUID join key remains server-only for retained historical benchmark captures. */
export async function getDataset(): Promise<Dataset> {
  // The imported snapshot is immutable for this deployment and can be prerendered.
  // A configured DB remains request-rendered, including on our process-cache hits.
  if (process.env.DATABASE_URL) noStore();
  // CR-964: the bundled snapshot never changes inside one deployment, so it is copied once per process. The 5-minute
  // TTL only matters for a DB; on the bundled path it re-copied the 60 MB dataset and rebuilt the view and matrix every
  // 5 minutes (a ~3.4 s event-loop stop each time, measured under /benchmarks/result replay, plus old and new copies
  // alive together while requests still held the old one).
  if (cache && (!process.env.DATABASE_URL || Date.now() - cache.at < TTL)) return cache.data;
  let data = bundled as unknown as Dataset;
  let from = "bundled";
  if (process.env.DATABASE_URL) {
    try {
      const db = await loadFromDb();
      if (db && db.models.length) { data = db; from = "postgres"; }
    } catch (e) {
      console.warn("[data] DB load failed, using bundled snapshot:", (e as Error).message);
    }
  }
  data = retireLegacyAaFields(data) as Dataset;
  (data as Dataset & { _source?: string })._source = from;
  cache = { at: Date.now(), data };
  return data;
}

export function clearCache() { cache = null; }

// --- Pricing helpers -------------------------------------------------------

/** Blended $/1M tokens for an input:output weighting (default 10:1). */
export function blendedCost(input: number | null, output: number | null, inputWeight = 10): number | null {
  if (input == null && output == null) return null;
  const i = input ?? output ?? 0;
  const o = output ?? input ?? 0;
  return (inputWeight * i + o) / (inputWeight + 1);
}

/** Priced token offers; CR-50.1: free ($0 / ":free") routes are not a paid price and are left out. */
export function tokenOffers(model: ModelRow): Offer[] {
  return (model.offers || []).filter((o) => o.unit === "per_1m_token" && (o.input_per_1m != null || o.output_per_1m != null) && !isFreeRoute(o));
}

/** Cheapest token offers by 10:1 blended cost. */
export function cheapestOffers(
  model: ModelRow,
  n = 5,
  inputWeight = 10,
  predicate: (offer: Offer) => boolean = () => true,
): (Offer & { blended: number })[] {
  const ranked = tokenOffers(model)
    .filter(predicate)
    .map((o) => ({ ...o, blended: blendedCost(o.input_per_1m, o.output_per_1m, inputWeight) ?? Infinity }))
    .filter((o) => Number.isFinite(o.blended))
    .sort((a, b) => a.blended - b.blended);
  const seen = new Set<string>();
  return ranked.filter((offer) => {
    const key = `${offer.platform}::${offer.provider}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, n);
}

/** Representative (cheapest) blended cost for the cost axis of the scatter. */
export function modelCost(model: ModelRow, inputWeight = 10): number | null {
  const c = cheapestOffers(model, 1, inputWeight);
  if (c.length) return c[0].blended;
  return null;
}

// --- Score helpers ---------------------------------------------------------

export function scoreOf(model: ModelRow, key: ScoreKey): number | null {
  switch (key) {
    case "aa_coding_agent": return model.benchmarks?.aa_coding_agent_index_v2_1 ?? null;
    case "aa_agentic_index": return model.benchmarks?.aa_agentic_index ?? null;
    case "epoch_eci": return model.benchmarks?.epoch_eci ?? null;
    case "epoch_eci_software": return model.benchmarks?.epoch_eci_software ?? null;
    case "designarena_frontend": return model.designarena?.frontend?.elo ?? null;
    case "designarena_fullstack": return model.designarena?.fullstack?.elo ?? null;
    case "cat_coding": case "cat_agentic": case "cat_science": case "cat_long_context": return model.category_scores?.[key] ?? null;
    case "composite": return null; // computed client-side from five potential slots, model-mean imputation, and DA battle counts
  }
}
