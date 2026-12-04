// Public Benchmark Heaven payloads no longer include fields from Artificial Analysis'
// retired legacy Data API or its token-efficiency snapshot. The dated source files stay
// available to the internal daily worker selector; this boundary protects every site/API
// consumer, including data loaded from the database.

import { COMPOSITE_DEFINITION } from "./composite.mjs";

const LEGACY_AA_MODEL_FIELDS = Object.freeze([
  "aa_metadata",
  "aa_intelligence",
  "aa_reference_price",
  "aa_speed",
  // The legacy model-list response supplied these values; they powered public
  // filters and badges, so retire those UI claims with the source fields.
  "open_weights",
  "deprecated",
]);

const LEGACY_AA_BENCHMARK_FIELDS = Object.freeze([
  "aa_intelligence_index",
  "aa_coding_index",
  "aa_math_index",
  "aa_livecodebench",
  "aa_scicode",
  "aa_terminalbench_hard",
  "aa_tau2",
  "aa_gpqa",
  "aa_mmlu_pro",
  "aa_terminalbench_v2_1",
  "aa_hle",
  "aa_lcr",
  "aa_tau_banking",
]);

const LEGACY_AA_SOURCE_DATES = Object.freeze([
  "artificialanalysis",
  "artificialanalysis_v4",
  "aa_efficiency",
  "aa_efficiency_v4",
]);

const LEGACY_AA_HEADLINE_IDS = /^(?:aa[-_]intelligence[-_]index(?:[-_]v5)?(?:::|$)|aa[-_]coding[-_]index(?:::|$))/;
const LEGACY_AA_RAW_FILES = /(?:^|\/)data\/raw\/(?:artificialanalysis(?:-v4)?|aa-efficiency(?:-v4)?)\.json$/i;

function fromLegacyAaObservation(row) {
  return LEGACY_AA_HEADLINE_IDS.test(String(row?.benchmark_id || row?.id || ""))
    || LEGACY_AA_RAW_FILES.test(String(row?.source?.file || ""));
}

function dropHeadlineRecords(records) {
  if (Array.isArray(records)) return records
    .filter((row) => typeof row === "string" ? !LEGACY_AA_HEADLINE_IDS.test(row) : !fromLegacyAaObservation(row))
    .map(dropHeadlineRecords);
  if (!records || typeof records !== "object") return records;
  return Object.fromEntries(Object.entries(records)
    .filter(([key, value]) => !LEGACY_AA_HEADLINE_IDS.test(key) && !fromLegacyAaObservation(value))
    .map(([key, value]) => [key, dropHeadlineRecords(value)]));
}

/** Return a detached dataset containing no retired legacy-AA fields or snapshot values. */
export function retireLegacyAaFields(input) {
  const dataset = structuredClone(input);
  if (!dataset || typeof dataset !== "object") return dataset;

  for (const model of dataset.models || []) {
    for (const key of LEGACY_AA_MODEL_FIELDS) delete model[key];
    // The builder sets aa_model_id on rows created by the legacy model feed.
    // Their release dates come from that feed. Other rows have independent dates.
    if (model.aa_model_id) model.release_date = null;
    for (const key of LEGACY_AA_BENCHMARK_FIELDS) delete model.benchmarks?.[key];
    if (model.token_efficiency) {
      delete model.token_efficiency.aa;
      // Attempts are diagnostic records; remove the retired website/API probes while
      // retaining independent OpenRouter and Chutes collection status.
      if (Array.isArray(model.token_efficiency.attempts)) {
        model.token_efficiency.attempts = model.token_efficiency.attempts.filter((attempt) =>
          !/artificialanalysis\.ai|aa[-_ ]efficiency/i.test(`${attempt?.source || ""} ${attempt?.url || ""}`));
      }
    }
    // This flag was derived from the removed Intelligence Index. The public client
    // recomputes it from the remaining Composite inputs.
    delete model.featured;
    const coverage = dataset.benchmark_results?.coverage?.by_model?.[model.id];
    const registryCount = coverage?.capability_available ?? coverage?.available ?? 0;
    const remainingHeadline = Object.values(model.benchmarks || {}).some((value) => typeof value === "number" && Number.isFinite(value))
      || Object.values(model.designarena || {}).some((value) => typeof value?.elo === "number" && Number.isFinite(value.elo))
      || (model.coding_agent_results_v2_1 || []).some((row) => typeof row?.score === "number" && Number.isFinite(row.score));
    model.has_benchmark = registryCount > 0 || remainingHeadline;
  }

  for (const key of LEGACY_AA_SOURCE_DATES) delete dataset.sources?.[key];
  delete dataset.aa_key_freezes;
  if (dataset.source_status) {
    delete dataset.source_status.aa_intelligence_index;
    delete dataset.source_status.aa_index_v4;
    delete dataset.source_status.featured_selection;
    const composite = dataset.source_status.composite;
    if (composite) {
      dataset.source_status.composite = {
        version: COMPOSITE_DEFINITION.version,
        status: "recompute_required_on_definition_change",
        collected_at: composite.collected_at,
        note: "Coding Agent input is v2.1 only, with no older-version fallback. Historical Composite values must be recomputed from common benchmark inputs before comparing definitions.",
      };
    }
  }
  if (dataset.efficiency) {
    delete dataset.efficiency.aa_unmatched;
    if (dataset.efficiency.coverage) {
      for (const key of Object.keys(dataset.efficiency.coverage)) if (key.startsWith("aa_")) delete dataset.efficiency.coverage[key];
    }
  }

  // Builder diagnostics are internal and include AA row counts and its former top-20 list.
  delete dataset.build_diagnostics;

  const results = dataset.benchmark_results;
  if (results && typeof results === "object") {
    // Historical estimates and keyed benchmark maps are nested several layers deep.
    // Walk the complete result tree so no direct legacy-index row survives in a
    // less common collection or in the full dataset export.
    dataset.benchmark_results = dropHeadlineRecords(results);
    const publicResults = dataset.benchmark_results;
    if (Array.isArray(publicResults.benchmark_kinds)) {
      publicResults.benchmark_kinds = publicResults.benchmark_kinds.filter((row) => !LEGACY_AA_HEADLINE_IDS.test(String(row?.benchmark_id || row?.id || "")));
    }
    if (Array.isArray(publicResults.judged_benchmarks)) {
      publicResults.judged_benchmarks = publicResults.judged_benchmarks.filter((id) => !LEGACY_AA_HEADLINE_IDS.test(String(id)));
    }
  }

  return dataset;
}

/** Remove the internal legacy-AA UUID crosswalk from the full public dataset export. */
export function publicDataset(input) {
  const dataset = structuredClone(input);
  if (Array.isArray(dataset?.models)) dataset.models = dataset.models.map(publicModel);
  return dataset;
}

/** Remove the internal legacy-AA UUID crosswalk from a public model response. */
export function publicModel(input) {
  const model = structuredClone(input);
  if (model && typeof model === "object") {
    delete model.aa_model_id;
    delete model.open_weights;
    delete model.deprecated;
  }
  return model;
}
