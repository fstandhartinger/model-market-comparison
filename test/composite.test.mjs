import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { importTsModule } from "./helpers/transpile-ts.mjs";
import {
  compositeEvidenceCount,
  computeCompositeScoreDetails,
  computeCompositeScores,
} from "../lib/composite.mjs";

const inputsFromDataset = (dataset) => dataset.models.map((model) => ({
  id: model.id,
  scores: {
    aa_coding_agent: model.benchmarks?.aa_coding_agent_index ?? null,
    epoch_eci: model.benchmarks?.epoch_eci ?? null,
    epoch_eci_software: model.benchmarks?.epoch_eci_software ?? null,
    designarena_frontend: model.designarena?.frontend?.elo ?? null,
    designarena_fullstack: model.designarena?.fullstack?.elo ?? null,
  },
  designarenaBattles: {
    frontend: model.designarena?.frontend?.battles ?? null,
    fullstack: model.designarena?.fullstack?.battles ?? null,
  },
}));

test("observed slots use per-source percentiles and clamp Coding Agent values", () => {
  const scores = computeCompositeScores([
    { id: "below-range", scores: { aa_coding_agent: -20 } },
    { id: "middle", scores: { aa_coding_agent: 50 } },
    { id: "above-range", scores: { epoch_eci: 250 } },
    { id: "coding-high", scores: { aa_coding_agent: 250 } },
  ]);

  assert.equal(scores.get("below-range"), 0);
  assert.equal(scores.get("middle"), 50);
  assert.equal(scores.get("coding-high"), 100);
  // A source with only one unique observed value contains no relative signal.
  assert.equal(scores.get("above-range"), 50);
});

test("all-missing and non-finite rows receive the neutral fallback", () => {
  const scores = computeCompositeScores([
    { id: "missing", scores: {} },
    {
      id: "non-finite",
      scores: {
        epoch_eci: Number.NaN,
        aa_coding_agent: Number.POSITIVE_INFINITY,
        designarena_frontend: Number.NEGATIVE_INFINITY,
      },
      designarenaBattles: { frontend: 10_000 },
    },
  ]);

  assert.equal(scores.get("missing"), 50);
  assert.equal(scores.get("non-finite"), 50);
  assert.equal(compositeEvidenceCount({ id: "missing", scores: {} }), 0);
  assert.deepEqual(computeCompositeScores([]), new Map());
  assert.deepEqual(computeCompositeScoreDetails([]), { scores: new Map(), baseScores: new Map() });
});

test("Epoch general and software ECI are independent Composite percentile slots", () => {
  const rows = [
    { id: "low", scores: { epoch_eci: 100, epoch_eci_software: 110 } },
    { id: "high", scores: { epoch_eci: 170, epoch_eci_software: 180 } },
  ];
  const scores = computeCompositeScores(rows);
  assert.equal(compositeEvidenceCount(rows[0]), 2);
  assert.equal(compositeEvidenceCount(rows[1]), 2);
  assert.equal(scores.get("low"), 0);
  assert.equal(scores.get("high"), 100);
});

test("unreliable DesignArena boards are omitted before model-mean imputation", () => {
  const scores = computeCompositeScores([
    {
      id: "low-elo",
      scores: { aa_coding_agent: 50, designarena_frontend: 600 },
      designarenaBattles: { frontend: 199 },
    },
    {
      id: "high-elo",
      scores: { aa_coding_agent: 50, designarena_frontend: 1400 },
      designarenaBattles: { frontend: 199 },
    },
  ]);

  assert.equal(scores.get("low-elo"), 50);
  assert.equal(scores.get("high-elo"), 50);
  assert.equal(compositeEvidenceCount({
    id: "low-elo",
    scores: { aa_coding_agent: 50, designarena_frontend: 600 },
    designarenaBattles: { frontend: 199 },
  }), 1);
  assert.equal(compositeEvidenceCount({
    id: "da-boundary-low",
    scores: { designarena_frontend: 1200 },
    designarenaBattles: { frontend: 199 },
  }), 0);
  assert.equal(compositeEvidenceCount({
    id: "da-boundary-high",
    scores: { designarena_frontend: 1200 },
    designarenaBattles: { frontend: 200 },
  }), 1);
});

test("DesignArena boards are independent percentile slots instead of a variable average", () => {
  const scores = computeCompositeScores([
    {
      id: "frontend-low",
      scores: { designarena_frontend: 1000 },
      designarenaBattles: { frontend: 500 },
    },
    {
      id: "frontend-high",
      scores: { designarena_frontend: 1400 },
      designarenaBattles: { frontend: 500 },
    },
    {
      id: "fullstack-low",
      scores: { designarena_fullstack: 600 },
      designarenaBattles: { fullstack: 500 },
    },
    {
      id: "fullstack-high",
      scores: { designarena_fullstack: 1000 },
      designarenaBattles: { fullstack: 500 },
    },
    {
      id: "opposite-extremes",
      scores: { designarena_frontend: 1400, designarena_fullstack: 600 },
      designarenaBattles: { frontend: 500, fullstack: 500 },
    },
  ]);

  assert.equal(scores.get("frontend-low"), 0);
  assert.equal(scores.get("frontend-high"), 100);
  assert.equal(scores.get("fullstack-low"), 0);
  assert.equal(scores.get("fullstack-high"), 100);
  assert.equal(scores.get("opposite-extremes"), 50);
});

test("missing slots inherit the model's mean observed percentile", () => {
  const scores = computeCompositeScores([
    {
      id: "low",
      scores: {
        epoch_eci: 0,
        aa_coding_agent: 0,
        epoch_eci_software: 0,
        designarena_frontend: 600,
        designarena_fullstack: 600,
      },
      designarenaBattles: { frontend: 500, fullstack: 500 },
    },
    {
      id: "high",
      scores: {
        epoch_eci: 100,
        aa_coding_agent: 100,
        epoch_eci_software: 100,
        designarena_frontend: 1400,
        designarena_fullstack: 1400,
      },
      designarenaBattles: { frontend: 500, fullstack: 500 },
    },
    { id: "target", scores: { epoch_eci: 100, aa_coding_agent: 50 } },
  ]);

  // Target's observed percentiles are 100 and 50. Its other three slots inherit
  // their mean 75, leaving the five-slot Composite at exactly 75.
  assert.equal(scores.get("target"), 75);
});

test("the mean-imputed base stays exact while the one-sided projection fixes a coverage inversion", () => {
  const rows = [
    { id: "common-low", scores: { epoch_eci: 0, epoch_eci_software: 0 } },
    { id: "sparse", scores: { epoch_eci: 10, epoch_eci_software: 10 } },
    {
      id: "dominant",
      scores: {
        epoch_eci: 20,
        aa_coding_agent: 0,
        epoch_eci_software: 20,
        designarena_frontend: 600,
        designarena_fullstack: 600,
      },
      designarenaBattles: { frontend: 200, fullstack: 200 },
    },
    {
      id: "other-source-high",
      scores: {
        aa_coding_agent: 100,
        designarena_frontend: 1400,
        designarena_fullstack: 1400,
      },
      designarenaBattles: { frontend: 200, fullstack: 200 },
    },
  ];
  const { scores, baseScores } = computeCompositeScoreDetails(rows);

  assert.equal(baseScores.get("sparse"), 50);
  assert.equal(baseScores.get("dominant"), 40);
  assert.ok(baseScores.get("sparse") > baseScores.get("dominant"));
  assert.ok(
    scores.get("dominant") >= scores.get("sparse") + 0.1 - 1e-8,
    `expected dominance-safe order, got ${scores.get("dominant")} <= ${scores.get("sparse")}`,
  );

  const reversed = computeCompositeScoreDetails([...rows].reverse());
  for (const row of rows) {
    assert.ok(Math.abs(reversed.baseScores.get(row.id) - baseScores.get(row.id)) < 1e-12, row.id);
    assert.ok(Math.abs(reversed.scores.get(row.id) - scores.get(row.id)) < 1e-8, row.id);
  }

  const withClone = computeCompositeScoreDetails([
    ...rows,
    { id: "sparse-clone", scores: { ...rows[1].scores } },
  ]);
  for (const row of rows) {
    assert.ok(Math.abs(withClone.scores.get(row.id) - scores.get(row.id)) < 1e-8, row.id);
  }
  assert.ok(Math.abs(withClone.scores.get("sparse-clone") - scores.get("sparse")) < 1e-8);
});

test("the dominance guard also covers a model with exactly one reliable result", () => {
  const { scores, baseScores } = computeCompositeScoreDetails([
    { id: "coding-low", scores: { aa_coding_agent: 0 } },
    { id: "sparse-one", scores: { aa_coding_agent: 10 } },
    { id: "dominant-two", scores: { aa_coding_agent: 20, epoch_eci: 0 } },
    { id: "eci-high", scores: { epoch_eci: 100 } },
  ]);

  assert.equal(baseScores.get("sparse-one"), 50);
  assert.equal(baseScores.get("dominant-two"), 50);
  assert.ok(scores.get("dominant-two") >= scores.get("sparse-one") + 0.1 - 1e-8);
});

test("long dominance-like catalogs cannot add recursive score margins", () => {
  const rows = Array.from({ length: 228 }, (_, index) => ({
    id: `m${index}`,
    scores: { aa_coding_agent: 100 - index / 3 },
  }));
  const scores = computeCompositeScores(rows);

  // Missing slots inherit the row's only observed percentile, so the one-slot
  // catalog still spans the full percentile range without recursive margins.
  assert.equal(scores.get("m0"), 100);
  assert.equal(scores.get("m227"), 0);
});

test("an exact clone cannot move any existing score", () => {
  const rows = [
    { id: "m0", scores: { aa_coding_agent: 50, epoch_eci_software: 20 } },
    { id: "m1", scores: { epoch_eci: 10, epoch_eci_software: 50 } },
    { id: "m2", scores: { epoch_eci: 30 } },
    { id: "m3", scores: { epoch_eci: 50, aa_coding_agent: 30 } },
  ];
  const base = computeCompositeScores(rows);
  const withClone = computeCompositeScores([
    ...rows,
    { id: "clone", scores: { ...rows[0].scores } },
  ]);

  for (const row of rows) assert.equal(withClone.get(row.id), base.get(row.id), row.id);
  assert.equal(withClone.get("clone"), withClone.get("m0"));
});

test("row order cannot affect composite scores", () => {
  const rows = [
    { id: "a", scores: { epoch_eci: 91, epoch_eci_software: 74 } },
    { id: "b", scores: { epoch_eci: 82 } },
    { id: "c", scores: { aa_coding_agent: 67, epoch_eci_software: 61 } },
    {
      id: "d",
      scores: { epoch_eci: 77, designarena_frontend: 1280, designarena_fullstack: 1120 },
      designarenaBattles: { frontend: 900, fullstack: 700 },
    },
  ];
  const expected = computeCompositeScores(rows);

  for (const permutation of [
    [...rows].reverse(),
    [rows[2], rows[0], rows[3], rows[1]],
    [rows[1], rows[3], rows[0], rows[2]],
  ]) {
    const actual = computeCompositeScores(permutation);
    for (const row of rows) assert.equal(actual.get(row.id), expected.get(row.id), row.id);
  }
});

test("improving an observed score never lowers the model's composite", () => {
  let state = 0x5eed1234;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const fields = [
    "epoch_eci",
    "aa_coding_agent",
    "epoch_eci_software",
    "designarena_frontend",
    "designarena_fullstack",
  ];

  for (let trial = 0; trial < 5_000; trial += 1) {
    const rows = Array.from({ length: 7 }, (_, index) => {
      const scores = {};
      for (const field of fields.slice(0, 3)) {
        scores[field] = random() < 0.35 ? null : Math.round(random() * 1_000) / 10;
      }
      for (const field of fields.slice(3)) {
        scores[field] = random() < 0.45 ? null : 600 + Math.round(random() * 800);
      }
      if (Object.values(scores).every((value) => value == null)) scores.aa_coding_agent = 50;
      return {
        id: `m${index}`,
        scores,
        designarenaBattles: {
          frontend: scores.designarena_frontend == null ? null : 500,
          fullstack: scores.designarena_fullstack == null ? null : 500,
        },
      };
    });

    const targetIndex = Math.floor(random() * rows.length);
    const observed = fields.filter((field) => rows[targetIndex].scores[field] != null);
    const field = observed[Math.floor(random() * observed.length)];
    const before = computeCompositeScores(rows).get(rows[targetIndex].id);
    const improved = structuredClone(rows);
    improved[targetIndex].scores[field] += field.startsWith("designarena_") ? 10 : 1;
    const after = computeCompositeScores(improved).get(rows[targetIndex].id);

    assert.ok(
      after >= before,
      `trial ${trial}: ${rows[targetIndex].id} ${field} improved but ${before} -> ${after}`,
    );
  }
});

test("scores remain bounded for extreme valid inputs", () => {
  const scores = computeCompositeScores([
    {
      id: "low",
      scores: {
        epoch_eci: -1e9,
        aa_coding_agent: -1e9,
        epoch_eci_software: -1e9,
        designarena_frontend: -10_000,
        designarena_fullstack: -10_000,
      },
      designarenaBattles: { frontend: 500, fullstack: 500 },
    },
    {
      id: "high",
      scores: {
        epoch_eci: 1e9,
        aa_coding_agent: 1e9,
        epoch_eci_software: 1e9,
        designarena_frontend: 10_000,
        designarena_fullstack: 10_000,
      },
      designarenaBattles: { frontend: 500, fullstack: 500 },
    },
  ]);

  for (const value of scores.values()) assert.ok(value >= 0 && value <= 100, value);
  assert.equal(scores.get("high"), 100);
});

test("every catalog row receives a finite bounded Composite", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const inputs = inputsFromDataset(dataset);
  const scores = computeCompositeScores(inputs);

  assert.equal(scores.size, dataset.models.length);
  for (const row of inputs) {
    const value = scores.get(row.id);
    assert.equal(typeof value, "number", row.id);
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 100, `${row.id}: ${value}`);
    if (compositeEvidenceCount(row) === 0) assert.equal(value, 50, row.id);
  }
});

test("DeepSeek V4 Pro ranks above Flash on the retained Composite inputs", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const inputs = inputsFromDataset(dataset);
  const scores = computeCompositeScores(inputs);
  assert.ok(
    scores.get("deepseek-v4-pro::max") > scores.get("deepseek-v4-flash::max"),
    `expected Pro (${scores.get("deepseek-v4-pro::max")}) > Flash (${scores.get("deepseek-v4-flash::max")})`,
  );
});

test("GLM-5.2 stays above contenders it dominates on retained Composite evidence", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const inputs = inputsFromDataset(dataset);
  const { scores } = computeCompositeScoreDetails(inputs);
  const glm = "glm-5.2::max";
  const contenders = ["minimax-m3::default", "deepseek-v4-pro::max", "kimi-k2.7-code::default"];
  for (const id of contenders) {
    const row = inputs.find((candidate) => candidate.id === id);
    assert.ok(row && compositeEvidenceCount(row) > 0, `${id} has a retained score`);
    assert.ok(
      scores.get(glm) >= scores.get(id) + 0.1 - 1e-8,
      `expected GLM-5.2 (${scores.get(glm)}) at least 0.1 above ${id} (${scores.get(id)})`,
    );
  }
});

test("GPT-5.6 Sol's observed-percentile mean ranks above GLM-5.2", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const solRow = dataset.models.find((model) => model.id === "gpt-5.6-sol::high");
  const glmRow = dataset.models.find((model) => model.id === "glm-5.2::max");
  assert.ok(solRow && glmRow);
  assert.ok(solRow.benchmarks.aa_coding_agent_index > glmRow.benchmarks.aa_coding_agent_index,
    "GPT-5.6 Sol's measured Coding Agent Index leads GLM-5.2");

  const inputs = inputsFromDataset(dataset);
  const scores = computeCompositeScores(inputs);
  const sol = scores.get("gpt-5.6-sol::high");
  const glm = scores.get("glm-5.2::max");

  // The actual percentile is sensitive to other models' results. Guard the retained
  // evidence and placement in the scored population instead of a fixed absolute band.
  const ranked = [...scores.values()].filter(Number.isFinite);
  const above = ranked.filter((score) => score > sol).length;
  assert.ok(ranked.length >= 100, `expected a real scored population, got ${ranked.length}`);
  assert.ok(above < ranked.length / 10, `expected GPT-5.6 Sol (${sol}) in the top decile, but ${above} of ${ranked.length} score higher`);
  assert.ok(sol > glm, `expected GPT-5.6 Sol (${sol}) above GLM-5.2 (${glm})`);
});

test("Fable 5's exact max evidence and family-scoped high evidence both stay above GLM-5.2", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const fableMax = dataset.models.find((model) => model.id === "claude-fable-5::max");
  const fableHigh = dataset.models.find((model) => model.id === "claude-fable-5::high");
  const glm = dataset.models.find((model) => model.id === "glm-5.2::max");
  assert.ok(fableMax && fableHigh && glm);

  // 2026-09-01: AA added exact Fable effort rows, so the family-scoped DesignArena
  // evidence now belongs to the deterministic ::high representative, not ::max.
  assert.equal(fableMax.designarena.frontend, undefined);
  assert.equal(fableHigh.designarena.frontend?.modelId, "claude-fable-5");
  assert.equal(fableHigh.designarena.fullstack?.modelId, "claude-fable-5");

  const inputs = inputsFromDataset(dataset);
  const scores = computeCompositeScores(inputs);
  assert.ok(
    scores.get(fableMax.id) > scores.get("gpt-5.6-sol::high"),
    `expected Fable max (${scores.get(fableMax.id)}) > GPT-5.6 Sol (${scores.get("gpt-5.6-sol::high")})`,
  );
  assert.ok(
    scores.get(fableHigh.id) > scores.get(glm.id),
    `expected Fable high (${scores.get(fableHigh.id)}) > GLM-5.2 (${scores.get(glm.id)})`,
  );
});

// CR-65.2: cohort bias. Slot B (here DesignArena Full-Stack) exists only for the top 30 % of the slot-A population
// (AA Intelligence), with identical ordering. Deleting a model's B value must change its composite by < 2 points.
test("CR-65.2: a selective board neither penalises nor rewards the models measured on it", () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({
    id: `m${i}`,
    scores: { aa_coding_agent: 10 + i * 0.4, ...(i >= 140 ? { designarena_fullstack: 900 + (i - 140) * 8 } : {}) },
    designarenaBattles: { fullstack: 1000 },
  }));
  const base = computeCompositeScoreDetails(rows).baseScores;
  for (const i of [140, 150, 170, 199]) {
    const without = rows.map((row, k) => (k === i ? { ...row, scores: { aa_coding_agent: row.scores.aa_coding_agent } } : row));
    const delta = computeCompositeScoreDetails(without).baseScores.get(`m${i}`) - base.get(`m${i}`);
    assert.ok(Math.abs(delta) < 2, `m${i}: deleting the selective result moved the composite by ${delta.toFixed(2)}`);
  }
});

test("CR-65.2 live catalog: deleting a model's DesignArena or Coding Agent result does not raise its composite on average", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const rows = inputsFromDataset(dataset);
  const base = computeCompositeScoreDetails(rows).baseScores;
  for (const keys of [["designarena_frontend", "designarena_fullstack"], ["aa_coding_agent"]]) {
    const deltas = [];
    for (const row of rows) {
      if (!keys.some((k) => row.scores[k] != null) || !(base.get(row.id) < 88)) continue;
      if (!Object.entries(row.scores).some(([k, v]) => v != null && !keys.includes(k))) continue;
      const without = rows.map((x) => (x.id === row.id ? { ...x, scores: Object.fromEntries(Object.entries(x.scores).map(([k, v]) => [k, keys.includes(k) ? null : v])) } : x));
      deltas.push(computeCompositeScoreDetails(without).baseScores.get(row.id) - base.get(row.id));
    }
    const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    assert.ok(deltas.length >= 10 && Math.abs(mean) < 2, `${keys.join("+")}: mean change ${mean.toFixed(2)} over ${deltas.length} models`);
  }
});

test("CR-65.3: adding a thin dominated row never changes any other row's final score", () => {
  // Every value of the added rows repeats an existing value, so no distribution or linking table changes.
  const rows = Array.from({ length: 12 }, (_, i) => ({
    id: `m${i}`,
    scores: { epoch_eci_software: 10 + i * 5, epoch_eci: 5 + i * 6, ...(i % 3 === 0 ? {} : { aa_coding_agent: 20 + i * 4 }) },
  }));
  // "dominator": strong general ECI, weakest Software ECI → a low mean.
  rows.push({ id: "dominator", scores: { epoch_eci: rows[6].scores.epoch_eci, epoch_eci_software: rows[0].scores.epoch_eci_software } });
  const before = computeCompositeScoreDetails(rows).scores;
  // Thin row: one general ECI value below the dominator's, so its own mean sits above the dominator's base.
  const thin = { id: "thin", scores: { epoch_eci: rows[5].scores.epoch_eci } };
  const { scores: after, baseScores } = computeCompositeScoreDetails([...rows, thin]);
  assert.ok(baseScores.get("thin") > baseScores.get("dominator"), "fixture must violate the ordering before projection");
  for (const row of rows) assert.ok(Math.abs(after.get(row.id) - before.get(row.id)) < 1e-12, row.id);
  assert.ok(Math.abs(after.get("dominator") - baseScores.get("dominator")) < 1e-12, "the dominator is not raised");
  assert.ok(after.get("thin") <= after.get("dominator") - 0.1 + 1e-9);
});

test("CR-65.3: the projection never raises a score on the live catalog", async () => {
  const { clientData } = await importTsModule(new URL("../lib/client-model.ts", import.meta.url));
  const ds = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const data = clientData(ds, {});
  for (const m of data.models) assert.ok(m.scores.composite <= m.composite_base + 1e-9, `${m.id} raised ${m.composite_base} → ${m.scores.composite}`);
});
