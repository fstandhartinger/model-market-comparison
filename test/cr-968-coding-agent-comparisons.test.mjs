import test from 'node:test';
import assert from 'node:assert/strict';
import { CODING_AGENT_VERSION, CODING_AGENT_CONTRACTS, parseCodingAgents, parseCodingAgentsWithEvidence } from '../lib/aa-coding-agents.mjs';

// Synthetic observations: a source layout move must preserve the roster and every validation gate.
const rows = Array.from({ length: 15 }, (_, i) => ({
  id: `fixture-${i}`, display: { model: `Fixture ${i}` }, agentName: 'Fixture harness',
  indexScore: 0.5, indexComponentCount: 3, evalCount: 3,
  evals: CODING_AGENT_CONTRACTS[CODING_AGENT_VERSION].components.map(datasetIndexName => ({
    datasetIndexName, mean: { reward: 0.5 }, weight: 1 / 3,
  })),
}));
function page(main = rows.slice(0, 13), comparisons = [{ modelSlug: 'fixture', modelName: 'Fixture', rows: rows.slice(13) }]) {
  const records = `a:${JSON.stringify({ title: 'Performance', description: 'Performance across the Artificial Analysis Coding Agent Index.', benchmarkRows: main })}\nb:${JSON.stringify(['$', 'HarnessComparisons', null, { comparisons }])}\n`;
  return `<span>Artificial Analysis Coding Agent Index v${CODING_AGENT_VERSION} incorporates 3 benchmarks</span>`
    + `<script>self.__next_f.push(${JSON.stringify([1, records])})</script>`;
}
const previous = () => parseCodingAgents(page(rows, []));

test('a move from the main board to harness comparisons preserves every prior identity', () => {
  const parsed = parseCodingAgents(page(), previous());
  assert.equal(parsed.count, 15);
  assert.deepEqual(parsed.rows, previous().rows);
});

test('comparison references resolve and identical cross-section observations count once', () => {
  const html = page(rows, [{ modelSlug: 'fixture', modelName: 'Fixture', rows: ['$c'] }])
    + `<script>self.__next_f.push(${JSON.stringify([1, `c:${JSON.stringify(rows[0])}\n`])})</script>`;
  assert.equal(parseCodingAgents(html, previous()).count, 15);
});

test('live review can cite the exact source extract and pointer for every collected row', () => {
  const html = page(rows.slice(0, 13), [{ modelSlug: 'fixture', modelName: 'Fixture', rows: [rows[0], '$c', rows[14]] }])
    + `<script>self.__next_f.push(${JSON.stringify([1, `c:${JSON.stringify(rows[13])}\n`])})</script>`;
  const { snapshot, evidenceById } = parseCodingAgentsWithEvidence(html, previous());
  assert.deepEqual(snapshot, previous());
  assert.deepEqual([...evidenceById.keys()], snapshot.rows.map(row => row.source_id));
  assert.deepEqual(evidenceById.get(rows[0].id), { extract: rows[0], pointer: 'benchmarkRows[0]' });
  assert.deepEqual(evidenceById.get(rows[13].id), { extract: rows[13], pointer: 'comparisons[0].rows[1]' });
});

test('missing comparison rows still fail the original roster minimum', () => {
  assert.throws(() => parseCodingAgents(page(rows.slice(0, 13), []), previous()), /incomplete scrape: 13 rows \(minimum 15\)/);
  const repeats = [{ modelSlug: 'fixture', modelName: 'Fixture', rows: rows.slice(0, 2) }];
  assert.throws(() => parseCodingAgents(page(rows.slice(0, 13), repeats), previous()), /incomplete scrape: 13 rows \(minimum 15\)/);
});

test('invalid comparison rows, components, arithmetic and conflicting identities fail closed', () => {
  for (const change of [{ id: '' }, { indexScore: 2 }, { indexScore: 0.6 }, { evals: [] }, { evalCount: 2 }, { display: {} }]) {
    const group = [{ modelSlug: 'fixture', modelName: 'Fixture', rows: [{ ...rows[13], ...change }, rows[14]] }];
    assert.throws(() => parseCodingAgents(page(rows.slice(0, 13), group), previous()), /invalid|mismatch/);
  }
  assert.throws(() => parseCodingAgents(page(rows, [{ modelSlug: 'fixture', modelName: 'Fixture', rows: [{ ...rows[0], agentName: 'Changed' }] }])), /conflicting source row/);
});

test('malformed groups, ambiguous sections and within-section duplicates fail closed', () => {
  for (const comparisons of [null, {}, [{ rows }], [{ modelSlug: 'fixture', modelName: 'Fixture', rows: '$fff' }]]) {
    assert.throws(() => parseCodingAgents(page(rows, comparisons)), /comparison|unresolved/);
  }
  assert.throws(() => parseCodingAgents(page(rows, [{ modelSlug: 'fixture', modelName: 'Fixture', rows: [rows[0], rows[0]] }])), /duplicate/);
  assert.throws(() => parseCodingAgents(page([...rows, rows[0]], [])), /duplicate/);
  const extra = `<script>self.__next_f.push(${JSON.stringify([1, 'c:{"comparisons":[]}\n'])})</script>`;
  assert.throws(() => parseCodingAgents(page() + extra), /ambiguous harness comparisons/);
});
