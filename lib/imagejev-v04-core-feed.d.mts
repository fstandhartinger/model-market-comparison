export interface ImageJevV04CoreCell {
  id: string;
  label?: string;
  n: number;
  correct: number;
  accuracy: number;
  chance: number;
  intelligence: number;
}
export interface ImageJevV04CoreBreakdowns {
  image_type: ImageJevV04CoreCell[];
  use_case: ImageJevV04CoreCell[];
  language: ImageJevV04CoreCell[];
}
export interface ImageJevV04CoreRow {
  id: string;
  name: string;
  role: 'candidate' | 'v03_anchor';
  repo: string;
  licence: string;
  n_sealed: number;
  n_public: number;
  intelligence: number;
  calibration: number;
  raw_capability: number;
  composite: number;
  latency_p50_s: number;
  latency_p95_s: number;
  usd_per_1000: number;
  public_vs_sealed_gap_pp: number;
  errors_sealed: number;
  over_10s: { draw1: number; p300: number };
  breakdowns_sealed: ImageJevV04CoreBreakdowns;
  breakdowns_combined: ImageJevV04CoreBreakdowns;
}
export interface ImageJevV04CoreProvenance {
  decision_key: 'imagejev-core-photo-floor-lift-1217';
  synthetic_items: number;
  real_photo_items: number;
  synthetic_pct: number;
  families: number;
  visual_designs: number;
  disclosure: string;
}
export interface ImageJevV04CoreFitAxis {
  n: number;
  median_offset_v03_minus_v04: number;
  mean_offset_v03_minus_v04: number;
  ols_intercept: number;
  ols_slope: number;
  pearson_r: number;
  spearman_rho: number;
  loo_mae_additive_median: number;
  loo_mae_ols: number;
}
export interface ImageJevV04CoreEquating {
  n_anchors_scored: number;
  fits: {
    intelligence: ImageJevV04CoreFitAxis;
    calibration: ImageJevV04CoreFitAxis;
    raw_capability: ImageJevV04CoreFitAxis;
    composite: ImageJevV04CoreFitAxis;
  };
}
export declare const IMAGEJEV_V04_CORE_MIN_CELL_N: 30;
export declare const IMAGEJEV_V04_CORE_PROVENANCE_DECISION: 'imagejev-core-photo-floor-lift-1217';
export interface ImageJevV04CoreFeed {
  schema_version: 1;
  benchmark: 'ImageJevBench';
  track: 'core';
  scale: 'v0.4-core';
  revision: string;
  data_kind: 'measured';
  built_utc: string;
  items_sealed: number;
  items_public: number;
  provenance: ImageJevV04CoreProvenance;
  equating_v03: ImageJevV04CoreEquating | null;
  rows: ImageJevV04CoreRow[];
}
export declare function validateImageJevV04CoreFeed(value: unknown): ImageJevV04CoreFeed | null;
export declare function loadImageJevV04CoreFeed(readText: () => Promise<string>): Promise<ImageJevV04CoreFeed | null>;
