import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { codingAgentV21ModelIds, joinCodingAgentV21Observations, singleCodingAgentProduct } from '../lib/coding-agent-join.mjs';
const json = async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));

test('CR-922: every complete v2.1 single-product effort joins an exact catalog row', async () => {
  const ds = await json('data/dataset.json');
  const raw = await json('data/raw/aa-coding-agents-v2.1.json');
  const ids = codingAgentV21ModelIds(ds.models);
  const observations = ds.benchmark_results.observations.filter(o => o.benchmark_id === 'aa-coding-agent-index::2.1');
  const completeRows = raw.rows.filter(row => row.complete === true);
  const eligibleRows = completeRows.filter(row => singleCodingAgentProduct(row.model_name));
  assert.equal(observations.length, completeRows.length);
  for (const row of eligibleRows) {
    const id = ids.get(row.model_name);
    assert.ok(id, row.model_name);
    const model = ds.models.find(m => m.id === id);
    const effort = /\((Low|Medium|High|Xhigh|Max)(?:,|\))/i.exec(row.model_name)?.[1]?.toLowerCase();
    if (effort) {
      assert.notEqual(model.variant, 'default', row.model_name);
      assert.equal(model.variant, effort, row.model_name);
      assert.equal(model.id, `${model.family_key}::${effort}`);
    }
    const result = model.coding_agent_results_v2_1.find(r => r.source_model_name === row.model_name && r.harness === row.harness);
    assert.ok(result, `${row.model_name}/${row.harness}`);
    assert.equal(result.score, Math.round(row.score * 1000) / 10);
    const observation = observations.find(o => o.subject.source_id === row.source_id);
    assert.ok(observation, `${row.model_name}/${row.harness}: registry observation`);
    assert.equal(observation.subject.model_id, id);
    assert.equal(observation.value, row.score);
  }
  for (const family of ['claude-fable-5.2', 'gpt-6.2-astra', 'gpt-6.2-sol']) {
    const familyModels = ds.models.filter(m => m.family_key === family);
    if (!familyModels.some(m => m.coding_agent_results_v2_1?.length)) continue;
    assert.ok(!ds.models.find(m => m.id === `${family}::default`)?.coding_agent_results_v2_1?.length, `${family}::default stays free of effort-labelled v2.1 rows`);
  }
  for (const row of completeRows.filter(r => !singleCodingAgentProduct(r.model_name))) {
    assert.equal(ids.get(row.model_name), undefined);
    const observation = observations.find(o => o.subject.source_id === row.source_id);
    assert.ok(observation, `${row.model_name}/${row.harness}: registry observation`);
    assert.equal(observation.subject.model_id, null);
  }
  assert.equal(observations.filter(o => o.subject.model_id).length, eligibleRows.length);
});

test('CR-922: labels with effort never join default, ambiguous or mixed identities', () => {
  const make = (id, variant, name) => ({ id, variant, coding_agent_results_v2_1: [{ source_model_name: name }] });
  const name = 'Synthetic Product (Max)';
  assert.equal(codingAgentV21ModelIds([make('p::default','default',name)]).get(name), undefined);
  assert.equal(codingAgentV21ModelIds([make('p::max','max',name),make('q::max','max',name)]).get(name), undefined);
  const mixed = 'Claude Opus 5.5 Max + GPT-6 Luna High';
  assert.equal(codingAgentV21ModelIds([make('p::max','max',mixed)]).get(mixed), undefined);
  assert.equal(singleCodingAgentProduct(mixed), false);
});

test('CR-922: registry join changes only v2.1 catalog subjects and preserves observations', () => {
  const old = { benchmark_id:'aa-coding-agent-index::1.4', subject:{ name:'Synthetic Product (Max)', model_id:'historic' }, value:0.9 };
  const current = { benchmark_id:'aa-coding-agent-index::2.1', subject:{ name:'Synthetic Product (Max)', model_id:null }, value:0.5, source:{sha256:'receipt'} };
  const snapshot = { observations:[old,current], collections:['retained'] };
  const joined = joinCodingAgentV21Observations(snapshot,[{id:'p::max',variant:'max',coding_agent_results_v2_1:[{source_model_name:current.subject.name}]}]);
  assert.strictEqual(joined.observations[0],old);
  assert.deepEqual(joined.observations[1],{...current,subject:{...current.subject,model_id:'p::max',variant:'max'}});
  assert.equal(snapshot.observations[1].subject.model_id,null);
  assert.deepEqual(joined.collections,snapshot.collections);
});

test('CR-922: v2.1 medians use all complete harnesses and never a v1.4 value', async () => {
  const ds = await json('data/dataset.json');
  for (const model of ds.models.filter(m => m.coding_agent_results_v2_1?.length)) {
    const scores = model.coding_agent_results_v2_1.map(r => Math.round(r.score * 10)).sort((a,b) => a-b);
    const mid = Math.floor(scores.length/2);
    const median = (scores.length%2 ? scores[mid] : Math.round((scores[mid-1]+scores[mid])/2))/10;
    assert.equal(model.benchmarks.aa_coding_agent_index_v2_1,median,model.id);
  }
  const raw = await json('data/raw/aa-coding-agents-v2.1.json');
  const completeByName = new Map();
  for (const r of raw.rows.filter(x => x.complete === true)) {
    completeByName.set(r.model_name, (completeByName.get(r.model_name) ?? 0) + 1);
  }
  const withV21 = ds.models.filter(m => m.coding_agent_results_v2_1?.length);
  assert.ok(withV21.length >= 10, `expected models with v2.1 results, got ${withV21.length}`);
  for (const model of withV21) {
    const names = [...new Set(model.coding_agent_results_v2_1.map(r => r.source_model_name))];
    const expected = names.reduce((sum, n) => sum + (completeByName.get(n) ?? 0), 0);
    assert.equal(model.coding_agent_results_v2_1.length, expected, model.id);
  }
  const historicalOnly = ds.models.filter(m => m.coding_agent_results?.length && !m.coding_agent_results_v2_1?.length);
  assert.ok(historicalOnly.length > 0);
  for (const model of historicalOnly) assert.equal(model.benchmarks.aa_coding_agent_index_v2_1,undefined,model.id);
});

test('CR-922: public Composite slot reads v2.1 only, including absence and effort siblings', async () => {
  const { importTsModule } = await import('../scripts/lib/load-ts-module.mjs');
  const { clientData } = await importTsModule(new URL('../lib/client-model.ts',import.meta.url));
  const { default: ts } = await import('typescript');
  const serverSource = await readFile(new URL('../lib/data.ts',import.meta.url), 'utf8');
  // Compile the actual pure server accessor without its Next/database loader imports.
  const serverCode = ts.transpileModule(serverSource.slice(serverSource.indexOf('export function scoreOf')), { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText;
  const { scoreOf } = await import(`data:text/javascript;base64,${Buffer.from(serverCode).toString('base64')}`);
  const row = (id,benchmarks) => ({id,family_key:'fixture',family_name:'Fixture',display_name:id,variant:id.split('::')[1],benchmarks,offers:[],designarena:{}});
  const rows = [row('fixture::high',{aa_coding_agent_index:99,aa_coding_agent_index_v2_1:40}),row('fixture::low',{aa_coding_agent_index:100})];
  const dataset = models => ({ models,providers:[],sources:{},benchmark_results:{observations:[],registry:[],coverage:{by_model:{}}} });
  const projected = clientData(dataset(rows)).models;
  assert.equal(projected[0].scores.aa_coding_agent,40);
  assert.equal(projected[1].scores.aa_coding_agent,null);
  assert.equal(projected[1].composite_coverage,0);
  assert.equal(projected[1].composite_attached,0);
  assert.equal(projected[1].scores.composite,50);
  assert.equal(scoreOf(rows[0],'aa_coding_agent'),40);
  assert.equal(scoreOf(rows[1],'aa_coding_agent'),null);
  const changedLegacy = clientData(dataset(rows.map(r => ({...r,benchmarks:{...r.benchmarks,aa_coding_agent_index:-999,aa_coding_agent_index_v1_5:100,aa_coding_agent_index_v2_0:100}})))).models;
  assert.deepEqual(changedLegacy.map(m => m.scores),projected.map(m => m.scores));
});


test('CR-922: adding effort rows preserves existing default catalog subjects and their other observations', async () => {
  const ds = await json('data/dataset.json');
  const rawScores = await json('data/raw/benchmarks/scores.json');
  const defaults = ['claude-fable-5.2','gpt-6.2-astra','gpt-6.2-sol','gemini-4-neon','gemini-4-hydrogen','muse-ember']
    .map(f => `${f}::default`)
    .filter(id => ds.models.some(m => m.id === id));
  assert.ok(defaults.length >= 1, 'at least one default subject present in catalog');
  for (const id of defaults) {
    const model = ds.models.find(m => m.id === id);
    assert.ok(!model.coding_agent_results_v2_1?.length, id);
    assert.equal(model.benchmarks.aa_coding_agent_index_v2_1, undefined, id);
  }
  const retained = rawScores.observations.filter(o => defaults.includes(o.subject.model_id));
  assert.ok(retained.length >= 1, 'default subjects keep their retained observations');
  for (const original of retained) {
    const observation = ds.benchmark_results.observations.find(o => o.id === original.id);
    assert.ok(observation, original.id);
    assert.deepEqual(observation, original);
  }
});
