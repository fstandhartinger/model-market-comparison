import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { aaSpeed } from '../lib/aa-speed.mjs';

test('AA speed: the unmeasured 0 / 0 placeholder becomes null, measured values pass through', () => {
  assert.deepEqual(aaSpeed({ median_output_tokens_per_second: 0, median_time_to_first_token_seconds: 0 }), { output_tps: null, ttft_s: null });
  assert.deepEqual(aaSpeed({ median_output_tokens_per_second: 69.723, median_time_to_first_token_seconds: 118.062 }), { output_tps: 69.723, ttft_s: 118.062 });
  assert.deepEqual(aaSpeed({ median_output_tokens_per_second: '12', median_time_to_first_token_seconds: -1 }), { output_tps: null, ttft_s: null });
  assert.deepEqual(aaSpeed(undefined), { output_tps: null, ttft_s: null });
});

// CR-906/CR-933: AA speed came from the retired legacy AA feed; the published dataset carries none (the helper above
// stays for the frozen snapshot tooling).
test('dataset: the retired AA speed block is absent', async () => {
  const ds = JSON.parse(await readFile('data/dataset.json', 'utf8'));
  assert.deepEqual(ds.models.filter((m) => 'aa_speed' in m).map((m) => m.id), []);
});
