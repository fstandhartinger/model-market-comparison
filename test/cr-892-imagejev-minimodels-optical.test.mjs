import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {imageJevBoardSystems,imageJevCompareRows} from '../lib/imagejev-board.mjs';
import {imageJevSampleFloorViolations,imageJevWithheldNotes} from '../lib/imagejev-sample-floor.mjs';
import {withTs20} from '../lib/imagejev-ts20.mjs';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const a=read('data/imagejev-v03.json'),key='minimodels_optical',row=a.ranking.find(r=>r.key===key);

test('CR-892: Minimodels Optical is a ranked normal v0.3.0 row (board #9 #95559)',()=>{
 assert.equal(row.ranked,true);assert.equal(row.rank,32);assert.equal(row.listing,'ranked');assert.equal(row.not_ranked_because,null); // CR-974: Minimodels Optical 1.1 enters at #28
 assert.equal(row.name,'Minimodels Optical');assert.equal(row.kind,'gpu');assert.deepEqual(row.holds,[]);
 for(const rows of [imageJevBoardSystems(a),imageJevCompareRows(a)])assert.equal(rows.find(r=>r.key===key).rank,32);
 assert.equal(a.ranking.filter(r=>r.ranked).length,68);assert.equal(a.ranking.length,71);assert.equal(a.n_systems,71);
 const c=row.tracks.core;
 assert.equal(c.capability,79.43424040139955);
 assert.equal(c.composite.score,15.88865650029965);assert.equal(row.score,c.composite.score);
 assert.equal(c.cost.usd_per_1000,0.2617091521031703);
 assert.equal(c.speed.raw_p50_s,0.23136025549979422);assert.equal(c.speed.raw_p95_s,4.714859552999769);
 assert.equal(c.failures,0);assert.equal(c.n_public+c.n_sealed,1174);
 assert.equal(row.tracks['computer-use'].capability,93.73783102298398);
 assert.equal(row.tracks['computer-use'].composite.score,48.2592414480285);
 assert.equal(row.last_measured_utc.slice(0,10),'2026-11-29');
});

test('CR-892: pinned open weights, no invented base checkpoint',()=>{
 assert.match(row.repo,/minimodels-ai\/optical\/tree\/a2203bb4fbc5cd5506d7565b84ea2479b255f0ef$/);
 assert.equal(row.licence,'Apache-2.0');assert.equal(row.open,true);
 assert.equal(row.underlying??null,null,'the author names no base checkpoint');
 const b=read('data/jevbench-base-models.json').benchmarks.imagejevbench[key];
 assert.equal(b.status,'undisclosed');assert.equal(b.label,'undisclosed');
 assert.match(b.note,/not named by the author/);assert.match(b.note,/Gemma4ForConditionalGeneration/);
 assert.match(b.sources[0].url,/a2203bb4fbc5cd5506d7565b84ea2479b255f0ef\/README\.md$/);
});

test('CR-892: speculative decoding, serving, hardware, routing-budget and reasoning-share disclosures (#95559, deputy #95726, custody #95722)',()=>{
 for(const s of ['vllm/vllm-openai:v0.34.0','20fdb089454afbb324efa4110a2c025ff7b27cc1a086e07aa580b18df8ad1ce1','/v1/systemone server.py, unmodified',
  'online FP8 (E4M3) quantization of the language-model linears (the author\'s default)','exact parity with BF16 inference is not established',
  'Measured WITH speculative decoding','verifies them greedily','The drafter file is byte-identical to Minimodels Vision One\'s.',
  'fine-print wording rules','RTX PRO 6000',
  'Measured on one RTX PRO 6000 at the server\'s 8.95 s routing budget; results can differ on faster or slower hardware.',
  'not an enforced timeout','A reasoning pass produced output tokens on 194 of 1,500 items (12.9 %, usage output_tokens > 0)',
  'Server latency mean 0.68 s, max 6.7 s','1,500 of 1,500 answered, 0 errors'])assert.ok(row.measurement_source.includes(s),s);
 assert.ok(!/without speculative decoding|spec-off/i.test(row.measurement_source),'never described as a spec-off result (#95726)');
 assert.match(row.prior_exposure,/byte-identical to the drafter of Minimodels Vision One/);
 assert.match(row.pricing_note,/USD 1\.19 per GPU-hour/);assert.match(row.pricing_note,/USD 2\.946 per hour/);
 assert.equal(row.tracks.core.cost.source,'measured GPU seconds x $1.19/GPU-hour');
 const page=readFileSync('components/ImageJevV03Page.tsx','utf8');
 assert.match(page,/29 Nov 2026 addendum, new row:<\/b> adds Minimodels Optical/);
 assert.match(page,/<b>Measured with speculative decoding:<\/b>/);
 assert.match(page,/8\.95 s routing budget; results can differ on faster or slower hardware/);
 assert.match(page,/The capped core Capability top five becomes H2O-Lightning-31B v1\.0\.7, H2O-Lightning-31B v1\.3\.4, Minimodels Optical, kettei-fat, Sage 1\.4 \+ images/);
 assert.match(page,/Existing composite ranks from #31 down move down one place/);
});

test('Minimodels Optical has all 20 TypeSafe cells with 30 completed items per cell',()=>{
 const ts20 = read('data/imagejev-ts20-categories.json');
 assert.deepEqual(ts20.summary[key], {rows: 600, errors: 0});
 const cells = withTs20(a.categories, ts20).systems[key].typesafe;
 assert.deepEqual(Object.keys(cells).sort(), ts20.dim.cats.map(cat => cat.key).sort());
 for (const cell of Object.values(cells)) assert.deepEqual(cell.slice(1), [30, 30]);
 assert.equal(a.categories.missing[key], undefined);
 const exceptions = read('data/jevbench-breakdown-exceptions.json').entries;
 assert.ok(!exceptions.some(entry => entry.board === 'imagejevbench' && entry.key === key && entry.dims.includes('typesafe')));
 const disclosure = 'A separate TypeSafe-20 evaluation on 30 Nov 2026 scored 600 sealed items offline with zero errors. API providers previously received items from this bank.';
 assert.ok(row.measurement_source.includes(disclosure));
 const page = readFileSync('components/ImageJevV03Page.tsx', 'utf8');
 assert.ok(page.includes(disclosure));
 assert.doesNotMatch(page, /For Minimodels Optical, TypeSafe-20 was not run/);
});

test('CR-892: one-read coverage and the CR-883 cell floor (n >= 30 scored and completed; Surface inspection withheld with the date)',()=>{
 const c=read('data/raw/benchmarks/jevbench/multimodal-preview/answered-coverage-v0.3.json').systems[key];
 assert.equal(c.source.output_sha256,'b8f567c125fb08885e7c4d8d229f501624e6b8e88b848b868e13d6855f5d75d1');assert.equal(c.source.public_score_sha256,row.source_sha256);
 assert.deepEqual(c.cells.capabilities.surface_inspection,[19,19]);
 const s=a.categories.systems[key];assert.equal(s.capabilities.surface_inspection,undefined,'19-item cell withheld under the 30-item floor');
 assert.deepEqual(a.categories.withheld[key],{last_measured_utc:'2026-11-29',hosted:false,cells:{capabilities:['surface_inspection']}});
 assert.match(imageJevWithheldNotes(a.categories)[key].capabilities,/^Surface inspection: withheld, fewer than 30 completed answers; not re-measured since 29 Nov 2026$/);
 for(const dim of ['capabilities','usecases']){
  assert.equal(Object.values(s[dim]).reduce((n,v)=>n+v[1],0),dim==='capabilities'?1481:1500);
  for(const v of Object.values(s[dim]))assert.ok(v[1]>=30&&v[2]>=30);
 }
 assert.deepEqual(imageJevSampleFloorViolations(a),[]);
 assert.ok(!('small_sample' in row)&&!('low_sample' in row));
});

test('CR-892: the new row shares the recomputed field metadata; Vision One keeps its scores',()=>{
 const vone=a.ranking.find(r=>r.key==='minimodels_vision_one');
 for(const t of ['core','computer-use'])assert.equal(row.tracks[t].rotation_adjustment.field_median_gap_pp,vone.tracks[t].rotation_adjustment.field_median_gap_pp);
 assert.equal(row.tracks.core.rotation_adjustment.field_median_gap_pp,-1.3830204043315426); // CR-974: field refresh after Minimodels Optical 1.1
 assert.equal(row.tracks.core.rotation_adjustment.penalty_points,0);assert.equal(row.tracks['computer-use'].rotation_adjustment.penalty_points,0);
 assert.equal(vone.rank,36);assert.equal(vone.tracks.core.capability,70.77834055676654);assert.equal(vone.tracks.core.composite.score,13.84336467356838);
});
