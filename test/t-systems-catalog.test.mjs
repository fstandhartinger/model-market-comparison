import test from "node:test";
import assert from "node:assert/strict";
import { parseTSystemsCatalog, readHubTable, parseEur, nameKey, hostingFor, locationScope } from "../lib/t-systems-catalog.mjs";

const HEAD = "<tr><th>Model</th><th>Provider</th><th>Cloud</th><th>Input</th><th>Output</th><th>Streaming output <span>tip</span></th><th>Tool calling</th><th>Context</th><th>In €/M</th><th>Out €/M</th><th>Cached €/M <span>Price per million prompt tokens</span></th><th>Plans</th></tr>";
const TELEKOM = "<b>Telekom</b> Hosted on T-Cloud Public — Telekom&#39;s sovereign infrastructure in Germany.";
const row = (model, provider, cloud, ctx, i, o, c, plans = "Essential Professional Agentic") => `<tr><td>${model}</td><td>${provider}</td><td>${cloud}</td><td>Text</td><td>Text</td><td>✓</td><td>✓</td><td>${ctx}</td><td>${i}</td><td>${o}</td><td>${c}</td><td>${plans}</td></tr>`;
const page = (...rows) => `<html><table>${HEAD}${rows.join("")}<tr><td colspan="13">No models match the current filters.</td></tr></table></html>`;
const fx = { rate: 1.1592, date: "2026-09-11" };
const previous = { models: [
  { model_name: "GPT OSS 120B", provider_org: "OpenAI", input_per_1m_eur: 0.2, output_per_1m_eur: 0.65, hosting_class: "sovereign_germany", region: "eu", server_location: "Germany", eu_hosted: true, is_externally_hosted: false, status: "active", notes: "old" },
  { model_name: "Gemini 3 Pro (≤200k)", provider_org: "Google", input_per_1m_eur: 1.8, output_per_1m_eur: 10.8, hosting_class: "routed_gcp_eu", region: "eu", status: "active" },
  { model_name: "Gemini 3 Pro (>200k)", provider_org: "Google", input_per_1m_eur: 3.6, output_per_1m_eur: 16.2, hosting_class: "routed_gcp_eu", region: "eu", status: "active" },
  { model_name: "Claude Opus 5", provider_org: "Anthropic", input_per_1m_eur: 4.95, output_per_1m_eur: 24.75, hosting_class: "routed_gcp_eu", server_location: "GCP EU regions", region: "eu", status: "active" },
] };

test("reads the table by header, skips chrome rows, parses EUR and keeps price tiers apart", () => {
  const rows = readHubTable(page(row("GPT-OSS 120B", "OpenAI", TELEKOM, "128K", "€0.20", "€0.65", "€0.03")));
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].model, rows[0].in, rows[0].out, rows[0].cached, rows[0].context], ["GPT-OSS 120B", 0.2, 0.65, 0.03, "128K"]);
  assert.equal(parseEur("—"), null);
  assert.equal(parseEur("n/a"), null);
  assert.throws(() => parseEur("$1.00"), /unreadable/);
  assert.notEqual(nameKey("Gemini 3 Pro (≤200k)"), nameKey("Gemini 3 Pro (>200k)"));
  assert.equal(nameKey("GPT-OSS 120B"), nameKey("GPT OSS 120B"));
  assert.equal(hostingFor("GCP / Azure Google Cloud Platform & Microsoft Azure").hosting_class, "routed_gcp_eu");
  assert.equal(hostingFor("Somewhere else"), null);
  assert.throws(() => readHubTable("<table><tr><th>Model</th></tr></table>"), /header columns missing/);
});

test("merges both tables, keeps audited hosting, converts with ECB, derives new and preview rows", () => {
  const llms = page(
    row("GPT-OSS 120B", "OpenAI", TELEKOM, "128K", "€0.20", "€0.65", "€0.03"),
    row("Gemini 3 Pro (≤200k)", "Google", "GCP Hosted on Google Cloud Platform (EU regions).", "200K", "€1.80", "€10.80", "n/a"),
    row("Gemini 3 Pro (>200k)", "Google", "GCP Hosted on Google Cloud Platform (EU regions).", "1M", "€3.60", "€16.20", "n/a"),
    row("Claude Opus 5", "Anthropic", "GCP / Azure Google Cloud Platform &amp; Microsoft Azure", "1M", "€4.95", "€24.75", "n/a", "Professional Agentic"),
    row("GLM 5.3 Flash", "Zhipu AI", TELEKOM, "1M", "—", "—", "—", "Test"),
  );
  const coding = page(row("GPT-5 Codex", "OpenAI", "Azure Hosted on Microsoft Azure (EU regions).", "400K", "€1.10", "€8.70", "n/a"), row("Claude Opus 5", "Anthropic", "GCP / Azure Google Cloud Platform &amp; Microsoft Azure", "1M", "€4.95", "€24.75", "n/a", "Professional Agentic"));
  const { models, diff } = parseTSystemsCatalog({ llms, coding }, previous, fx, { day: "2026-09-14" });
  const by = Object.fromEntries(models.map((m) => [m.model_name, m]));
  assert.equal(models.length, 6);
  assert.equal(by["GPT OSS 120B"].hosting_class, "sovereign_germany");
  assert.equal(by["GPT OSS 120B"].cache_read_per_1m_eur, 0.03);
  assert.equal(by["GPT OSS 120B"].cache_read_per_1m_usd, 0.03);
  assert.equal(by["GPT OSS 120B"].output_per_1m_usd, 0.75);
  assert.match(by["GPT OSS 120B"].notes, /checked 2026-09-14\. Telekom Hosted/);
  assert.equal(by["Gemini 3 Pro (>200k)"].input_per_1m_usd, 4.17);
  assert.equal(by["Claude Opus 5"].server_location, "GCP EU regions");
  assert.equal(by["GLM 5.3 Flash"].status, "preview");
  assert.equal(by["GLM 5.3 Flash"].input_per_1m_usd, null);
  assert.equal(by["GLM 5.3 Flash"].hosting_class, "sovereign_germany");
  assert.equal(by["GLM 5.3 Flash"].provider_org, "Z.ai");
  assert.equal(by["GPT-5 Codex"].hosting_class, "routed_azure_eu");
  assert.equal(by["GPT-5 Codex"].mapping, "derived");
  assert.deepEqual(diff, { added: ["GLM 5.3 Flash", "GPT-5 Codex"], removed: [], eur_price_changed: [] });
});

test("fails closed on conflicting duplicates, unknown cloud for new models, missing FX and large loss", () => {
  const a = page(row("Claude Opus 5", "Anthropic", "GCP / Azure x", "1M", "€4.95", "€24.75", "n/a"));
  const b = page(row("Claude Opus 5", "Anthropic", "GCP / Azure x", "1M", "€5.95", "€24.75", "n/a"));
  assert.throws(() => parseTSystemsCatalog({ llms: a, coding: b }, previous, fx, { day: "d" }), /differs between tables/);
  assert.throws(() => parseTSystemsCatalog({ llms: page(row("Mystery", "X", "Moon Hosted", "1M", "€1", "€1", "n/a"), row("Claude Opus 5", "Anthropic", "GCP / Azure x", "1M", "€4.95", "€24.75", "n/a"), row("GPT-OSS 120B", "OpenAI", TELEKOM, "128K", "€0.20", "€0.65", "€0.03")) }, previous, fx, { day: "d" }), /unknown Cloud/);
  assert.throws(() => parseTSystemsCatalog({ llms: a }, previous, null, { day: "d" }), /FX/);
  assert.throws(() => parseTSystemsCatalog({ llms: page(row("Only New", "OpenAI", TELEKOM, "1M", "€1", "€1", "n/a")) }, previous, fx, { day: "d" }), /refusing/);
});

// Real /models/llms/ markup captured 2026-11-05 (script blocks removed, base64 logo bytes replaced by "data:,").
// Failed with "header columns missing (Provider, In €/M, Out €/M, Cached €/M)" on the pre-fix parser.
import { readFileSync } from "node:fs";
const live = readFileSync(new URL("./fixtures/t-systems-llms-2026-11-05.html", import.meta.url), "utf8");

test("reads the 2026-11-05 layout: provider from logo alt, name from mc-model__name, Input/Output/Cached input prices", () => {
  const rows = readHubTable(live, "llms");
  assert.equal(rows.length, 3); // hidden one-cell detail row is chrome
  assert.deepEqual(rows.map((r) => [r.model, r.provider, r.in, r.out, r.cached]), [
    ["GLM 5.3", "Zhipu AI", 1.4, 4.4, 0.21],
    ["GLM 5.3 Flash", "Zhipu AI", 0.2, 0.6, 0.03],
    ["Claude Opus 5.5", "Anthropic", 3.92, 19.58, null],
  ]);
  assert.equal(rows[0].context, "1M");
  assert.equal(hostingFor(rows[0].cloud).hosting_class, "sovereign_germany");
  assert.equal(hostingFor(rows[2].cloud).hosting_class, "routed_gcp_eu");
});

test("2026-11-05 layout still fails closed on a missing or renamed column or missing provider identity", () => {
  assert.throws(() => readHubTable(live.replace(/>Cached input</g, ">Cache read<")), /header columns missing \(Cached input\)/);
  assert.throws(() => readHubTable(live.replace(/>Output</g, ">Completion<")), /header columns missing/);
  const noLogoAlt = live.replace(/ alt="Zhipu AI"/, "");
  assert.equal(readHubTable(noLogoAlt)[0].provider, "Zhipu AI");
  assert.throws(() => readHubTable(noLogoAlt.replace('id="ui-tooltip-48rj6qwf"', 'id="ui-tooltip-unlinked"')), /no provider/);
  assert.throws(() => readHubTable(live.replace(/mc-model__name/g, "x")), /without model name/);
  assert.throws(() => readHubTable(live.replace("€1.40", "$1.40")), /unreadable price/);
});

test("parseTSystemsCatalog works end-to-end on the 2026-11-05 layout", () => {
  const prev = { models: [{ model_name: "GLM 5.3", provider_org: "Z.ai", input_per_1m_eur: 1.4, output_per_1m_eur: 4.4, hosting_class: "sovereign_germany", region: "eu", status: "active" }] };
  const { models, diff } = parseTSystemsCatalog({ llms: live }, prev, fx, { day: "2026-11-09" });
  assert.equal(models.length, 3);
  const glm = models.find((m) => m.model_name === "GLM 5.3");
  assert.deepEqual([glm.input_per_1m_eur, glm.output_per_1m_eur, glm.cache_read_per_1m_eur], [1.4, 4.4, 0.21]);
  assert.equal(glm.input_per_1m_usd, Math.round(1.4 * fx.rate * 100) / 100);
  assert.deepEqual(diff.eur_price_changed, []);
  assert.deepEqual(diff.added.sort(), ["Claude Opus 5.5", "GLM 5.3 Flash"]);
});

// "Free on any active plan" at €0.00 (seen 2026-11-09 for d3, DiffusionGemma, DeepSeek V4.1 Flash) is included in a
// paid plan, not free per token: no per-token price and price_status "n/a", so it never ranks as the cheapest route.
test("plan-included €0.00 rows get no per-token price and price_status n/a; a priced row clears it again", () => {
  const free = page(row("GPT-OSS 120B", "OpenAI", TELEKOM, "128K", "€0.00", "€0.00", "€0.00", "Free on any active plan"));
  const { models } = parseTSystemsCatalog({ llms: free }, { models: [] }, fx, { day: "2026-11-09" });
  const m = models.find((x) => x.model_name === "GPT-OSS 120B");
  assert.equal(m.price_status, "n/a");
  assert.equal(m.input_per_1m_eur, null); assert.equal(m.output_per_1m_usd, null);
  assert.equal(m.cache_read_per_1m_eur, undefined);
  assert.match(m.notes, /Free on any active plan/);
  const priced = page(row("GPT-OSS 120B", "OpenAI", TELEKOM, "128K", "€0.20", "€0.65", "€0.03"));
  const again = parseTSystemsCatalog({ llms: priced }, { models }, fx, { day: "2026-11-10" }).models[0];
  assert.equal(again.price_status, undefined);
  assert.equal(again.input_per_1m_eur, 0.2);
  // A €0.00 row without the plan wording keeps the literal price (no silent reinterpretation).
  const zero = page(row("GPT-OSS 120B", "OpenAI", TELEKOM, "128K", "€0.00", "€0.00", "n/a"));
  assert.equal(parseTSystemsCatalog({ llms: zero }, { models: [] }, fx, { day: "d" }).models[0].input_per_1m_eur, 0);
});

// Real /models/llms/ markup captured 2026-11-14 (4 rows kept). Since 2026-11-12 the Telekom cloud reads "T Cloud Hosted on
// T Cloud Public — ... within the EU." (the old parser failed: unknown Cloud for new model d3-ultra) and a Location column
// says where routed models run; the Cloud text itself no longer says "(EU regions)".
const live14 = readFileSync(new URL("./fixtures/t-systems-llms-2026-11-14.html", import.meta.url), "utf8");

test("uses the provider tooltip when a preview model has a decorative logo", () => {
  const modelCell = '<span class="ui-tooltip__trigger" aria-describedby="ui-tooltip-thinking-machines"><img class="aifs-logo__image" alt></span>'
    + '<span class="aifs-tooltip ui-tooltip__content" id="ui-tooltip-thinking-machines" role="tooltip"> Thinking Machines </span>'
    + '<strong class="mc-model__name">Inkling 2 Mini</strong><span class="aifs-tag aifs-tag--small">Preview</span>';
  const page = live14.replace(
    /<td\b[^>]*data-label="Model"[^>]*>[\s\S]*?<\/td>/,
    '<td>' + modelCell + '</td>',
  );
  const row = readHubTable(page, "llms")[0];
  assert.deepEqual([row.model, row.provider, row.preview], ["Inkling 2 Mini", "Thinking Machines", true]);
  const { models } = parseTSystemsCatalog({ llms: page }, { models: [] }, fx, { day: "2026-11-30" });
  const model = models.find((entry) => entry.model_name === "Inkling 2 Mini");
  assert.deepEqual(
    [model.provider_org, model.status, model.price_status, model.input_per_1m_eur, model.output_per_1m_eur],
    ["Thinking Machines", "preview", "n/a", null, null],
  );
  const missingProvider = page.replace('role="tooltip"> Thinking Machines', 'role="status"> Thinking Machines');
  assert.throws(() => readHubTable(missingProvider, "llms"), /Inkling 2 Mini has no provider/);
});

test("reads the 2026-11-14 layout: T Cloud is Telekom sovereign hosting, Location is read per row", () => {
  const rows = readHubTable(live14, "llms");
  assert.deepEqual(rows.map((r) => [r.model, r.location]), [
    ["d3-ultra", "Germany (EU)"], ["GPT-6.1 Sol (≤272k)", "Sweden"], ["Claude Opus 5.5", "Europe"], ["Gemini 4 Argon", "Worldwide"],
  ]);
  assert.equal(hostingFor(rows[0].cloud).hosting_class, "sovereign_germany");
  assert.equal(hostingFor("T-Cloud Hosted on T-Cloud Public").hosting_class, "sovereign_germany");
  assert.equal(hostingFor("TCloud Hosted"), null);
  assert.equal(locationScope("Sweden"), "eu");
  assert.equal(locationScope("Worldwide"), "global");
  assert.equal(locationScope(null), null);
  assert.throws(() => locationScope("USA"), /unknown Location "USA"/);
});

test("2026-11-14 layout: Worldwide rows are never published as EU-hosted; EU rows keep audited hosting", () => {
  const prev = { models: [
    { model_name: "Gemini 4 Argon", provider_org: "Google", input_per_1m_eur: 3.96, output_per_1m_eur: 19.8, hosting_class: "routed_gcp_eu", server_location: "GCP EU regions", region: "eu", eu_hosted: true, is_externally_hosted: true, status: "active", mapping: "derived" },
    { model_name: "Claude Opus 5.5", provider_org: "Anthropic", input_per_1m_eur: 3.92, output_per_1m_eur: 19.58, hosting_class: "routed_gcp_eu", server_location: "GCP EU regions", region: "eu", eu_hosted: true, status: "active" },
  ] };
  const { models, diff } = parseTSystemsCatalog({ llms: live14 }, prev, fx, { day: "2026-11-14" });
  const by = Object.fromEntries(models.map((m) => [m.model_name, m]));
  assert.deepEqual([by["d3-ultra"].hosting_class, by["d3-ultra"].eu_hosted, by["d3-ultra"].price_status], ["sovereign_germany", true, "n/a"]);
  assert.deepEqual([by["GPT-6.1 Sol (≤272k)"].hosting_class, by["GPT-6.1 Sol (≤272k)"].eu_hosted], ["routed_azure_eu", true]);
  assert.deepEqual([by["Claude Opus 5.5"].hosting_class, by["Claude Opus 5.5"].server_location, by["Claude Opus 5.5"].eu_hosted], ["routed_gcp_eu", "GCP EU regions", true]);
  const g = by["Gemini 4 Argon"];
  assert.deepEqual([g.hosting_class, g.region, g.eu_hosted, g.mapping], ["routed_gcp_global", "global", false, "derived"]);
  assert.match(g.notes, /Location: Worldwide/);
  assert.deepEqual(diff.added.sort(), ["GPT-6.1 Sol (≤272k)", "d3-ultra"]);
  // Once the Location is an EU place again, the downgraded row is re-derived as EU from its Cloud text.
  const back = parseTSystemsCatalog({ llms: live14.replace(/Worldwide/g, "Europe") }, { models }, fx, { day: "2026-11-15" }).models.find((m) => m.model_name === "Gemini 4 Argon");
  assert.deepEqual([back.hosting_class, back.region, back.eu_hosted], ["routed_gcp_eu", "eu", true]);
});

test("2026-11-14 layout fails closed: unknown Location, Worldwide sovereign row, Cloud deferring to a missing Location column", () => {
  assert.throws(() => parseTSystemsCatalog({ llms: live14.replace(/>\s*Sweden\s*</, ">USA<") }, { models: [] }, fx, { day: "d" }), /unknown Location "USA"/);
  assert.throws(() => parseTSystemsCatalog({ llms: live14.replace(/Germany\s\(EU\)/g, "Worldwide") }, { models: [] }, fx, { day: "d" }), /no non-EU mapping/);
  assert.throws(() => readHubTable(live14.replace(/>Location</g, ">Region<")), /refers to a Location column/);
});

test("linked model names keep only the model label and UK rows remain outside the EU", () => {
  const page = live14
    .replace(/<strong class="(mc-model__name[^"]*)">Gemini 4 Argon<\/strong>/,
      '<a class="$1" href="/models/vertex/example/"><strong>Gemini 4 Argon</strong></a>')
    .replace(/Worldwide/g, "United Kingdom");
  assert.notEqual(page, live14.replace(/Worldwide/g, "United Kingdom"));
  const catalog = parseTSystemsCatalog({ llms: page }, { models: [] }, fx);
  const model = catalog.models.find((m) => m.model_name === "Gemini 4 Argon");
  assert.deepEqual(
    [model.hosting_class, model.server_location, model.region, model.eu_hosted],
    ["routed_gcp_global", "United Kingdom", "global", false],
  );
  const worldwide = parseTSystemsCatalog({ llms: live14 }, catalog, fx).models.find((m) => m.model_name === model.model_name);
  assert.match(worldwide.server_location, /Worldwide/);
});

test("zero-price previews on named paid plans stay out of per-token comparisons", () => {
  const page = live14.replace("Free on any active plan", "Essential Professional Agentic");
  assert.notEqual(page, live14);
  const model = parseTSystemsCatalog({ llms: page }, { models: [] }, fx).models.find((m) => m.model_name === "d3-ultra");
  assert.deepEqual(
    [model.status, model.price_status, model.input_per_1m_eur, model.output_per_1m_eur, model.cache_read_per_1m_eur],
    ["preview", "n/a", null, null, undefined],
  );
});
