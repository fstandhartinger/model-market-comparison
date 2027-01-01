import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { compileTsModule, importTsModule } from "./helpers/transpile-ts.mjs";
import COMPOSITE_CALIBRATION from "../lib/composite-calibration.mjs";
import {
  buildCompositeCalibration,
  COMPOSITE_DEFINITION,
  compositeEvidenceCount,
  computeCompositeScoreDetails,
  computeCompositeScores,
} from "../lib/composite.mjs";

test("an improved benchmark score cannot lower Composite when it joins a tie", () => {
  const rowsAt = (observation) => [
    ["wide-high", 54, 1362, 1345], ["frontend-only", null, 841, null], ["cap", 41.3, null, 799],
    ["existing-tie", 26, null, null], ["wide-mid", 21.5, 1290, 1301],
    ["improved", observation, null, null], ["wide-low", 10, 1181, 1396],
  ].map(([id, agent, frontend, fullstack]) => ({
    id,
    scores: {
      aa_coding_agent: agent,
      designarena_frontend: frontend,
      designarena_fullstack: fullstack,
    },
    designarenaBattles: { frontend: 500, fullstack: 500 },
  }));

  const before = computeCompositeScoreDetails(rowsAt(25)).scores.get("improved");
  const after = computeCompositeScoreDetails(rowsAt(26)).scores.get("improved");
  assert.ok(after >= before, `improving 25 → 26 lowered Composite from ${before} to ${after}`);
});

test("joining a tie is monotone in every retained input under one fixed calibration", () => {
  const cases = [
    ["aa_coding_agent", 25, 26, 26],
    ["epoch_eci", 150, 151, 151],
    ["epoch_eci_software", 150, 151, 151],
    ["designarena_frontend", 1100, 1110, 1110],
    ["designarena_fullstack", 1100, 1110, 1110],
  ];
  for (const [field, beforeValue, afterValue, tiedValue] of cases) {
    const makeRows = (value) => [
      { id: "low", scores: { [field]: beforeValue }, designarenaBattles: { frontend: 500, fullstack: 500 } },
      { id: "tie", scores: { [field]: tiedValue }, designarenaBattles: { frontend: 500, fullstack: 500 } },
      { id: "improved", scores: { [field]: value }, designarenaBattles: { frontend: 500, fullstack: 500 } },
      { id: "high", scores: { [field]: tiedValue + (field.startsWith("designarena_") ? 100 : 10) }, designarenaBattles: { frontend: 500, fullstack: 500 } },
    ];
    const before = computeCompositeScoreDetails(makeRows(beforeValue)).scores.get("improved");
    const after = computeCompositeScoreDetails(makeRows(afterValue)).scores.get("improved");
    assert.ok(after >= before, `${field}: improved value lowered Composite from ${before} to ${after}`);
  }
});

const inputsFromDataset = (dataset) => dataset.models.map((model) => ({
  id: model.id,
  scores: {
    aa_coding_agent: model.benchmarks?.aa_coding_agent_index_v2_1 ?? null,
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

const fixtureDetails = (rows, calibration = buildCompositeCalibration(rows)) =>
  computeCompositeScoreDetails(rows, { calibration });
const fixtureScores = (rows) => fixtureDetails(rows).scores;
const publicCompositeScores = async (dataset) => {
  const { clientData } = await importTsModule(new URL("../lib/client-model.ts", import.meta.url));
  return new Map(clientData(dataset).models.map((model) => [model.id, model.composite_raw]));
};
const publicCompositeInputs = async (dataset) => {
  const compositeUrl = new URL("../lib/composite.mjs", import.meta.url).href;
  const adapterSource = `
    export * from ${JSON.stringify(compositeUrl)};
    import { computeCompositeScoreDetails as score } from ${JSON.stringify(compositeUrl)};
    export let capturedInputs = [];
    export function computeCompositeScoreDetails(rows, options) {
      capturedInputs = structuredClone(rows);
      return score(rows, options);
    }
  `;
  const adapterUrl = `data:text/javascript;base64,${Buffer.from(adapterSource).toString("base64")}`;
  const clientUrl = await compileTsModule(new URL("../lib/client-model.ts", import.meta.url), {
    "./composite.mjs": adapterUrl,
  });
  const [{ clientData }, adapter] = await Promise.all([import(clientUrl), import(adapterUrl)]);
  clientData(dataset);
  return adapter.capturedInputs;
};

test("the frozen percentile line maps its endpoints to exact continuous-tail headroom", () => {
  const calibration = {
    distributions: {
      aa_coding_agent: [], epoch_eci: [10, 20, 30], epoch_eci_software: [],
      designarena_frontend: [], designarena_fullstack: [],
    },
    links: {},
  };
  const rows = [10, 20, 30].map((value, i) => ({ id: `m${i}`, scores: { epoch_eci: value } }));
  const base = computeCompositeScoreDetails(rows, { calibration }).baseScores;

  assert.equal(base.get("m0"), 0.25);
  assert.equal(base.get("m1"), 50);
  assert.equal(base.get("m2"), 99.75);
});

test("the frozen calibration digest binds its exact distributions and links", () => {
  const content = JSON.stringify({
    distributions: COMPOSITE_CALIBRATION.distributions,
    links: COMPOSITE_CALIBRATION.links,
  });
  assert.equal(
    COMPOSITE_CALIBRATION.calibrationSha256,
    createHash("sha256").update(content).digest("hex"),
  );
});

test("the live frozen reference maps every input monotonically through its actual ties", () => {
  const keys = ["aa_coding_agent", "epoch_eci", "epoch_eci_software", "designarena_frontend", "designarena_fullstack"];
  for (const key of keys) {
    const reference = key === "aa_coding_agent"
      ? COMPOSITE_CALIBRATION.distributions[key]
      : (COMPOSITE_CALIBRATION.links[key]?.values ?? COMPOSITE_CALIBRATION.distributions[key]);
    const values = [...new Set(reference)].sort((a, b) => a - b);
    const points = new Set(values);
    for (let i = 1; i < values.length; i += 1) points.add((values[i - 1] + values[i]) / 2);
    if (values.length > 1) {
      points.add(values[0] - 1);
      points.add(values.at(-1) + 1);
    }
    const scoreFor = (effectiveValue) => {
      let rawValue = effectiveValue;
      if (key.startsWith("designarena_")) {
        rawValue = effectiveValue <= 0 ? -1e9 : effectiveValue >= 100 ? 1e9
          : 1000 + 400 * Math.log10(effectiveValue / (100 - effectiveValue));
      }
      const row = {
        id: "probe",
        scores: { [key]: rawValue },
        designarenaBattles: { frontend: 500, fullstack: 500 },
      };
      return computeCompositeScoreDetails([row]).baseScores.get("probe");
    };
    const orderedPoints = [...points].sort((a, b) => a - b);
    let previous = -Infinity;
    for (const value of orderedPoints) {
      const score = scoreFor(value);
      assert.ok(score >= previous - 1e-10, `${key} decreased at ${value}: ${previous} → ${score}`);
      previous = score;
    }
    if (key !== "aa_coding_agent") {
      const link = COMPOSITE_CALIBRATION.links[key];
      assert.deepEqual(link.values, [...link.values].sort((a, b) => a - b), `${key} source marginal`);
      assert.deepEqual(link.anchors, [...link.anchors].sort((a, b) => a - b), `${key} anchor marginal`);
      assert.equal(link.values.length, link.anchors.length, `${key} linked marginal lengths`);
    }
  }
});

test("a tied link reference with zero IQR uses its finite range as the tail scale", () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: `m${i}`,
    scores: { aa_coding_agent: i * 5, epoch_eci: i < 18 ? 1 : 2 },
  }));
  const calibration = buildCompositeCalibration(rows);
  const link = calibration.links.epoch_eci;
  assert.ok(link);
  assert.equal(link.values.length, 20);
  assert.equal(link.values[0], 1);
  assert.equal(link.values.at(-1), 2);

  const below = computeCompositeScoreDetails([{ id: "below", scores: { epoch_eci: 0 } }], { calibration }).baseScores.get("below");
  const atMin = computeCompositeScoreDetails([{ id: "min", scores: { epoch_eci: 1 } }], { calibration }).baseScores.get("min");
  const above = computeCompositeScoreDetails([{ id: "above", scores: { epoch_eci: 3 } }], { calibration }).baseScores.get("above");
  const firstAnchorScore = 0.25 + calibration.links.epoch_eci.anchors[0] * 0.995;
  const lastAnchorScore = 0.25 + calibration.links.epoch_eci.anchors.at(-1) * 0.995;
  assert.ok(Math.abs(below - firstAnchorScore * Math.exp(-1)) < 1e-12);
  assert.ok(Math.abs(above - (100 - (100 - lastAnchorScore) * Math.exp(-1))) < 1e-12);
  assert.ok(below < atMin && atMin < above);
});

test("extreme finite values remain finite and within the published 0–100 bounds", () => {
  for (const key of ["aa_coding_agent", "epoch_eci", "epoch_eci_software", "designarena_frontend", "designarena_fullstack"]) {
    for (const value of [-1e9, 1e9]) {
      const row = {
        id: "extreme",
        scores: { [key]: value },
        designarenaBattles: { frontend: 500, fullstack: 500 },
      };
      const score = computeCompositeScoreDetails([row]).baseScores.get("extreme");
      assert.ok(Number.isFinite(score) && score >= 0 && score <= 100, `${key}=${value}: ${score}`);
    }
  }
});

test("observed slots use per-source percentiles and clamp Coding Agent values", () => {
  const scores = fixtureScores([
    { id: "below-range", scores: { aa_coding_agent: -20 } },
    { id: "middle", scores: { aa_coding_agent: 50 } },
    { id: "above-range", scores: { epoch_eci: 250 } },
    { id: "coding-high", scores: { aa_coding_agent: 250 } },
  ]);

  assert.equal(scores.get("below-range"), 0.25);
  assert.equal(scores.get("middle"), 50);
  assert.equal(scores.get("coding-high"), 99.75);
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
  const scores = fixtureScores(rows);
  assert.equal(compositeEvidenceCount(rows[0]), 2);
  assert.equal(compositeEvidenceCount(rows[1]), 2);
  assert.equal(scores.get("low"), 0.25);
  assert.equal(scores.get("high"), 99.75);
});

test("unreliable DesignArena boards are omitted before model-mean imputation", () => {
  const rows = [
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
  ];
  const scores = fixtureScores(rows);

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
  const rows = [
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
  ];
  const scores = fixtureScores(rows);

  assert.equal(scores.get("frontend-low"), 0.25);
  assert.equal(scores.get("frontend-high"), 99.75);
  assert.equal(scores.get("fullstack-low"), 0.25);
  assert.equal(scores.get("fullstack-high"), 99.75);
  assert.equal(scores.get("opposite-extremes"), 50);
});

test("missing slots inherit the model's mean observed percentile", () => {
  const rows = [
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
  ];
  const scores = fixtureScores(rows);

  // Target's calibrated observed-slot scores are 99.75 and 50. Its other three
  // slots inherit their mean, leaving the five-slot Composite at that same mean.
  assert.equal(scores.get("target"), 74.875);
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
  const calibration = buildCompositeCalibration(rows);
  const { scores, baseScores } = computeCompositeScoreDetails(rows, { calibration });

  assert.equal(baseScores.get("sparse"), 50);
  assert.equal(baseScores.get("dominant"), 40.05);
  assert.ok(baseScores.get("sparse") > baseScores.get("dominant"));
  assert.ok(
    scores.get("dominant") >= scores.get("sparse") + 0.1 - 1e-8,
    `expected dominance-safe order, got ${scores.get("dominant")} <= ${scores.get("sparse")}`,
  );

  const reversed = computeCompositeScoreDetails([...rows].reverse(), { calibration });
  for (const row of rows) {
    assert.ok(Math.abs(reversed.baseScores.get(row.id) - baseScores.get(row.id)) < 1e-12, row.id);
    assert.ok(Math.abs(reversed.scores.get(row.id) - scores.get(row.id)) < 1e-8, row.id);
  }

  const withClone = computeCompositeScoreDetails([
    ...rows,
    { id: "sparse-clone", scores: { ...rows[1].scores } },
  ], { calibration });
  for (const row of rows) {
    assert.ok(Math.abs(withClone.scores.get(row.id) - scores.get(row.id)) < 1e-8, row.id);
  }
  assert.ok(Math.abs(withClone.scores.get("sparse-clone") - scores.get("sparse")) < 1e-8);
});

test("the dominance guard also covers a model with exactly one reliable result", () => {
  const rows = [
    { id: "coding-low", scores: { aa_coding_agent: 0 } },
    { id: "sparse-one", scores: { aa_coding_agent: 10 } },
    { id: "dominant-two", scores: { aa_coding_agent: 20, epoch_eci: 0 } },
    { id: "eci-high", scores: { epoch_eci: 100 } },
  ];
  const { scores, baseScores } = fixtureDetails(rows);

  assert.equal(baseScores.get("sparse-one"), 50);
  assert.equal(baseScores.get("dominant-two"), 50);
  assert.ok(scores.get("dominant-two") >= scores.get("sparse-one") + 0.1 - 1e-8);
});

test("long dominance-like catalogs cannot add recursive score margins", () => {
  const rows = Array.from({ length: 228 }, (_, index) => ({
    id: `m${index}`,
    scores: { aa_coding_agent: 100 - index / 3 },
  }));
  const scores = fixtureScores(rows);

  // Missing slots inherit the row's only observed percentile, so the one-slot
  // catalog still spans the full percentile range without recursive margins.
  assert.equal(scores.get("m0"), 99.75);
  assert.equal(scores.get("m227"), 0.25);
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

test("calibration links preserve sorted marginal distributions and ignore exact clones", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    id: `m${i}`,
    scores: { aa_coding_agent: 20 + i * 4, epoch_eci: 110 + i * 5, epoch_eci_software: 120 + i * 5 },
  }));
  const calibration = buildCompositeCalibration(rows);
  for (const link of Object.values(calibration.links)) {
    assert.deepEqual(link.values, [...link.values].sort((a, b) => a - b));
    assert.deepEqual(link.anchors, [...link.anchors].sort((a, b) => a - b));
  }
  assert.deepEqual(buildCompositeCalibration([...rows].reverse()), calibration);
  assert.deepEqual(buildCompositeCalibration([...rows, { ...rows[4], id: "exact-clone" }]), calibration);
});

test("the DesignArena calibration pools reversed anchors and ignores cloned evidence", () => {
  const rows = Array.from({ length: 10 }, (_, index) => ({
    id: `m${index}`,
    scores: {
      aa_coding_agent: 20 + (index === 5 ? 6 : index === 6 ? 5 : index) * 4,
      designarena_fullstack: 1000 + index * 10,
    },
    designarenaBattles: { fullstack: 500 },
  }));
  const calibration = buildCompositeCalibration(rows);
  const { values, anchors } = calibration.links.designarena_fullstack;
  assert.equal(values.length, rows.length - 1);
  assert.ok(values.every((value, index) => index === 0 || value > values[index - 1]));
  assert.ok(anchors.every((anchor, index) => index === 0 || anchor > anchors[index - 1]));
  const { baseScores } = computeCompositeScoreDetails(rows.map((row) => ({
    ...row,
    scores: { designarena_fullstack: row.scores.designarena_fullstack },
  })), { calibration });
  assert.ok(baseScores.get("m5") < baseScores.get("m6"));
  assert.deepEqual(buildCompositeCalibration([...rows, { ...rows[5], id: "clone" }].reverse()), calibration);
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
  assert.ok(scores.get("high") > 99.9, scores.get("high"));
});

test("the public client path scores every catalog row with the frozen Composite reference", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const { clientData } = await importTsModule(new URL("../lib/client-model.ts", import.meta.url));
  const data = clientData(dataset);

  assert.equal(data.models.length, dataset.models.length);
  for (const model of data.models) {
    const value = model.composite_raw;
    assert.equal(typeof value, "number", model.id);
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 100, `${model.id}: ${value}`);
    if (model.composite_coverage === 0 && model.composite_attached === 0) assert.equal(value, 50, model.id);
  }
});

test("DeepSeek V4 Pro ranks above Flash on the retained Composite inputs", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const scores = await publicCompositeScores(dataset);
  assert.ok(
    scores.get("deepseek-v4-pro::max") > scores.get("deepseek-v4-flash::max"),
    `expected Pro (${scores.get("deepseek-v4-pro::max")}) > Flash (${scores.get("deepseek-v4-flash::max")})`,
  );
});

test("GLM-5.2 stays above contenders it dominates on retained Composite evidence", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const inputs = inputsFromDataset(dataset);
  const scores = await publicCompositeScores(dataset);
  const glm = "glm-5.2::max";
  // CR-933: family-scope evidence sits on the deterministic family representative. Since CR-906 that rule no longer
  // uses the retired AA indexes, so DeepSeek V4 Pro's retained Epoch ECI moved from ::max to the row it now selects.
  const familyEvidenceRow = (family) => inputs.find((row) => row.id.startsWith(`${family}::`) && compositeEvidenceCount(row) > 0)?.id;
  const contenders = ["minimax-m3::default", familyEvidenceRow("deepseek-v4-pro"), "kimi-k2.7-code::default"];
  for (const id of contenders) {
    const row = inputs.find((candidate) => candidate.id === id);
    assert.ok(row && compositeEvidenceCount(row) > 0, `${id} has a retained score`);
    assert.ok(
      scores.get(glm) >= scores.get(id) + 0.1 - 1e-8,
      `expected GLM-5.2 (${scores.get(glm)}) at least 0.1 above ${id} (${scores.get(id)})`,
    );
  }
});

test("Gemini 4 Hydrogen Xhigh ranks above Gemini 4 Argon High on retained evidence", async () => {
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  // Both configurations have exact v2.1 coding scores. They have different
  // coverage across the other inputs, exercising the observed-input mean.
  const hydrogenRow = dataset.models.find((model) => model.id === "gemini-4-hydrogen::xhigh");
  const argonRow = dataset.models.find((model) => model.id === "gemini-4-argon::high");
  assert.ok(hydrogenRow && argonRow);
  for (const row of [hydrogenRow, argonRow]) assert.ok(Number.isFinite(row.benchmarks.aa_coding_agent_index_v2_1), row.id);
  assert.ok(hydrogenRow.benchmarks.aa_coding_agent_index_v2_1 > argonRow.benchmarks.aa_coding_agent_index_v2_1,
    "Hydrogen Xhigh's measured v2.1 Coding Agent Index leads Argon High");

  const scores = await publicCompositeScores(dataset);
  const hydrogen = scores.get(hydrogenRow.id);
  const argon = scores.get(argonRow.id);

  // The actual percentile is sensitive to other models' results. Guard the retained
  // evidence and placement in the scored population instead of a fixed absolute band.
  // CR-1299 (1 Jan 2027): a model without any observed slot holds the neutral fallback 50 and is shown without a score,
  // so it does not score higher than a measured model. DesignArena added Hydrogen's Web Apps result (Elo 1230), its mean
  // went from 51.8 to 48.2, and all 604 evidence-free rows counted as above it. The limit itself is unchanged.
  const inputs = await publicCompositeInputs(dataset);
  const measuredIds = new Set(inputs.filter((row) => compositeEvidenceCount(row) > 0).map((row) => row.id));
  for (const row of inputs) if (!measuredIds.has(row.id)) assert.equal(scores.get(row.id), 50, `${row.id} has no evidence and keeps the neutral fallback`);
  const ranked = [...scores.values()].filter(Number.isFinite);
  const measuredAbove = (population, score) => [...population].filter(([id, value]) => measuredIds.has(id) && value > score).length;
  const above = measuredAbove(scores, hydrogen);
  assert.ok(measuredIds.size >= 100, `expected a real scored population, got ${measuredIds.size}`);
  assert.ok(above < ranked.length / 10, `expected Hydrogen Xhigh (${hydrogen}) high in the catalog, but ${above} measured models of ${ranked.length} rows score higher`);

  // Its base score is exactly the mean of its own observed slots, each scored alone.
  const hydrogenInput = inputs.find((row) => row.id === hydrogenRow.id);
  const slotScores = COMPOSITE_DEFINITION.slots
    .map((slot) => ({ id: slot, scores: { [slot]: hydrogenInput.scores[slot] }, designarenaBattles: hydrogenInput.designarenaBattles }))
    .filter((row) => compositeEvidenceCount(row) === 1)
    .map((row) => computeCompositeScoreDetails([row]).baseScores.get(row.id));
  assert.ok(slotScores.length >= 4, `expected Hydrogen Xhigh's retained evidence, got ${slotScores.length} slots`);
  const slotMean = slotScores.reduce((sum, score) => sum + score, 0) / slotScores.length;
  assert.ok(Math.abs(computeCompositeScoreDetails(inputs).baseScores.get(hydrogenRow.id) - slotMean) < 1e-9);

  // Control: the limit still rejects collapsed evidence. Losing 10 points of v2.1 Coding Agent and 10 of each ECI must fail it.
  const collapsed = inputs.map((row) => row.id !== hydrogenRow.id ? row : { ...row, scores: { ...row.scores,
    aa_coding_agent: row.scores.aa_coding_agent - 10, epoch_eci: row.scores.epoch_eci - 10, epoch_eci_software: row.scores.epoch_eci_software - 10 } });
  const collapsedScores = computeCompositeScores(collapsed);
  assert.ok(measuredAbove(collapsedScores, collapsedScores.get(hydrogenRow.id)) >= ranked.length / 10, "collapsed Hydrogen evidence must fail the placement limit");
  assert.ok(hydrogen > argon, `expected Hydrogen Xhigh (${hydrogen}) above Argon High (${argon})`);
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

  const scores = await publicCompositeScores(dataset);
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
  const calibration = buildCompositeCalibration(rows);
  const base = computeCompositeScoreDetails(rows, { calibration }).baseScores;
  for (const i of [140, 150, 170, 199]) {
    const without = rows.map((row, k) => (k === i ? { ...row, scores: { aa_coding_agent: row.scores.aa_coding_agent } } : row));
    const delta = computeCompositeScoreDetails(without, { calibration }).baseScores.get(`m${i}`) - base.get(`m${i}`);
    assert.ok(Math.abs(delta) < 2, `m${i}: deleting the selective result moved the composite by ${delta.toFixed(2)}`);
  }
});

test("CR-65.2 live catalog: deleting a model's DesignArena or Coding Agent result does not raise its composite on average", async () => {
  // The daily replaces this dataset. The calibration builder's --check verifies
  // the source and captured-input digests against the separate dated reference.
  const dataset = JSON.parse(await readFile(new URL("../data/dataset.json", import.meta.url), "utf8"));
  const rows = await publicCompositeInputs(dataset);
  assert.equal(rows.length, dataset.models.length);
  const base = computeCompositeScoreDetails(rows).baseScores;
  for (const keys of [["designarena_frontend", "designarena_fullstack"], ["aa_coding_agent"]]) {
    const deltas = [];
    for (const row of rows) {
      if (!keys.some((k) => row.scores[k] != null) || !(base.get(row.id) < 88)) continue;
      if (!COMPOSITE_DEFINITION.slots.some((k) => !keys.includes(k) && row.scores[k] != null)) continue;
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
  const calibration = buildCompositeCalibration(rows);
  const before = computeCompositeScoreDetails(rows, { calibration }).scores;
  // Thin row: one general ECI value below the dominator's, so its own mean sits above the dominator's base.
  const thin = { id: "thin", scores: { epoch_eci: rows[5].scores.epoch_eci } };
  const { scores: after, baseScores } = computeCompositeScoreDetails([...rows, thin], { calibration });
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
