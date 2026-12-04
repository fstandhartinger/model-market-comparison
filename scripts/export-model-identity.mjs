// CR-933 (4 Dec 2026): one-off export of the catalog identity that the retired legacy AA model feed used to
// supply. Run once on a build that still carries the internal aa_model_id crosswalk (6 Dec 2026 or earlier).
// The output keeps only Benchmark Heaven's own row identity and the exact OpenRouter / Hugging Face join ids;
// it holds no AA score, price, speed, release date, licence flag or AA model UUID. build-dataset.mjs reads it
// instead of data/raw/artificialanalysis.json, so the build no longer depends on any legacy AA input.
import { readFile, writeFile } from "node:fs/promises";

const [input = "data/dataset.json", output = "data/raw/model-identity.json"] = process.argv.slice(2);
const dataset = JSON.parse(await readFile(input, "utf8"));
const rows = (dataset.models || []).filter((row) => row.aa_model_id).map((row) => ({
  id: row.id,
  family_key: row.family_key,
  display_name: row.display_name,
  org: row.org,
  variant: row.variant,
  openrouter_api_id: row.aa_metadata?.openrouter_api_id ?? null,
  huggingface_url: row.aa_metadata?.huggingface_url ?? null,
}));
// Keep the published row order (it was the legacy feed order and drives provider and model ordering downstream).
if (!rows.length) throw new Error(`${input} carries no catalog identity rows (already projected?)`);
if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error("duplicate catalog identity row id");
const payload = {
  schema: "model-identity/1",
  note: "Catalog row identity formerly derived from the retired Artificial Analysis model feed (CR-906/CR-933). Ids, names and exact OpenRouter/Hugging Face join ids only; no AA values or AA model ids.",
  exported_from_generated_at: dataset.generated_at,
  count: rows.length,
  rows,
};
await writeFile(output, `${JSON.stringify(payload, null, 1)}\n`);
console.log(`model identity: ${rows.length} rows -> ${output}`);
