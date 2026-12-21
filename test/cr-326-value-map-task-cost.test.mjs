import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { comparableTaskCost } from "../lib/value-map.mjs";
import { FALLBACK_OUTPUT_TOKENS } from "../lib/effective-cost.mjs";

const lib = (f) => new URL(`../lib/${f}`, import.meta.url).href;
async function load(file, deps) {
  let out = ts.transpileModule(await readFile(new URL(`../lib/${file}`, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const d of deps) out = out.replace(`from "./${d}"`, `from "${lib(d)}"`);
  return import(`data:text/javascript;base64,${Buffer.from(out).toString("base64")}`);
}
const cost = await load("cost.ts", ["effective-cost.mjs", "regions.mjs", "free-route.mjs", "openrouter-pricing.mjs"]);
const client = await load("client-model.ts", ["composite.mjs", "family-representative.mjs"]);
const datasetPath = process.env.BH_TEST_DATASET_PATH ?? new URL("../data/dataset.json", import.meta.url);
const dataset = JSON.parse(await readFile(datasetPath, "utf8"));
const data = client.clientData(dataset);
const priced = data.models.map((m) => ({ m, price: cost.modelPrice(m, data, null) }))
  .filter(({ price }) => price.unit === "$/task" && price.value != null);

test("the dataset's default fixed-workload prices can be plotted", () => {
  assert.ok(priced.length > 0, "the dataset must contain adjusted prices");
  assert.equal(priced.filter(({ price }) => comparableTaskCost(price)).length, priced.length);
  for (const { m, price } of priced) {
    assert.equal(price.assumedTask, true, m.display_name);
    assert.equal(price.effective.inputs.output_tokens_per_task, FALLBACK_OUTPUT_TOKENS, m.display_name);
  }
});

test("price comparisons include free and raw prices and omit invalid or missing prices", () => {
  assert.equal(comparableTaskCost({ value: 0, unit: "$/task", assumedTask: true }), true);
  assert.equal(comparableTaskCost({ value: 3.5, unit: "$/1M tokens" }), true);
  assert.equal(comparableTaskCost({ value: -1, unit: "$/task" }), false);
  assert.equal(comparableTaskCost({ value: NaN, unit: "$/task" }), false);
  assert.equal(comparableTaskCost({ value: Infinity, unit: "$/task" }), false);
  assert.equal(comparableTaskCost({ value: null, unit: "$/task" }), false);
  assert.equal(comparableTaskCost(null), false);
});

test("comparable cost per task matches the selected route's rates and modeled token shares", () => {
  assert.ok(priced.length > 0, "the dataset must contain adjusted prices");
  for (const x of priced) {
    const i = x.price.effective.inputs;
    const output = i.output_tokens_per_task, input = i.input_tokens_per_task;
    // Output tokens are never cache-discounted, so their bill is a hard floor.
    const floor = (output * i.output_per_1m) / 1e6;
    assert.ok(x.price.value >= floor * 0.999, `${x.m.display_name}: $${x.price.value} below output floor $${floor}`);
    const cached = input * i.cache_hit_rate;
    const uncached = input - cached;
    // Cached reads have their own rate. With modeled cache writes, uncached input
    // costs the write rate whenever it exceeds the base input rate.
    const uncachedRate = i.cache_hit_rate > 0 ? Math.max(i.input_per_1m, i.cache_write_per_1m) : i.input_per_1m;
    const expected = floor + (cached * i.cache_read_per_1m + uncached * uncachedRate) / 1e6;
    assert.ok(Math.abs(x.price.value - expected) <= 1e-9,
      `${x.m.display_name}: $${x.price.value} differs from the modeled bill $${expected}`);
  }
});
