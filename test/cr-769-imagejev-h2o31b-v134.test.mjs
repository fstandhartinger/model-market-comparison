import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {imageJevBoardSystems,imageJevCompareRows} from '../lib/imagejev-board.mjs';
import {withTs20} from '../lib/imagejev-ts20.mjs';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const a=read('data/imagejev-v03.json'), key='h2o_lightning_31b_v134_image',row=a.ranking.find(r=>r.key===key);
test('CR-769: new weights get a distinct ranked image row; published v1.0.7 keeps its scores and rank',()=>{
 assert.equal(row.ranked,true);assert.equal(row.rank,7);assert.equal(row.listing,'ranked');
 assert.equal(row.name,'H2O-Lightning-31B v1.3.4 @c35ed950 (image)');
 const prev=a.ranking.find(r=>r.key==='h2o_lightning_31b_image');assert.equal(prev.name,'H2O-Lightning-31B v1.0.7 (image)');
 // Only the display name may differ from the pinned carried row (disambiguation next to v1.3.4).
 // CR-866: re-pinned after the next field refresh; only field_median_gap_pp and source_sha256 moved (scores, penalties, composites and rank pinned below).
 assert.equal(createHash('sha256').update(JSON.stringify({...prev,name:'H2O-Lightning-31B (image)'})).digest('hex'),'fd646421797af224c673f83ab27fa8041408d2e1662a9fbceebc8cf117ac1d21'); // CR-974: re-pinned after the Minimodels Optical 1.1 field refresh; again only field_median_gap_pp and source_sha256 moved.
 for(const rows of [imageJevBoardSystems(a),imageJevCompareRows(a)])assert.equal(rows.find(r=>r.key===key).rank,7);
 assert.equal(row.tracks.core.capability,80.3429262759744);
 assert.equal(row.tracks.core.composite.score,50.964947278496204);
 assert.equal(row.tracks.core.cost.usd_per_1000,0.07542846756647015);
 assert.equal(row.tracks.core.speed.raw_p50_s,0.22006232899980205);assert.equal(row.tracks.core.failures,0);
});
test('CR-769: TS20 is absent with its own temporary exception and visible revision-specific explanation',()=>{
 const ts=read('data/imagejev-ts20-categories.json');assert.equal(ts.systems[key],undefined);assert.equal(ts.summary[key],undefined);
 assert.ok(ts.systems.h2o_lightning_31b_image);const cats=withTs20(a.categories,ts);assert.equal(cats.systems[key].typesafe,undefined);
 assert.equal(cats.missing[key],'TypeSafe-20 not measured for this revision');
 const ex=read('data/jevbench-breakdown-exceptions.json').entries.filter(e=>e.key===key);assert.equal(ex.length,1);
 assert.equal(ex[0].board,'imagejevbench');assert.deepEqual(ex[0].dims,['typesafe']);assert.equal(ex[0].decision,'board #56386');assert.match(ex[0].reason,/TEMPORARY.*container error.*17 Nov 2026/);
});
test('CR-769: pinned provenance, serving changes, one-read coverage and standard measured GPU cost',()=>{
 assert.match(row.repo,/c35ed9505f6744770dc0d74bd3f468791a7984af$/);assert.equal(row.underlying,'google/gemma-4-31B-it');assert.equal(row.licence,'H2O Model Non-Commercial Licence v1.1');
 for(const s of ['--profile two-way','8a69ffad','a36449a1','readout_orders 1','560 soft tokens','20 MiB','no max_pixels override','Image temperature 0.9','1,500 of 1,500 answered, 0 errors','Decision Index 0.3','router'])assert.ok(row.measurement_source.includes(s),s);
 assert.match(row.pricing_note,/USD 1.19 per GPU-hour/);assert.match(row.pricing_note,/USD 3.519 per hour/);
 const c=read('data/raw/benchmarks/jevbench/multimodal-preview/answered-coverage-v0.3.json').systems[key];assert.equal(c.source.output_sha256,'a30d122d03be69eb70b3a7ce667d73d6ead3ffed15501a671799ded395e9c387');assert.equal(c.source.public_score_sha256,row.source_sha256);
 assert.equal(a.categories.systems[key].capabilities.surface_inspection,undefined,'19-item cell is withheld from every display');
 for(const dim of ['capabilities','usecases']){assert.equal(Object.values(a.categories.systems[key][dim]).reduce((n,v)=>n+v[1],0),dim==='capabilities'?1481:1500);for(const v of Object.values(a.categories.systems[key][dim]))assert.ok(v[1]>=30 && v[2]>=30);}
 const page=readFileSync('components/ImageJevV03Page.tsx','utf8');assert.match(page,/17 Nov 2026 addendum, new weights/);assert.match(page,/capped Capability top five becomes/);assert.match(page,/core field-median gap/);
});

test('CR-769: carried score artifact dates survive aggregate rewrites',()=>{
 const carried=a.ranking.filter(r=>r.key!==key&&r.key!=='minimodels_vision_one'&&r.key!=='minimodels_optical'&&r.key!=='minimodels_optical_v1_1').map(r=>[r.key,r.last_measured_utc]).sort((x,y)=>x[0]<y[0]?-1:x[0]>y[0]?1:0);
 assert.equal(carried.length,67);
 assert.equal(createHash('sha256').update(JSON.stringify(carried)).digest('hex'),'995f9dc1dfeb5b9389a6bd9b9c18993cef56477e2bde3fe15d62022a21ba39ac');
 assert.equal(row.last_measured_utc.slice(0,10),'2026-11-17');
});

test('CR-769: both predecessor and reread use the current field median with unchanged scores',()=>{
 for(const k of ['h2o_lightning_31b_image','h2o_lightning_4b_v141_d7f1_image']){
  const r=a.ranking.find(r=>r.key===k);
  for(const [t,v] of Object.entries(r.tracks)){
   if(v.unmeasured)continue;
   assert.equal(v.rotation_adjustment.field_median_gap_pp,row.tracks[t].rotation_adjustment.field_median_gap_pp);
   assert.equal(v.rotation_adjustment.penalty_points,0);
  }
 }
});

test('CR-769: re-equated predecessors retain main scores, axes, penalties, composites and ranks',()=>{
 const pins={"h2o_lightning_31b_image":"98b1589f8e9e36b751c9b569dd2c85f776c830fe652c7014844231aa7a1f434e","h2o_lightning_4b_v141_d7f1_image":"9aa1b053513c2a487ac0444d585c880580753f8759eae0eacec51a3a319d711b"};
 for(const [key,pin] of Object.entries(pins)){
  const r=a.ranking.find(r=>r.key===key);
  const values=r=>({rank:r.rank,score:r.score,tracks:Object.fromEntries(Object.entries(r.tracks).map(([t,v])=>[t,{capability:v.capability,axes:v.axes,composite:v.composite,penalty:v.rotation_adjustment?.penalty_points}]))})
  assert.equal(createHash('sha256').update(JSON.stringify(values(r))).digest('hex'),pin,key);
 }
});
