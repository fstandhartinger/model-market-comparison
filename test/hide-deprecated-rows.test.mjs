import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { compileTsModule, importTsModule } from "./helpers/transpile-ts.mjs";
import { retireLegacyAaFields } from "../lib/retired-aa-fields.mjs";
import { decodeFilters } from "../lib/presets.mjs";

const clientModelModule = await compileTsModule(new URL("../lib/client-model.ts", import.meta.url));
const variantsModule = await compileTsModule(new URL("../lib/variants.ts", import.meta.url), { "./client-model": clientModelModule });
const costStub = `data:text/javascript,${encodeURIComponent("export const scopeFromSettings=()=>({restricted:false});export const offerMatchesScope=()=>true;")}`;
const { topModelIds } = await importTsModule(new URL("../lib/top-models.ts", import.meta.url), {
  "./client-model": clientModelModule, "./cost": costStub, "./variants": variantsModule,
});

const row = (family_key, variant, deprecated, agent, da = null) => ({
  id: `${family_key}::${variant}`, family_key, variant, deprecated, featured: true, org: "x",
  scores: { composite: agent, aa_coding_agent: agent, designarena_frontend: da },
  composite_coverage: 1,
});

test("old AA lifecycle flags cannot hide scored models or override their ranking", () => {
  const models = [
    row("old", "high", true, 99),
    row("fam", "xhigh", true, 80),
    row("fam", "low", true, 70),
    row("fam", "default", false, 10),
    row("da", "a", true, 60, 1200),
  ];
  const data = {
    models,
    offers: Object.fromEntries(models.map(({ id }) => [id, [{ key: "k" }]])),
    providers: [],
  };
  const settings = { score: "aa_coding_agent", collapse: false, featured: false, familySet: null, excludedSet: null,
    hostedIn: [], providerBasedIn: [], labAllowed: null, allowDataTraining: true };
  assert.deepEqual(topModelIds(data, settings, 10), ["old::high", "fam::xhigh", "fam::low", "da::a", "fam::default"]);
  assert.deepEqual(topModelIds(data, { ...settings, collapse: true }, 10), ["old::high", "fam::xhigh", "da::a"]);
});

test("saved lifecycle filters are ignored while retained URL filters still apply", () => {
  assert.deepEqual(decodeFilters("hideDeprecated:1;openOnly:1;collapse:1;hostedIn:EU"), { collapse: true, hostedIn: ["EU"] });
});

test("the public dataset drops lifecycle flags without losing scored model identities", () => {
  const raw = {
    models: [
      row("old", "high", true, 99),
      row("fam", "xhigh", true, 80),
      row("fam", "default", false, 10),
      row("da", "a", true, 60, 1200),
    ],
  };
  const publicModels = retireLegacyAaFields(raw).models;
  assert.deepEqual(publicModels.map(({ id }) => id), raw.models.map(({ id }) => id));
  assert.ok(raw.models.some((m) => m.deprecated === true), "raw lifecycle input remains private");
  assert.ok(publicModels.every((m) => !("deprecated" in m)));
});

test("the overview no longer exposes a lifecycle toggle", async () => {
  const source = await readFile(new URL("../components/ModelExplorer.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /hideDeprecated|retiredFamilies|dropDeprecatedRows/);
});
