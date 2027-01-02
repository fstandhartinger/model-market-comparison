// Iteration 160: four models were listed twice — once under the benchmarked family and once, benchmark-less, under a
// size-suffixed or suffix-less spelling from a managed-cloud, EU or Epoch catalog. OpenRouter's own Hugging Face ids
// show each is one model (NVIDIA-Nemotron-3-Ultra-550B-A55B, NVIDIA-Nemotron-3.5-Lightning-30B-A3B,
// Llama-4-Maverick-17B-128E-Instruct, Llama-4-Scout-17B-16E-Instruct).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertExercised, assertJoinParity, listedRow, rawCatalog } from './helpers/live-catalog.mjs';

const dataset = JSON.parse(readFileSync(new URL('../data/dataset.json', import.meta.url), 'utf8'));
const byId = new Map(dataset.models.map((m) => [m.id, m]));
const providers = (id) => new Set((byId.get(id)?.offers ?? []).map((o) => o.provider));

test('no benchmark-less twin family is left beside its canonical family', () => {
  for (const family of ['nemotron-3-ultra', 'nemotron-3.5-lightning-30b-a3b', 'llama-4-maverick-17b', 'llama-4-scout-17b']) {
    assert.deepEqual(dataset.models.filter((m) => m.family_key === family).map((m) => m.id), [], family);
  }
});

test('the twins\' offers and Epoch ECI now belong to the canonical family', () => {
  // R9.1: each twin offer is required exactly while today's raw catalog lists the row (join parity, direct platform only).
  const direct = (id, platform) => (byId.get(id)?.offers ?? []).some((o) => o.platform === platform && o.provider === platform);
  const parityChecks = [
    ['nemotron-3-ultra-550b-a55b::reasoning', 'Azure AI Foundry', listedRow(rawCatalog('azure-foundry.json'), (r) => /nemotron 3 ultra/i.test(r.model_name)), 'nemotron-3-ultra Azure AI Foundry'],
    ['llama-4-maverick::default', 'AWS Bedrock', listedRow(rawCatalog('aws-bedrock.json'), (r) => /llama 4 maverick/i.test(r.model_name)), 'llama-4-maverick AWS Bedrock'],
    ['llama-4-maverick::default', 'Azure AI Foundry', listedRow(rawCatalog('azure-foundry.json'), (r) => /llama 4 maverick/i.test(r.model_name)), 'llama-4-maverick Azure AI Foundry'],
    ['llama-4-scout::default', 'AWS Bedrock', listedRow(rawCatalog('aws-bedrock.json'), (r) => /llama 4 scout/i.test(r.model_name)), 'llama-4-scout AWS Bedrock'],
  ].filter(([id]) => byId.has(id));
  assertExercised(assert, parityChecks.map(([id, platform, row, label]) => assertJoinParity(assert, direct(id, platform), row, label)), 'twin-family offers');
  // Epoch refits ECI (2026-09-22: 146.27 → 146.2), so compare with today's capture rather than a pinned number.
  const eci = JSON.parse(readFileSync(new URL('../data/raw/epoch-eci.json', import.meta.url), 'utf8')).models.find((m) => m.source_model_name === 'Nemotron 3 Ultra');
  assert.ok(Number.isFinite(eci?.general));
  if (byId.has('nemotron-3-ultra-550b-a55b::reasoning')) {
    assert.equal(byId.get('nemotron-3-ultra-550b-a55b::reasoning').benchmarks.epoch_eci, eci.general);
  }
  // TrustedTokens delisted Lightning on 2026-10-09 (CR-354), so check the join against today's capture as for ECI:
  // a listed Lightning offer must land on the canonical family, and no twin may carry one.
  const trustedTokens = JSON.parse(readFileSync(new URL('../data/raw/trustedtokens.json', import.meta.url), 'utf8'));
  const lightningListed = trustedTokens.models.some((m) => /nemotron[- ]3\.5[- ]lightning/i.test(m.model_name ?? ''));
  assert.equal(providers('nemotron-3.5-lightning::default').has('TrustedTokens'), lightningListed);
  assert.ok(!dataset.models.some((m) => m.family_key.startsWith('nemotron-3.5-lightning') && m.id !== 'nemotron-3.5-lightning::default'
    && m.offers.some((o) => o.provider === 'TrustedTokens')));
});

test('board rows labelled Nemotron 3 Ultra without a setting stay unjoined, not withheld', () => {
  const rows = dataset.benchmark_results.observations.filter((o) => /^nemotron[- ]3[- ]ultra$/i.test(o.subject.source_id ?? ''));
  assert.ok(rows.length >= 5);
  for (const o of rows) assert.equal(o.subject.model_id, null, o.id);
  assert.ok(!dataset.models.some((m) => m.id === 'nemotron-3-ultra::default'));
});
