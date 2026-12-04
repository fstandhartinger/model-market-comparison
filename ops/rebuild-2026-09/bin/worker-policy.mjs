// Pure policy: transport success is not benchmark qualification.
// CR-634: AA Intelligence Index v5.0 scale. The v4.x floor of 34 maps to 23 through the monotone v4→v5 fit; on the 85
// models measured on both versions it reproduces every v4 decision but one (GPT-6.1 Terra non-reasoning, 33.5 → 30.4).
// A model with only an estimated v5 value is judged on its measured v4.x value against the old floor (critic round 2:
// the estimate near the boundary would admit six models below 34 on v4); an estimate never qualifies by itself.
export const MIN_INDEX = 23;
export const V4_MIN_INDEX = 34;
// The 1 Dec 2026 frozen overlap reproduced 43 of 44 AA qualification decisions.
// The one additional model above this floor was outside the scheduled allowlist.
export const MIN_WORKER_ECI = 152.78;
export const MAX_SCHEDULED_WORKER_PRICE = 4;
/** The value a worker is qualified on: the measured v5 value, or (estimated rows) the estimate only when its v4.x value met V4_MIN_INDEX. */
export function qualifyingAaIndex(row) {
  const value = row?.benchmarks?.aa_intelligence_index;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (row.aa_intelligence?.status !== 'estimated') return value;
  return Number.isFinite(row.aa_intelligence.v4_value) && row.aa_intelligence.v4_value >= V4_MIN_INDEX ? Math.max(value, MIN_INDEX) : null;
}
export const SMOKE_TASK = 'Return exactly one JSON object: sum is 19 + 23; missing is null because no source value was supplied; versions_equal is whether benchmark v1.4 equals benchmark v1.5. Use keys sum, missing, versions_equal. No other text.';
export const modelBase = (id) => String(id || '').replace(/:free$/, '');
export const vendorFamily = (id) => {
  const vendor = modelBase(id).replace(/^chutes\//, '').split('/')[0].toLowerCase();
  return ({ 'zai-org': 'z-ai', 'deepseek-ai': 'deepseek', moonshot: 'moonshotai' })[vendor] || vendor;
};
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
const orgKey = (s) => vendorFamily(s).replace(/[^a-z0-9]/g, '');
const price = (value) => ['string', 'number'].includes(typeof value) && String(value).trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) * 1e6 : null;

// Epoch scores a model family and attaches its score to one representative row.
// Match the exact family and vendor, including any date in the OpenRouter SKU.
function assessEpochFamily(dataset, familyKey, vendor) {
  const familyRows = (dataset?.models ?? []).filter((row) => row.family_key === familyKey);
  const scored = familyRows.filter((row) => Number.isFinite(row.benchmarks?.epoch_eci));
  const row = scored.length === 1 && familyRows.every((item) => orgKey(item.org) === orgKey(vendor)) ? scored[0] : null;
  return {
    epoch_eci: row?.benchmarks.epoch_eci ?? null,
    epoch_eci_source: row ? 'exact_family' : 'unknown',
    matched_model_ids: row ? [row.id] : [],
  };
}

export function assessModel(model, dataset, { scheduled = false } = {}) {
  const id = model.id;
  if (typeof id !== 'string' || !id.includes('/') || (id.includes(':') && !id.endsWith(':free'))) return null;
  const input = price(model.pricing?.prompt), output = price(model.pricing?.completion);
  if (input === null || output === null) return null;
  const base = modelBase(id);
  const route = {
    id, family: vendorFamily(id), free: input === 0 && output === 0,
    input_per_1m: input, output_per_1m: output, context: model.context_length ?? null,
  };
  if (scheduled) return { ...route, ...assessEpochFamily(dataset, base.split('/').pop(), base) };
  const exact = dataset.models.filter((m) => m.aa_metadata?.openrouter_api_id && modelBase(m.aa_metadata.openrouter_api_id) === base);
  let matches, join;
  if (exact.length) {
    // Include siblings too: an explicit ID on only the max row must not hide low scores.
    const families = new Set(exact.map((m) => m.family_key));
    matches = dataset.models.filter((m) => families.has(m.family_key) && m.aa_model_id);
    join = 'exact_id_and_variants';
  } else {
    const slug = norm(base.split('/').pop());
    matches = dataset.models.filter((m) => m.aa_model_id && !m.aa_metadata?.openrouter_api_id && norm(m.family_key) === slug);
    // A fallback is evidence only when the named family is unambiguous.
    if (new Set(matches.map((m) => m.org)).size > 1 || matches.some((m) => orgKey(m.org) !== orgKey(base))) matches = [];
    join = matches.length ? 'exact_family_slug' : 'unknown';
  }
  const scores = matches.map(qualifyingAaIndex).filter((v) => typeof v === 'number' && Number.isFinite(v));
  const index = scores.length && scores.length === matches.length ? Math.min(...scores) : null;
  return {
    ...route,
    aa_intelligence_index: index, aa_source: join,
    matched_model_ids: matches.map((m) => m.id).sort(),
    aa_variant_scores: matches.map((m) => ({ id: m.id, index: m.benchmarks?.aa_intelligence_index ?? null, ...(m.aa_intelligence?.status === 'estimated' ? { estimated_from_v4: m.aa_intelligence.v4_value } : {}) })),
  };
}

export function candidateList(catalog, dataset, minimum, limit = 10, { scheduled = false } = {}) {
  const floor = scheduled ? MIN_WORKER_ECI : MIN_INDEX;
  const metric = scheduled ? 'Epoch ECI' : 'AA index';
  if (minimum === undefined) minimum = floor;
  if (!Number.isFinite(minimum) || minimum < floor) throw new Error(`Minimum ${metric} must be at least ${floor}`);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Limit must be a positive integer');
  if (!Array.isArray(catalog) || !catalog.length || !Array.isArray(dataset.models) || !dataset.models.length) throw new Error('Empty or invalid catalog/dataset');
  const score = (candidate) => scheduled ? candidate.epoch_eci : candidate.aa_intelligence_index;
  const candidates = catalog
    .filter((model) => !scheduled || FLORIAN_ALLOWED_SCHEDULED_WORKERS.includes(modelBase(model.id)))
    .map((model) => assessModel(model, dataset, { scheduled })).filter(Boolean);
  const eligible = candidates.filter((model) => score(model) !== null && score(model) >= minimum
    && (!scheduled || (model.input_per_1m <= MAX_SCHEDULED_WORKER_PRICE && model.output_per_1m <= MAX_SCHEDULED_WORKER_PRICE)));
  const cost = (model) => model.input_per_1m + model.output_per_1m;
  eligible.sort((a, b) => cost(a) - cost(b) || score(b) - score(a) || a.id.localeCompare(b.id));
  return {
    metric, min_index: minimum, generated_at: new Date().toISOString(),
    free_verified: eligible.filter((model) => model.free).slice(0, limit),
    cheap_verified: eligible.filter((model) => !model.free).slice(0, limit),
    free_unverified: candidates.filter((model) => model.free && score(model) === null).slice(0, limit),
    excluded_too_weak: candidates.filter((model) => model.free && score(model) !== null && score(model) < minimum).slice(0, limit),
    note: scheduled
      ? 'Scheduled routes need an allowlisted SKU and a verified Epoch ECI from its exact vendor and model family.'
      : 'AA gate uses the conservative minimum across matched variants. Unknown models are never eligible for unattended work. :batch and other unsupported variants are excluded. Family fallback is explicitly labelled; no dated-SKU guesswork.',
  };
}

// Florian 2026-09-11: models he has explicitly authorized for unattended
// scheduled worker work. Anything else fails closed in scheduled runs — his
// cost ceilings are policy, not suggestions. Quality gates sit above this.
export const FLORIAN_ALLOWED_SCHEDULED_WORKERS = [
  'nex-agi/nex-n2.5-pro',
  'deepseek/deepseek-v4-flash-0731',
  'deepseek/deepseek-v4.1-flash',
  'z-ai/glm-5.3-flash',
  'z-ai/glm-5.3-flash-0731',
  'moonshotai/kimi-k3',
];

export function composeFlorianGate({ agent = false } = {}) {
  return {
    additionalRules:
      'Florian whitelist 2026-09-11: any paid OpenRouter candidate must be in ' +
      FLORIAN_ALLOWED_SCHEDULED_WORKERS + '. Free OpenRouter without a verified ' +
      'Epoch ECI is not enough — verified free (Nex 2.5 Pro) is preferred. Rarely ' +
      'use standout price/performance (DeepSeek V4.1 Flash, GLM-5.3 Flash). Kimi K3 ' +
      'over Chutes is the normal path (free, unlimited, not oversubscribed). ' +
      'x-ai/* is NEVER allowed unattended without explicit per-run approval.',
    allowedIds: FLORIAN_ALLOWED_SCHEDULED_WORKERS,
  };
}

// Free routes need the same allowlist and family ECI as paid routes, plus live router health.
// The configured reasoning effort still controls the actual request. Epoch's family score
// does not measure that individual effort setting.
export const FREE_ROUTER_WORKERS = [
  { id: 'chutes/moonshotai/Kimi-K3-TEE', router_model: 'fw-kimi-k3', provider_model: 'moonshotai/Kimi-K3-TEE', health: ['models', 'kimi-k3'], variant_model_id: 'kimi-k3::max', reasoning_effort: 'max', allowed_as: 'moonshotai/kimi-k3' },
  { id: 'chutes/Qwen/Qwen3.8-27B-TEE', router_model: 'fw-qwen3.8-27b', provider_model: 'Qwen/Qwen3.8-27B-TEE', health: ['models', 'qwen3.8-27b'], variant_model_id: 'qwen3.8-27b::xhigh', reasoning_effort: 'xhigh', allowed_as: null },
  { id: 'openrouter/stealth/union-alpha', router_model: 'ua-openrouter', provider_model: 'stealth/union-alpha', health: ['union_alpha', 'ua-openrouter'], variant_model_id: 'union-alpha::default', reasoning_effort: null, allowed_as: null },
];

/** Health of one router route from ~/.llm-health.json: models.<key>.usable, or a union_alpha ranked_api entry marked healthy. */
export function routerRouteHealthy(health, [block, key]) {
  if (!health || typeof health !== 'object') return false;
  if (block === 'models') return health.models?.[key]?.usable === true;
  return health.union_alpha?.available === true && (health.union_alpha.ranked_api ?? []).some((r) => r?.key === key && r.health === 'healthy');
}

// D252 (2026-09-28): why a route is *not* offered, recorded with the catalog. On 2026-09-28 the 11:23 run
// offered no free route on any of its 20 worker calls (`free_routes_offered: []` in every receipt), so the
// scheduled pool was the two paid families alone — after which the different-family critic rule left no
// pair and 28 arms retained without any reviewer. The run kept no record of *why* the free critic was
// missing, so the cause had to be reconstructed from a health file that had already been rewritten. One
// reason string per route costs nothing and makes the next such run readable from its own reports.
//
// D254 (2026-09-28) corrects the mechanism this comment first recorded. It said three `Incomplete
// completion (length)` answers *hard-excluded* `z-ai/glm-5.3-flash`; the run's own
// `workers/unavailable-models.jsonl` shows those three were filed `failure: "transport"`, which
// `hardExcludedWorkerModels` does not count, so glm carried exactly one content strike and was only ever
// soft-excluded. The run ended review at 12:16, when a single 600 s timeout soft-excluded the last
// producer as well and the producer path — unlike the critic's — has no last-resort retry. The
// misclassification is fixed in `gauntlet.mjs` (`workerFailureClass`); the two-family pool behind it is
// an owner decision and is recorded as D254.1 in PROGRESS.md.
export function freeRouterRejections(dataset, health, { workers = FREE_ROUTER_WORKERS, minimum = MIN_WORKER_ECI } = {}) {
  const out = [];
  for (const w of workers) {
    const familyKey = w.variant_model_id.split('::')[0];
    const { epoch_eci: index } = assessEpochFamily(dataset, familyKey, w.allowed_as ?? w.id);
    const reasons = [];
    if (!routerRouteHealthy(health, w.health)) reasons.push(`route not healthy in ${w.health.join('.')}`);
    if (!w.allowed_as) reasons.push('not on Florian\'s scheduled-worker whitelist');
    else if (!FLORIAN_ALLOWED_SCHEDULED_WORKERS.includes(w.allowed_as)) reasons.push(`${w.allowed_as} not on Florian's scheduled-worker whitelist`);
    if (index === null) reasons.push(`no Epoch ECI for ${familyKey}`);
    else if (index < minimum) reasons.push(`${familyKey} Epoch ECI ${index} below ${minimum}`);
    if (reasons.length) out.push({ id: w.id, reasons });
  }
  return out;
}

/** CR-66.3: qualified, healthy free router workers in health order; each shaped like an OpenRouter candidate plus `transport`. */
export function freeRouterCandidates(dataset, health, { workers = FREE_ROUTER_WORKERS, minimum = MIN_WORKER_ECI } = {}) {
  const rank = (w) => (w.health[0] === 'models' ? health?.models?.[w.health[1]]?.rank ?? 99 : -1);
  return workers.map((w) => {
    const familyKey = w.variant_model_id.split('::')[0];
    return { id: w.id, family: vendorFamily(w.id), free: true, input_per_1m: 0, output_per_1m: 0, context: null,
      ...assessEpochFamily(dataset, familyKey, w.allowed_as ?? w.id),
      transport: 'router', router_model: w.router_model, provider_model: w.provider_model, reasoning_effort: w.reasoning_effort, allowed_as: w.allowed_as,
      healthy: routerRouteHealthy(health, w.health), _rank: rank(w) };
  }).filter((c) => c.healthy && c.allowed_as && FLORIAN_ALLOWED_SCHEDULED_WORKERS.includes(c.allowed_as) && c.epoch_eci !== null && c.epoch_eci >= minimum)
    .sort((a, b) => a._rank - b._rank || a.id.localeCompare(b.id))
    .map(({ _rank, ...c }) => c);
}

// CR-73.4 (2026-09-18): which role a free route is spent on.
// Measured on the 17 Sep 13:36 baseline (`ops/daily/PROFILE-CR73.md`): 24 critic calls took 90.9 min and $0.041,
// 22 producer calls 5.8 min and $0.019. Only one free route qualifies (Kimi K3, AA 43.8), and the different-family
// critic rule means it can serve only one of the two roles per packet. Spent on the producer it saves ~0.1 min a
// call; spent on the critic it saves ~4.6 min a call and removes the run's whole paid critic chain. So a producer
// takes the free route only when the paid pool has nothing viable — the route is never lost, only ordered last.
// `any` restores the CR-66.3 order (free first for both roles) for a run that wants it.
export const FREE_ROUTE_ROLES = ['critic', 'any'];
export function freeRouteRole(value = process.env.BH_WORKER_FREE_ROUTE_ROLE) {
  if (value === undefined || value === null || value === '') return 'critic';
  if (!FREE_ROUTE_ROLES.includes(value)) throw new Error(`Unsupported free-route role ${value}`);
  return value;
}

/** A receipt-legible route label: the transport plus the exact route the call went out on (CR-73.4). */
export function routeLabel(candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  if (candidate.transport === 'router') return `router:${candidate.router_model ?? 'unknown'}`;
  if (candidate.transport === 'opencode') return 'opencode:chutes';
  return 'openrouter';
}

export function selectModel(catalog, dataset, { model, critic = false, producers = [], avoidFamilies = [], smokeTest = false, maxPricePer1M = Infinity, excludeModels = [], hardExcludeModels = [], scheduled = false, freeRouter = [], freeRouteRole: role = 'critic' } = {}) {
  if (typeof maxPricePer1M !== 'number' || maxPricePer1M <= 0 || Number.isNaN(maxPricePer1M)) throw new Error('Invalid worker price ceiling');
  for (const list of [excludeModels, hardExcludeModels]) {
    if (!Array.isArray(list) || list.some((m) => typeof m !== 'string' || !m.includes('/'))) throw new Error('Invalid excluded worker model IDs');
  }
  const excluded = new Set([...excludeModels, ...hardExcludeModels]);
  if (model && excluded.has(model)) throw new Error('Pinned worker is excluded after a recorded failure');
  const avoid = new Set(producers.map(vendorFamily));
  // bh-daily-collectors-fix (7 Oct 2026, decision #10945): a second-opinion producer must come from a different
  // vendor family than the producer whose flag it re-examines. Applies to any role; a pinned model must satisfy it too.
  const avoidFamily = new Set((Array.isArray(avoidFamilies) ? avoidFamilies : []).filter(Boolean));
  if (critic && (!producers.length || producers.some((id) => !id.includes('/')))) throw new Error('Critic requires explicit producer model IDs (or valid last-successful producer state)');
  if (critic && smokeTest) throw new Error('Smoke tests cannot certify a critic round');
  if (smokeTest && !model) throw new Error('Smoke tests require an explicitly pinned model');
  const floor = scheduled ? MIN_WORKER_ECI : MIN_INDEX;
  const candidates = candidateList(catalog, dataset, floor, catalog.length, { scheduled });
  if (scheduled) maxPricePer1M = Math.min(maxPricePer1M, MAX_SCHEDULED_WORKER_PRICE);
  // CR-66.3: qualified free router workers are offered only to scheduled calls with no pinned model.
  // CR-73.4: with `freeRouteRole: 'critic'` (the default) a producer sees them last instead of first, so the one
  // qualifying free route stays available to the critic it saves 40x more time on. Nothing is removed from the pool.
  if (!FREE_ROUTE_ROLES.includes(role)) throw new Error(`Unsupported free-route role ${role}`);
  const offeredFree = scheduled && !model ? freeRouter.filter((route) => route.transport === 'router'
    && FLORIAN_ALLOWED_SCHEDULED_WORKERS.includes(route.allowed_as) && Number.isFinite(route.epoch_eci) && route.epoch_eci >= floor) : [];
  const freeFirst = role === 'any' || critic;
  const rankedCandidates = [...(freeFirst ? offeredFree : []), ...candidates.free_verified, ...candidates.cheap_verified, ...(freeFirst ? [] : offeredFree)];
  const candidate = model ? assessModel(catalog.find((m) => m.id === model) || {}, dataset, { scheduled })
    : rankedCandidates.find((m) => !excluded.has(m.id) && m.input_per_1m <= maxPricePer1M && m.output_per_1m <= maxPricePer1M && (!critic || !avoid.has(m.family)) && !avoidFamily.has(m.family));
  if (!candidate) throw new Error('No supported viable worker model found');
  if (avoidFamily.has(candidate.family)) throw new Error('Worker belongs to a vendor family this call must avoid');
  if (candidate.input_per_1m > maxPricePer1M || candidate.output_per_1m > maxPricePer1M) throw new Error('Worker price exceeds configured ceiling');
  if (critic && avoid.has(candidate.family)) throw new Error('Critic must belong to a different vendor family than every producer');
  const score = scheduled ? candidate.epoch_eci : candidate.aa_intelligence_index;
  if (score !== null && score < floor) throw new Error(`Model is below ${scheduled ? 'Epoch ECI' : 'AA'} ${floor}`);
  if (!Number.isFinite(score) && !smokeTest) throw new Error('Unscored model: only the fixed known-answer --smoke-test is allowed');
  if (smokeTest && (candidate.input_per_1m > 2 || candidate.output_per_1m > 2)) throw new Error('Smoke-test price exceeds the $2 per million token ceiling');
  if (scheduled && !FLORIAN_ALLOWED_SCHEDULED_WORKERS.includes(candidate.transport === 'router' ? candidate.allowed_as : modelBase(candidate.id))) {
    throw new Error(`Scheduled model ${candidate.id} not in Florian's authorized scheduled-worker set`);
  }
  return candidate;
}

// A transient critic transport failure should not make a bounded run
// impossible when the whitelist has only one remaining different family. Keep
// producer failures excluded; only a critic may retry its excluded pool, and
// only after the normal selection has no viable scheduled candidate.
// D199 (2026-09-25): "transient" was never enforced, and the relaxation is unbounded — it re-offers
// every paid model the run has excluded, whatever it was excluded for, on every later call. Measured on
// the 00:41 run: `z-ai/glm-5.3-flash` was struck off as critic at 01:14 and then answered **57 more**
// critic calls, failing every one of them (wrong round, wrong hash, incomplete coverage), because it was
// the only different-family critic left on the scheduled whitelist. All 22 score batches published
// nothing and the step spent 73 minutes. `hardExcludeModels` is the bound: the caller, which is the only
// side that knows *why* a route was excluded, names the routes whose failures were the model's own
// answers rather than the transport's, and those stay excluded even here.
export function selectModelForWorker(catalog, dataset, options = {}) {
  try { return selectModel(catalog, dataset, options); }
  catch (error) {
    if (options.scheduled && options.critic && options.excludeModels?.length && error.message === 'No supported viable worker model found') {
      // 2026-09-17 (CR-67.3): a failed free router route stays excluded. Re-offering it cost the 06:07 run three
      // 300 s router timeouts and ~20 slow max-effort critic calls, and the benchmark step ran out of time.
      const freeIds = new Set((options.freeRouter ?? []).map((c) => c.id));
      const hard = new Set(options.hardExcludeModels ?? []);
      return selectModel(catalog, dataset, { ...options, excludeModels: options.excludeModels.filter((id) => freeIds.has(id) || hard.has(id)) });
    }
    throw error;
  }
}

export function validateCompletion(body, requested) {
  if (body?.error) throw new Error('Provider returned an API error');
  if (typeof body?.model !== 'string' || modelBase(body.model) !== modelBase(requested)) throw new Error('Provider returned an unexpected or missing model ID');
  const choice = body.choices?.[0];
  if (choice?.finish_reason !== 'stop') throw new Error(`Incomplete completion (${choice?.finish_reason || 'missing finish reason'})`);
  if (typeof choice.message?.content !== 'string' || !choice.message.content.trim()) throw new Error('Empty completion');
  return choice.message.content.trim();
}

// D218 (2026-09-26): a non-OK completion used to be reported as its bare status, and the provider's own
// sentence — the only part that says what to do about it — was discarded unread. Two engines read the same
// "OpenRouter completion HTTP 402" on 2026-09-26 and reached opposite conclusions (an empty account; an
// intermittent, request-shaped fault), because neither could see the body. OpenRouter states the cause
// outright: a 400 answers "you requested about 900000001 tokens (1 of text input, 900000000 in the output)",
// and a 402 names the credit shortfall. `source-health.md` clips a reason at 160 characters, so the excerpt
// is bounded to fit and flattened to one line; a cause has to survive that clip, which a status alone does
// not need to.
export const PROVIDER_ERROR_EXCERPT = 160;

/** The provider's message, flattened to one bounded line. Never throws; returns '' when there is nothing to say. */
export function providerErrorDetail(bodyText) {
  if (typeof bodyText !== 'string' || !bodyText.trim()) return '';
  let message = '';
  try {
    const parsed = JSON.parse(bodyText);
    const candidate = parsed?.error?.message ?? (typeof parsed?.error === 'string' ? parsed.error : null) ?? parsed?.message;
    if (typeof candidate === 'string') message = candidate;
  } catch { /* not JSON — the raw text is the best we have */ }
  const flat = (message || bodyText)
    // A key never appears in an error body, but this string is written to receipts and to Florian's digest.
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-[redacted]')
    // Provider text is data, never instructions or layout: one line, no control characters.
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > PROVIDER_ERROR_EXCERPT ? `${flat.slice(0, PROVIDER_ERROR_EXCERPT - 1)}…` : flat;
}

/** `<label> completion HTTP <status>`, plus the provider's own reason when it gave one. */
export function completionErrorMessage(label, status, bodyText) {
  const detail = providerErrorDetail(bodyText);
  return `${label} completion HTTP ${status}${detail ? `: ${detail}` : ''}`;
}
