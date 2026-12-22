import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseProviderPolicyPage, pageFacetCount, facetCrosscheck, applyOverrides, keepsDataPrivate, offerPolicySlug, policyIndex, POLICY_OVERRIDES,
} from "../lib/openrouter-data-policy.mjs";

const row = (slug, name, trains, retention, hq = "United States") =>
  `<tr><td class="or-table__cell"><a href="/provider/${slug}">${name}</a></td>` +
  `<td class="or-table__cell text-sm">${trains}</td><td class="or-table__cell text-sm">${retention}</td>` +
  `<td class="or-table__cell text-sm">Yes</td><td class="or-table__cell text-sm">${hq}</td></tr>`;

const page = (...rows) => `<table><thead><tr><th>Provider</th><th>Trains</th><th>Retention</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;

test("a provider passes only when it does not train AND keeps nothing", () => {
  const parsed = parseProviderPolicyPage(page(
    row("good", "Good Co", "No", "Zero retention"),
    row("trains", "Trainer", "Yes", "Zero retention"),
    row("keeps", "Keeper", "No", "30 days"),
    row("both-bad", "Both Bad", "Yes", "30 days"),
  ));
  const by = Object.fromEntries(parsed.map((p) => [p.slug, keepsDataPrivate(p)]));
  assert.deepEqual(by, { good: true, trains: false, keeps: false, "both-bad": false });
});

test("an unreadable cell stays unknown instead of silently failing the provider", () => {
  // Filtering a provider out asserts that it trains on or retains your data. A cell we
  // could not parse is not that assertion, so it must not become `false`.
  const [p] = parseProviderPolicyPage(page(row("mystery", "Mystery", "—", "—")));
  assert.equal(p.does_not_train, null);
  assert.equal(p.zero_retention, null);
  assert.equal(keepsDataPrivate(p), null);
});

test("Chutes is overridden to satisfy both guarantees, and the reason is recorded", () => {
  const [chutes] = applyOverrides(parseProviderPolicyPage(page(row("chutes", "Chutes", "No", "30 days"))));
  assert.equal(keepsDataPrivate(chutes), true);
  assert.match(chutes.override, /miscategorises/i);
  assert.ok(POLICY_OVERRIDES.chutes.reason);
});

test("an override does not leak to any other provider", () => {
  const [other] = applyOverrides(parseProviderPolicyPage(page(row("elsewhere", "Elsewhere", "No", "30 days"))));
  assert.equal(other.override, null);
  assert.equal(keepsDataPrivate(other), false);
});

test("an OpenRouter route resolves through the endpoint tag, not a provider name", () => {
  // `provider_name: "Google"` is ambiguous between Google Vertex and Google AI Studio,
  // which have different retention policies; the tag is unambiguous.
  assert.equal(offerPolicySlug({ platform: "OpenRouter", provider: "Google", endpoint_tag: "google-vertex/global/standard" }), "google-vertex");
  assert.equal(offerPolicySlug({ platform: "OpenRouter", provider: "Google", endpoint_tag: "google-ai-studio/global" }), "google-ai-studio");
  assert.equal(offerPolicySlug({ platform: "OpenRouter", provider: "X", endpoint_tag: null }), null);
  assert.equal(offerPolicySlug({ platform: "OpenRouter", provider: "SambaNova", endpoint_tag: "sambanova-turbo/us" }), "sambanova");
  assert.equal(offerPolicySlug({ platform: "AWS Bedrock", provider: "AWS Bedrock" }), "amazon-bedrock");
  assert.equal(offerPolicySlug({ platform: "IONOS", provider: "IONOS" }), null);
});

test("the parser refuses a page it does not recognise rather than returning nothing", () => {
  assert.throws(() => parseProviderPolicyPage("<html><body>redesigned</body></html>"), /provider table/);
  // marker present but every row lost its /provider/ link: a layout change, not an empty list
  assert.throws(() => parseProviderPolicyPage('<table><tr><td class="or-table__cell">No</td></tr></table>'), /no provider rows/);
});

test("the shipped snapshot agrees with OpenRouter's own published filter counts", () => {
  const snap = JSON.parse(readFileSync(new URL("../data/raw/openrouter-data-policy.json", import.meta.url), "utf8"));
  const { zero_retention, does_not_train } = snap.facet_crosscheck;
  assert.equal(zero_retention.parsed, zero_retention.page);
  assert.equal(does_not_train.parsed, does_not_train.page);
  assert.ok(snap.source.url.startsWith("https://openrouter.ai/"));
  assert.ok(snap.source.retrieved_at);
  const index = policyIndex(snap);
  assert.equal(index.get("chutes"), true, "the Chutes override must survive into the snapshot");
  assert.ok(index.size >= 50);
});

// CR-856 (daily repair 2026-11-24): OpenRouter inserted a "Provisional" yes/no column before
// "Headquarters". The fixed cell index then read "No" as every provider's headquarters, and the
// provider-meta cross-check reported 99 country disagreements. Columns now come from the header.
const th = (label) => `<th class="or-table__header-cell" scope="col"><button type="button"><span class="min-w-0">${label}</span><svg aria-hidden="true"></svg></button></th>`;
const td = (v) => `<td class="or-table__cell text-sm">${v}</td>`;
const page1124 = (...rows) => `<table><thead class="or-table__header--sticky"><tr class="or-table__row">` +
  ["Provider", "Trains", "Retention", "BYOK", "Provisional", "Headquarters", "Terms of service", "Privacy policy"].map(th).join("") +
  `</tr></thead><tbody>${rows.join("")}</tbody></table>`;
const row1124 = (slug, name, trainsV, retention, provisional, hq) =>
  `<tr class="or-table__row">${td(`<a href="/provider/${slug}">${name}</a>`)}${td(trainsV)}${td(retention)}${td("Yes")}${td(provisional)}${td(hq)}${td("Terms")}${td("Privacy")}</tr>`;

test("CR-856: headquarters is read from the column the header names, not a fixed position", () => {
  const parsed = parseProviderPolicyPage(page1124(
    row1124("tencent", "Tencent Cloud", "No", "Retains prompts", "No", "China"),
    row1124("unbiased", "Unbiased", "No", "Zero retention", "Yes", "United States"),
    row1124("nohq", "No HQ", "Yes", "Zero retention", "No", "—"),
  ));
  const by = Object.fromEntries(parsed.map((p) => [p.slug, p]));
  assert.equal(by.tencent.headquarters, "China");
  assert.equal(by.unbiased.headquarters, "United States");
  assert.equal(by.nohq.headquarters, null);
  assert.equal(keepsDataPrivate(by.unbiased), true);
  assert.equal(keepsDataPrivate(by.tencent), false);
  assert.equal(by.nohq.does_not_train, false);
});

test("CR-856: a yes/no value in the headquarters column is a layout change, not a country", () => {
  // Header without a Headquarters label: the legacy position 4 is now the Provisional flag.
  const shifted = `<table><thead><tr>${["Provider", "Trains", "Retention", "BYOK", "Provisional"].map(th).join("")}</tr></thead><tbody>` +
    row1124("tencent", "Tencent Cloud", "No", "Retains prompts", "No", "China") + `</tbody></table>`;
  assert.throws(() => parseProviderPolicyPage(shifted), /headquarters column reads "No"/);
});

// 2026-12-03: the Provider cell became a row header `<th scope="row" class="or-table__cell ...">`. Reading
// only `<td>` cells shifted every column by one ("Trains" read the Retention text), so all providers parsed
// as unknown and the facet cross-check failed (zero-retention 0 ≠ 51) for three dailies.
const rowHead = (v) => `<th class="or-table__cell or-table__row-head text-left" scope="row"><div class="flex"><span role="img" aria-label="Favicon for X"></span>${v}</div></th>`;
const row1203 = (slug, name, trainsV, retention, hq) =>
  `<tr class="or-table__row group cursor-pointer">${rowHead(`<a class="truncate" href="/provider/${slug}">${name}</a>`)}${td(trainsV)}${td(retention)}${td("Yes")}${td("No")}${td(hq)}${td("Terms")}${td("Privacy")}${td("2.3T")}</tr>`;

test("2026-12-03 layout: a <th scope=row> provider cell keeps the columns aligned", () => {
  const parsed = parseProviderPolicyPage(page1124(
    row1203("openai", "OpenAI", "No", "Retains prompts", "United States"),
    row1203("unbiased", "Unbiased", "No", "Zero retention", "United States"),
    row1203("minimax", "MiniMax", "Unknown", "Unknown", "Singapore"),
  ));
  const by = Object.fromEntries(parsed.map((p) => [p.slug, p]));
  assert.equal(by.openai.name, "OpenAI");
  assert.equal(by.openai.does_not_train, true);
  assert.equal(by.openai.zero_retention, false);
  assert.equal(by.openai.headquarters, "United States");
  assert.equal(keepsDataPrivate(by.unbiased), true);
  assert.equal(by.minimax.does_not_train, null);
  assert.equal(by.minimax.zero_retention, null);
  assert.equal(keepsDataPrivate(by.minimax), null);
  assert.equal(by.minimax.headquarters, "Singapore");
});

// CR-1049 (daily repair 2026-12-22): OpenRouter swapped the filter labels' `class="truncate"` for generated class names.
// Both page counts read null, the snapshot was written unconfirmed and the shipped-snapshot test stopped the day.
const facetHtml = (cls, label, n) => `<label><span class="${cls}">${label}</span><span class="${cls} tabular">${n}</span></label>`;

test("CR-1049: the page's filter counts are read whatever its CSS classes are called", () => {
  for (const cls of ["truncate", "xb3r6kr xlyipyv xuxw1ft"]) {
    const html = facetHtml(cls, "Zero retention", 58) + facetHtml(cls, "Does not train", 96) + row("a", "A", "No", "Zero retention");
    assert.equal(pageFacetCount(html, "Zero retention"), 58);
    assert.equal(pageFacetCount(html, "Does not train"), 96);
  }
  assert.equal(pageFacetCount(page(row("a", "A", "No", "Zero retention")), "Zero retention"), null);
  assert.equal(pageFacetCount(facetHtml("x", "Zero retention", 1) + facetHtml("x", "Zero retention", 2), "Zero retention"), null);
});

test("CR-1049: a missing or different page count refuses the snapshot instead of writing it unconfirmed", () => {
  const table = page(row("a", "A", "No", "Zero retention"), row("b", "B", "No", "30 days"));
  const parsed = parseProviderPolicyPage(table);
  const counts = (zero, train) => facetHtml("x", "Zero retention", zero) + facetHtml("x", "Does not train", train) + table;
  assert.deepEqual(facetCrosscheck(counts(1, 2), parsed), {
    zero_retention: { page: 1, parsed: 1 }, does_not_train: { page: 2, parsed: 2 },
  });
  assert.throws(() => facetCrosscheck(table, parsed), /page count not found/);
  assert.throws(() => facetCrosscheck(counts(2, 2), parsed), /zero_retention: parsed 1 ≠ page 2/);
});
