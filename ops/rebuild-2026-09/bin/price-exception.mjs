// Price exception for the decision-#10945 second opinion (board question #131986, deputy answer #131989, 7 Dec 2026).
//
// Why: since ~25 Nov 2026 Chutes answers every free Kimi K3 / Qwen3.8 call with HTTP 402 ("Subscription usage cap
// exceeded"), OpenRouter withdrew Nex 2.5 Pro free and Union Alpha's test ended. The scheduled whitelist is down to two
// families (z-ai GLM, DeepSeek). On 2026-12-07 00:41 one lone GLM false flag on `or` could not be resolved: the fresh
// critic of a second opinion must come from a third family, none was left, and the contract was rejected.
//
// Approved terms (#131989), enforced here and in worker-runner.mjs — all fail closed:
//   1. only `moonshotai/kimi-k3.1-pro` (no :batch or alias), through our OpenRouter key; this model's cap is
//      <= $1/M input and <= $9/M output; the global $4/M scheduled cap is unchanged for every other model;
//   2. only for a decision-#10945 second-opinion call (producer or fresh critic) and only when the normal selection
//      (free routes first, then the whitelist) found no viable model; never bulk work;
//   3. <= 10 calls per UTC day, <= USD 1 per UTC day, <= USD 5 per UTC month; the price is read from a freshly fetched
//      OpenRouter catalog at call time, never from a cache;
//   4. the month's spend is a line in the daily digest (ops/daily/daily.mjs, priceExceptionDigestLine).
import { mkdir, readFile, appendFile, rmdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MIN_WORKER_ECI, assessModel, vendorFamily } from './worker-policy.mjs';

export const PRICE_EXCEPTION_APPROVAL = 'board #131986 (deputy answer #131989, 2026-12-07)';
export const PRICE_EXCEPTION_PURPOSES = ['10945'];
export const PRICE_EXCEPTION_WORKERS = {
  'moonshotai/kimi-k3.1-pro': { max_input_per_1m: 1, max_output_per_1m: 9 },
};
export const PRICE_EXCEPTION_LIMITS = Object.freeze({ callsPerDay: 10, usdPerDay: 1, usdPerMonth: 5 });

export function priceExceptionLedgerPath(env = process.env) {
  if (env.BH_PRICE_EXCEPTION_LEDGER) return env.BH_PRICE_EXCEPTION_LEDGER;
  if (!env.HOME) throw new Error('price exception ledger: HOME is not set');
  return join(env.HOME, '.local', 'state', 'benchmarkheaven', 'price-exception-ledger.jsonl');
}

/** The only models the exception may select: exact allowlisted id, live price within its caps, Epoch ECI floor met,
 *  and a family different from every family this call must avoid (producers for a critic, --avoid-family). */
export function selectPriceExceptionWorker(catalog, dataset, { purpose, critic = false, producers = [], avoidFamilies = [], excludeModels = [], hardExcludeModels = [] } = {}) {
  if (!PRICE_EXCEPTION_PURPOSES.includes(purpose)) throw new Error(`price exception: unsupported purpose ${purpose}`);
  const avoid = new Set([...(critic ? producers.map(vendorFamily) : []), ...(avoidFamilies ?? []).filter(Boolean)]);
  const excluded = new Set([...excludeModels, ...hardExcludeModels]);
  const reasons = [];
  for (const [id, caps] of Object.entries(PRICE_EXCEPTION_WORKERS)) {
    const entry = (catalog ?? []).find((m) => m?.id === id);
    if (!entry) { reasons.push(`${id} not in the live catalog`); continue; }
    if (excluded.has(id)) { reasons.push(`${id} excluded after a recorded failure`); continue; }
    const candidate = assessModel(entry, dataset, { scheduled: true });
    if (!candidate) { reasons.push(`${id} has no usable live price`); continue; }
    if (candidate.input_per_1m > caps.max_input_per_1m || candidate.output_per_1m > caps.max_output_per_1m) {
      reasons.push(`${id} live price ${candidate.input_per_1m}/${candidate.output_per_1m} per M above its cap ${caps.max_input_per_1m}/${caps.max_output_per_1m}`); continue;
    }
    if (!Number.isFinite(candidate.epoch_eci) || candidate.epoch_eci < MIN_WORKER_ECI) { reasons.push(`${id} Epoch ECI ${candidate.epoch_eci} below ${MIN_WORKER_ECI}`); continue; }
    if (avoid.has(candidate.family)) { reasons.push(`${id} family ${candidate.family} must be avoided`); continue; }
    return { ...candidate, price_exception: { approval: PRICE_EXCEPTION_APPROVAL, purpose, caps: { ...caps }, limits: { ...PRICE_EXCEPTION_LIMITS } } };
  }
  throw new Error(`No price-exception worker available (${reasons.join('; ') || 'none configured'})`);
}

/** Conservative pre-call bound: every input byte may be up to half a token; every allowed completion token is billed. */
export function worstCaseUsd({ inputBytes, maxTokens, inputPer1m, outputPer1m }) {
  if (![inputBytes, maxTokens, inputPer1m, outputPer1m].every((v) => Number.isFinite(v) && v >= 0)) throw new Error('price exception: invalid cost bound inputs');
  return (Math.ceil(inputBytes / 2) * inputPer1m + maxTokens * outputPer1m) / 1e6;
}

/** Totals for the UTC day and month of `now`. A reservation counts at its reserved amount until it is settled. */
export function ledgerTotals(text, now = new Date()) {
  const day = now.toISOString().slice(0, 10), month = day.slice(0, 7);
  const reserved = new Map(), settled = new Map();
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    const record = JSON.parse(line); // a corrupt ledger throws: the caller refuses the call (fail closed)
    if (typeof record?.id !== 'string' || typeof record.at !== 'string') throw new Error('price exception ledger: malformed record');
    if (record.type === 'reserve') {
      if (!Number.isFinite(record.reserved_usd) || record.reserved_usd < 0) throw new Error('price exception ledger: malformed reservation');
      reserved.set(record.id, record);
    } else if (record.type === 'settle') {
      if (!Number.isFinite(record.actual_usd) || record.actual_usd < 0) throw new Error('price exception ledger: malformed settlement');
      settled.set(record.id, record.actual_usd);
    } else throw new Error('price exception ledger: unknown record type');
  }
  const totals = { day, month, calls_today: 0, usd_today: 0, calls_month: 0, usd_month: 0 };
  for (const [id, record] of reserved) {
    const usd = settled.has(id) ? settled.get(id) : record.reserved_usd;
    if (record.at.slice(0, 7) !== month) continue;
    totals.calls_month++; totals.usd_month += usd;
    if (record.at.slice(0, 10) === day) { totals.calls_today++; totals.usd_today += usd; }
  }
  return totals;
}

export function admitPriceExceptionCall(totals, reserveUsd, limits = PRICE_EXCEPTION_LIMITS) {
  if (!Number.isFinite(reserveUsd) || reserveUsd <= 0) return { ok: false, reason: 'invalid cost bound' };
  if (totals.calls_today + 1 > limits.callsPerDay) return { ok: false, reason: `daily call cap ${limits.callsPerDay} reached` };
  if (totals.usd_today + reserveUsd > limits.usdPerDay) return { ok: false, reason: `daily cap USD ${limits.usdPerDay} would be exceeded (spent ${totals.usd_today.toFixed(4)}, bound ${reserveUsd.toFixed(4)})` };
  if (totals.usd_month + reserveUsd > limits.usdPerMonth) return { ok: false, reason: `monthly cap USD ${limits.usdPerMonth} would be exceeded (spent ${totals.usd_month.toFixed(4)}, bound ${reserveUsd.toFixed(4)})` };
  return { ok: true };
}

async function readLedger(path) {
  try { return await readFile(path, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

// Protocol reviews run concurrently (D191), so check-and-reserve holds a directory lock. A lock older than 60 s is
// a crashed holder; it is removed and taken over.
async function withLock(path, fn, { waitMs = 30_000 } = {}) {
  const lock = `${path}.lock`;
  await mkdir(dirname(path), { recursive: true });
  const until = Date.now() + waitMs;
  for (;;) {
    try { await mkdir(lock); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const age = await stat(lock).then((s) => Date.now() - s.mtimeMs).catch(() => 0);
      if (age > 60_000) { await rmdir(lock).catch(() => {}); continue; }
      if (Date.now() > until) throw new Error('price exception ledger lock busy');
      await new Promise((done) => setTimeout(done, 100 + Math.floor(Math.random() * 200)));
    }
  }
  try { return await fn(); } finally { await rmdir(lock).catch(() => {}); }
}

/** Check the caps and append a reservation in one locked step. Throws (refuses the call) when a cap would be exceeded. */
export async function reservePriceExceptionCall(path, { model, purpose, reserveUsd, now = () => new Date(), limits = PRICE_EXCEPTION_LIMITS }) {
  return withLock(path, async () => {
    const at = now();
    const before = ledgerTotals(await readLedger(path), at);
    const verdict = admitPriceExceptionCall(before, reserveUsd, limits);
    if (!verdict.ok) throw new Error(`price exception refused: ${verdict.reason}`);
    const id = randomUUID();
    await appendFile(path, JSON.stringify({ type: 'reserve', id, at: at.toISOString(), model, purpose, reserved_usd: reserveUsd, approval: PRICE_EXCEPTION_APPROVAL }) + '\n');
    return { id, before };
  });
}

export async function settlePriceExceptionCall(path, id, actualUsd, { now = () => new Date(), note = null } = {}) {
  if (!Number.isFinite(actualUsd) || actualUsd < 0) throw new Error('price exception: invalid settled amount');
  await withLock(path, () => appendFile(path, JSON.stringify({ type: 'settle', id, at: now().toISOString(), actual_usd: actualUsd, ...(note ? { note } : {}) }) + '\n'));
}

/** One digest line with the month's spend, or null when the exception was not used this month. */
export async function priceExceptionDigestLine({ path = priceExceptionLedgerPath(), now = new Date() } = {}) {
  const totals = ledgerTotals(await readLedger(path), now);
  if (!totals.calls_month) return null;
  const { callsPerDay, usdPerDay, usdPerMonth } = PRICE_EXCEPTION_LIMITS;
  return `Kimi K3.1 Pro price exception (#131986): $${totals.usd_month.toFixed(4)} in ${totals.month} over ${totals.calls_month} call(s), today ${totals.calls_today} call(s) / $${totals.usd_today.toFixed(4)} (caps ${callsPerDay} calls/day, $${usdPerDay}/day, $${usdPerMonth}/month)`;
}
