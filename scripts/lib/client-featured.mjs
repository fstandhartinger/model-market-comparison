// CR-933: the published dataset no longer carries the retired `featured` flag (it was derived from the AA Intelligence
// Index). The site derives it from the retained Composite in lib/client-model.ts; offline audits use the same code.
import { compileTsModule } from "./load-ts-module.mjs";

export async function withClientFeatured(dataset) {
  if (dataset.models.some((model) => typeof model.featured === "boolean")) return dataset;
  const { clientData } = await import(await compileTsModule(new URL("../../lib/client-model.ts", import.meta.url)));
  const featured = new Set(clientData(dataset).models.filter((model) => model.featured).map((model) => model.id));
  return { ...dataset, models: dataset.models.map((model) => ({ ...model, featured: featured.has(model.id) })) };
}
