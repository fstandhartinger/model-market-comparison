// CR-933 (CR-906 follow-up, 4 Dec 2026): the dataset build, the history builder and the score validator no longer
// read the retired legacy AA inputs (artificialanalysis.json, artificialanalysis-v4.json, aa-efficiency.json,
// aa-efficiency-v4.json). Catalog identity comes from data/raw/model-identity.json, the AA Agentic Index joins
// through the reviewed relay map, and retained Agentic history rows are re-keyed from the legacy UUID to the
// relay-derived measurement key.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  agenticMeasurementKey, buildAgenticAttachmentFromMap, agenticRowsFromRelay,
} from "../lib/aa-agentic-index.mjs";
import { rekeyRetainedAgenticRows } from "../lib/benchmark-history.mjs";
import { attachEfficiency } from "../lib/efficiency.mjs";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const LEGACY_READ = /artificialanalysis(?:-v4)?\.json|aa-efficiency(?:-v4)?\.json/;
const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("build, history and validator entry points do not read the legacy AA inputs", () => {
  for (const path of ["scripts/build-dataset.mjs", "scripts/build-benchmark-history.mjs", "scripts/validate-benchmark-scores.mjs"]) {
    const code = source(path).split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    assert.doesNotMatch(code, LEGACY_READ, `${path} still names a legacy AA input`);
    assert.doesNotMatch(code, /agenticAttachmentFromFiles/, `${path} still joins the Agentic Index through the legacy feed`);
  }
});

test("model identity holds only Benchmark Heaven ids and exact join ids, no AA values or AA ids", () => {
  const identity = readJson("data/raw/model-identity.json");
  assert.equal(identity.schema, "model-identity/1");
  assert.equal(identity.rows.length, identity.count);
  assert.equal(new Set(identity.rows.map((row) => row.id)).size, identity.count);
  assert.doesNotMatch(JSON.stringify(identity), UUID);
  for (const row of identity.rows) {
    assert.deepEqual(Object.keys(row), ["id", "family_key", "display_name", "org", "variant", "openrouter_api_id", "huggingface_url"]);
    assert.equal(row.id, `${row.family_key}::${row.variant}`);
  }
});

test("reviewed relay map: one stable key per relay row, explicit exceptions, no AA ids", () => {
  const map = readJson("data/raw/benchmarks/agentic-relay-identity.json");
  const lock = readJson("data/raw/benchmarks/ingestion-lock.json").openrouter_aa_relay;
  assert.equal(map.relay_sha256, lock.source_sha256);
  assert.equal(new Set(map.rows.map((row) => row.key)).size, map.rows.length);
  assert.equal(map.rows.filter((row) => row.family_key).length, map.attached);
  assert.doesNotMatch(JSON.stringify(map), UUID);
  for (const row of map.rows) assert.equal(row.key, agenticMeasurementKey(row));
  const exceptions = map.rows.filter((row) => row.source_identity_exception).map((row) => [row.name, row.family_key]);
  assert.deepEqual(exceptions.sort(), [["Command A+", "command-a+"], ["Devstral Small 2", "devstral-small-2"]]);
  assert.equal(map.rows.filter((row) => row.permaslug_exception).length, 20);
});

test("measurement key is the sha256 of [source, permaslug, display name]", () => {
  assert.equal(agenticMeasurementKey({ name: "Command A+", permaslug: "cohere/command-a-03-2025" }),
    "openrouter-aa-agentic:f1760f0801c2dd48013b89a2af52e773d79c0034e0d0f32335c11c2d4fdcc75d");
});

const relay = { data: [
  { source: "artificial-analysis", display_name: "Model A (High)", model_permaslug: "lab/model-a", agentic_index: 41.5 },
  { source: "artificial-analysis", display_name: "Model B", model_permaslug: "lab/model-b", agentic_index: 12 },
  { source: "other", display_name: "Ignored", model_permaslug: "lab/x", agentic_index: 99 },
] };
const keyOf = (name) => agenticMeasurementKey([...agenticRowsFromRelay(relay).values()].find((row) => row.name === name));
const map = { relay_sha256: "abc", rows: [
  { key: keyOf("Model A (High)"), name: "Model A (High)", permaslug: "lab/model-a", family_key: "model-a", via: "exact-name", catalog_model_id: "model-a::high" },
  { key: keyOf("Model B"), name: "Model B", permaslug: "lab/model-b", family_key: null, via: null, catalog_model_id: null, rejected: "not in snapshot" },
] };
const familyRows = (key) => (key === "model-a" ? [{ id: "model-a::high", family_key: "model-a", variant: "high", offers: [] }] : []);

test("attachment from the reviewed map attaches at family scope and keeps rejections", () => {
  const attachment = buildAgenticAttachmentFromMap({ relay, relaySha256: "abc", map, familyRows });
  assert.equal(attachment.measured.length, 1);
  assert.equal(attachment.measured[0].key, keyOf("Model A (High)"));
  assert.equal(attachment.measured[0].catalog_model_id, "model-a::high");
  assert.equal(attachment.byRepRowId.get("model-a::high").value, 41.5);
  assert.deepEqual(attachment.rejected.map((row) => row.name), ["Model B"]);
});

test("attachment fails closed on another relay capture or an unmapped relay row", () => {
  assert.throws(() => buildAgenticAttachmentFromMap({ relay, relaySha256: "other", map, familyRows }), /different relay capture/);
  assert.throws(() => buildAgenticAttachmentFromMap({ relay, relaySha256: "abc", map: { ...map, rows: map.rows.slice(0, 1) }, familyRows }), /does not cover relay row "Model B"/);
});

test("retained Agentic rows are re-keyed by exact relay name; values and other rows untouched", () => {
  const legacy = "89a2c945-1fab-4ee4-9f45-83a9f46cb221";
  const states = [{ state_id: "s1", rows: [
    { benchmark_id: "aa-agentic-index::snapshot", model_key: `${legacy}||`, model_id: legacy, subject_name: "Model B", harness: null, variant: null, value: 12 },
    { benchmark_id: "aa-agentic-index::snapshot", model_key: "model-a::high||", model_id: "model-a::high", subject_name: "Model A (High)", value: 41.5 },
    { benchmark_id: "epoch-eci::snapshot", model_key: `${legacy}||`, model_id: legacy, subject_name: "Model B", value: 140 },
  ] }];
  const nameToKey = new Map(map.rows.map((row) => [row.name, row.key]));
  const [state] = rekeyRetainedAgenticRows(states, nameToKey);
  assert.equal(state.rows[0].model_id, keyOf("Model B"));
  assert.equal(state.rows[0].model_key, `${keyOf("Model B")}||`);
  assert.equal(state.rows[0].value, 12);
  assert.equal(state.rows[1], states[0].rows[1]);
  assert.equal(state.rows[2], states[0].rows[2]);
  assert.throws(() => rekeyRetainedAgenticRows(states, new Map()), /has no relay measurement key/);
});

test("efficiency attaches from the retained non-AA inputs and emits no AA block", () => {
  const raw = (name) => readJson(`data/raw/${name}.json`);
  const openrouter = raw("openrouter");
  const orId = openrouter.models[0].id;
  const rows = [{ id: "m::default", offers: [], catalog_identity: { openrouter_api_id: orId } }];
  const efficiency = attachEfficiency(rows, {
    openrouter, openrouterEfficiency: raw("openrouter-efficiency"), chutesEfficiency: raw("chutes-efficiency"), now: new Date().toISOString(),
  });
  assert.equal("aa" in rows[0].token_efficiency, false);
  assert.equal("aa_unmatched" in efficiency, false);
  assert.equal(Object.keys(efficiency.coverage).some((key) => key.startsWith("aa_")), false);
  assert.equal(rows[0].token_efficiency.attempts[0].or_model_id, orId);
  assert.equal(rows[0].token_efficiency.attempts.some((attempt) => /artificialanalysis/i.test(`${attempt.source} ${attempt.url}`)), false);
});
