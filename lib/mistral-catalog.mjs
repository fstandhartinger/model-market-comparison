// R9.1: executable collector for Mistral La Plateforme API pricing (data/raw/mistral.json).
// Pure parser: the server-rendered Mistral pricing HTML plus the previous snapshot in, the
// normalized `models` array out. Since 7 Oct 2026 the page is a set of plain tables (see below);
// the card-era notes that follow are kept for the identity and docs-page rules, which still apply.
//
// 20 Sep 2026 (iteration 134): the pricing page stopped rendering the copy-to-clipboard API id
// (`data-text`) it used to carry, so every card parsed without an id and the collector had failed
// closed since 16 Sep. Identity is therefore the card's own model name, normalized, matched against
// the curated snapshot (`api_model_id`, deliberately not `model_id`: build-dataset uses `model_id`
// as family identity and Mistral aliases like mistral-large-latest are not model names). A card the
// snapshot does not know needs its id from somewhere first-party: each card links its Mistral docs
// model page, and that page still carries the copyable id (`title="Click to copy: …"`). The fetcher
// resolves those pages and hands them in as `docs`; a new model whose id cannot be read that way
// fails the refresh closed rather than entering the snapshot unidentified.
//
// The same redesign dropped the per-card "Cached input (/M tokens)" line; the 7 Oct tables carry it
// again. When nothing publishes a cached price, the field is left out rather than carried over from
// an older snapshot under today's date.

// 7 Oct 2026 (bh-daily-collectors-fix): https://mistral.ai/pricing/api now answers 301 to
// https://docs.mistral.ai/inference/pricing, which serves the prices as plain server-rendered tables
// (`Model | Input | Cached input | Output`, one table per family section, under a "Prices /M Tokens"
// heading). The <mistral-block-card-model> cards and their category taxonomy are gone, so every run
// from 6 Oct failed closed with "no model cards". A row is a chat/text model when its input AND output
// cells are both bare per-million-token USD amounts: OCR (/1000 Pages), transcription (/Min), TTS
// (/M Chars), embeddings (output "—") and free moderation drop out. A struck-through list price with
// a sale price beside it publishes the sale price, which is what the API charges and what the model's
// own docs page lists; the list price goes into the row's notes. Cached input is back in the served
// HTML, so it is read from the table itself.

import { flightRecords, objects } from "./aa-rsc.mjs";

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
export const nameKey = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");

const COPY_ID_RE = /title="Click to copy: ([^"]+)"/g;
const TABLE_HEADER = ["model", "input", "cached input", "output"];
const AMOUNT_RE = /^\$([0-9]+(?:\.[0-9]+)?)$/;
const strip = (html) => decode(String(html).replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** One price cell: `{ price, list }` for a bare or sale USD amount, `null` for "—"/"Free", or `{ unit }` for any other unit. */
export function parseCell(html) {
  const text = strip(html);
  if (text === "—" || text === "-" || /^free$/i.test(text)) return null;
  const sale = /<ins\b[^>]*>([\s\S]*?)<\/ins>/.exec(html);
  if (sale) {
    const list = /<del\b[^>]*>([\s\S]*?)<\/del>/.exec(html);
    // Nothing may sit outside the struck and sale prices: a unit after them ("… /Min") is not per M tokens.
    if (strip(String(html).replace(/<del\b[^>]*>[\s\S]*?<\/del>/, "").replace(/<ins\b[^>]*>[\s\S]*?<\/ins>/, ""))) return { unit: text };
    const amount = (h) => AMOUNT_RE.exec(strip(h).replace(/^(original|sale) price:\s*/i, ""))?.[1];
    const price = amount(sale[1]), was = list ? amount(list[1]) : undefined;
    if (price === undefined || (list && was === undefined)) return { unit: text };
    return { price: Number(price), list: was === undefined ? null : Number(was) };
  }
  const m = AMOUNT_RE.exec(text);
  return m ? { price: Number(m[1]), list: null } : { unit: text };
}

/** One table row: name (link text without the ↗ marker and badges), docs URL and the three price cells. */
export function parseRow(html) {
  const cells = [...String(html).matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => m[1]);
  if (cells.length !== 4) throw new Error(`Mistral pricing: a table row has ${cells.length} cells, expected 4 (layout changed?)`);
  const link = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(cells[0]);
  const name = strip(link ? link[2] : cells[0]).replace(/\s*↗\s*$/, "").trim() || null;
  const href = link ? decode(link[1]) : null;
  const docs_url = href && /^\/models\//.test(href) ? `https://docs.mistral.ai${href}` : href && /^https:\/\/docs\.mistral\.ai\/models\//.test(href) ? href : null;
  const [input, cached, output] = cells.slice(1).map(parseCell);
  return { name, docs_url, input, cached, output };
}

const CURRENCIES = new Set(["USD", "EUR"]);
const isAmount = (cell) => cell != null && cell.price !== undefined;

/** Every priced chat/text row of every pricing table, deduped by normalized name. */
export function pricedChatCards(html) {
  const page = String(html);
  const tables = [...page.matchAll(/<table\b[\s\S]*?<\/table>/g)];
  if (tables.length === 0) throw new Error("Mistral pricing: no pricing tables (page layout changed?)");
  const byName = new Map();
  const unitIn = (text) => /Prices (\/M Tokens|\/1000 Pages|as marked)|(billed per minute)/i.exec(strip(text))?.slice(1).find(Boolean)?.toLowerCase();
  let from = 0;
  let sawMode = false, sawRegional = false;
  let tokenTables = 0, radioTables = 0;
  for (const [i, match] of tables.entries()) {
    const table = match[0];
    const head = page.slice(from, match.index);
    from = match.index + table.length;
    // Bare amounts mean "per million tokens" only because the section's "Prices" label says so. The
    // specialized sections (OCR "/1000 Pages", audio/moderation/time series "as marked") name a
    // non-token unit and hold no chat model. 28 Oct 2026: the label is now a badge rendered AFTER the
    // table inside its <section>; before, it was a heading above the table. Read the trailing badge
    // first — bounded by the section's closing tag so a neighbouring section's label is never
    // attributed to this table — and fall back to this section's own head text (everything after the
    // previous </section>, so the previous table's badge is out of scope) for the older heading and
    // the Voice agents "billed per minute" blurb, which has no badge at all. A section stating both
    // labels with different units is ambiguous and fails closed.
    const close = page.indexOf("</section>", from);
    const tail = close >= 0 && close < (tables[i + 1]?.index ?? page.length) ? page.slice(from, close) : "";
    const own = head.includes("</section>") ? head.slice(head.lastIndexOf("</section>") + "</section>".length) : head;
    const tailUnit = unitIn(tail), headUnit = unitIn(own);
    if (tailUnit && headUnit && tailUnit !== headUnit) throw new Error(`Mistral pricing: a pricing table has conflicting unit labels ("${headUnit}" vs "${tailUnit}")`);
    const unit = tailUnit ?? headUnit;
    if (unit === "as marked" || unit === "/1000 pages" || unit === "billed per minute") continue;
    const rows = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => m[0]);
    const header = [...(rows[0] ?? "").matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) => strip(m[1]).toLowerCase());
    // The Code models section kept its table header when Mistral deprecated its last listed model.
    if (!unit && rows.length === 1 && JSON.stringify(header) === JSON.stringify(TABLE_HEADER)
        && /<h2\b[^>]*>\s*Code models\s*<\/h2>/i.test(own)
        && /<\/tr>\s*<\/thead>\s*<tbody\b[^>]*>\s*<\/tbody>\s*<\/table>$/.test(table)) continue;
    // The current moderation and time-series tables have no unit: they list only free or self-hosted rows.
    const unpricedLabel = header[1] === "price" ? "free" : header[1] === "deploy" ? "self-hosted" : null;
    if (!unit && header.length === 2 && header[0] === "model" && unpricedLabel && rows.length > 1
        && rows.slice(1).every((row) => {
          const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => strip(m[1]).toLowerCase());
          return cells.length === 2 && cells[0] && cells[1] === unpricedLabel;
        })) continue;
    if (unit !== "/m tokens") throw new Error("Mistral pricing: a pricing table without its \"Prices /M Tokens\" unit heading (layout changed?)");
    tokenTables++;
    // November's per-table controls use radio buttons and a switch. Older pages may have one global
    // set of pressed buttons and a checkbox, which is sufficient for every table on that page.
    const controls = [...head.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, body]) => {
      const role = /\brole="([^"]+)"/.exec(attrs)?.[1];
      const checked = /\baria-checked="(true|false)"/.exec(attrs)?.[1];
      const pressed = /\baria-pressed="(true|false)"/.exec(attrs)?.[1];
      const label = strip(body).replace(/^(USD|EUR)\s*\(\s*[$€]\s*\)$/i, "$1").replace(/^(Batch|Priority) i$/, "$1");
      return { role, checked, pressed, label };
    });
    const usesRadioControls = controls.some(({ role }) => role === "radio");
    if (usesRadioControls) radioTables++;
    const pressed = controls
      .filter((c) => (c.role === "radio" ? c.checked : c.pressed) === "true")
      .map((c) => c.label);
    const currencies = pressed.filter((p) => CURRENCIES.has(p.toUpperCase()));
    const modes = pressed.filter((p) => !CURRENCIES.has(p.toUpperCase()));
    const hasModes = controls.some((c) => /^(?:Standard|Batch|Priority)$/i.test(c.label));
    if (hasModes) sawMode = true;
    if (JSON.stringify(modes) !== ((hasModes || usesRadioControls) ? '["Standard"]' : "[]")) throw new Error(`Mistral pricing: a pricing table is not on the Standard pricing mode (pressed: ${JSON.stringify(pressed)})`);
    const currencyTogglePresent = controls.some((c) => CURRENCIES.has(c.label.toUpperCase()));
    if (((currencyTogglePresent || usesRadioControls) && (currencies.length !== 1 || currencies[0].toUpperCase() !== "USD"))
        || currencies.length > 1) throw new Error(`Mistral pricing: a pricing table is not in USD (pressed: ${JSON.stringify(pressed)})`);
    const regional = controls.filter((c) => c.role === "checkbox" || c.role === "switch");
    if (regional.length > 0 || usesRadioControls) {
      sawRegional = true;
      if (regional.length !== 1 || regional[0].checked !== "false") throw new Error("Mistral pricing: a pricing table's regional-inference switch is not off (layout changed?)");
    }
    if (JSON.stringify(header) !== JSON.stringify(TABLE_HEADER)) throw new Error(`Mistral pricing: unexpected table header ${JSON.stringify(header)} (layout changed?)`);
    for (const rowHtml of rows.slice(1)) {
      const row = parseRow(rowHtml);
      if (!row.name || !isAmount(row.input) || !isAmount(row.output)) continue;
      if (row.cached != null && !isAmount(row.cached)) throw new Error(`Mistral pricing: ${row.name} has a cached-input price in another unit (${row.cached.unit})`);
      const card = { name: row.name, docs_url: row.docs_url, input: row.input.price, output: row.output.price, cached: row.cached?.price ?? null,
        list: row.input.list != null || row.output.list != null ? { input: row.input.list, cached: row.cached?.list ?? null, output: row.output.list } : null };
      const key = nameKey(card.name);
      const seen = byName.get(key);
      if (seen && (seen.input !== card.input || seen.output !== card.output || seen.cached !== card.cached)) throw new Error(`Mistral pricing: ${card.name} is listed twice with different prices`);
      if (!seen) byName.set(key, card);
    }
  }
  if (radioTables && radioTables !== tokenTables) throw new Error("Mistral pricing: missing per-table radio controls (layout changed?)");
  if (!sawMode) throw new Error("Mistral pricing: no Standard/Batch/Priority pricing-mode control on the page (layout changed?)");
  if (!sawRegional) throw new Error("Mistral pricing: no regional-inference switch on the page (layout changed?)");
  if (byName.size === 0) throw new Error("Mistral pricing: no priced chat models");
  return byName;
}

const FAMILY_PRICING_PAGES = new Set([
  "/models/mistral-7b",
  "/models/magistral-small",
  "/models/magistral-medium",
]);

// These preview pages publish both a short alias and a versioned ID for the same offer.
const VERSIONED_PREVIEW_IDS = new Map([
  ["/models/mistral-5-nano", "mistral-5-0-nano"],
  ["/models/mistral-5-flash", "mistral-5-0-flash"],
]);

/** Read the API identity and prices from the linked model page, or record a confirmed family-only row. */
export function parseMistralDocsModel(html, { path, expectedId } = {}) {
  const ids = [...new Set([...String(html).matchAll(COPY_ID_RE)].map((m) => decode(m[1]).trim()))];
  if (ids.length === 0 && path) {
    // The model page now embeds its model and USD prices in its public server-rendered payload.
    const candidates = [];
    for (const value of flightRecords(html).values()) {
      for (const { model } of objects(value)) {
        if (model?.href === path && Array.isArray(model.modelIds)) candidates.push(model);
      }
    }
    if (candidates.length !== 1) throw new Error(`Mistral docs: expected one model record for ${path}, found ${candidates.length}`);
    const model = candidates[0];
    // These pricing links point to family summaries with no version or callable endpoint.
    if (expectedId == null && FAMILY_PRICING_PAGES.has(path) && model.version === null
        && model.modelIds.length === 0 && Array.isArray(model.aliases) && model.aliases.length === 0
        && Array.isArray(model.endpoints) && model.endpoints.length === 0) {
      return { excluded_reason: "family_pricing_without_api_endpoint" };
    }
    const id = expectedId ?? VERSIONED_PREVIEW_IDS.get(path) ?? (model.modelIds.length === 1 ? model.modelIds[0] : null);
    if (typeof id !== "string" || !/^[\w.-]+$/.test(id) || !model.modelIds.includes(id)) {
      throw new Error(`Mistral docs: no unambiguous API id for ${path}`);
    }
    if (!Array.isArray(model.pricing)) throw new Error(`Mistral docs: missing prices for ${id}`);
    const priceFor = (label, ...directions) => {
      const rows = model.pricing.filter((row) => typeof row?.label === "string" && row.label.toLowerCase() === label);
      if (rows.length === 0 && label === "cached input") return null;
      if (rows.length !== 1 || !directions.includes(rows[0].direction) || rows[0].unit !== "/M Tokens"
          || !Number.isFinite(rows[0].priceUsd) || rows[0].priceUsd < 0) {
        throw new Error(`Mistral docs: invalid ${label} USD token price for ${id}`);
      }
      return rows[0].priceUsd;
    };
    return { api_model_id: id, input: priceFor("input", "input"), cached: priceFor("cached input", "inputCached", "input"), output: priceFor("output", "output") };
  }
  if (ids.length !== 1) throw new Error(`Mistral docs: expected exactly one copyable API id, found ${ids.length}`);
  // The page carries a USD/EUR toggle; the amounts are only dollars while USD is the pressed one.
  const pressed = [...String(html).matchAll(/<button\b[^>]*aria-pressed="true"[^>]*>\s*(USD|EUR)\s*<\/button>/gi)].map((m) => m[1].toUpperCase());
  if (/<button\b[^>]*>\s*(?:USD|EUR)\s*<\/button>/i.test(String(html)) && (new Set(pressed).size !== 1 || pressed[0] !== "USD")) throw new Error(`Mistral docs: ${ids[0]} page is not in USD (pressed: ${JSON.stringify(pressed)})`);
  const tokens = decode(String(html).replace(/<[^>]+>/g, "|")).split("|").map((t) => t.trim()).filter(Boolean);
  const priceBefore = (label) => {
    const i = tokens.findIndex((t, j) => t.toLowerCase() === label && /^\/m tokens$/i.test(tokens[j + 1] || ""));
    if (i < 0) return null;
    // Until 22 Oct 2026 the amount was two tokens ("$", "1.4"); it is now one ("$1.4").
    const m = AMOUNT_RE.test(tokens[i - 1] || "") ? AMOUNT_RE.exec(tokens[i - 1]) : tokens[i - 2] === "$" ? AMOUNT_RE.exec(`$${tokens[i - 1]}`) : null;
    if (!m) throw new Error(`Mistral docs: ${ids[0]} has a "${label}" label without a $ amount`);
    return Number(m[1]);
  };
  return { api_model_id: ids[0], input: priceBefore("input"), cached: priceBefore("cached input"), output: priceBefore("output") };
}

// A snapshot row is found by its curated name or by the name the pricing page last listed it under
// (`source_name`: the page calls the curated "GLM 5.3" "Z.ai GLM 5.3"), and — once its docs page has
// been read — by API id.
function snapshotIndex(previous) {
  const byKey = new Map();
  for (const m of previous.models || []) for (const n of [m.model_name, m.source_name]) if (n && !byKey.has(nameKey(n))) byKey.set(nameKey(n), m);
  return byKey;
}

/**
 * The rows whose Mistral docs model page has to be read, with the reason:
 *  - `api_id`: the curated snapshot does not name the row, so its id exists nowhere else;
 *  - `cache_read`: the row published a cached-input price that the pricing table no longer states.
 * Normally that is nothing at all.
 */
export function cardsNeedingDocs(html, previous = { models: [] }) {
  const byKey = snapshotIndex(previous);
  const needed = [];
  for (const [key, card] of pricedChatCards(html)) {
    const old = byKey.get(key);
    if (!old) needed.push({ card, reason: "api_id" });
    else if (old.cache_read_per_1m_usd !== undefined && card.cached === null) needed.push({ card, reason: "cache_read", expectedId: old.api_model_id });
  }
  return needed;
}

const SALE_NOTE_RE = /\s*Sale price on the Mistral pricing page \(list [^)]*\)\. No end date stated\./;
const money = (v) => (v == null ? "—" : `$${v}`);

export function parseMistralPricing(html, previous = { models: [] }, { minRetainedShare = 0.5, docs = new Map() } = {}) {
  const byName = pricedChatCards(html);
  const prev = previous.models || [];
  const oldByName = snapshotIndex(previous);
  const matched = new Set();
  const fresh = new Set();
  const models = [];
  for (const [key, card] of byName) {
    const doc = docs.get(key) ?? null;
    const old = oldByName.get(key) ?? (doc?.api_model_id ? prev.find((m) => m.api_model_id === doc.api_model_id) : undefined);
    if (doc?.excluded_reason && !old) continue;
    if (old && matched.has(old)) throw new Error(`Mistral pricing: "${card.name}" and another row both resolve to ${old.api_model_id}`);
    if (old) matched.add(old);
    const api_model_id = doc?.api_model_id ?? old?.api_model_id ?? null;
    if (!api_model_id) throw new Error(`Mistral pricing: no API id for "${card.name}"; the pricing page no longer publishes one and ${card.docs_url ? "its docs page was not resolved" : "the row links no docs model page"}`);
    // A resolved docs page states the same current prices; a disagreement means the two first-party
    // pages describe different offers and nothing may be published from either.
    for (const [field, label] of [["input", "input"], ["output", "output"]]) {
      if (doc?.[field] != null && doc[field] !== card[field]) throw new Error(`Mistral pricing: ${api_model_id} ${label} price differs between the pricing page ($${card[field]}) and its docs page ($${doc[field]})`);
    }
    // The sale note is regenerated every run: it appears with the sale and disappears when the list price returns.
    const baseNotes = String(old?.notes ?? "").replace(SALE_NOTE_RE, "").trim();
    const saleNote = card.list ? `Sale price on the Mistral pricing page (list ${money(card.list.input)} input / ${money(card.list.cached)} cached / ${money(card.list.output)} output per M tokens). No end date stated.` : "";
    const model = {
      ...(old || {}),
      model_name: old?.model_name ?? card.name,
      source_name: card.name,
      provider_org: old?.provider_org ?? (/^zai-/.test(api_model_id) ? "Z.ai" : "Mistral"),
      input_per_1m_usd: card.input,
      output_per_1m_usd: card.output,
      cache_read_per_1m_usd: card.cached ?? doc?.cached ?? undefined,
      region: "eu",
      api_model_id,
      notes: [baseNotes, saleNote].filter(Boolean).join(" ") || undefined,
    };
    if (!old) { model.mapping = "derived"; fresh.add(model); }
    for (const k of Object.keys(model)) if (model[k] === undefined) delete model[k];
    models.push(model);
  }
  if (prev.length > 0 && matched.size < prev.length * minRetainedShare) {
    throw new Error(`Mistral pricing: only ${matched.size}/${prev.length} previous models still listed; refusing to replace the snapshot`);
  }
  if (models.length === 0) throw new Error("Mistral pricing: no priced chat models with an API id");
  const oldOf = (m) => prev.find((o) => matched.has(o) && o.api_model_id === m.api_model_id);
  return {
    models,
    diff: {
      added: models.filter((m) => fresh.has(m)).map((m) => m.api_model_id),
      removed: prev.filter((m) => !matched.has(m)).map((m) => m.model_name),
      price_changed: models.filter((m) => {
        const o = oldOf(m);
        return o && (o.input_per_1m_usd !== m.input_per_1m_usd || o.output_per_1m_usd !== m.output_per_1m_usd);
      }).map((m) => m.api_model_id),
      cache_read_dropped: prev.filter((m) => matched.has(m) && m.cache_read_per_1m_usd !== undefined
        && models.find((n) => n.api_model_id === m.api_model_id)?.cache_read_per_1m_usd === undefined).map((m) => m.model_name),
    },
  };
}
