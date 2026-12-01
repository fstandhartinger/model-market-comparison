import { test } from "node:test";
import assert from "node:assert/strict";
import { compileTsModule, importTsModule } from "./helpers/transpile-ts.mjs";

const clientModelModule = await compileTsModule(new URL("../lib/client-model.ts", import.meta.url));
const variants = await importTsModule(new URL("../lib/variants.ts", import.meta.url), { "./client-model": clientModelModule });

const model = (family_key, variant, agent, { composite = 50, coverage = agent == null ? 0 : 1 } = {}) => ({
  id: `${family_key}::${variant}`,
  family_key,
  variant,
  scores: { composite, aa_coding_agent: agent },
  composite_coverage: coverage,
});

test("collapse picks the strongest measured GPT effort for the selected score", () => {
  // The family is represented by its best measured configuration (like AA's
  // Coding-Agent "max across harnesses") — not a static effort preference.
  const models = [
    model("gpt-5.5", "high", null),
    model("gpt-5.5", "medium", 70.5),
    model("gpt-5.5", "xhigh", 76.4),
  ];
  assert.equal(variants.preferredVariantIds(models, "aa_coding_agent").get("gpt-5.5"), "gpt-5.5::xhigh");
});

test("collapse keeps DeepSeek Coding-Agent evidence instead of an unmeasured max row", () => {
  const models = [
    model("deepseek-v4-pro", "high", 47.3),
    model("deepseek-v4-pro", "max", null),
    model("deepseek-v4-pro", "non-reasoning", null),
  ];
  assert.equal(variants.preferredVariantIds(models, "aa_coding_agent").get("deepseek-v4-pro"), "deepseek-v4-pro::high");
});

test("collapse prefers an explicit GLM max result over a generic default alias", () => {
  const models = [
    model("glm-5.2", "default", 57.9),
    model("glm-5.2", "max", null, { composite: 78.6, coverage: 5 }),
    model("glm-5.2", "non-reasoning", null),
  ];
  assert.equal(variants.preferredVariantIds(models, "composite").get("glm-5.2"), "glm-5.2::max");
});

test("neutral Composite fallback cannot replace a measured family representative", () => {
  const models = [
    model("claude-sonnet-5", "high", null, { composite: 50, coverage: 0 }),
    model("claude-sonnet-5", "max", null, { composite: 94.9, coverage: 2 }),
    model("claude-sonnet-5", "designarena", null, { composite: 100, coverage: 1 }),
  ];
  assert.equal(
    variants.preferredVariantIds(models, "composite").get("claude-sonnet-5"),
    "claude-sonnet-5::max",
  );
});

test("collapsed representative fallback is deterministic and prefers a measured Claude effort", () => {
  const medium = model("claude-sonnet-4.6", "medium", 54.2, { composite: 70, coverage: 1 });
  const nonReasoningLow = model("claude-sonnet-4.6", "non-reasoning-low", null, { composite: 60, coverage: 1 });
  for (const rows of [[medium, nonReasoningLow], [nonReasoningLow, medium]]) {
    assert.equal(
      variants.preferredVariantIds(rows, "composite").get("claude-sonnet-4.6"),
      "claude-sonnet-4.6::medium",
    );
  }
});

test("family collapse uses the strongest measurement even when legacy lifecycle metadata is present", () => {
  const reasoning = { ...model("mixed", "reasoning", 90), deprecated: true };
  const defaultEffort = { ...model("mixed", "default", 70), deprecated: false };
  const rows = [reasoning, defaultEffort, model("unrelated", "default", 60)];
  const preferred = variants.preferredVariantIds(rows, "aa_coding_agent");
  assert.deepEqual(variants.collapseModels(rows, preferred).map(({ id }) => id), ["mixed::reasoning", "unrelated::default"]);
});
