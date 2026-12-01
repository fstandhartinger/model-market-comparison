// The captured 410 remains useful historical evidence, but retired legacy AA
// snapshots are no longer part of the active daily live-review contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AA_LEGACY_API_RETIRED, AA_LEGACY_API_URL, aaLegacyApiRetiredMessage, isAaLegacyApiRetirement } from '../lib/aa-legacy-api.mjs';
import { RULES } from '../ops/daily/review-live.mjs';

test('the historical retirement marker identifies the exact legacy models route', () => {
  assert.ok(aaLegacyApiRetiredMessage().startsWith(`${AA_LEGACY_API_RETIRED} (HTTP 410 at ${AA_LEGACY_API_URL};`));
});

test('only a captured GET 410 of the legacy models route is classified as its retirement', () => {
  assert.equal(isAaLegacyApiRetirement({ url: AA_LEGACY_API_URL, status: 410 }), true);
  for (const receipt of [
    undefined,
    { url: AA_LEGACY_API_URL, status: 200 },
    { url: AA_LEGACY_API_URL, status: 404 },
    { url: 'https://artificialanalysis.ai/api/v2/data/media/text-to-image', status: 410 },
    { url: AA_LEGACY_API_URL, status: 410, method: 'POST' },
  ]) assert.equal(isAaLegacyApiRetirement(receipt), false);
});

test('live review omits the retired AA API and efficiency contracts while retaining Coding Agent review', () => {
  const activeContracts = Object.keys(RULES);
  assert.equal(activeContracts.includes('aa'), false);
  assert.equal(activeContracts.includes('aa_efficiency'), false);
  assert.ok(activeContracts.includes('aa_coding_current'));
  assert.doesNotMatch(JSON.stringify(RULES), /aa_intelligence_index|aa_efficiency/);
});
