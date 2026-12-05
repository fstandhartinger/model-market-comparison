import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateJevbenchV1825Bundle,readJevbenchV1825Candidate,readJevbenchV1825ForBoard,V1825_NEW_KEYS,V1825_NULL_COST_KEY,V1825_TEXT_EXCEPTIONS,V1825_NULL_COST_BASIS,v1825D1122PendingText,v1825SmallStoredCells} from '../../lib/jevbench-v1825-release.mjs';
import {readJevbenchV1824Candidate} from '../../lib/jevbench-v1824-release.mjs';
const release=await readJevbenchV1825Candidate(),previous=await readJevbenchV1824Candidate();
const original={manifest:release.manifest,artifact:release.artifact,categories:release.categories,carry:release.carry,proof:release.proof,previous,previousManifestSha256:createHash('sha256').update(readFileSync('data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.24-publication.json')).digest('hex')};
assert.equal(validateJevbenchV1825Bundle(original,{candidate:true}),true);
// Invariants stated in the brief, checked directly on the candidate artifact as well.
const a=release.artifact,p=previous.artifact,by=new Map(a.systems.map(s=>[s.key,s]));
assert.equal(p.systems.length,371);assert.equal(a.systems.length,376);assert.equal(a.roster_count,376);
for(const s of p.systems){const r=by.get(s.key);assert.ok(r,'kept '+s.key);for(const f of ['rank','ranks','ranked','api_board_rank','open_board_rank'])assert.deepEqual(r[f],s[f],f+' '+s.key);}
assert.deepEqual(a.board,p.board);assert.equal(a.n_ranked,p.n_ranked);
for(const b of Object.keys(a.board))assert.deepEqual(a.board[b].order?.slice(0,5),p.board[b].order?.slice(0,5),'top five '+b);
for(const k of V1825_NEW_KEYS){const s=by.get(k);assert.equal(s.ranked,false);assert.equal(s.draw.id,'v1.6-regular-20261203');assert.equal(s.G_med_flag_gt10,true);assert.equal(Math.round(s.draw.g_med*100)/100,40.19);assert.ok(!/tokens|\/M\b|tok\/s/.test(s.cost.basis),k);}
assert.notEqual(V1825_NULL_COST_KEY,'apus-reflex2-2');assert.equal(by.get(V1825_NULL_COST_KEY).cost.usd_per_1000,null);
const D1122_AFTER='Measured on the 22 Nov 2026 draw, which is not equated to the reference scale; no anchor runs are planned for that draw. Shown unranked.';
const d1122Keys=p.systems.filter(s=>s.draw?.id==='v1.6-regular-20261122').map(s=>s.key).sort();assert.equal(d1122Keys.length,16);
const getP=(r,path)=>{const[f,i]=path.split('.');return i===undefined?r[f]:r[f][Number(i)];};
for(const e of V1825_TEXT_EXCEPTIONS){const s=by.get(e.key);assert.ok(d1122Keys.includes(e.key));assert.equal(getP(s,e.path),e.after);assert.equal(getP(p.systems.find(x=>x.key===e.key),e.path),e.before);}
for(const k of d1122Keys){const s=by.get(k),text=JSON.stringify({...s,draw:{...s.draw,status:null}});
 assert.equal(s.not_ranked_because,D1122_AFTER);assert.equal(s.draw.status,'anchor-runs-pending','status enum unchanged');
 // Fix round 1: no visible field of the 16 rows still says anchor runs are pending (or an equivalent "not yet equated").
 assert.ok(!/anchor runs are pending|while anchor runs are pending|anchor runs (?:on|for) (?:this|that) draw are pending|anchor-runs-pending|not yet equated|until then|pending/i.test(text),k);
 assert.deepEqual(v1825D1122PendingText(s),[],k);}
// Fix round 1: 7aa24bfa null-cost reason; no breakdown cell (family or other) with n < 30 in the five stored d1203 rows.
assert.equal(V1825_NULL_COST_BASIS,'Not priced: no public tariff and no public parameter count, so there is no cost axis, composite score or rank.');
assert.equal(by.get(V1825_NULL_COST_KEY).cost.basis,V1825_NULL_COST_BASIS);assert.ok(by.get(V1825_NULL_COST_KEY).disclosures.includes(V1825_NULL_COST_BASIS));
for(const k of V1825_NEW_KEYS){const fam=by.get(k).v16.breakdowns.family;assert.ok(Object.values(fam).every(c=>c.n>=30),k);assert.deepEqual(v1825SmallStoredCells(by.get(k),30),[],k);}
assert.deepEqual(Object.fromEntries(V1825_NEW_KEYS.map(k=>[k,by.get(k).display])),{'apus-reflex-v2.3':'APUS-Reflex-v2.3','apus-reflex2-2-d1203':'APUS_Reflex2.2 (3 Dec draw)','cue-reflex-4b-v0.3':'Cue-Reflex-4B v0.3','starlord-4b-v2.3-preview':'Starlord-4B-v2.3-preview','vlx-decide-1.0-27b':'VLX-Decide-1.0-27B'});
const key=V1825_NEW_KEYS[0],row=x=>x.artifact.systems.find(s=>s.key===key),nul=x=>x.artifact.systems.find(s=>s.key===V1825_NULL_COST_KEY),d1122=x=>x.artifact.systems.find(s=>s.key===V1825_TEXT_EXCEPTIONS[0].key);let n=0;
for(const fn of [x=>x.artifact.not_measured[0].reason+='x',x=>x.manifest.predecessor.publication_sha256='0'.repeat(64),x=>x.artifact.systems[0].display+='x',x=>x.artifact.board.A.order.reverse(),x=>x.artifact.n_ranked++,x=>x.artifact.roster_count++,x=>x.proof.scorers.score_v15='0'.repeat(64),x=>x.proof.pricing_module_sha256='0'.repeat(64),x=>x.proof.equating.offset.I=0,
 x=>row(x).axes.intelligence++,x=>row(x).axes.cost++,x=>row(x).jevbench_score++,x=>row(x).ranked=true,x=>row(x).rank=1,x=>row(x).cost.usd_per_1000++,x=>row(x).cost.basis+=' 1,036,329 input tokens',x=>row(x).cost.basis=row(x).cost.basis.replace('Estimated, not a bill.',''),x=>row(x).model_pin='other',x=>row(x).disclosure+=' /home/private',x=>row(x).visibility='private',
 x=>{delete row(x).G_med_flag_gt10;},x=>row(x).draw.g_med=2.573387642438244,x=>row(x).disclosure=row(x).disclosure.replace('four-anchor field',''),x=>row(x).draw.status='equated',x=>row(x).not_ranked_because+='x',x=>row(x).http_status['200']--,x=>row(x).decision_limit.n_over_limit=0,
 x=>{nul(x).cost.usd_per_1000=0.1234;},x=>{nul(x).axes.cost=11.11;},x=>{nul(x).scores.A=22.22;},x=>{nul(x).key='apus-reflex2-2';},
 x=>{d1122(x).not_ranked_because=V1825_TEXT_EXCEPTIONS[0].before;},x=>{d1122(x).disclosure+='x';},x=>{d1122(x).ranked=true;},
 ...V1825_TEXT_EXCEPTIONS.filter(e=>e.path!=='not_ranked_because').slice(0,4).map(e=>x=>{const r=x.artifact.systems.find(s=>s.key===e.key),[f,i]=e.path.split('.');if(i===undefined)r[f]=e.before;else r[f][Number(i)]=e.before;}),
 x=>{d1122(x).notes=(d1122(x).notes??'')+' Shown unranked while anchor runs are pending.';},x=>{d1122(x).draw.status='equated';},
 x=>{const r=x.artifact.systems.find(s=>s.key==='decibel-30b-a3b-v0');r.disclosures[3]+=' '+r.disclosures[3];},
 x=>{row(x).v16.breakdowns.family.synthetic_small={n:12,score:50};},x=>{nul(x).cost.basis='Not priced: no public tariff or parameter count was stated, so there is no cost axis, composite score or rank.';},x=>{row(x).display='Cue-Reflex-4B (v0.3)';},
 x=>x.categories.systems[key]={},x=>x.categories.systems[key].usecases.model_routing.n--,x=>x.categories.systems[key].topics={x:{n:40,competence:1}},x=>x.artifact.systems.find(s=>s.key==='decide-1.1').cost.usd_per_1000++,x=>x.artifact.systems.find(s=>s.key==='decide-1.1').rank=1,x=>x.proof.publication_approval.fairness_review_required=true,x=>x.proof.new_rows[key].cost.cost_all++]){
 const x=structuredClone(original);fn(x);assert.throws(()=>validateJevbenchV1825Bundle(x,{candidate:true}));n++;
}
if(release.manifest.review.verdict==='PENDING'){assert.equal(await readJevbenchV1825ForBoard(),null);assert.throws(()=>validateJevbenchV1825Bundle(original));n++;}
for(const engine of ['synthetic-preview-only','PENDING']){const x=structuredClone(original);x.manifest.review={verdict:'PASS',engine,receipt_sha256:'a'.repeat(64)};assert.throws(()=>validateJevbenchV1825Bundle(x));n++;}
writeFileSync('r198/v1825/receipts/VALIDATOR.json',JSON.stringify({status:'PASS',negative_controls:n,carried_rows:previous.artifact.systems.length,carried_rows_deep_equal_except_text_exceptions:V1825_TEXT_EXCEPTIONS.length,text_exception_rows:new Set(V1825_TEXT_EXCEPTIONS.map(e=>e.key)).size,d1122_pending_text_rows:0,d1203_stored_cells_under_30:0,new_rows:V1825_NEW_KEYS,null_cost_row:V1825_NULL_COST_KEY,boards_orders_top_fives_unchanged:true,not_measured_unchanged:true},null,1)+'\n');
console.log('PASS validator;',n,'negative controls');
