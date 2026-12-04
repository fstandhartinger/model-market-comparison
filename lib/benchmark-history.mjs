// Phase 10 — historical benchmark comparison.
//
// Two mechanisms, kept deliberately separate:
//   1. Immutable dated states. Every ingestion run projects the score snapshot to a
//      compact state and stores it write-once under data/raw/benchmarks/history/.
//      Identical content resolves to the same content hash and is a no-op; a prior
//      state is never overwritten or deleted, so vanished values stay historical.
//   2. Bridge comparison. A model measured on an older benchmark version (or an older
//      dated state) but no longer present gets a *labelled estimate* on the current
//      version, derived from models measured on both. Ratios are aggregated with a
//      median and bounded by an interquartile spread.
//
// H2 (2026-09-13): when the old snapshot and the current one share too few models, the
// estimate may walk over intermediate snapshots or versions ("über eine Stufe oder über
// mehrere Stufen"): S0 → S1 → current. Every hop must pass the same single-hop gate, the
// chain has at most BRIDGE_POLICY.maxHops hops, and the summed relative IQR of its hops
// must stay within maxChainIqrRelative. A direct comparable hop is always preferred.
//
// Honesty rules enforced here: an estimate is never a measurement, fewer than three
// bridges or a wide spread yields "nicht vergleichbar" instead of a number, and
// different units / directions / benchmarks are never mixed.
import { sha256 } from './benchmark-score-evidence.mjs';
import { HEADLINE_REGISTRY } from './headline-history.mjs';

export const HISTORY_SCHEMA_VERSION = 1;
export const BRIDGE_POLICY = { minBridges: 3, maxIqrRelative: 0.25, zeroFloor: 1e-12, maxHops: 3, maxChainIqrRelative: 0.5 };
export const ESTIMATE_STATUS = ['estimated', 'not_comparable', 'recompute_required'];
export const DERIVED_RECOMPUTE_POLICY = Object.freeze({
  status: 'recompute_required',
  note: 'Derived and Composite values are never bridged across snapshots or definition versions; recompute from common source slots.',
});

const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const num = (v) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return finite(n) ? n : null; };

// A model configuration is identified by catalog model, harness and effort. Two
// results are only bridgeable when every one of these matches.
export function modelKey(o) {
  return [o.subject?.model_id ?? `source:${o.subject?.source_id}`, o.subject?.harness ?? '', o.subject?.variant ?? ''].join('|');
}

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function versionRank(entry) {
  const parts = String(entry.version ?? '').split(/[^0-9]+/).filter(Boolean).map(Number);
  return parts.length ? parts.reduce((a, b) => a * 1000 + b, 0) : (entry.first_seen ? Date.parse(entry.first_seen) : 0);
}

// Project validated observations to a compact, canonically ordered state.
export function buildState(observations, { state_id, source, collected_at }) {
  const rows = observations
    .filter((o) => finite(o.value) && o.benchmark_id)
    .map((o) => ({ benchmark_id: o.benchmark_id, model_key: modelKey(o), model_id: o.subject?.model_id ?? null,
      catalog_model_id: o.subject?.catalog_model_id ?? null, subject_name: o.subject?.name ?? null,
      harness: o.subject?.harness ?? null, variant: o.subject?.variant ?? null,
      value: o.value, unit: o.unit, basis: o.basis, source_url: o.source?.url ?? null,
      source_retrieved_at: o.source?.retrieved_at ?? null, source_published_at: o.source?.published_at ?? null,
      source_sha256: o.source?.sha256 ?? null, source_file: o.source?.file ?? null, source_locator: o.source?.locator ?? null }))
    .sort((a, b) => a.benchmark_id.localeCompare(b.benchmark_id) || a.model_key.localeCompare(b.model_key) || a.value - b.value);
  const content_sha256 = sha256(JSON.stringify(rows));
  const benchmark_ids = [...new Set(rows.map((r) => r.benchmark_id))].sort();
  return { schema_version: HISTORY_SCHEMA_VERSION, state_id, source, collected_at, content_sha256, count: rows.length, benchmark_ids, rows };
}

// Aggregate bridge ratios new/old. The ratio is taken in metric space, so a
// lower-is-better board is handled by the same arithmetic; direction only affects
// ranking display, never the estimate.
// CR-634 (2026-10-31): a monotone bridge for a definition change whose effect is not proportional. The AA
// Intelligence Index v4.x → v5.0 rescore moved small models by about half and frontier models by almost nothing, so
// one median ratio is the wrong shape (its IQR is 38 % of the median, past BRIDGE_POLICY.maxIqrRelative) and its
// leave-one-out error is twice that of a monotone fit. Isotonic regression (pool-adjacent-violators over the bridge
// pairs, ties in the old value pooled first, linear between block centres, flat outside the observed range) only
// assumes "a higher old score never maps to a lower new score". Every reported error is out-of-sample: each bridge is
// predicted by a fit without it (LOO) and, with `group`, without every bridge of its group (e.g. all effort variants of
// one model). The gate is on that error, not on the in-sample fit.
export const ISOTONIC_BRIDGE_POLICY = Object.freeze({ minBridges: 30, maxLooMae: 5, interval: [0.1, 0.9] });

function isotonicBlocks(points) {
  const byX = new Map();
  for (const { x, y } of points) { const b = byX.get(x) || { x, sum: 0, n: 0 }; b.sum += y; b.n += 1; byX.set(x, b); }
  const blocks = [];
  for (const b of [...byX.values()].sort((a, c) => a.x - c.x)) {
    blocks.push({ lo: b.x, hi: b.x, sum: b.sum, n: b.n });
    while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).n > blocks.at(-1).sum / blocks.at(-1).n) {
      const last = blocks.pop(), prev = blocks.pop();
      blocks.push({ lo: prev.lo, hi: last.hi, sum: prev.sum + last.sum, n: prev.n + last.n });
    }
  }
  return blocks.map((b) => ({ lo: b.lo, hi: b.hi, x: (b.lo + b.hi) / 2, y: b.sum / b.n, n: b.n }));
}

export function predictIsotonic(blocks, x) {
  if (!blocks?.length || !finite(x)) return null;
  if (x <= blocks[0].x) return blocks[0].y;
  if (x >= blocks.at(-1).x) return blocks.at(-1).y;
  for (let i = 1; i < blocks.length; i++) {
    const a = blocks[i - 1], b = blocks[i];
    if (x <= b.x) return a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
  }
  return blocks.at(-1).y;
}

function errorSummary(errors) {
  if (!errors.length) return null;
  const abs = errors.map(Math.abs).sort((a, b) => a - b), signed = [...errors].sort((a, b) => a - b);
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  return { n: errors.length, mae: mean(abs), rmse: Math.sqrt(mean(errors.map((e) => e * e))), median_abs: median(abs),
    p80_abs: quantile(abs, 0.8), p90_abs: quantile(abs, 0.9), max_abs: abs.at(-1), bias: mean(errors),
    residual_q: Object.fromEntries(ISOTONIC_BRIDGE_POLICY.interval.map((q) => [`q${Math.round(q * 100)}`, quantile(signed, q)])) };
}

/** pairs: [{ model_key, subject_name?, old_value, new_value, group? }]. Returns the fit, out-of-sample errors and a predictor. */
export function computeIsotonicBridge(pairs, policy = ISOTONIC_BRIDGE_POLICY) {
  const bridges = pairs.map((p) => ({ model_key: p.model_key, subject_name: p.subject_name ?? null, group: p.group ?? p.model_key, old_value: num(p.old_value), new_value: num(p.new_value) }))
    .filter((b) => b.old_value != null && b.new_value != null);
  const n = bridges.length;
  const base = { method: 'bridge-isotonic', bridge_count: n, policy: { minBridges: policy.minBridges, maxLooMae: policy.maxLooMae, interval: policy.interval } };
  if (n < policy.minBridges) {
    return { ...base, comparable: false, cause: 'insufficient_bridges', cause_value: n, reason: `only ${n} bridge configuration(s); at least ${policy.minBridges} required`, blocks: [], loo: null, logo: null, predict: () => null };
  }
  const fitWithout = (keep) => isotonicBlocks(bridges.filter(keep).map((b) => ({ x: b.old_value, y: b.new_value })));
  // A held-out prediction exists only when something is left to fit; an empty fit is never read as 0.
  const heldOut = (keep, b) => { const p = predictIsotonic(fitWithout(keep), b.old_value); return p == null ? [] : [p - b.new_value]; };
  const loo = errorSummary(bridges.flatMap((b) => heldOut((o) => o !== b, b)));
  const logo = new Set(bridges.map((b) => b.group)).size < 2 ? null : errorSummary(bridges.flatMap((b) => heldOut((o) => o.group !== b.group, b)));
  const blocks = fitWithout(() => true);
  const comparable = loo.mae <= policy.maxLooMae;
  const [lowQ, highQ] = policy.interval.map((q) => loo.residual_q[`q${Math.round(q * 100)}`]);
  return { ...base, comparable, cause: comparable ? null : 'fit_error_too_large', cause_value: comparable ? null : loo.mae,
    reason: comparable ? null : `leave-one-out mean absolute error ${loo.mae.toFixed(2)} exceeds ${policy.maxLooMae}`,
    old_range: [Math.min(...bridges.map((b) => b.old_value)), Math.max(...bridges.map((b) => b.old_value))],
    blocks, loo, logo,
    // value − residual: the residual is prediction − truth, so its upper quantile bounds the truth from below.
    predict: (x) => { const value = predictIsotonic(blocks, x); return value == null ? null : { value, lower: value - highQ, upper: value - lowQ }; } };
}

export function computeBridgeComparison(pairs) {
  const bridges = [];
  for (const p of pairs) {
    const oldValue = num(p.old_value), newValue = num(p.new_value);
    if (oldValue == null || newValue == null || Math.abs(oldValue) < BRIDGE_POLICY.zeroFloor) continue;
    const ratio = newValue / oldValue;
    if (!finite(ratio) || ratio <= 0) continue;
    bridges.push({ model_key: p.model_key, subject_name: p.subject_name ?? null, old_value: oldValue, new_value: newValue, ratio });
  }
  const n = bridges.length;
  if (n < BRIDGE_POLICY.minBridges) {
    return { bridge_count: n, comparable: false, cause: 'insufficient_bridges', cause_value: n, reason: `only ${n} bridge configuration(s); at least ${BRIDGE_POLICY.minBridges} required`,
      aggregate: null, spread: null, bridges: bridges.sort((a, b) => a.ratio - b.ratio) };
  }
  const ratios = bridges.map((b) => b.ratio).sort((a, b) => a - b);
  const aggregate = median(ratios), q1 = quantile(ratios, 0.25), q3 = quantile(ratios, 0.75);
  const iqr = q3 - q1, iqr_relative = aggregate > 0 ? iqr / aggregate : null;
  const comparable = iqr_relative != null && iqr_relative <= BRIDGE_POLICY.maxIqrRelative;
  return { bridge_count: n, aggregate, spread: { min: ratios[0], q1, q3, max: ratios.at(-1), iqr, iqr_relative },
    comparable, cause: comparable ? null : 'spread_too_wide', cause_value: comparable ? null : iqr_relative,
    reason: comparable ? null : `bridge IQR is ${(100 * iqr_relative).toFixed(1)}% of the median (limit ${BRIDGE_POLICY.maxIqrRelative * 100}%)`,
    bridges: bridges.sort((a, b) => a.ratio - b.ratio) };
}

// Average rank position of a value on a descending board, in [0, 1]. Ties share
// the midpoint of their rank block so the shift is not biased by input order.
// A value that is not on the board (an intermediate estimate inside a multi-hop
// chain) is placed by linear interpolation between its neighbours.
function rankIn(sorted, value) {
  const first = sorted.findIndex((r) => r.value === value);
  if (first < 0) {
    const n = sorted.length;
    if (n < 2) return 1;
    if (value >= sorted[0].value) return 0;
    if (value <= sorted[n - 1].value) return 1;
    let i = 0;
    while (sorted[i + 1].value > value) i += 1;
    const hi = sorted[i].value, lo = sorted[i + 1].value;
    return (i + (hi - value) / (hi - lo)) / (n - 1);
  }
  let last = first;
  while (last + 1 < sorted.length && sorted[last + 1].value === value) last += 1;
  return ((first + last) / 2) / Math.max(1, sorted.length - 1);
}

// Elo / battle boards shift ranks rather than scale values. Estimate the target
// value at the historical model's rank, corrected by the median bridge rank shift.
// The spread of the bridge shifts is the uncertainty on the 0-1 rank scale, so the
// same ±25% honesty gate that guards ratio bridges guards rank shifts too.
export function computeRankShift(oldValues, newValues, pairs) {
  const oldSorted = [...oldValues].sort((a, b) => b.value - a.value), newSorted = [...newValues].sort((a, b) => b.value - a.value);
  if (oldSorted.length < BRIDGE_POLICY.minBridges || newSorted.length < BRIDGE_POLICY.minBridges) {
    return { bridge_count: 0, comparable: false, cause: 'insufficient_bridges', cause_value: 0, reason: 'not enough published values on one side for a rank shift', shift: null, spread: null };
  }
  const oldSeen = new Set(oldSorted.map((r) => r.value)), newSeen = new Set(newSorted.map((r) => r.value));
  const bridged = pairs.filter((p) => oldSeen.has(p.old_value) && newSeen.has(p.new_value));
  const shifts = bridged.map((p) => rankIn(newSorted, p.new_value) - rankIn(oldSorted, p.old_value)).sort((a, b) => a - b);
  if (shifts.length < BRIDGE_POLICY.minBridges) return { bridge_count: shifts.length, comparable: false, cause: 'insufficient_bridges', cause_value: shifts.length, reason: `only ${shifts.length} bridge configuration(s)`, shift: null, spread: null };
  const shift = median(shifts), q1 = quantile(shifts, 0.25), q3 = quantile(shifts, 0.75);
  const iqr = q3 - q1, iqr_relative = iqr;
  const comparable = iqr_relative <= BRIDGE_POLICY.maxIqrRelative;
  return { bridge_count: shifts.length, comparable, shift, cause: comparable ? null : 'spread_too_wide', cause_value: comparable ? null : iqr,
    spread: { min: shifts[0], q1, q3, max: shifts.at(-1), iqr, iqr_relative },
    reason: comparable ? null : `rank-shift IQR is ${(100 * iqr).toFixed(1)}% of the 0-1 rank scale (limit ${BRIDGE_POLICY.maxIqrRelative * 100}%)` };
}

export function estimateFromRankShift(sourceValue, oldValues, newValues, comparison) {
  const oldSorted = [...oldValues].sort((a, b) => b.value - a.value), newSorted = [...newValues].sort((a, b) => b.value - a.value);
  const pct = Math.max(0, Math.min(1, rankIn(oldSorted, sourceValue) + comparison.shift));
  const pos = pct * (newSorted.length - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? newSorted[lo].value : newSorted[lo].value + (newSorted[hi].value - newSorted[lo].value) * (pos - lo);
}

// ---- Multi-hop bridge chains (H2) ------------------------------------------------
// A node is one published board: { id, values: Map(model_key -> value), board?: [{value}] }.
// `board` keeps the full published list (duplicates included) for rank-shift boards.

const boardOf = (node) => node.board ?? [...node.values.values()].map((value) => ({ value }));

function hopComparison(from, to, elo) {
  const pairs = [];
  for (const [key, value] of from.values) {
    const t = to.values.get(key);
    if (t != null) pairs.push({ model_key: key, subject_name: from.names?.get(key) ?? null, old_value: value, new_value: t });
  }
  if (elo) {
    const c = computeRankShift(boardOf(from), boardOf(to), pairs);
    return { bridge_count: c.bridge_count, comparable: c.comparable, cause: c.cause ?? null, cause_value: c.cause_value ?? null, reason: c.reason ?? null, aggregate: c.shift, spread: c.spread, shift: c.shift, bridges: [] };
  }
  return computeBridgeComparison(pairs);
}

/** Best bridge path from nodes[source] to nodes[target]. The direct hop wins whenever it is
 *  comparable. Otherwise the shortest chain of comparable hops (ties: smallest summed
 *  relative IQR) within maxHops and maxChainIqrRelative. Pass a shared `memo` Map to reuse
 *  hop comparisons across sources on the same set of nodes. */
export function findBridgeChain(nodes, source, target, { elo = false, maxHops = BRIDGE_POLICY.maxHops, maxChainIqrRelative = BRIDGE_POLICY.maxChainIqrRelative, memo = new Map() } = {}) {
  const edge = (i, j) => {
    const k = `${i}>${j}`;
    if (!memo.has(k)) memo.set(k, hopComparison(nodes[i], nodes[j], elo));
    return memo.get(k);
  };
  const direct = edge(source, target);
  if (direct.comparable) return { comparable: true, direct, hops: [{ from: source, to: target, comparison: direct }], chain_iqr_relative: direct.spread?.iqr_relative ?? 0 };
  let best = null;
  const visited = new Set([source]);
  const walk = (at, path, sum) => {
    if (path.length >= maxHops) return;
    // CR-803: with one hop left, only the target can complete a valid chain.
    // Likewise, a longer chain cannot beat an already found shorter one. Keep
    // checking equal-length paths in their original order for the spread tie-break.
    const lastHop = path.length + 1 >= Math.min(maxHops, best?.hops.length ?? Infinity);
    for (const j of lastHop ? [target] : nodes.keys()) {
      if (visited.has(j) || (at === source && j === target)) continue;
      const c = edge(at, j);
      if (!c.comparable) continue;
      const total = sum + (c.spread?.iqr_relative ?? 0);
      if (total > maxChainIqrRelative) continue;
      const next = [...path, { from: at, to: j, comparison: c }];
      if (j === target) {
        if (!best || next.length < best.hops.length || (next.length === best.hops.length && total < best.total)) best = { hops: next, total };
        continue;
      }
      visited.add(j);
      walk(j, next, total);
      visited.delete(j);
    }
  };
  walk(source, [], 0);
  return best
    ? { comparable: true, direct, hops: best.hops, chain_iqr_relative: best.total }
    : { comparable: false, direct, hops: [], chain_iqr_relative: null };
}

function applyHop(value, hop, nodes, elo, pick) {
  const c = hop.comparison;
  const factor = pick === 'median' ? c.aggregate : c.spread?.[pick];
  if (!finite(factor) || !finite(value)) return null;
  return elo ? estimateFromRankShift(value, boardOf(nodes[hop.from]), boardOf(nodes[hop.to]), { shift: factor }) : value * factor;
}

/** Carry a source value along a comparable chain. The point estimate uses every hop's
 *  median; the bounds carry every hop's quartiles (and extremes) through the chain. */
export function applyBridgeChain(value, chain, nodes, elo = false) {
  const run = (pick) => chain.hops.reduce((v, hop) => applyHop(v, hop, nodes, elo, pick), value);
  const point = run('median');
  let uncertainty = null;
  if (point != null && chain.hops.every((h) => h.comparison.spread)) {
    const q1 = run('q1'), q3 = run('q3'), lo = run('min'), hi = run('max');
    const single = chain.hops.length === 1 ? chain.hops[0].comparison.spread : null;
    uncertainty = { lower: Math.min(q1, q3), upper: Math.max(q1, q3), min: Math.min(lo, hi), max: Math.max(lo, hi),
      iqr: single ? single.iqr : null, iqr_relative: single ? single.iqr_relative : chain.chain_iqr_relative };
  }
  return { value: point, uncertainty };
}

const chainPath = (chain, nodes) => chain.hops.map((h) => ({ from: nodes[h.from].id, to: nodes[h.to].id, bridge_count: h.comparison.bridge_count,
  aggregate: h.comparison.aggregate ?? null, iqr_relative: h.comparison.spread?.iqr_relative ?? null }));

// The comparison record an estimate publishes. A one-hop result keeps exactly the
// single-hop fields; a chain reports its weakest hop's bridge count, the product of
// ratio medians (null for rank shifts) and the full path.
function chainComparison(chain, nodes, elo) {
  if (!chain.comparable) {
    const c = chain.direct;
    return { bridge_count: c.bridge_count, aggregate: c.aggregate ?? c.shift ?? null, spread: c.spread ?? null, comparable: false, reason: c.reason ?? null,
      cause: c.cause ?? null, cause_value: c.cause_value ?? null, bridges: [], hops: null, path: [], chain_iqr_relative: null };
  }
  if (chain.hops.length === 1) {
    const c = chain.hops[0].comparison;
    return { bridge_count: c.bridge_count, aggregate: c.aggregate ?? c.shift ?? null, spread: c.spread ?? null, comparable: true, reason: c.reason ?? null,
      cause: null, cause_value: null, bridges: elo ? [] : (c.bridges ?? []), hops: 1, path: chainPath(chain, nodes), chain_iqr_relative: c.spread?.iqr_relative ?? null };
  }
  return { bridge_count: Math.min(...chain.hops.map((h) => h.comparison.bridge_count)),
    aggregate: elo ? null : chain.hops.reduce((p, h) => p * h.comparison.aggregate, 1), spread: null, comparable: true,
    reason: `bridged over ${chain.hops.length} hops; every hop passes the single-hop gate`, cause: null, cause_value: null, bridges: [],
    hops: chain.hops.length, path: chainPath(chain, nodes), chain_iqr_relative: chain.chain_iqr_relative };
}

function byBenchmark(observations) {
  const map = new Map();
  for (const o of observations) {
    if (!finite(o.value)) continue;
    if (!map.has(o.benchmark_id)) map.set(o.benchmark_id, new Map());
    map.get(o.benchmark_id).set(modelKey(o), o);
  }
  return map;
}

function targetSource(o) {
  return o ? { url: o.source?.url ?? null, retrieved_at: o.source?.retrieved_at ?? null, published_at: o.source?.published_at ?? null,
    ...(o.source?.sha256 ? { sha256: o.source.sha256 } : {}), file: o.source?.file ?? null, locator: o.source?.locator ?? null } : null;
}

const isElo = (entry) => /elo/i.test(entry?.scoring?.metric ?? '') || entry?.scoring?.unit === 'Elo';
// F-78: states retained before the ingest learned AA's unrated placeholder ({ elo: 0, lower95ci: 0,
// upper95ci: 0 }) hold it as a measured Elo of 0. States keep no interval, but an AA Elo of exactly 0
// is that placeholder (real ratings are anchored far above zero), so it is never read as a value.
export const isAaUnratedPlaceholder = (row) => row?.unit === 'Elo' && row.value === 0 && /(^|\.)artificialanalysis\.ai\//.test(String(row.source_url ?? '').replace(/^https?:\/\//, ''));

// Cross-version estimates: within one family, a newer active version is the target,
// each older comparable version is a source. Never bridge across families, units or
// directions (chain intermediates obey the same rule). Derived/composite entries are
// marked recompute-required, not estimated.
export function crossVersionEstimates(observations, registry) {
  const obs = byBenchmark(observations), entries = registry.entries ?? [];
  const families = new Map();
  for (const e of entries) families.set(e.family, [...(families.get(e.family) || []), e]);
  const estimates = [];
  for (const [family, members] of families) {
    const withObs = members.filter((e) => obs.has(e.id));
    if (withObs.length < 2) continue;
    const active = withObs.filter((e) => e.status === 'active' || e.version_status === 'published');
    // Equal version numbers (aa-terminal-bench::4.0 and its successor 4.0-upstream-timeouts) fall back to
    // the lifecycle: a retained identity never becomes the target its own successor is bridged into.
    const live = (e) => (e.status === 'active' ? 1 : 0);
    const target = (active.length ? active : withObs).sort((a, b) => versionRank(b) - versionRank(a) || live(b) - live(a))[0];
    const targetObs = obs.get(target.id);
    const sources = withObs.filter((e) => e.id !== target.id && e.scoring?.unit === target.scoring?.unit && e.scoring?.higher_better === target.scoring?.higher_better);
    const elo = isElo(target);
    const derived = target.scoring?.derived === true || target.scoring?.recompute_required === true;
    // CR-545: a version whose definition changed (AA Coding Agent Index v2.0 replaced two of three components)
    // declares `scoring.bridge_break`; older versions are then never bridged onto it, not even as an estimate.
    const broken = !derived && target.scoring?.bridge_break === true;
    const nodes = [target, ...sources].map((e) => ({ id: e.id, values: new Map([...obs.get(e.id)].map(([k, o]) => [k, o.value])), names: new Map([...obs.get(e.id)].map(([k, o]) => [k, o.subject?.name ?? null])) }));
    const memo = new Map();
    sources.forEach((source, index) => {
      const sourceObs = obs.get(source.id);
      const definitionChange = broken || (derived && source.scoring?.definition_version !== target.scoring?.definition_version);
      const method = derived ? 'recompute-required' : elo ? 'bridge-rank-shift' : 'bridge-median-ratio';
      let chain = null;
      let comparison = {
        bridge_count: 0, comparable: false, cause: 'insufficient_bridges', cause_value: 0, aggregate: null, spread: null, bridges: [], hops: null, path: [], chain_iqr_relative: null,
        reason: definitionChange
          ? 'Composite/derived definition changed: recompute from common source slots instead of bridging'
          : DERIVED_RECOMPUTE_POLICY.note,
      };
      if (broken) {
        comparison = { ...comparison, cause: 'definition_change', cause_value: null,
          reason: `${target.id} changed the benchmark definition; ${source.id} values are never bridged onto it` };
      } else if (!derived) {
        chain = findBridgeChain(nodes, index + 1, 0, { elo, memo });
        comparison = chainComparison(chain, nodes, elo);
      }
      for (const [key, s] of sourceObs) {
        if (targetObs.has(key)) continue;
        const status = derived ? 'recompute_required' : comparison.comparable ? 'estimated' : 'not_comparable';
        const { value, uncertainty } = status === 'estimated' ? applyBridgeChain(s.value, chain, nodes, elo) : { value: null, uncertainty: null };
        const multi = status === 'estimated' && comparison.hops > 1;
        estimates.push({
          id: `hist:${source.id}->${target.id}:${key}`,
          benchmark_id: target.id, family, source_benchmark_id: source.id, source_state_id: null,
          model_id: s.subject?.model_id ?? null, subject_name: s.subject?.name ?? null, harness: s.subject?.harness ?? null,
          variant: s.subject?.variant ?? null, cohort: s.subject?.harness ?? null,
          unit: target.scoring?.unit ?? null, higher_better: target.scoring?.higher_better ?? null,
          method, status, source_value: s.value, value, uncertainty,
          comparison: { bridge_count: comparison.bridge_count, aggregate: comparison.aggregate ?? null, spread: comparison.spread ?? null, comparable: comparison.comparable, reason: comparison.reason ?? null,
            definition_change: definitionChange,
            cause: status === 'not_comparable' ? (comparison.cause ?? null) : null,
            cause_value: status === 'not_comparable' ? (comparison.cause_value ?? null) : null,
            // Per-bridge breakdown is never read back (no UI or gate consumes it) and is identical for
            // every estimate that shares the same source/target hop, so embedding it here multiplies
            // with the number of withdrawn models × retained states — the exact shape that pushed
            // dataset.json past GitHub's 100MB limit on 2026-09-25. bridge_count/spread already carry
            // the audit-relevant signal (how many bridges, the median ratio, the IQR).
            bridges: [],
            hops: status === 'estimated' ? comparison.hops : null, path: status === 'estimated' ? comparison.path : [], chain_iqr_relative: status === 'estimated' ? comparison.chain_iqr_relative : null },
          source: targetSource(s),
          note: status === 'estimated'
            ? multi
              ? `Bridge-based estimate from an older benchmark version over ${comparison.hops} hops (${comparison.path.map((p) => p.from).concat(comparison.path.at(-1).to).join(' → ')}). Not a measurement; each hop's spread bounds the uncertainty.`
              : 'Bridge-based estimate from an older benchmark version. Not a measurement; spread and bridge count bound the uncertainty.'
            : status === 'recompute_required'
            ? definitionChange
              ? 'Composite/derived definition changed: recompute from common source slots; this value is never bridged.'
              : DERIVED_RECOMPUTE_POLICY.note
              : broken
              ? 'Not comparable: the benchmark definition changed between these versions; no estimate is published.'
              : 'Not comparable under the bridge policy; no estimate is published.',
        });
      }
    });
  }
  return estimates;
}

// Same-benchmark dated-state estimates: a value that existed in an older retained
// state but is absent now. Bridges are configurations present in both states, or —
// when those are too few — a chain over other retained states of the same benchmark.
// A retained row's source identity: the unmatched `source:` key, or the AA model UUID its
// locator cites (older states matched rows to a catalog id that a later matcher dropped).
const UUID_IN_LOCATOR = /model UUID ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
// The key is `source:<source_id>|<harness>|<variant>`; a source id may itself contain "|" (FrontierCode's
// "Claude Fable 5|high"), so the id is everything before the last two fields.
export function retainedSourceId(r) {
  if (String(r.model_key ?? '').startsWith('source:')) return r.model_key.slice(7).split('|').slice(0, -2).join('|');
  return String(r.source_locator ?? '').match(UUID_IN_LOCATOR)?.[1] ?? null;
}
const sourceConfigKey = (sourceId, harness, variant) => [sourceId, harness ?? '', variant ?? ''].join('|');

// Catalog ids renamed after states were retained. States are immutable, so the rename is
// applied when they are read: before 2026-09-15 AA's Coding Agent labels "Opus 5 (…)" and
// "Fable 5.1 (max) (with fallback)" had no family alias and became harness-only ids beside
// the real claude-opus-5 / claude-fable-5.1 configurations.
export const RETAINED_ID_PREFIX_REMAP = Object.freeze([
  ['opus-5::', 'claude-opus-5::'],
  ['fable-5.1-with-fallback::', 'claude-fable-5.1::'],
]);
const remapId = (id) => {
  if (typeof id !== 'string') return id;
  for (const [from, to] of RETAINED_ID_PREFIX_REMAP) if (id.startsWith(from)) return to + id.slice(from.length);
  return id;
};
// CR-933: retained AA Agentic rows were keyed by the legacy AA model UUID. They are re-keyed on read to the
// relay-derived measurement key (lib/aa-agentic-index.mjs agenticMeasurementKey) through their exact relay display
// name, so the history stays continuous without the legacy AA feed. States stay immutable; values, dates and
// provenance are untouched. `nameToKey`: relay display name -> key (data/raw/benchmarks/agentic-relay-identity.json).
const AGENTIC_HISTORY_ID = 'aa-agentic-index::snapshot';
const LEGACY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function rekeyRetainedAgenticRows(states, nameToKey) {
  return (states ?? []).map((state) => {
    let changed = false;
    const rows = (state.rows ?? []).map((r) => {
      if (r.benchmark_id !== AGENTIC_HISTORY_ID || !LEGACY_UUID.test(String(r.model_id ?? ''))) return r;
      const key = nameToKey.get(r.subject_name);
      if (!key) throw new Error(`retained AA Agentic row "${r.subject_name}" (${state.state_id}) has no relay measurement key`);
      changed = true;
      return { ...r, model_id: key, model_key: [key, r.harness ?? '', r.variant ?? ''].join('|') };
    });
    return changed ? { ...state, rows } : state;
  });
}

export function canonicalRetainedRow(r) {
  const model_key = remapId(r.model_key), model_id = remapId(r.model_id), catalog_model_id = remapId(r.catalog_model_id);
  return model_key === r.model_key && model_id === r.model_id && catalog_model_id === r.catalog_model_id ? r : { ...r, model_key, model_id, catalog_model_id };
}

// `withheldLocators`: source rows the current ingest withholds as another model's result (CR-65.12). A
// retained state still holds them; they must not come back as a "no longer published" estimate. Each entry is
// `{ benchmark_id, locator }`, and how far it reaches depends on what the locator identifies — the same
// distinction `rowLocator` already draws below:
//   • a locator that names one source row (OpenRouter's `own_data row model_permaslug=…`) reaches every board,
//     because one such row feeds a board *and* its cost twin: withholding OpenRouter's implausible GPQA accuracy
//     has to withhold the cost derived from the very same row.
//   • any other locator holds only on its own board. D187: the KernelBench-CUDA locator is row-numbered per
//     board ("source row 9; or-opus/… [max]; field peak_fraction" is row 9 of *each* of the four problems), so
//     matching it everywhere silently suppressed 19 legitimate "no longer published" estimates on the other three.
export function datedEstimates(observations, registry, states, withheldLocators = [], withheldModels = [], withheldSourceLabels = [], publishedLocators = []) {
  const namesOneSourceRow = (locator) => typeof locator === 'string' && locator.startsWith('own_data row model_permaslug=');
  const withheldRows = new Set(), withheldOnBoard = new Set();
  for (const w of withheldLocators) {
    if (namesOneSourceRow(w.locator)) withheldRows.add(w.locator);
    else withheldOnBoard.add(`${w.benchmark_id}\0${w.locator}`);
  }
  const isWithheld = (r) => !!r.source_locator
    && (withheldRows.has(r.source_locator) || withheldOnBoard.has(`${r.benchmark_id}\0${r.source_locator}`));
  // CR-65.15 (D6): retained state rows carry no locator; a withheld benchmark × model pair is skipped by identity.
  const withheldPairs = new Set(withheldModels);
  // D219: neither reaches a row that is withheld under an *unjoined source label* and retained by a state older
  // than `source_locator` (added 2026-09-18) — it has no locator to match and no model_id to pair. Such a row is
  // skipped by its exact benchmark × label, which is the identity the withheld rejection names and nothing wider.
  const withheldLabels = new Set(withheldSourceLabels);
  const current = byBenchmark(observations), entries = new Map((registry.entries ?? []).map((e) => [e.id, e]));
  // Same configuration still published under a different model key (identity churn between
  // matcher runs) is not "no longer published": it gets no estimate at all.
  // A row retained while unmatched carries no variant; once the matcher joins it, the same
  // source row gains the catalog variant, so it is also known without one.
  const liveSources = new Set(observations.filter((o) => o.subject?.source_id)
    .flatMap((o) => [o.subject.variant, null].map((variant) => `${o.benchmark_id}#${sourceConfigKey(o.subject.source_id, o.subject.harness, variant)}`)));
  // CR-65.13: an OpenRouter run whose exact source row is still published — only re-attached to OpenRouter's
  // default reasoning effort or left unjoined on purpose — is not "no longer published" either. Its locator names
  // one row (permaslug, benchmark type, lane); other sources' locators can be coarser and are not used this way.
  const rowLocator = namesOneSourceRow;
  const liveLocators = new Set(observations.filter((o) => rowLocator(o.source?.locator)).map((o) => `${o.benchmark_id}#${o.source.locator}`));
  // CR-923 (daily self-heal 2026-12-03): a source row the current ingest rejects only because no catalog offer
  // can place it (OpenRouter withdrew google/gemini-2.5-flash on 2026-12-02 while its benchmark runs stay on the
  // board) is still published. Its one-row locator feeds a board and its cost twin, so it holds on every board.
  const publishedRows = new Set(publishedLocators.filter(rowLocator));
  // A catalog model measured today on the same board and harness is never "no longer published", whatever
  // key its retained row had (2026-09-21: DeepSeek V4.1 Flash max was retained as `…::max||` without a variant
  // and came back measured as `…::max||max` once AA's fields refreshed).
  const liveModels = new Set(observations.filter((o) => o.subject?.model_id).map((o) => `${o.benchmark_id}#${o.subject.model_id}#${o.subject.harness ?? ''}`));
  // Only an explicit collection-window migration of one AA source field (the old mapping closes with
  // `collected_until`, the successor's opens with `collected_from`) moves values between identities; an
  // ordinary version change (Coding Agent 1.4 → 1.5) keeps reporting withdrawn values as before.
  const windowSuccessors = new Map();
  for (const m of registry.aa_field_map ?? []) {
    if (!m.collected_until) continue;
    const successor = entries.get(m.benchmark_id)?.superseded_by;
    if (successor && (registry.aa_field_map ?? []).some((n) => n.field === m.field && n.benchmark_id === successor && n.collected_from)) windowSuccessors.set(m.benchmark_id, successor);
  }
  const perBenchmark = new Map();
  for (const state of states ?? []) {
    for (const retained of state.rows ?? []) {
      const r = canonicalRetainedRow(retained);
      if (isAaUnratedPlaceholder(r) || isWithheld(r) || withheldPairs.has(`${r.benchmark_id}#${r.model_id}`)
        || (!r.model_id && withheldLabels.has(`${r.benchmark_id}\0${r.subject_name}`))) continue;
      if (!perBenchmark.has(r.benchmark_id)) perBenchmark.set(r.benchmark_id, new Map());
      const byState = perBenchmark.get(r.benchmark_id);
      if (!byState.has(state.state_id)) byState.set(state.state_id, { state, rows: [] });
      byState.get(state.state_id).rows.push(r);
    }
  }
  const estimates = [];
  for (const [benchmark_id, byState] of perBenchmark) {
    const entry = entries.get(benchmark_id), live = current.get(benchmark_id);
    if (!entry || !live || entry.scoring?.derived === true) continue;
    const elo = isElo(entry);
    const method = elo ? 'bridge-rank-shift' : 'bridge-median-ratio';
    const successor = windowSuccessors.get(benchmark_id) ?? null;
    const groups = [...byState.values()];
    const nodes = [
      ...groups.map(({ state, rows }) => ({ id: state.state_id, values: new Map(rows.map((r) => [r.model_key, r.value])), names: new Map(rows.map((r) => [r.model_key, r.subject_name])), board: rows.map((r) => ({ value: r.value })) })),
      { id: "current", values: new Map([...live].map(([k, o]) => [k, o.value])), names: new Map([...live].map(([k, o]) => [k, o.subject?.name ?? null])) },
    ];
    const target = nodes.length - 1, memo = new Map();
    groups.forEach(({ state, rows }, index) => {
      const chain = findBridgeChain(nodes, index, target, { elo, memo });
      const comparison = chainComparison(chain, nodes, elo);
      const oldByKey = new Map(rows.map((r) => [r.model_key, r]));
      for (const [key, r] of oldByKey) {
        if (live.has(key)) continue;
        const sourceId = retainedSourceId(r);
        if (sourceId && liveSources.has(`${benchmark_id}#${sourceConfigKey(sourceId, r.harness, r.variant)}`)) continue;
        // A joined row keeps only its source label as subject_name. When its catalog model is merged away the same
        // label is still published, now unjoined (2026-09-21: `nemotron-3-ultra::default` folded into
        // `nemotron-3-ultra-550b-a55b`), so it was not withdrawn either.
        if (!sourceId && r.subject_name && liveSources.has(`${benchmark_id}#${sourceConfigKey(r.subject_name, r.harness, null)}`)) continue;
        if (rowLocator(r.source_locator) && liveLocators.has(`${benchmark_id}#${r.source_locator}`)) continue;
        if (rowLocator(r.source_locator) && publishedRows.has(r.source_locator)) continue;
        if (liveModels.has(`${benchmark_id}#${r.catalog_model_id ?? r.model_id}#${r.harness ?? ''}`)) continue;
        // Iteration 148: a source field split by collection window (aa-terminal-bench::4.0 → ::4.0-upstream-timeouts)
        // moves every current value to the successor; one still published there was not withdrawn.
        if (successor && (liveModels.has(`${successor}#${r.catalog_model_id ?? r.model_id}#${r.harness ?? ''}`)
          || (sourceId && liveSources.has(`${successor}#${sourceConfigKey(sourceId, r.harness, r.variant)}`)))) continue;
        const status = comparison.comparable ? 'estimated' : 'not_comparable';
        const { value, uncertainty } = status === 'estimated' ? applyBridgeChain(r.value, chain, nodes, elo) : { value: null, uncertainty: null };
        const multi = status === 'estimated' && comparison.hops > 1;
        estimates.push({ id: `hist-state:${state.state_id}:${benchmark_id}:${key}`, benchmark_id, family: entry.family, source_benchmark_id: benchmark_id, source_state_id: state.state_id,
          model_id: r.catalog_model_id ?? r.model_id, subject_name: r.subject_name, harness: r.harness, variant: r.variant, cohort: r.harness,
          unit: entry.scoring?.unit ?? null, higher_better: entry.scoring?.higher_better ?? null, method, status,
          source_value: r.value, value, uncertainty,
          comparison: { bridge_count: comparison.bridge_count, aggregate: comparison.aggregate, spread: comparison.spread, comparable: comparison.comparable, reason: comparison.reason,
            cause: status === 'not_comparable' ? (comparison.cause ?? null) : null,
            cause_value: status === 'not_comparable' ? (comparison.cause_value ?? null) : null,
            // See crossVersionEstimates: the same hop's full bridge list would otherwise be duplicated
            // once per (retained state × withdrawn model) — the growth that broke the 2026-09-25 publish.
            bridges: [],
            hops: comparison.hops, path: comparison.path, chain_iqr_relative: comparison.chain_iqr_relative },
          source: { url: r.source_url, retrieved_at: r.source_retrieved_at, published_at: r.source_published_at ?? null,
            ...(r.source_sha256 ? { sha256: r.source_sha256 } : {}), file: r.source_file ?? null, locator: r.source_locator ?? null },
          note: status === 'estimated'
            ? multi
              ? `Estimated from retained state ${state.state_id} over ${comparison.hops} bridge hops (${comparison.path.map((p) => p.from).concat(comparison.path.at(-1).to).join(' → ')}); the value is no longer published in the current state.`
              : `Estimated from retained state ${state.state_id}; the value is no longer published in the current state.`
            : 'Value retained historically, but not comparable under the bridge policy.' });
      }
    });
  }
  return estimates;
}

export function buildHistoricalEstimates({ observations, registry, history, withheldLocators = [], withheldModels = [], withheldSourceLabels = [], publishedLocators = [] }) {
  const states = history?.states ?? [];
  const known = new Set((registry.entries ?? []).map((entry) => entry.id));
  const effectiveRegistry = { entries: [...(registry.entries ?? []), ...HEADLINE_REGISTRY.filter((entry) => !known.has(entry.id))], aa_field_map: registry.aa_field_map ?? [] };
  const estimates = [...datedEstimates(observations, effectiveRegistry, states, withheldLocators, withheldModels, withheldSourceLabels, publishedLocators), ...crossVersionEstimates(observations, effectiveRegistry)];
  estimates.sort((a, b) => a.benchmark_id.localeCompare(b.benchmark_id) || (a.subject_name ?? '').localeCompare(b.subject_name ?? ''));
  return { schema_version: HISTORY_SCHEMA_VERSION, policy: BRIDGE_POLICY, derived_policy: DERIVED_RECOMPUTE_POLICY,
    states: states.map((s) => ({ state_id: s.state_id, source: s.source, collected_at: s.collected_at, content_sha256: s.content_sha256, count: s.count ?? (s.rows?.length ?? 0), benchmark_ids: s.benchmark_ids ?? [] })),
    counts: { estimated: estimates.filter((e) => e.status === 'estimated').length, not_comparable: estimates.filter((e) => e.status === 'not_comparable').length, recompute_required: estimates.filter((e) => e.status === 'recompute_required').length,
      multi_hop: estimates.filter((e) => e.status === 'estimated' && e.comparison?.hops > 1).length },
    estimates };
}
