// Pure sort/filter helpers for the JevBench Languages table (client controls in components/JevLanguageTableControls.tsx).
// A row is { key, name, group: 'open' | 'api', index, values: { [columnKey]: number | null } }; null = missing/suppressed cell.

export const BOARD_ORDER = 'board';

/** Mean of the row's shown (non-null) language cells, or null when it has none. */
export function rowAverage(row) {
  const v = Object.values(row.values).filter((x) => typeof x === 'number' && Number.isFinite(x));
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

/** Numeric value a sort key reads from a row: 'name' is handled separately; 'avg' is the mean; otherwise a column key. */
export function sortValue(row, sortKey) {
  if (sortKey === 'avg') return rowAverage(row);
  const x = row.values[sortKey];
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
}

/** Sorted copy of rows. Missing values sort last in both directions; ties fall back to board order. */
export function sortRows(rows, sortKey = BOARD_ORDER, dir = 'desc') {
  const sign = dir === 'asc' ? 1 : -1;
  const byBoard = (a, b) => a.index - b.index;
  const out = [...rows];
  if (sortKey === BOARD_ORDER) return out.sort(byBoard);
  if (sortKey === 'name') return out.sort((a, b) => sign * a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }) || byBoard(a, b));
  return out.sort((a, b) => {
    const x = sortValue(a, sortKey); const y = sortValue(b, sortKey);
    if (x === null && y === null) return byBoard(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return sign * (x - y) || byBoard(a, b);
  });
}

/** Rows matching a case-insensitive name query and a group ('all' | 'open' | 'api'). */
export function filterRows(rows, query = '', group = 'all') {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (group === 'all' || r.group === group) && (!q || r.name.toLowerCase().includes(q)));
}

/** Next state when a column header is clicked: same key toggles direction, a new key starts descending (asc for name). */
export function nextSort(current, key) {
  if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return { key, dir: key === 'name' ? 'asc' : 'desc' };
}

export const ariaSort = (current, key) => (current.key === key && current.key !== BOARD_ORDER ? (current.dir === 'asc' ? 'ascending' : 'descending') : 'none');

/** Page weight (CR-937): language cells arrive with only their own tooltip text; the row header's title (system, lane, measured
 *  pools, remarks) is appended on first hover/focus, so the tooltip reads exactly as it did when every cell repeated it. */
export function completeCellTitle(cellTitle, rowTitle) {
  if (!cellTitle || !rowTitle) return null;
  if (cellTitle.endsWith(`\n${rowTitle}`)) return null;
  return `${cellTitle}\n${rowTitle}`;
}

// ---- CR-937 page weight: language cells travel as numbers, not as server-rendered <td> elements -------------------------------
// A cell element costs ~200 B in the RSC payload on top of its ~150 B of HTML; the 387 x 30 table was ~4 MB of RSC. The server now
// sends `null` (no data for the cell) or `[competence, n]` / `[competence, n, coverage_n]`, and JevLanguageTableControls renders the
// same <td>s from it, so the server-rendered HTML is unchanged.

/** Completed responses behind a cell: its coverage count when the artifact carries one, else its scored count. */
export const completedLanguageN = (cell) => cell.coverage_n ?? cell.n;

/** Compact wire form of one language cell (or null when the system has none for that language). */
export function encodeLanguageCell(cell) {
  if (!cell) return null;
  return cell.coverage_n === undefined ? [cell.competence, cell.n] : [cell.competence, cell.n, cell.coverage_n];
}

/** Heat-scale variable value (.bh-heat reads --h in 0..1). */
export function languageHeat(competence) {
  return Math.max(0, Math.min(1, competence / 100)).toFixed(3);
}

/** What one cell shows. `label` is the column's language label, `minN` the reporting minimum. Same strings the server used to build. */
export function languageCellView(label, minN, wire) {
  const cell = wire ? { competence: wire[0], n: wire[1], ...(wire.length > 2 ? { coverage_n: wire[2] } : {}) } : null;
  if (!cell || completedLanguageN(cell) < minN) {
    const status = cell ? `${completedLanguageN(cell)} completed responses; below the ${minN}-item reporting minimum` : `Not plotted; fewer than ${minN} answered items`;
    return { suppressed: true, text: cell ? '·' : '—', title: `${label}: ${status}` };
  }
  const lowN = completedLanguageN(cell) < 30;
  return { suppressed: false, lowN, text: cell.competence.toFixed(0), heat: languageHeat(cell.competence),
    title: `${label}: ${cell.competence.toFixed(1)} over ${cell.n} scored observations; ${completedLanguageN(cell)} completed responses${lowN ? ' (low n)' : ''}` };
}
