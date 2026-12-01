// 1 Dec 2026: once a publication collector is retired, its prior failure no longer
// creates stale-source alerts. Other collectors keep the ordinary handoff/card path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planNotifications } from '../ops/daily/policy.mjs';
import { RETIRED_COLLECTORS, updateCollectorHealth, staleSources } from '../ops/daily/source-health.mjs';

test('the retired AA collector is removed while unrelated stale collectors still escalate normally', () => {
  assert.match(RETIRED_COLLECTORS['fetch-aa'], /legacy Data API fields retired/);
  const state = updateCollectorHealth({ collectors: {
    'fetch-aa': { last_ok: '2026-11-04', failing_since: '2026-11-05', last_error: 'HTTP 410' },
    'fetch-openrouter': { last_ok: '2026-11-27', failing_since: '2026-11-28', last_error: 'HTTP 500' },
  } }, [], '2026-12-01');
  assert.deepEqual(Object.keys(state.collectors), ['fetch-openrouter']);

  const stale = staleSources({ collectors: state.collectors, day: '2026-12-01' });
  assert.deepEqual(stale.map((item) => item.id), ['fetch-openrouter']);
  const plan = planNotifications({ status_ok: true, stale_sources: stale, now: Date.parse('2026-12-01T07:20:00Z') });
  assert.ok(plan.sends.some((item) => item.kind === 'collector-handoff'));
});
