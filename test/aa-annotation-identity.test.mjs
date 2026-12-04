import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 9 Oct 2026 (self-heal 2026-10-09-a1): AA added "GPT-6 Sol (Daybreak Blue, max)" next to "GPT-6 Sol (Max)".
// The whole parenthetical was dropped because it names an effort, so both rows became gpt-6-sol::max and the
// daily build stopped with "Artificial Analysis normalization collision". The SKU part must stay identity;
// provenance notes such as "Default Fallback" must not split a family.
//
// CR-933 (4 Dec 2026): the build no longer ingests the retired legacy AA model feed. The rows it created keep the
// identity that feed produced in data/raw/model-identity.json, so the guarantees are checked there.
const identity = JSON.parse(readFileSync(new URL("../data/raw/model-identity.json", import.meta.url), "utf8"));
const byId = new Map(identity.rows.map((row) => [row.id, row]));

test("an AA SKU named inside an effort annotation keeps its own family instead of colliding", () => {
  assert.equal(byId.get("gpt-6-sol::max")?.family_key, "gpt-6-sol");
  assert.equal(byId.get("gpt-6-sol-daybreak-blue::max")?.family_key, "gpt-6-sol-daybreak-blue");
  assert.notEqual(byId.get("gpt-6-sol::max").display_name, byId.get("gpt-6-sol-daybreak-blue::max").display_name);
});

test("provenance notes stay out of the identity: no Default Fallback row splits a family", () => {
  const fallbacks = identity.rows.filter((row) => /Default Fallback\)$/.test(row.display_name));
  assert.ok(fallbacks.length, "identity file no longer has a Default Fallback row to check");
  for (const row of fallbacks) assert.ok(!/fallback/.test(row.family_key), `${row.display_name} → ${row.family_key}`);
});
