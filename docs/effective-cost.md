# Effective costs (phase 03)

The default comparison is **modeled USD per task**, not an observed invoice or cost per successful solution. `lib/effective-cost.mjs` is pure arithmetic; `lib/cost.ts` selects the exact model/variant and provider route, attaches provenance, and applies the shared filters. Results are computed from the dataset in the client, not baked into the raw API price fields.

For prices in USD per million tokens:

```
I = output_tokens_per_task × input_output_ratio
USD/task = (I × (1 − hit) × input_price
          + I × hit × cache_read_price
          + additional_cache_write_tokens × cache_write_price
          + output_tokens_per_task × output_price) / 1,000,000
```

Every model uses the same fixed 1,000 output-token task scenario. It is an illustrative workload unit, not a measured task length or an invoice prediction.

**Workload (CR-65.8, 2026-09-17).** By default (`ioBasis: "common"`) every model uses the same I/O ratio — the collected Chutes global ratio, else the 10:1 scenario — so two models with identical prices and tokens/task get identical adjusted cost. Per-model OpenRouter traffic ratios range from 3:1 to 115:1 and describe who uses a model, not what a task costs; multiplying them into the model's own output tokens made Claude Fable 5.1 (max) $73/task against $21 on the common ratio. The per-model mix remains available as `ioBasis: "usage"` ("As used on OpenRouter" in Options), where the table below applies. The I/O ratio in that view uses OpenRouter's general model traffic across all apps and reasoning configurations, then Chutes' global usage. These populations are proxies for coding-agent workloads, not measurements of Claude Code, Codex or opencode task bills. Task aggregates can span many API calls; aggregate input tokens are not a single request's context size.

The explainer also provides `USD/task ÷ (I + output) × 1,000,000`, an equivalent for that model's own token mix. This is **not** the ranking metric: dividing by each model's own token count would cancel output verbosity. Both values have distinct units.

## Degradation policy

Every fallback appears in `assumptions` and the price dialog. Non-finite, negative and nonnumeric values are invalid; observed zeros remain zero for prices, hit rate and I/O ratio. Output/task must be positive.

| Input | Preference / fallback |
| --- | --- |
| Output tokens/task | **1,000 output tokens/task** for every model, an explicit illustrative unit scenario, not an empirical estimate of any model's task length. Such costs are particularly uncertain and can understate long reasoning workloads. |
| I/O ratio | Common workload (default): the fresh Chutes global ratio for every model, else 10:1 for every model. "As used on OpenRouter": usable per-model OpenRouter observation; otherwise the collected Chutes global ratio, flagged as assigned/assumed; last resort **10:1**, an explicit scenario constant. |
| Input/output list prices | If exactly one rate is missing, substitute the published counterpart, visibly assumed (legacy fixed-blend behavior). If both are missing, return unavailable, never free. |
| Cache-hit rate | Exact OpenRouter SKU + endpoint tag + provider identity, with ambiguous/conflicting/stale observations rejected; another endpoint's observation is never borrowed. Otherwise (since 2026-09-15) the **typical baseline**: the median of the fresh, measured OpenRouter endpoint cache-hit rates whose endpoint publishes a cache-read price (`cacheHitBaseline` in `lib/effective-cost.mjs`; 169 endpoints, 72.6% in the 2026-09-15 dataset; at least 20 endpoints, observations at most 30 days older than the build). It lowers cost only where the route publishes a cache-read price below its input price; with no qualifying sample no discount is credited. The baseline is listed under the dialog's Sources. |
| Cache read price | Exact offer's rate; missing/invalid → regular input rate, so no unsupported discount. |
| Additional write volume | CR-65.9 (2026-09-17): when a cache-hit rate is applied and the offer publishes a cache-write price above its input price, `lib/cost.ts` passes `input × (1 − hit)` write tokens with only the surcharge (`write − input`) as the engine's write price — every uncached input token written once, an upper bound. Otherwise **0 additional tokens**. |
| Cache write price | Exact offer's rate; missing/invalid → regular input rate, charged only when additional write tokens are supplied. |
| Overflow | Return unavailable and flag it. No Infinity/NaN bargain. |

The endpoint `cacheHitRate` source does not publish its denominator or precise summary interval. Applying it to input tokens is an **assumption**, shown even for an observed fraction. This limitation prevents claims that endpoint cache behavior is a controlled provider comparison.

Cache-write semantics follow the commissioned additive formula. `cache_write_tokens` means **additional billed tokens not already counted in I**, not every cache miss. Never pass cache creations already included in I at the full write tariff without first removing their base-input charge (or supplying only the incremental write surcharge). There is no inferred write volume. Storage/TTL fees, tools, retries, context-tier transitions, taxes and non-token products are outside the estimate. Provider cache rules differ; see [OpenRouter's caching documentation](https://openrouter.ai/docs/guides/best-practices/prompt-caching).

## UI and persistence

Adjusted mode is on for new users and after the settings key changes from `mmc.settings.v5` to `mmc.settings.v6`. Raw list mode uses the fixed blend selected globally. Scenarios include output-only, 1:1, 3:1, 10:1, 100:1 and input-only. Selecting a fixed blend selects raw mode; toggling adjusted back on preserves that blend for later. Raw I/O columns and subscription/legacy per-request products remain explicitly separate units.

The model explorer defaults to ascending selected cost and shares the benchmark/minimum-score controls. Every adjusted-cost result uses the 1,000-output-token scenario and shows its assumptions in the price details. Each underlined price opens a native keyboard/touch-accessible dialog. It explains the scenario, cache evidence from OpenRouter (or the typical baseline), the cheapest provider that survives the current filters, and, in the overview table, the strongest reasoning variant present in benchmark data — followed by the key rates, cost split and a compact Sources list. The full assumption list remains in the `assumptions` field of the price result (and the models API). When the input/output ratio is the global fallback, its source reads "Proxied from publicly available LLM usage statistics from an inference provider [link]". Price comparisons use the same route eligibility and provider deduplication as before: EU/TEE checks happen per offer; health precedes representative-route selection.

The minimum-score screen ranks the currently eligible models and selected family representatives. It is not a claim that estimated workloads are comparable to fully measured workloads, or that benchmark score is a success probability. Missing task data must stay visibly assumed.

## Source consistency repair

The September 10 sanity check found a legacy manual override changing the **OpenRouter** GPT-5.6 Sol `openai` route to first-party $4/$20 while leaving the endpoint's $0.20 cached-input rate intact. The current [public endpoint API](https://openrouter.ai/api/v1/models/openai/gpt-5.6-sol/endpoints) explicitly publishes $2/$10 with $0.20 cache read for that route. The override was retired, with history retained in `data/raw/manual.json`; all three meters now describe the same offer. This does not alter any native first-party offer. Nonstandard flex/batch tiers stay excluded by the existing ingest policy.

## CR-65.9 (2026-09-17): baseline scope and the read-price check

- The typical cache-hit baseline (median of fresh measured OpenRouter endpoints that publish a cache-read price) applies to
  every route without its own measurement **that publishes a cache-read price**, on OpenRouter or direct. Routes without a
  cache-read price get no rate (`cache.kind = "none"`), never a borrowed one. A measured endpoint rate is never borrowed
  by another endpoint or route.
- `build_diagnostics.cache_read_price_outliers` lists discounted cache-read prices outside ×/÷ 4 of the same provider's
  median read/input ratio (one entry per family; read = input is a no-discount listing and not banded). Source-confirmed
  exceptions carry their citation in `CACHE_READ_RATIO_EXCEPTIONS` — Claude Fable 5.1 and Mythos 5.1 at 0.025× input
  (Anthropic pricing page, read 2026-09-17).
