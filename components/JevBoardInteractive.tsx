"use client";
import { displayRanks, displayRankLast, DISPLAY_RANK_NOTE } from '../lib/jev-display-ranks.mjs';
import { JevEpochConversionTag } from './JevEpochConversionTag';
import { JevArchitectureBadge } from './JevArchitecture';
import { jevRowArch } from './jevTypes';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  JevScoreBar, HeatLegend, heatLevel, heatScales, heatStyle, one, percent, percentagePoints, seconds, dollars, shortName,
  apiExplanation, typeVar, METRIC_LABEL, type BarMetric, type HeatColumn, type HeatScales, type JevBoardViewRow,
} from './JevBoardShared';
import { JEV_TYPE_LABEL, jevLegendTypes } from './jevTypes';
import { JEV_AXES, OFFICIAL_WEIGHTS, isOfficialWeights, weightedJevScore, jevGatePenalties, type JevAxis, type JevWeights, type JevGatePenalty } from '../lib/jevbench-axis-weights.mjs';
import { jevV15BoardScore, jevBoardAlternative } from '../lib/jevbench-v15-board.mjs';
import { withFieldNames } from './jevFieldNames';
import { imageJevSystemPath, imageJevSourceUrl } from '../lib/imagejev-system-links.mjs';
import { jevSourceUrl } from './jevSystemLinks';
import { jevSystemPath } from '../lib/jev-system-slug.mjs';
import { jevLatencyView } from '../lib/jev-latency.mjs';
import { JevLatencyValue, JevLatencyLegend } from './JevLatency';
import { JevMethodTag } from './JevMethodTag';
import { JevDecisionLimitCell } from './JevDecisionLimitCell';
import { jevPreviousTitle, jevDecisionLimitView, isRemeasurePending, JEV_REMEASURE_PENDING, JEV_REMEASURE_PENDING_LABEL, JEV_LIMIT_RAW_NOTE } from '../lib/jev-decision-limit.mjs';
import { BaseModelDisplay, BaseModelFootnotes, type BaseModelBenchmark } from './BaseModelDisplay';
import { baseModelFootnotes } from '../lib/jev-base-model.mjs';
import { useJevV15VisibleKeys } from './useJevV15VisibleKeys';
import { JEV_INTERLEAVED_LISTINGS, jevFoldWithPinned, jevPartialLabel } from '../lib/jevbench-scope.mjs';

// CR-151 (Florian 25 Sep 2026): the score chart and the axes table become readable in more than one way. Axis cells are
// shaded by their standing within the column, both views sort and filter, and a "View by" switch above the chart says
// plainly that the official ranking is one of several ways to read the field.

const CHART_TOP = 20;

// ---- Filtering ----

type Filters = { q: string; type: string; open: '' | 'open' | 'closed'; api: '' | 'flagged' | 'unflagged'; fresh: boolean };
const NO_FILTERS: Filters = { q: '', type: '', open: '', api: '', fresh: false };
const isFiltered = (f: Filters) => f.q.trim() !== '' || f.type !== '' || f.open !== '' || f.api !== '' || f.fresh;

function applyFilters(rows: JevBoardViewRow[], f: Filters) {
  const q = f.q.trim().toLowerCase();
  return rows.filter((row) => (!q || `${row.display} ${row.author} ${row.key}`.toLowerCase().includes(q))
    && (!f.type || jevRowArch(row) === f.type)
    && (!f.open || (f.open === 'open') === row.openSource)
    && (!f.api || (f.api === 'flagged') === row.api_flag)
    && (!f.fresh || row.isNew));
}

function FilterBar({ rows, filters, setFilters, shown, newLabel, idPrefix }: { rows: JevBoardViewRow[]; filters: Filters; setFilters: (f: Filters) => void; shown: number; newLabel: string | null; idPrefix: string }) {
  // Phones show the search box and one toggle; the selects open on demand so the ranking starts near the top.
  const [more, setMore] = useState(false);
  const active = [filters.type, filters.open, filters.api].filter(Boolean).length + (filters.fresh ? 1 : 0);
  const types = jevLegendTypes(rows.map((r) => jevRowArch(r)));
  const hasNew = newLabel !== null && rows.some((r) => r.isNew);
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });
  return <div className={`bh-jev-filters mt-3 ${more ? 'is-open' : ''}`} role="search" aria-label="Filter systems" data-bh-jev-filters={idPrefix}>
    <label className="bh-jev-filter-search">
      <span className="sr-only">Search systems by name or author</span>
      <input type="search" className="bh-input" placeholder="Search name" value={filters.q} onChange={(e) => set({ q: e.target.value })} data-bh-jev-filter="q" />
    </label>
    <button type="button" className="bh-jev-filter-toggle sm:hidden" aria-expanded={more} onClick={() => setMore(!more)} data-bh-jev-filter-toggle>Filters{active ? ` (${active})` : ''} {more ? '▲' : '▼'}</button>
    <label className="bh-jev-filter-more"><span className="sr-only">System type</span>
      <select className="bh-input" value={filters.type} onChange={(e) => set({ type: e.target.value })} data-bh-jev-filter="type">
        <option value="">All types</option>
        {types.map((t) => <option key={t} value={t}>{JEV_TYPE_LABEL[t] ?? `${t} (description pending)`}</option>)}
      </select></label>
    <label className="bh-jev-filter-more"><span className="sr-only">Open code or weights</span>
      <select className="bh-input" value={filters.open} onChange={(e) => set({ open: e.target.value as Filters['open'] })} data-bh-jev-filter="open">
        <option value="">Open and closed</option>
        <option value="open">Open code or weights</option>
        <option value="closed">Closed only</option>
      </select></label>
    <label className="bh-jev-filter-more"><span className="sr-only">API flag</span>
      <select className="bh-input" value={filters.api} onChange={(e) => set({ api: e.target.value as Filters['api'] })} data-bh-jev-filter="api">
        <option value="">With and without API flag</option>
        <option value="flagged">API-flagged only</option>
        <option value="unflagged">Without API flag</option>
      </select></label>
    {hasNew && <label className="bh-jev-filter-check bh-jev-filter-more"><input type="checkbox" checked={filters.fresh} onChange={(e) => set({ fresh: e.target.checked })} data-bh-jev-filter="new" /> New in {newLabel}</label>}
    <span className="bh-muted text-xs" aria-live="polite" data-bh-jev-filter-count>{shown === rows.length ? `All ${rows.length} systems` : `${shown} of ${rows.length} systems`}</span>
    {isFiltered(filters) && <button type="button" className="bh-inline-btn text-xs text-accent underline" onClick={() => setFilters(NO_FILTERS)} data-bh-jev-filter-reset>Clear filters</button>}
  </div>;
}

// ---- Sorting ----

type SortKey = 'rank' | 'name' | 'score' | 'intelligence' | 'calibration' | 'speed' | 'cost' | 'usd' | 'public' | 'sealed' | 'gap' | 'latency' | 'over10' | 'endpoint';
type Sort = { key: SortKey; dir: 'asc' | 'desc' };
const SORT_LABEL: Record<SortKey, string> = { rank: 'official rank', name: 'name', score: 'JevBench Score', intelligence: 'Intelligence', calibration: 'Calibration', speed: 'Speed', cost: 'Cost axis', usd: '$ per 1,000 decisions', public: 'public accuracy', sealed: 'sealed accuracy', gap: 'public − sealed gap', latency: 'p50 latency', over10: 'decisions over 10 s', endpoint: 'endpoint' };
// First click sorts best-first: highest axis/accuracy, cheapest price, fastest latency, smallest gap, A→Z.
const FIRST_DIR: Record<SortKey, Sort['dir']> = { rank: 'asc', name: 'asc', score: 'desc', intelligence: 'desc', calibration: 'desc', speed: 'desc', cost: 'desc', usd: 'asc', public: 'desc', sealed: 'desc', gap: 'asc', latency: 'asc', over10: 'asc', endpoint: 'asc' };
const OFFICIAL: Sort = { key: 'rank', dir: 'asc' };

const sortValue = (row: JevBoardViewRow, key: SortKey): number | string | null => {
  switch (key) {
    case 'name': return shortName(row.display).toLowerCase();
    case 'rank': return row.rank ?? null;
    case 'score': return row.jevbench_score;
    case 'usd': return row.cost?.usd_per_1000 ?? null;
    case 'public': return row.public_accuracy;
    case 'sealed': return row.sealed_accuracy;
    case 'gap': return row.public_minus_sealed_gap_pp;
    case 'latency': return row.speed?.p50_s_raw ?? null;
    case 'over10': return jevDecisionLimitView(row)?.nOver ?? null;
    case 'endpoint': return endpointLabel(row.endpoint_kind).toLowerCase();
    default: return row.axes?.[key] ?? null;
  }
};

/** Missing values always sink to the end; ties keep the official order. The official order lists unranked rows after
 *  the ranked ones, by score. */
function sortRows(rows: JevBoardViewRow[], sort: Sort, official: Map<string, number>, cleanRows = false) {
  const byOfficial = (a: JevBoardViewRow, b: JevBoardViewRow) => (official.get(a.key) ?? 0) - (official.get(b.key) ?? 0);
  // Reversing the official order keeps the unranked rows last: they have no rank to reverse. v1.7.3: the Jev reference
  // and API offerings on a scoped board keep their score position (the official map already interleaves them).
  const placed = (r: JevBoardViewRow) => r.ranked || JEV_INTERLEAVED_LISTINGS.has(r.listing) || r.listing === JEV_REMEASURE_PENDING;
  if (sort.key === 'rank' && !cleanRows) return [...rows].sort((a, b) => placed(a) !== placed(b) ? (placed(a) ? -1 : 1) : sort.dir === 'asc' || !placed(a) ? byOfficial(a, b) : byOfficial(b, a));
  if (sort.key === 'rank' && cleanRows) return [...rows].sort((a, b) => Number(displayRankLast(a)) - Number(displayRankLast(b)) ||
    (sort.dir === 'asc' ? (b.jevbench_score ?? -Infinity) - (a.jevbench_score ?? -Infinity) : (a.jevbench_score ?? -Infinity) - (b.jevbench_score ?? -Infinity)) || byOfficial(a, b));
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = sortValue(a, sort.key), y = sortValue(b, sort.key);
    if (x == null || y == null) return x == null && y == null ? byOfficial(a, b) : x == null ? 1 : -1;
    const c = typeof x === 'string' ? x.localeCompare(String(y)) : (x as number) - (y as number);
    return c !== 0 ? sign * c : byOfficial(a, b);
  });
}

const dirWords = (sort: Sort) => sort.key === 'name' || sort.key === 'endpoint' ? (sort.dir === 'asc' ? 'A to Z' : 'Z to A')
  : sort.key === 'rank' ? (sort.dir === 'asc' ? '#1 first' : 'last rank first')
  : sort.key === 'usd' ? (sort.dir === 'asc' ? 'cheapest first' : 'most expensive first')
  : sort.key === 'latency' ? (sort.dir === 'asc' ? 'fastest first' : 'slowest first')
  : sort.key === 'over10' ? (sort.dir === 'asc' ? 'fewest over 10 s first' : 'most over 10 s first')
  : sort.key === 'gap' ? (sort.dir === 'asc' ? 'smallest gap first' : 'largest gap first')
  : sort.dir === 'desc' ? 'highest first' : 'lowest first';

function useSort(initial: Sort) {
  const [sort, setSort] = useState<Sort>(initial);
  const toggle = (key: SortKey) => setSort((s) => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: FIRST_DIR[key] });
  return { sort, setSort, toggle };
}

function SortArrow({ active, dir }: { active: boolean; dir: Sort['dir'] }) {
  return <span className={`bh-sort-arrow ${active ? 'is-active' : ''}`} aria-hidden="true">{active ? (dir === 'desc' ? '▼' : '▲') : '↕'}</span>;
}

function SortButton({ k, label, sort, toggle, className = '', title }: { k: SortKey; label: ReactNode; sort: Sort; toggle: (k: SortKey) => void; className?: string; title?: string }) {
  const active = sort.key === k;
  return <button type="button" className={`bh-sort-btn ${active ? 'is-active' : ''} ${className}`} onClick={() => toggle(k)} title={title ?? `Sort by ${SORT_LABEL[k]}`}
    data-bh-jev-sort={k} data-bh-jev-sort-dir={active ? sort.dir : undefined}>
    {/* CR-320: no aria-label, so the accessible name starts with the visible label ("System, sort by name, …"). */}
    {label}<span className="sr-only">, sort by {SORT_LABEL[k]}{active ? `, currently ${dirWords(sort)}` : ''}</span><SortArrow active={active} dir={sort.dir} />
  </button>;
}

// ---- Weight sliders (Florian 25 Sep 2026): above and below the chart, both driving the same weights ----

const AXIS_NAME: Record<JevAxis, string> = { intelligence: 'Intelligence', calibration: 'Calibration', speed: 'Speed', cost: 'Cost' };
export type JevPreset = { name: string; weights: JevWeights };
const sameWeights = (a: JevWeights, b: JevWeights) => { const ta = JEV_AXES.reduce((t, k) => t + a[k], 0), tb = JEV_AXES.reduce((t, k) => t + b[k], 0); return ta > 0 && tb > 0 && JEV_AXES.every((k) => Math.abs(a[k] / ta - b[k] / tb) < 1e-6); };
// Preserve scoring ratios while distributing rounding remainders so displayed shares total 100%.
const share = (w: JevWeights, axis: JevAxis) => {
  const total = JEV_AXES.reduce((t, k) => t + w[k], 0);
  if (!total) return 0;
  const exact = JEV_AXES.map((k) => 100 * w[k] / total);
  const rounded = exact.map(Math.floor);
  const order = exact.map((value, i) => ({ i, remainder: value - rounded[i] })).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  const left = 100 - rounded.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < left; i++) rounded[order[i].i]++;
  return rounded[JEV_AXES.indexOf(axis)];
};
const ZERO_WEIGHT_MESSAGE = 'At least one axis must remain above zero. Your last valid weights have been kept.';

function JevWeightSliders({ position, weights, setWeights, presets, gatesAlways = false, benchName = 'JevBench', gateSummary = [] }: { position: 'above' | 'below'; weights: JevWeights; setWeights: (w: JevWeights) => void; presets: JevPreset[]; gatesAlways?: boolean; benchName?: string; gateSummary?: GateSummary }) {
  const official = isOfficialWeights(weights);
  // F-199 (pass 36): on a phone the sliders fold into a closed "Adjust weights" disclosure; a reader who set custom
  // weights (?w= on load or a non-official preset) sees them open. Desktops always show the sliders (globals.css).
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { if (!official) setMoreOpen(true); }, [official]);
  // Desktop always shows the sliders without a click (the disclosure is a phone-only fold); the summary
  // is display:none at ≥640 px, so opening it there is invisible and the fold stays phone behaviour.
  useEffect(() => { if (window.matchMedia('(min-width: 640px)').matches) setMoreOpen(true); }, []);
  return <div className={`bh-jev-weights ${position === 'above' ? 'mt-4' : 'mt-4'}`} role="group" aria-label={`Axis weights (${position} the chart)`} data-bh-jev-weights={position}>
    <div className="bh-jev-presetrow flex flex-nowrap items-center gap-x-2 overflow-x-auto sm:flex-wrap sm:gap-y-1.5">
      <span className="shrink-0 text-sm font-semibold">Weights:</span>
      {presets.map((p) => <button key={p.name} type="button" className="bh-jev-preset shrink-0 snap-start" aria-pressed={sameWeights(weights, p.weights)} onClick={() => setWeights(p.weights)} data-bh-jev-preset={p.name}>{p.name}</button>)}
      {/* F-196 (Fable pass 36): the official state is already said by the pressed preset and the badge under the h2; only the custom state needs a label here. */}
      {!official && <span className="bh-jevc-notdefault ml-1 shrink-0">Custom — not the official ranking</span>}
      {!official && <button type="button" className="bh-jev-preset shrink-0" onClick={() => setWeights(OFFICIAL_WEIGHTS)} data-bh-jev-weight-reset>Reset to official weights</button>}
    </div>
    <details className="bh-jev-weights-more mt-2 sm:mt-0" data-bh-jev-weights-more open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold text-accent sm:hidden">Adjust weights ↓</summary>
      <div className="bh-jev-weights-grid mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        {JEV_AXES.map((axis) => <label key={axis} className="block text-[12.5px]">
          <span className="flex justify-between"><span>{AXIS_NAME[axis]}</span><b className="tabular">{share(weights, axis)}%</b></span>
          <input type="range" min={0} max={100} step={5} value={weights[axis]} aria-valuetext={`${share(weights, axis)} percent`}
            onChange={(e) => setWeights({ ...weights, [axis]: Number(e.target.value) })} data-bh-jev-weight={axis} />
        </label>)}
      </div>
    </details>
    {/* CR-256: the gates are a factor outside the sliders; under custom weights the panel names every one that fires. */}
    {position === 'above' && !official && gateSummary.length > 0 && <p className="mt-1.5 text-[12px] leading-snug" data-bh-jev-gates-applied>
      <span className="font-semibold">+ Penalties applied:</span>{' '}
      {gateSummary.map((g, i) => <span key={g.axis} data-bh-jev-gates-applied-axis={g.axis}>{i > 0 ? ' · ' : ''}{AXIS_NAME[g.axis]} gate on {g.count} {g.count === 1 ? 'system' : 'systems'}{g.atZero ? ' (its weight is 0)' : ''}, e.g. {g.example}</span>)}.{' '}
      <span className="bh-muted">An axis below 50 multiplies the score by (axis / 50)²{gatesAlways ? ', also at weight 0' : ''}; gated rows carry a “gate ×…” tag.</span>
    </p>}
    {position === 'below' && <p className="bh-muted mt-1 text-[11.5px] leading-snug">Weights are relative: each axis counts in proportion to its slider. The score stays a weighted harmonic mean with the low-axis gates; {gatesAlways ? 'the gates still apply when an axis sits at 0' : 'an axis at 0 drops out together with its gate'}. Only equal weights give the official {benchName} Score and rank.</p>}
  </div>;
}

type GateSummary = { axis: 'intelligence' | 'speed' | 'cost'; count: number; atZero: boolean; example: string }[];
function summariseGates(rows: JevBoardViewRow[], gates: Map<string, JevGatePenalty>): GateSummary {
  const out: GateSummary = [];
  for (const axis of ['intelligence', 'speed', 'cost'] as const) {
    const hit = rows.filter((r) => gates.get(r.key)?.gates.some((g) => g.axis === axis));
    if (!hit.length) continue;
    // The example is the row the gate moves furthest from where its weighted axes alone would put it (e.g. GPT-6 Luna); a
    // gate of 0 (an axis at 0) only says the row has no measurement there, so a partial gate is the better example.
    const lost = (r: JevBoardViewRow) => (gates.get(r.key)!.ungated ?? 0) - (r.jevbench_score ?? 0);
    const partial = hit.filter((r) => gates.get(r.key)!.factor > 0);
    const worst = (partial.length ? partial : hit).reduce((a, b) => (lost(a) >= lost(b) ? a : b));
    const g = gates.get(worst.key)!;
    out.push({ axis, count: hit.length, atZero: g.gates.some((x) => x.axis === axis && !x.weighted), example: `${shortName(worst.display)} ${one(g.ungated)} → ${one(worst.jevbench_score)}` });
  }
  return out;
}

const weightsFromUrl = (value: string | null): JevWeights | null => {
  const parts = (value ?? '').split(/[-,]/).map(Number);
  if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v) || v < 0 || v > 100) || parts.every((v) => v === 0)) return null;
  return { intelligence: parts[0], calibration: parts[1], speed: parts[2], cost: parts[3] };
};

// ---- The score chart with the View by switch ----

type View = 'overall' | 'intelligence' | 'calibration' | 'speed' | 'cost';
const VIEWS: [View, string][] = [['overall', 'Overall'], ['intelligence', 'Intelligence'], ['calibration', 'Calibration'], ['speed', 'Speed'], ['cost', 'Cost']];
const viewOf = (sort: Sort): View => sort.key === 'intelligence' || sort.key === 'calibration' || sort.key === 'speed' || sort.key === 'cost' ? sort.key : sort.key === 'usd' ? 'cost' : 'overall';
const metricOf = (view: View): BarMetric => (view === 'overall' ? 'score' : view);
const GENERAL_LLM = 'llm-baseline';

export type JevFairness = { leadName: string; topName: string; leadInt: number; topInt: number; leadsOn: string[] } | null;

export function JevScoreChart({ revision, rows: officialRows, newLabel, fairness, approvedNote = null, tieNote = null, capabilityHref, presets = [], compactMobile = false, scoreKind = 'v14', methodLink, benchName = 'JevBench', scoreLabel, costHref = '#jev-costs', systemAnchorPrefix, benchmark = 'jevbench', capabilityLabel = 'Capability ↑', headline = false, pinnedKeys }: { pinnedKeys?: readonly string[]; capabilityLabel?: string; headline?: boolean; revision: string; rows: JevBoardViewRow[]; rankedCount: number; newLabel: string | null; fairness: JevFairness; approvedNote?: string | null; tieNote?: string | null; capabilityHref: string | null; presets?: JevPreset[]; compactMobile?: boolean; scoreKind?: 'v14' | 'v15'; methodLink?: { href: string; label: string }; benchName?: string; scoreLabel?: string; costHref?: string; systemAnchorPrefix?: string; benchmark?: BaseModelBenchmark }) {
  const cleanRows = revision === 'board' && benchmark === 'jevbench' && officialRows.some(row => row.shared_ranks != null);
  // Florian 25 Sep 2026: weight sliders. Equal weights are the official score; any other mix re-scores every row with
  // the same formula and re-sorts by it, clearly marked as not the official ranking.
  // CR-205: scoreKind 'v15' re-scores with the v1.5 composite — its low-axis gates apply even at weight 0.
  const rescore = scoreKind === 'v15' ? jevV15BoardScore : weightedJevScore;
  const changesLink = methodLink ?? { href: '#jev14-changes', label: 'What changed in v1.4 ↓' };
  const [weights, setWeightsState] = useState<JevWeights>(OFFICIAL_WEIGHTS);
  const [weightMessage, setWeightMessage] = useState('');
  const custom = !isOfficialWeights(weights);
  const globalVisibleKeys = useJevV15VisibleKeys(officialRows.map((row) => row.key));
  const globallyVisibleRows = useMemo(() => officialRows.filter((row) => globalVisibleKeys.has(row.key)), [officialRows, globalVisibleKeys]);
  const rows = useMemo(() => custom ? globallyVisibleRows.map((r) => ({ ...r, jevbench_score: rescore(r.axes, weights) })) : globallyVisibleRows, [globallyVisibleRows, weights, custom, rescore]);
  // CR-256: under custom weights each row names the low-axis gates that move it (v1.5: even on an axis at weight 0).
  const gates = useMemo(() => {
    const out = new Map<string, JevGatePenalty>();
    if (!custom) return out;
    for (const r of globallyVisibleRows) { const g = jevGatePenalties(r.axes, weights, { gatesAlways: scoreKind === 'v15' }); if (g.gates.length) out.set(r.key, g); }
    return out;
  }, [globallyVisibleRows, weights, custom, scoreKind]);
  // v1.7.5: preliminary/pending API rows never move the heat scale or the gate example of the measured rows.
  const measured = useMemo(() => rows.filter((r) => r.listing !== 'preliminary' && r.listing !== 'pending'), [rows]);
  const gateSummary = useMemo(() => summariseGates(measured, gates), [measured, gates]);
  const heat = useMemo(() => heatScales(measured), [measured]);
  const official = useMemo(() => new Map(globallyVisibleRows.map((r, i) => [r.key, i])), [globallyVisibleRows]);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const { sort, setSort, toggle } = useSort(OFFICIAL);
  const view = viewOf(sort);
  const metric = metricOf(view);
  // CR-153 (Florian 25 Sep 2026): the Intelligence view ranks the Jev-class field; general-purpose LLMs (GPT-6 Luna,
  // DeepSeek and the other instruction-model baselines) reach Intelligence 93–97 and are hidden there unless asked for.
  const [hideLlms, setHideLlms] = useState(true);
  const llmCount = useMemo(() => rows.filter((r) => r.class === GENERAL_LLM).length, [rows]);
  const hidingLlms = view === 'intelligence' && hideLlms && llmCount > 0;
  const shown = useMemo(() => sortRows(applyFilters(rows, filters), sort, official, cleanRows).filter((r) => !hidingLlms || r.class !== GENERAL_LLM), [rows, filters, sort, official, hidingLlms, cleanRows]);
  const unranked = rows.filter((r) => !r.ranked).length;
  const visibleRankedCount = globallyVisibleRows.filter((row) => row.ranked).length;
  const types = jevLegendTypes(rows.map((r) => jevRowArch(r)));

  const setWeights = (next: JevWeights) => {
    if (JEV_AXES.every((axis) => next[axis] === 0)) {
      setWeightMessage(ZERO_WEIGHT_MESSAGE);
      return;
    }
    setWeightMessage('');
    const nextCustom = !isOfficialWeights(next);
    setWeightsState(next);
    if (nextCustom && sort.key === 'rank') setSort({ key: 'score', dir: 'desc' });
    if (!nextCustom && sort.key === 'score' && sort.dir === 'desc') setSort(OFFICIAL);
    const url = new URL(window.location.href);
    if (nextCustom) url.searchParams.set('w', JEV_AXES.map((a) => next[a]).join('-')); else url.searchParams.delete('w');
    window.history.replaceState(window.history.state, '', url.toString());
    window.dispatchEvent(new CustomEvent('jevbench-weights-change', { detail: { weights: next } }));
  };
  // ?view=intelligence opens that view, so a reader can share it; ?w=40-20-20-20 restores custom weights.
  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      const wanted = params.get('view');
      const w = weightsFromUrl(params.get('w')) ?? OFFICIAL_WEIGHTS;
      setWeightsState(w);
      setWeightMessage('');
      setSort(wanted && VIEWS.some(([v]) => v === wanted) && wanted !== 'overall'
        ? { key: wanted as SortKey, dir: 'desc' } : isOfficialWeights(w) ? OFFICIAL : { key: 'score', dir: 'desc' });
      window.dispatchEvent(new CustomEvent('jevbench-weights-change', { detail: { weights: w } }));
    };
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [setSort]);
  const choose = (next: View) => {
    setSort(next === 'overall' ? (custom ? { key: 'score', dir: 'desc' } : OFFICIAL) : { key: next, dir: 'desc' });
    const url = new URL(window.location.href);
    if (next === 'overall') url.searchParams.delete('view'); else url.searchParams.set('view', next);
    window.history.replaceState(window.history.state, '', url.toString());
  };

  // v1.7.1 (Florian 6 Oct 2026): rows keep a one-line base-model label; long provenance notes are numbered footnotes
  // below, numbered in the order the rows are shown (filters, sort and the API toggle renumber them).
  const baseNotes = useMemo(() => baseModelFootnotes(benchmark, shown.map((r) => r.key)), [benchmark, shown]);
  const baseNames = useMemo(() => new Map(rows.map((r) => [r.key, shortName(r.display)])), [rows]);
  // Open board: the unranked reference rows (Jev 1.13.0 and Jev 1.14.0) never fall behind the fold and do not count toward its row limit.
  const { head: top, rest } = jevFoldWithPinned(shown, CHART_TOP, (r) => !r.ranked && Boolean(pinnedKeys?.includes(r.key)));
  // Two configurations can share a short name (GPT-6 Luna and its low-effort setting); those rows keep the full name.
  const collide = useMemo(() => { const seen = new Map<string, number>(); for (const r of rows) seen.set(shortName(r.display), (seen.get(shortName(r.display)) ?? 0) + 1); return seen; }, [rows]);
  // F-223 (Fable pass 42): one ranking, one figure. The official score's 95% interval is drawn here — on the official
  // weights and the Overall view only, because the published interval belongs to the official score, not to a re-scored one.
  const officialOverall = !custom && view === 'overall';
  const showViewRank = !officialOverall || sort.key !== 'rank' || sort.dir !== 'asc';
  const positions = displayRanks(shown, row => row.jevbench_score, 'A', revision);
  const viewRanks = new Map(shown.map((row, index) => [row.key, index + 1]));
  const bar = (row: JevBoardViewRow) => <JevScoreBar key={row.key} row={row} cleanRows={cleanRows} displayRank={showViewRank ? undefined : positions.ranks.get(row.key)} viewRank={showViewRank ? viewRanks.get(row.key) : undefined} metric={metric} heat={heat} isNew={row.isNew} name={(collide.get(shortName(row.display)) ?? 0) > 1 ? row.display : undefined} ci={officialOverall ? row.ci ?? null : null} alternative={jevBoardAlternative(row, rows, weights, rescore)} benchmark={benchmark} pageHref={systemAnchorPrefix ? `${systemAnchorPrefix}${row.key}` : undefined} gate={gates.get(row.key) ?? null} baseNote={baseNotes.index.get(row.key)} />;
  const status = `${shown.length} of ${rows.length} systems, sorted by ${SORT_LABEL[sort.key]}, ${dirWords(sort)}.`;

  return <figure className="bh-panel mt-6 p-4 sm:p-5" data-bh-jev14-chart data-bh-jev14-view={view} data-bh-jev14-compact={compactMobile ? '1' : undefined} aria-labelledby="jev14-chart-title">
    {/* F-193 (main, 25 Sep): on the live board a phone hides the chart eyebrow and tightens spacing. */}
    <p className="bh-eyebrow" data-bh-jev14-chart-eyebrow>{benchName} {revision}{headline && ' · headline'}</p>
    <h2 id="jev14-chart-title" className="mt-1 text-xl font-bold leading-snug sm:text-2xl">{scoreLabel ?? `${benchName} Composite Score`}: {visibleRankedCount} ranked systems</h2>
    <p className="bh-muted mt-1 text-sm">{custom ? <span className="bh-jevc-notdefault mr-2">Custom weights</span> : <span className="bh-jevc-official mr-2">Official</span>}· four axes 0–100, {custom ? 'your weights' : 'equal-weight'} harmonic mean · <a href={changesLink.href} className="text-accent underline">{changesLink.label}</a></p>
    <JevWeightSliders position="above" weights={weights} setWeights={setWeights} presets={presets} gatesAlways={scoreKind === 'v15'} benchName={benchName} gateSummary={gateSummary} />
    <p role="status" aria-live="polite" className="mt-1 text-sm" data-bh-jev-weight-status>{weightMessage}</p>

    <div className="bh-jev-viewby mt-4" data-bh-jev-viewby>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5" role="group" aria-label="View the field by">
        <span className="text-sm font-semibold">View by:</span>
        {VIEWS.map(([v, label]) => <button key={v} type="button" className="bh-viewby-btn" aria-pressed={view === v} onClick={() => choose(v)} data-bh-jev-view={v} {...(v === 'intelligence' ? { 'data-bh-jev14-sort-intelligence': '' } : {})}>{label}</button>)}
        {capabilityHref && <a className="bh-viewby-btn is-jump" href={capabilityHref} data-bh-jev-view="capability" title="Jump to the Capability ranking">{capabilityLabel}</a>}
      </div>
      {/* CR-152 put the release's approved top-five sentence (artifact.top_five_note) above the chart; CR-151 shows it
          verbatim beside the switch it points to. The computed sentence is the fallback for releases without one. */}
      {approvedNote ? <p className="mt-2 text-[13px] leading-snug" data-bh-jev14-top-five-note>
        {approvedNote}{' '}
        {/* F-199 (pass 36): one control per sort — the inline intelligence sort button went; the
            Intelligence View-by pill carries data-bh-jev14-sort-intelligence instead. The restore button stays. */}
        {view === 'intelligence' && <button type="button" className="bh-inline-btn whitespace-nowrap font-semibold text-accent underline" onClick={() => { choose('overall'); if (custom) setWeights(OFFICIAL_WEIGHTS); setSort(OFFICIAL); }} data-bh-jev14-sort-official>Back to the official order</button>}
      </p> : fairness ? <p className="bh-muted mt-2 text-[13px] leading-snug" data-bh-jev-fairness>
        Among the top five, <b className="text-[color:var(--text)]">{fairness.topName}</b> is still the strongest reasoner (Intelligence {one(fairness.topInt)} vs {one(fairness.leadInt)}){fairness.leadsOn.length > 0 ? <>; <b className="text-[color:var(--text)]">{fairness.leadName}</b> leads on {joinWords(fairness.leadsOn)}</> : null}. JevBench weighs Intelligence, Calibration, Speed and Cost equally —{' '}
        <button type="button" className="bh-inline-btn text-accent underline" onClick={() => choose('intelligence')} data-bh-jev-fairness-sort>view by Intelligence</button> for raw reasoning.
      </p> : null}
      {/* F-223: the two facts the folded official order used to hold alone — what the whiskers are, and how many
          adjacent pairs are statistical ties — sit under the leader sentence of the figure everyone reads. */}
      {tieNote && officialOverall && <p className="bh-muted mt-1 text-xs leading-snug" data-bh-jev14-ties>{tieNote}</p>}
      {!approvedNote && !fairness && <p className="bh-muted mt-2 text-[13px] leading-snug" data-bh-jev-viewby-hint>The official order weighs Intelligence, Calibration, Speed and Cost equally. Each button re-sorts the same systems by one axis<span className="hidden sm:inline">, and the column headings sort too</span>.</p>}
      {view !== 'overall' && <p className="mt-2 text-[13px]" data-bh-jev-view-note><span className="bh-jevc-notdefault">Not the official order</span> <span className="bh-muted">Bars show {METRIC_LABEL[metric]} (0–100). The bold number stays the {custom ? 'custom composite' : benchName} Score. Row numbers follow this view; official ranks are labelled beside each system.</span></p>}
      {view === 'intelligence' && llmCount > 0 && <p className="mt-2 text-[13px]" data-bh-jev-llm-toggle-row>
        <label className="bh-jev-filter-check inline-flex min-h-[32px] cursor-pointer items-center gap-2 py-1 pr-1 font-semibold"><input type="checkbox" className="h-5 w-5" checked={hideLlms} onChange={(e) => setHideLlms(e.target.checked)} data-bh-jev-hide-llms /> Hide general-purpose LLMs</label>{' '}
        <span className="bh-muted" data-bh-jev-llm-toggle-note>{hideLlms ? `Hides the ${llmCount} general-purpose LLM baselines (e.g. GPT-6 Luna, DeepSeek); the bars below leave them out.` : `Showing the ${llmCount} general-purpose LLM baselines (e.g. GPT-6 Luna, DeepSeek) too.`}</span>
      </p>}
    </div>

    <FilterBar rows={rows} filters={filters} setFilters={setFilters} shown={shown.length} newLabel={newLabel} idPrefix="chart" />
    <p className="bh-muted mt-2 text-[11.5px] leading-snug"><HeatLegend /></p>

    <div className="mt-3 hidden grid-cols-[1.6rem_14rem_minmax(0,1fr)_3.2rem_21rem] items-end gap-x-2 text-[11px] sm:grid" role="group" aria-label="Sort the chart" data-bh-jev14-chart-sort>
      <SortButton k="rank" label="#" sort={sort} toggle={toggle} className="justify-end" title="Sort by official rank; row numbers follow the current view" />
      <SortButton k="name" label="System" sort={sort} toggle={toggle} className="justify-end" />
      <span />
      <SortButton k="score" label="Score" sort={sort} toggle={toggle} className="justify-end" />
      <span className="grid grid-cols-[1fr_1fr_1fr_1fr_2.1fr] gap-x-1 text-right font-mono">
        <SortButton k="intelligence" label="Intel." sort={sort} toggle={toggle} className="justify-end" />
        <SortButton k="calibration" label="Calib." sort={sort} toggle={toggle} className="justify-end" />
        <SortButton k="speed" label="Speed" sort={sort} toggle={toggle} className="justify-end" />
        <SortButton k="cost" label="Cost" sort={sort} toggle={toggle} className="justify-end" />
        <SortButton k="usd" label="$/1k decisions" sort={sort} toggle={toggle} className="justify-end" title="Sort by US dollars per 1,000 decisions" />
      </span>
    </div>
    <p className="sr-only" aria-live="polite" data-bh-jev-sort-status>{status}</p>
    {shown.length === 0 && <p className="bh-muted mt-3 text-sm" data-bh-jev-filter-empty>No system matches these filters.</p>}
    <ol className="mt-2 space-y-2.5 sm:mt-1" data-bh-jev14-bars>{top.map(bar)}</ol>
    {rest.length > 0 && <details className="mt-2.5" data-bh-jev14-bars-more>
      <summary className="cursor-pointer text-sm font-semibold text-accent">{isFiltered(filters) || hidingLlms ? `Show all ${shown.length} matching systems` : `Show all ${rows.length} systems (${rest.filter((r) => r.ranked).length} more ranked${rest.some((r) => !r.ranked) ? `, ${rest.filter((r) => !r.ranked).length} more not ranked` : ''})`}</summary>
      <ol className="mt-2.5 space-y-2.5">{rest.map(bar)}</ol>
    </details>}
    <BaseModelFootnotes benchmark={benchmark} notes={baseNotes.notes} names={baseNames} />
    <div className="mt-2 hidden grid-cols-[1.6rem_14rem_minmax(0,1fr)_3.2rem_21rem] gap-x-2 text-[11px] sm:grid" aria-hidden="true">
      <span /><span /><span className="bh-muted flex justify-between tabular"><span>0</span><span>20</span><span>40</span><span>60</span><span>80</span><span>100</span></span>
    </div>
    <JevWeightSliders position="below" weights={weights} setWeights={setWeights} presets={presets} gatesAlways={scoreKind === 'v15'} benchName={benchName} />
    <p className="mt-3 text-center text-[13px] sm:text-sm" data-bh-jev14-formula>
      {custom
        ? <>Score = 1 / (w<sub>I</sub>/I + w<sub>C</sub>/C + w<sub>S</sub>/S + w<sub>K</sub>/K) with w = {JEV_AXES.map((a) => `${share(weights, a)}%`).join(' / ')} <span className="bh-muted">(× (axis / 50)² for {scoreKind === 'v15' ? 'Intelligence, Speed or Cost below 50 — the gates also apply at weight 0, so “Intelligence only” follows the Intelligence column except for gated rows' : 'a weighted Intelligence, Speed or Cost below 50'}). Percentages are rounded; row numbers follow this view and official ranks are labelled separately.</span></>
        : <>Score = 4 / (1/I + 1/C + 1/S + 1/K) <span className="bh-muted">(each 0–100; × (axis / 50)² for Intelligence, Speed or Cost below 50)</span></>}
    </p>
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12px]" aria-label="Legend" data-bh-jev14-legend>
      {types.map((t) => <li key={t} style={typeVar(t)} data-bh-jev14-class={t} data-bh-jev14-class-labelled={JEV_TYPE_LABEL[t] ? '1' : '0'}><span className="bh-jevc-swatch mr-1.5" />{JEV_TYPE_LABEL[t]} ({rows.filter((r) => jevRowArch(r) === t).length})</li>)}
      {rows.some((r) => r.alt) && <li><span className="bh-jev-alt-bar mr-1.5 inline-block h-[6px] w-4" style={typeVar(jevRowArch(rows.find((r) => r.alt)!))} />Striped bar = same system under the labelled alternative price assumption</li>}
      {cleanRows ? <li>{DISPLAY_RANK_NOTE}</li> : unranked > 0 && <li><span className="bh-jevc-swatch is-partial mr-1.5" />Shown, not ranked</li>}
    </ul>
    <figcaption className="bh-muted mt-3 text-[11.5px] leading-snug">I, C, S, K = Intelligence, Calibration, Speed, Cost; the est. pill = <a href={costHref} className="text-accent underline">estimated cost</a>; ann. = announced price; API = the operator&apos;s endpoint saw held-out benchmark inputs, without answers{newLabel ? <>; new = first listed in {newLabel}</> : null}; $/1k decisions = US dollars per 1,000 decisions (not heat-shaded). <span className="hidden sm:inline">Click a column heading to sort. </span>Names link to each project.</figcaption>
  </figure>;
}

const joinWords = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

// ---- The axes table ----

function NoteMarker({ row, note }: { row: JevBoardViewRow; note: string }) {
  return <details className="bh-jev14-note" data-bh-jev14-note={row.key}>
    <summary title={note} aria-label={`Note on ${shortName(row.display)}`}>†</summary>
    <span className="bh-jev14-note-body" role="note">{withFieldNames(note)}</span>
  </details>;
}

function SystemName({ row, benchmark = 'jevbench' }: { row: JevBoardViewRow; benchmark?: BaseModelBenchmark }) {
  const name = shortName(row.display);
  const rawVariant = row.display.startsWith(name) ? row.display.slice(name.length).replace(/^[ ,]*\(?|\)$/g, '') : '';
  const variant = rawVariant && !row.author.includes(rawVariant) ? rawVariant : '';
  const page = benchmark === 'imagejevbench' ? imageJevSystemPath(row.key) : jevSystemPath(row.canonical_system_key ?? row.key);
  const source = benchmark === 'imagejevbench' ? imageJevSourceUrl(row.key, row.repo) : jevSourceUrl(row.canonical_system_key ?? row.key, row.repo);
  // Florian 25 Sep 2026: the name opens the model's best source; the system page stays one click away ("details").
  const href = source ?? page;
  const NameLink = ({ children }: { children: ReactNode }) => source
    ? <a href={source!} target="_blank" rel="noopener noreferrer" title={row.display} data-bh-jev-source={row.key}>{children}</a>
    : <Link href={page} title={row.display}>{children}</Link>;
  const cut = name.lastIndexOf(' ');
  // The † stays outside the link but shares a no-wrap box with the final word.
  return <div>
    <span className="font-semibold" title={row.display}>
      {cut > 0 && <NameLink>{name.slice(0, cut + 1)}</NameLink>}
      <span className="whitespace-nowrap">
        <NameLink>{cut > 0 ? name.slice(cut + 1) : name}</NameLink>
        {row.note && <NoteMarker row={row} note={row.note} />}
      </span>
    </span>
    <JevEpochConversionTag row={row} />
    {row.priority_run === true && <span className="bh-thin-tag ml-2 align-middle" data-bh-jev14-priority-run={row.key}>priority run</span>}
    {row.api_flag && <span className="bh-thin-tag bh-flag-tag ml-2 align-middle" data-bh-jev14-api-flag={row.key} title={row.api_exposure_note ?? apiExplanation} aria-label={apiExplanation}>API</span>}
    <JevDrawTag tag={(row as unknown as { draw_tag?: JevDrawTagData | null }).draw_tag} rowKey={row.key} />
    <JevMethodTag row={row} />
    {row.isNew && <span className="bh-new-tag ml-2 align-middle" data-bh-jev14-new={row.key}>new</span>}
    <span className="bh-muted block text-[11px] leading-tight">by {row.author}{variant ? ` · ${variant}` : ''}{href !== page && <> · <Link href={page} className="underline decoration-[rgb(var(--line))] underline-offset-2 hover:text-accent" data-bh-jev-details={row.key}>details</Link></>}</span>
    {/* CR-254 (2026-10-01): the cited base-model overlay, presentation only; every row keeps it, ranked or not. */}
    <JevArchitectureBadge row={row} benchmark={benchmark} />
    <BaseModelDisplay benchmark={benchmark} systemKey={row.canonical_system_key ?? row.key} className="block text-[11px] leading-tight" />
  </div>;
}

// CR-176.5: cost in this table is not heat-shaded, and est./ann. sit as pills left of a right-aligned tabular number.
function CostValue({ row }: { row: JevBoardViewRow }) {
  const value = dollars(row.cost?.usd_per_1000);
  const kind = row.cost?.kind;
  return <span title={row.cost?.basis} className="tabular whitespace-nowrap" data-bh-jev14-cost-cell>
    {kind === 'estimate' && <span className="bh-thin-tag bh-est-tag mr-1 align-middle" data-bh-jev14-est={row.key}>est.</span>}
    {kind === 'announced' && <span className="bh-thin-tag mr-1 align-middle" data-bh-jev14-ann={row.key}>ann.</span>}
    {value}
  </span>;
}

function HeatTd({ heat, column, row, children, className = '' }: { heat: HeatScales; column: HeatColumn; row: JevBoardViewRow; children: ReactNode; className?: string }) {
  const level = heatLevel(heat, column, row);
  return <td className={`tabular ${level == null ? '' : 'bh-heat'} ${className}`} style={heatStyle(level)}>{children}</td>;
}

// v1.7.5: preliminary public-set rows and pending rows on the API board carry their own label.
export const partialLabel = (listing: string, preliminary?: Parameters<typeof jevPartialLabel>[1]) => listing === JEV_REMEASURE_PENDING ? JEV_REMEASURE_PENDING_LABEL : jevPartialLabel(listing, preliminary);

const endpointLabel = (kind: string | undefined) => kind === 'api' ? 'API' : kind === 'gpu' ? 'RunPod GPU' : kind === 'demo' ? 'author demo' : kind === 'cpu' ? 'CPU' : kind ?? '—';

function Row({ row, heat, benchmark = 'jevbench', showLimit = false }: { row: JevBoardViewRow; heat: HeatScales; benchmark?: BaseModelBenchmark; showLimit?: boolean }) {
  const pending = isRemeasurePending(row);
  return <tr id={`jev14-row-${row.key}`} data-bh-jev14-row={row.key} data-bh-jev14-ranked={row.ranked ? '1' : '0'} className={row.ranked ? '' : 'bh-jev11-partial'}>
    <td className="bh-muted tabular">{row.rank ?? '—'}</td>
    <th scope="row" className="bh-jev-sticky text-left font-normal"><SystemName row={row} benchmark={benchmark} />
      {!row.ranked && <span className="bh-thin-tag bh-partial-tag mt-1 inline-block" title={row.not_ranked_because ?? undefined} data-bh-jev14-partial={row.key}>{partialLabel(row.listing, row.preliminary)}</span>}
    </th>
    <HeatTd heat={heat} column="score" row={row}><b className="text-lg" data-bh-jev14-score title={pending ? undefined : jevPreviousTitle(row) ?? undefined}>{one(row.jevbench_score)}</b>{pending && <span className="bh-muted block text-xs" data-bh-jev-v16-value={row.key}>v1.6</span>}</HeatTd>
    <HeatTd heat={heat} column="intelligence" row={row}>{one(row.axes?.intelligence)}</HeatTd>
    <HeatTd heat={heat} column="calibration" row={row}>{one(row.axes?.calibration)}</HeatTd>
    <HeatTd heat={heat} column="speed" row={row}>{one(row.axes?.speed)}</HeatTd>
    <HeatTd heat={heat} column="cost" row={row}>{one(row.axes?.cost)}</HeatTd>
    <HeatTd heat={heat} column="public" row={row}>{percent(row.public_accuracy)}</HeatTd>
    <HeatTd heat={heat} column="sealed" row={row}>{percent(row.sealed_accuracy)}</HeatTd>
    <td className="tabular whitespace-nowrap">{percentagePoints(row.public_minus_sealed_gap_pp)}</td>
    {/* CR-176.5: no green heat on the $/1k column. */}
    <td className="tabular whitespace-nowrap text-right" data-bh-jev14-usd><CostValue row={row} /></td>
    <HeatTd heat={heat} column="latency" row={row} className="whitespace-nowrap">{jevLatencyView(row.speed).adjusted ? <JevLatencyValue speed={row.speed} kind={row.endpoint_kind} /> : <span title={row.speed?.adjustment ?? undefined}>{seconds(row.speed?.p50_s_raw)}</span>}</HeatTd>
    {showLimit && <td className="tabular" data-bh-jev-limit-td><JevDecisionLimitCell row={row} /></td>}
    <td className="text-[12px]" title={row.endpoint_condition}>{endpointLabel(row.endpoint_kind)}</td>
  </tr>;
}

function Th({ k, sort, toggle, children, sticky = false }: { k: SortKey; sort: Sort; toggle: (k: SortKey) => void; children: ReactNode; sticky?: boolean }) {
  const active = sort.key === k;
  return <th scope="col" className={sticky ? 'bh-jev-sticky' : undefined} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
    <SortButton k={k} label={children} sort={sort} toggle={toggle} className="text-left" />
  </th>;
}

export function JevAxesTable({ rows, publicDecisions, sealedDecisions, newLabel, benchmark = 'jevbench' }: { rows: JevBoardViewRow[]; publicDecisions: number; sealedDecisions: number; newLabel: string | null; benchmark?: BaseModelBenchmark }) {
  const heat = useMemo(() => heatScales(rows), [rows]);
  const official = useMemo(() => new Map(rows.map((r, i) => [r.key, i])), [rows]);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const { sort, toggle } = useSort(OFFICIAL);
  const shown = useMemo(() => sortRows(applyFilters(rows, filters), sort, official), [rows, filters, sort, official]);
  const captionId = useId();
  // v1.7.0: the p95 / over-10 s column exists only on a board whose rows carry the 10 s rule or wait for a re-measure.
  const showLimit = useMemo(() => rows.some((r) => r.decision_limit || isRemeasurePending(r)), [rows]);
  return <>
    <FilterBar rows={rows} filters={filters} setFilters={setFilters} shown={shown.length} newLabel={newLabel} idPrefix="table" />
    <p className="bh-muted mt-2 text-xs"><HeatLegend latency /> Badges: <span className="bh-thin-tag bh-flag-tag">API</span> sealed text went to the operator&apos;s endpoint · <span className="bh-thin-tag bh-est-tag">est.</span> estimated price · <span className="bh-thin-tag">ann.</span> announced price not yet bookable · <span className="bh-thin-tag bh-partial-tag">not ranked</span> partial run or honorable mention{newLabel ? <> · <span className="bh-new-tag">new</span> first listed in {newLabel}</> : null}.</p>
    <JevLatencyLegend className="bh-muted mt-1 text-xs" />
    {showLimit && <p className="bh-muted mt-1 text-xs" data-bh-jev-limit-legend><JevMethodTag row={{ method: 'v1.7' }} className="mr-1 align-middle" /> Method v1.7: a decision over 10 s counts as a wrong answer and zero calibration for that item. The p95 and the count use the measured time. {JEV_LIMIT_RAW_NOTE} Hover a score for the v1.6 value; rows marked <JevMethodTag row={{ listing: JEV_REMEASURE_PENDING }} className="mx-1 align-middle" /> show v1.6 values and are not ranked.</p>}
    <div className="bh-table-wrap mt-3">
      <table className="bh-table bh-jev-table" data-bh-jev14-table aria-describedby={captionId}>
        <thead><tr>
          <Th k="rank" sort={sort} toggle={toggle}>#</Th><Th k="name" sort={sort} toggle={toggle} sticky>System</Th><Th k="score" sort={sort} toggle={toggle}>JevBench Score</Th>
          <Th k="intelligence" sort={sort} toggle={toggle}>Intelligence</Th><Th k="calibration" sort={sort} toggle={toggle}>Calibration</Th><Th k="speed" sort={sort} toggle={toggle}>Speed</Th><Th k="cost" sort={sort} toggle={toggle}>Cost axis</Th>
          <Th k="public" sort={sort} toggle={toggle}><>Public accuracy<br /><span className="bh-muted text-[11px]">n = {publicDecisions}</span></></Th>
          <Th k="sealed" sort={sort} toggle={toggle}><>Sealed accuracy<br /><span className="bh-muted text-[11px]">n = {sealedDecisions}</span></></Th>
          <Th k="gap" sort={sort} toggle={toggle}>Public − sealed gap</Th><Th k="usd" sort={sort} toggle={toggle}>$/1k decisions</Th><Th k="latency" sort={sort} toggle={toggle}>p50 latency</Th>{showLimit && <Th k="over10" sort={sort} toggle={toggle}><>p95 (measured)<br /><span className="bh-muted text-[11px]">decisions over 10 s</span></></Th>}<Th k="endpoint" sort={sort} toggle={toggle}>Endpoint</Th>
        </tr></thead>
        <tbody>{shown.map((row) => <Row key={row.key} row={row} heat={heat} benchmark={benchmark} showLimit={showLimit} />)}</tbody>
      </table>
      {shown.length === 0 && <p className="bh-muted p-4 text-sm">No system matches these filters.</p>}
    </div>
    <p id={captionId} className="sr-only" aria-live="polite">{`${shown.length} of ${rows.length} systems, sorted by ${SORT_LABEL[sort.key]}, ${dirWords(sort)}.`}</p>
  </>;
}

type JevDrawTagData = { release: string; measured_on: string; label: string; ci_basis?: string };
/** Florian 10 Oct 2026 (merged board): a row measured on a fresh draw after v1.6.1 names its draw and date. */
function JevDrawTag({ tag, rowKey, className = 'ml-2 align-middle' }: { tag?: JevDrawTagData | null; rowKey: string; className?: string }) {
  if (!tag) return null;
  return <span className={`bh-thin-tag ${className}`} data-bh-jev-draw-tag={rowKey}
    title={`Measured on the ${tag.label} (${tag.release}), ${tag.measured_on}; put on the v1.6.1 scale by the draw's anchor offset (see How it works).${tag.ci_basis ? ` Its confidence intervals were ${tag.ci_basis}.` : ''}`}>{tag.release} draw</span>;
}
