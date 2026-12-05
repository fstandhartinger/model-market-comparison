import test from 'node:test';
import assert from 'node:assert/strict';
import { sortRows, filterRows, rowAverage, nextSort, ariaSort, completeCellTitle, encodeLanguageCell, languageCellView, languageHeat } from '../lib/jevbench-language-table-controls.mjs';

const rows = [
  { key: 'a', name: 'Alpha', group: 'open', index: 0, values: { mixed: 50, en: 70, de: null } },
  { key: 'b', name: 'beta', group: 'api', index: 1, values: { mixed: 60, en: null, de: 10 } },
  { key: 'c', name: 'Gamma 2', group: 'open', index: 2, values: { mixed: null, en: null, de: null } },
  { key: 'd', name: 'Delta', group: 'open', index: 3, values: { mixed: 60, en: 20, de: 30 } },
];
const keys = (r) => r.map((x) => x.key).join('');

test('board order restores index order', () => {
  assert.equal(keys(sortRows([...rows].reverse(), 'board', 'asc')), 'abcd');
});
test('numeric sort puts missing last in both directions, ties by board order', () => {
  assert.equal(keys(sortRows(rows, 'mixed', 'desc')), 'bdac');
  assert.equal(keys(sortRows(rows, 'mixed', 'asc')), 'abdc');
  assert.equal(keys(sortRows(rows, 'en', 'desc')), 'adbc');
  assert.equal(keys(sortRows(rows, 'en', 'asc')), 'dabc');
});
test('average ignores missing cells; all-missing is null and last', () => {
  assert.equal(rowAverage(rows[0]), 60);
  assert.equal(rowAverage(rows[2]), null);
  assert.equal(keys(sortRows(rows, 'avg', 'desc')), 'adbc');
  assert.equal(keys(sortRows(rows, 'avg', 'asc')), 'bdac');
});
test('name sort is case-insensitive', () => {
  assert.equal(keys(sortRows(rows, 'name', 'asc')), 'abdc');
  assert.equal(keys(sortRows(rows, 'name', 'desc')), 'cdba');
});
test('filter ANDs name query and group', () => {
  assert.equal(keys(filterRows(rows, '', 'api')), 'b');
  assert.equal(keys(filterRows(rows, 'ta', 'all')), 'bd');
  assert.equal(keys(filterRows(rows, 'ta', 'open')), 'd');
  assert.equal(keys(filterRows(rows, '  ALPHA ', 'all')), 'a');
});
test('header click toggles and aria-sort follows', () => {
  let s = { key: 'board', dir: 'desc' };
  s = nextSort(s, 'de'); assert.deepEqual(s, { key: 'de', dir: 'desc' });
  assert.equal(ariaSort(s, 'de'), 'descending');
  s = nextSort(s, 'de'); assert.equal(ariaSort(s, 'de'), 'ascending');
  assert.equal(ariaSort(s, 'en'), 'none');
  assert.deepEqual(nextSort(s, 'name'), { key: 'name', dir: 'asc' });
});

test('completeCellTitle appends the row title once (CR-937 page weight)', () => {
  const row = 'Alpha · self-hosted\nMeasured item pools: S+P\nremark';
  const done = completeCellTitle('English: 72.8 over 1100 scored observations', row);
  assert.equal(done, `English: 72.8 over 1100 scored observations\n${row}`);
  assert.equal(completeCellTitle(done, row), null, 'already complete: no second append');
  assert.equal(completeCellTitle('', row), null);
  assert.equal(completeCellTitle('English: 1', ''), null);
  assert.equal(completeCellTitle('English: 1', null), null);
});

// Reference: the exact cell strings the server built before CR-937 (components/JevBenchV16Board.tsx LanguageView, without the row title).
const legacyCell = (label, minN, c) => {
  const completed = (x) => x.coverage_n ?? x.n;
  if (!c || completed(c) < minN) {
    const status = c ? `${completed(c)} completed responses; below the ${minN}-item reporting minimum` : `Not plotted; fewer than ${minN} answered items`;
    return { suppressed: true, text: !c ? '—' : '·', title: `${label}: ${status}` };
  }
  const lowN = completed(c) < 30;
  return { suppressed: false, lowN, text: c.competence.toFixed(0), heat: Math.max(0, Math.min(1, c.competence / 100)).toFixed(3),
    title: `${label}: ${c.competence.toFixed(1)} over ${c.n} scored observations; ${completed(c)} completed responses${lowN ? ' (low n)' : ''}` };
};
test('compact language cells render exactly what the server-built cells showed (CR-937 page weight)', () => {
  const cells = [null, { competence: 72.83456789012345, n: 1100 }, { competence: 63.7, n: 32, coverage_n: 32 }, { competence: 12.04, n: 40, coverage_n: 12 },
    { competence: -4.5, n: 31 }, { competence: 100, n: 5000, coverage_n: 4999 }, { competence: 0.04999, n: 30 }, { competence: 130.2, n: 60 }, { competence: 50, n: 29, coverage_n: 29 }];
  for (const minN of [15, 30]) for (const c of cells) {
    const wire = encodeLanguageCell(c);
    assert.deepEqual(JSON.parse(JSON.stringify(wire)), wire, 'wire form survives the RSC JSON round trip');
    assert.deepEqual(languageCellView('Greek', minN, wire), legacyCell('Greek', minN, c));
  }
  assert.equal(encodeLanguageCell(undefined), null);
  assert.deepEqual(encodeLanguageCell({ competence: 1.5, n: 40 }), [1.5, 40]);
  assert.deepEqual(encodeLanguageCell({ competence: 1.5, n: 40, coverage_n: 9 }), [1.5, 40, 9]);
  assert.equal(languageHeat(-5), '0.000');
  assert.equal(languageHeat(250), '1.000');
});
