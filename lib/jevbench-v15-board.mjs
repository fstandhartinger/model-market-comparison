import { jevArchFields, jevArchFor } from './jevbench-architecture.mjs';
// CR-205: the v1.5 board restores the full v1.4.2.2 page structure on /jev-models — the capability ranking,
// the capability-vs-cost/speed bubble charts, the interactive composite chart with weight sliders, the
// two-system compare view and the complete tables — fed by the aggregate-only v1.5 release artifact.
// No Node imports: the client-side score chart re-scores rows with jevV15BoardScore.

export const JEV_V15_AXES = ['intelligence', 'calibration', 'speed', 'cost'];
const GATE_FLOOR = 50;

/** The v1.5 composite on arbitrary axis weights, as the artifact's published `views` compute it: an axis at
 *  weight 0 drops out of the harmonic mean entirely (a zero or missing axis there does not zero the score),
 *  while the Intelligence / Speed / Cost low-axis gates still apply even at weight 0 — which is why the
 *  "Intelligence only" view is not just the Intelligence column. With the official all-positive weights this
 *  is identical to the scorer's jevV15Composite at floor 50 (options A and B). */
export function jevV15BoardScore(axes, weights) {
  const used = JEV_V15_AXES.filter((axis) => (weights?.[axis] ?? 0) > 0);
  if (!used.length) return null;
  const values = used.map((axis) => axes?.[axis]);
  if (values.some((v) => !Number.isFinite(v))) return null;
  if (values.some((v) => v <= 0)) return 0;
  const total = used.reduce((sum, axis) => sum + weights[axis], 0);
  let score = total / used.reduce((sum, axis, i) => sum + weights[axis] / values[i], 0);
  for (const axis of ['intelligence', 'speed', 'cost']) if (axes[axis] < GATE_FLOOR) score *= (axes[axis] / GATE_FLOOR) ** 2;
  return score;
}

/** Alternative pricing changes only Cost, uses the active scorer/weights, and replaces this row
 * in the current score ordering. Ties share a rank; unranked disclosures cannot outrank a model. */
export function jevBoardAlternative(row, rows, weights, rescore = jevV15BoardScore) {
  if (!row.alt || !Number.isFinite(row.alt.axes?.cost)) return null;
  const score = rescore({ ...row.axes, cost: row.alt.axes.cost }, weights);
  if (score == null) return null;
  const rank = 1 + rows.filter((other) => other.key !== row.key && other.ranked && Number.isFinite(other.jevbench_score) && other.jevbench_score > score).length;
  return { score, rank, label: row.alt.label, note: row.alt.note };
}

/** "Accuracy 60:20:20" style view names encode Intelligence : Speed : Cost with Calibration at 0. */
function viewNameToWeights(name) {
  if (/^intelligence only$/i.test(name)) return { intelligence: 100, calibration: 0, speed: 0, cost: 0 };
  const m = String(name).match(/(\d+)\s*:\s*(\d+)\s*:\s*(\d+)\s*$/);
  if (!m) return null;
  return { intelligence: Number(m[1]), calibration: 0, speed: Number(m[2]), cost: Number(m[3]) };
}

const sameWeights = (a, b) => {
  const ta = JEV_V15_AXES.reduce((t, k) => t + (a[k] ?? 0), 0), tb = JEV_V15_AXES.reduce((t, k) => t + (b[k] ?? 0), 0);
  return ta > 0 && tb > 0 && JEV_V15_AXES.every((k) => Math.abs(a[k] / ta - b[k] / tb) < 1e-9);
};

/** Slider presets for the v1.5 explorer: the official equal weights first (the reset state), the secondary
 *  option B, then every published `views` entry that parses, then Capability only — the measure the
 *  headline capability ranking uses. Views equal to the official weights are not repeated. */
export function jevV15SliderPresets(artifact) {
  const presets = [{ name: 'Official 25:25:25:25', weights: { intelligence: 25, calibration: 25, speed: 25, cost: 25 } }];
  const optionB = artifact?.options?.B?.weights;
  if (optionB) presets.push({ name: `Option B ${JEV_V15_AXES.map((axis) => Math.round(optionB[axis] ?? 0)).join(':')}`, weights: JEV_V15_AXES.reduce((acc, axis) => ({ ...acc, [axis]: Math.round(optionB[axis] ?? 0) }), {}) });
  for (const name of artifact?.views ?? []) {
    const weights = viewNameToWeights(name);
    if (!weights || presets.some((p) => sameWeights(p.weights, weights))) continue;
    presets.push({ name: name.replace(/^Emphasis on /, ''), weights });
  }
  const capability = { intelligence: 50, calibration: 50, speed: 0, cost: 0 };
  if (!presets.some((p) => sameWeights(p.weights, capability))) presets.push({ name: 'Capability only', weights: capability });
  return presets;
}

/** The fields the shared chart rows and the capability/bubble views read, mapped from a v1.5 system row.
 *  v1.5 publishes per-type competence instead of single public/sealed accuracies, so those columns stay null
 *  rather than showing an I-score as if it were an accuracy. */
export function jevV15BoardSystem(row) {
  return {
    ...row,
    ...jevArchFields('jevbench', row),
    public_accuracy: null,
    sealed_accuracy: null,
    public_minus_sealed_gap_pp: null,
    endpoint_kind: row.endpoint_kind ?? undefined,
    endpoint_condition: row.endpoint_condition ?? undefined,
    speed: row.speed ? { ...row.speed, adjustment: row.speed.adjustment ?? undefined } : row.speed,
  };
}

/** CR-937 (page weight): the architecture overlay without `archEvidence`. No component reads the evidence text (it is the
 *  ~500-byte source note behind the badges), so the client-bound board rows leave it out; arch and archBadges are unchanged. */
function jevArchLite(row) {
  const { archEvidence: _archEvidence, ...arch } = jevArchFields('jevbench', row);
  return arch;
}

/** Bounded chart transport. Keep in sync with the ranking, method chips, class and 3D consumers.
 * Never spread the release row: v16/underlying contain large measurement aggregates. */
export function jevV16ChartRow(row) {
  // CR-937 (page weight): fields no chart consumer reads stay out of the RSC props: composite_ci95, licence, endpoint_condition
  // (long free text), archEvidence, cost.basis (long text) and all but three draw fields (release, measured_on, label are the
  // draw chip and its tooltip), including v1.8.32's d1209 re-measurements and v1.8.33's Clef-2 addition. The consumers are the import closure of components/JevBenchV16Charts.tsx; the old projection's
  // rendered markup and class math are pinned equal in test/jevbench-pageweight.test.mjs.
  const fields = ['key', 'display', 'author', 'repo', 'class', 'listing', 'rank', 'ranked',
    'axes', 'jevbench_score', 'api_flag', 'api_exposure_note',
    'not_ranked_because', 'rank_note', 'shared_ranks', 'endpoint_kind', 'ranks', 'capability',
    'method', 'rescored_in', 'new_in', 'remeasured_in', 'measured_in', 'preliminary'];
  const projected = Object.fromEntries(fields.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]]));
  const pick = (value, keys) => value == null ? value : Object.fromEntries(keys.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]));
  return {
    ...projected, ...jevArchLite(row),
    ...(row.priority_run === true || (row.paid_fast_lane === true && row.pool_epoch === 'e2') ? { priority_run: true } : {}),
    ...(row.epoch_conversion ? { epoch_conversion: row.epoch_conversion } : {}),
    ...(row.leader_status ? { leader_status: row.leader_status } : {}),
    ...(row.epoch_ties ? { epoch_ties: row.epoch_ties } : {}),
    ...(Object.hasOwn(row, 'draw') ? { draw: pick(row.draw, ['release', 'measured_on', 'label']) } : {}),
    cost: pick(row.cost, ['kind', 'usd_per_1000']),
    speed: pick(row.speed, ['p50_s_adjusted', 'p95_s_adjusted', 'p50_s_raw', 'p95_s_raw', 'adjustment']),
    v16: pick(row.v16, ['lane']),
    ...(row.alt ? { alt: pick(row.alt, ['usd_per_1000', 'note']) } : {}),
    public_accuracy: null, sealed_accuracy: null, public_minus_sealed_gap_pp: null,
  };
}

/** The artifact's `open` field is not filled consistently, so a row without it counts as open unless its
 *  licence says proprietary or closed weights — the same heuristic the v1.4 board uses. */
export function jevV15OpenSource(row) {
  const open = row.open;
  if (open === 'no' || open === false) return false;
  if (open === 'yes' || open === true || open === 'weights') return true;
  return !/proprietary|closed weights|weights not published|hosted service/i.test(row.licence ?? '');
}

/** Row shape for the interactive composite chart (JevScoreChart): official score is the headline option's,
 *  the note carries the row's own disclosure, openSource follows the same licence heuristic as the v1.4 board.
 *  F-223 (Fable pass 42): with `headline` the row also carries that option's paired-bootstrap 95% interval, so the
 *  one figure everyone reads draws the uncertainty the folded official order used to be the only place to see. */
export function jevV15BoardRow(row, { isNew = false, headline = null } = {}) {
  const openSource = jevV15OpenSource(row);
  const ci = headline ? row.composite_ci95?.[headline] ?? null : null;
  return {
    ci: Array.isArray(ci) && ci.length === 2 && Number.isFinite(ci[0]) && Number.isFinite(ci[1])
      ? [Math.min(ci[0], ci[1]), Math.max(ci[0], ci[1])] : null,
    key: row.key, display: row.display, author: row.author,
    ...(row.rank_note ? { rank_note: row.rank_note } : {}),
    ...(row.shared_ranks ? { shared_ranks: row.shared_ranks } : {}),
    ...(row.priority_run === true || (row.paid_fast_lane === true && row.pool_epoch === 'e2') ? { priority_run: true } : {}),
    ...(row.epoch_conversion ? { epoch_conversion: row.epoch_conversion } : {}),
    ...(row.leader_status ? { leader_status: row.leader_status } : {}),
    ...(row.epoch_ties ? { epoch_ties: row.epoch_ties } : {}),
    ...(row.canonical_system_key ? { canonical_system_key: row.canonical_system_key } : {}),
    ...(row.preliminary ? { preliminary: row.preliminary } : {}),
    repo: row.repo ?? null, class: row.class, ...jevArchLite(row),
    rank: row.rank ?? null, ranked: !!row.ranked, listing: row.listing,
    not_ranked_because: row.not_ranked_because ?? null,
    api_flag: !!row.api_flag, api_exposure_note: row.api_exposure_note ?? null,
    // Florian 10 Oct 2026 (merged board): rows from a fresh draw after v1.6.1 carry their draw and date.
    draw_tag: row.draw ? { release: row.draw.release, measured_on: row.draw.measured_on, label: row.draw.label, ...(row.draw.ci_basis ? { ci_basis: row.draw.ci_basis } : {}) } : null,
    jevbench_score: row.jevbench_score ?? null,
    axes: row.axes ?? { intelligence: null, calibration: null, speed: null, cost: null },
    public_accuracy: null, sealed_accuracy: null, public_minus_sealed_gap_pp: null,
    cost: row.cost ?? { kind: 'unpriced', usd_per_1000: null, basis: '' },
    // v1.7.0 (10 s rule): the p95, the decision count and the limit pass through only when the row carries them, so every
    // pre-v1.7 projection stays byte-identical.
    speed: { p50_s_raw: row.speed?.p50_s_raw ?? null, p50_s_adjusted: row.speed?.p50_s_adjusted ?? null, adjustment: row.speed?.adjustment ?? undefined,
      ...(row.speed?.p95_s_raw != null ? { p95_s_raw: row.speed.p95_s_raw, p95_s_adjusted: row.speed.p95_s_adjusted ?? null, ...(row.publication_scope === 'standard-axes-only' ? {} : { n: row.speed.n ?? null }) } : {}) },
    ...(row.method ? { method: row.method } : {}),
    ...(row.rescored_in ? { rescored_in: row.rescored_in } : {}),
    ...(row.new_in ? { new_in: row.new_in } : {}),
    ...(row.remeasured_in ? { remeasured_in: row.remeasured_in } : {}),
    // a row measured again on a GPU carries its re-measure disclosure on the page
    ...(row.remeasured_in && row.remeasure ? { remeasure: row.remeasure } : {}),
    // a row measured first under v1.7.0 carries its mandatory disclosure on the page (other rows keep their published page unchanged)
    ...(row.new_in && typeof row.underlying === 'string' ? { underlying: row.underlying } : {}),
    ...(row.decision_limit ? { decision_limit: row.decision_limit } : {}),
    ...(row.previous ? { previous: row.previous } : {}),
    ...(row.measured_in ? { measured_in: row.measured_in } : {}),
    endpoint_kind: row.endpoint_kind ?? undefined, endpoint_condition: row.endpoint_condition ?? undefined,
    note: row.not_ranked_because ?? row.not_scored_reason ?? row.listing_note ?? null,
    openSource, isNew,
    ...(row.alt ? { alt: row.alt } : {}),
  };
}

const V15_TYPES = ['choice', 'noul', 'score'];
const V15_TIERS = ['easy', 'standard', 'judge', 'hard'];
const shortDisplay = (d) => String(d ?? '').split(' (')[0].split(', formerly')[0];

/** Chance-corrected competence pooled across the request types a cell covers, weighted by each cell's
 *  published decision count. Cells with no decisions stay out; an empty pool is null. */
function pooledCc(split, tier) {
  let sum = 0, n = 0;
  for (const cell of split) {
    const cc = cell?.tiers?.[tier], c = cell?.n?.[tier];
    if (!Number.isFinite(cc) || !Number.isFinite(c) || c <= 0) continue;
    sum += cc * c; n += c;
  }
  return n ? sum / n : null;
}

/** The two-system compare view for v1.5: four score axes, competence per request type (open and sealed),
 *  and competence per tier on the open and sealed sets. Every spoke is a published system-level aggregate;
 *  per-tier values pool the per-type cells by their published decision counts. */
export function jevV15CompareRow(row) {
  const split = row.intelligence?.per_type_split ?? {};
  const typeCc = Object.fromEntries(V15_TYPES.map((t) => [t, {
    open: split[`open|${t}`]?.cc ?? null,
    sealed: split[`sealed|${t}`]?.cc ?? null,
  }]));
  const tierCc = {
    open: Object.fromEntries(V15_TIERS.map((t) => [t, pooledCc(V15_TYPES.map((ty) => split[`open|${ty}`]), t)])),
    sealed: Object.fromEntries(V15_TIERS.map((t) => [t, pooledCc(V15_TYPES.map((ty) => split[`sealed|${ty}`]), t)])),
  };
  return { key: row.key, name: shortDisplay(row.display), cls: row.class, ...jevArchLite(row), rank: row.rank ?? null, listing: row.listing, score: row.jevbench_score ?? null, repo: row.repo ?? null, axes: row.axes ?? null, typeCc, tierCc,
    // CR-290: lets the radar caption say when a gap comes from a hosted API's smaller item set.
    hosted: row.v16?.lane === 'api' || row.api_flag === true || row.endpoint_kind === 'api',
    // CR-331: rows re-run on a 600-item API set (A4 u P, A5 u P) answered 300 open + 300 sealed items; the compare view says so.
    subset: row.a4 ? { tag: row.a4.subset ?? 'A4', nItems: row.a4.n_items ?? null } : null };
}
