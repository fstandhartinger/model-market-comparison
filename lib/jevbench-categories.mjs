import { apiFullAddendumCategoryBounds } from './jevbench-category-bounds.mjs';
import sCategoryCells from '../data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-category-cells.json' with { type: 'json' };
import spokeExceptions from '../data/jevbench-radar-spoke-exceptions.json' with { type: 'json' };
import l3ExposureNotes from '../data/jevbench-l3-exposure-notes.json' with { type: 'json' };
/** CR-334 (8 Oct, CoS review): rows whose provider family reviewed the L3 items carry an explicit note. */
export const L3_EXPOSURE_NOTES = Object.fromEntries(l3ExposureNotes.keys.map((k) => [k, l3ExposureNotes.note]));
import languageCells from '../data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-language-cells.json' with { type: 'json' };
import { jevScopeDisplayOrder } from './jevbench-scope.mjs';
import jevV161 from '../data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-categories.json' with { type: 'json' };
import jevV16 from '../data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.0-categories.json' with { type: 'json' };
import jevV161Supplement from '../data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-cells-supplement.json' with { type: 'json' };
import { RADAR_MIN_N, BREAKDOWN_MIN_SHOWN_N } from './radar-shape.mjs';
import { withApiRerunCells } from './jevbench-api-rerun-cells.mjs';
// CR-257 (Florian 1 Oct 2026): the per-category radars in "Compare two systems" — capability by subject topic (the v1.2 topic
// radar of CR-94, lost when v1.5 replaced the compare view in CR-205) and the TypeSafe use-case categories — for every ranked
// system of the current JevBench and ImageJevBench releases. Every value is an aggregate computed on Sandy from the stored
// per-item results that reproduce the published per-type cells / correct counts exactly; nothing is estimated. Method and
// labelling: the artifacts' `metric`, `labelling` and `rules` fields; job folder bench-radars-usecases-20261001.
import jevV15 from '../data/raw/benchmarks/jevbench/v1.5/jevbench-v1.5.4-categories.json' with { type: 'json' };
import jevV155 from '../data/raw/benchmarks/jevbench/v1.5/jevbench-v1.5.5-categories.json' with { type: 'json' };
import jevV157 from '../data/raw/benchmarks/jevbench/v1.5/jevbench-v1.5.7-categories.json' with { type: 'json' };
import jevV156 from '../data/raw/benchmarks/jevbench/v1.5/jevbench-v1.5.6-categories.json' with { type: 'json' };
import imageV015 from '../data/raw/benchmarks/jevbench/multimodal-preview/categories-v0.1.5.json' with { type: 'json' };

export const JEVBENCH_CATEGORY_ARTIFACT = 'data/raw/benchmarks/jevbench/v1.5/jevbench-v1.5.7-categories.json';
export const IMAGEJEV_CATEGORY_ARTIFACT = 'data/raw/benchmarks/jevbench/multimodal-preview/categories-v0.1.5.json';
/** v1.5.0–v1.5.7 score the same 1,624 decisions; point releases only add rows, so one per-item labelling covers them all. */
export const JEVBENCH_CATEGORY_REVISIONS = ['v1.5.0', 'v1.5.1', 'v1.5.2', 'v1.5.3', 'v1.5.4', 'v1.5.5', 'v1.5.6', 'v1.5.7', 'v1.6.0', 'v1.6.1', 'v1.6.2', 'v1.6.3', 'v1.6.4', 'v1.6.5', 'v1.6.6', 'v1.6.7', 'v1.6.8', 'v1.6.9', 'v1.6.10', 'v1.6.11', 'v1.6.12', 'v1.6.13', 'v1.6.14', 'v1.6.15', 'v1.6.16', 'v1.6.17', 'v1.6.18', 'v1.6.20', 'v1.6.21', 'v1.6.22', 'v1.6.23', 'v1.6.24', 'v1.6.25', 'v1.6.26', 'v1.6.27', 'v1.6.28', 'v1.6.29', 'v1.6.30', 'v1.6.31', 'v1.6.32', 'v1.6.33', 'v1.6.34', 'v1.6.35', 'v1.6.36', 'v1.6.37', 'v1.6.38', 'v1.6.39', 'v1.6.40', 'v1.6.42', 'v1.6.43', 'v1.7.0', 'v1.7.1', 'v1.7.2', 'v1.7.3', 'v1.7.4', 'v1.7.5', 'v1.7.6', 'v1.7.7', 'v1.7.8', 'v1.7.9', 'v1.7.10', 'v1.7.11', 'v1.7.12', 'v1.7.13', 'v1.7.14', 'v1.7.15', 'v1.7.16', 'v1.7.17', 'v1.7.18', 'v1.7.19', 'v1.7.20', 'v1.7.21', 'v1.7.22', 'v1.7.23', 'v1.8.0', 'v1.8.1', 'v1.8.2', 'v1.8.3', 'v1.8.4', 'v1.8.5', 'v1.8.6', 'v1.8.7', 'v1.8.8', 'v1.8.9', 'v1.8.10', 'v1.8.11', 'v1.8.12', 'v1.8.13', 'v1.8.14', 'v1.8.15', 'v1.8.16', 'v1.8.17', 'v1.8.18', 'v1.8.19', 'v1.8.20', 'v1.8.21', 'v1.8.22', 'v1.8.23', 'v1.8.24', 'v1.8.25', 'v1.8.26', 'v1.8.27', 'v1.8.28', 'v1.8.29', 'v1.8.30', 'v1.8.31', 'v1.8.32', 'v1.8.33', 'v1.8.34', 'v1.8.35', 'v1.8.36', 'v1.8.37', 'v1.8.38', 'v1.8.39', 'v1.8.40', 'v1.8.41', 'v1.8.42', 'v1.8.43', 'v1.8.44', 'v1.8.45', 'v1.8.46', 'v1.8.47', 'v1.8.48', 'v1.8.49', 'v1.8.50', 'v1.8.51', 'v1.8.52', 'v1.8.53', 'v1.8.54', 'v1.8.55', 'v1.8.56', 'v1.8.57', 'v1.8.58', 'v1.8.59', 'v1.8.60', 'v1.8.61', 'v1.8.62', 'v1.8.63', 'v1.8.64', 'v1.8.65', 'v1.8.66', 'v1.8.67', 'v1.8.68', 'v1.8.69', 'v1.8.70', 'v1.8.71', 'v1.8.72', 'v1.8.73', 'v1.8.74', 'v1.8.75', 'v1.8.76', 'v1.8.77', 'v1.8.78', 'v1.8.79', 'v1.8.80', 'v1.8.81', 'v1.8.82', 'v1.8.83', 'v1.8.84', 'v1.8.85', 'v1.8.86', 'v1.8.87', 'v1.8.88', 'v1.8.89', 'v1.8.90', 'v1.8.91', 'v1.8.92', 'v1.8.93', 'v1.8.94', 'v1.8.95', 'v1.8.96', 'v1.8.97', 'v1.8.98', 'v1.8.99', 'v1.8.100', 'v1.8.101', 'v1.8.102', 'v1.8.103', 'v1.8.104', 'v1.8.105', 'v1.8.106', 'v1.8.107', 'v1.8.108', 'v1.8.109', 'v1.8.110', 'v1.8.111', 'v1.8.112', 'v1.8.113', 'v1.8.114', 'v1.8.115', 'v1.8.116', 'v1.8.117', 'v1.8.118', 'v1.8.119', 'v1.8.120', 'v1.8.121', 'v1.8.122', 'v1.8.123', 'v1.8.124', 'v1.8.125', 'v1.8.126', 'v1.8.127', 'v1.8.128', 'v1.8.129', 'v1.8.130', 'v1.8.131', 'v1.8.132', 'v1.8.133', 'v1.8.134', 'v1.8.135', 'v1.8.136', 'v1.8.137', 'v1.8.138', 'v1.8.139', 'v1.8.140', 'v1.8.141', 'v1.8.142', 'v1.8.143', 'v1.8.144', 'v1.8.145', 'v1.8.146', 'v1.8.147', 'v1.8.148', 'v1.8.149', 'v1.8.150', 'v1.8.151', 'v1.8.152', 'v1.8.153', 'v1.8.154', 'v1.8.155', 'v1.8.156', 'v1.8.157', 'v1.8.158', 'v1.8.159', 'v1.8.160', 'v1.8.161', 'v1.8.162', 'v1.8.163', 'v1.8.164', 'v1.8.165', 'v1.8.166', 'v1.8.167', 'v1.8.168', 'v1.8.169', 'v1.8.170', 'v1.8.171', 'v1.8.172', 'v1.8.173', 'v1.8.174', 'v1.8.175', 'v1.8.176', 'v1.8.177', 'v1.8.178', 'v1.8.179', 'v1.8.180', 'v1.8.181', 'v1.8.182', 'v1.8.183', 'v1.8.184', 'v1.8.185', 'v1.8.186', 'v1.8.187', 'v1.8.188', 'v1.8.189', 'v1.8.190', 'v1.8.191', 'v1.8.192', 'v1.8.193', 'v1.8.194', 'v1.8.195', 'v1.8.196', 'v1.8.197', 'v1.8.198', 'v1.8.199', 'v1.8.200', 'v1.8.201', 'v1.8.202', 'v1.8.203', 'v1.8.204', 'v1.8.205', 'v1.8.206', 'v1.8.207', 'v1.8.208', 'v1.8.209', 'v1.8.210'];
/** Fresh native-cohort revisions (v1.6.2 four-system release; prospective v1.6.3 same-draw completed-field addendum). Their
 *  category cells exist only in each release's own authenticated categories artifact: there is no historical artifact to
 *  fall back to, zero-count categories are kept as fresh taxonomy entries and "Other" is not hidden. */
export const JEVBENCH_FRESH_V16_REVISIONS = ['v1.6.2', 'v1.6.3', 'v1.6.4', 'v1.6.5', 'v1.6.6', 'v1.6.7', 'v1.6.8', 'v1.6.9', 'v1.6.10', 'v1.6.11', 'v1.6.12', 'v1.6.13', 'v1.6.14', 'v1.6.15', 'v1.6.16', 'v1.6.17', 'v1.6.18', 'v1.6.20', 'v1.6.21', 'v1.6.22', 'v1.6.23', 'v1.6.24', 'v1.6.25', 'v1.6.26', 'v1.6.27', 'v1.6.28', 'v1.6.29', 'v1.6.30', 'v1.6.31', 'v1.6.32', 'v1.6.33', 'v1.6.34', 'v1.6.35', 'v1.6.36', 'v1.6.37', 'v1.6.38', 'v1.6.39', 'v1.6.40', 'v1.6.42', 'v1.6.43'];
export const isFreshJevbenchV16Revision = (revision) => JEVBENCH_FRESH_V16_REVISIONS.includes(revision);
export const IMAGEJEV_CATEGORY_REVISIONS = ['v0.1.5'];

const fail = (name, message) => { throw new Error(`${name} category artifact: ${message}`); };

/** Structural checks shared by both artifacts: dimension coverage, item counts and per-system cells. */
export function validateCategoryArtifact(a, dims) {
  const name = a?.benchmark ?? '?';
  if (a?.kind !== 'category-aggregates' || !Number.isInteger(a.min_n) || a.min_n < 1) fail(name, 'kind / min_n');
  const rowBounds = apiFullAddendumCategoryBounds(a);
  const fresh = ['v1.6.3', 'v1.6.4'].includes(a.revision);
  const checkedDims = fresh ? [...new Set([...dims, 'languages'])] : dims;
  for (const dim of checkedDims) {
    const cats = a[dim];
    if (!Array.isArray(cats) || cats.length < 5) fail(name, `${dim}: at least five categories`);
    if (new Set(cats.map((c) => c.key)).size !== cats.length) fail(name, `${dim}: duplicate keys`);
    for (const c of cats) if (typeof c.label !== 'string' || typeof c.covers !== 'string' || !Number.isInteger(c.n)) fail(name, `${dim}.${c.key}: label, covers, n`);
  }
  // New v163 schema is strict; existing v162 loader retains its accepted contract.
  if (fresh) for (const field of ['live_category_cells', 'supplement', 'language_cells', 'unavailable']) if (field in a) fail(name, `historical fresh overlay ${field}`);
  for (const [key, row] of Object.entries(a.systems ?? {})) {
    for (const dim of checkedDims) {
      const known = new Map(a[dim].map((c) => [c.key, c.n]));
      if (fresh) for (const [category, n] of known) if (n > 0 && !row[dim]?.[category]) fail(name, `${key}.${dim}.${category}: missing completed cell`);
      for (const [c, cell] of Object.entries(row[dim] ?? {})) {
        if (!known.has(c)) fail(name, `${key}.${dim}.${c}: unknown category`);
        if (fresh && (!Number.isInteger(cell.coverage_n) || cell.coverage_n < 0 || cell.coverage_n > cell.n)) fail(name, `${key}.${dim}.${c}: completed coverage`);
        if (!Number.isInteger(cell.n) || cell.n < 1 || cell.n > (rowBounds?.[key]?.[dim]?.[c] ?? known.get(c)) || typeof cell.competence !== 'number' || !Number.isFinite(cell.competence)) fail(name, `${key}.${dim}.${c}: cell`);
      }
    }
  }
  return a;
}

validateCategoryArtifact(jevV15, ['topics', 'usecases']);
validateCategoryArtifact(jevV155, ['topics', 'usecases']);
validateCategoryArtifact(jevV157, ['topics', 'usecases']);
validateCategoryArtifact(jevV16, ['topics', 'usecases']);
validateCategoryArtifact(jevV156, ['topics', 'usecases']);
validateCategoryArtifact(imageV015, ['capabilities', 'usecases']);

/** Spoke labels; the full label stays in the tooltip and the category key. */
export const CATEGORY_SHORT = { search_retrieval: 'Search & retrieval', model_routing: 'Model routing', llm_guardrails: 'LLM guardrails',
  legal_compliance: 'Legal & compliance', ecommerce_marketplaces: 'E-commerce', moderation_trust_safety: 'Moderation',
  knowledge_graphs: 'Knowledge graphs', feature_extraction: 'Feature extraction', code_linting: 'Code linting',
  scientific_discovery: 'Science', demand_forecasting: 'Demand forecasting', risk_assessment: 'Risk assessment',
  financial_crime: 'Financial crime', insurance_claims: 'Insurance claims', lead_generation: 'Lead generation', customer_support: 'Customer support' };
/** Historical views omit "Other". The live L3/C1 view draws all 20 requested use-case spokes. */
const NOT_PLOTTED = new Set(['other']);
/** CR-290 radar correction (Florian 5 Oct 2026 ~20:30): a radar spoke needs a well-measured category (RADAR_MIN_N = 30 items in
 *  the pool, and a system's cell 30 answered items). Smaller categories go to a "low sample, indicative only" table below the
 *  radar instead of becoming spokes. Display only: the artifact's own min_n (the reporting minimum for a published cell) and
 *  every score are unchanged. */
export { RADAR_MIN_N, BREAKDOWN_MIN_SHOWN_N };
/** drawLowN (v1.8.10 fast path, live boards and the release pages built on them): a category with at least BREAKDOWN_MIN_SHOWN_N items is
 *  a spoke; its cells under RADAR_MIN_N are drawn as marked low-sample points instead of going to a separate table. */
const catView = (cats, minN, includeOther = false, drawLowN = false) => cats.map((c) => ({ key: c.key, label: c.label, short: CATEGORY_SHORT[c.key] ?? c.label, covers: c.covers, n: c.n,
  split: c.open !== undefined ? { a: c.open, b: c.sealed } : { a: c.public, b: c.sealed }, lowN: c.n < minN,
  plotted: c.n >= (drawLowN ? BREAKDOWN_MIN_SHOWN_N : Math.max(minN, RADAR_MIN_N)) && (includeOther || !NOT_PLOTTED.has(c.key)), lowSample: c.n < Math.max(minN, RADAR_MIN_N) && c.n > 0 && (includeOther || !NOT_PLOTTED.has(c.key)) }));

/** What the compare view ships to the browser: category descriptors and, for the given system keys, competence + n per
 *  category. Systems without per-item data carry the artifact's reason instead. */
/** v1.8.10 fast path: the reason shown for a row's dimension that has no labels (the 27 Oct draw has no subject-topic labels yet). */
export const UNLABELLED_TOPICS_NOTE = 'subject topics: not labelled for this draw yet (top-up pending)';
function view(a, dims, keys, labels, { drawLowN = false } = {}) {
  const systems = {}, missing = {}, missingDims = {};
  for (const k of keys) {
    const row = a.systems[k];
    // drawLowN (v1.8.10 fast path): a row keeps every dimension it has; only a row with none is missing. Before, one absent
    // dimension (the 27 Oct draw's unlabelled subject topics) dropped the row's use-case cells too.
    const has = dims.filter((d) => row?.[d.key]);
    if (!row || (drawLowN ? has.length === 0 : has.length < dims.length)) { missing[k] = a.unavailable?.[k] ?? 'No per-category values are published for this system.'; continue; }
    systems[k] = Object.fromEntries(has.map((d) => [d.key, Object.fromEntries(Object.entries(row[d.key]).map(([c, v]) => [c, [v.competence, v.n, ...(Number.isInteger(v.coverage_n) ? [v.coverage_n] : [])]]))]));
    const absent = dims.filter((d) => !row[d.key]);
    if (absent.length) missingDims[k] = Object.fromEntries(absent.map((d) => [d.key, d.key === 'topics' ? UNLABELLED_TOPICS_NOTE : `${d.title}: no per-category values are published for this system`]));
  }
  return {
    revision: a.revision, minN: a.display_min_n ?? (drawLowN ? Math.min(a.min_n, BREAKDOWN_MIN_SHOWN_N) : a.min_n), radarMinN: Math.max(a.min_n, RADAR_MIN_N), drawLowN, metric: a.metric, labelling: a.labelling, rules: a.rules ?? [],
    splitNames: labels,
    spokeExceptions: !isFreshJevbenchV16Revision(a.revision) && a.live_category_cells ? Object.fromEntries(spokeExceptions.filter((e) => keys.includes(e.key)).map((e) => [e.key, e.reason])) : {},
    exposureNotes: !isFreshJevbenchV16Revision(a.revision) && a.live_category_cells ? Object.fromEntries(keys.filter((k) => L3_EXPOSURE_NOTES[k]).map((k) => [k, L3_EXPOSURE_NOTES[k]])) : {},
    // Row-scoped disclosure published with a row's live category cells (e.g. how a partial or paid supplement was completed).
    coverageNotes: a.live_category_cells ? Object.fromEntries(keys.filter((k) => typeof a.systems[k]?.coverage_note === 'string').map((k) => [k, a.systems[k].coverage_note])) : {},
    categoryPools: Object.fromEntries(keys.filter((k) => a.systems[k]).map((k) => [k, a.systems[k].category_pools ?? a.systems[k].coverage ?? labels.join("+")])),
    dims: dims.map((d) => ({ key: d.key, title: d.title, note: d.note, cats: catView(a[d.key], a.min_n, Boolean(a.live_category_cells) || isFreshJevbenchV16Revision(a.revision), drawLowN) })),
    systems, missing, missingDims,
    ...(apiFullAddendumCategoryBounds(a) ? { rowCategoryPoolSizes: apiFullAddendumCategoryBounds(a) } : {}),
  };
}

export const JEVBENCH_CELL_SUPPLEMENT_ARTIFACT = 'data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-cells-supplement.json';

/**
 * v1.7.12 (Part B, 7 Oct 2026): the live boards overlay the sealed language/use-case supplements (L1 354 + L2 33 items) on the
 * frozen v1.6.1 S + P cells. Category lists (pool counts) come from the supplement; a row with a supplement entry takes its
 * cells from it, every other row keeps its S + P cells and gets coverage 'S+P'. The frozen artifact itself is not changed.
 */
export function withJevCellSupplement(base, supplement = jevV161Supplement) {
  if (base?.revision !== supplement.revision) throw new Error(`cell supplement ${supplement.revision} does not match ${base?.revision}`);
  const dims = ['families', 'usecases', 'languages', 'topics'];
  const systems = Object.fromEntries(Object.entries(base.systems).map(([key, row]) => [key, supplement.systems[key] ?? { ...row, coverage: 'S+P' }]));
  return {
    ...base, ...Object.fromEntries(dims.map((d) => [d, supplement[d]])), systems, lane_note: supplement.lane_note, labelling: supplement.labelling, rules: supplement.rules,
    supplement: { revision: supplement.board_revision, pools: supplement.pools, pool_items: supplement.pool_items, drawn: supplement.drawn, note: supplement.note, source_sha256: supplement.source_sha256 },
  };
}

export const JEVBENCH_S_CATEGORY_CELLS_ARTIFACT = 'data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-category-cells.json';
/** Current category union for S-based rows; frozen v1.7.12 cells remain available for history.
 * Overlay categories are added afterwards; S-based full-set rows (including d1) take precedence. */
export function withSCategoryCells(base, cells = sCategoryCells) {
  if (base.revision !== cells.revision) throw new Error('S category cells revision mismatch');
  const systems = { ...base.systems };
  for (const [key, row] of Object.entries(cells.systems)) systems[key] = {
    ...systems[key], ...row, coverage: row.category_pools,
  };
  return { ...base, systems, ...Object.fromEntries(['families', 'topics', 'usecases'].map((d) => [d, cells[d]])),
    metric: 'O1S chance-corrected competence: equal mean across the request types present, clipped to 0–100. Zero means the equal-weight mean across present request types was at or below baseline; negative means are clipped. It does not mean every type scored zero. Choice uses a random-option baseline; Noul uses a fixed 50% accuracy baseline (abstentions count as wrong); Score uses the midpoint-guess error (random-guess fallback when every gold is at the midpoint). Compare models within a category; row pools and supported types can differ.',
    labelling: 'Categories use ruled subject-topic labels and authoring use-case precedence across the answered pool union, with stable item identities counted once.',
    rules: [cells.note, 'S-based category cells pool recorded supported responses from S+P and the answered L1/L2/L3 supplements. API overlay category cells keep their separately recorded A4/A5+P union. Headline and per-type/tier scores are unchanged.'],
    live_category_cells: { pools: cells.pools, revision: cells.board_revision, note: cells.note } };
}
export function withLiveCategoryCells(base) {
  return withLanguageCells(withApiRerunCells(withSCategoryCells(withJevCellSupplement(base))));
}

export const JEVBENCH_LANGUAGE_CELLS_ARTIFACT = 'data/raw/benchmarks/jevbench/v1.6/jevbench-v1.6.1-language-cells.json';
export function languageCoverage(row) {
  return row.sealed_basis ? [row.sealed_basis, 'P', ...['L1', 'L2', 'L3', 'L4', 'L5'].filter((p) => (row.pool_ok?.[p] ?? 0) > 0)].join('+') : row.language_coverage ?? row.coverage ?? 'S+P';
}
/** Language-only overlay; subject topics, families, use cases and headline data keep their own basis. */
export function withLanguageCells(base, cells = languageCells) {
  if (base.revision !== cells.revision) throw new Error('language cells revision mismatch');
  const systems = { ...base.systems };
  for (const [key, row] of Object.entries(cells.systems)) systems[key] = {
    ...systems[key], languages: row.languages, language_coverage: languageCoverage(row),
    ...(typeof row.coverage_note === 'string' ? { language_coverage_note: row.coverage_note } : {}),
  };
  return { ...base, systems, languages: cells.languages, language_cells: {
    pools: cells.pools, min_n: cells.min_n,
    drawn: cells.drawn ?? null,
    row_scoped_supplements: cells.row_scoped_supplements ?? {},
    min_api_basis: Math.min(...cells.languages.map((l) => l.n_api_basis)),
  } };
}
/** Same measured row set as the board, with wrappers always below the models. */
export function jevLanguageRows(systems, scope = 'open') {
  const models = systems.filter((s) => s.listing !== 'wrapper');
  const ordered = scope === 'api'
    ? [...models.filter((s) => s.ranked).sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)), ...models.filter((s) => !s.ranked)]
    : jevScopeDisplayOrder(models);
  return [...ordered, ...systems.filter((s) => s.listing === 'wrapper')];
}
export const JEVBENCH_LANGUAGE_META = withLanguageCells({ revision: languageCells.revision, systems: {} }).language_cells;
export function languagePoolNote(meta) {
  const p = meta.pools;
  const supplements = ['L1', 'L2', 'L3'].map((k) => `${k} (${(p[k] ?? 0).toLocaleString('en-US')} items)`).join(' + ');
  const l4 = meta.row_scoped_supplements?.L4;
  const l4Note = l4 ? ` L4 adds ${l4.n} new Hindi items for Fastino GLiNER 2.5 Decide only. They were authored with OpenAI and independently solved and language-reviewed with Anthropic before sealing. Seventeen L4 requests succeeded; three HTTP 400 failures remain in the scored observations and do not count as completed coverage. L4 is outside headline and category scores and the common header counts.` : '';
  const l5 = meta.row_scoped_supplements?.L5;
  const l5Note = l5 ? ` L5 adds ${l5.n} new items for OpenJev DeBERTa v3 Large only: 20 each in Arabic, Hindi and Greek. They were authored with OpenAI and independently solved and language-reviewed with Anthropic before sealing, then checked against the original 512-token native context before keeper selection. All 60 native requests succeeded. Previous failures remain scored and do not count as completed coverage. L5 is outside headline and category scores and the common header counts.` : '';
  return `Self-hosted rows use S ${p.S.toLocaleString('en-US')} + P ${p.P.toLocaleString('en-US')} + ${supplements}, where answered. API rows re-run on A4/A5 use their ${p.A4.toLocaleString('en-US')}/${p.A5.toLocaleString('en-US')}-item sealed subset instead of S. Every row’s tag lists the pools it actually answered. L3 is a sealed language supplement (${(p.L3 ?? 0).toLocaleString('en-US')} items), ${meta.drawn ? `drawn ${meta.drawn}` : (p.L3 > 0 ? 'draw date not published' : 'not drawn yet')}. Every language has at least ${meta.min_api_basis} items in P ∪ L1 ∪ L2 ∪ L3. Header counts show the full S + P + L1 + L2 + L3 pool. Headline scores are unchanged; these raw cells are unequated, scored for language/category views only and outside the Composite. L3 items were written natively by Claude Sonnet 5.5, each solved blind and language-checked by GPT-6.1 Sol, with gold kept only when both agree or a second review confirms; no gold comes from Jev or any measured API. L3 is API-facing by design and is excluded from future headline draws. Rows with unfinished runs retain their actual coverage tags. L3 items were reviewed by an OpenAI model, so the L3-based language and category cells of OpenAI rows (OpenAI Decisions, GPT-6 Luna, GPT-5.6 Luna) carry that exposure; headline scores do not use L3. C1 adds English items for thin radar categories (everyday language, safety and the other use case).${l4Note}${l5Note}`;
}

export function jevbenchCategoryView(revision, keys, { supplement = false, artifact = null } = {}) {
  if (artifact) {
    if (artifact.revision !== revision) throw new Error("Category revision mismatch");
    // A fresh draw may publish without a subject-topic radar until its own items are labelled (its release loader then
    // requires the omission to be disclosed); the view shows only the dimensions the artifact carries.
    const dims = "topics" in artifact ? ["topics", "usecases"] : ["usecases"];
    validateCategoryArtifact(artifact, dims);
    return view(artifact, [
      { key: "topics", title: "Capability by subject topic", note: "Measured subject-topic competence on this release’s item set." },
      { key: "usecases", title: "Use cases (TypeSafe categories)", note: "Measured application-category competence on this release’s item set." },
    ].filter((d) => dims.includes(d.key)), keys, ["open", "sealed"], { drawLowN: true });
  }
  if (revision === 'v1.8.210' || revision === 'v1.8.209' || revision === 'v1.8.208' || revision === 'v1.8.207' || revision === 'v1.8.206' || revision === 'v1.8.205' || revision === 'v1.8.204' || revision === 'v1.8.203' || revision === 'v1.8.202' || revision === 'v1.8.201' || revision === 'v1.8.200' || revision === 'v1.8.199' || revision === 'v1.8.198' || revision === 'v1.8.197' || revision === 'v1.8.196' || revision === 'v1.8.195' || revision === 'v1.8.194' || revision === 'v1.8.193' || revision === 'v1.8.192' || revision === 'v1.8.191' || revision === 'v1.8.190' || revision === 'v1.8.189' || revision === 'v1.8.188' || revision === 'v1.8.187' || revision === 'v1.8.186' || revision === 'v1.8.185' || revision === 'v1.8.184' || revision === 'v1.8.183' || revision === 'v1.8.182' || revision === 'v1.8.181' || revision === 'v1.8.180' || revision === 'v1.8.179' || revision === 'v1.8.178' || revision === 'v1.8.177' || revision === 'v1.8.176' || revision === 'v1.8.175' || revision === 'v1.8.174' || revision === 'v1.8.173' || revision === 'v1.8.172' || revision === 'v1.8.171' || revision === 'v1.8.170' || revision === 'v1.8.169' || revision === 'v1.8.168' || revision === 'v1.8.167' || revision === 'v1.8.166' || revision === 'v1.8.165' || revision === 'v1.8.164' || revision === 'v1.8.163' || revision === 'v1.8.162' || revision === 'v1.8.161' || revision === 'v1.8.160' || revision === 'v1.8.159' || revision === 'v1.8.158' || revision === 'v1.8.157' || revision === 'v1.8.156' || revision === 'v1.8.155' || revision === 'v1.8.154' || revision === 'v1.8.153' || revision === 'v1.8.152' || revision === 'v1.8.151' || revision === 'v1.8.150' || revision === 'v1.8.149' || revision === 'v1.8.148' || revision === 'v1.8.147' || revision === 'v1.8.146' || revision === 'v1.8.145' || revision === 'v1.8.144' || revision === 'v1.8.143' || revision === 'v1.8.142' || revision === 'v1.8.141' || revision === 'v1.8.140' || revision === 'v1.8.139' || revision === 'v1.8.138' || revision === 'v1.8.137' || revision === 'v1.8.136' || revision === 'v1.8.135' || revision === 'v1.8.134' || revision === 'v1.8.133' || revision === 'v1.8.132' || revision === 'v1.8.131' || revision === 'v1.8.130' || revision === 'v1.8.129' || revision === 'v1.8.128' || revision === 'v1.8.127' || revision === 'v1.8.126' || revision === 'v1.8.125' || revision === 'v1.8.124' || revision === 'v1.8.123' || revision === 'v1.8.122' || revision === 'v1.8.121' || revision === 'v1.8.120' || revision === 'v1.8.119' || revision === 'v1.8.118' || revision === 'v1.8.117' || revision === 'v1.8.116' || revision === 'v1.8.115' || revision === 'v1.8.114' || revision === 'v1.8.113' || revision === 'v1.8.112' || revision === 'v1.8.111' || revision === 'v1.8.110' || revision === 'v1.8.109' || revision === 'v1.8.108' || revision === 'v1.8.107' || revision === 'v1.8.106' || revision === 'v1.8.105' || revision === 'v1.8.104' || revision === 'v1.8.103' || revision === 'v1.8.102' || revision === 'v1.8.101' || revision === 'v1.8.100' || revision === 'v1.8.99' || revision === 'v1.8.98' || revision === 'v1.8.97' || revision === 'v1.8.96' || revision === 'v1.8.95' || revision === 'v1.8.94' || revision === 'v1.8.93' || revision === 'v1.8.92' || revision === 'v1.8.91' || revision === 'v1.8.90' || revision === 'v1.8.89' || revision === 'v1.8.88' || revision === 'v1.8.87' || revision === 'v1.8.86' || revision === 'v1.8.85' || revision === 'v1.8.84' || revision === 'v1.8.83' || revision === 'v1.8.82' || revision === 'v1.8.81' || revision === 'v1.8.80' || revision === 'v1.8.79' || revision === 'v1.8.78' || revision === 'v1.8.77' || revision === 'v1.8.76' || revision === 'v1.8.75' || revision === 'v1.8.74' || revision === 'v1.8.73' || revision === 'v1.8.72' || revision === 'v1.8.71' || revision === 'v1.8.70' || revision === 'v1.8.69' || revision === 'v1.8.68' || revision === 'v1.8.67' || revision === 'v1.8.66' || revision === 'v1.8.65' || revision === 'v1.8.64' || revision === 'v1.8.63' || revision === 'v1.8.62' || revision === 'v1.8.61' || revision === 'v1.8.60' || revision === 'v1.8.59' || revision === 'v1.8.58' || revision === 'v1.8.57' || revision === 'v1.8.56' || revision === 'v1.8.55' || revision === 'v1.8.54' || revision === 'v1.8.53' || revision === 'v1.8.52' || revision === 'v1.8.51' || revision === 'v1.8.50' || revision === 'v1.8.49' || revision === 'v1.8.48' || revision === 'v1.8.47' || revision === 'v1.8.46' || revision === 'v1.8.45' || revision === 'v1.8.44' || revision === 'v1.8.43' || revision === 'v1.8.42' || revision === 'v1.8.41' || revision === 'v1.8.40' || revision === 'v1.8.39' || revision === 'v1.8.38' || revision === 'v1.8.37' || revision === 'v1.8.36' || revision === 'v1.8.35' || revision === 'v1.8.34' || revision === 'v1.8.33' || revision === 'v1.8.32' || revision === 'v1.8.31' || isFreshJevbenchV16Revision(revision) || !JEVBENCH_CATEGORY_REVISIONS.includes(revision)) return null;
  // CR-331: the live boards (supplement) also carry the API overlay rows' cells (A4/A5 re-runs, Liquid d1).
  return view(revision === 'v1.6.1' ? (supplement ? withLiveCategoryCells(jevV161) : jevV161) : revision === 'v1.6.0' ? jevV16 : revision === 'v1.5.7' ? jevV157 : revision === 'v1.5.6' ? jevV156 : revision === 'v1.5.5' ? jevV155 : jevV15, [
    { key: 'topics', title: 'Capability by subject topic', note: 'What the decision is about — math and dates, coding, rules, money, support work, everyday messages, safety.' },
    { key: 'usecases', title: 'Use cases (TypeSafe categories)', note: 'The real-world application area of each decision, after the TypeSafe use-case map; an item can count in two.' },
  ], keys, ['open', 'sealed'], { drawLowN: revision === 'v1.6.1' && supplement });
}

export function imageJevCategoryView(revision, keys) {
  if (!IMAGEJEV_CATEGORY_REVISIONS.includes(revision)) return null;
  return view(imageV015, [
    { key: 'capabilities', title: 'Capability by image type', note: 'The kind of image and task: photos, documents, charts, screens, web tasks, tables, geometry.' },
    { key: 'usecases', title: 'Use cases (TypeSafe categories)', note: 'The real-world application area of each question, after the TypeSafe use-case map; an item can count in two.' },
  ], keys, ['public', 'sealed']);
}

/** Fresh comparison and language views include stored wrapper cells below native rows; headline ranking remains separate. */
export function freshJevbenchCategoryRows(systems) {
  const below = s => s.listing === 'wrapper' || s.listing === 'subsidized';
  const byBoard = (x, y) => (x.rank ?? 999) - (y.rank ?? 999) || (y.jevbench_score ?? 0) - (x.jevbench_score ?? 0);
  return [...systems.filter(s => !below(s)).sort(byBoard), ...systems.filter(below).sort(byBoard)];
}
