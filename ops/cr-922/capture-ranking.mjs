// Run before/after in the corresponding checkout; captures the public family ranking and coverage.
import { readFile, writeFile } from 'node:fs/promises';
import { topFamilies } from '../../scripts/top5.mjs';
import { compileTsModule } from '../../scripts/lib/load-ts-module.mjs';
import { retireLegacyAaFields } from '../../lib/retired-aa-fields.mjs';
import { buildBenchmarkView } from '../../lib/benchmark-view.mjs';
import { benchmaxxingFamilySignals } from '../../lib/benchmax.mjs';
import { COMPOSITE_DEFINITION } from '../../lib/composite.mjs';
const dataset = retireLegacyAaFields(JSON.parse(await readFile(new URL('../../data/dataset.json', import.meta.url))));
const clientUrl = await compileTsModule(new URL('../../lib/client-model.ts', import.meta.url));
const { clientData } = await import(clientUrl);
const { preferredVariantIds, collapseModels } = await import(await compileTsModule(new URL('../../lib/variants.ts', import.meta.url), { './client-model': clientUrl }));
const view = buildBenchmarkView(dataset);
const familyOf = new Map(view.models.map(m => [m.id, m.family ?? m.id]));
const familySignals = new Map(benchmaxxingFamilySignals(view).reports.map(([id, report]) => [familyOf.get(id) ?? id, report.score ?? null]));
const data = clientData(dataset, {}, new Map(dataset.models.map(m => [m.id, familySignals.get(m.family_key) ?? null])));
const measured = data.models.filter(m => m.composite_coverage + m.composite_attached > 0);
const selected = new Map(collapseModels(measured, preferredVariantIds(measured, 'composite')).map(m => [m.family_key, m]));
const top20 = topFamilies(dataset, 20).map(r => {
  const m = selected.get(r.family_key);
  return { ...r, model_id: m.id, variant: m.variant, score_unrounded: m.scores.composite, own_coverage: m.composite_coverage, attached_coverage: m.composite_attached, total_slots: 5, slots: m.scores, attachments: m.composite_attachments };
});
const observations = dataset.benchmark_results.observations.filter(o => o.benchmark_id === 'aa-coding-agent-index::2.1');
const ties = [];
for (let i=0;i<10;i++) for (let j=i+1;j<10;j++) if (Math.abs(top20[i].score_unrounded-top20[j].score_unrounded) <= 0.1+1e-9) ties.push({ a: top20[i].model_id, b: top20[j].model_id, difference: Math.abs(top20[i].score_unrounded-top20[j].score_unrounded) });
const result = { generated_at: dataset.generated_at, scorer: COMPOSITE_DEFINITION.version, observations: { total: observations.length, joined: observations.filter(o=>o.subject.model_id).length, unjoined: observations.filter(o=>!o.subject.model_id).map(o=>({name:o.subject.name,harness:o.subject.harness})) }, top20, top10_ties_within_0_1: ties };
await writeFile(process.argv[2], JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({scorer:result.scorer,joined:result.observations.joined,top5:top20.slice(0,5).map(({family_key,composite})=>({family_key,composite}))}));
