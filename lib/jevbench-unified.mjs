import { V180_COST_SPEC } from './jevbench-v180-release.mjs';
import { withMeasurementDisplay } from './jevbench-measurement-display.mjs';
import { rescoreJevAxes } from './jevbench-cohort-merge.mjs';
import { JEV_V16_CLASS_OPTIONS, jevClassRows } from './jevbench-jev-class.mjs';
import { readJevbenchV18210ForBoard } from './jevbench-v18210-release.mjs';
import { readJevbenchV18209ForBoard } from './jevbench-v18209-release.mjs';
import { readJevbenchV18208ForBoard } from './jevbench-v18208-release.mjs';
import { readJevbenchV18207ForBoard } from './jevbench-v18207-release.mjs';
import { readJevbenchV18206ForBoard } from './jevbench-v18206-release.mjs';
import { readJevbenchV18205ForBoard } from './jevbench-v18205-release.mjs';
import { readJevbenchV18204ForBoard } from './jevbench-v18204-release.mjs';
import { readJevbenchV18203ForBoard } from './jevbench-v18203-release.mjs';
import { readJevbenchV18202ForBoard } from './jevbench-v18202-release.mjs';
import { readJevbenchV18201ForBoard } from './jevbench-v18201-release.mjs';
import { readJevbenchV18200ForBoard } from './jevbench-v18200-release.mjs';
import { readJevbenchV18199ForBoard } from './jevbench-v18199-release.mjs';
import { readJevbenchV18198ForBoard } from './jevbench-v18198-release.mjs';
import { readJevbenchV18197ForBoard } from './jevbench-v18197-release.mjs';
import { readJevbenchV18196ForBoard } from './jevbench-v18196-release.mjs';
import { readJevbenchV18195ForBoard } from './jevbench-v18195-release.mjs';
import { readJevbenchV18194ForBoard } from './jevbench-v18194-release.mjs';
import { readJevbenchV18193ForBoard } from './jevbench-v18193-release.mjs';
import { readJevbenchV18192ForBoard } from './jevbench-v18192-release.mjs';
import { readJevbenchV18191ForBoard } from './jevbench-v18191-release.mjs';
import { readJevbenchV18190ForBoard } from './jevbench-v18190-release.mjs';
import { readJevbenchV18189ForBoard } from './jevbench-v18189-release.mjs';
import { readJevbenchV18188ForBoard } from './jevbench-v18188-release.mjs';
import { readJevbenchV18187ForBoard } from './jevbench-v18187-release.mjs';
import { readJevbenchV18186ForBoard } from './jevbench-v18186-release.mjs';
import { readJevbenchV18185ForBoard } from './jevbench-v18185-release.mjs';
import { readJevbenchV18184ForBoard } from './jevbench-v18184-release.mjs';
import { readJevbenchV18183ForBoard } from './jevbench-v18183-release.mjs';
import { readJevbenchV18182ForBoard } from './jevbench-v18182-release.mjs';
import { readJevbenchV18181ForBoard } from './jevbench-v18181-release.mjs';
import { readJevbenchV18180ForBoard } from './jevbench-v18180-release.mjs';
import { readJevbenchV18179ForBoard } from './jevbench-v18179-release.mjs';
import { readJevbenchV18178ForBoard } from './jevbench-v18178-release.mjs';
import { readJevbenchV18177ForBoard } from './jevbench-v18177-release.mjs';
import { readJevbenchV18176ForBoard } from './jevbench-v18176-release.mjs';
import { readJevbenchV18175ForBoard } from './jevbench-v18175-release.mjs';
import { readJevbenchV18174ForBoard } from './jevbench-v18174-release.mjs';
import { readJevbenchV18173ForBoard } from './jevbench-v18173-release.mjs';
import { readJevbenchV18172ForBoard } from './jevbench-v18172-release.mjs';
import { readJevbenchV18171ForBoard } from './jevbench-v18171-release.mjs';
import { readJevbenchV18170ForBoard } from './jevbench-v18170-release.mjs';
import { readJevbenchV18169ForBoard } from './jevbench-v18169-release.mjs';
import { readJevbenchV18168ForBoard } from './jevbench-v18168-release.mjs';
import { readJevbenchV18167ForBoard } from './jevbench-v18167-release.mjs';
import { readJevbenchV18166ForBoard } from './jevbench-v18166-release.mjs';
import { readJevbenchV18165ForBoard } from './jevbench-v18165-release.mjs';
import { readJevbenchV18164ForBoard } from './jevbench-v18164-release.mjs';
import { readJevbenchV18163ForBoard } from './jevbench-v18163-release.mjs';
import { readJevbenchV18162ForBoard } from './jevbench-v18162-release.mjs';
import { readJevbenchV18161ForBoard } from './jevbench-v18161-release.mjs';
import { readJevbenchV18160ForBoard } from './jevbench-v18160-release.mjs';
import { readJevbenchV18159ForBoard } from './jevbench-v18159-release.mjs';
import { readJevbenchV18158ForBoard } from './jevbench-v18158-release.mjs';
import { readJevbenchV18157ForBoard } from './jevbench-v18157-release.mjs';
import { readJevbenchV18156ForBoard } from './jevbench-v18156-release.mjs';
import { readJevbenchV18155ForBoard } from './jevbench-v18155-release.mjs';
import { readJevbenchV18154ForBoard } from './jevbench-v18154-release.mjs';
import { readJevbenchV18153ForBoard } from './jevbench-v18153-release.mjs';
import { readJevbenchV18152ForBoard } from './jevbench-v18152-release.mjs';
import { readJevbenchV18151ForBoard } from './jevbench-v18151-release.mjs';
import { readJevbenchV18150ForBoard } from './jevbench-v18150-release.mjs';
import { readJevbenchV18149ForBoard } from './jevbench-v18149-release.mjs';
import { readJevbenchV18148ForBoard } from './jevbench-v18148-release.mjs';
import { readJevbenchV18147ForBoard } from './jevbench-v18147-release.mjs';
import { readJevbenchV18146ForBoard } from './jevbench-v18146-release.mjs';
import { readJevbenchV18145ForBoard } from './jevbench-v18145-release.mjs';
import { readJevbenchV18144ForBoard } from './jevbench-v18144-release.mjs';
import { readJevbenchV18143ForBoard } from './jevbench-v18143-release.mjs';
import { readJevbenchV18142ForBoard } from './jevbench-v18142-release.mjs';
import { readJevbenchV18141ForBoard } from './jevbench-v18141-release.mjs';
import { readJevbenchV18140ForBoard } from './jevbench-v18140-release.mjs';
import { readJevbenchV18139ForBoard } from './jevbench-v18139-release.mjs';
import { readJevbenchV18138ForBoard } from './jevbench-v18138-release.mjs';
import { readJevbenchV18137ForBoard } from './jevbench-v18137-release.mjs';
import { readJevbenchV18136ForBoard } from './jevbench-v18136-release.mjs';
import { readJevbenchV18135ForBoard } from './jevbench-v18135-release.mjs';
import { readJevbenchV18134ForBoard } from './jevbench-v18134-release.mjs';
import { readJevbenchV18133ForBoard } from './jevbench-v18133-release.mjs';
import { readJevbenchV18132ForBoard } from './jevbench-v18132-release.mjs';
import { readJevbenchV18131ForBoard } from './jevbench-v18131-release.mjs';
import { readJevbenchV18130ForBoard } from './jevbench-v18130-release.mjs';
import { readJevbenchV18129ForBoard } from './jevbench-v18129-release.mjs';
import { readJevbenchV18128ForBoard } from './jevbench-v18128-release.mjs';
import { readJevbenchV18127ForBoard } from './jevbench-v18127-release.mjs';
import { readJevbenchV18126ForBoard } from './jevbench-v18126-release.mjs';
import { readJevbenchV18125ForBoard } from './jevbench-v18125-release.mjs';
import { readJevbenchV18124ForBoard } from './jevbench-v18124-release.mjs';
import { readJevbenchV18123ForBoard } from './jevbench-v18123-release.mjs';
import { readJevbenchV18122ForBoard } from './jevbench-v18122-release.mjs';
import { readJevbenchV18121ForBoard } from './jevbench-v18121-release.mjs';
import { readJevbenchV18120ForBoard } from './jevbench-v18120-release.mjs';
import { readJevbenchV18119ForBoard } from './jevbench-v18119-release.mjs';
import { readJevbenchV18118ForBoard } from './jevbench-v18118-release.mjs';
import { readJevbenchV18117ForBoard } from './jevbench-v18117-release.mjs';
import { readJevbenchV18116ForBoard } from './jevbench-v18116-release.mjs';
import { readJevbenchV18115ForBoard } from './jevbench-v18115-release.mjs';
import { readJevbenchV18114ForBoard } from './jevbench-v18114-release.mjs';
import { readJevbenchV18113ForBoard } from './jevbench-v18113-release.mjs';
import { readJevbenchV18112ForBoard } from './jevbench-v18112-release.mjs';
import { readJevbenchV18111ForBoard } from './jevbench-v18111-release.mjs';
import { readJevbenchV18110ForBoard } from './jevbench-v18110-release.mjs';
import { readJevbenchV18109ForBoard } from './jevbench-v18109-release.mjs';
import { readJevbenchV18108ForBoard } from './jevbench-v18108-release.mjs';
import { readJevbenchV18107ForBoard } from './jevbench-v18107-release.mjs';
import { readJevbenchV18106ForBoard } from './jevbench-v18106-release.mjs';
import { readJevbenchV18105ForBoard } from './jevbench-v18105-release.mjs';
import { readJevbenchV18104ForBoard } from './jevbench-v18104-release.mjs';
import { readJevbenchV18103ForBoard } from './jevbench-v18103-release.mjs';
import { readJevbenchV18102ForBoard } from './jevbench-v18102-release.mjs';
import { readJevbenchV18101ForBoard } from './jevbench-v18101-release.mjs';
import { readJevbenchV18100ForBoard } from './jevbench-v18100-release.mjs';
import { readJevbenchV1899ForBoard } from './jevbench-v1899-release.mjs';
import { readJevbenchV1898ForBoard } from './jevbench-v1898-release.mjs';
import { readJevbenchV1897ForBoard } from './jevbench-v1897-release.mjs';
import { readJevbenchV1896ForBoard } from './jevbench-v1896-release.mjs';
import { readJevbenchV1895ForBoard } from './jevbench-v1895-release.mjs';
import { readJevbenchV1894ForBoard } from './jevbench-v1894-release.mjs';
import { readJevbenchV1893ForBoard } from './jevbench-v1893-release.mjs';
import { readJevbenchV1892ForBoard } from './jevbench-v1892-release.mjs';
import { readJevbenchV1891ForBoard } from './jevbench-v1891-release.mjs';
import { readJevbenchV1890ForBoard } from './jevbench-v1890-release.mjs';
import { readJevbenchV1889ForBoard } from './jevbench-v1889-release.mjs';
import { readJevbenchV1888ForBoard } from './jevbench-v1888-release.mjs';
import { readJevbenchV1887ForBoard } from './jevbench-v1887-release.mjs';
import { readJevbenchV1886ForBoard } from './jevbench-v1886-release.mjs';
import { readJevbenchV1885ForBoard } from './jevbench-v1885-release.mjs';
import { readJevbenchV1884ForBoard } from './jevbench-v1884-release.mjs';
import { readJevbenchV1883ForBoard } from './jevbench-v1883-release.mjs';
import { readJevbenchV1882ForBoard } from './jevbench-v1882-release.mjs';
import { readJevbenchV1881ForBoard } from './jevbench-v1881-release.mjs';
import { readJevbenchV1880ForBoard } from './jevbench-v1880-release.mjs';
import { readJevbenchV1879ForBoard } from './jevbench-v1879-release.mjs';
import { readJevbenchV1878ForBoard } from './jevbench-v1878-release.mjs';
import { readJevbenchV1877ForBoard } from './jevbench-v1877-release.mjs';
import { readJevbenchV1876ForBoard } from './jevbench-v1876-release.mjs';
import { readJevbenchV1875ForBoard } from './jevbench-v1875-release.mjs';
import { readJevbenchV1874ForBoard } from './jevbench-v1874-release.mjs';
import { readJevbenchV1873ForBoard } from './jevbench-v1873-release.mjs';
import { readJevbenchV1872ForBoard } from './jevbench-v1872-release.mjs';
import { readJevbenchV1871ForBoard } from './jevbench-v1871-release.mjs';
import { readJevbenchV1870ForBoard } from './jevbench-v1870-release.mjs';
import { readJevbenchV1869ForBoard } from './jevbench-v1869-release.mjs';
import { readJevbenchV1868ForBoard } from './jevbench-v1868-release.mjs';
import { readJevbenchV1867ForBoard } from './jevbench-v1867-release.mjs';
import { readJevbenchV1866ForBoard } from './jevbench-v1866-release.mjs';
import { readJevbenchV1865ForBoard } from './jevbench-v1865-release.mjs';
import { readJevbenchV1864ForBoard } from './jevbench-v1864-release.mjs';
import { readJevbenchV1863ForBoard } from './jevbench-v1863-release.mjs';
import { readJevbenchV1862ForBoard } from './jevbench-v1862-release.mjs';
import { readJevbenchV1861ForBoard } from './jevbench-v1861-release.mjs';
import { readJevbenchV1860ForBoard } from './jevbench-v1860-release.mjs';
import { readJevbenchV1859ForBoard } from './jevbench-v1859-release.mjs';
import { readJevbenchV1858ForBoard } from './jevbench-v1858-release.mjs';
import { readJevbenchV1857ForBoard } from './jevbench-v1857-release.mjs';
import { readJevbenchV1856ForBoard } from './jevbench-v1856-release.mjs';
import { readJevbenchV1855ForBoard } from './jevbench-v1855-release.mjs';
import { readJevbenchV1854ForBoard } from './jevbench-v1854-release.mjs';
import { readJevbenchV1853ForBoard } from './jevbench-v1853-release.mjs';
import { readJevbenchV1852ForBoard } from './jevbench-v1852-release.mjs';
import { readJevbenchV1851ForBoard } from './jevbench-v1851-release.mjs';
import { readJevbenchV1850ForBoard } from './jevbench-v1850-release.mjs';
import { readJevbenchV1849ForBoard } from './jevbench-v1849-release.mjs';
import { readJevbenchV1848ForBoard } from './jevbench-v1848-release.mjs';
import { readJevbenchV1847ForBoard } from './jevbench-v1847-release.mjs';
import { readJevbenchV1846ForBoard } from './jevbench-v1846-release.mjs';
import { readJevbenchV1845ForBoard } from './jevbench-v1845-release.mjs';
import { readJevbenchV1844ForBoard } from './jevbench-v1844-release.mjs';
import { readJevbenchV1843ForBoard } from './jevbench-v1843-release.mjs';
import { readJevbenchV1842ForBoard } from './jevbench-v1842-release.mjs';
import { readJevbenchV1841ForBoard } from './jevbench-v1841-release.mjs';
import { readJevbenchV1840ForBoard } from './jevbench-v1840-release.mjs';
import { readJevbenchV1839ForBoard } from './jevbench-v1839-release.mjs';
import { readJevbenchV1838ForBoard } from './jevbench-v1838-release.mjs';
import { readJevbenchV1837ForBoard } from './jevbench-v1837-release.mjs';
import { readJevbenchV1836ForBoard } from './jevbench-v1836-release.mjs';
import { readJevbenchV1835ForBoard } from './jevbench-v1835-release.mjs';
import { readJevbenchV1834ForBoard } from './jevbench-v1834-release.mjs';
import { readJevbenchV1833ForBoard } from './jevbench-v1833-release.mjs';
import { jevbenchCategoryView } from './jevbench-categories.mjs';
import { apiFullAddendumCategoryBounds, categoryBounds } from './jevbench-category-bounds.mjs';
import { withPublicAdapterIds } from './jevbench-v15-release.mjs';
import { isJevApiOffering, JEV_SCOPES } from './jevbench-scope.mjs';
import bridge from '../data/jevbench-draw-bridge.json' with { type: 'json' };
import { applyJevLiveRenames } from './jev-system-renames.mjs';
import { applyJevLiveLicenceLabels } from './jev-live-licence-labels.mjs';

export const UNIFIED_BOARD_VERSION = 'board-unified';
export const EPOCH_REFERENCES = Object.freeze([
  'torchcast-decision-27b', 'h2o-lightning-4b', 'quyet-1-0-large', 'decider-12b',
  'torchcast-decision-31b-v1.0', 'torchcast-decision-4b-v1.3', 'arcbright-elf-1-12b-r2',
]);
export const EPOCH_TIE_POINTS = Object.freeze({ A: 2.1, capability: 3.5 });
const axes = ['intelligence', 'calibration', 'speed', 'cost'];
const score = (row, metric) => metric === 'capability' ? row.capability : row.scores?.[metric];
function median(values) {
  const ordered = values.sort((a, b) => a - b);
  return (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2;
}

function projectEpoch2(row, shift, options) {
  const converted = Object.fromEntries(axes.map(axis => [axis, Number.isFinite(row.axes?.[axis])
    ? Math.max(0, Math.min(100, row.axes[axis] + shift[axis])) : null]));
  // The measured confidence interval remains available on the Epoch 2 archive.
  const projected = { ...row, ...rescoreJevAxes(converted, options), epoch_conversion: 'e2', composite_ci95: null };
  if (Number.isFinite(row.alt?.axes?.cost)) {
    projected.alt = { ...row.alt, axes: { ...row.alt.axes,
      cost: Math.max(0, Math.min(100, row.alt.axes.cost + shift.cost)) } };
  }
  return projected;
}

const bridgedDraws = new Map(bridge.draws.map(draw => [draw.draw, draw]));
const estimatedScale = row => Boolean(row.epoch_conversion || row.scale_estimate);

/** Florian, 16 Dec 2026: every row with a score and a price gets a normal rank. Wrappers and unpriced rows stay unranked.
 *  Florian, 21 Dec 2026: so does an ensemble with another team's decision model inside (listing 'ensemble').
 *  So does a row without a Yes/No axis (listing 'partial'): leaving these questions out lifts the index, so it cannot be compared.
 *  Scores, axes and the archived releases are unchanged; the former reason stays readable in rank_note. */
export function rankComparableRow(row) {
  if (row.ranked || row.listing === 'wrapper' || row.listing === 'ensemble' || row.listing === 'partial' || !Number.isFinite(row.cost?.usd_per_1000) ||
    !Number.isFinite(row.scores?.A) || !Number.isFinite(row.capability)) return row;
  const bridged = row.draw?.status === 'anchor-runs-pending' ? bridgedDraws.get(row.draw.id) : undefined;
  const { not_ranked_because: reason, ...rest } = row;
  return { ...rest, ranked: true, listing: 'ranked', not_ranked_because: null,
    ...(bridged ? { scale_estimate: bridged.draw } : {}),
    rank_note: bridged?.note ?? (row.draw?.status === 'equated' ? bridge.notes.equated
      : row.listing === 'remeasure-pending' ? bridge.notes.remeasure_pending
        : row.listing === 'listed' ? bridge.notes.listed : reason ?? null) };
}

/** Ties share the rank of the first row in their group, so a chain of small gaps never collapses into one rank. */
export function sharedRanks(ordered, value, margin) {
  const shared = new Map();
  let head = null;
  let rank = 0;
  ordered.forEach((row, i) => {
    const gap = head && value(head) - value(row);
    const tied = head && (gap === 0 || (margin && (estimatedScale(row) || estimatedScale(ordered[i - 1])) && gap < margin));
    if (!tied) { head = row; rank = i + 1; }
    shared.set(row.key, rank);
  });
  return shared;
}

/** The leader sentence and status name every system that shares rank 1, not only the first two. */
function withSharedLeaders(artifact) {
  const board = { ...artifact.board };
  const leaders = new Map();
  const rows = new Map(artifact.systems.map(row => [row.key, row]));
  // Two leaders tied by their own 95% intervals share rank 1 as well; a third system in the second group starts at 3.
  for (const [metric, view] of Object.entries(board)) {
    const lower = view.markers?.[0]?.tie ? rows.get(view.markers[0].lower) : undefined;
    if (lower?.shared_ranks[metric] !== 2) continue;
    for (const row of rows.values()) if (row.shared_ranks[metric] === 2) {
      rows.set(row.key, { ...row, shared_ranks: { ...row.shared_ranks, [metric]: row.key === lower.key ? 1 : 3 } });
    }
  }
  const systems = [...rows.values()];
  for (const metric of Object.keys(EPOCH_TIE_POINTS)) {
    const tied = systems.filter(row => row.shared_ranks[metric] === 1).sort((a, b) => a.ranks[metric] - b.ranks[metric]);
    if (tied.length < 2 || (tied.length === 2 && board[metric].markers?.[0]?.reason === 'overlapping-95-intervals')) continue;
    const names = tied.map(row => row.display);
    board[metric] = { ...board[metric], leader_wording: `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are tied within the comparison margin of ${EPOCH_TIE_POINTS[metric]} points.` };
    tied.forEach(row => leaders.set(row.key, { ...(leaders.get(row.key) ?? row.leader_status), [metric]: 'Tie' }));
  }
  return { ...artifact, board, systems: systems.map(row => leaders.has(row.key) ? { ...row, leader_status: leaders.get(row.key) } : row) };
}

function withoutAlt(row) {
  if (!row?.alt) return row;
  const { alt: _alt, ...rest } = row;
  return rest;
}

function rankUnifiedSystems(template, rows, capabilityKeys, options) {
  const board = {};
  const ranks = new Map(rows.map(row => [row.key, {}]));
  const shared = new Map(rows.map(row => [row.key, {}]));
  const ties = new Map();
  for (const [metric, view] of Object.entries(template.board)) {
    const ordered = rows.filter(row => row.ranked && Number.isFinite(score(row, metric)) &&
      (metric !== 'capability' || capabilityKeys.has(row.key)))
      .sort((a, b) => score(b, metric) - score(a, metric) ||
        (metric === 'capability' ? a.display.localeCompare(b.display) : 0) || a.key.localeCompare(b.key));
    board[metric] = { ...view, markers: [], leader_wording: null, order: ordered.map(row => row.key) };
    for (const [key, rank] of sharedRanks(ordered, row => score(row, metric), EPOCH_TIE_POINTS[metric])) shared.get(key)[metric] = rank;
    ordered.forEach((row, i) => {
      ranks.get(row.key)[metric] = i + 1;
      const previous = ordered[i - 1];
      if (previous && EPOCH_TIE_POINTS[metric] &&
        (estimatedScale(row) || estimatedScale(previous)) && score(previous, metric) - score(row, metric) < EPOCH_TIE_POINTS[metric]) {
        ties.set(row.key, { ...ties.get(row.key), [metric]: previous.key });
      }
    });
  }
  const systems = rows.map(row => {
    const { epoch_ties: _oldTies, leader_status: _oldLeader, ...base } = row;
    return {
      ...base, ranks: Object.fromEntries(Object.keys(board).map(metric => [metric, ranks.get(row.key)[metric] ?? null])),
      shared_ranks: Object.fromEntries(Object.keys(board).map(metric => [metric, shared.get(row.key)[metric] ?? null])),
      rank: ranks.get(row.key)[template.headline] ?? null,
      ...(row.paid_fast_lane === true ? { priority_run: true } : {}),
      ...(ties.has(row.key) ? { epoch_ties: ties.get(row.key) } : {}),
    };
  });
  return withSharedLeaders(withMeasurementDisplay({ ...template, options, board, systems, pool_epoch: 'unified',
    n_ranked: board[template.headline].order.length }, EPOCH_TIE_POINTS, V180_COST_SPEC));
}

export function buildUnifiedJevbench(e1, e2) {
  const first = new Map(e1.systems.filter(row => row.pool_epoch !== 'e2').map(row => [row.key, row]));
  const second = new Map(e2.systems.map(row => [row.key, row]));
  const pairs = EPOCH_REFERENCES.map(key => {
    const from = first.get(key);
    const to = second.get(key);
    if (!from || !to || axes.some(axis => !Number.isFinite(from.axes?.[axis]) || !Number.isFinite(to.axes?.[axis]))) {
      throw new Error(`Missing complete JevBench epoch reference: ${key}`);
    }
    if (from.model_pin !== to.model_pin || (!from.model_pin && key !== 'quyet-1-0-large')) {
      throw new Error(`JevBench epoch reference pin mismatch: ${key}`);
    }
    return { from, to };
  });
  const shift = Object.fromEntries(axes.map(axis => [axis, median(pairs.map(({ from, to }) => from.axes[axis] - to.axes[axis]))]));
  const options = e1.options;
  const references = pairs.map(({ from, to }) => {
    const estimate = projectEpoch2(to, shift, options);
    return { key: from.key, display: from.display, pinned: Boolean(from.model_pin), e1Capability: from.capability, e2Capability: to.capability,
      e1Composite: from.scores.A, e2Composite: to.scores.A, capabilityResidual: from.capability - estimate.capability,
      compositeResidual: from.scores.A - estimate.scores.A };
  });
  const rows = [...first.values(), ...e2.systems.filter(row => !first.has(row.key))
    .map(row => projectEpoch2(row, shift, options))].map(rankComparableRow);
  const e1Eligible = jevClassRows([...first.values()], JEV_V16_CLASS_OPTIONS).rows
    .filter(({ inClass }) => inClass).map(({ row }) => row.key);
  const capabilityKeys = new Set([...e1Eligible, ...e2.board.capability.order.filter(key => !first.has(key))]);
  const measuredKeys = new Set(rows.map(row => row.key));
  const not_measured = e1.not_measured.filter(row => !measuredKeys.has(row.key));
  const artifact = rankUnifiedSystems({ ...e1, not_measured, revision: e2.revision }, rows, capabilityKeys, options);
  return { artifact, shift, references };
}

/** Florian, 17 Dec 2026: scope the unified Epoch 1 board to 'all', 'open' (open weights only) or 'api' (API-hosted only),
 *  re-numbering ranks and shared tie groups within the shown view without changing any score or scale conversion. */
export function scopeUnifiedJevbench(unified, scope = 'all') {
  if (!JEV_SCOPES.includes(scope)) throw new Error(`unknown JevBench scope ${scope}`);
  if (!unified || scope === 'all') return unified;
  const matches = scope === 'api' ? row => isJevApiOffering(row) : row => !isJevApiOffering(row);
  const rows = unified.artifact.systems.filter(matches).map(row => (scope === 'api' ? withoutAlt(row) : row));
  const keptKeys = new Set(rows.map(row => row.key));
  const capabilityKeys = new Set(unified.artifact.board.capability.order.filter(key => keptKeys.has(key)));
  const not_measured = (unified.artifact.not_measured ?? []).filter(matches);
  const ranked = rankUnifiedSystems({ ...unified.artifact, not_measured, scope }, rows, capabilityKeys, unified.artifact.options);
  const artifact = withPublicAdapterIds(ranked);
  const carry = { ...unified.carry, rows: (unified.carry?.rows ?? []).filter(matches) };
  const categoryView = jevbenchCategoryView(artifact.revision, artifact.systems.map(row => row.key), { artifact: unified.categories });
  return { ...unified, artifact, carry, categoryView };
}

function unifiedCategories(e1, e2, convertedKeys) {
  // The merged descriptors report the largest measured pool count. Each row keeps its own observation and n.
  const mergeCounts = (first, second) => {
    const other = new Map(second.map(category => [category.key, category]));
    return first.map(category => ({ ...category, open: null, sealed: null,
      n: Math.max(category.n, other.get(category.key)?.n ?? 0) }));
  };
  const topics = e1.topics && e2.topics ? mergeCounts(e1.topics, e2.topics) : e2.topics ?? e1.topics;
  const merged = { ...e1, ...(topics ? { topics } : {}), languages: mergeCounts(e1.languages, e2.languages),
    usecases: mergeCounts(e1.usecases, e2.usecases), lanes: { ...e1.lanes, ...e2.lanes },
    systems: { ...e1.systems, ...Object.fromEntries(Object.entries(e2.systems)
      .filter(([key]) => convertedKeys.has(key))
      .map(([key, row]) => [key, { ...row, coverage: 'E2 S1200+P300' }])) } };
  const bounds = Object.fromEntries(Object.entries(apiFullAddendumCategoryBounds(e1) ?? {})
    .filter(([key]) => !convertedKeys.has(key)));
  categoryBounds.set(merged, bounds);
  return merged;
}

const cache = new Map();
const baseBoardCache = new WeakMap();
export function readUnifiedJevbench(root = process.cwd()) {
  if (!cache.has(root)) {
    const pending = (async () => {
      const release = await readJevbenchV18210ForBoard(root) ?? await readJevbenchV18209ForBoard(root) ?? await readJevbenchV18208ForBoard(root) ?? await readJevbenchV18207ForBoard(root) ?? await readJevbenchV18206ForBoard(root) ?? await readJevbenchV18205ForBoard(root) ?? await readJevbenchV18204ForBoard(root) ?? await readJevbenchV18203ForBoard(root) ?? await readJevbenchV18202ForBoard(root) ?? await readJevbenchV18201ForBoard(root) ?? await readJevbenchV18200ForBoard(root) ?? await readJevbenchV18199ForBoard(root) ?? await readJevbenchV18198ForBoard(root) ?? await readJevbenchV18197ForBoard(root) ?? await readJevbenchV18196ForBoard(root) ?? await readJevbenchV18195ForBoard(root) ?? await readJevbenchV18194ForBoard(root) ?? await readJevbenchV18193ForBoard(root) ?? await readJevbenchV18192ForBoard(root) ?? await readJevbenchV18191ForBoard(root) ?? await readJevbenchV18190ForBoard(root) ?? await readJevbenchV18189ForBoard(root) ?? await readJevbenchV18188ForBoard(root) ?? await readJevbenchV18187ForBoard(root) ?? await readJevbenchV18186ForBoard(root) ?? await readJevbenchV18185ForBoard(root) ?? await readJevbenchV18184ForBoard(root) ?? await readJevbenchV18183ForBoard(root) ?? await readJevbenchV18182ForBoard(root) ?? await readJevbenchV18181ForBoard(root) ?? await readJevbenchV18180ForBoard(root) ?? await readJevbenchV18179ForBoard(root) ?? await readJevbenchV18178ForBoard(root) ?? await readJevbenchV18177ForBoard(root) ?? await readJevbenchV18176ForBoard(root) ?? await readJevbenchV18175ForBoard(root) ?? await readJevbenchV18174ForBoard(root) ?? await readJevbenchV18173ForBoard(root) ?? await readJevbenchV18172ForBoard(root) ?? await readJevbenchV18171ForBoard(root) ?? await readJevbenchV18170ForBoard(root) ?? await readJevbenchV18169ForBoard(root) ?? await readJevbenchV18168ForBoard(root) ?? await readJevbenchV18167ForBoard(root) ?? await readJevbenchV18166ForBoard(root) ?? await readJevbenchV18165ForBoard(root) ?? await readJevbenchV18164ForBoard(root) ?? await readJevbenchV18163ForBoard(root) ?? await readJevbenchV18162ForBoard(root) ?? await readJevbenchV18161ForBoard(root) ?? await readJevbenchV18160ForBoard(root) ?? await readJevbenchV18159ForBoard(root) ?? await readJevbenchV18158ForBoard(root) ?? await readJevbenchV18157ForBoard(root) ?? await readJevbenchV18156ForBoard(root) ?? await readJevbenchV18155ForBoard(root) ?? await readJevbenchV18154ForBoard(root) ?? await readJevbenchV18153ForBoard(root) ?? await readJevbenchV18152ForBoard(root) ?? await readJevbenchV18151ForBoard(root) ?? await readJevbenchV18150ForBoard(root) ?? await readJevbenchV18149ForBoard(root) ?? await readJevbenchV18148ForBoard(root) ?? await readJevbenchV18147ForBoard(root) ?? await readJevbenchV18146ForBoard(root) ?? await readJevbenchV18145ForBoard(root) ?? await readJevbenchV18144ForBoard(root) ?? await readJevbenchV18143ForBoard(root) ?? await readJevbenchV18142ForBoard(root) ?? await readJevbenchV18141ForBoard(root) ?? await readJevbenchV18140ForBoard(root) ?? await readJevbenchV18139ForBoard(root) ?? await readJevbenchV18138ForBoard(root) ?? await readJevbenchV18137ForBoard(root) ?? await readJevbenchV18136ForBoard(root) ?? await readJevbenchV18135ForBoard(root) ?? await readJevbenchV18134ForBoard(root) ?? await readJevbenchV18133ForBoard(root) ?? await readJevbenchV18132ForBoard(root) ?? await readJevbenchV18131ForBoard(root) ?? await readJevbenchV18130ForBoard(root) ?? await readJevbenchV18129ForBoard(root) ?? await readJevbenchV18128ForBoard(root) ?? await readJevbenchV18127ForBoard(root) ?? await readJevbenchV18126ForBoard(root) ?? await readJevbenchV18125ForBoard(root) ?? await readJevbenchV18124ForBoard(root) ?? await readJevbenchV18123ForBoard(root) ?? await readJevbenchV18122ForBoard(root) ?? await readJevbenchV18121ForBoard(root) ?? await readJevbenchV18120ForBoard(root) ?? await readJevbenchV18119ForBoard(root) ?? await readJevbenchV18118ForBoard(root) ?? await readJevbenchV18117ForBoard(root) ?? await readJevbenchV18116ForBoard(root) ?? await readJevbenchV18115ForBoard(root) ?? await readJevbenchV18114ForBoard(root) ?? await readJevbenchV18113ForBoard(root) ?? await readJevbenchV18112ForBoard(root) ?? await readJevbenchV18111ForBoard(root) ?? await readJevbenchV18110ForBoard(root) ?? await readJevbenchV18109ForBoard(root) ?? await readJevbenchV18108ForBoard(root) ?? await readJevbenchV18107ForBoard(root) ?? await readJevbenchV18106ForBoard(root) ?? await readJevbenchV18105ForBoard(root) ?? await readJevbenchV18104ForBoard(root) ?? await readJevbenchV18103ForBoard(root) ?? await readJevbenchV18102ForBoard(root) ?? await readJevbenchV18101ForBoard(root) ?? await readJevbenchV18100ForBoard(root) ?? await readJevbenchV1899ForBoard(root) ?? await readJevbenchV1898ForBoard(root) ?? await readJevbenchV1897ForBoard(root) ?? await readJevbenchV1896ForBoard(root) ?? await readJevbenchV1895ForBoard(root) ?? await readJevbenchV1894ForBoard(root) ?? await readJevbenchV1893ForBoard(root) ?? await readJevbenchV1892ForBoard(root) ?? await readJevbenchV1891ForBoard(root) ?? await readJevbenchV1890ForBoard(root) ?? await readJevbenchV1889ForBoard(root) ?? await readJevbenchV1888ForBoard(root) ?? await readJevbenchV1887ForBoard(root) ?? await readJevbenchV1886ForBoard(root) ?? await readJevbenchV1885ForBoard(root) ?? await readJevbenchV1884ForBoard(root) ?? await readJevbenchV1883ForBoard(root) ?? await readJevbenchV1882ForBoard(root) ?? await readJevbenchV1881ForBoard(root) ?? await readJevbenchV1880ForBoard(root) ?? await readJevbenchV1879ForBoard(root) ?? await readJevbenchV1878ForBoard(root) ?? await readJevbenchV1877ForBoard(root) ?? await readJevbenchV1876ForBoard(root) ?? await readJevbenchV1875ForBoard(root) ?? await readJevbenchV1874ForBoard(root) ?? await readJevbenchV1873ForBoard(root) ?? await readJevbenchV1872ForBoard(root) ?? await readJevbenchV1871ForBoard(root) ?? await readJevbenchV1870ForBoard(root) ?? await readJevbenchV1869ForBoard(root) ?? await readJevbenchV1868ForBoard(root) ?? await readJevbenchV1867ForBoard(root) ?? await readJevbenchV1866ForBoard(root) ?? await readJevbenchV1865ForBoard(root) ?? await readJevbenchV1864ForBoard(root) ?? await readJevbenchV1863ForBoard(root) ?? await readJevbenchV1862ForBoard(root) ?? await readJevbenchV1861ForBoard(root) ?? await readJevbenchV1860ForBoard(root) ?? await readJevbenchV1859ForBoard(root) ?? await readJevbenchV1858ForBoard(root) ?? await readJevbenchV1857ForBoard(root) ?? await readJevbenchV1856ForBoard(root) ?? await readJevbenchV1855ForBoard(root) ?? await readJevbenchV1854ForBoard(root) ?? await readJevbenchV1853ForBoard(root) ?? await readJevbenchV1852ForBoard(root) ?? await readJevbenchV1851ForBoard(root) ?? await readJevbenchV1850ForBoard(root) ?? await readJevbenchV1849ForBoard(root) ?? await readJevbenchV1848ForBoard(root) ?? await readJevbenchV1847ForBoard(root) ?? await readJevbenchV1846ForBoard(root) ?? await readJevbenchV1845ForBoard(root) ?? await readJevbenchV1844ForBoard(root) ?? await readJevbenchV1843ForBoard(root) ?? await readJevbenchV1842ForBoard(root) ?? await readJevbenchV1841ForBoard(root) ?? await readJevbenchV1840ForBoard(root) ?? await readJevbenchV1839ForBoard(root) ?? await readJevbenchV1838ForBoard(root) ?? await readJevbenchV1837ForBoard(root) ?? await readJevbenchV1836ForBoard(root) ?? await readJevbenchV1835ForBoard(root) ?? await readJevbenchV1834ForBoard(root) ?? await readJevbenchV1833ForBoard(root);
      if (!release) return null;
      const projected = buildUnifiedJevbench(release.boardArtifact, release.epoch2);
      projected.artifact = withPublicAdapterIds(projected.artifact);
      const convertedKeys = new Set(projected.artifact.systems.filter(row => row.epoch_conversion).map(row => row.key));
      const categories = unifiedCategories(release.categories, release.epoch2Categories, convertedKeys);
      const categoryView = jevbenchCategoryView(projected.artifact.revision,
        projected.artifact.systems.map(row => row.key), { artifact: categories });
      const measured = new Set(projected.artifact.systems.map(row => row.key));
      const carry = { ...release.carry, rows: release.carry.rows.filter(row => !measured.has(row.key)) };
      const artifact = applyJevLiveLicenceLabels(applyJevLiveRenames(projected.artifact));
      const result = { ...projected, artifact, categories, categoryView, carry, sha256: release.sha256,
        carrySha256: release.carrySha256, categoriesSha256: release.categoriesSha256 };
      baseBoardCache.set(result, { published: release.boardArtifact, publishedCarry: release.carry, categories: release.categories });
      return result;
    })();
    cache.set(root, pending);
    pending.catch(() => { if (cache.get(root) === pending) cache.delete(root); });
  }
  return cache.get(root);
}

/** Reuse the already-validated E1 base board from readUnifiedJevbench() so callers do not rebuild the full chain twice. */
export async function readUnifiedBaseBoard(root = process.cwd()) {
  const unified = await readUnifiedJevbench(root);
  return unified ? baseBoardCache.get(unified) ?? null : null;
}
