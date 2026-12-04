// CR-933 (4 Dec 2026): one-off export of the reviewed OpenRouter-relay → catalog-family map for the
// AA Agentic Index. Until 6 Dec 2026 the relay rows were joined through the legacy AA model feed's names and
// UUIDs; this records the result of that join once, keyed by a relay-derived measurement key (no AA UUID),
// so build-dataset, the history builder and the validator no longer need the legacy feed.
// Usage: node scripts/export-agentic-relay-identity.mjs <pre-projection dataset.json> [out]
import { readFile, writeFile } from "node:fs/promises";
import { agenticAttachmentFromFiles, agenticRowsFromRelay, agenticMeasurementKey, loadLockedAgenticRelay } from "../lib/aa-agentic-index.mjs";

const [input = "data/dataset.json", output = "data/raw/benchmarks/agentic-relay-identity.json"] = process.argv.slice(2);
const dataset = JSON.parse(await readFile(input, "utf8"));
const aa = JSON.parse(await readFile("data/raw/artificialanalysis.json", "utf8"));
const attachment = await agenticAttachmentFromFiles({ rawDir: "data/raw", aaModels: aa.models, modelRows: dataset.models });
const lock = JSON.parse(await readFile("data/raw/benchmarks/ingestion-lock.json", "utf8")).openrouter_aa_relay;
const { relay } = loadLockedAgenticRelay(lock);
const measuredByName = new Map(attachment.measured.map((row) => [row.name, row]));
const rejectedByName = new Map(attachment.rejected.map((row) => [row.name, row]));
// Reviewed on board #112643 / #113258: the relay slug names a different model than the joined display name.
// The locked observation and its historical values are kept on the family the display name names.
const SOURCE_IDENTITY_EXCEPTIONS = {
  "Command A+": "relay slug cohere/command-a-03-2025 is Command A; the display name and the published attachment are Command A+ (board #113258)",
  "Devstral Small 2": "relay slug mistralai/devstral-small-2507 is Devstral Small 1.1; the display name and the published attachment are Devstral Small 2 (board #113258)",
};
// The 20 rows whose relay permaslug alone does not resolve to the published family (board #112643: two conflicts
// above, six with only official model-name leads, twelve with withdrawn-catalog, display-name or DesignArena leads).
// Their family stays the published name join; the flag keeps them visible for review.
const PERMASLUG_EXCEPTIONS = new Set([
  "Command A+",
  "Qwen3.8 Max",
  "Hy3",
  "Ling-3.0-flash-Fin",
  "MiMo-V2.5",
  "LongCat 2.0",
  "Ring-2.6-1T",
  "Qwen3 235B A22B 2507 (Reasoning)",
  "Ling 3.0 Tiny",
  "Mercury 2",
  "DeepSeek R1 (Jan '25)",
  "o3-mini (high)",
  "Trinity Large Thinking",
  "North Mini Code",
  "Qwen3 30B A3B 2507 (Reasoning)",
  "Mistral Medium 3.1",
  "Devstral Small 2",
  "Solar Pro 3",
  "Mistral Small 3.1",
  "Qwen3 8B (Reasoning)",
]);
const rows = [];
for (const row of agenticRowsFromRelay(relay).values()) {
  const measured = measuredByName.get(row.name);
  const rejected = rejectedByName.get(row.name);
  rows.push({
    key: agenticMeasurementKey(row),
    name: row.name,
    permaslug: row.permaslug,
    family_key: measured?.family_key ?? null,
    catalog_model_id: measured ? (dataset.models.filter((model) => model.aa_model_id === measured.aa_id).map((model) => model.id).length === 1
      ? dataset.models.find((model) => model.aa_model_id === measured.aa_id).id : null) : null,
    via: measured?.via ?? null,
    ...(PERMASLUG_EXCEPTIONS.has(row.name) ? { permaslug_exception: true } : {}),
    ...(SOURCE_IDENTITY_EXCEPTIONS[row.name] ? { source_identity_exception: SOURCE_IDENTITY_EXCEPTIONS[row.name] } : {}),
    ...(rejected ? { rejected: rejected.reason.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<legacy id>") } : {}),
  });
}
rows.sort((a, b) => a.name.localeCompare(b.name));
const payload = {
  schema: "agentic-relay-identity/1",
  note: "Reviewed relay row → catalog family map for the AA Agentic Index relayed by OpenRouter (CR-906/CR-933). Exported once from the join that used the retired legacy AA model feed; family_key null = not attached.",
  relay_sha256: lock.source_sha256,
  exported_from_generated_at: dataset.generated_at,
  attached: rows.filter((row) => row.family_key).length,
  count: rows.length,
  rows,
};
await writeFile(output, `${JSON.stringify(payload, null, 1)}\n`);
console.log(`agentic relay identity: ${payload.attached}/${rows.length} attached -> ${output}`);
