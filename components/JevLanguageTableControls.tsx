'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { BOARD_ORDER, ariaSort, completeCellTitle, filterRows, languageCellView, nextSort, sortRows } from '../lib/jevbench-language-table-controls.mjs';

type Column = { key: string; label: string; n: number; lowN: boolean; title: string };
/** `null` = no data for the language; `[competence, n]` or `[competence, n, coverage_n]` (see encodeLanguageCell). */
export type LanguageCellWire = readonly number[] | null;
/** One system's row. `head` is its server-rendered row header, `groupHeading` the optional "Wrappers (listed, never ranked)" row
 *  above it, `cells` the compact cell data in column order, `apiProps` the API-row switch attributes (hidden until toggled). */
type Row = { key: string; name: string; group: 'open' | 'api'; index: number; values: Record<string, number | null>;
  head: ReactNode; groupHeading: ReactNode; cells: LanguageCellWire[]; apiProps: { 'data-bh-jev-api-row'?: string; hidden?: boolean } };
type SortState = { key: string; dir: 'asc' | 'desc' };

const FIELD = 'min-h-9 rounded-lg border border-line bg-[var(--surface)] px-2 py-1 text-sm';

// CR-320: a low-n cell's shade is dimmed in CSS ([data-bh-heat-low-n]); opacity here also faded the number below 4.5:1.
/** The same <tr> the server used to send per system: group heading, then the row header and one <td> per column. */
export function LanguageRow({ row, columns, minN }: { row: Pick<Row, 'key' | 'head' | 'groupHeading' | 'cells' | 'apiProps'>; columns: Pick<Column, 'key' | 'label'>[]; minN: number }) {
  return <>
    {row.groupHeading}
    <tr data-bh-jev16-language-row={row.key} className="border-t border-line" {...row.apiProps}>
      {row.head}
      {columns.map((l, i) => {
        const v = languageCellView(l.label, minN, row.cells[i] ?? null);
        if (v.suppressed) return <td key={l.key} className="p-1.5 text-center bh-muted" title={v.title} aria-label={v.title} data-bh-jev16-language-suppressed>{v.text}</td>;
        return <td key={l.key} className="bh-heat p-1.5 text-center" style={{ ['--h' as string]: v.heat } as CSSProperties} data-bh-heat-low-n={v.lowN ? '' : undefined} title={v.title}>{v.text}{v.lowN && <sup className="ml-0.5 text-[10px]" aria-label="low n: fewer than 30 answered items">†</sup>}</td>;
      })}
    </tr>
  </>;
}

/** Florian 10 Oct 2026: sortable, filterable Languages table. The row headers are rendered on the server (tooltips, markers and
 *  data attributes unchanged); since CR-937 the cells arrive as compact numbers and are rendered here into the same markup. This
 *  component only reorders rows and hides filtered-out rows with inline display, so the API-row `hidden` switch
 *  (JevApiOfferingsToggle) keeps working and ANDs with the filter. */
export function JevLanguageTableControls({ columns, rows, caption, systemTitle, minN }: { columns: Column[]; rows: Row[]; caption: string; systemTitle: string; minN: number }) {
  const [sort, setSort] = useState<SortState>({ key: BOARD_ORDER, dir: 'desc' });
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const body = useRef<HTMLTableSectionElement>(null);
  const meta = useMemo(() => rows.map(({ head: _head, groupHeading: _groupHeading, cells: _cells, apiProps: _apiProps, ...m }) => m), [rows]);
  const rowOf = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  const sorted = useMemo(() => sortRows(meta, sort.key, sort.dir), [meta, sort]);
  const visible = useMemo(() => new Set<string>(filterRows(meta, query, group).map((r: { key: string }) => r.key)), [meta, query, group]);
  const board = sort.key === BOARD_ORDER;
  const [shownCount, setShownCount] = useState(rows.length);

  useEffect(() => {
    body.current?.querySelectorAll<HTMLElement>('[data-bh-jev16-language-row]').forEach((tr) => {
      tr.style.display = visible.has(tr.dataset.bhJev16LanguageRow ?? '') ? '' : 'none';
    });
    body.current?.querySelectorAll<HTMLElement>('[data-bh-jev16-language-group]').forEach((tr) => {
      tr.style.display = board && visible.has(tr.dataset.bhJev16LanguageGroup ?? '') ? '' : 'none';
    });
    // Count what is actually on screen: the API-row switch hides rows through the `hidden` attribute, which the observer follows.
    const count = () => setShownCount(Array.from(body.current?.querySelectorAll<HTMLElement>('[data-bh-jev16-language-row]') ?? []).filter((tr) => tr.style.display !== 'none' && !tr.hidden).length);
    count();
    const el = body.current;
    if (!el) return;
    const mo = new MutationObserver(count);
    mo.observe(el, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    return () => mo.disconnect();
  }, [visible, board, sorted]);

  // Page weight (CR-937): cells carry only their own tooltip; on first hover/focus the row header's title is appended (same text as before).
  const completeTitle = (e: { target: EventTarget }) => {
    const cell = (e.target as HTMLElement | null)?.closest?.('td[title]') as HTMLElement | null;
    const rowTitle = cell?.parentElement?.querySelector('th[scope="row"]')?.getAttribute('title');
    const next = cell ? completeCellTitle(cell.getAttribute('title'), rowTitle ?? null) : null;
    if (cell && next) cell.setAttribute('title', next);
  };

  const indicator = (key: string) => board || sort.key !== key ? null : <span aria-hidden="true" className="ml-1 text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>;
  const sortButton = (key: string, children: ReactNode, className = '') => <button type="button" onClick={() => setSort((s) => nextSort(s, key) as SortState)}
    className={`w-full cursor-pointer whitespace-nowrap font-inherit hover:underline focus-visible:underline ${className}`} data-bh-jev16-language-sort={key}>{children}{indicator(key)}</button>;
  const options = [[BOARD_ORDER, 'Board order'], ['name', 'Name'], ['avg', 'Average'], ...columns.map((c) => [c.key, c.key === 'mixed' ? 'Mixed' : c.key === 'en' ? 'English' : c.label])];

  return <>
    <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2 text-sm" data-bh-jev16-language-controls>
      <label className="flex min-w-0 flex-col gap-1"><span className="bh-muted text-xs">Filter systems</span>
        <input type="search" className={`${FIELD} w-full sm:w-56`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="System name" autoComplete="off" data-bh-jev16-language-filter-text /></label>
      <label className="flex flex-col gap-1"><span className="bh-muted text-xs">Group</span>
        <select className={FIELD} value={group} onChange={(e) => setGroup(e.target.value)} data-bh-jev16-language-filter-group>
          <option value="all">All</option><option value="open">Open weights</option><option value="api">API</option></select></label>
      <label className="flex flex-col gap-1"><span className="bh-muted text-xs">Sort by</span>
        <span className="flex gap-1"><select className={FIELD} value={sort.key} onChange={(e) => setSort((s) => s.key === e.target.value ? s : nextSort(s, e.target.value) as SortState)} data-bh-jev16-language-sort-select>
          {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <button type="button" className={`${FIELD} px-3`} disabled={board} onClick={() => setSort((s) => ({ ...s, dir: s.dir === 'asc' ? 'desc' : 'asc' }))}
            aria-label={`Sort direction: ${sort.dir === 'asc' ? 'ascending' : 'descending'}. Click to reverse.`} data-bh-jev16-language-sort-dir>{sort.dir === 'asc' ? '▲' : '▼'}</button></span></label>
      <p className="bh-muted pb-2 text-xs" role="status" data-bh-jev16-language-count>{shownCount} systems{board ? '' : ' · wrappers can move when sorted'}</p>
    </div>
    <div className="mt-3 overflow-x-auto"><table className="text-left text-xs tabular" data-bh-jev16-language-table>
      <caption className="sr-only">{caption}</caption>
      <thead><tr><th scope="col" aria-sort={ariaSort(sort, 'name')} className="sticky left-0 z-10 bg-[rgb(var(--panel))] p-1.5" title={systemTitle}>{sortButton('name', 'System', 'text-left')}</th>
        {columns.map((l) => <th key={l.key} scope="col" aria-sort={ariaSort(sort, l.key)} className="whitespace-nowrap p-1.5 text-center" title={l.title}>
          {sortButton(l.key, <>{l.key}{l.lowN && <sup aria-label="low n">†</sup>}</>)}<span className="bh-muted block font-normal">{l.n}</span></th>)}</tr></thead>
      <tbody ref={body} onMouseOver={completeTitle} onFocus={completeTitle}>{sorted.map((r) => <Fragment key={r.key}><LanguageRow row={rowOf.get(r.key)!} columns={columns} minN={minN} /></Fragment>)}</tbody>
    </table></div>
  </>;
}
