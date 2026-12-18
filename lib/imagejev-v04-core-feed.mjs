// Aggregate-only Core v0.4 contract (DECISIONS imagejev-core-photo-floor-lift-1217).
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (value, names) => object(value) && Object.keys(value).length === names.length
  && names.every((name) => Object.hasOwn(value, name));
const text = (value, max = 300) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const score = (value) => finite(value) && value >= 0 && value <= 100;
const nonnegative = (value) => finite(value) && value >= 0;
const count = (value) => Number.isSafeInteger(value) && value > 0 && value <= 1_000_000;
const nonnegInt = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
const timestamp = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

/** Standing release gate (12 Nov 2026): no listed breakdown cell below 30 scored items. */
export const IMAGEJEV_V04_CORE_MIN_CELL_N = 30;
export const IMAGEJEV_V04_CORE_PROVENANCE_DECISION = 'imagejev-core-photo-floor-lift-1217';
const BREAKDOWN_KINDS = ['image_type', 'use_case', 'language'];
const FIT_AXES = ['intelligence', 'calibration', 'raw_capability', 'composite'];
const FIT_FIELDS = [
  'n', 'median_offset_v03_minus_v04', 'mean_offset_v03_minus_v04',
  'ols_intercept', 'ols_slope', 'pearson_r', 'spearman_rho',
  'loo_mae_additive_median', 'loo_mae_ols',
];

function validCells(cells, expectedN, requireLabel) {
  if (!Array.isArray(cells) || cells.length === 0 || cells.length > 50) return false;
  const ids = new Set();
  let total = 0;
  for (const cell of cells) {
    const allowed = requireLabel
      ? ['id', 'label', 'n', 'correct', 'accuracy', 'chance', 'intelligence']
      : (Object.hasOwn(cell ?? {}, 'label')
          ? ['id', 'label', 'n', 'correct', 'accuracy', 'chance', 'intelligence']
          : ['id', 'n', 'correct', 'accuracy', 'chance', 'intelligence']);
    if (!fields(cell, allowed)) return false;
    if (typeof cell.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(cell.id) || ids.has(cell.id)) return false;
    if (Object.hasOwn(cell, 'label') && !text(cell.label, 80)) return false;
    if (!count(cell.n) || cell.n < IMAGEJEV_V04_CORE_MIN_CELL_N) return false;
    if (!nonnegInt(cell.correct) || cell.correct > cell.n) return false;
    if (!finite(cell.accuracy) || cell.accuracy < 0 || cell.accuracy > 1) return false;
    if (!finite(cell.chance) || cell.chance <= 0 || cell.chance >= 1) return false;
    if (!finite(cell.intelligence) || cell.intelligence < -500 || cell.intelligence > 100) return false;
    ids.add(cell.id);
    total += cell.n;
  }
  return total === expectedN;
}

function validBreakdowns(bd, expectedN) {
  if (!fields(bd, BREAKDOWN_KINDS)) return false;
  return BREAKDOWN_KINDS.every((kind) => validCells(bd[kind], expectedN, kind !== 'language'));
}

function validProvenance(prov, totalItems) {
  if (!fields(prov, ['decision_key', 'synthetic_items', 'real_photo_items', 'synthetic_pct', 'families', 'visual_designs', 'disclosure'])) return false;
  if (prov.decision_key !== IMAGEJEV_V04_CORE_PROVENANCE_DECISION) return false;
  if (!nonnegInt(prov.synthetic_items) || !nonnegInt(prov.real_photo_items)) return false;
  if (prov.synthetic_items + prov.real_photo_items !== totalItems) return false;
  if (!finite(prov.synthetic_pct) || prov.synthetic_pct < 0 || prov.synthetic_pct > 100) return false;
  if (!count(prov.families) || !count(prov.visual_designs) || prov.visual_designs > prov.families) return false;
  if (!text(prov.disclosure, 20_000)) return false;
  // Mandatory provenance disclosure gate: openly state generated vs real-photo provenance.
  const lower = prov.disclosure.toLowerCase();
  if (!lower.includes('generated') || !lower.includes('real photo') || !lower.includes(IMAGEJEV_V04_CORE_PROVENANCE_DECISION)) return false;
  return true;
}

function validEquating(eq) {
  if (eq === null) return true;
  if (!fields(eq, ['n_anchors_scored', 'fits'])) return false;
  if (!count(eq.n_anchors_scored) || eq.n_anchors_scored < 3) return false;
  if (!fields(eq.fits, FIT_AXES)) return false;
  for (const axis of FIT_AXES) {
    const f = eq.fits[axis];
    if (!fields(f, FIT_FIELDS)) return false;
    if (f.n !== eq.n_anchors_scored) return false;
    for (const key of FIT_FIELDS) {
      if (key === 'n') continue;
      if (!finite(f[key])) return false;
    }
    if (f.pearson_r < -1 || f.pearson_r > 1 || f.spearman_rho < -1 || f.spearman_rho > 1) return false;
  }
  return true;
}

/** Invalid or incomplete Core v0.4 feeds fail closed and hide the entire section. */
export function validateImageJevV04CoreFeed(value) {
  if (!fields(value, [
    'schema_version', 'benchmark', 'track', 'scale', 'revision', 'data_kind',
    'built_utc', 'items_sealed', 'items_public', 'provenance', 'equating_v03', 'rows',
  ])) return null;
  if (value.schema_version !== 1 || value.benchmark !== 'ImageJevBench') return null;
  if (value.track !== 'core' || value.scale !== 'v0.4-core') return null;
  if (typeof value.revision !== 'string' || !/^v0\.4-core-[a-z0-9][a-z0-9._-]{0,40}$/.test(value.revision)) return null;
  if (value.data_kind !== 'measured' || !timestamp(value.built_utc)) return null;
  if (!count(value.items_sealed) || !count(value.items_public)) return null;
  if (!validProvenance(value.provenance, value.items_sealed + value.items_public)) return null;
  if (!validEquating(value.equating_v03)) return null;
  if (!Array.isArray(value.rows) || value.rows.length === 0 || value.rows.length > 1000) return null;

  const ids = new Set();
  for (const row of value.rows) {
    if (!fields(row, [
      'id', 'name', 'role', 'repo', 'licence', 'n_sealed', 'n_public',
      'intelligence', 'calibration', 'raw_capability', 'composite',
      'latency_p50_s', 'latency_p95_s', 'usd_per_1000', 'public_vs_sealed_gap_pp',
      'errors_sealed', 'over_10s', 'breakdowns_sealed', 'breakdowns_combined',
    ])) return null;
    if (typeof row.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,99}$/.test(row.id) || ids.has(row.id)) return null;
    if (!text(row.name, 160) || !['candidate', 'v03_anchor'].includes(row.role)) return null;
    if (!text(row.repo, 200) || !text(row.licence, 120)) return null;
    if (row.n_sealed !== value.items_sealed || row.n_public !== value.items_public) return null;
    if (![row.intelligence, row.calibration, row.raw_capability, row.composite].every(score)) return null;
    if (!nonnegative(row.latency_p50_s) || !nonnegative(row.latency_p95_s) || !nonnegative(row.usd_per_1000)) return null;
    if (!finite(row.public_vs_sealed_gap_pp) || Math.abs(row.public_vs_sealed_gap_pp) > 100) return null;
    if (!nonnegInt(row.errors_sealed) || row.errors_sealed > row.n_sealed) return null;
    if (!fields(row.over_10s, ['draw1', 'p300']) || !nonnegInt(row.over_10s.draw1) || !nonnegInt(row.over_10s.p300) || row.over_10s.draw1 > row.n_sealed || row.over_10s.p300 > row.n_public) return null;
    if (!validBreakdowns(row.breakdowns_sealed, row.n_sealed)) return null;
    if (!validBreakdowns(row.breakdowns_combined, row.n_sealed + row.n_public)) return null;
    ids.add(row.id);
  }
  return value;
}

export async function loadImageJevV04CoreFeed(readText) {
  try {
    return validateImageJevV04CoreFeed(JSON.parse(await readText()));
  } catch {
    return null;
  }
}
