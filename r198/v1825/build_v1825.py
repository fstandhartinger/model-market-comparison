"""Deterministic five-row addition (self-hosted, paid fast-lane, first rows on the 3 Dec 2026 draw) from pinned aggregate scoring,
plus the enumerated not-ranked text of the 16 rows on the 22 Nov draw. No sealed reads or publication.
All five rows are unranked; four carry a GPU-time cost estimate, 7aa24bfa (apus-reflex2-2-d1203) carries no public cost."""
import pathlib,json,copy,hashlib,shutil,re,subprocess,importlib.util,sys
J=pathlib.Path(__file__).resolve().parent;W=J.parents[1];D=W/'data/raw/benchmarks/jevbench/v1.8';REV='v1.8.25';PREV='v1.8.24';NEW_DRAW='v1.6-regular-20261203'
L=lambda p:json.loads(pathlib.Path(p).read_text());sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest();cp=copy.deepcopy
def put(p,v):
 p=pathlib.Path(p);tmp=p.with_name(p.name+'.v1825-tmp');tmp.write_text(json.dumps(v,indent=1,sort_keys=True,ensure_ascii=False)+'\n');tmp.replace(p)
TEXT=L(J/'inputs/NOT-RANKED-TEXT.json');NOTE=TEXT['NOTE'];G_DISC=TEXT['G_MED_DISCLOSURE']
assert NOTE=='Measured on the 3 Dec 2026 draw, which is not equated to the reference scale. Shown unranked.'
assert G_DISC=='Cohort gap measured on a four-anchor field. The scores are specific to this draw and not 1:1 comparable with d1027 rows.'
assert TEXT['D1122_AFTER']=='Measured on the 22 Nov 2026 draw, which is not equated to the reference scale; no anchor runs are planned for that draw. Shown unranked.'
G_MED=40.185227417569216
OVER='3 of 1,500 decisions exceeded the 10 s limit and count as wrong answers with zero calibration; all 1,500 stay in the denominator; all 1,500 requests returned valid answers.'
REFUSED='3 of 1,500 requests were refused by the server (HTTP 422); they are scored as wrong, and all 1,500 items stay in the score.'
NULL_COST='Not priced: no public tariff and no public parameter count, so there is no cost axis, composite score or rank.'
NULL_KEY='apus-reflex2-2-d1203'
entries=L(J/'inputs/ENTRIES.json');usage=L(J/'src/usage.json');scored=L(J/'src/scored.json');cells=L(J/'src/cells.json');old={n:L(D/f'jevbench-{PREV}-{n}.json') for n in ['results','categories','proof','publication']}
keys=sorted(entries);assert keys==['apus-reflex-v2.3','apus-reflex2-2-d1203','cue-reflex-4b-v0.3','starlord-4b-v2.3-preview','vlx-decide-1.0-27b'] and keys==L(J/'src/new-keys.json')
assert NULL_KEY!='apus-reflex2-2'
HIST=L(J/'inputs/history.json')
# Literal, individually reviewed public fields; never map internal words into public prose.
public_rows=L(J/'inputs/PUBLIC-ROWS.json');pins=L(J/'inputs/ENTRY-PINS.json')
cleaned=L(J/'inputs/CLEANED-ROWS.json');exceptions=L(J/'inputs/TEXT-EXCEPTIONS.json');assert cleaned=={}
D1122=sorted(r['key'] for r in old['results']['systems'] if (r.get('draw') or {}).get('id')=='v1.6-regular-20261122')
# Enumerated text exceptions of the 16 d1122 rows: the not-ranked text (one per row) and every visible sentence that said anchor
# runs are pending (disclosure / notes / underlying / disclosures.<i>), each a literal span replacement from NOT-RANKED-TEXT.json.
REPL=TEXT['D1122_REPLACEMENTS'];D1122_PATH=re.compile(r'^(disclosure|notes|underlying|disclosures\.\d+)$')
assert len(D1122)==16 and sorted({e['key'] for e in exceptions})==D1122
nrb=[e for e in exceptions if e['path']=='not_ranked_because'];assert sorted(e['key'] for e in nrb)==D1122 and all(e['before']==TEXT['D1122_BEFORE'] and e['after']==TEXT['D1122_AFTER'] for e in nrb)
def getp(r,path):
 f,_,i=path.partition('.');return r[f][int(i)] if i else r[f]
def setp(r,path,v):
 f,_,i=path.partition('.')
 if i:r[f][int(i)]=v
 else:r[f]=v
oldby={r['key']:r for r in old['results']['systems']};seen=set()
for e in exceptions:
 if e['path']=='not_ranked_because':continue
 assert D1122_PATH.match(e['path']) and e['replacements'] and all(pair in REPL for pair in e['replacements']) and (e['key'],e['path']) not in seen;seen.add((e['key'],e['path']))
 a=e['before']
 for x,y in e['replacements']:assert a.count(x)==1;a=a.replace(x,y)
 assert a==e['after'] and getp(oldby[e['key']],e['path'])==e['before']
# Completeness: every string field of the 16 rows that carries a replaceable span is enumerated, and nothing else.
for k in D1122:
 r=oldby[k];paths=['disclosure','notes','underlying']+[f'disclosures.{i}' for i in range(len(r.get('disclosures') or []))]
 hits={p for p in paths if isinstance(r.get(p.split('.')[0]),(str,list)) and isinstance(getp(r,p),str) and any(x in getp(r,p) for x,_ in REPL)}
 assert hits=={p for (kk,p) in seen if kk==k},k
res=cp(old['results']);res['systems']=[cp(cleaned.get(r['key'],r)) for r in res['systems']]
exby={}
for e in exceptions:
 exby.setdefault(e['key'],{})[e['path']]=e
for r in res['systems']:
 for e in exby.get(r['key'],{}).values():
  assert r['ranked'] is False and getp(r,e['path'])==e['before'] and hashlib.sha256(e['before'].encode()).hexdigest()==e['before_sha256'] and hashlib.sha256(e['after'].encode()).hexdigest()==e['after_sha256'];setp(r,e['path'],e['after'])
# After the exceptions no human-readable field of the 16 rows says anchor runs are pending (the draw.status enum is unchanged).
def strings(x,p=''):
 if isinstance(x,str):yield p,x
 elif isinstance(x,dict):
  for kk,v in x.items():yield from strings(v,p+'.'+kk if p else kk)
 elif isinstance(x,list):
  for i,v in enumerate(x):yield from strings(v,f'{p}.{i}')
for r in res['systems']:
 if r['key'] in D1122:
  assert r['draw']['status']=='anchor-runs-pending'
  bad=[p for p,v in strings(r) if p!='draw.status' and re.search(r'anchor[- ]runs?\b[^.]*pending|pending|not yet equated|until then',v,re.I)];assert not bad,(r['key'],bad)
  assert all(v.count(TEXT['D1122_AFTER'])<=1 for _,v in strings(r)),r['key']
cat=cp(old['categories']);new={};bounds={};proofrows={}
H=pathlib.Path('/home/flori/jobs/jevbench-add-requests-20260919/r230i/frozen')
assert sha(H/'score_v15.py')==old['proof']['scorers']['score_v15']
sp=importlib.util.spec_from_file_location('frozen_composite',H/'score_v15.py');S15=importlib.util.module_from_spec(sp);sys.modules['frozen_composite']=S15;sp.loader.exec_module(S15)
OPTIONS=old['results']['options']; AX=('intelligence','calibration','speed','cost')
def derived(axes):
    scores = {o: S15.composite(axes, {a: v['weights'][a] / 100 for a in AX}, float(v['intelligence_floor'])) for o, v in OPTIONS.items()}
    views = {n: S15.composite(axes, dict(zip(AX, w)), 50.0) for n, w in S15.SORT_VIEWS.items()}
    return scores, views, (None if axes['intelligence'] is None or axes['calibration'] is None else (axes['intelligence'] + axes['calibration']) / 2)
def close(a, b, tol): return (a is None and b is None) or (a is not None and b is not None and abs(a - b) < tol)
def check_unequated(row):
    # Offset 0: the frozen formula must reproduce the scorer's published numbers; the row stays exactly as scored.
    s0, v0, c0 = derived(row['axes'])
    assert all(close(s0[o], row['scores'][o], 1e-9) for o in OPTIONS) and close(c0, row['capability'], 1e-12) and close(row['jevbench_score'], row['scores']['A'], 1e-12), row['key']
    assert sorted(v0) == sorted(row['views']) and all(close(v0[n], row['views'][n], 1e-9) for n in row['views']), row['key']
baseby={r['key']:r for r in res['systems']}
drawtab=next(d for d in L(W/'data/jevbench-draw-equating.json')['draws'] if d['draw']==NEW_DRAW)
assert drawtab['status']=='anchor-runs-pending' and drawtab['offset']=={'I':0,'C':0} and drawtab['offset_ci95'] is None and drawtab['releases']==[REV] and drawtab['latest_release']==REV and drawtab['g_med']==G_MED and drawtab['g_med_flag_gt10'] is True and drawtab['joins_via']=='v1.7-addendum' and drawtab['g_med_note'].endswith(G_DISC)
d1122tab=next(d for d in L(W/'data/jevbench-draw-equating.json')['draws'] if d['draw']=='v1.6-regular-20261122');assert d1122tab['latest_release']=='v1.8.23'
# Cost strings (Reserve, d1203): the method in words only; no token totals, no per-M rate, no class throughput figure; USD/1k to 4 decimals.
def cost_basis(u,k):
 tail=' Usage was counted offline with the model tokenizer.' if u['usage_estimated_rows'] else ''
 return (f"GPU-time estimate (v1.8.0 method): one RTX PRO 6000 at USD 1.5235/hour and 70% average load, with the method's throughput for the architecture class ({u['architecture_class']}). "
         f"This is lower than the base-model list-price estimate ({u['list_reference']}), so the GPU-time estimate applies: USD {u['usd_per_1000_4dp']} per 1,000 decisions over all 1,500 items.{tail} Estimated, not a bill.")
def check_cost_text(text,u):
 assert not re.search(r'tokens|/M\b|tok/s|per million|throughput \d|input and|output',text,re.I),text
 rest=text.replace(u['architecture_class'],'').replace(u['list_reference'],'')
 assert sorted(set(re.findall(r'\d[\d,.]*\d|\d',rest)))==sorted({'1.8.0','6000','1.5235','70',u['usd_per_1000_4dp'],'1,000','1,500'}),rest
# 7aa24bfa: the private cost figures (read from the sha-pinned order file) must not appear anywhere in the public row.
def private_cost_figures(k):
 p=scored[k]['pins'];f=pathlib.Path('/home/flori/jobs/jevbench-add-requests-20260919/r259-1204/inputs')/scored[k]['order']/'jevbench-v1.6.0-results.json'
 assert sha(f)==p['results'];r=L(f)['systems'][0]
 vals=[r['cost']['usd_per_1000'],r['axes']['cost'],r['jevbench_score'],*r['scores'].values(),*[v for n,v in r['views'].items() if n!='Intelligence only'],*[x for v in r['composite_ci95'].values() for x in v]]
 return {repr(v) for v in vals}|{f"{r['cost']['usd_per_1000']:.4f}"}
for k in keys:
 en=entries[k]['entry'];u=usage[k];pr=public_rows[k];s=cp(scored[k]['v17-share'])
 assert s['key']==k and s['v16']['g_med_used']==G_MED==drawtab['g_med'] and s['v16']['equated'] is None and s['v16']['equating_offset'] is None
 assert all(f in s['decision_limit'] for f in ['n_over_limit','n_over_limit_answered_ok','speed_n','speed_basis'])
 # d1203 small family cells withheld from the stored public row (custody #118203/#120333): the display already hides n < 30.
 MIN_N=L(J/'inputs/BREAKDOWN-POLICY.json')['stored_row_min_n'];bd=s['v16']['breakdowns']
 assert sorted(bd)==['family','lang','type','usecase'] and all(c['n']>=MIN_N for d in ['lang','type','usecase'] for c in bd[d].values())
 bd['family']={f:c for f,c in bd['family'].items() if c['n']>=MIN_N}
 for f in ['display','author','repo','endpoint_condition','disclosure']:s[f]=pr[f]
 # No licence key where the order states none (precedent v1.8.24); none is asserted.
 if pr['licence'] is None:s.pop('licence',None)
 else:s['licence']=pr['licence']
 s['underlying']=pr['disclosure'];s['notes']=pr['notes'];s['disclosures']=pr['disclosures'];s['base_model']=en['base_model'];s['http_status']=pr['http_status']
 assert pr['disclosure']==' '.join(pr['disclosures']) and pr['disclosures'][-1]==G_DISC and pr['notes']==pr['disclosure']
 n_over=s['decision_limit']['n_over_limit'];refused=sum(v for c,v in pr['http_status'].items() if c!='200')
 assert sum(pr['http_status'].values())==1500 and (OVER in pr['disclosure'])==(n_over==3) and n_over in (0,3) and (REFUSED in pr['disclosure'])==(refused==3) and refused in (0,3)
 if refused:assert pr['http_status']=={'200':1497,'422':3} and not re.search(r'token|limit of|window|length|long|8,192|8192|truncat',pr['disclosure'].replace('10 s limit',''),re.I)
 s['model_pin']=pins[k]['model_pin'];s.update(method='v1.7',new_in=REV,measured_in=REV,last_measured_on=en['measured_on'],measurement_date_status='not-published',paid_fast_lane=en['paid_fast_lane'],ranked=False,rank=None,ranks={'A':None,'B':None,'C':None,'capability':None},listing='unranked',not_ranked_because=NOTE)
 s['G_med_flag_gt10']=True
 s['draw']={**{f:drawtab[f] for f in ['label','drawn_on','status','offset','offset_ci95']},'id':drawtab['draw'],'release':REV,'measured_on':s['last_measured_on'],'g_med':drawtab['g_med'],'g_med_flag_gt10':True,'g_med_note':drawtab['g_med_note'],'results_sha256':scored[k]['pins']['results']}
 if k==NULL_KEY:
  assert u['cost_all'] is None and s['cost']['usd_per_1000'] is None and s['axes']['cost'] is None and s['jevbench_score'] is None and NULL_COST in pr['disclosure']
  s['cost']={'basis':NULL_COST,'kind':'unpriced','usage_estimated_rows':0,'usd_per_1000':None}
  numbers=set(re.findall(r'-?\d+(?:\.\d+)?(?:e-?\d+)?',json.dumps(s)));assert not numbers&private_cost_figures(k),'private cost figure in public row'
 else:
  assert u['binding']=='gpu' and u['gpu_below_list'] is True and s['cost']['usd_per_1000']==u['cost_all'] and f"{u['cost_all']:.4f}"==u['usd_per_1000_4dp']
  assert S15.cost_score(u['cost_all'])==s['axes']['cost']
  s['cost']={'basis':cost_basis(u,k),'kind':'estimate','usage_estimated_rows':u['usage_estimated_rows'],'usd_per_1000':u['cost_all']}
  check_cost_text(s['cost']['basis'],u)
 check_unequated(s)
 assert s['speed']['adjustment']=='x2 + 0.15 s (assumption, not measured)' and s['api_flag'] is False and s['endpoint_kind']=='gpu' and s['v16']['lane']=='selfhosted'
 new[k]=s;cat['systems'][k]=cells[k];cat['lanes'][k]=en['lane'];bounds[k]={dim:{category:cell['n'] for category,cell in rows.items()} for dim,rows in cells[k].items()}
 proofrows[k]={'scored_input_sha256':scored[k]['pins']['results'],'system_row_sha256':scored[k]['pins']['system'],'registry_sha256':scored[k]['pins']['registry'],'model_pin':s['model_pin'],'axes':s['axes'],'composite_ci95':s['composite_ci95'],'decision_limit':s['decision_limit'],'http_status':s['http_status'],'treatment':'unranked','cost':u,'failure_treatment':'Failed, refused or over-limit requests count as wrong answers; all 1,500 items stay in the denominator.','code_commit':pins[k]['code_commit'],'g_med':G_MED,'g_med_flag_gt10':True}
assert not set(keys)&set(baseby)
res.update(revision=REV,label='JevBench v1.8.25: five unranked rows on the 3 Dec draw',systems=sorted(res['systems']+list(new.values()),key=lambda r:r['key']),roster_count=len(baseby)+len(keys),run_kind='same-draw-addendum',source_note=HIST,source_sha256=sha(J/'src/scored.json'))
res['measurement_notes']=old['results']['measurement_notes']+[HIST]
NEWDRAW_COST={'draw':NEW_DRAW,'n_items':1500,'rule':'every item of the draw counts; no common-basis exclusion (the common 1,489-item basis belongs to the 27 Oct draw)'}
res['addendum']={'predecessor':PREV,'new_keys':keys,'remeasured_keys':[],'repriced_keys':[],'link_fixed_keys':[],'text_fixed_keys':sorted(exby),'method_change':False,'new_draw':NEW_DRAW,'cost_basis':cp(old['results']['addendum']['cost_basis']),'new_draw_cost_basis':NEWDRAW_COST}
put(D/f'jevbench-{REV}-results.json',res)
cat.update(revision=REV,results_sha256=sha(D/f'jevbench-{REV}-results.json'),source_results_sha256=res['source_sha256']);put(D/f'jevbench-{REV}-categories.json',cat)
for n in ['carry','history','history-carry']:shutil.copyfile(D/f'jevbench-{PREV}-{n}.json',D/f'jevbench-{REV}-{n}.json')
proof={'schema_version':1,'revision':REV,'method':res['method'],'predecessor':{'revision':PREV,'publication_sha256':sha(D/f'jevbench-{PREV}-publication.json')},'carried_rows':len(baseby),'carried_rows_equal_except':exceptions,'exceptions':{'text_only_sha256':sha(J/'inputs/TEXT-EXCEPTIONS.json')},'text_fixed_rows':sorted(exby),'new_rows':proofrows,'remeasured_rows':{},'repriced_rows':{},'scorers':old['proof']['scorers'],'pricing_module_sha256':'16f71aec341fdc5d0ed8ccab1c166f93eb7a98f1fe7440c3c4548c035f3f8ab0','pricing_authority':'frozen market reference and v1.8 GPU-time min','cost_basis':cp(old['proof']['cost_basis']),'new_draw':{'draw':NEW_DRAW,'status':'anchor-runs-pending','offset':{'I':0,'C':0},'g_med_measured':G_MED,'g_med_flag_gt10':True,'g_med_source':drawtab['g_med_note'],'cost_basis':NEWDRAW_COST,'decision_limit':{'limit_s':10.0,'treatment':'share'}},'publication_approval':L(J/'inputs/APPROVAL.json'),'equating':cp(old['proof']['equating']),'source_inputs':{f:sha(J/f) for f in ['inputs/SOURCE-PINS.json','src/scored.json','src/usage.json','src/cells.json','inputs/ENTRIES.json','inputs/ENTRY-PINS.json','inputs/PUBLIC-ROWS.json','inputs/NOT-RANKED-TEXT.json','inputs/CLEANED-ROWS.json','inputs/TEXT-EXCEPTIONS.json','inputs/ARCHITECTURE.json','inputs/PROVENANCE.json','inputs/BREAKDOWN-POLICY.json']}}
tf=J/'receipts/topfive-diff.json'
if tf.exists():proof['topfive_diff_sha256']=sha(tf)
put(D/f'jevbench-{REV}-proof.json',proof)
pub=cp(old['publication']);pub.update(revision=REV,predecessor=proof['predecessor'],review={'engine':'PENDING','verdict':'PENDING','receipt_sha256':None});pub['files']={n:{'path':f'data/raw/benchmarks/jevbench/v1.8/jevbench-{REV}-{n}.json','sha256':sha(D/f'jevbench-{REV}-{n}.json')} for n in ['results','categories','carry','proof','history','history-carry']};put(D/f'jevbench-{REV}-publication.json',pub)
put(J/'receipts/COMPOSITE-MODULE.json',{'path':str(H/'score_v15.py'),'sha256':sha(H/'score_v15.py'),'note':'job-local byte-identical copy of the frozen module'});put(J/'receipts/NEW-ROWS.json',new);put(J/'receipts/BOUNDS.json',bounds)
# Every published string of the release: no token totals, per-M rates or throughput figures for the d1203 rows.
for k in keys:assert not re.search(r'tokens/s|tok/s|/M input|/M output|per million',json.dumps(new[k]),re.I),k
subprocess.run(['python3','-B',str(J/'make_lib_v1825.py')],check=True)
print('Built PENDING v1.8.25: five UNRANKED rows on the 3 Dec draw, 16 d1122 not-ranked texts and equating sentences;',len(baseby),'carried rows and all order lists unchanged')
