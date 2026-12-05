import { test } from "node:test";
import assert from "node:assert/strict";
import { topFamilies } from "../scripts/top5.mjs";

const model = (id, benchmarks, extra = {}) => ({ id, family_key: id, family_name: id,
  display_name: id, variant: "default", offers: [{ unit: "per_1m_token", platform: "Test",
    provider: "Test", region: "US", input_per_1m: 1, output_per_1m: 1, data_private: true }], benchmarks, ...extra });
const dataset = (models) => ({ models, providers: [], sources: {}, benchmark_results: { observations: [], registry: [], details: {}, coverage: { by_model: {} } } });

for (const slot of ["epoch_eci", "epoch_eci_software"]) {
  test(`top-five uses ${slot} to separate models tied on AA`, () => {
    const rows = topFamilies(dataset([model("low", { aa_coding_agent_index_v2_1: 50, [slot]: 120 }), model("high", { aa_coding_agent_index_v2_1: 50, [slot]: 160 })]), 2);
    assert.equal(rows[0]?.family_key, "high");
    assert.ok(rows[0]?.composite > rows[1]?.composite);
  });
}

test("evidence-free featured families cannot enter the top five", () => {
  const rows = topFamilies(dataset([
    model("empty", {}, { featured: true }),
    model("measured", { aa_coding_agent_index_v2_1: 80 }),
  ]));
  assert.deepEqual(rows.map((r) => r.family_key), ["measured"]);
});

test("evidence-free defaults cannot crowd measured families out of the candidate limit", () => {
  const rows = topFamilies(dataset([
    ...Array.from({ length: 31 }, (_, index) => model(`empty-${index}`, {})),
    model("measured-low", { aa_coding_agent_index_v2_1: 20 }),
    model("measured-high", { aa_coding_agent_index_v2_1: 80 }),
  ]));
  assert.deepEqual(rows.map((r) => r.family_key), ["measured-high", "measured-low"]);
});

test("family collapse prefers own coverage over a thin sibling's higher imputed score", () => {
  const ds = dataset([
    model("thin", { aa_coding_agent_index_v2_1: 100 }, { family_key: "family" }),
    model("measured", { aa_coding_agent_index_v2_1: 80, epoch_eci_software: 80 }, { family_key: "family" }),
    model("reference", { aa_coding_agent_index_v2_1: 90, epoch_eci_software: 90 }),
  ]);
  assert.equal(topFamilies(ds).find((r) => r.family_key === "family").name, "measured");
});

test("a legacy lifecycle flag cannot take an offered and measured family out of the top-five pool", () => {
  const rows = topFamilies(dataset([
    model("retired", { aa_coding_agent_index_v2_1: 100 }, { deprecated: true }),
    model("current", { aa_coding_agent_index_v2_1: 80 }),
  ]));
  assert.deepEqual(rows.map((r) => r.family_key), ["retired", "current"]);
});

// A family source belongs to the product; effort-specific AA values stay exact.
test("family-scoped Epoch evidence reaches a measured sibling before ranking", () => {
  const models = [
    model("family-high", { aa_coding_agent_index_v2_1: 90, epoch_eci_software: 90 }, { family_key: "family", variant: "high" }),
    model("family-default", { epoch_eci: 100 }, { family_key: "family" }),
    model("reference", { aa_coding_agent_index_v2_1: 100, epoch_eci_software: 100, epoch_eci: 10 }),
  ];
  const row = topFamilies(dataset(models)).find((r) => r.family_key === "family");
  const withoutDonor = topFamilies(dataset(models.filter((m) => m.id !== "family-default")))
    .find((r) => r.family_key === "family");
  assert.equal(row.name, "family-high");
  assert.ok(row.composite > withoutDonor.composite);
});

test("default chart scope excludes unavailable and training-enabled-only routes", () => {
  const rows = topFamilies(dataset([
    model("unavailable", { aa_coding_agent_index_v2_1: 100 }, { offers: [] }),
    model("training", { aa_coding_agent_index_v2_1: 99 }, { offers: [{ unit: "per_1m_token",
      platform: "Test", provider: "Test", input_per_1m: 1, output_per_1m: 1, data_private: false }] }),
    model("available", { aa_coding_agent_index_v2_1: 80 }),
  ]));
  assert.deepEqual(rows.map((r) => r.family_key), ["available"]);
});
