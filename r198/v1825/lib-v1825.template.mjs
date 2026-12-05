// Five measured but unranked self-hosted rows, the first on the 3 Dec 2026 draw, plus the enumerated not-ranked text of the 22 Nov draw rows;
// independent review gates every public reader.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isDeepStrictEqual as equal} from 'node:util';
import {readOptionalJevbenchV1824Release,readJevbenchV1824Candidate} from './jevbench-v1824-release.mjs';
import {apiFullAddendumCategoryBounds,withRowPoolCategoryRows} from './jevbench-api-full-addenda.mjs';
export const V1825_ROOT='data/raw/benchmarks/jevbench/v1.8';
export const V1825_MANIFEST=`${V1825_ROOT}/jevbench-v1.8.25-publication.json`;
export const V1825_FILE_KEYS=['results','categories','carry','proof','history','history-carry'];
export const V1825_EXPECTED_HASHES=/*HASHES*/;
export const V1825_NEW_ROWS=/*ROWS*/;
export const V1825_NEW_ROW_BOUNDS=/*BOUNDS*/;
export const V1825_EXPECTED_PROOF=/*PROOF*/;
export const V1825_TEXT_EXCEPTIONS=/*TEXT_EXCEPTIONS*/;
export const V1825_NEW_CELLS=/*CELLS*/;
export const V1825_BREAKDOWN_POLICY=/*SCOPE*/;
export const V1825_NEW_KEYS=Object.keys(V1825_NEW_ROWS).sort();
export const V1825_DRAW='v1.6-regular-20261203';
export const V1825_D1122_DRAW='v1.6-regular-20261122';
export const V1825_G_MED=40.185227417569216;
export const V1825_NOTE=/*NOTE*/;
export const V1825_G_MED_DISCLOSURE=/*G_DISC*/;
export const V1825_D1122_NOTE=/*D1122_NOTE*/;
// Literal span replacements of the visible d1122 sentences that said anchor runs are pending (fix round 1).
export const V1825_D1122_REPLACEMENTS=/*D1122_REPL*/;
export const V1825_NULL_COST_KEY='apus-reflex2-2-d1203';
export const V1825_NULL_COST_BASIS='Not priced: no public tariff and no public parameter count, so there is no cost axis, composite score or rank.';
export const V1825_OVER_LIMIT='3 of 1,500 decisions exceeded the 10 s limit and count as wrong answers with zero calibration; all 1,500 stay in the denominator; all 1,500 requests returned valid answers.';
export const V1825_REFUSED='3 of 1,500 requests were refused by the server (HTTP 422); they are scored as wrong, and all 1,500 items stay in the score.';
// Per-row treatment pinned from the five order results files (>10 s count, HTTP status, USD/1k at 4 decimals; null = no public cost).
export const V1825_TREATMENT={'apus-reflex-v2.3':{over:3,http:{'200':1500},usd4:'0.0595'},'apus-reflex2-2-d1203':{over:0,http:{'200':1500},usd4:null},'cue-reflex-4b-v0.3':{over:0,http:{'200':1497,'422':3},usd4:'0.0057'},'starlord-4b-v2.3-preview':{over:3,http:{'200':1500},usd4:'0.0093'},'vlx-decide-1.0-27b':{over:3,http:{'200':1500},usd4:'0.0485'}};
const fail=m=>{throw Error('JevBench v1.8.25: '+m);};
const same=(a,b,m)=>{if(!equal(a,b))fail(m);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const hex=s=>/^[a-f0-9]{64}$/.test(s??'');
const D1122_PATH=/^(not_ranked_because|disclosure|notes|underlying|disclosures\.\d+)$/;
const getPath=(r,p)=>{const[f,i]=p.split('.');return i===undefined?r[f]:r[f]?.[Number(i)];};
const setPath=(r,p,v)=>{const[f,i]=p.split('.');if(i===undefined)r[f]=v;else r[f][Number(i)]=v;};
function* rowStrings(x,p=''){if(typeof x==='string')yield [p,x];else if(Array.isArray(x))for(const[i,v]of x.entries())yield* rowStrings(v,`${p}.${i}`);else if(x&&typeof x==='object')for(const[k,v]of Object.entries(x))yield* rowStrings(v,p?`${p}.${k}`:k);}
// No human-readable field of a d1122 row may still say anchor runs are pending or that the row is not yet equated (draw.status enum excepted).
export function v1825D1122PendingText(row){return [...rowStrings(row)].filter(([p,v])=>p!=='draw.status'&&/anchor[- ]runs?\b[^.]*pending|pending|not yet equated|until then/i.test(v)).map(([p])=>p);}
// Stored d1203 rows withhold every breakdown cell under the stored floor (custody #118203/#120333).
export function v1825SmallStoredCells(row,min){const out=[];for(const[d,cells]of Object.entries(row?.v16?.breakdowns??{}))for(const[c,v]of Object.entries(cells??{}))if(!(Number.isInteger(v?.n)&&v.n>=min))out.push(d+'.'+c);return out;}
// The publication scope is intentionally narrower than the private scoring record.
export function validateV1825PublicText(value){
 if(!Object.values(V1825_NEW_ROWS).some(s=>s.model_pin===value?.model_pin))fail('pinned model');
 const forbidden=/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|fastlane-native|jevbench-add-requests|\/home\/|\b(?:custody|deputy|Florian|PREREG)\b/i;
 if(forbidden.test(JSON.stringify(value)))fail('private wording');
 const forbiddenKeys=new Set(['visibility','order','order_id','pod_id','raw_file','answered_ok','missing']);
 function walk(v){if(v&&typeof v==='object')for(const[k,x]of Object.entries(v)){if(forbiddenKeys.has(k))fail('private field '+k);walk(x);}}
 walk(value);return true;
}
export function validateJevbenchV1825Bundle({manifest,artifact,categories,carry,proof,previous,previousManifestSha256},{candidate=false}={}){
 if(manifest.revision!=='v1.8.25'||manifest.schema_version!==1||manifest.status!=='published'||manifest.provisional!==false)fail('manifest identity');
 if(!candidate&&(manifest.review?.verdict!=='PASS'||!manifest.review.engine||/synthetic|pending/i.test(manifest.review.engine)||!hex(manifest.review.receipt_sha256)))fail('independent review PENDING');
 same(manifest.predecessor,{revision:'v1.8.24',publication_sha256:previousManifestSha256},'predecessor binding');
 if(previous?.artifact.revision!=='v1.8.24'||(!candidate&&previous.manifest.review.verdict!=='PASS'))fail('validated predecessor');
 for(const f of V1825_FILE_KEYS){same(manifest.files[f]?.path,`${V1825_ROOT}/jevbench-v1.8.25-${f}.json`,'file path '+f);same(manifest.files[f]?.sha256,V1825_EXPECTED_HASHES[f],'pinned hash '+f);}
 for(const f of ['historical_revision','historical_results_sha256','historical_carry_sha256'])same(manifest[f],previous.manifest[f],'historical binding '+f);
 if(artifact.revision!=='v1.8.25'||artifact.run_kind!=='same-draw-addendum'||artifact.provisional!==false)fail('artifact identity');
 for(const f of ['method','G_med','n_ranked','board'])same(artifact[f],previous.artifact[f],'unchanged '+f);
 same(artifact.not_measured,previous.artifact.not_measured,'unchanged not-measured roster');
 const by=new Map(artifact.systems.map(s=>[s.key,s]));
 if(by.size!==artifact.systems.length||artifact.roster_count!==by.size)fail('roster counts');
 same([...by.keys()].sort(),[...previous.artifact.systems.map(s=>s.key),...V1825_NEW_KEYS].sort(),'exact roster');
 for(const s of previous.artifact.systems){
 const row=by.get(s.key),rest=row&&structuredClone(row);
 for(const e of V1825_TEXT_EXCEPTIONS.filter(x=>x.key===s.key)){
  if(!row||!D1122_PATH.test(e.path)||getPath(rest,e.path)!==e.after||hash(getPath(rest,e.path))!==e.after_sha256||hash(e.before)!==e.before_sha256)fail('text exception '+s.key+'.'+e.path);
  setPath(rest,e.path,e.before);
 }
 same(rest,s,'carried row '+s.key);
 same(categories.systems[s.key],previous.categories.systems[s.key],'carried cells '+s.key);
 same(categories.lanes[s.key],previous.categories.lanes[s.key],'carried lane '+s.key);
 }
 // The 16 rows on the 22 Nov draw: the enumerated not-ranked text and nothing else (deep equality above restores 'before').
 const d1122=previous.artifact.systems.filter(s=>s.draw?.id===V1825_D1122_DRAW).map(s=>s.key).sort();
 if(d1122.length!==16)fail('22 Nov draw roster');
 same([...new Set(V1825_TEXT_EXCEPTIONS.map(e=>e.key))].sort(),d1122,'text exceptions cover exactly the 22 Nov draw rows');
 if(new Set(V1825_TEXT_EXCEPTIONS.map(e=>e.key+'|'+e.path)).size!==V1825_TEXT_EXCEPTIONS.length)fail('duplicate text exception');
 same(V1825_TEXT_EXCEPTIONS.filter(e=>e.path==='not_ranked_because').map(e=>e.key).sort(),d1122,'one not-ranked text per 22 Nov row');
 for(const e of V1825_TEXT_EXCEPTIONS){
  if(e.path==='not_ranked_because'){if(e.after!==V1825_D1122_NOTE)fail('22 Nov text '+e.key);continue;}
  // Equating sentences: the after text is the before text with enumerated literal spans replaced, each exactly once.
  let t=e.before;if(!e.replacements?.length)fail('22 Nov replacements '+e.key+'.'+e.path);
  for(const pair of e.replacements){if(!V1825_D1122_REPLACEMENTS.some(q=>equal(q,pair))||t.split(pair[0]).length!==2)fail('22 Nov replacement '+e.key+'.'+e.path);t=t.replace(pair[0],()=>pair[1]);}
  if(t!==e.after)fail('22 Nov replaced text '+e.key+'.'+e.path);
 }
 for(const k of d1122){const s=by.get(k);if(s.ranked!==false||s.not_ranked_because!==V1825_D1122_NOTE||s.draw?.status!=='anchor-runs-pending'||v1825D1122PendingText(s).length)fail('22 Nov row '+k);
  // Completeness: every visible field of the carried row that held a replaceable span is an enumerated exception.
  const prev=previous.artifact.systems.find(x=>x.key===k),fixed=new Set(V1825_TEXT_EXCEPTIONS.filter(e=>e.key===k).map(e=>e.path));
  for(const[p,v]of rowStrings(prev))if(V1825_D1122_REPLACEMENTS.some(([a])=>v.includes(a))&&!fixed.has(p))fail('22 Nov sentence not replaced '+k+'.'+p);
  for(const[,v]of rowStrings(s))if(v.split(V1825_D1122_NOTE).length>2)fail('22 Nov text duplicated '+k);}
 for(const k of V1825_NEW_KEYS){
  const s=by.get(k);validateV1825PublicText(s);same(s,V1825_NEW_ROWS[k],'new row '+k);
  if(s.ranked!==false||s.rank!==null||s.listing!=='unranked'||s.not_ranked_because!==V1825_NOTE)fail('unranked '+k);
  same(s.ranks,{A:null,B:null,C:null,capability:null},'null ranks '+k);
  if(v1825SmallStoredCells(s,V1825_BREAKDOWN_POLICY.stored_row_min_n).length||!(V1825_BREAKDOWN_POLICY.stored_row_min_n>=30))fail('stored breakdown cell under 30 '+k);
  for(const b of Object.values(artifact.board))if(b.order?.includes(k))fail('unranked in list '+k);
  // First rows on the 3 Dec draw: anchor runs pending, offset 0 and no equating block; the cohort gap is measured on this draw (G_med 40.19 > 10).
  same(s.draw,{id:V1825_DRAW,label:'Fifth regular draw',drawn_on:'2026-12-03',status:'anchor-runs-pending',offset:{I:0,C:0},offset_ci95:null,release:'v1.8.25',measured_on:null,g_med:V1825_G_MED,g_med_flag_gt10:true,g_med_note:s.draw?.g_med_note,results_sha256:proof.new_rows[k].scored_input_sha256},'new draw binding '+k);
  if(s.G_med_flag_gt10!==true||!s.draw.g_med_note.includes('40.19')||!s.draw.g_med_note.endsWith(V1825_G_MED_DISCLOSURE)||!s.disclosure.includes(V1825_G_MED_DISCLOSURE)||s.disclosures.at(-1)!==V1825_G_MED_DISCLOSURE)fail('G_med flag, value and disclosure '+k);
  if(s.v16.equated!==null||s.v16.equating_offset!==null||s.published_scores!==undefined||s.v16.g_med_used!==V1825_G_MED||s.v16.n_items!==1500)fail('unequated draw '+k);
  if(s.capability!==(s.axes.intelligence+s.axes.calibration)/2)fail('capability '+k);
  const t=V1825_TREATMENT[k],p=proof.new_rows[k],u=p.cost;
  if(s.decision_limit.limit_s!==10||s.decision_limit.treatment!=='share'||s.decision_limit.speed_n!==1500||s.speed.n!==1500)fail('scoring method '+k);
  same(s.http_status,t.http,'HTTP completeness '+k);
  if(s.decision_limit.n_over_limit!==t.over||s.decision_limit.n_over_limit_answered_ok!==t.over||s.paid_fast_lane!==true||s.new_in!=='v1.8.25'||s.measured_in!=='v1.8.25')fail('per-row treatment '+k);
  if(s.disclosure.includes(V1825_OVER_LIMIT)!==(t.over===3)||s.disclosure.includes(V1825_REFUSED)!==('422' in t.http))fail('limit and refusal sentences '+k);
  if('422' in t.http&&/token|window|length|truncat|8,192|8192/i.test(s.disclosure))fail('refusal count only '+k);
  same(s.status,{status:'complete'},'status without internal counts '+k);
  for(const f of ['axes','decision_limit','model_pin','composite_ci95','http_status'])same(p[f],s[f],'proof '+f+' '+k);
  // Cost strings name the method in words: no token totals, no per-M rate, no class throughput figure; USD/1k to 4 decimals.
  if(/tokens|\/M\b|tok\/s|per million|throughput \d/i.test(JSON.stringify(s)))fail('no token, rate or throughput figures '+k);
  if(k===V1825_NULL_COST_KEY){
   if(k==='apus-reflex2-2'||t.usd4!==null||u.cost_all!==null||u.public_cost!==null)fail('public cost null '+k);
   same(s.cost,{basis:V1825_NULL_COST_BASIS,kind:'unpriced',usage_estimated_rows:0,usd_per_1000:null},'null cost '+k);
   if(s.axes.cost!==null||s.jevbench_score!==null||!Object.values(s.scores).every(v=>v===null)||!Object.values(s.composite_ci95).every(v=>v===null))fail('no cost axis or composite '+k);
   if(Object.entries(s.views).some(([n,v])=>n!=='Intelligence only'&&v!==null))fail('only the Intelligence-only view '+k);
  }else{
   if(s.cost.usd_per_1000!==u.cost_all||u.binding!=='gpu'||u.gpu_below_list!==true||u.n_items!==1500||s.cost.common_basis!==undefined||s.cost.kind!=='estimate'||u.cost_all.toFixed(4)!==t.usd4||u.usd_per_1000_4dp!==t.usd4)fail('GPU-time cost over all items '+k);
   for(const term of ['GPU-time estimate (v1.8.0 method)','RTX PRO 6000','USD 1.5235/hour','70% average load',"the method's throughput for the architecture class ("+u.architecture_class+')','lower than the base-model list-price estimate ('+u.list_reference+')',`USD ${t.usd4} per 1,000 decisions`,'Estimated, not a bill.'])if(!s.cost.basis.includes(term))fail('cost wording '+term);
   const rest=s.cost.basis.replace(u.architecture_class,'').replace(u.list_reference,'');
   same([...new Set(rest.match(/\d[\d,.]*\d|\d/g))].sort(),['1,000','1,500','1.5235','1.8.0','6000','70',t.usd4].sort(),'only method figures in the cost string '+k);
  }
  if(s.api_flag!==false||s.endpoint_kind!=='gpu'||s.v16.lane!=='selfhosted'||s.speed.adjustment!=='x2 + 0.15 s (assumption, not measured)')fail('self-hosted identity '+k);
  if(s.underlying!==s.disclosure||s.notes!==s.disclosure||s.disclosure!==s.disclosures.join(' '))fail('public disclosure '+k);
  same(categories.systems[k],V1825_NEW_CELLS[k],'pinned category cells '+k);
  same(categories.lanes[k],s.v16.lane,'lane '+k);
  for(const dim of V1825_BREAKDOWN_POLICY.withheld_dims)if(Object.keys(categories.systems[k][dim]??{}).length)fail('withheld category dimension '+dim);
  for(const dim of Object.keys(categories.systems[k]))if(!['topics','usecases','languages'].includes(dim))fail('unapproved category dimension '+dim);
  if(/\/home\/|workers\/|#\d{4,}|\bPREREG\b|custody|deputy|release.owner|Florian|Sandy|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\{[A-Z_]+\}/i.test(JSON.stringify(s)))fail('internal public text '+k);
 }
 if(V1825_NEW_KEYS.includes('apus-reflex2-2')||by.get('apus-reflex2-2')?.draw?.id!=='v1.6-regular-20261027')fail('live apus-reflex2-2 key untouched');
 same(carry,previous.carry,'immutable carry');
 same(Object.keys(categories.systems).sort(),[...new Set([...Object.keys(previous.categories.systems),...V1825_NEW_KEYS])].sort(),'category roster');
 if(categories.revision!=='v1.8.25'||categories.results_sha256!==manifest.files.results.sha256)fail('category binding');
 same(proof,V1825_EXPECTED_PROOF,'exact proof');
 if(proof.carried_rows!==previous.artifact.systems.length||!equal(proof.carried_rows_equal_except,V1825_TEXT_EXCEPTIONS)||!hex(proof.exceptions.text_only_sha256))fail('enumerated text-only carry exceptions');
 if(!/^(PENDING|GO \(.+\))$/.test(proof.publication_approval.status)||proof.publication_approval.top_five_effect!=='unchanged'||proof.publication_approval.fairness_review_required!==false||!String(proof.publication_approval.scope).startsWith('row-only:'))fail('standing approval');
 same(proof.predecessor,manifest.predecessor,'proof predecessor');
 same(proof.equating,previous.proof.equating,'unchanged equating');
 same(proof.scorers,previous.proof.scorers,'unchanged scorers');
 same(proof.pricing_module_sha256,'16f71aec341fdc5d0ed8ccab1c166f93eb7a98f1fe7440c3c4548c035f3f8ab0','reviewed pricing re-freeze');
 same(artifact.addendum.new_keys,V1825_NEW_KEYS,'addendum keys');
 if(artifact.addendum.new_draw!==V1825_DRAW||artifact.addendum.new_draw_cost_basis?.n_items!==1500)fail('new draw addendum');
 same(artifact.addendum.text_fixed_keys,[...new Set(V1825_TEXT_EXCEPTIONS.map(e=>e.key))].sort(),'addendum text-fixed keys');
 same(artifact.addendum.cost_basis,previous.artifact.addendum.cost_basis,'unchanged d1027 cost basis');
 same(proof.cost_basis,previous.proof.cost_basis,'unchanged cost basis');
 same(proof.new_draw,{draw:V1825_DRAW,status:'anchor-runs-pending',offset:{I:0,C:0},g_med_measured:V1825_G_MED,g_med_flag_gt10:true,g_med_source:proof.new_draw?.g_med_source,cost_basis:artifact.addendum.new_draw_cost_basis,decision_limit:{limit_s:10,treatment:'share'}},'new draw proof');
 return true;
}
async function load(p,root){const bytes=await readFile(`${root}/${p}`);return {bytes,value:JSON.parse(bytes),sha256:hash(bytes)};}
// Build-time memo (CR-729): every page of `next build` reads the live board, and each release reader re-validates its whole
// predecessor chain, so the build cost grows with the square of the release count. Inside `next build` only (NEXT_PHASE),
// the fully validated v1.8.25 bundle is kept per root and per worker process and every caller gets a deep copy. Tests, the
// validator's negative controls and the runtime server never set NEXT_PHASE and keep the uncached, fully re-validated path.
const V1825_BUILD_CACHE=new Map();
const v1825BuildCacheOn=()=>process.env.NEXT_PHASE==='phase-production-build';
const copyV1825Release=r=>{if(!r)return r;const{bytes,...rest}=r;return{...structuredClone(rest),bytes};};
export async function readOptionalJevbenchV1825Release(root=process.cwd()){
 if(!v1825BuildCacheOn())return readJevbenchV1825ReleaseUncached(root);
 const key=String(root);
 if(!V1825_BUILD_CACHE.has(key)){const p=readJevbenchV1825ReleaseUncached(root);V1825_BUILD_CACHE.set(key,p);p.catch(()=>V1825_BUILD_CACHE.delete(key));}
 return copyV1825Release(await V1825_BUILD_CACHE.get(key));
}
export async function readJevbenchV1825Candidate(root=process.cwd()){return readJevbenchV1825ReleaseUncached(root,{candidate:true});}
async function readJevbenchV1825ReleaseUncached(root,opts={}){
 let publication;try{publication=await load(V1825_MANIFEST,root);}catch(e){if(e.code==='ENOENT')return null;throw e;}
 const previous=await (opts.candidate?readJevbenchV1824Candidate(root):readOptionalJevbenchV1824Release(root));if(!previous)fail('validated predecessor');
 const predecessor=await load(`${V1825_ROOT}/jevbench-v1.8.24-publication.json`,root);
 const b=Object.fromEntries(await Promise.all(V1825_FILE_KEYS.map(async k=>[k,await load(`${V1825_ROOT}/jevbench-v1.8.25-${k}.json`,root)])));
 for(const[k,v]of Object.entries(b))if(v.sha256!==publication.value.files[k]?.sha256)fail('bytes hash '+k);
 for(const k of ['carry','history','history-carry'])if(b[k].sha256!==previous.manifest.files[k].sha256)fail('immutable '+k);
 validateJevbenchV1825Bundle({manifest:publication.value,artifact:b.results.value,categories:b.categories.value,carry:b.carry.value,proof:b.proof.value,previous,previousManifestSha256:predecessor.sha256},opts);
 return {artifact:b.results.value,bytes:b.results.bytes,sha256:b.results.sha256,categories:b.categories.value,categoriesSha256:b.categories.sha256,carry:b.carry.value,carrySha256:b.carry.sha256,proof:b.proof.value,manifest:publication.value,historical:previous.historical};
}
export async function readJevbenchV1825ForBoard(root=process.cwd()){
 let p;try{p=(await load(V1825_MANIFEST,root)).value;}catch(e){if(e.code==='ENOENT')return null;throw e;}
 return p?.review?.verdict==='PASS'?readOptionalJevbenchV1825Release(root):null;
}
export async function hasPublishedJevbenchV1825Release(root=process.cwd(),log=console.error){try{return Boolean(await readJevbenchV1825ForBoard(root));}catch{log('JevBench v1.8.25 navigation omitted: publication validation failed');return false;}}
export const V1825_BREAKDOWN_NOTE='Breakdown values are shown for cells with at least 30 scored items; more items are being added.';
// Display adapter only: frozen category artifacts and all score/rank fields stay untouched.
export function v1825CategoryDisplay(categories){
 const systems=Object.fromEntries(Object.entries(categories.systems).map(([k,r])=>[k,{...r,...Object.fromEntries(['topics','usecases','languages'].filter(d=>r[d]).map(d=>[d,Object.fromEntries(Object.entries(r[d]).filter(([,c])=>c.n>=30 && (c.coverage_n??c.n)>=30))]))}]));
 return withRowPoolCategoryRows({...categories,systems:{},min_n:30,display_min_n:30,rules:[...(categories.rules??[]),V1825_BREAKDOWN_NOTE]},systems,apiFullAddendumCategoryBounds(categories)??{});
}
// Project legacy row breakdowns at the same display floor; never mutate the frozen results.
const dropSmallRowBreakdowns=(value,inBreakdowns=false)=>{
 if(!value||typeof value!=='object')return value;
 if(Array.isArray(value))return value.map(v=>dropSmallRowBreakdowns(v,inBreakdowns));
 return Object.fromEntries(Object.entries(value).filter(([k,v])=>!(inBreakdowns&&v&&typeof v==='object'&&Number.isInteger(v.n)&&v.n<30)).map(([k,v])=>[k,dropSmallRowBreakdowns(v,inBreakdowns||k==='breakdowns')]));
};
export function v1825BoardInput(release,chain){
 const bounds={...apiFullAddendumCategoryBounds(chain?.categories),...structuredClone(V1825_NEW_ROW_BOUNDS)};
 const categories=withRowPoolCategoryRows({...release.categories,systems:{}},release.categories.systems,bounds);
 return {artifact:{...release.artifact,systems:release.artifact.systems.map(s=>dropSmallRowBreakdowns(s))},categories:v1825CategoryDisplay(categories)};
}
export function withV1825Addendum(chain,release){
 const update=a=>({...a,systems:release.artifact.systems.map(s=>dropSmallRowBreakdowns(s)),board:release.artifact.board,n_ranked:release.artifact.n_ranked,roster_count:release.artifact.roster_count,not_measured:release.artifact.not_measured,measurement_notes:release.artifact.measurement_notes,restated_by:'v1.8.25',v1825_sha256:release.sha256});
 const {categories}=v1825BoardInput(release,chain);
 const adapted=withRowPoolCategoryRows({...categories,revision:chain.published.revision,restated_by:'v1.8.25',systems:{}},categories.systems,apiFullAddendumCategoryBounds(categories));
 return {...chain,published:update(chain.published),merged:update(chain.merged),categories:adapted,publishedCarry:release.carry};
}
