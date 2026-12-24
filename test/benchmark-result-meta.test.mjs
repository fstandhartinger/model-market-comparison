import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultMeta } from '../lib/benchmark-result-meta.mjs';

test('a result page names the model, the benchmark and the value', () => {
  const m = resultMeta({ model: 'Model A (high)', benchmark: 'Bench', cohort: 'Codex', value: 71.25, unit: 'percent', higherBetter: true, basis: 'vendor_reported', date: '2026-12-01T00:00:00Z' });
  assert.equal(m.title, 'Model A (high) on Bench (Codex): 71.3%');
  assert.equal(m.description, 'Model A (high) on Bench (Codex): 71.3% (higher is better, vendor reported, 2026-12-01). With its source and the other compared models.');
});

test('no value and no direction stay unsaid; a family value is named', () => {
  assert.equal(resultMeta({ model: 'M', benchmark: 'B', value: null }).title, 'M on B');
  assert.match(resultMeta({ model: 'M', benchmark: 'B', value: 1500, unit: 'Elo', familyValue: true }).description, /1,500 Elo \(one value per model family\)/);
});
