/** Pure cost arithmetic. All prices are USD / million tokens; results are USD.
 * Constants below are explicit scenario assumptions, never measured statistics.
 * See docs/effective-cost.md for scope, fallbacks and cache-write semantics.
 */
export const FALLBACK_OUTPUT_TOKENS = 1000;
export const FALLBACK_IO_RATIO = 10;
export const INPUT_ONLY = 1000000;
// R4.2: 20:1 is the default blend — the realistic input:output ratio for agentic
// coding work — with 30:1 offered next to it.
export const FIXED_BLENDS = [
  { value: 0, label: "Output only (0:1)" },
  { value: 1, label: "1:1 input/output" },
  { value: 3, label: "3:1 input/output" },
  { value: 10, label: "10:1 input/output" },
  { value: 20, label: "20:1 input/output" },
  { value: 30, label: "30:1 input/output" },
  { value: 100, label: "100:1 input/output" },
  { value: INPUT_ONLY, label: "Input only (1:0)" },
];
export const DEFAULT_BLEND = 20;

const nonnegative = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0;
const positive = (x) => nonnegative(x) && x > 0;

function prices(input, output, assumptions) {
  const i = nonnegative(input) ? input : null;
  const o = nonnegative(output) ? output : null;
  if (i == null && o == null) assumptions.push("No valid public input or output price; cost unavailable.");
  else {
    if (i == null) assumptions.push("Input price missing/invalid: output list price substituted (assumed).");
    if (o == null) assumptions.push("Output price missing/invalid: input list price substituted (assumed).");
  }
  return [i ?? o, o ?? i];
}

/** Fixed list-price scenarios deliberately do not use token/task or caching data. */
export function fixedCost(input, output, inputWeight = 10) {
  const assumptions = [];
  if (!nonnegative(inputWeight)) {
    inputWeight = 10;
    assumptions.push("Invalid fixed blend: 10:1 input/output assumed.");
  }
  const [i, o] = prices(input, output, assumptions);
  const value = i == null || o == null ? null : inputWeight === INPUT_ONLY ? i
    : (inputWeight / (inputWeight + 1)) * i + o / (inputWeight + 1);
  return { value, assumptions, inputWeight };
}

/** 2026-09-15: the typical cache-hit rate used when a route has no usable observation of its own.
 * Median of the fresh, measured OpenRouter endpoint cache-hit fractions whose endpoint also publishes
 * a cache-read price (the routes where caching is billed). Deterministic for a dataset; null when
 * fewer than CACHE_BASELINE_MIN_ENDPOINTS observations qualify, so a thin sample never sets a norm. */
export const CACHE_BASELINE_MIN_ENDPOINTS = 20;
export const CACHE_BASELINE_MAX_AGE_DAYS = 30;
export function cacheHitBaseline(efficiency, generatedAt) {
  const built = Date.parse(generatedAt);
  const values = [], dates = [];
  for (const tags of Object.values(efficiency?.openrouter_endpoints ?? {})) for (const endpoint of Object.values(tags ?? {})) {
    const hit = endpoint?.cache_hit_rate, read = endpoint?.cache_read_per_1m;
    if (!hit || hit.stale || hit.basis !== "measured" || !nonnegative(hit.value) || hit.value > 1) continue;
    if (!read || !nonnegative(read.value)) continue;
    const age = built - Date.parse(hit.collected_at);
    if (!Number.isFinite(age) || age > CACHE_BASELINE_MAX_AGE_DAYS * 86400000) continue;
    values.push(hit.value);
    dates.push(String(hit.collected_at).slice(0, 10));
  }
  if (values.length < CACHE_BASELINE_MIN_ENDPOINTS) return null;
  values.sort((a, b) => a - b);
  const mid = values.length / 2;
  const value = values.length % 2 ? values[Math.floor(mid)] : (values[mid - 1] + values[mid]) / 2;
  dates.sort();
  return {
    value, endpoints: values.length, basis: "derived",
    source: "OpenRouter effective pricing statistics", url: "https://openrouter.ai/docs/guides/best-practices/prompt-caching",
    collected_from: dates[0], collected_to: dates[dates.length - 1],
    definition: `Median cache-hit rate of ${values.length} OpenRouter endpoints that publish a cache-read price (observations up to ${CACHE_BASELINE_MAX_AGE_DAYS} days before the dataset build).`,
  };
}

/** CR-65.9: cache-read prices far from what the same provider charges for its other models are usually an extraction
 * slip. Documented exceptions (source-confirmed) are listed with their citation and never warned about. */
export const CACHE_READ_RATIO_EXCEPTIONS = Object.freeze({
  "claude-fable-5.1": "Anthropic pricing: cache hits on Claude Fable 5.1 cost 0.025x the base input price (docs.claude.com pricing, read 2026-09-17)",
  "claude-mythos-5.1": "Anthropic pricing: cache hits on Claude Mythos 5.1 cost 0.025x the base input price (docs.claude.com pricing, read 2026-09-17)",
});
// A read price equal to input (no discount) is a legitimate listing, not a slip; only discounted reads are banded.
export const CACHE_READ_RATIO_BAND = 4;
export function cacheReadPriceOutliers(models, minOffers = 3) {
  const byProvider = new Map();
  for (const model of models ?? []) for (const offer of model.offers ?? []) {
    const input = offer.input_per_1m, read = offer.cache_read_per_1m;
    if (!positive(input) || !nonnegative(read) || read >= input) continue;
    const key = `${offer.platform}::${offer.provider}`;
    if (!byProvider.has(key)) byProvider.set(key, new Map());
    // One entry per model family and ratio: the variants of one family repeat the same offer.
    const family = model.family_key ?? model.id, ratioKey = `${family}|${(read / input).toFixed(6)}`;
    if (!byProvider.get(key).has(ratioKey)) byProvider.get(key).set(ratioKey, { model_id: model.id, family_key: model.family_key, platform: offer.platform, provider: offer.provider, ratio: read / input });
  }
  const out = [];
  for (const [provider, entries] of byProvider) {
    const rows = [...entries.values()];
    if (rows.length < minOffers) continue;
    const sorted = rows.map((r) => r.ratio).sort((a, b) => a - b), mid = sorted.length / 2;
    const median = sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
    if (!(median > 0)) continue;
    for (const r of rows) {
      if (r.ratio >= median / CACHE_READ_RATIO_BAND && r.ratio <= median * CACHE_READ_RATIO_BAND) continue;
      const documented = CACHE_READ_RATIO_EXCEPTIONS[r.family_key] ?? null;
      out.push({ provider, model_id: r.model_id, read_to_input: Number(r.ratio.toFixed(4)), provider_median: Number(median.toFixed(4)), documented });
    }
  }
  return out.sort((a, b) => a.provider.localeCompare(b.provider) || a.model_id.localeCompare(b.model_id));
}

export function effectiveCost(values = {}) {
  const assumptions = [];
  const [inputPrice, outputPrice] = prices(values.input_per_1m, values.output_per_1m, assumptions);
  const choose = (key, fallback, valid, note) => {
    if (valid(values[key])) return values[key];
    assumptions.push(note);
    return fallback;
  };
  const output = choose("output_tokens_per_task", FALLBACK_OUTPUT_TOKENS, positive,
    "Measured output tokens/task unavailable: 1,000 output tokens/task assumed; this is a scenario, not a measured task.");
  const ratio = choose("input_output_ratio", FALLBACK_IO_RATIO, nonnegative,
    "I/O ratio missing/invalid: 10:1 input/output assumed as a last-resort scenario.");
  const hit = choose("cache_hit_rate", 0, (x) => nonnegative(x) && x <= 1,
    "Cache-hit rate missing/invalid: 0% assumed; no cache discount credited.");
  const readPrice = choose("cache_read_per_1m", inputPrice, nonnegative,
    "Cache-read price missing/invalid: regular input price assumed; no read discount.");
  const writes = choose("cache_write_tokens", 0, nonnegative,
    "Cache-write volume unmeasured: 0 additional billed write tokens assumed; write charges are excluded.");
  const writePrice = choose("cache_write_per_1m", inputPrice, nonnegative,
    "Cache-write price missing/invalid: regular input price assumed (only charged if write tokens > 0).");
  const input = output * ratio;
  const inputs = {
    input_tokens_per_task: input, output_tokens_per_task: output, input_output_ratio: ratio,
    cache_hit_rate: hit, cache_write_tokens: writes,
    input_per_1m: inputPrice, output_per_1m: outputPrice,
    cache_read_per_1m: readPrice, cache_write_per_1m: writePrice,
  };
  let terms = inputPrice == null || outputPrice == null ? null : {
    uncached_input: input * (1 - hit) / 1e6 * inputPrice,
    cached_input: input * hit / 1e6 * readPrice,
    cache_write: writes / 1e6 * writePrice,
    output: output / 1e6 * outputPrice,
  };
  let perTask = terms ? Object.values(terms).reduce((a, b) => a + b, 0) : null;
  // Never leak NaN/Infinity or convert malformed overflow into a bargain.
  if (!Number.isFinite(input) || (perTask != null && !Number.isFinite(perTask))) {
    assumptions.push("Cost arithmetic overflow: cost unavailable.");
    perTask = null;
    terms = null;
  }
  const perMillion = perTask == null ? null : perTask / (input + output) * 1e6;
  return {
    effective_cost_per_task: perTask,
    effective_cost_per_1m_tokens: Number.isFinite(perMillion) ? perMillion : null,
    inputs, terms, assumptions, estimated: assumptions.length > 0,
  };
}
