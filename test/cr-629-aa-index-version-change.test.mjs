// Keep the legacy AA version parser covered for historical captures, while pinning
// that it is no longer an active daily source or freshness requirement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aaIndexPageVersions, changedAaIndexVersion } from '../lib/aa-index-version.mjs';
import { DAILY_FULL_FETCH_SOURCES, DAILY_PRICE_FETCH_SOURCES } from '../ops/daily/daily.mjs';
import { DAILY_FRESH_SOURCES, PRICES_SCOPE_FRESH_SOURCES, sourceFreshnessErrors } from '../ops/daily/policy.mjs';

const page = (...versions) => `<script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(versions.map((v, i) =>
  i === 0 ? { description: `Updated to Intelligence Index v${v}` } : { slug: 'artificial-analysis-intelligence-index', name: `Artificial Analysis Intelligence Index v${v}` })))}])</script>`;

test('legacy AA version parser still recognizes page statements for historical evidence', () => {
  assert.deepEqual(aaIndexPageVersions(page('6', '6.0', '6.0')), ['6', '6.0', '6.0']);
  assert.equal(changedAaIndexVersion(aaIndexPageVersions(page('6', '6.0', '6.0'))), '6.0');
  assert.equal(changedAaIndexVersion(['6.1']), '6.1');
  assert.equal(changedAaIndexVersion(aaIndexPageVersions(page('5.0'))), null);
  assert.equal(changedAaIndexVersion(aaIndexPageVersions(page('6.0', '5.0'))), null);
  assert.equal(changedAaIndexVersion(aaIndexPageVersions(page())), null);
  assert.throws(() => aaIndexPageVersions(''), /leaderboard page missing/);
});

test('retired AA API and token-efficiency are absent from active daily fetch and freshness requirements', () => {
  assert.deepEqual(DAILY_FULL_FETCH_SOURCES, ['da', 'or']);
  assert.deepEqual(DAILY_PRICE_FETCH_SOURCES, ['or-prices']);
  assert.deepEqual(DAILY_FRESH_SOURCES, ['designarena', 'openrouter', 'aa_coding_agents_v2_1', 'openrouter_efficiency', 'chutes_efficiency', 'epoch_eci']);
  assert.deepEqual(PRICES_SCOPE_FRESH_SOURCES, ['openrouter']);
  for (const retired of ['aa', 'artificialanalysis', 'aa_efficiency']) {
    assert.equal(DAILY_FULL_FETCH_SOURCES.includes(retired), false, `${retired} is not a full daily fetch`);
    assert.equal(DAILY_FRESH_SOURCES.includes(retired), false, `${retired} is not a full daily freshness requirement`);
  }
  assert.ok(DAILY_FRESH_SOURCES.includes('aa_coding_agents_v2_1'), 'the independent Coding Agent source remains required');
});

test('a full daily may publish without dates for the retired AA snapshots', () => {
  const day = '2026-12-01';
  const currentSources = Object.fromEntries(DAILY_FRESH_SOURCES.map((key) => [key, `${day}T08:00:00.000Z`]));
  const before = { sources: { ...currentSources, artificialanalysis: '2026-11-04', aa_efficiency: '2026-11-04T08:51:51.964Z' } };
  const after = { sources: currentSources };
  assert.deepEqual(sourceFreshnessErrors({ scope: 'full', day, before, after }), []);
});
