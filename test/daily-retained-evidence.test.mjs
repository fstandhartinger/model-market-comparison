import test from 'node:test';
import assert from 'node:assert/strict';
import { assertRetainedDate, assertRetainedCache, retainedCacheEndpoint } from '../ops/daily/review-live.mjs';

test('retained dates cannot claim the current run or a future measurement', () => {
  const start = '2026-01-02T12:00:00Z';
  assert.doesNotThrow(() => assertRetainedDate('2026-01-01T12:00:00Z', start, 'synthetic'));
  for (const date of [null, 'invalid', start, '2026-01-03T12:00:00Z']) assert.throws(() => assertRetainedDate(date, start, 'synthetic'));
});

test('retained measured cache requires marker, original date and exact prior values', () => {
  const start = '2026-01-02T12:00:00Z';
  const previous = { summary: 0, provenance: { collected_at: '2026-01-01T12:00:00Z', url: 'https://example.test/fixture' } };
  const kept = { ...previous, retained_after_failure: true };
  assert.doesNotThrow(() => assertRetainedCache(kept, previous, start, true));
  for (const cache of [previous, { retained_after_failure: true }, { ...kept, summary: 0.8 }, { ...kept, provenance: { ...previous.provenance, collected_at: start } }]) assert.throws(() => assertRetainedCache(cache, previous, start, true));
  // A first failed cache request has no retained statistic to misrepresent.
  assert.doesNotThrow(() => assertRetainedCache({ status: 'fetch_or_parse_failed' }, null, start, false));
});

test('CR-444: a retained OpenRouter cache label without a hit rate matches collector output exactly', () => {
  const page = { or_model_id: 'synthetic/m', endpoint_tag: 'openai/fast', provider: 'OpenAI', endpoint_id: 'e1', cache_read_per_1m: 0.4, cache_write_per_1m: 5,
    cache_hit_rate: null, cache_status: 'not_published_in_payload', cache_note: 'page note' };
  const prior = { ...page, cache_status: 'not_in_effective_pricing' };
  // What scripts/fetch-openrouter-efficiency.mjs stages after a partial cache fetch, after the JSON round trip.
  const staged = JSON.parse(JSON.stringify({ ...page, cache_hit_rate: prior.cache_hit_rate, cache_status: prior.cache_status, total_tokens: prior.total_tokens,
    source_provider_name: prior.source_provider_name, source_provider_slug: prior.source_provider_slug, cache_note: prior.cache_note }));
  assert.deepStrictEqual(retainedCacheEndpoint(page, prior), staged);
  assert.notDeepStrictEqual(retainedCacheEndpoint(page, prior), { ...staged, cache_status: 'available' });
  const measured = { ...prior, cache_hit_rate: 0.5, cache_status: 'available', total_tokens: 10, source_provider_name: 'OpenAI', source_provider_slug: 'openai' };
  assert.deepStrictEqual(retainedCacheEndpoint(page, measured), { ...page, cache_hit_rate: 0.5, cache_status: 'available', total_tokens: 10, source_provider_name: 'OpenAI', source_provider_slug: 'openai', cache_note: 'page note' });
});
