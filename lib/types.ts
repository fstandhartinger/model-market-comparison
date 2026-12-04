import type { BenchmarkResults } from "./benchmark-scores.mjs";
export interface Benchmarks {
  aa_agentic_index?: number | null;
  /** Historical v1.4 only. */
  aa_coding_agent_index?: number | null;
  aa_coding_agent_index_v2_1?: number | null;
  epoch_eci?: number | null;
  epoch_eci_software?: number | null;
}

export interface EfficiencyProvenance {
  source: string;
  url: string;
  collected_at: string;
  basis: "measured" | "self_reported" | "derived" | "assumed" | "preliminary";
  source_basis?: "measured" | "self_reported" | "derived" | "assumed";
  scope?: string;
  formula?: string;
}

export interface EfficiencyObservation<T = number> extends EfficiencyProvenance {
  value: T;
  window?: { start_date: string; end_date: string };
  stale?: boolean;
}

export interface EfficiencyAttempt {
  source: string;
  url: string | null;
  collected_at: string | null;
  status: string;
  reason?: string;
  or_model_id?: string | null;
  dimension?: string;
  http_status?: number;
}

export interface TokenEfficiency {
  input_output_ratio: EfficiencyObservation & {
    fallback: boolean;
    or_model_id?: string;
    fallback_reason?: string;
    evidence_ref?: string;
    configuration_scope?: string;
    source_updated_at?: string | null;
  };
  attempts: EfficiencyAttempt[];
}

export interface EndpointEfficiency {
  or_model_id: string;
  endpoint_tag: string;
  provider: string;
  cache_hit_rate: (EfficiencyObservation & {
    total_tokens: number;
    source_provider_name: string;
    source_provider_slug: string;
    summary_window: null;
    chart_date_range: { first: string; last: string } | null;
    definition: string;
  }) | null;
  cache_read_per_1m: EfficiencyObservation | null;
  cache_write_per_1m: EfficiencyObservation | null;
  status: string;
  /** D195: collection diagnostics. Present in the dataset and in /api/dataset; omitted from the
   *  per-page subset a model page serialises, which renders neither (see `pageEndpoint`). */
  endpoint_id?: string | null;
  attempts?: EfficiencyAttempt[];
}

export interface EfficiencyDataset {
  schema_version: 1;
  global_io_ratio: EfficiencyObservation & {
    totals: { total_input_tokens: number; total_output_tokens: number; total_requests: number };
    coverage: { returned_rows: number; included_rows: number; excluded_rows: number; included_chutes: number; days: number; selection: string; completeness: string };
  };
  openrouter_endpoints: Record<string, Record<string, EndpointEfficiency>>;
  coverage: Record<string, number>;
  /** CR-62.1: set only on a per-page subset of `openrouter_endpoints`; the catalog-wide typical cache-hit rate. */
  cache_hit_baseline?: import("./effective-cost.mjs").CacheHitBaseline | null;
}

export interface DesignArenaEntry {
  elo?: number | null;
  winRate?: number | null;
  battles?: number | null;
  modelId?: string;
}

export interface Offer {
  source: string;
  provider: string;
  platform: string;
  input_per_1m: number | null;
  output_per_1m: number | null;
  cache_read_per_1m?: number | null;
  cache_write_per_1m?: number | null;
  cache_read_source?: { url: string; date?: string; sha256?: string; locator?: string };
  /** CR-329.1: where a direct (non-OpenRouter) price was read and when; OpenRouter routes derive theirs from or_model_id. */
  price_source?: { url: string; date?: string | null; basis?: string };
  /** CR-329.1: "n/a" = the provider serves the model but publishes no direct price we could collect. */
  price_status?: "n/a";
  price_overrides?: {
    min_prompt_tokens?: number;
    utc_start?: number;
    utc_end?: number;
    utc_days?: string[];
    input_per_1m?: number;
    output_per_1m?: number;
    cache_read_per_1m?: number;
    cache_write_per_1m?: number;
  }[];
  internal_reasoning_per_1m?: number | null;
  input_per_1m_eur?: number | null;
  output_per_1m_eur?: number | null;
  currency?: string;
  region: string;
  unit: string; // "per_1m_token" | "per_request"
  estimated?: boolean;
  notes?: string;
  or_model_id?: string;
  or_canonical_slug?: string | null;
  or_hugging_face_id?: string | null;
  status?: number | null;
  endpoint_tag?: string | null;
  quantization?: string | null;
  context_length?: number | null;
  max_completion_tokens?: number | null;
  provider_model_id?: string | null;
  catalog_status?: string | null;
  hosting_class?: string | null;
  pricing_tier?: string | null;
  route_type?: string | null;
  tee?: boolean; // runs in a Trusted Execution Environment (confidential compute)
  eu_hosted?: boolean; // this specific offer/model is served from an EU region
  eu_policy_equivalent?: boolean; // company-approved EU-filter equivalent; not a technical residency guarantee
  non_us?: boolean; // provider company is not US-based (copied from provider metadata)
  or_provider_slug?: string | null; // OpenRouter provider slug this route resolves to
  data_private?: boolean; // OpenRouter publishes "Does not train" AND "Zero retention" for that provider
}

export interface CopilotTokenPricing {
  input_per_1m: number | null;
  cached_input_per_1m: number | null;
  cache_write_per_1m: number | null;
  output_per_1m: number | null;
  release_status?: string;
  feature_status?: string;
  category?: string;
  long_context?: Record<string, unknown> | null;
  promotion_ends_at?: string | null;
  standard_pricing_from?: string | null;
  standard_input_per_1m?: number | null;
  standard_cached_input_per_1m?: number | null;
  standard_cache_write_per_1m?: number | null;
  standard_output_per_1m?: number | null;
  notes?: string;
}

export interface CopilotPricing {
  multiplier: number | null;
  usd_per_request: number | null;
  notes?: string;
  current?: CopilotTokenPricing;
  fast_mode?: CopilotTokenPricing;
}

export interface ModelRow {
  id: string;
  /** CR-25.6: category composite scores, only for models with a result on every anchor benchmark. */
  category_scores?: Partial<Record<"cat_coding" | "cat_agentic" | "cat_science" | "cat_long_context", number>>;
  family_key: string;
  family_name: string;
  display_name: string;
  org: string;
  variant: string;
  release_date: string | null;
  aa_model_id?: string | null;
  openrouter_metadata?: {
    id?: string | null;
    canonical_slug?: string | null;
    hugging_face_id?: string | null;
    context_window_tokens?: number | null;
  };
  /** CR-827: OpenRouter identity of a fully withdrawn model kept as an unpriced benchmark subject (no offer). */
  openrouter_withdrawn_identities?: { id: string; canonical_slug: string | null }[];
  coding_agent_results_v2_1?: { harness: string; score: number; source_model_name?: string }[];
  coding_agent_results?: { harness: string; score: number; source_model_name?: string }[];
  featured: boolean;
  has_benchmark: boolean;
  has_pricing: boolean;
  benchmarks: Benchmarks;
  designarena: { frontend?: DesignArenaEntry; fullstack?: DesignArenaEntry };
  copilot: CopilotPricing | null;
  offers: Offer[];
  manual_notes?: string;
  benchmark_override_note?: string;
  /** CR-788: every OpenRouter route was withdrawn; kept unpriced because published benchmark observations join this row. */
  benchmark_subject_only?: boolean;
  designarena_attachment_note?: string;
  epoch_eci_attachment_note?: string;
  aa_agentic_attachment_note?: string;
  token_efficiency?: TokenEfficiency;
}

export interface Dataset {
  benchmark_results: BenchmarkResults;
  generated_at: string;
  /** CR-25.6: the anchor benchmarks behind each selectable category score, as resolved by this build. */
  category_scores?: { version: string; categories: { key: string; label: string; group: string; rows: { id: string; name: string; version: string }[] }[] };
  counts: { models: number; families: number; providers: number; offers: number };
  sources: Record<string, string>;
  efficiency?: EfficiencyDataset;
  source_status?: Record<string, { version: string; status: string; collected_at?: string; note?: string; count?: number; path?: string; url?: string }>;
  /** Build-time provenance. `featured_selection` records the R4.4 rule and the exact
   *  shortlist it produced, so the page can publish what it is filtering on. */
  build_diagnostics?: {
    featured_selection?: {
      rule: string;
      top_n: number;
      pins: string[];
      families: { family_key: string; aa_intelligence_index: number; rank: number; reason: string }[];
    };
    [key: string]: unknown;
  };
  models: ModelRow[];
  providers: {
    platform: string; provider: string; model_count: number;
    eu_hosted?: boolean; eu_dedicated?: boolean; non_us?: boolean; hyperscaler?: boolean; data_private?: boolean | null;
    country?: string | null; note?: string; coming_soon?: boolean; website?: string | null; metadata_unverified?: boolean;
  }[];
}

export type ScoreKey =
  | "composite"
  | "aa_coding_agent"
  | "aa_agentic_index"
  | "epoch_eci"
  | "epoch_eci_software"
  | "designarena_frontend"
  | "designarena_fullstack"
  // CR-25.6: the benchmark table's category composites, selectable like any other score.
  | "cat_coding"
  | "cat_agentic"
  | "cat_science"
  | "cat_long_context";

/** Short names for places with no room for the full label — R1.2 puts this in small
 *  parentheses under the "Score" column header, where it must stay a name, not a sentence. */
export const SCORE_SHORT_LABELS: Record<ScoreKey, string> = {
  composite: "Composite",
  aa_coding_agent: "AA Coding Agent v2.1",
  aa_agentic_index: "AA Agentic",
  epoch_eci: "Epoch ECI",
  epoch_eci_software: "Epoch Software ECI",
  designarena_frontend: "DesignArena Web Apps (agentic) Elo",
  designarena_fullstack: "DesignArena Full-Stack Elo",
  cat_coding: "Coding",
  cat_agentic: "Agentic & tool use",
  cat_science: "Science",
  cat_long_context: "Long context",
};

/** Pass 17 (Fable): the names the score pickers show — the same short names the radar and tables use,
 *  never the source-prefixed registry labels ("ArtificialAnalysis — …"). */
export const SCORE_PICKER_LABELS: Record<ScoreKey, string> = {
  composite: "Benchmark Heaven Score (Main Composite)",
  aa_coding_agent: "AA Coding Agent Index v2.1",
  aa_agentic_index: "AA Agentic Index",
  epoch_eci: "Epoch ECI",
  epoch_eci_software: "Epoch Software ECI",
  designarena_fullstack: "DesignArena Full-Stack (Elo)",
  designarena_frontend: "DesignArena Web Apps (agentic, Elo)",
  cat_coding: "Coding (category composite)",
  cat_agentic: "Agentic & tool use (category composite)",
  cat_science: "Science (category composite)",
  cat_long_context: "Long context (category composite)",
};

export const SCORE_LABELS: Record<ScoreKey, string> = {
  composite: "Composite (coverage-neutral, dominance-safe percentiles, 0–100)",
  aa_coding_agent: "ArtificialAnalysis — Coding Agent Index v2.1 (median across complete harnesses; exact model and effort)",
  aa_agentic_index: "ArtificialAnalysis — Agentic Index (relayed via OpenRouter)",
  epoch_eci: "Epoch AI — Capabilities Index (ECI)",
  epoch_eci_software: "Epoch AI — Software Engineering ECI",
  designarena_frontend: "DesignArena — Web Apps (agentic) Elo",
  designarena_fullstack: "DesignArena — Agentic Web Dev (Full-Stack) Elo",
  cat_coding: "Category composite — Coding (weighted average of the category's anchor benchmarks, 0–100)",
  cat_agentic: "Category composite — Agentic & tool use (weighted average of the category's anchor benchmarks, 0–100)",
  cat_science: "Category composite — Science (weighted average of the category's anchor benchmarks, 0–100)",
  cat_long_context: "Category composite — Long context (weighted average of the category's anchor benchmarks, 0–100)",
};
