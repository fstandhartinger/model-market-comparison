// Versioned observations are additive: this module never writes legacy benchmark slots.
import { buildHistoricalEstimates } from './benchmark-history.mjs';
export const MISSING_STATUSES = ['unknown', 'not_tested', 'not_published', 'source_unreachable', 'contested'];
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const date = (v) => text(v) && /^\d{4}-\d\d-\d\d(?:T|$)/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v.slice(0, 10);
const url = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const fail = (message) => { throw new Error(`Benchmark scores: ${message}`); };

export function validateScoreSource(s, label) {
  if (!s || !url(s.url) || !date(s.retrieved_at) || !(s.published_at === null || date(s.published_at))
      || !/^[a-f0-9]{64}$/.test(s.sha256 || '') || !text(s.file) || s.file.startsWith('/')
      || s.file.split('/').includes('..') || !text(s.locator)) fail(`${label}: missing or invalid source provenance`);
}

export function validateBenchmarkScores(snapshot, registry, modelIds = null) {
  if (snapshot?.schema_version !== 1 || !Array.isArray(snapshot.observations) || !Array.isArray(snapshot.missing)
      || !Array.isArray(snapshot.collections) || !Array.isArray(snapshot.rejected)) fail('schema');
  const entries = new Map(registry.entries.map((e) => [e.id, e]));
  const ids = new Set();
  for (const o of snapshot.observations) {
    const e = entries.get(o.benchmark_id);
    if (!e || !text(o.id) || ids.has(o.id)) fail(`${o.id}: unknown version or duplicate id`);
    ids.add(o.id);
    if (!finite(o.value) || o.unit !== e.scoring.unit) fail(`${o.id}: numeric value/unit`);
    const [lo, hi] = e.scoring.range;
    if (lo !== null && o.value < lo || hi !== null && o.value > hi) fail(`${o.id}: outside published score range`);
    // CR-65.10: 'preliminary' = announced, chart-read or otherwise not yet reproducible; display only.
    if (!['measured', 'self_reported', 'derived', 'preliminary'].includes(o.basis)) fail(`${o.id}: invalid basis`);
    if (o.basis === 'derived' && (!['measured', 'self_reported'].includes(o.source_basis) || !text(o.derivation?.formula) || !Array.isArray(o.derivation?.inputs) || !o.derivation.inputs.length || !o.derivation.inputs.every(finite))) fail(`${o.id}: incomplete derivation`);
    if (o.basis !== 'derived' && (o.source_basis !== undefined || o.derivation !== undefined)) fail(`${o.id}: derivation requires derived basis`);
    if (o.confidence_interval !== undefined) {
      const ci = o.confidence_interval;
      if (!ci || typeof ci !== 'object' || Array.isArray(ci) || !finite(ci.level) || ci.level <= 0 || ci.level >= 1
          || !finite(ci.lower) || !finite(ci.upper) || ci.lower > o.value || o.value > ci.upper) fail(`${o.id}: invalid confidence interval`);
    }
    const s = o.subject;
    if (!s || !text(s.source_id) || !text(s.name) || !(s.model_id === null || text(s.model_id))
        || !(s.variant === null || text(s.variant)) || !(s.harness === null || text(s.harness))) fail(`${o.id}: subject identity`);
    if (s.model_id !== null && modelIds && !modelIds.has(s.model_id)) fail(`${o.id}: unknown model`);
    if (!text(o.protocol) || !(o.comparison_key === null || text(o.comparison_key))) fail(`${o.id}: comparison protocol`);
    if (o.comparison_key !== null && (!text(o.comparison_note) || s.model_id === null)) fail(`${o.id}: comparison needs an exact model and documented compatibility`);
    validateScoreSource(o.source, o.id);
    if (o.supporting_sources !== undefined && !Array.isArray(o.supporting_sources)) fail(`${o.id}: supporting sources`);
    for (const source of o.supporting_sources || []) validateScoreSource(source, o.id);
  }
  const cells = new Set();
  for (const m of snapshot.missing) {
    if (!entries.has(m.benchmark_id) || !text(m.model_id) || modelIds && !modelIds.has(m.model_id)
        || !MISSING_STATUSES.includes(m.status) || !text(m.reason)) fail('invalid missing cell');
    const key = `${m.model_id}\0${m.benchmark_id}`;
    if (cells.has(key)) fail('duplicate missing cell');
    cells.add(key);
    validateScoreSource(m.source, key);
    if (m.status !== 'contested' && snapshot.observations.some((o) => o.benchmark_id === m.benchmark_id && o.subject.model_id === m.model_id)) fail('missing cell contradicts published observation');
  }
  const collectionIds = new Set();
  for (const c of snapshot.collections) {
    if (!entries.has(c.benchmark_id) || collectionIds.has(c.benchmark_id) || !text(c.reason)
        || !['collected', 'not_published', 'source_unreachable', 'contested', 'manual_required'].includes(c.status)
        || !url(c.source_url)) fail(`invalid collection ${c.benchmark_id}`);
    collectionIds.add(c.benchmark_id);
  }
  if (registry.entries.some((e) => !collectionIds.has(e.id))) fail('collection plan does not cover every registry identity');
  if (snapshot.details !== undefined) {
    if (!snapshot.details || typeof snapshot.details !== 'object' || Array.isArray(snapshot.details)) fail('details must be an object keyed by benchmark id');
    for (const [id, value] of Object.entries(snapshot.details)) {
      if (!entries.has(id) || !value || typeof value !== 'object' || Array.isArray(value)) fail(`invalid observation details for ${id}`);
    }
  }
  return snapshot;
}

// Compare only explicitly audited, same-version, same-model/configuration pairs.
// No family aliases, cross-version normalization or choice of the largest claim.
export function computeDivergences(observations) {
  const groups = new Map();
  for (const o of observations) {
    if (!o.subject.model_id || !o.comparison_key) continue;
    const key = JSON.stringify([o.subject.model_id, o.benchmark_id, o.unit, o.subject.variant, o.subject.harness, o.comparison_key]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  const result = [];
  for (const group of groups.values()) for (const claim of group.filter((o) => (o.source_basis ?? o.basis) === 'self_reported')) {
    for (const measured of group.filter((o) => (o.source_basis ?? o.basis) === 'measured')) {
      if (claim.source.url === measured.source.url) continue;
      const delta = claim.value - measured.value;
      const relative = measured.value === 0 ? null : delta / Math.abs(measured.value) * 100;
      if (!finite(delta) || relative !== null && !finite(relative)) fail('nonfinite divergence');
      result.push({ id: `${claim.id}--vs--${measured.id}`, model_id: claim.subject.model_id,
        benchmark_id: claim.benchmark_id, basis: 'derived', self_reported_id: claim.id, measured_id: measured.id,
        self_reported_value: claim.value, measured_value: measured.value, delta, unit: claim.unit,
        relative_percent: relative, formula: 'self_reported - measured; relative = delta / abs(measured) * 100; zero denominator => null',
        comparison_key: claim.comparison_key, source_urls: [claim.source.url, measured.source.url],
        source_dates: [claim.source.retrieved_at, measured.source.retrieved_at] });
    }
  }
  return result;
}

export function benchmarkCell(results, modelId, benchmarkId) {
  if (!results.registry.some((e) => e.id === benchmarkId)) throw new Error(`Unknown benchmark version: ${benchmarkId}`);
  const scores = results.observations.filter((o) => o.subject.model_id === modelId && o.benchmark_id === benchmarkId);
  const missing = results.missing.find((m) => m.model_id === modelId && m.benchmark_id === benchmarkId);
  if (missing) return { ...missing, observations: scores };
  if (scores.length) return { model_id: modelId, benchmark_id: benchmarkId, status: 'available', observations: scores };
  const collection = results.collections.find((c) => c.benchmark_id === benchmarkId);
  // A failed source is collection-level evidence; it is not proof of testing.
  const unavailable = collection?.status === 'source_unreachable';
  return { model_id: modelId, benchmark_id: benchmarkId, status: unavailable ? 'source_unreachable' : 'unknown',
    reason: unavailable ? collection.reason : 'No attributable result for this exact model configuration. Testing/publication status is unknown.',
    source_url: collection?.source_url ?? null, observations: [] };
}

/**
 * CR-803: ingestion sees the preceding catalog, while build-dataset has today's
 * refreshed offers. Reapply existing reviewed measured joins for returning models.
 * Self-reported rows still need ingestion's independent receipt verification;
 * previously withheld/annotated rows and non-public observations are left alone.
 */
export function restoreReviewedMeasuredJoins(snapshot, models, identityMap) {
  const known = new Set(models.map((m) => m.id));
  const joins = new Map((identityMap.entries ?? []).map((e) => [`${e.benchmark_id}\0${e.source_id}`, e]));
  let changed = false;
  const observations = snapshot.observations.map((o) => {
    if (!o.id.startsWith('public:') || o.subject.model_id !== null || o.join_note || o.identity_review
        || (o.source_basis ?? o.basis) !== 'measured') return o;
    const entry = joins.get(`${o.benchmark_id}\0${o.subject.source_id}`);
    if (!entry || entry.basis === 'self_reported' || !known.has(entry.model_id)) return o;
    const reviewedAt = entry.reviewed_at ?? identityMap.reviewed_at;
    if (!reviewedAt) throw new Error(`Identity map entry has no review date: ${o.id}`);
    changed = true;
    return { ...o, subject: { ...o.subject, model_id: entry.model_id }, join_note: `Reviewed identity map ${reviewedAt}: ${entry.rule}` };
  });
  return changed ? { ...snapshot, observations } : snapshot;
}

/**
 * Score rows carry the catalog id of the build that ingested them. When a source renames a model (AA: new slug, same UUID),
 * re-key the rows: first learn old id → new id from rows whose source id is an AA UUID of exactly one current row, then apply
 * that mapping to every row (OpenRouter, Epoch and curated rows of the same model included). Rows whose model cannot be
 * resolved are withheld instead of failing the build. Pure function of (snapshot, models): build-dataset and the prebuild
 * validator reach the same result. The input (already evidence-verified) is not mutated.
 */
export function reconcileScoreModelIds(snapshot, models) {
  const known = new Set(models.map((m) => m.id));
  const byAaId = new Map();
  for (const m of models) if (m.aa_model_id) byAaId.set(m.aa_model_id, [...(byAaId.get(m.aa_model_id) ?? []), m.id]);
  const remap = new Map();
  for (const o of snapshot.observations ?? []) {
    const id = o.subject?.model_id;
    if (id == null || known.has(id)) continue;
    const rows = byAaId.get(o.subject.source_id) ?? [];
    if (rows.length !== 1) continue;
    if (remap.has(id) && remap.get(id) !== rows[0]) { remap.set(id, null); continue; } // ambiguous: withhold
    if (!remap.has(id)) remap.set(id, rows[0]);
  }
  const target = (id) => (id == null || known.has(id) ? id : remap.get(id) ?? undefined);
  const observations = [], withheld = [];
  for (const o of snapshot.observations ?? []) {
    const id = target(o.subject?.model_id ?? null);
    if (id === undefined) { withheld.push(o.id); continue; }
    observations.push(id === o.subject.model_id ? o : { ...o, subject: { ...o.subject, model_id: id } });
  }
  const seen = new Set(), missing = [];
  for (const m of snapshot.missing ?? []) {
    const id = target(m.model_id);
    if (id == null) { withheld.push(`missing:${m.model_id}:${m.benchmark_id}`); continue; }
    const key = `${id}\0${m.benchmark_id}`;
    if (seen.has(key)) continue; // a re-keyed cell collides with one recorded under the new id: keep the first
    seen.add(key);
    missing.push(id === m.model_id ? m : { ...m, model_id: id });
  }
  const unchanged = !withheld.length && ![...remap.values()].some(Boolean);
  const finalMissing = unchanged ? missing : missing.filter((m) => m.status === 'contested' || !observations.some((o) => o.benchmark_id === m.benchmark_id && o.subject.model_id === m.model_id));
  return { snapshot: unchanged ? snapshot : { ...snapshot, observations, missing: finalMissing },
    remapped: [...remap].filter(([, b]) => b).map(([a, b]) => `${a} → ${b}`), withheld };
}

export function buildBenchmarkResults(snapshot, registry, models, history = null, supplementalObservations = []) {
  validateBenchmarkScores(snapshot, registry, new Set(models.map((m) => m.id)));
  const results = { ...snapshot, registry: registry.entries, divergences: computeDivergences(snapshot.observations) };
  // Cost boards (`Efficiency`) are published results, but they measure spend, not capability.
  // They are counted in `available` like any cell and excluded from `capability_available`,
  // which is what the product's "#benchmarks" column means.
  const capabilityEntries = new Set(registry.entries.filter((e) => e.category !== 'Efficiency').map((e) => e.id));
  const byModel = Object.fromEntries(models.map((m) => [m.id, { total_benchmarks: registry.entries.length,
    total_capability_benchmarks: capabilityEntries.size, available: 0, capability_available: 0,
    unknown: 0, not_tested: 0, not_published: 0, source_unreachable: 0, contested: 0, measured: 0, self_reported: 0 }]));
  const byBenchmark = Object.fromEntries(registry.entries.map((e) => [e.id, { total_models: models.length, available: 0,
    unknown: 0, not_tested: 0, not_published: 0, source_unreachable: 0, contested: 0, measured: 0, self_reported: 0,
    observations: 0, unmatched_observations: 0 }]));
  const cells = new Map();
  for (const o of snapshot.observations) {
    byBenchmark[o.benchmark_id].observations++;
    if (!o.subject.model_id) { byBenchmark[o.benchmark_id].unmatched_observations++; continue; }
    const key = `${o.subject.model_id}\0${o.benchmark_id}`;
    if (!cells.has(key)) cells.set(key, new Set());
    cells.get(key).add(o.source_basis ?? o.basis);
  }
  const missing = new Map(snapshot.missing.map((m) => [`${m.model_id}\0${m.benchmark_id}`, m.status]));
  const unreachable = new Set(snapshot.collections.filter((c) => c.status === 'source_unreachable').map((c) => c.benchmark_id));
  for (const model of models) for (const entry of registry.entries) {
    const key = `${model.id}\0${entry.id}`;
    const bases = cells.get(key);
    const status = missing.get(key) ?? (bases ? 'available' : unreachable.has(entry.id) ? 'source_unreachable' : 'unknown');
    for (const counter of [byModel[model.id], byBenchmark[entry.id]]) {
      counter[status]++;
      // A preliminary count appears only where one exists (CR-65.10), so current coverage records keep their shape.
      for (const basis of bases || []) counter[basis] = (counter[basis] ?? 0) + 1;
    }
    if (status === 'available' && capabilityEntries.has(entry.id)) byModel[model.id].capability_available++;
  }
  results.coverage = { by_model: byModel, by_benchmark: byBenchmark,
    note: 'Denominators are catalog model configurations × versioned registry entries; capability_available excludes Efficiency (cost) boards. Basis counts count covered cells, not runs; measured and self_reported may overlap. Unmatched source identities remain in observations and never inflate catalog coverage.' };
  if (history) results.historical = buildHistoricalEstimates({ observations: [...snapshot.observations, ...supplementalObservations], registry, history,
    withheldLocators: snapshot.rejected.filter((r) => r.withheld && r.locator).map((r) => ({ benchmark_id: r.benchmark_id, locator: r.locator })),
    withheldModels: snapshot.rejected.filter((r) => r.withheld && r.model_id).map((r) => `${r.benchmark_id}#${r.model_id}`),
    // D219 (2026-09-26): a withheld rejection that names an unjoined *source label* reaches the retained states
    // that predate `source_locator` (everything before 2026-09-18 carries only `subject_name`), which is where
    // 54 corrected eqbench badges came back as "no longer published" estimates of measurements still on the board.
    withheldSourceLabels: snapshot.rejected.filter((r) => r.withheld && !r.model_id && r.source_id).map((r) => `${r.benchmark_id}\0${r.source_id}`),
    // CR-923: source rows still on the board that the ingest cannot place on a catalog row (no catalog offer).
    publishedLocators: snapshot.rejected.filter((r) => r.still_published && r.locator).map((r) => r.locator) });
  return results;
}

/**
 * CR-65.15 (audit D6): one source can list the same model twice with different values (the Elimination Game
 * README has "Gemini 2.5 Pro" in rows 124 and 137: 4.468 and 3.697). Which one we showed depended on the
 * observation order. Such rows stay in the data as unmatched source rows and are recorded as withheld; no
 * value is picked. Same value twice is a harmless duplicate and stays joined.
 * Mutates the observations; returns the rejected records to append.
 */
export function withholdConflictingSourceRows(observations) {
  const groups = new Map();
  for (const o of observations) {
    const s = o.subject || {};
    // Measured leaderboard rows only: a vendor document's per-domain sub-scores (tau2 retail/airline/telecom) share a
    // benchmark and model by design and carry their own review receipts.
    if (!s.model_id || (o.source_basis ?? o.basis) !== 'measured') continue;
    const key = [o.benchmark_id, s.model_id, s.variant ?? '', s.harness ?? '', o.source_basis ?? o.basis ?? '', o.source?.url ?? ''].join('\0');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  const rejected = [];
  for (const rows of groups.values()) {
    const values = [...new Set(rows.map((o) => o.value))];
    if (values.length < 2) continue;
    const reason = `Withheld: the source lists ${rows[0].subject.model_id} ${rows.length} times with different values (${values.join(', ')}); no row is attributed until the source disambiguates them.`;
    for (const o of rows) {
      rejected.push({ benchmark_id: o.benchmark_id, source_id: o.subject.source_id ?? null, reason, withheld: true, locator: o.source?.locator ?? null, model_id: o.subject.model_id });
      o.subject.model_id = null;
      o.join_note = reason;
    }
  }
  return rejected;
}
