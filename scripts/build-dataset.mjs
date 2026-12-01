#!/usr/bin/env node
// Merge all raw data sources into a single normalized dataset.json.
// Output shape is documented in data/SCHEMA.md and consumed by the DB seeder
// (scripts/seed-db.mjs) and as the app's bundled fallback dataset.
import { aaKeyFrozen, stickyAaFamilyKey } from "../lib/aa-identity.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { cacheReadPriceOutliers } from "../lib/effective-cost.mjs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { aaSpeed } from "../lib/aa-speed.mjs";
import { collapseDuplicateEndpoints, perMillion } from "../lib/openrouter-endpoints.mjs";
import { normalizeOpenRouterPriceOverrides } from "../lib/openrouter-pricing.mjs";
import { deterministicFamilyRepresentative } from "../lib/family-representative.mjs";
import { stableHuggingFaceId, sameHuggingFaceModel } from "../lib/huggingface-identity.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const RAW = join(__dirname, "..", "data", "raw");
const OUT = join(__dirname, "..", "data", "dataset.json");

const readJSON = async (f) => JSON.parse(await readFile(join(RAW, f), "utf8"));
const readData = async (f) => JSON.parse(await readFile(join(__dirname, "..", "data", f), "utf8"));
const rawFileSha256 = async (f) => createHash("sha256").update(await readFile(join(RAW, f))).digest("hex");

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------
function stripVendor(s) {
  let x = s.trim().replace(/^~/, "");
  // OpenRouter ids are always author/model. Strip any author, not a brittle
  // allow-list: a fixed list previously split 18 benchmark/price identities
  // such as stepfun/step-3.7-flash and inclusionai/ling-2.6.
  if (x.includes("/")) x = x.slice(x.indexOf("/") + 1);
  return x.replace(OPENROUTER_SERVING_SUFFIX_RE, "");
}

// OpenRouter lists ":free" and (since 2026-12-03) ":tee" SKUs as separate catalog entries of the SAME model: same
// canonical_slug and repository, served free of charge or inside a confidential-compute enclave. They are serving
// tiers, not other models, so the identity strips them (CR-923, daily self-heal 2026-12-03: z-ai/glm-5.3-flash:tee
// lost its only offer because its id never matched the AA row's exact alias, and deepseek/deepseek-v4.1-flash-1017:tee
// minted a phantom "-tee" family). Offers keep the raw SKU id (see the provider-scope key below), and the tee flag
// still follows TEE_OR_PROVIDERS only: a SKU name is not a reviewed confidential-compute claim.
const OPENROUTER_SERVING_SUFFIX_RE = /:(?:free|tee)$/i;
const stableOpenRouterId = (id) => String(id || "").replace(/^~/, "").replace(OPENROUTER_SERVING_SUFFIX_RE, "");

const REASONING_CONFIG_RE = /\b(?:non[- ]?reasoning|reasoning|adaptive|thinking|x\s?high|xhigh|high|medium|low|minimal|max)(?:\s+effort)?\b/i;
const SERVING_ANNOTATION_RE = /^(?:fireworks|azure direct|eu data zone|short context|long context|fast mode|none)$/i;
const REASONING_PROVENANCE_RE = /^(?:.*\bfallback|based on\b.*)$/i;
const PRICING_TIER_ANNOTATION_RE = /^(?:[<>≤≥]=?\s*)?\d+(?:\.\d+)?\s*[km](?:\s+(?:input|tokens?))?$/i;

function pricingTier(rawName) {
  const annotations = [...String(rawName || "").matchAll(/\(([^)]*)\)/g)].map((match) => match[1].trim());
  for (const annotation of annotations) {
    if (/short context/i.test(annotation)) return "short_context";
    if (/long context/i.test(annotation)) return "long_context";
    const threshold = annotation.match(/^([<>≤≥]=?)\s*(\d+(?:\.\d+)?)\s*([km])/i);
    if (threshold) {
      const comparator = threshold[1].includes(">") || threshold[1].includes("≥") ? "above" : "up_to";
      return `${comparator}_${threshold[2]}${threshold[3].toLowerCase()}_input`;
    }
  }
  return null;
}

function routeType(rawName) {
  const annotations = [...String(rawName || "").matchAll(/\(([^)]*)\)/g)].map((match) => match[1].trim());
  if (annotations.some((value) => /^fireworks$/i.test(value))) return "fireworks";
  if (annotations.some((value) => /^azure direct$/i.test(value))) return "azure_direct";
  return null;
}

// Reasoning / effort variant detection.
function detectVariant(raw) {
  // AA expresses reasoning effort in parenthetical qualifiers. Restricting the
  // detector to those qualifiers avoids treating product names such as MiniMax,
  // Mistral Medium and Qwen Max as effort variants.
  const s = [...raw.matchAll(/\(([^)]*)\)/g)]
    .map((match) => match[1])
    .filter((value) => REASONING_CONFIG_RE.test(value) || /\bnone\b/i.test(value))
    .join(" ")
    .toLowerCase();
  if (!s) return "default";
  const effort = [
    [/x ?high|xhigh/, "xhigh"],
    [/max effort|\bmax\b/, "max"],
    [/high effort|\bhigh\b/, "high"],
    [/\bmedium\b/, "medium"],
    [/\bminimal\b/, "minimal"],
    [/\blow\b/, "low"],
  ].find(([re]) => re.test(s))?.[1];
  if (/non[- ]?reasoning|\bnone\b/.test(s)) return effort ? `non-reasoning-${effort}` : "non-reasoning";
  if (effort) return effort;
  if (/adaptive/.test(s)) return "adaptive";
  if (/thinking/.test(s)) return "thinking";
  if (/\breasoning\b/.test(s)) return "reasoning";
  return "default";
}

// Reduce a raw model label to a canonical family key + display name + org.
function normalizeFamily(rawName, orgHint, { aaAnnotationIdentity = false } = {}) {
  let x = stripVendor(rawName);
  // Drop only benchmark configuration and serving annotations. Identity-bearing
  // tokens such as instruct/chat/thinking/fast/preview, Vision and release
  // revisions (2512/2507/0528/0905/0613) must survive normalization.
  x = x.replace(/\(([^)]*)\)/g, (_match, annotation) => {
    if (SERVING_ANNOTATION_RE.test(annotation.trim()) || PRICING_TIER_ANNOTATION_RE.test(annotation.trim())) return " ";
    if (REASONING_CONFIG_RE.test(annotation) && !aaAnnotationIdentity) return " ";
    if (REASONING_CONFIG_RE.test(annotation)) {
      // An AA reasoning annotation can also name a distinct SKU: AA lists "GPT-6 Sol (Daybreak Blue, max)"
      // next to "GPT-6 Sol (Max)" (9 Oct 2026). Drop the effort and the provenance notes
      // ("Default Fallback", "Based on GLM-5.2"), keep any other comma part as identity. AA names only:
      // benchmark-board labels such as "Claude Opus 4.6 (120K, High)" keep joining their family.
      const identity = annotation.split(",").map((part) => part.trim())
        .filter((part) => part && !REASONING_CONFIG_RE.test(part) && !REASONING_PROVENANCE_RE.test(part));
      return ` ${identity.join(" ")} `;
    }
    return ` ${annotation} `;
  });
  // unify version dashes: 4-8 -> 4.8 ; k2-6 stays handled below
  x = x.replace(/(\d)[-_](\d)\b/g, "$1.$2");
  // normalize separators
  x = x.toLowerCase().replace(/[^a-z0-9.+]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  // family-specific cleanups
  x = x
    .replace(/^claude-/, "claude-")
    .replace(/^gpt-?/, "gpt-")
    .replace(/kimi-k2(\d)/, "kimi-k2.$1")
    .replace(/^minimax-(\d)/, "minimax-m$1"); // "MiniMax 2.7" → minimax-m2.7
  // collapse trailing version separators
  x = x.replace(/\.$/, "");
  const familyKey = canonFamily(x || rawName.toLowerCase());
  // display name: title-ish from the cleaned key
  return { familyKey, org: canonOrg(orgHint || guessOrg(familyKey)) };
}

// Families that should be merged into a canonical key (alias -> canonical).
const FAMILY_ALIASES = {
  "claude-fable": "claude-fable-5",
  "claude-opus": "claude-opus-4.8",
  "claude-sonnet": "claude-sonnet-4.6",
  "claude-4.1-opus": "claude-opus-4.1",
  "claude-4.5-opus": "claude-opus-4.5",
  "claude-4.6-opus": "claude-opus-4.6",
  "claude-4.5-sonnet": "claude-sonnet-4.5",
  "claude-4.6-sonnet": "claude-sonnet-4.6",
  "claude-4.5-haiku": "claude-haiku-4.5",
  // AA's Coding Agent Index drops the "Claude" prefix (e.g. "Opus 4.8", "Sonnet 4.6").
  "opus-4.8": "claude-opus-4.8", "opus-4.7": "claude-opus-4.7", "opus-4.6": "claude-opus-4.6", "opus-4.5": "claude-opus-4.5",
  "sonnet-5": "claude-sonnet-5", "sonnet-4.6": "claude-sonnet-4.6", "sonnet-4.5": "claude-sonnet-4.5",
  "opus-5": "claude-opus-5", "fable-5": "claude-fable-5", "fable-5.1": "claude-fable-5.1", "haiku-4.5": "claude-haiku-4.5",
  // Provider-prefixed product labels from managed-cloud catalogs must join the
  // benchmark/OpenRouter family rather than creating a second model.
  "cohere-command-a": "command-a",
  "cohere-command-a-plus": "command-a+",
  "command-a-plus": "command-a+",
  // Audited cross-catalog aliases. These spellings differ only by an omitted
  // architecture/serving suffix; release and mode suffixes are intentionally
  // not aliased here.
  "gemma-3-27b": "gemma-3-27b-it",
  "gemma-4-26b": "gemma-4-26b-a4b-it",
  "gemma-4-26b-a4b": "gemma-4-26b-a4b-it",
  "gemma-4-31b": "gemma-4-31b-it",
  "qwen3-235b": "qwen3-235b-a22b",
  "qwen3.5-397b": "qwen3.5-397b-a17b",
  "qwen3.6-35b": "qwen3.6-35b-a3b",
  "qwen3-coder-30b": "qwen3-coder-30b-a3b",
  "qwen3-next-80b": "qwen3-next-80b-a3b",
  "qwen3-235b-a22b-instruct-2507": "qwen3-235b-a22b-2507-instruct",
  "nemotron-nano-3-30b": "nemotron-3-nano-30b-a3b",
  "nemotron-3-nano-30b": "nemotron-3-nano-30b-a3b",
  // One model each, named with and without the size suffix. OpenRouter lists
  // nvidia/nemotron-3-ultra-550b-a55b as "Nemotron 3 Ultra" (HF
  // NVIDIA-Nemotron-3-Ultra-550B-A55B) and nvidia/nemotron-3.5-lightning as
  // NVIDIA-Nemotron-3.5-Lightning-30B-A3B; Meta's Llama 4 Maverick and Scout are
  // the 17B-active 128E / 16E instruct models that Bedrock and Azure call "17B".
  "nemotron-3-ultra": "nemotron-3-ultra-550b-a55b",
  "nemotron-3.5-lightning-30b-a3b": "nemotron-3.5-lightning",
  "llama-4-maverick-17b": "llama-4-maverick",
  "llama-4-scout-17b": "llama-4-scout",
  "devstral-2": "devstral-2-123b",
  // 2026-11-12 (self-heal): OpenRouter's mistralai/mistral-large-2407 now carries HF
  // mistralai/Mistral-Large-Instruct-2407, the checkpoint AA names for "Mistral Large 2
  // (Jul '24)", so the HF join folds it into mistral-large-2-jul-24. Pinned here so the
  // family no longer flips whenever OpenRouter blanks or restores that HF field.
  "mistral-large-2407": "mistral-large-2-jul-24",
  "mistral-small-3.2": "mistral-small-3.2-24b",
  // Managed-cloud catalogs write "Kimi K2.5 Thinking" without parentheses, so the
  // reasoning mode leaks into the family key and creates a benchmark-less twin
  // family. K2 Thinking stays its own family (distinct OpenRouter model).
  "kimi-k2.5-thinking": "kimi-k2.5",
  "kimi-k2.6-thinking": "kimi-k2.6",
};
const canonFamily = (k) => {
  const exact = FAMILY_ALIASES[k];
  if (exact) return exact;
  const stripped = k
    .replace(/^writer-(palmyra(?:-|$))/, "$1")
    .replace(/^perplexity-(sonar(?:-|$))/, "$1")
    .replace(/^nvidia-(nemotron(?:-|$))/, "$1");
  return FAMILY_ALIASES[stripped] || stripped;
};

// OpenRouter-routed providers that genuinely run inference inside a hardware TEE
// (confidential compute). Their offers are flagged tee:true so the "TEE only" filter
// surfaces them alongside Chutes' first-party TEE listing.
const TEE_OR_PROVIDERS = new Set(["Phala"]);

// Non-text / non-LLM modalities to exclude from the comparison.
const EXCLUDE_RE = /(vision-only|embed|rerank|moderation|ocr|guard|^openrouter\/(?:free|auto|fusion|bodybuilder|pareto-code)$)/i;
// A moving generic alias is not a stable model identity. Its current price can
// be compared only after the upstream catalog names the concrete model version.
const AMBIGUOUS_MODEL_RE = /^~?[^/]+\/[^/]*latest$/i;

// R4.4 (Florian, 2026-09-12): "Faustregel ist ungefähr die top 20 der AA Index charts
// sollten da drin sein" — the featured set is no longer a hand-maintained regex but is
// DERIVED from the Artificial Analysis Intelligence Index, so it cannot drift away from
// the chart it claims to follow and no model has to be added by hand after a release.
//
// Rule, in full:
//   * rank distinct model families by the best AA Intelligence Index across their variants
//     (the reasoning-effort variants of one family are one entry, as in the AA chart);
//   * deprecated families are not eligible — a shortlist of recommended models must not
//     recommend something the vendor has retired;
//   * the top FEATURED_TOP_N families are featured;
//   * FEATURED_PINS are featured regardless of rank. Florian named DeepSeek V4.1 Flash
//     explicitly, so it stays featured even if a release pushes it past rank 20.
// This supersedes the earlier house rule "Gemini is intentionally NOT featured": the
// top-20 rule is the newer instruction, and it is applied without exceptions for vendors.
// Recorded in PROGRESS.md so Florian can overrule it.
const FEATURED_TOP_N = 20;
const FEATURED_PINS = new Set(["deepseek-v4.1-flash"]);

/** Returns { featured:Set<family_key>, ranking:[{family_key, aa_intelligence_index, rank, reason}] }. */
function selectFeaturedFamilies(rows) {
  const best = new Map();
  for (const row of rows) {
    if (row.deprecated === true) continue;
    const value = row.benchmarks?.aa_intelligence_index;
    if (value == null || !Number.isFinite(value)) continue;
    const seen = best.get(row.family_key);
    if (seen == null || value > seen) best.set(row.family_key, value);
  }
  const ranked = [...best.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([family_key, aa_intelligence_index], i) => ({ family_key, aa_intelligence_index, rank: i + 1 }));
  const featured = new Set(ranked.slice(0, FEATURED_TOP_N).map((r) => r.family_key));
  for (const pin of FEATURED_PINS) if (best.has(pin)) featured.add(pin);
  const listing = ranked
    .filter((r) => featured.has(r.family_key))
    .map((r) => ({ ...r, reason: r.rank <= FEATURED_TOP_N ? "aa_intelligence_top_n" : "pinned" }));
  const missingPins = [...FEATURED_PINS].filter((pin) => !best.has(pin));
  return { featured, listing, missingPins };
}

// Canonicalize vendor names that arrive spelled differently across sources.
const ORG_ALIASES = {
  "Z AI": "Z.ai", "ZAI": "Z.ai", "Zhipu": "Z.ai", "Zhipu AI": "Z.ai",
  "Kimi": "Moonshot AI", "Moonshot": "Moonshot AI",
  "Meta Llama": "Meta", "Meta-Llama": "Meta",
  "Alibaba Cloud": "Alibaba", "Qwen": "Alibaba",
  "MistralAI": "Mistral", "Mistral AI": "Mistral",
  "xAI (Grok)": "xAI", "X AI": "xAI", "SpaceXAI": "xAI", "SpaceXSI": "xAI",
  "Z.AI": "Z.ai", "z-ai": "Z.ai",
  "Nvidia": "NVIDIA", "Meta Llama": "Meta", "meta-llama": "Meta",
  "Amazon Bedrock": "Amazon", "Google AI": "Google", "Google AI Studio": "Google",
  "Microsoft Azure": "Microsoft",
  "Nous": "Nous Research", "ByteDance": "ByteDance Seed",
};
function canonOrg(org) { return ORG_ALIASES[org] || org; }

function guessOrg(key) {
  if (key.startsWith("claude") || key.includes("fable") || key.includes("opus") || key.includes("sonnet") || key.includes("haiku")) return "Anthropic";
  if (key.startsWith("gpt") || key.includes("o3") || key.includes("o4") || key.includes("gpt-oss")) return "OpenAI";
  if (key.startsWith("kimi")) return "Moonshot AI";
  if (key.startsWith("glm")) return "Z.ai";
  if (key.startsWith("minimax")) return "MiniMax";
  if (key.startsWith("mimo")) return "Xiaomi";
  if (key.startsWith("deepseek")) return "DeepSeek";
  if (key.startsWith("gemini") || key.startsWith("gemma")) return "Google";
  if (key.startsWith("grok")) return "xAI";
  if (key.startsWith("sonar")) return "Perplexity";
  if (key.startsWith("palmyra")) return "Writer";
  if (key.startsWith("nemotron")) return "NVIDIA";
  if (key.startsWith("llama")) return "Meta";
  if (key.startsWith("mistral") || key.includes("magistral") || key.includes("ministral") || key.includes("pixtral") || key.includes("devstral")) return "Mistral";
  if (key.startsWith("qwen")) return "Alibaba";
  if (key.startsWith("nova") || key.startsWith("titan")) return "Amazon";
  if (key.startsWith("command")) return "Cohere";
  if (key.startsWith("phi")) return "Microsoft";
  if (key.startsWith("codestral")) return "Mistral";
  if (key.startsWith("composer")) return "Cursor";
  if (key.startsWith("reka")) return "Reka AI";
  if (key.startsWith("magnum")) return "Anthracite";
  if (key.startsWith("remm")) return "Undi95";
  if (key.startsWith("mythomax")) return "Gryphe";
  // D172.2: two board-only families used to read "Other". Muse Spark is Meta's (OpenRouter names every
  // catalog row "Meta: Muse Spark …"; AA scores muse-spark-1.3::max as Meta) — the board's "Max" product
  // name is what keeps this row in its own family. SWE-1.x is Cognition's (cognition.com/blog/swe-1-7:
  // "Today, we're launching SWE-1.7, the most capable model we've trained so far"), and the board scores it
  // under Cognition's own Devin CLI harness.
  if (key.startsWith("muse-spark")) return "Meta";
  if (key.startsWith("swe-1.")) return "Cognition AI";
  return "Other";
}

function openRouterOrg(model) {
  const fromName = String(model.name || "").match(/^([^:]+):\s/)?.[1];
  if (fromName) return canonOrg(fromName);
  const author = String(model.id || "").replace(/^~/, "").split("/")[0];
  const authorAliases = {
    anthropic: "Anthropic", openai: "OpenAI", google: "Google", qwen: "Alibaba",
    alibaba: "Alibaba", "meta-llama": "Meta", mistralai: "Mistral", "x-ai": "xAI",
    deepseek: "DeepSeek", moonshotai: "Moonshot AI", nvidia: "NVIDIA", cohere: "Cohere",
    amazon: "Amazon", microsoft: "Microsoft", perplexity: "Perplexity", writer: "Writer",
    xiaomi: "Xiaomi", "z-ai": "Z.ai", minimax: "MiniMax",
    rekaai: "Reka AI", "anthracite-org": "Anthracite", undi95: "Undi95", gryphe: "Gryphe",
    // OpenRouter prints no "Vendor: " prefix for Pareto, so without this its lab reads "Other".
    // Unbiased is the brand Circuit & Chisel, Inc. publishes it under (data/raw/provider-meta.json).
    unbiased: "Unbiased",
  };
  return authorAliases[author.toLowerCase()] || guessOrg(stripVendor(model.id || ""));
}

// A few provider catalogs omit an unambiguous checkpoint suffix even though
// their product page identifies the served SKU. Keep this source-specific so a
// benchmark label such as "(Reasoning)" is not globally rewritten to Instruct.
function normalizeCatalogFamily(model, platform) {
  const notes = String(model.notes || "");
  const explicitId = notes.match(/\bid\s+([a-z0-9][a-z0-9._/+:-]*)/i)?.[1];
  // Scaleway's audited snapshot has a fixed "EUR prices; model-slug; modality"
  // note format. Do not apply a generic trailing-semicolon heuristic: words
  // such as "coding"/"reasoning" in other catalogs are not model ids.
  const scalewayId = platform === "Scaleway" ? notes.match(/^[^;]+;\s*([^;]+)/)?.[1]?.trim() : null;
  const documentedId = explicitId || scalewayId;
  let identity = model.tee_model_id || model.model_id || documentedId || model.model_name;
  identity = String(identity)
    .replace(/-tee$/i, "")
    .replace(/-(?:fp8|bf16|fp4|mxfp4)(?:-dynamic)?$/i, "")
    .replace(/[.,;:]$/, "");
  const normalized = normalizeFamily(identity, model.provider_org);
  const catalogAliases = {
    "qwen3-235b-a22b-2507": "qwen3-235b-a22b-2507-instruct",
    "qwen3-next-80b-thinking": "qwen3-next-80b-a3b-thinking",
    "qwen3-next-80b-instruct": "qwen3-next-80b-a3b-instruct",
    "hermes-4-405b": "hermes-4-llama-3.1-405b",
    "hermes-4-70b": "hermes-4-llama-3.1-70b",
    "meta-llama-3.3-70b-instruct": "llama-3.3-70b-instruct",
    "gemma-3-27b-it": "gemma-3-27b-instruct",
    "mistral-small-3.2-24b": "mistral-small-3.2-24b-instruct",
    "mistral-small-3.2-24b-instruct-2506": "mistral-small-3.2-24b-instruct",
    "devstral-2-123b-instruct-2512": "devstral-2-123b",
    "mistral-nemo-instruct-2407": "mistral-nemo",
  };
  const platformAliases = {
    Scaleway: { "mistral-medium-3.5-128b": "mistral-medium-3.5" },
    Chutes: { "gemma-4-31b-turbo": "gemma-4-31b-it" },
  };
  const familyKey = platformAliases[platform]?.[normalized.familyKey]
    || catalogAliases[normalized.familyKey]
    || normalized.familyKey;
  return { ...normalized, familyKey, catalogIdentity: identity, platform };
}

// Pretty family display name from key.
// Words whose casing the vendor sets and plain title-casing gets wrong. Without this the
// featured list on /about read "Deepseek V4.1 Flash" while the table two clicks away said
// "DeepSeek V4.1 Flash" — the same model, spelled two ways on one site.
const BRAND_CASE = {
  deepseek: "DeepSeek", minimax: "MiniMax", openai: "OpenAI", xai: "xAI",
  qwen: "Qwen", mimo: "MiMo", nanbeige: "Nanbeige", llama: "Llama",
  mistral: "Mistral", nvidia: "NVIDIA",
};
const BRAND_PREFIX_RE = new RegExp(`^(${Object.keys(BRAND_CASE).join("|")})(?=[0-9])`);

function familyDisplay(key) {
  return key
    .split("-")
    .map((w) => {
      if (BRAND_CASE[w]) return BRAND_CASE[w];
      // "qwen3.8" / "nanbeige4.1": a brand glued to its version number. Without this the
      // version branch below shouts the whole token ("QWEN3.8"), and the featured list on
      // /about ends up spelling a model differently from the table two clicks away.
      const brand = w.match(BRAND_PREFIX_RE);
      if (brand) return BRAND_CASE[brand[1]] + w.slice(brand[1].length);
      if (/^v?\d/.test(w) || w.includes(".")) return w.toUpperCase().replace("V", "V");
      if (["gpt", "glm"].includes(w)) return w.toUpperCase();
      if (w === "oss") return "OSS";
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ")
    .replace(/\bK2\.(\d)/i, "K2.$1");
}

// Open-weights heuristic.
// D172.3: the heuristic calls a model open-weights unless its lab is known to publish none, so a lab nobody had
// classified made SWE-1.7 Lightning Max wear the "open weights" badge and pass the "Open models only" filter.
// Cognition publishes no weights: its launch post offers SWE-1.7 only inside Devin (cognition.com/blog/swe-1-7),
// the board row carries no Hugging Face id, and huggingface.co/api/models?author=cognition returned an empty list
// (checked 2026-09-22). gpt-oss and gemma stay the named exceptions to this same "closed by default" rule.
const CLOSED_ORGS = new Set(["Anthropic", "OpenAI", "Google", "xAI", "Amazon", "Cognition AI"]);
const CLOSED_FAMILY_RE = /^(command(?:-|$)|sonar(?:-|$)|palmyra(?:-|$)|magistral-medium(?:-|$)|codestral(?:-|$)|mistral-medium-(?:3|3\.1)(?:-|$)|mistral-large$|mai(?:-|$)|composer(?:-|$)|raptor-mini(?:-|$)|yoda(?:-|$))/;
const isOpenWeights = (org, key) => {
  if (key.includes("gpt-oss") || key.includes("gemma")) return true;
  if (CLOSED_FAMILY_RE.test(key)) return false;
  return !CLOSED_ORGS.has(org);
};

// The public AA feed currently contains two demonstrably incorrect repository
// URLs (the model names and repository sizes disagree). Preserve the source URL
// for auditability, but use the verified checkpoint identity for joins and for
// the generated dataset so an 8B/12B checkpoint cannot contaminate a 70B/4B row.
const AA_HF_URL_CORRECTIONS = {
  "aa83359a-d804-4f0b-b5bf-dc637711c26f": {
    url: "https://huggingface.co/meta-llama/Meta-Llama-3-70B-Instruct",
    reason: "AA source points Llama 3 Instruct 70B at the 8B repository",
  },
  "222fb320-6e55-4672-846a-b6d5a24a45f4": {
    url: "https://huggingface.co/google/gemma-3-4b-it",
    reason: "AA source points Gemma 3 4B Instruct at the 12B repository",
  },
  "24d8fdfe-6241-424e-b7b7-1b6efb06e4fb": {
    url: "https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL",
    license_name: "MIT",
    license_url: "https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL/blob/main/README.md",
    reason: "AA had not yet published repository/licence metadata at release; Xiaomi's official model card declares MIT",
  },
};

// Release-day cross-catalog corrections are keyed by AA UUID and require an
// exact OpenRouter product id. This avoids family/name joins, which would also
// match the separately priced UltraSpeed and Flash products.
const AA_OPENROUTER_ID_CORRECTIONS = {
  "24d8fdfe-6241-424e-b7b7-1b6efb06e4fb": {
    id: "xiaomi/mimo-v2.6-pro",
    reason: "AA had not yet published its OpenRouter id at release; OpenRouter's public catalog lists the exact MiMo-V2.6-Pro product",
  },
};

// These source feeds publish a bare product identity even though AA's model
// leaderboard names the same default-thinking configuration explicitly. Keep
// the mapping fail-closed and source-auditable: GLM-5.2 thinking is enabled by
// default, Z.ai's official quickstart uses reasoning_effort=max, and both the
// Coding Agent and DesignArena feeds identify the tested products only by their
// bare GLM-5.x names. The non-reasoning AA rows remain separate configurations.
const BARE_BENCHMARK_VARIANT_TARGETS = new Map([
  ["glm-5.1", "reasoning"],
  ["glm-5.2", "max"],
]);

function attachEpochEci(modelRows, epochEci) {
  const rowsByFamily = new Map();
  for (const row of modelRows) {
    if (!rowsByFamily.has(row.family_key)) rowsByFamily.set(row.family_key, []);
    rowsByFamily.get(row.family_key).push(row);
  }
  const mapped = [], unmatched = [], ambiguous = [];
  for (const source of epochEci.models || []) {
    let familyKey = normalizeFamily(source.source_model_name, source.organization || undefined).familyKey;
    // Epoch spells some Qwen releases "Qwen 3.8 Max" where every other source (and Epoch's own "Qwen3.8 Max (0902)",
    // "Qwen3.7-Max") writes "Qwen3.8"; only a Qwen name that finds no family as written is retried without the space.
    if (!rowsByFamily.has(familyKey) && /^Qwen \d/.test(source.source_model_name)) {
      familyKey = normalizeFamily(source.source_model_name.replace(/^Qwen (\d)/, "Qwen$1"), source.organization || undefined).familyKey;
    }
    const familyRows = rowsByFamily.get(familyKey) || [];
    if (!familyRows.length) { unmatched.push(source.source_model_name); continue; }
    const target = deterministicFamilyRepresentative(familyKey, familyRows);
    if (!target) { ambiguous.push({ source_model_name: source.source_model_name, family_key: familyKey }); continue; }
    if (target.benchmarks.epoch_eci != null && target.benchmarks.epoch_eci !== source.general) {
      throw new Error(`Epoch ECI attachment collision: ${source.source_model_name} → ${target.id}`);
    }
    target.benchmarks.epoch_eci = source.general;
    target.benchmarks.epoch_eci_software = source.software;
    target.epoch_eci_attachment_note = `Epoch AI publishes ECI at model/family scope. General ECI and the software-engineering refit are attached once to ${target.id}, the deterministic family representative used by collapsed comparisons; this does not assert that Epoch tested this exact effort setting.`;
    mapped.push({ source_model_name: source.source_model_name, family_key: familyKey, target_id: target.id, software_benchmark_count: source.software_benchmark_count });
  }
  return { mapped, unmatched, ambiguous };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
const models = new Map(); // rowId -> model row
const families = new Map(); // familyKey -> { offers:[], designarena:{}, copilot:null, meta }

function family(key, org, metadata = {}) {
  const normalizedOrg = canonOrg(org || "Other");
  if (!families.has(key)) {
    families.set(key, {
      familyKey: key, familyName: familyDisplay(key), org: normalizedOrg,
      offers: [], copilot: null, openWeights: metadata.openWeights,
    });
  }
  const fam = families.get(key);
  if ((fam.org === "Other" || !fam.org) && normalizedOrg !== "Other") fam.org = normalizedOrg;
  if (typeof metadata.openWeights === "boolean" && typeof fam.openWeights !== "boolean") {
    fam.openWeights = metadata.openWeights;
  }
  return fam;
}

function emptyModel({ familyKey, fam, id, displayName, variant = "default", openWeights, releaseDate = null }) {
  return {
    id: id || `${familyKey}::${variant}`,
    family_key: familyKey,
    family_name: fam.familyName,
    display_name: displayName || fam.familyName,
    org: fam.org,
    variant,
    open_weights: typeof openWeights === "boolean" ? openWeights : (fam.openWeights ?? isOpenWeights(fam.org, familyKey)),
    release_date: releaseDate,
    benchmarks: {}, aa_reference_price: {}, aa_speed: {}, offers: [], designarena: {}, copilot: null,
  };
}

function num(x) {
  if (x == null || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}


function offerRunsInEu(offer, meta = {}) {
  if (typeof offer.eu_hosted === "boolean") return offer.eu_hosted;
  const notes = offer.notes || "";
  if (/outside the eu data boundary|excluded from the eu data boundary|us-served|served region:\s*(us|uk)/i.test(notes)) return false;
  const region = String(offer.region || "").toLowerCase();
  if (region === "us" || region === "uk" || region.startsWith("us-") || region.startsWith("uk-")) return false;
  if (region === "eu" || region.startsWith("eu-") || region.startsWith("europe-")
      || /\b(eu cross-region|swedencentral|westeurope|francecentral|germanywestcentral|polandcentral|spaincentral)\b/.test(region)) return true;
  // OpenRouter exposes no region field. A provider-level EU flag may be used
  // only for an audited provider whose public serverless fleet itself is EU
  // hosted (not merely EU-capable via a separate dedicated/BYOC product).
  return offer.platform === "OpenRouter" && region === "global" && meta.openrouter_eu_hosted === true;
}

// CR-329.1: where a direct catalog's prices were read. Order: the row's own price_source, the snapshot's listing_url, a
// first-party URL named in its `source` line ("Scaleway … — scaleway.com/en/pricing/…"), the documented price page.
const DIRECT_PRICE_PAGES = {
  "AWS Bedrock": "https://aws.amazon.com/bedrock/pricing/",
  "Azure AI Foundry": "https://prices.azure.com/api/retail/prices",
  "Google Vertex AI": "https://cloud.google.com/vertex-ai/generative-ai/pricing",
  Anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
};
function directPriceSource(platform, src, m) {
  if (m?.price_source?.url) return { ...m.price_source, date: m.price_source.date || src.collected_at || null };
  const named = String(src.source || "").match(/\b((?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s,;()]*)/i)?.[1];
  const url = src.listing_url || (named ? `https://${named.replace(/^https?:\/\//, "")}` : null) || DIRECT_PRICE_PAGES[platform]
    || String(src.method || "").match(/https?:\/\/[^\s,;)'"`]+/)?.[0] || null;
  return url ? { url, date: src.collected_at || null } : null;
}

async function build() {
  // Discovery artifacts must retain valid version identities and source evidence
  // even before phase 05 adds their scores to the consumer dataset.
  await import('./validate-benchmark-registry.mjs');
  const aa = await readJSON("artificialanalysis.json");
  // CR-634: AA Intelligence Index v5.0 (Florian, card #19017). The v4.x snapshot of 2026-10-27 is frozen beside it: it feeds
  // the labelled v4→v5 estimates for models AA has not rescored, and the Coding/Math Index AA withdrew with v5.
  const aaV4 = await readJSON("artificialanalysis-v4.json");
  const aaEfficiencyV4 = await readJSON("aa-efficiency-v4.json");
  const { aaIntelligenceRecords, frozenV4IndexValues } = await import("../lib/aa-index-surrogate.mjs");
  const aaIntelligence = aaIntelligenceRecords({ current: aa, frozenV4: aaV4 });
  const aaFrozenV4 = frozenV4IndexValues(aaV4);
  if (!aaIntelligence.fit.comparable) console.warn(`! AA v4→v5 fit failed its gate (${aaIntelligence.fit.reason}); v4-only models get no AA Intelligence value`);
  console.log(`AA Intelligence Index v${aa.index_version}: ${[...aaIntelligence.byId.values()].filter((r) => r.status === "measured").length} measured, ${[...aaIntelligence.byId.values()].filter((r) => r.status === "estimated").length} estimated from v4 (isotonic fit on ${aaIntelligence.fit.bridge_count} models, leave-one-out MAE ${aaIntelligence.fit.loo?.mae?.toFixed(2) ?? "n/a"})`);
  const da = await readJSON("designarena.json");
  const or = await readJSON("openrouter.json");
  const aaEfficiency = await readJSON("aa-efficiency.json");
  const openrouterEfficiency = await readJSON("openrouter-efficiency.json");
  const chutesEfficiency = await readJSON("chutes-efficiency.json");
  const aws = await readJSON("aws-bedrock.json");
  const azure = await readJSON("azure-foundry.json");
  const vertex = await readJSON("google-vertex.json").catch(() => ({ models: [] }));
  const nebius = await readJSON("nebius.json").catch(() => ({ models: [] }));
  const inceptron = await readJSON("inceptron.json").catch(() => ({ models: [] }));
  const scaleway = await readJSON("scaleway.json").catch(() => ({ models: [] }));
  const ionos = await readJSON("ionos.json").catch(() => ({ models: [] }));
  const mistral = await readJSON("mistral.json").catch(() => ({ models: [] }));
  const tensorx = await readJSON("tensorx.json").catch(() => ({ models: [] }));
  const chutes = await readJSON("chutes.json").catch(() => ({ models: [] }));
  const ovhcloud = await readJSON("ovhcloud.json").catch(() => ({ models: [] }));
  const stackit = await readJSON("stackit.json").catch(() => ({ models: [] }));
  const tSystems = await readJSON("t-systems-llm-hub.json").catch(() => ({ models: [] }));
  const trustedtokens = await readJSON("trustedtokens.json").catch(() => ({ models: [] }));
  const providerMeta = await readJSON("provider-meta.json").catch(() => ({ providers: {} }));
  const dataPolicy = await readJSON("openrouter-data-policy.json").catch(() => ({ providers: [] }));
  const epochEci = await readJSON("epoch-eci.json");
  const codingAgents = await readJSON("aa-coding-agents.json").catch(() => ({ rows: [] }));
  // CR-545/CR-760: four separate dated identities. v1.4 feeds the Composite, v1.5 and v2.0 are frozen at
  // their last captures, v2.1 is the current board. None is ever combined with another.
  const frozenCodingAgents = await readJSON("aa-coding-agents-v1.5.json");
  const frozenCodingAgentsV20 = await readJSON("aa-coding-agents-v2.0.json");
  const currentCodingAgents = await readJSON("aa-coding-agents-v2.1.json");
  if (codingAgents.version !== "1.4" || frozenCodingAgents.version !== "1.5" || frozenCodingAgentsV20.version !== "2.0"
    || currentCodingAgents.version !== "2.1"
    || frozenCodingAgents.rows.length !== frozenCodingAgents.count
    || frozenCodingAgentsV20.rows.length !== frozenCodingAgentsV20.count
    || currentCodingAgents.rows.length !== currentCodingAgents.count) {
    throw new Error("Coding Agent snapshot versions/counts are invalid; Composite requires the retained v1.4 snapshot");
  }
  const copilot = await readJSON("github-copilot.json");
  const claude = await readJSON("claude-code.json");

  // --- ArtificialAnalysis: benchmark + reference pricing, per exact variant ---
  // The public leaderboard metadata is authoritative for weights/licensing and
  // for its exact OpenRouter id. Never infer those fields from the lab name.
  const aaOrCandidates = new Map();
  const aaHfCandidates = new Map();
  // AA renames keep the published id (lib/aa-identity.mjs, 17 Sep 2026).
  const aaNaturalKey = (m) => {
    const meta = m.metadata || {};
    const named = normalizeFamily(m.name, m.model_creator?.name, { aaAnnotationIdentity: true });
    const routed = meta.openrouter_api_id ? normalizeFamily(meta.openrouter_api_id, m.model_creator?.name) : null;
    return routed && /(?:^|-)(?:thinking|instruct)(?:-|$)/.test(routed.familyKey) ? routed.familyKey : named.familyKey;
  };
  const publishedAa = new Map(); // AA UUID → { family_key, display_name } as last published
  const publishedFreezes = new Map(); // AA UUID → the recorded freeze of a renamed model's key
  let knownFreezes = false;
  try {
    const published = JSON.parse(await readFile(OUT, "utf8"));
    for (const row of published.models || []) if (row.aa_model_id && row.family_key) publishedAa.set(row.aa_model_id, { family_key: row.family_key, display_name: row.display_name });
    knownFreezes = Array.isArray(published.aa_key_freezes);
    for (const freeze of published.aa_key_freezes || []) publishedFreezes.set(freeze.aa_model_id, freeze);
  } catch { /* first build: nothing published yet */ }
  const stickyRowIds = new Set();
  const naturalRowIds = new Map(aa.models.map((m) => [`${aaNaturalKey(m)}::${detectVariant(m.name)}`, m.id]));
  const aaRenames = [];
  const aaKeyFreezes = [];
  for (const m of aa.models) {
    const meta = m.metadata || {};
    const hfCorrection = AA_HF_URL_CORRECTIONS[m.id] || null;
    const openRouterCorrection = AA_OPENROUTER_ID_CORRECTIONS[m.id] || null;
    const openRouterId = openRouterCorrection?.id || meta.openrouter_api_id || null;
    const huggingfaceUrl = hfCorrection?.url || meta.huggingface_url || null;
    const named = normalizeFamily(m.name, m.model_creator?.name, { aaAnnotationIdentity: true });
    const routed = meta.openrouter_api_id ? normalizeFamily(meta.openrouter_api_id, m.model_creator?.name) : null;
    // AA sometimes writes a serving checkpoint as a parenthetical config while
    // OpenRouter exposes it as the product id. Thinking/Instruct are priced as
    // distinct SKUs, so use that exact identity when the source provides it.
    const routeDefinesProduct = routed && /(?:^|-)(?:thinking|instruct)(?:-|$)/.test(routed.familyKey);
    let familyKey = routeDefinesProduct ? routed.familyKey : named.familyKey;
    const org = named.org;
    const variant = detectVariant(m.name);
    // Only a rename by AA sticks: the published name differs. Our own normalization/alias changes and a route-defined
    // Thinking/Instruct product still take effect; an id already taken this build falls back to the natural key.
    const published = publishedAa.get(m.id);
    const frozen = aaKeyFrozen({ publishedKey: published?.family_key, publishedName: published?.display_name, currentName: m.name,
      publishedNaturalKey: published ? normalizeFamily(published.display_name, m.model_creator?.name, { aaAnnotationIdentity: true }).familyKey : null,
      publishedFreeze: publishedFreezes.get(m.id), knownFreezes });
    if (frozen && !routeDefinesProduct && !stickyRowIds.has(`${published.family_key}::${variant}`)) {
      const stickyKey = stickyAaFamilyKey({ aaId: m.id, naturalKey: familyKey, variant, publishedKey: published.family_key, naturalRowIds });
      if (stickyKey !== familyKey) {
        aaRenames.push(`${m.name}: ${familyKey} → ${stickyKey}`); 
        // The freeze is recorded, not re-inferred next time: once AA's name and the key agree again
        // (the name is published as it now reads), nothing in the data would show the rename.
        aaKeyFreezes.push({ aa_model_id: m.id, family_key: stickyKey, natural_key: familyKey, aa_name: m.name,
          frozen_since: publishedFreezes.get(m.id)?.frozen_since ?? new Date().toISOString().slice(0, 10) });
        familyKey = stickyKey; stickyRowIds.add(`${stickyKey}::${variant}`);
      }
    }
    const rowId = `${familyKey}::${variant}`;
    const ev = m.evaluations || {};
    const pr = m.pricing || {};
    const fam = family(familyKey, org, { openWeights: meta.is_open_weights === true });
    if (models.has(rowId)) {
      throw new Error(`Artificial Analysis normalization collision: ${rowId} (${models.get(rowId).display_name} / ${m.name})`);
    }
    models.set(rowId, {
      id: rowId,
      family_key: familyKey,
      family_name: fam.familyName,
      display_name: m.name,
      org,
      variant,
      open_weights: meta.is_open_weights === true,
      release_date: m.release_date || null,
      deprecated: meta.deprecated === true,
      aa_model_id: m.id || null,
      aa_metadata: {
        available: typeof meta.is_open_weights === "boolean",
        is_open_weights: meta.is_open_weights ?? null,
        deprecated: meta.deprecated ?? null,
        is_reasoning: typeof meta.is_reasoning === "boolean" ? meta.is_reasoning : null,
        commercial_allowed: typeof meta.commercial_allowed === "boolean" ? meta.commercial_allowed : null,
        license_name: hfCorrection?.license_name || meta.license_name || null,
        license_url: hfCorrection?.license_url || meta.license_url || null,
        huggingface_url: huggingfaceUrl,
        source_huggingface_url: hfCorrection ? (meta.huggingface_url || null) : undefined,
        metadata_correction: hfCorrection?.reason,
        openrouter_api_id: openRouterId,
        source_openrouter_api_id: openRouterCorrection ? (meta.openrouter_api_id || null) : undefined,
        openrouter_metadata_correction: openRouterCorrection?.reason,
        context_window_tokens: num(meta.context_window_tokens),
        ...(meta.retained_fields ? { retained_fields: meta.retained_fields } : {}),
      },
      benchmarks: {
        // CR-634: v5.0 measured, else the labelled v4→v5 estimate (row.aa_intelligence says which); Coding and Math
        // Index are the frozen v4.x measurements (AA withdrew both with v5.0).
        aa_intelligence_index: aaIntelligence.byId.get(m.id)?.value ?? null,
        aa_coding_index: aaFrozenV4.get(m.id)?.aa_coding_index ?? null,
        aa_math_index: aaFrozenV4.get(m.id)?.aa_math_index ?? null,
        aa_livecodebench: num(ev.livecodebench),
        aa_scicode: num(ev.scicode),
        aa_terminalbench_hard: num(ev.terminalbench_hard),
        aa_tau2: num(ev.tau2),
        aa_gpqa: num(ev.gpqa),
        aa_mmlu_pro: num(ev.mmlu_pro),
        // Newer AA evaluation suites (2026-07): kept alongside the legacy fields
        // so recent models (e.g. Kimi K3) don't lose their only measured values.
        aa_terminalbench_v2_1: num(ev.terminalbench_v2_1),
        aa_hle: num(ev.hle),
        aa_lcr: num(ev.lcr),
        aa_tau_banking: num(ev.tau_banking),
      },
      aa_intelligence: aaIntelligence.byId.get(m.id) ?? null,
      aa_reference_price: {
        input_per_1m: num(pr.price_1m_input_tokens),
        output_per_1m: num(pr.price_1m_output_tokens),
        blended_3to1: num(pr.price_1m_blended_3_to_1),
      },
      // AA's 0 / 0 marks "not speed-tested"; it must not render as "0 t/s".
      aa_speed: aaSpeed(m),
      offers: [],
      designarena: {},
      copilot: null,
    });
    if (openRouterId) {
      const orId = stableOpenRouterId(openRouterId);
      if (!aaOrCandidates.has(orId)) aaOrCandidates.set(orId, new Set());
      aaOrCandidates.get(orId).add(familyKey);
    }
    if (huggingfaceUrl) {
      const hfId = stableHuggingFaceId(huggingfaceUrl);
      if (!aaHfCandidates.has(hfId)) aaHfCandidates.set(hfId, new Set());
      aaHfCandidates.get(hfId).add(familyKey);
    }
  }
  if (aaRenames.length) console.warn(`! AA renamed ${aaRenames.length} published model(s); kept their published ids: ${aaRenames.join("; ")}`);

  // Use an AA → OpenRouter join only when all AA rows agree on one product
  // identity. Known upstream ambiguities (for example GPT-5.2 vs Codex and
  // dated Mistral Large releases sharing one id) fall back to OpenRouter's own
  // canonical id rather than contaminating either family.
  const aaOrFamily = new Map();
  const ambiguousAaOrIds = [];
  for (const [orId, keys] of aaOrCandidates) {
    if (keys.size === 1) aaOrFamily.set(orId, [...keys][0]);
    else ambiguousAaOrIds.push({ orId, families: [...keys].sort() });
  }
  const aaHfFamily = new Map();
  const ambiguousAaHfIds = [];
  for (const [hfId, keys] of aaHfCandidates) {
    if (keys.size === 1) aaHfFamily.set(hfId, [...keys][0]);
    else ambiguousAaHfIds.push({ hfId, families: [...keys].sort() });
  }

  // --- Intelligence.ai / DesignArena: preserve each board/model identity ---
  const designArenaByFamily = new Map();
  const designArenaAliases = {
    // Backward-compatible fallback for snapshots created before registry
    // metadata was captured alongside the leaderboard rows.
    "claude-opus-4.5-20251101": "claude-opus-4.5",
    "claude-sonnet-4.5-20250929": "claude-sonnet-4.5",
  };
  for (const [board, payload] of Object.entries(da.leaderboards)) {
    for (const row of payload.data) {
      const registryMeta = da.model_registry?.[row.modelId] || null;
      const sourceDisplayName = registryMeta?.display_name || row.modelId;
      const normalized = normalizeFamily(sourceDisplayName).familyKey;
      const familyKey = designArenaAliases[normalized] || normalized;
      family(familyKey, guessOrg(familyKey), {
        openWeights: typeof registryMeta?.open_source === "boolean" ? registryMeta.open_source : undefined,
      });
      if (!designArenaByFamily.has(familyKey)) designArenaByFamily.set(familyKey, {});
      const entries = designArenaByFamily.get(familyKey);
      // 2026-09-16 (CR-28.2): the registry's display name sometimes states the exact effort
      // Intelligence.ai tested ("GPT-6 Astra (xhigh)", "GPT-5.6 Sol (Medium)"). That is published
      // identity, not a guess, so it is kept here and joins that exact catalog configuration at
      // attachment time. Two efforts of one family therefore no longer overwrite each other —
      // before this, `gpt-5.6-sol` (Medium) and `gpt-5.6-sol-xhigh` competed for one slot on
      // battle count and the loser's result vanished.
      const statedVariant = detectVariant(sourceDisplayName);
      const key = statedVariant === "default" ? board : `${board}\u0000${statedVariant}`;
      const prev = entries[key];
      // Keep the highest-battle entry if a board happens to publish aliases of one configuration.
      if (!prev || (row.battles || 0) > (prev.battles || 0)) {
        entries[key] = { board, statedVariant: statedVariant === "default" ? null : statedVariant,
          entry: { elo: num(row.elo), winRate: num(row.winRate), battles: num(row.battles), modelId: row.modelId } };
      }
    }
  }

  // --- OpenRouter: per-provider token offers ---
  // Targeted offer corrections for verifiably mislabeled upstream meters (manual.json
  // offer_overrides; each carries a documented primary source). Keyed or_model_id::tag.
  const offerOverrides = new Map();
  try {
    const manualForOverrides = await readJSON("manual.json");
    for (const o of manualForOverrides.offer_overrides || []) {
      offerOverrides.set(`${o.or_model_id}::${o.endpoint_tag}`, o);
    }
  } catch { /* no manual file */ }
  const orIdsByFamily = new Map();
  const openRouterRoutes = [];
  // CR-788: when OpenRouter withdraws every route of a model (19 Nov 2026: openai/gpt-5.2-chat lost its only
  // route, Azure), the row stays as an unpriced benchmark subject if a published benchmark join targets it,
  // so its verified scores are not withheld. Only families of models whose endpoints the retained snapshot
  // records as withdrawn qualify; no offer is kept or invented.
  const withdrawnOpenRouterIds = new Set((or.withdrawals?.endpoints || []).map((e) => e.model_id));
  const benchmarkIdentityMap = await readJSON("benchmarks/identity-map.json");
  const benchmarkJoinTargets = new Set((benchmarkIdentityMap.entries || []).map((e) => e.model_id));
  const joinedFamily = (familyKey) => [...benchmarkJoinTargets].some((id) => id.startsWith(`${familyKey}::`));
  for (const m of or.models) {
    const outputs = m.architecture?.output_modalities || [];
    // This is a language-model comparison: multimodal INPUT is fine, but image,
    // audio or video OUTPUT products are separate products and are excluded.
    if (!outputs.includes("text") || outputs.some((mode) => mode !== "text")) continue;
    if (EXCLUDE_RE.test(m.id) || EXCLUDE_RE.test(m.name || "") || AMBIGUOUS_MODEL_RE.test(m.id)) continue;
    if (m.expiration_date && String(m.expiration_date) < String(or.collected_at)) continue;
    // OpenRouter now lists ":batch" SKUs as separate pseudo-models (async batch service
    // tier at ~50% price). Like the flex/priority endpoint meters they are service tiers,
    // not competing models — without this skip 26 phantom "-batch" families entered the
    // catalog (gpt-5.5-batch, claude-fable-5-batch, …).
    if (/:batch$/i.test(m.id)) continue;

    const stableOrId = stableOpenRouterId(m.id);
    const stableCanonicalSlug = stableOpenRouterId(m.canonical_slug);
    const own = normalizeFamily(m.id, openRouterOrg(m));
    // A matching repository is a stronger permanent identity than an old AA
    // OpenRouter alias (notably Gemma 3n preview vs final).
    const hfMappedFamily = aaHfFamily.get(stableHuggingFaceId(m.hugging_face_id));
    const mappedFamily = hfMappedFamily || aaOrFamily.get(stableOrId) || aaOrFamily.get(stableCanonicalSlug);
    const familyKey = mappedFamily || own.familyKey;
    const org = mappedFamily ? [...models.values()].find((row) => row.family_key === familyKey)?.org || own.org : own.org;
    const pricedEndpoints = (m.endpoints || []).filter((e) => num(e.pricing?.prompt) != null || num(e.pricing?.completion) != null);
    if (!pricedEndpoints.length) {
      if (withdrawnOpenRouterIds.has(m.id) && joinedFamily(familyKey)) {
        const subjectFamily = family(familyKey, org, { openWeights: typeof m.hugging_face_id === "string" && m.hugging_face_id.trim().length > 0 });
        subjectFamily.benchmarkSubjectOnly = true;
        // CR-827: keep the withdrawn model's own OpenRouter identity (catalog id and canonical slug, as
        // OpenRouter still lists them) so OpenRouter's own benchmark runs of that permaslug keep joining
        // the subject row. Without it the join index (lib/openrouter-benchmark-scores.mjs familyIndex)
        // only sees offers, which a withdrawn model no longer has, and its published runs drop out.
        // Identity only: no offer, price or endpoint is kept or invented.
        if (!subjectFamily.withdrawnOpenRouterIdentities) subjectFamily.withdrawnOpenRouterIdentities = new Map();
        subjectFamily.withdrawnOpenRouterIdentities.set(m.id, { id: m.id, canonical_slug: m.canonical_slug ?? null });
      }
      continue;
    }

    const hasPublishedWeights = typeof m.hugging_face_id === "string" && m.hugging_face_id.trim().length > 0;
    const fam = family(familyKey, org, { openWeights: hasPublishedWeights });
    fam.contextWindowTokens = Math.max(fam.contextWindowTokens || 0, num(m.context_length) || 0) || null;
    if (!fam.openrouterModelIds) fam.openrouterModelIds = new Set();
    fam.openrouterModelIds.add(m.id);
    if (!orIdsByFamily.has(familyKey)) orIdsByFamily.set(familyKey, new Set());
    orIdsByFamily.get(familyKey).add(stableOrId);
    openRouterRoutes.push({
      familyKey, id: m.id, canonicalSlug: m.canonical_slug || null,
      name: m.name || familyDisplay(familyKey), org,
      openWeights: hasPublishedWeights,
      huggingFaceId: m.hugging_face_id || null,
      contextLength: num(m.context_length),
    });

    for (const { endpoint: e, physical_endpoints: physicalEndpoints, alternates } of collapseDuplicateEndpoints(pricedEndpoints)) {
      const inP = num(e.pricing?.prompt);
      const outP = num(e.pricing?.completion);
      const tag = String(e.tag || "");
      // Skip non-standard service meters. OpenRouter lists OpenAI/xAI/Google "flex"
      // (async/derated, 50% price) and "priority" (2-2.5x price) meters as separate
      // endpoints of the same model. They are service tiers, not competing offers —
      // ingesting them made the flex meter win "cheapest OpenAI price" and display
      // half the real standard API price (e.g. GPT-5.6 Sol $2.50/$15 instead of $5/$30).
      if (/(?:^|\/)(?:flex|priority|batch)(?:\/|$)/i.test(tag)) continue;
      const euRoute = /(?:^|\/)(?:eu(?:rope)?|eu-[a-z0-9-]+|europe(?:-[a-z0-9-]+)?|swedencentral)(?:\/|$)/i.test(tag);
      const override = offerOverrides.get(`${m.id}::${tag}`);
      const priceOverrides = normalizeOpenRouterPriceOverrides(e.pricing?.overrides);
      // An explicit source schedule supersedes a manually-curated base-price override: applying a
      // peak rate to every hour would erase the upstream route's off-peak price window.
      const manualOverride = override && priceOverrides.length === 0 ? override : null;
      fam.offers.push({
        source: "OpenRouter",
        provider: e.provider_name || "Unknown",
        platform: "OpenRouter",
        input_per_1m: manualOverride ? manualOverride.input_per_1m : (perMillion(e.pricing?.prompt)),
        output_per_1m: manualOverride ? manualOverride.output_per_1m : (perMillion(e.pricing?.completion)),
        ...(manualOverride ? { notes: `Price override: ${manualOverride.reason}` } : {}),
        cache_read_per_1m: perMillion(e.pricing?.input_cache_read),
        cache_write_per_1m: perMillion(e.pricing?.input_cache_write),
        ...(priceOverrides.length ? { price_overrides: priceOverrides } : {}),
        internal_reasoning_per_1m: perMillion(e.pricing?.internal_reasoning),
        region: euRoute ? "eu" : "global",
        unit: "per_1m_token",
        or_model_id: m.id,
        or_canonical_slug: m.canonical_slug || null,
        or_hugging_face_id: m.hugging_face_id || null,
        endpoint_tag: e.tag || null,
        quantization: e.quantization || null,
        context_length: num(e.context_length) ?? num(m.context_length),
        max_completion_tokens: num(e.max_completion_tokens),
        status: e.status ?? null,
        eu_hosted: euRoute || undefined,
        tee: TEE_OR_PROVIDERS.has(e.provider_name) || undefined,
        // CR-66.5: several physical endpoints behind this provider tag; the cheapest is published.
        ...(physicalEndpoints > 1 ? { physical_endpoints: physicalEndpoints } : {}),
        ...(alternates.length ? { alternate_prices: alternates.map((a) => ({
          input_per_1m: perMillion(a.pricing?.prompt),
          output_per_1m: perMillion(a.pricing?.completion),
          cache_read_per_1m: perMillion(a.pricing?.input_cache_read),
        })) } : {}),
      });
    }
  }

  // --- AWS Bedrock ---
  for (const m of aws.models || []) {
    if (EXCLUDE_RE.test(m.model_name || "")) continue; // e.g. GPT OSS Safeguard: moderation models are excluded platform-wide

    const { familyKey } = normalizeCatalogFamily(m, "AWS Bedrock");
    const fam = family(familyKey, m.provider_org || guessOrg(familyKey));
    fam.offers.push({
      source: "AWS Bedrock", provider: "AWS Bedrock", platform: "AWS Bedrock", price_source: directPriceSource("AWS Bedrock", aws, m) ?? undefined,
      input_per_1m: num(m.input_per_1m_usd), output_per_1m: num(m.output_per_1m_usd),
      cache_read_per_1m: num(m.cache_read_per_1m_usd ?? m.cache_read),
      region: m.region || "eu-central-1", unit: "per_1m_token", notes: m.notes || "",
      ...(m.cache_read_source ? { cache_read_source: m.cache_read_source } : {}),
      ...(Array.isArray(m.price_overrides) && m.price_overrides.length ? { price_overrides: m.price_overrides } : {}),
      pricing_tier: pricingTier(m.model_name), route_type: routeType(m.model_name),
      eu_hosted: typeof m.eu_hosted === "boolean" ? m.eu_hosted : undefined,
    });
  }

  // --- Azure AI Foundry ---
  for (const m of azure.models || []) {
    if (EXCLUDE_RE.test(m.model_name || "")) continue;

    if (AMBIGUOUS_MODEL_RE.test(m.model_name || "")) continue;
    const { familyKey } = normalizeCatalogFamily(m, "Azure AI Foundry");
    const fam = family(familyKey, m.provider_org || guessOrg(familyKey));
    fam.offers.push({
      source: "Azure AI Foundry", provider: "Azure AI Foundry", platform: "Azure AI Foundry", price_source: directPriceSource("Azure AI Foundry", azure, m) ?? undefined,
      input_per_1m: num(m.input_per_1m_usd), output_per_1m: num(m.output_per_1m_usd),
      cache_read_per_1m: num(m.cache_read_per_1m_usd),
      region: m.region || "swedencentral", unit: "per_1m_token", notes: m.notes || "",
      ...(m.cache_read_source ? { cache_read_source: m.cache_read_source } : {}),
      ...(Array.isArray(m.price_overrides) && m.price_overrides.length ? { price_overrides: m.price_overrides } : {}),
      pricing_tier: pricingTier(m.model_name), route_type: m.route_type || routeType(m.model_name),
      eu_hosted: typeof m.eu_hosted === "boolean" ? m.eu_hosted : undefined,
      eu_policy_equivalent: m.eu_policy_equivalent === true || undefined,
    });
  }

  // --- Google Vertex AI ---
  for (const m of vertex.models || []) {
    if (EXCLUDE_RE.test(m.model_name || "")) continue;

    const { familyKey } = normalizeCatalogFamily(m, "Google Vertex AI");
    const fam = family(familyKey, m.provider_org || guessOrg(familyKey));
    fam.offers.push({
      source: "Google Vertex AI", provider: "Google Vertex AI", platform: "Google Vertex AI", price_source: directPriceSource("Google Vertex AI", vertex, m) ?? undefined,
      input_per_1m: num(m.input_per_1m_usd), output_per_1m: num(m.output_per_1m_usd),
      cache_read_per_1m: num(m.cache_read_per_1m_usd),
      region: m.region || "europe-west4", unit: "per_1m_token", notes: m.notes || "",
      ...(m.cache_read_source ? { cache_read_source: m.cache_read_source } : {}),
      ...(Array.isArray(m.price_overrides) && m.price_overrides.length ? { price_overrides: m.price_overrides } : {}),
      pricing_tier: pricingTier(m.model_name), route_type: routeType(m.model_name),
      eu_hosted: typeof m.eu_hosted === "boolean" ? m.eu_hosted : undefined,
    });
  }

  // --- Direct serverless / managed catalogs ---
  for (const [plat, src] of [
    ["Nebius", nebius], ["Inceptron", inceptron], ["Scaleway", scaleway],
    ["IONOS", ionos], ["Mistral", mistral], ["TensorX", tensorx],
    ["OVHcloud", ovhcloud], ["STACKIT", stackit], ["T-Systems LLM Hub", tSystems],
    ["TrustedTokens", trustedtokens],
  ]) {
    // CR-329.1: every direct price names the page it was read from and the day, so a direct row can never silently
    // stand for another channel's price (Inceptron's direct row once carried its OpenRouter feed price).
    for (const m of src.models || []) {
      if (EXCLUDE_RE.test(m.model_name || "")) continue;

      const { familyKey, catalogIdentity } = normalizeCatalogFamily(m, plat);
      const priceSource = directPriceSource(plat, src, m);
      const fam = family(familyKey, m.provider_org || guessOrg(familyKey));
      fam.offers.push({
        source: plat, provider: plat, platform: plat,
        input_per_1m: num(m.input_per_1m_usd), output_per_1m: num(m.output_per_1m_usd),
        cache_read_per_1m: num(m.cache_read_per_1m_usd), cache_write_per_1m: num(m.cache_write_per_1m_usd),
        input_per_1m_eur: num(m.input_per_1m_eur), output_per_1m_eur: num(m.output_per_1m_eur),
        currency: m.currency || src.currency || ((m.input_per_1m_eur != null || m.output_per_1m_eur != null) ? "EUR" : "USD"),
        region: m.region || "eu", unit: "per_1m_token", notes: m.notes || "",
        provider_model_id: m.model_id || (catalogIdentity !== m.model_name ? catalogIdentity : null),
        context_length: num(m.context_length),
        catalog_status: m.status || null,
        hosting_class: m.hosting_class || null,
        ...(priceSource ? { price_source: priceSource } : {}),
        ...(m.price_status === "n/a" ? { price_status: "n/a" } : {}),
        pricing_tier: pricingTier(m.model_name), route_type: routeType(m.model_name),
        eu_hosted: typeof m.eu_hosted === "boolean" ? m.eu_hosted : undefined,
      });
    }
  }

  // --- Chutes (first-party; tee per catalog row from confidential_compute; priced non-TEE rows since 2026-11-12) ---
  for (const m of chutes.models || []) {
    if (EXCLUDE_RE.test(m.model_name || "")) continue;

    const { familyKey } = normalizeCatalogFamily(m, "Chutes");
    const fam = family(familyKey, m.provider_org || guessOrg(familyKey));
    fam.offers.push({
      source: "Chutes", provider: "Chutes", platform: "Chutes", price_source: directPriceSource("Chutes", chutes, m) ?? undefined,
      input_per_1m: num(m.input_per_1m_usd), output_per_1m: num(m.output_per_1m_usd),
      cache_read_per_1m: num(m.cache_read_per_1m_usd), cache_write_per_1m: num(m.cache_write_per_1m_usd),
      region: m.region || "global", unit: "per_1m_token",
      tee: m.confidential_compute === true, notes: m.notes || "",
      provider_model_id: m.tee_model_id || null,
      context_length: num(m.context_length),
      eu_hosted: typeof m.eu_hosted === "boolean" ? m.eu_hosted : undefined,
    });
  }

  // --- Anthropic direct / Claude Code (token list price) ---
  for (const m of claude.models || []) {
    const { familyKey } = normalizeFamily(m.model_name, "Anthropic");
    const fam = family(familyKey, "Anthropic");
    fam.offers.push({
      source: "Anthropic API / Claude Code", provider: "Anthropic", platform: "Anthropic", price_source: directPriceSource("Anthropic", claude, m) ?? undefined,
      input_per_1m: num(m.input_per_1m_usd), output_per_1m: num(m.output_per_1m_usd),
      cache_read_per_1m: num(m.cache_read_per_1m_usd), cache_write_per_1m: num(m.cache_write_per_1m_usd),
      region: "global", unit: "per_1m_token", notes: m.notes || "",
    });
  }

  // --- GitHub Copilot current AI-Credit/token billing (separate product axis) ---
  for (const m of copilot.current_models || []) {
    // "fast mode" / "preview" describe the Copilot feature tier, not a
    // different underlying model product.
    const copilotProductName = String(m.model_name).replace(/\((?:fast mode|preview)\)/gi, " ");
    const { familyKey } = normalizeFamily(copilotProductName, m.provider_org);
    const fam = family(familyKey, m.provider_org || guessOrg(familyKey));
    const mode = /fast mode/i.test(m.model_name) ? "fast_mode" : "current";
    fam.copilot = {
      ...(fam.copilot || { multiplier: null, usd_per_request: null }),
      [mode]: {
        input_per_1m: num(m.input_per_1m_usd),
        cached_input_per_1m: num(m.cached_input_per_1m_usd),
        cache_write_per_1m: num(m.cache_write_per_1m_usd),
        output_per_1m: num(m.output_per_1m_usd),
        release_status: m.release_status || undefined,
        feature_status: m.feature_status || undefined,
        category: m.category || undefined,
        long_context: m.long_context || null,
        promotion_ends_at: m.promotion_ends_at || null,
        standard_pricing_from: m.standard_pricing_from || null,
        standard_input_per_1m: num(m.standard_input_per_1m_usd),
        standard_cached_input_per_1m: num(m.standard_cached_input_per_1m_usd),
        standard_cache_write_per_1m: num(m.standard_cache_write_per_1m_usd),
        standard_output_per_1m: num(m.standard_output_per_1m_usd),
        notes: m.notes || "",
      },
    };
  }

  // Legacy annual Pro/Pro+ premium-request billing — separate from current token billing.
  for (const m of copilot.models || []) {
    const { familyKey } = normalizeFamily(m.model_name, m.provider_org);
    const fam = family(familyKey, m.provider_org || guessOrg(familyKey));
    fam.copilot = {
      ...(fam.copilot || {}),
      multiplier: num(m.premium_request_multiplier),
      usd_per_request: num(m.effective_usd_per_request),
      notes: m.notes || "",
    };
  }

  // --- Manual supplements (required models missing from live APIs) ---
  let benchmarkOverrides = [];
  try {
    const manual = await readJSON("manual.json");
    benchmarkOverrides = manual.benchmark_overrides || [];
    for (const m of manual.models || []) {
      const key = canonFamily(m.family_key);
      const fam = family(key, m.org || guessOrg(key));
      if (m.family_name) fam.familyName = m.family_name;
      // A launch-day entry may name the vendor's evaluated configuration (e.g. `max`), so the row keeps the
      // id the live sources will use for that configuration once they carry the family.
      const variant = m.variant || "default";
      const rowId = `${key}::${variant}`;
      if (![...models.values()].some((r) => r.family_key === key)) {
        models.set(rowId, {
          id: rowId, family_key: key, family_name: fam.familyName, display_name: m.display_name || m.family_name || fam.familyName,
          org: m.org || fam.org, variant, open_weights: m.open_weights ?? isOpenWeights(fam.org, key),
          release_date: m.release_date || null, benchmarks: {}, aa_reference_price: {}, aa_speed: {},
          offers: [], designarena: {}, copilot: null, manual_notes: m.notes || "",
        });
      }
    }
    for (const o of manual.offers || []) {
      const fam = family(canonFamily(o.family_key), guessOrg(o.family_key));
      fam.offers.push({ ...o, family_key: undefined });
    }
  } catch { /* no manual file */ }

  // AA Coding Agent Index: preserve every published harness result for the exact
  // product+effort identity. The displayed summary is the median across harnesses;
  // taking the maximum rewarded models merely for having more submitted harnesses.
  const agentResults = new Map();
  for (const r of codingAgents.rows || []) {
    const sc = num(r.score);
    if (sc == null) continue;
    // PARTIAL indices are not comparable: AA computes the Coding-Agent Index from a
    // fixed set of component benchmarks; a row whose evalCount is below the component
    // count (e.g. "Opus 4.6 (medium)" at 2/3) hasn't been run on every component. AA's
    // own visible chart omits such rows — the RSC payload still carries them, and
    // ingesting one gave Opus 4.6 a phantom 71.1 that outranked Opus 4.8 (medium).
    if (r.complete === false) continue;
    const normalizedAgent = normalizeFamily(r.model_name);
    const codingAgentFamilyAliases = {
      // AA labels the Fable harness run by its documented Opus fallback path;
      // it is still the Claude Fable 5 max product/configuration.
      "fable-5-with-fallback": "claude-fable-5",
      "fable-5.1-with-fallback": "claude-fable-5.1",
    };
    const familyKey = codingAgentFamilyAliases[normalizedAgent.familyKey] || normalizedAgent.familyKey;
    const org = normalizedAgent.org;
    // AA calls the no-reasoning GPT-5.6 setting "none" in the Coding-Agent feed.
    const sourceVariant = /\(\s*none\s*\)/i.test(r.model_name) ? "non-reasoning" : detectVariant(r.model_name);
    const variant = sourceVariant === "default"
      ? (BARE_BENCHMARK_VARIANT_TARGETS.get(familyKey) || sourceVariant)
      : sourceVariant;
    const modelId = `${familyKey}::${variant}`;
    const fam = family(familyKey, org);
    if (!models.has(modelId)) {
      models.set(modelId, emptyModel({ familyKey, fam, id: modelId, displayName: r.model_name, variant }));
    }
    if (!agentResults.has(modelId)) agentResults.set(modelId, []);
    agentResults.get(modelId).push({
      harness: r.harness || "Unknown",
      score: Math.round(sc * 1000) / 10,
      source_model_name: r.model_name,
    });
  }
  const medianToTenth = (values) => {
    const sorted = values.map((value) => Math.round(value * 10)).sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const tenths = sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
    return tenths / 10;
  };
  // A configuration only the Coding Agent feed knows is named like its catalog siblings
  // ("Claude Opus 4.7 (Adaptive Reasoning, Medium Effort)"), not by AA's short agent label.
  const EFFORT_VARIANTS = new Set(["low", "medium", "high", "xhigh", "max"]);
  const SIBLING_EFFORT_NAME = /^(.*) \(Adaptive Reasoning, \w+ Effort(, [^)]*)?\)$/;
  for (const [modelId, results] of agentResults) {
    const row = models.get(modelId);
    row.coding_agent_results = results;
    row.benchmarks.aa_coding_agent_index = medianToTenth(results.map((result) => result.score));
    if (row.aa_model_id || row.display_name !== results[0].source_model_name) continue;
    const sibling = [...models.values()].find((m) => m.family_key === row.family_key && m.aa_model_id && SIBLING_EFFORT_NAME.test(m.display_name));
    if (!sibling) continue;
    const [, base, suffix = ""] = sibling.display_name.match(SIBLING_EFFORT_NAME);
    if (EFFORT_VARIANTS.has(row.variant)) row.display_name = `${base} (Adaptive Reasoning, ${row.variant[0].toUpperCase()}${row.variant.slice(1)} Effort${suffix})`;
    else if (row.variant === "non-reasoning") row.display_name = `${base} (Non-reasoning)`;
  }

  const routeAliases = (route) => new Set([
    stableOpenRouterId(route.id), stableOpenRouterId(route.canonicalSlug),
  ].filter(Boolean));
  const sourceAliasesForRow = (row) => new Set([
    stableOpenRouterId(row.aa_metadata?.openrouter_api_id),
    stableOpenRouterId(row.openrouter_metadata?.id),
    stableOpenRouterId(row.openrouter_metadata?.canonical_slug),
  ].filter(Boolean));
  const huggingFaceForRow = (row) => stableHuggingFaceId(
    row.aa_metadata?.huggingface_url || row.openrouter_metadata?.hugging_face_id,
  );
  const aliasesOverlap = (a, b) => [...a].some((value) => b.has(value));

  // Every current OpenRouter SKU must remain reachable. If AA points only at a
  // preview/old alias while OpenRouter also publishes a newer stable SKU, create
  // a separate catalog row rather than silently dropping or merging that route.
  const representedRoutes = new Set();
  for (const route of openRouterRoutes) {
    const aliases = routeAliases(route);
    const routeKey = [...aliases].sort().join("|");
    if (representedRoutes.has(routeKey)) continue;
    representedRoutes.add(routeKey);
    const fam = families.get(route.familyKey) || family(route.familyKey, route.org, { openWeights: route.openWeights });
    const rows = [...models.values()].filter((row) => row.family_key === route.familyKey);
    const routeHf = stableHuggingFaceId(route.huggingFaceId);
    const exact = rows.some((row) => aliasesOverlap(aliases, sourceAliasesForRow(row))
      || (routeHf && sameHuggingFaceModel(huggingFaceForRow(row), routeHf)));
    const generic = rows.some((row) => !row.aa_model_id && !row.openrouter_metadata);
    // When no row in the family carries any OpenRouter/HuggingFace linkage at
    // all (AA hasn't linked the model yet — common right after a release), the
    // route unambiguously belongs to this family; a separate "::openrouter" row
    // would only duplicate the family with empty benchmarks.
    // A HuggingFace repository on a catalog row can only say that this route belongs
    // somewhere else when the route names a repository too. `cohere/command-a-plus`
    // publishes none, so the AA row's repository is not evidence against it; counting
    // it as linkage minted a second row that carried the family's only price (D248).
    const unlinked = rows.length > 0
      && rows.every((row) => sourceAliasesForRow(row).size === 0
        && !(routeHf && huggingFaceForRow(row)));
    if (exact || generic || unlinked || rows.length === 0) continue;
    let suffix = "openrouter";
    let serial = 2;
    while (models.has(`${route.familyKey}::${suffix}`)) suffix = `openrouter-${serial++}`;
    const row = emptyModel({
      familyKey: route.familyKey, fam, id: `${route.familyKey}::${suffix}`,
      displayName: route.name, variant: suffix, openWeights: route.openWeights,
    });
    row.openrouter_metadata = {
      id: route.id, canonical_slug: route.canonicalSlug,
      hugging_face_id: route.huggingFaceId,
      context_window_tokens: route.contextLength,
    };
    models.set(row.id, row);
  }

  // Ensure every catalog family has a model row, then attach only data that is
  // genuinely family-wide (offers and product billing). Model-configuration
  // benchmarks are attached separately below.
  const blendOf = (o) => (o.input_per_1m != null && o.output_per_1m != null)
    ? (10 * o.input_per_1m + o.output_per_1m) / 11
    : (o.input_per_1m ?? o.output_per_1m ?? Infinity);
  const endpointHealth = (offer) => {
    if (offer.platform !== "OpenRouter") return 0;
    if (offer.status === 0) return 0;
    if (offer.status === -2) return 1;
    if (offer.status === -5) return 2;
    if (offer.status == null) return 3;
    return 4;
  };
  for (const [key, fam] of families) {
    let rows = [...models.values()].filter((row) => row.family_key === key);
    if (!rows.length) {
      const row = emptyModel({ familyKey: key, fam });
      models.set(row.id, row);
      rows = [row];
    }
    const bestByProviderScope = new Map();
    for (const offer of fam.offers) {
      const meta = (providerMeta.providers || {})[offer.provider];
      offer.eu_hosted = meta ? offerRunsInEu(offer, meta) : false; // unverified provider: never in the EU filter
      offer.non_us = !!meta?.non_us;
      // Keep separate OpenRouter model SKUs until attaching to an exact AA row;
      // e.g. Qwen Instruct and Thinking have different prices under one family.
      // Keep the raw id here (":free" included): OpenRouter lists free and paid
      // SKUs of the same model as separate catalog entries from the same
      // provider, and stripping ":free" would collapse them into one scope where
      // the $0 tier always wins and the paid endpoint is silently dropped.
      const route = offer.or_model_id ? `::or=${String(offer.or_model_id).replace(/^~/, "")}` : "";
      const sku = [offer.endpoint_tag, offer.pricing_tier, offer.route_type].filter(Boolean).join("/");
      const scope = `${offer.platform}::${offer.provider}::eu=${offer.eu_hosted ? 1 : 0}::eu-policy=${offer.eu_policy_equivalent ? 1 : 0}::tee=${offer.tee ? 1 : 0}${route}::sku=${sku}`;
      const previous = bestByProviderScope.get(scope);
      if (!previous || endpointHealth(offer) < endpointHealth(previous)
          || (endpointHealth(offer) === endpointHealth(previous) && blendOf(offer) < blendOf(previous))) {
        bestByProviderScope.set(scope, offer);
      }
    }
    fam.offers = [...bestByProviderScope.values()];
    for (const row of rows) {
      row.family_name = fam.familyName;
      if (row.org === "Other" && fam.org !== "Other") row.org = fam.org;
      const exactOrAliases = sourceAliasesForRow(row);
      const exactHf = huggingFaceForRow(row);
      const directOffers = fam.offers.filter((offer) => !offer.or_model_id);
      const exactOrOffers = exactOrAliases.size
        ? fam.offers.filter((offer) => offer.or_model_id && aliasesOverlap(exactOrAliases, new Set([
          stableOpenRouterId(offer.or_model_id), stableOpenRouterId(offer.or_canonical_slug),
        ].filter(Boolean))))
        : [];
      const exactHfOffers = exactHf
        ? fam.offers.filter((offer) => offer.or_model_id && sameHuggingFaceModel(offer.or_hugging_face_id, exactHf))
        : [];
      // Same rule as the route block above: a repository on this row can only pick
      // between the family's router offers when those offers name repositories at
      // all. When none of them does, the row is unlinked for this decision and takes
      // the family's routes rather than nothing (D248).
      const hfDiscriminates = fam.offers.some((offer) => offer.or_model_id && offer.or_hugging_face_id);
      const selectedRouterOffers = exactOrOffers.length
        ? exactOrOffers
        : exactHfOffers.length
          ? exactHfOffers
          : (exactOrAliases.size || (exactHf && hfDiscriminates)) ? [] : fam.offers.filter((offer) => offer.or_model_id);
      row.offers = [...directOffers, ...selectedRouterOffers];
      row.copilot = fam.copilot;
    }
  }

  // Intelligence.ai publishes one result per board/model id at product/family
  // scope, without an AA-style effort setting. Attach it exactly once to the
  // deterministic family representative used by collapsed comparisons. Never
  // clone it across effort siblings and never create a hidden `::designarena`
  // row: either behavior makes the default Overview omit real source evidence.
  for (const [familyKey, entries] of designArenaByFamily) {
    families.get(familyKey) || family(familyKey, guessOrg(familyKey));
    const auditedVariant = BARE_BENCHMARK_VARIANT_TARGETS.get(familyKey);
    const familyRows = [...models.values()].filter((row) => row.family_key === familyKey);
    let fallback = auditedVariant ? models.get(`${familyKey}::${auditedVariant}`) : null;
    if (auditedVariant && !fallback) {
      throw new Error(`Missing audited benchmark target: ${familyKey}::${auditedVariant}`);
    }
    if (!fallback) fallback = deterministicFamilyRepresentative(familyKey, familyRows);
    if (!fallback) throw new Error(`Missing family representative for Intelligence.ai evidence: ${familyKey}`);
    // A board whose source row names an effort that exists as a catalog configuration is exact
    // evidence for that configuration (CR-28.2). Everything else keeps the family-scoped rule:
    // attached exactly once to the deterministic representative, never cloned across siblings and
    // never on a hidden `::designarena` row, because both make the default Overview omit evidence.
    const byTarget = new Map();
    for (const { board, statedVariant, entry } of Object.values(entries)) {
      const exact = statedVariant ? models.get(`${familyKey}::${statedVariant}`) ?? null : null;
      const target = exact ?? fallback;
      if (!byTarget.has(target.id)) byTarget.set(target.id, { target, boards: {}, exactVariants: new Set(), uncatalogedVariants: new Set() });
      const bucket = byTarget.get(target.id);
      // Two source rows resolving to the same target and board: the better-sampled one wins.
      const prior = bucket.boards[board];
      if (!prior || (entry.battles || 0) > (prior.battles || 0)) bucket.boards[board] = entry;
      if (exact) bucket.exactVariants.add(statedVariant);
      else if (statedVariant) bucket.uncatalogedVariants.add(statedVariant);
    }
    for (const { target, boards, exactVariants, uncatalogedVariants } of byTarget.values()) {
      target.designarena = boards;
      // CR-827 (22 Nov 2026: GPT-6.2 Astra (max) while the catalog only has gpt-6.2-astra::default): a
      // stated effort that is not a catalog configuration is never mapped onto another one. The result
      // keeps the family-scoped rule, and the note says which effort the source named instead of
      // claiming the source named none.
      const familyScope = uncatalogedVariants.size
        ? `Intelligence.ai (formerly DesignArena) names the effort ${[...uncatalogedVariants].sort().join(", ")} for this result in its own model registry, but that effort is not a catalog configuration of ${familyKey}. It is attached exactly once to ${target.id}, the deterministic family representative used by collapsed comparisons; this does not assert that Intelligence.ai tested this specific effort setting.`
        : `Intelligence.ai (formerly DesignArena) publishes this result at product/family scope without an effort setting. It is attached exactly once to ${target.id}, the deterministic family representative used by collapsed comparisons; this does not assert that Intelligence.ai tested this specific effort setting.`;
      target.designarena_attachment_note = exactVariants.size
        ? `Intelligence.ai (formerly DesignArena) names the tested effort for this result in its own model registry (${[...exactVariants].sort().join(", ")}), so it is attached to ${target.id}, exactly that catalog configuration.`
        : familyScope;
    }
  }

  let modelRows = [...models.values()];
  // Apply documented benchmark overrides (e.g. suppress a corrupt AA value).
  for (const ov of benchmarkOverrides) {
    for (const r of modelRows) {
      if (r.family_key !== canonFamily(ov.family_key)) continue;
      if (ov.variant && r.variant !== ov.variant) continue;
      if (r.benchmarks && ov.field in r.benchmarks) { r.benchmarks[ov.field] = ov.value ?? null; r.benchmark_override_note = ov.reason; }
    }
  }
  // Remove normalization ghosts only when no source contributes any observable
  // benchmark, catalog offer or product-billing datum.
  for (const row of modelRows) {
    const hasScore = Object.values(row.benchmarks || {}).some((value) => value != null);
    const hasDesign = Object.keys(row.designarena || {}).length > 0;
    const benchmarkSubject = families.get(row.family_key)?.benchmarkSubjectOnly && benchmarkJoinTargets.has(row.id);
    if (!row.aa_model_id && !row.coding_agent_results?.length
        && !hasScore && !hasDesign && !row.offers.length && !row.copilot) {
      if (benchmarkSubject) {
        row.benchmark_subject_only = true;
        const identities = families.get(row.family_key)?.withdrawnOpenRouterIdentities;
        if (identities?.size) row.openrouter_withdrawn_identities = [...identities.values()].sort((a, b) => a.id.localeCompare(b.id));
      } else models.delete(row.id);
    }
  }
  modelRows = [...models.values()];
  const epochEciAttachment = attachEpochEci(modelRows, epochEci);
  // CR-34.4: AA Agentic Index, relayed by OpenRouter's Benchmarks API (AA's own free API has
  // no agentic field). One value per model, measured by AA on its primary configuration;
  // attached once per family to the deterministic representative row (Epoch-ECI discipline).
  const aaAgentic = await (async () => {
    const { loadLockedAgenticRelay, buildAgenticAttachment } = await import("../lib/aa-agentic-index.mjs");
    const { familyIndex } = await import("../lib/openrouter-benchmark-scores.mjs");
    const lock = await readJSON("benchmarks/ingestion-lock.json");
    const { relay, sha256 } = loadLockedAgenticRelay(lock.openrouter_aa_relay);
    const familyByAaId = new Map();
    for (const r of modelRows) {
      if (!r.aa_model_id) continue;
      const prev = familyByAaId.get(r.aa_model_id);
      if (prev && prev !== r.family_key) throw new Error(`AA model ${r.aa_model_id} spans two catalog families (${prev}, ${r.family_key})`);
      familyByAaId.set(r.aa_model_id, r.family_key);
    }
    const rowsByFamily = new Map();
    for (const r of modelRows) {
      if (!rowsByFamily.has(r.family_key)) rowsByFamily.set(r.family_key, []);
      rowsByFamily.get(r.family_key).push(r);
    }
    const slugFamilies = familyIndex(modelRows);
    const attachment = buildAgenticAttachment({
      relay, aaModels: aa.models,
      familyOfAaId: (id) => familyByAaId.get(id) ?? null,
      familyRows: (familyKey) => rowsByFamily.get(familyKey) ?? [],
      aaFamilyOfSlug: (slug) => slugFamilies.get(slug) ?? null,
    });
    for (const [rowId, hit] of attachment.byRepRowId) {
      const row = modelRows.find((r) => r.id === rowId);
      if (row.benchmarks.aa_agentic_index != null && row.benchmarks.aa_agentic_index !== hit.value) {
        throw new Error(`AA Agentic Index attachment collision on ${rowId}`);
      }
      row.benchmarks.aa_agentic_index = hit.value;
      row.aa_agentic_attachment_note = hit.note;
    }
    return { ...attachment, retrieved_at: lock.openrouter_aa_relay.retrieved_at, snapshot_date: lock.openrouter_aa_relay.snapshot_date, sha256 };
  })();
  if (aaAgentic.byRepRowId.size < 90) throw new Error(`AA Agentic Index joined only ${aaAgentic.byRepRowId.size} families (expected >= 90); refusing to publish a partial attachment`);
  const featuredSelection = selectFeaturedFamilies(modelRows);
  // CR-65.9: a cache-read price far outside its provider's usual read/input band is flagged (documented exceptions are listed, not warned).
  const cacheReadOutliers = cacheReadPriceOutliers(modelRows);
  const undocumentedReadOutliers = cacheReadOutliers.filter((o) => !o.documented);
  if (undocumentedReadOutliers.length) console.warn(`! ${undocumentedReadOutliers.length} cache-read price(s) outside their provider's usual band:`, undocumentedReadOutliers.slice(0, 8).map((o) => `${o.model_id} @ ${o.provider} ${o.read_to_input} vs ${o.provider_median}`).join("; "));
  if (featuredSelection.missingPins.length) {
    console.warn("! featured pin without an AA Intelligence Index:", featuredSelection.missingPins.join(", "));
  }
  for (const r of modelRows) {
    r.org = canonOrg(r.org);
    r.featured = featuredSelection.featured.has(r.family_key);
    const b = r.benchmarks || {};
    r.has_benchmark = b.aa_coding_index != null || b.aa_intelligence_index != null || b.aa_coding_agent_index != null ||
      b.epoch_eci != null || b.epoch_eci_software != null ||
      (r.designarena && (r.designarena.frontend || r.designarena.fullstack));
    r.has_pricing = r.offers.some((o) => o.input_per_1m != null || o.output_per_1m != null || o.input_per_1m_eur != null || o.output_per_1m_eur != null);
  }

  // R4.10: stamp each offer with the OpenRouter-published data policy of the provider
  // that actually serves it. `data_private` is deliberately tri-state — `null` means we
  // could not read a policy for that provider, which is not the same as "trains on your
  // data" and must never be rendered as one.
  {
    const { offerPolicySlug, policyIndex } = await import("../lib/openrouter-data-policy.mjs");
    const index = policyIndex(dataPolicy);
    for (const r of modelRows) {
      for (const o of r.offers) {
        const slug = offerPolicySlug(o);
        o.or_provider_slug = slug;
        const verdict = slug != null && index.has(slug) ? index.get(slug) : null;
        if (verdict != null) o.data_private = verdict;
      }
    }
  }

  const attachedAgentResults = modelRows.reduce((sum, row) => sum + (row.coding_agent_results?.length || 0), 0);
  // Partial rows (complete === false) are intentionally not ingested — see the filter above.
  const expectedAgentResults = (codingAgents.rows || []).filter((row) => num(row.score) != null && row.complete !== false).length;
  if (attachedAgentResults !== expectedAgentResults) {
    throw new Error(`Coding Agent result loss: expected ${expectedAgentResults}, attached ${attachedAgentResults}`);
  }
  if (modelRows.filter((row) => row.aa_model_id).length !== aa.models.length) {
    throw new Error(`Artificial Analysis row loss: expected ${aa.models.length}`);
  }

  // distinct providers / platforms summary
  const providerStats = new Map();
  for (const r of modelRows) {
    for (const o of r.offers) {
      const k = `${o.platform}::${o.provider}`;
      if (!providerStats.has(k)) providerStats.set(k, { platform: o.platform, provider: o.provider, model_count: new Set(), data_private: undefined });
      providerStats.get(k).model_count.add(r.family_key);
      // Worst known verdict wins for the channel summary: one non-private route makes the
      // channel non-private; otherwise a known-private route makes it private; if no route
      // resolved to a published policy the channel stays unknown (null).
      const st = providerStats.get(k);
      if (o.data_private === false) st.data_private = false;
      else if (o.data_private === true && st.data_private === undefined) st.data_private = true;
    }
  }
  const pmeta = providerMeta.providers || {};
  const metaFor = (name) => pmeta[name] || {};
  const providers = [...providerStats.values()].map((p) => {
    const m = metaFor(p.provider);
    return {
      platform: p.platform, provider: p.provider, model_count: p.model_count.size,
      eu_hosted: !!m.eu_hosted, non_us: !!m.non_us, eu_dedicated: !!m.eu_dedicated, hyperscaler: !!m.hyperscaler, country: m.country || null, note: m.note || "",
      data_private: p.data_private ?? null,
      // CR-42.3: the provider's official website, curated + dated in data/raw/provider-meta.json. `website` wins over
      // `url` (the evidence link behind the judgment, often a legal page); `website: null` means no verified homepage.
      website: m.website !== undefined ? m.website : (m.url || null),
    };
  }).sort((a, b) => b.model_count - a.model_count);
  // 17 Sep 2026: a provider new to OpenRouter (e.g. "Near AI") used to throw here and cost the whole day's refresh.
  // Its offers now publish with metadata marked unverified: excluded from the EU-hosted/non-US filters (the offers
  // were already forced out of them above), and named in the build output and the daily digest until it is curated.
  const missingProviderMeta = providers.filter((provider) => !pmeta[provider.provider]).map((provider) => provider.provider).sort();
  for (const provider of providers) {
    if (pmeta[provider.provider]) continue;
    Object.assign(provider, { eu_hosted: false, non_us: false, eu_dedicated: false, hyperscaler: false, country: null, website: null, metadata_unverified: true,
      note: "New provider: location, ownership and data handling not yet verified. Excluded from the EU-hosted and non-US filters until checked." });
  }
  if (missingProviderMeta.length) console.warn(`! Unverified provider metadata (offers published, excluded from EU/non-US filters): ${missingProviderMeta.join(", ")}`);
  // Surface providers from the metadata that have no priced offers yet (e.g. TrustedRouter, still launching).
  for (const [name, m] of Object.entries(pmeta)) {
    if (!m.coming_soon) continue;
    if (providers.some((p) => p.provider === name)) continue;
    providers.push({ platform: name, provider: name, model_count: 0, eu_hosted: !!m.eu_hosted, non_us: !!m.non_us, eu_dedicated: !!m.eu_dedicated, hyperscaler: !!m.hyperscaler, country: m.country || null, note: m.note || "", coming_soon: true, website: m.website !== undefined ? m.website : (m.url || null) });
  }

  const generated_at = new Date().toISOString();
  const { attachEfficiency } = await import("../lib/efficiency.mjs");
  const efficiency = attachEfficiency(modelRows, { aa, aaEfficiency, aaEfficiencyV4, openrouter: or, openrouterEfficiency, chutesEfficiency, now: generated_at });
  const benchmarkRegistry = await readJSON("benchmarks/registry.json");
  const benchmarkScores = await readJSON("benchmarks/scores.json");
  const { verifyScoreEvidence } = await import("../lib/benchmark-score-evidence.mjs");
  const { buildBenchmarkResults } = await import("../lib/benchmark-scores.mjs");
  const { buildHeadlineObservations } = await import("../lib/headline-history.mjs");
  const { readHistory } = await import("./build-benchmark-history.mjs");
  await verifyScoreEvidence(benchmarkScores, benchmarkRegistry, { approvals: await readJSON("benchmarks/score-approvals.json") });
  const benchmarkHistory = await readHistory();
  const headlineObservations = buildHeadlineObservations({
    artificialanalysis: { ...aa, sha256: await rawFileSha256("artificialanalysis.json") },
    artificialanalysisV4: { ...aaV4, sha256: await rawFileSha256("artificialanalysis-v4.json") },
    designarena: { ...da, sha256: await rawFileSha256("designarena.json") },
    epochEci,
    modelRows,
    agentic: { ...aaAgentic, source_file: (await readJSON("benchmarks/ingestion-lock.json")).openrouter_aa_relay.source_file },
  });
  console.log(`AA Agentic Index (CR-34.4): ${aaAgentic.byRepRowId.size} values attached at family scope (${aaAgentic.measured.length} measured AA configurations, ${aaAgentic.rejected.length} rejected), relay ${aaAgentic.snapshot_date}`);
  // 17 Sep 2026: AA renamed "DeepSeek V4 Pro" to "DeepSeek V4 Pro 0424" (new slug, same AA UUID), so stored score rows named
  // a catalog id this build no longer has and the whole day's build threw. Score rows are keyed to the catalog id of the
  // build that ingested them; after the evidence check above, re-key them through the stable AA UUID, and withhold (with a
  // warning) only rows whose model can no longer be resolved at all.
  const { reconcileScoreModelIds, restoreReviewedMeasuredJoins } = await import("../lib/benchmark-scores.mjs");
  const reconciled = reconcileScoreModelIds(restoreReviewedMeasuredJoins(benchmarkScores, modelRows, benchmarkIdentityMap), modelRows);
  if (reconciled.remapped.length) console.warn(`! Benchmark score rows re-keyed to renamed catalog ids: ${reconciled.remapped.join(", ")}`);
  if (reconciled.withheld.length) console.warn(`! Benchmark score rows withheld (model no longer in the catalog): ${reconciled.withheld.length} — ${reconciled.withheld.slice(0, 10).join(", ")}`);
  const benchmark_results = buildBenchmarkResults(reconciled.snapshot, benchmarkRegistry, modelRows, benchmarkHistory.states.length ? benchmarkHistory : null, headlineObservations);
  // CR-64: what each benchmark measures (capability / cost / efficiency), so analyses can select by kind.
  benchmark_results.benchmark_kinds = (await readData("benchmark-taxonomy.json")).benchmark_kinds;
  // CR-65.7: benchmarks scored by a vote or a judge model (data/benchmark-caveats.json), so analyses that need
  // verifiable task results (the Benchmaxxing signal) can leave them out.
  benchmark_results.judged_benchmarks = Object.keys((await readData("benchmark-caveats.json")).judged).sort();
  const dataset = {
    benchmark_results,
    // AA UUIDs whose published family key is kept although AA renamed the model (lib/aa-identity.mjs).
    aa_key_freezes: aaKeyFreezes.sort((a, b) => a.family_key.localeCompare(b.family_key)),
    generated_at,
    efficiency,
    counts: { models: modelRows.length, families: new Set(modelRows.map((row) => row.family_key)).size, providers: providers.length,
              offers: modelRows.reduce((s, r) => s + r.offers.length, 0) },
    sources: {
      openrouter: or.collected_at, artificialanalysis: aa.collected_at, artificialanalysis_v4: aaV4.collected_at, designarena: da.collected_at,
      aws_bedrock: aws.collected_at, azure_foundry: azure.collected_at,
      google_vertex: vertex.collected_at, nebius: nebius.collected_at, inceptron: inceptron.collected_at,
      scaleway: scaleway.collected_at, ionos: ionos.collected_at, mistral: mistral.collected_at, tensorx: tensorx.collected_at,
      chutes: chutes.collected_at, ovhcloud: ovhcloud.collected_at, stackit: stackit.collected_at,
      t_systems_llm_hub: tSystems.collected_at, trustedtokens: trustedtokens.collected_at,
      openrouter_data_policy: dataPolicy.source?.retrieved_at || null,
      aa_coding_agents: codingAgents.collected_at, github_copilot: copilot.collected_at, claude_code: claude.collected_at,
      aa_coding_agents_v1_5: frozenCodingAgents.collected_at,
      aa_coding_agents_v2_0: frozenCodingAgentsV20.collected_at,
      aa_coding_agents_v2_1: currentCodingAgents.collected_at,
      provider_meta: providerMeta.collected_at,
      aa_efficiency: aaEfficiency.collected_at,
      aa_efficiency_v4: aaEfficiencyV4.collected_at,
      openrouter_efficiency: openrouterEfficiency.collected_at,
      chutes_efficiency: chutesEfficiency.collected_at,
      epoch_eci: epochEci.collected_at,
      openrouter_aa_relay: aaAgentic.snapshot_date,
    },
    source_status: {
      // CR-634: which AA index version each AA headline value is on, and how the v4→v5 estimates were fitted.
      aa_intelligence_index: {
        version: aa.index_version, status: "collected", collected_at: aa.collected_at, path: "data/raw/artificialanalysis.json",
        measured: [...aaIntelligence.byId.values()].filter((r) => r.status === "measured").length,
        estimated: [...aaIntelligence.byId.values()].filter((r) => r.status === "estimated").length,
        estimate_fit: aaIntelligence.fit,
        note: `Artificial Analysis moved to Intelligence Index v5 on 2026-10-28 (this snapshot: v${aa.index_version}). Models AA has rescored show the measured v${aa.index_version} value. Every other model shows an estimate of its v${aa.index_version} value from its frozen v4.x value (isotonic fit over the models measured on both versions), labelled "estimated from v4" with its interval; an estimate is never shown as a measurement and is replaced once AA rescores the model.`,
      },
      aa_index_v4: {
        version: "4.x", status: "retained", collected_at: aaV4.collected_at, path: "data/raw/artificialanalysis-v4.json",
        efficiency_path: "data/raw/aa-efficiency-v4.json", efficiency_collected_at: aaEfficiencyV4.collected_at,
        note: "The last Intelligence Index v4.x capture, frozen with its own date. AA withdrew the Coding Index and the Math Index with v5.0; they are shown as these frozen v4.x measurements and never estimated.",
      },
      aa_coding_agents: {
        version: "1.4", status: "retained", collected_at: codingAgents.collected_at,
        note: "AA now publishes v2.1. This dated v1.4 snapshot preserves the existing Composite definition; v1.5, v2.0 and v2.1 are separate identities and never mixed into it.",
      },
      aa_coding_agents_v1_5: {
        version: frozenCodingAgents.version, status: "retained", count: frozenCodingAgents.count, collected_at: frozenCodingAgents.collected_at,
        path: "data/raw/aa-coding-agents-v1.5.json", url: frozenCodingAgents.endpoint,
        note: "AA replaced v1.5 with v2.0 on 2026-10-23 (different components). This is the last v1.5 capture with its own date; it is not refreshed and never compared with v2.0.",
      },
      aa_coding_agents_v2_0: {
        version: frozenCodingAgentsV20.version, status: "retained", count: frozenCodingAgentsV20.count, collected_at: frozenCodingAgentsV20.collected_at,
        path: "data/raw/aa-coding-agents-v2.0.json", url: frozenCodingAgentsV20.endpoint,
        note: "AA replaced v2.0 with v2.1 in November 2026 (FrontierCode-AA 2.0 replaces FrontierCode v1.1; Terminal-Bench 4.1 replaces 4.0). This is the last v2.0 capture with its own date; it is not refreshed and never compared with v2.1.",
      },
      aa_coding_agents_v2_1: {
        version: currentCodingAgents.version, status: "collected_separately", count: currentCodingAgents.count,
        path: "data/raw/aa-coding-agents-v2.1.json", url: currentCodingAgents.endpoint,
      },
      provider_meta: {
        version: "curated", status: providerMeta.openrouter_crosscheck ? "curated_country_crosschecked" : "curated",
        collected_at: providerMeta.collected_at, count: Object.keys(pmeta).length, path: "data/raw/provider-meta.json",
        note: providerMeta.openrouter_crosscheck
          ? `country cross-checked against OpenRouter's provider table (${providerMeta.collected_at}): ${providerMeta.openrouter_crosscheck.agree} agree, ${providerMeta.openrouter_crosscheck.explained.length} explained disputes, ${providerMeta.openrouter_crosscheck.disagreements.length} open, ${providerMeta.openrouter_crosscheck.not_listed.length + providerMeta.openrouter_crosscheck.no_headquarters.length} not checkable there. eu_hosted, non_us, hyperscaler and notes are first-party judgments last checked ${providerMeta.judgments_checked_at}.`
          : "Hand-curated; no mechanical cross-check recorded.",
      },
      epoch_eci: {
        version: epochEci.definition_version, status: "collected", collected_at: epochEci.collected_at,
        count: epochEci.counts?.general_models ?? epochEci.models?.length ?? 0,
        path: "data/raw/epoch-eci.json", url: epochEci.source?.urls?.general,
        note: "General ECI is source-published; software engineering ECI is refit from Epoch's official performance and difficulty exports with a two-benchmark minimum. Source rows are retained even when no current catalog family matches.",
      },
      composite: {
        version: "composite-v2-epoch-eci-aa5", status: "recompute_required_on_definition_change",
        collected_at: generated_at,
        note: "Composite definition v2 adds general and Software Engineering ECI as equal percentile slots. CR-634: the AA Intelligence slot is on Intelligence Index v5.0 (measured, or estimated from v4.x where AA has not rescored); the AA Coding Index slot keeps the frozen v4.x values. Historical Composite values are never bridged; recompute from common source slots when comparing definitions.",
      },
    },
    build_diagnostics: {
      cache_read_price_outliers: cacheReadOutliers,
      artificialanalysis_rows_input: aa.models.length,
      artificialanalysis_rows_output: modelRows.filter((row) => row.aa_model_id).length,
      artificialanalysis_openrouter_ambiguous_ids: ambiguousAaOrIds,
      artificialanalysis_huggingface_ambiguous_ids: ambiguousAaHfIds,
      openrouter_source_models: or.models.length,
      openrouter_ids_by_merged_family: [...orIdsByFamily.entries()]
        .filter(([, ids]) => ids.size > 1)
        .map(([family_key, ids]) => ({ family_key, source_ids: [...ids].sort() })),
      coding_agent_results_input: expectedAgentResults,
      coding_agent_results_output: attachedAgentResults,
      epoch_eci_attachment: {
        source_models: epochEci.models?.length ?? 0,
        mapped_families: epochEciAttachment.mapped.length,
        unmatched_source_models: epochEciAttachment.unmatched,
        ambiguous_source_models: epochEciAttachment.ambiguous,
        targets: epochEciAttachment.mapped,
      },
      // R4.4: the featured shortlist, auditable — every entry with the AA Intelligence
      // Index and the rank that put it there.
      featured_selection: {
        rule: `top ${FEATURED_TOP_N} model families by the best AA Intelligence Index across their variants; deprecated families excluded; pinned families always featured`,
        top_n: FEATURED_TOP_N,
        pins: [...FEATURED_PINS],
        families: featuredSelection.listing,
      },
    },
    models: modelRows,
    providers,
  };
  // CR-25.6: per-model category composite scores (Coding, Agentic & tool use, …) from the fixed anchor
  // sets in data/category-score-anchors.json — a model scores only with a result on every anchor.
  {
    const [{ buildBenchmarkView }, { buildBenchmarkMatrix }, { computeCategoryScores }] = await Promise.all([
      import("../lib/benchmark-view.mjs"), import("../lib/benchmark-matrix.mjs"), import("../lib/category-scores.mjs")]);
    const anchors = await readData("category-score-anchors.json");
    const matrix = buildBenchmarkMatrix(buildBenchmarkView(dataset), dataset, await readData("benchmark-taxonomy.json"), await readData("benchmark-caveats.json"));
    const { scores, resolved } = computeCategoryScores(matrix, anchors);
    for (const row of modelRows) { const s = scores.get(row.id); if (s) row.category_scores = s; }
    dataset.category_scores = { version: anchors.version, categories: resolved.map((c) => ({ key: c.key, label: c.label, group: c.group,
      rows: c.rows.map((r) => ({ id: r.id, name: r.name, version: r.version })) })) };
    console.log(`Category scores: ${resolved.map((c) => `${c.label} (${c.rows.length} anchors)`).join(", ")} for ${scores.size} model rows`);
  }
  // Keep the staging artifact intact for the private daily worker qualification policy.
  // `getDataset()` removes retired legacy-AA fields at the site/API boundary before any
  // model data reaches a public page, route, or client payload.
  await writeFile(OUT, JSON.stringify(dataset, null, 2));
  console.log("✓ dataset.json", dataset.counts);
}

build().catch((e) => { console.error(e); process.exit(1); });
