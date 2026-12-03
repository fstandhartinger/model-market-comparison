#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { MIN_WORKER_ECI, candidateList, freeRouterCandidates, freeRouterRejections } from './worker-policy.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : Number(args[i + 1]); };
try {
  const dataset = JSON.parse(await readFile(new URL('../../../data/dataset.json', import.meta.url), 'utf8'));
  const response = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'benchmarkheaven/1.0 (+https://benchmarkheaven.com)' } });
  if (!response.ok) throw new Error(`OpenRouter catalog HTTP ${response.status}`);
  const result = candidateList((await response.json()).data, dataset, option('--min-index', MIN_WORKER_ECI), option('--limit', 10), { scheduled: true });
  // CR-66.3: the qualified, healthy free router workers the daily run tries first (empty when unreadable).
  const health = await readFile(process.env.BH_LLM_HEALTH || `${process.env.HOME}/.llm-health.json`, 'utf8').then(JSON.parse).catch(() => null);
  result.free_router = process.env.BH_WORKER_FREE_ROUTER === '1' ? freeRouterCandidates(dataset, health, { minimum: result.min_index }) : [];
  // D252: an empty `free_router` is a run-shaping fact — it decides whether the scheduled pool has a
  // free different-family critic at all — so the catalog records why each route was left out.
  result.free_router_rejected = process.env.BH_WORKER_FREE_ROUTER === '1' ? freeRouterRejections(dataset, health, { minimum: result.min_index })
    : [{ id: 'all', reasons: ['BH_WORKER_FREE_ROUTER is not 1'] }];
  if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Worker candidates — minimum Epoch ECI ${result.min_index}`);
    for (const name of ['free_router', 'free_verified', 'cheap_verified', 'free_unverified', 'excluded_too_weak']) {
      console.log(`\n${name}:`);
      for (const m of result[name]) console.log(`  ${m.id}: Epoch ECI ${m.epoch_eci ?? 'unknown'}, $${m.input_per_1m}/$${m.output_per_1m} per 1M (${m.epoch_eci_source})`);
      if (!result[name].length) console.log('  (none)');
    }
    console.log(`\n${result.note}`);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
