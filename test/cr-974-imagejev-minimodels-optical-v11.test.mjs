import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {imageJevBoardSystems,imageJevCompareRows} from '../lib/imagejev-board.mjs';
import {imageJevSampleFloorViolations,imageJevWithheldNotes} from '../lib/imagejev-sample-floor.mjs';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const a=read('data/imagejev-v03.json'),key='minimodels_optical_v1_1',row=a.ranking.find(r=>r.key===key);

test('CR-974: Minimodels Optical 1.1 is a ranked normal v0.3.0 row (order 2366136d, board #11 #144174)',()=>{
 assert.equal(row.ranked,true);assert.equal(row.rank,28);assert.equal(row.listing,'ranked');assert.equal(row.not_ranked_because,null);
 assert.equal(row.name,'Minimodels Optical 1.1');assert.equal(row.kind,'gpu');assert.deepEqual(row.holds,[]);
 for(const rows of [imageJevBoardSystems(a),imageJevCompareRows(a)])assert.equal(rows.find(r=>r.key===key).rank,28);
 assert.equal(a.ranking.filter(r=>r.ranked).length,68);assert.equal(a.ranking.length,71);assert.equal(a.n_systems,71);
 const c=row.tracks.core;
 assert.equal(c.capability,79.6744686137838);
 assert.equal(c.composite.score,20.092511068505157);assert.equal(row.score,c.composite.score);
 assert.equal(c.cost.usd_per_1000,0.21265152330077597);
 assert.equal(c.speed.raw_p50_s,0.339951266499952);assert.equal(c.speed.raw_p95_s,2.7404502939998565);
 assert.equal(c.failures,0);assert.equal(c.n_public+c.n_sealed,1174);
 assert.equal(row.tracks['computer-use'].capability,92.9505867381007);
 assert.equal(row.tracks['computer-use'].composite.score,42.01276074804604);
 assert.equal(row.last_measured_utc.slice(0,10),'2026-12-10');
});

test('CR-974: pinned open weights, no invented base checkpoint',()=>{
 assert.match(row.repo,/minimodels-ai\/optical-v1\.1\/tree\/a35ca5d27fb6cb6dcf064eb56cf38aceb5f9c0cf$/);
 assert.equal(row.licence,'Apache-2.0');assert.equal(row.open,true);
 assert.equal(row.underlying??null,null,'the author names no base checkpoint');
 const b=read('data/jevbench-base-models.json').benchmarks.imagejevbench[key];
 assert.equal(b.status,'undisclosed');assert.equal(b.label,'undisclosed');
 assert.match(b.note,/not named by the author/);assert.match(b.note,/Gemma4ForConditionalGeneration/);
 assert.match(b.sources[0].url,/a35ca5d27fb6cb6dcf064eb56cf38aceb5f9c0cf\/README\.md$/);
});

test('CR-974: speculative decoding, FP8, CotController, routing-budget, tailored regex and reasoning disclosures',()=>{
 for(const s of ['vllm/vllm-openai:v0.34.0','20fdb089454afbb324efa4110a2c025ff7b27cc1a086e07aa580b18df8ad1ce1','/v1/systemone server.py, unmodified',
  'online FP8 (E4M3) quantization of the language-model linears (the author\'s default)','exact parity with BF16 inference is not established',
  'Measured WITH speculative decoding','block_markov_k8_cudagraph','verifies them greedily','800a0f5c',
  'CotController (mode bh: median wall-latency target 515 ms, mean limits 775 ms all / 865 ms core, 325 hard brakes)',
  '7.8 s per-request routing budget','not an enforced timeout','FINEPRINT_DOC_RE','RTX PRO 6000',
  'A reasoning pass produced output tokens on 151 of 1,500 items (10.1 %, usage output_tokens > 0','Server latency mean 0.57 s','1,500 of 1,500 answered, 0 errors'])
  assert.ok(row.measurement_source.includes(s),s);
 assert.ok(!/without speculative decoding|spec-off/i.test(row.measurement_source),'never described as a spec-off result');
 assert.match(row.prior_exposure,/800a0f5c/);assert.match(row.prior_exposure,/77cfe42c/);
 assert.match(row.pricing_note,/USD 1\.19 per GPU-hour/);assert.match(row.pricing_note,/USD 3\.231 per hour/);
 assert.equal(row.tracks.core.cost.source,'measured GPU seconds x $1.19/GPU-hour');
 const page=readFileSync('components/ImageJevV03Page.tsx','utf8');
 assert.match(page,/10 Dec 2026 addendum, new row:<\/b> adds Minimodels Optical 1\.1/);
 assert.match(page,/<b>Measured with speculative decoding:<\/b>/);
 assert.match(page,/CotController \(mode bh: 515 ms median target, 775 ms all \/ 865 ms core mean limits, 325 hard brakes\)/);
 assert.match(page,/The capped core Capability top five becomes H2O-Lightning-31B v1\.0\.7, H2O-Lightning-31B v1\.3\.4, Minimodels Optical 1\.1, Minimodels Optical, kettei-fat/);
 assert.match(page,/Existing composite ranks from #28 down move down one place/);
});

test('CR-974: TS20 is a recorded temporary exception (board #11 #144170, #144174)',()=>{
 const ex=read('data/jevbench-breakdown-exceptions.json').entries.filter(e=>e.key===key);
 assert.equal(ex.length,1);assert.equal(ex[0].board,'imagejevbench');assert.deepEqual(ex[0].dims,['typesafe']);
 assert.match(ex[0].reason,/^temporary:/);assert.match(ex[0].decision,/#144170/);assert.match(ex[0].decision,/#144174/);
 assert.equal(read('data/imagejev-ts20-categories.json').systems[key],undefined);
 assert.match(a.categories.missing[key],/TypeSafe-20 not run in the paid core session/);
 assert.ok(row.measurement_source.includes('TypeSafe-20 was not run in the paid core session (temporary exception; a follow-up adds the cells).'));
 assert.match(readFileSync('components/ImageJevV03Page.tsx','utf8'),/For Minimodels Optical 1\.1, TypeSafe-20 was not run in the paid core session; a follow-up adds the cells \(temporary gap\)\./);
});

test('CR-974: one-read coverage and the CR-883 cell floor (n >= 30 scored and completed; Surface inspection withheld with the date)',()=>{
 const c=read('data/raw/benchmarks/jevbench/multimodal-preview/answered-coverage-v0.3.json').systems[key];
 assert.equal(c.source.output_sha256,'2771bb37a9cfe3fea9644043126c7d220944972f06ba1254774d2965e00294e3');
 assert.equal(c.source.public_score_sha256,row.source_sha256);
 assert.equal(c.source.receipt_sha256,'308d373d1ccb43ca4beab48b3ea25c8823b5138acad8551574695ab7b00ebf79');
 assert.deepEqual(c.cells.capabilities.surface_inspection,[19,19]);
 const s=a.categories.systems[key];assert.equal(s.capabilities.surface_inspection,undefined,'19-item cell withheld under the 30-item floor');
 assert.deepEqual(a.categories.withheld[key],{last_measured_utc:'2026-12-10',hosted:false,cells:{capabilities:['surface_inspection']}});
 assert.match(imageJevWithheldNotes(a.categories)[key].capabilities,/^Surface inspection: withheld, fewer than 30 completed answers; not re-measured since 10 Dec 2026$/);
 for(const dim of ['capabilities','usecases']){
  assert.equal(Object.values(s[dim]).reduce((n,v)=>n+v[1],0),dim==='capabilities'?1481:1500);
  for(const v of Object.values(s[dim]))assert.ok(v[1]>=30&&v[2]>=30);
 }
 assert.deepEqual(imageJevSampleFloorViolations(a),[]);
 assert.ok(!('small_sample' in row)&&!('low_sample' in row));
});

test('CR-974: the new row shares the recomputed field metadata; Optical 1.0 and Vision One keep their scores',()=>{
 const opt10=a.ranking.find(r=>r.key==='minimodels_optical');
 const vone=a.ranking.find(r=>r.key==='minimodels_vision_one');
 for(const t of ['core','computer-use'])assert.equal(row.tracks[t].rotation_adjustment.field_median_gap_pp,opt10.tracks[t].rotation_adjustment.field_median_gap_pp);
 assert.equal(row.tracks.core.rotation_adjustment.field_median_gap_pp,-1.3830204043315426);
 assert.equal(row.tracks.core.rotation_adjustment.penalty_points,0);assert.equal(row.tracks['computer-use'].rotation_adjustment.penalty_points,0);
 assert.equal(opt10.rank,32);assert.equal(opt10.tracks.core.capability,79.43424040139955);assert.equal(opt10.tracks.core.composite.score,15.88865650029965);
 assert.equal(vone.rank,36);assert.equal(vone.tracks.core.capability,70.77834055676654);assert.equal(vone.tracks.core.composite.score,13.84336467356838);
});
