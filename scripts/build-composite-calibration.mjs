import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildCompositeCalibration, COMPOSITE_DEFINITION } from "../lib/composite.mjs";
import { retireLegacyAaFields } from "../lib/retired-aa-fields.mjs";
import { compileTsModule } from "./lib/load-ts-module.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const fromRepo = (path) => pathToFileURL(resolve(root, path)).href;
const { values: options } = parseArgs({
  options: { check: { type: "boolean" }, dataset: { type: "string" } },
});
const datasetPath = options.dataset ? resolve(options.dataset) : resolve(root, "data/dataset.json");
const calibrationPath = resolve(root, "lib/composite-calibration.mjs");
const sourceBytes = await readFile(datasetPath);
const dataset = retireLegacyAaFields(JSON.parse(sourceBytes));

// Capture the exact post-attachment rows used by the public client scorer. This
// keeps family-scope inputs and their battle counts in the calibration source.
const compositeUrl = fromRepo("lib/composite.mjs");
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
if (adapter.capturedInputs.length !== dataset.models.length) {
  throw new Error(`expected ${dataset.models.length} public composite inputs; captured ${adapter.capturedInputs.length}`);
}

const calibration = buildCompositeCalibration(adapter.capturedInputs);
const sourceDatasetSha256 = createHash("sha256").update(sourceBytes).digest("hex");
const capturedInputsSha256 = createHash("sha256")
  .update(JSON.stringify(adapter.capturedInputs))
  .digest("hex");
const calibrationSha256 = createHash("sha256")
  .update(JSON.stringify({ distributions: calibration.distributions, links: calibration.links }))
  .digest("hex");
const artifact = [
  "// Generated from retained public Composite inputs; see scripts/build-composite-calibration.mjs.",
  "// Runtime scoring uses this frozen reference and does not recalibrate from the current catalog.",
  "export default {",
  `  generatedAt: ${JSON.stringify(dataset.generated_at)},`,
  `  version: ${JSON.stringify(COMPOSITE_DEFINITION.version)},`,
  `  sourceDatasetSha256: ${JSON.stringify(sourceDatasetSha256)},`,
  `  capturedInputsSha256: ${JSON.stringify(capturedInputsSha256)},`,
  `  calibrationSha256: ${JSON.stringify(calibrationSha256)},`,
  `  distributions: ${JSON.stringify(calibration.distributions)},`,
  `  links: ${JSON.stringify(calibration.links)},`,
  "};",
  "",
].join("\n");

if (options.check) {
  const existing = await readFile(calibrationPath, "utf8");
  if (existing !== artifact) throw new Error("composite calibration does not match; use --check --dataset with the dated reference snapshot");
} else {
  await writeFile(calibrationPath, artifact);
}

console.log(JSON.stringify({
  generatedAt: dataset.generated_at,
  models: adapter.capturedInputs.length,
  sourceDatasetSha256,
  capturedInputsSha256,
  calibrationSha256,
  distinctValues: Object.fromEntries(Object.entries(calibration.distributions).map(([key, values]) => [key, values.length])),
  linkedSlots: Object.keys(calibration.links),
  calibrationBytes: Buffer.byteLength(artifact),
  mode: options.check ? "check" : "write",
}, null, 2));
