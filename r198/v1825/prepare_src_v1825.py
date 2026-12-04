"""One-off intake for v1.8.25: copies the five pinned d1203 scorer rows (paid fast-lane orders, v1.8 method) into src/.
Reads only aggregate artifacts from the job folder (no sealed raw, no sealed release dir). Asserts every full sha256 first.
Public-file rule (Reserve, d1203 cost strings): nothing written here carries token totals, per-M rates or class throughput.
The scorer's cost.basis (stale list-price text) and cost.common_basis are dropped; the build writes the public basis fresh.
7aa24bfa: public cost null (row rule apus-sizeclass-cost-basis), so its src row carries no cost figure, cost axis or
cost-dependent composite; the private figures are checked here against the pinned file and never written."""
import pathlib,json,hashlib,copy,re,importlib.util,sys
J=pathlib.Path(__file__).resolve().parent;JOB=pathlib.Path('/home/flori/jobs/jevbench-add-requests-20260919');IN=JOB/'r259-1204/inputs'
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest();L=lambda p:json.loads(pathlib.Path(p).read_text())
put=lambda p,v:pathlib.Path(p).write_text(json.dumps(v,indent=1,sort_keys=True,ensure_ascii=False)+'\n')
G_MED=40.185227417569216
# order -> public key, scorer key, per-system file, pinned sha256 (r259-1204/inputs/SHA256SUMS), brief figures
ROWS={
 'cue-reflex-4b-v0.3':{'order':'629003c5','src_key':'cuereflex_e4b_v03','file':'cuereflex_e4b_v03.json','results':'ca3d3cf27486699316b891f2b982e921616f615e0bc59f70120e1f1a6344bba8','system':'7b31e707187274e787c9e452d23b07b612326d61c8e3ed531fde8ba6a3536ecf','registry':'5422a34bfdbbd01913d9e4e13e8e28341d0258d037306e0550c7336b52543362','A':'28.00','usd4':'0.0057','over':0,'ok':1497,'cls':('small','gemma',4),'peer':'cue-reflex-4b-v0.2','list_ref':'google/gemma-4-E4B-it at DeepInfra'},
 'apus-reflex-v2.3':{'order':'facfafe3','src_key':'apus-reflex-v2.3','file':'apus-reflex-v2.3.json','results':'13e0602a1b3a0a84668522438115b8d3a1ad0dd7895bfeefbd4a379043e090f5','system':'dc16517f036fd14617489442661fa2f7524eb280bb3fa43a4654c224363d2e19','registry':'532dbbed2fe9448ebbd8808d4863bc0bdedb6192e4089e952e718bddc21c1c17','A':'57.07','usd4':'0.0595','over':3,'ok':1500,'cls':('dense','gemma',31),'peer':'aleria-judge-1.1.1','list_ref':'google/gemma-4-31b-it at OpenRouter'},
 'starlord-4b-v2.3-preview':{'order':'f7301f80','src_key':'starlord-4b-v2.3-preview','file':'starlord-4b-v2.3-preview.json','results':'e1bffeac20ca0e21073ca5d358317308e4d1b0dffea1f24a4fe3a62db00fe7a0','system':'c4ec1367f49a719a1f97f46468bd58d390bed2103ca1d0aee6cd44a615da0f27','registry':'bffa38c2d678b4a5a0880bbd95e59c1368d76feff3979e2a5b6f6ca5c24e46db','A':'64.38','usd4':'0.0093','over':3,'ok':1500,'cls':('small','qwen',4),'peer':'starlord-4b-v2.2-preview','list_ref':'Qwen/Qwen3.5-4B at DeepInfra'},
 'vlx-decide-1.0-27b':{'order':'9dcbe84d','src_key':'vlx-decide-1.0-27b','file':'vlx-decide-1.0-27b.json','results':'1e01b536e80b2a3b0a47fadab54ca8590564484c71a86dff08d538b823c7ef82','system':'c5501274f046134a8d02302f878fcfdef4816ab852ce59f11d56143975d59725','registry':'444c7f88655c6d905f7c702c62814ce4a1c532eecbb4a2feda8a2d510ff9729f','A':'62.35','usd4':'0.0485','over':3,'ok':1500,'cls':('dense','qwen',27),'peer':'autojev-27b','list_ref':'qwen/qwen3.5-27b at OpenRouter'},
 'apus-reflex2-2-d1203':{'order':'7aa24bfa','src_key':'apus-reflex2-2','file':'apus-reflex2-2.json','results':'2a3bea047507333a0c25e170a4de7f63a4bfd6330a25927e2ae81430a681c56e','system':'f8640f94c937f3cb3129ade953409eea5246844a9fa1e2e31c47478608fc0b7f','registry':'7f9d649a4498bda8b1656c55abc3f2a44ff7ed0a350eecb0d11aae7e082a38af','A':None,'usd4':None,'over':0,'ok':1500,'cls':None,'peer':'vlx-decide-1.0-27b','list_ref':None},
}
# v1.8.0 GPU-time rule: USD 1.5235/hour, 70 % load, architecture-class throughput. No rate or throughput literal lives in this
# public file: the GPU rate is read from the private order registry and the class throughput from the already published
# cost basis of a v1.8.24 row of the same class ('peer'); both are only compared here, never written.
PUB={r['key']:r for r in L(J.parents[1]/'data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.24-results.json')['systems']}
def class_throughput(peer,cls):
 m=re.search(r'Architecture: (\w+) (\w+), ([0-9.]+)B active parameters; throughput ([0-9.]+) tokens/s',PUB[peer]['cost']['basis'])
 assert m and (m.group(1),m.group(2),float(m.group(3)))==(cls[0],cls[1],float(cls[2])),peer;return float(m.group(4))
def list_input_rate(reg):
 m=re.search(r'USD ([0-9.]+)/M input',reg['cost_basis']);assert m;return float(m.group(1))
H=JOB/'r230i/frozen/score_v15.py';assert sha(H)=='0931e05c6410b1b971201834397cb609cdb25f942723c50375632952f6dcc447'
sp=importlib.util.spec_from_file_location('frozen_composite',H);S15=importlib.util.module_from_spec(sp);sys.modules['frozen_composite']=S15;sp.loader.exec_module(S15)
# Category cells: the frozen categories rule (build_categories_v16.py sha 40eb50f3, MIN_N 15, competence rounded to 2 dp) applied to the
# scorer row's own breakdowns. Every language and use-case key of the row is a key of its own draw, so no gold read is needed.
MIN_N=15
assert sorted(ROWS)==sorted(set(ROWS)) and len(ROWS)==5
sums={l.split()[1]:l.split()[0] for l in (IN/'SHA256SUMS').read_text().splitlines() if l.strip()}
scored={};usage={};cells={};pins={}
for k,c in ROWS.items():
 d=IN/c['order']
 for name,pin in [('jevbench-v1.6.0-results.json',c['results']),(c['file'],c['system']),('REGISTRY.json',c['registry'])]:
  assert sha(d/name)==pin==sums[f"{c['order']}/{name}"],f'{k}: {name} sha256'
  pins[f"r259-1204/inputs/{c['order']}/{name}"]=pin
 res=L(d/'jevbench-v1.6.0-results.json');reg=L(d/'REGISTRY.json');assert list(reg)==[c['src_key']];reg=reg[c['src_key']]
 assert len(res['systems'])==1;row=res['systems'][0];assert row==L(d/c['file']) and row['key']==c['src_key'],k
 assert res['G_med']==G_MED and res['G_med_flag_gt10'] is True and row['v16']['g_med_used']==G_MED,k+' G_med'
 assert row['v16']['equated'] is None and row['v16']['equating_offset'] is None and row['v16']['lane']=='selfhosted' and row['v16']['n_items']==1500,k
 # 7aa24bfa: no private figure is written into this public file; the pinned results sha256 binds its input (custody #120367).
 assert (c['A'] is None or f"{row['jevbench_score']:.2f}"==c['A']) and row['jevbench_score']==row['scores']['A'],k+' composite A'
 dl=row['decision_limit'];assert dl['limit_s']==10.0 and dl['treatment']=='share' and dl['speed_n']==1500 and dl['n_over_limit']==c['over']==dl['n_over_limit_answered_ok'],k+' >10 s'
 st=row['status'];assert st=={'answered_ok':c['ok'],'missing':0,'rows':1500,'status':'complete'},k+' status'
 assert row['speed']['adjustment']=='x2 + 0.15 s (assumption, not measured)' and row['api_flag'] is False and row['endpoint_kind']=='gpu',k
 assert row['ranked'] is False and row['rank'] is None and row['addendum'] is None,k
 # Cost: usd_per_1000 is the GPU-time leg over all 1,500 items (registry rate = USD 1.5235/h / (class throughput x 3600 x 0.7) per M).
 gpu_rate=reg['price_in_per_m'];usd=row['cost']['usd_per_1000'];assert reg['price_out_per_m']==gpu_rate and usd==row['cost']['common_basis']['usd_per_1000_all_items']
 tok=usd*1500/1000*1e6/gpu_rate;assert abs(tok-round(tok))<1e-3,k+' integer usage at the GPU rate'
 assert S15.cost_score(usd)==row['axes']['cost'],k+' frozen cost axis'
 assert gpu_rate<list_input_rate(reg),k+' GPU-time leg below the list-price leg (GPU rate applies to input and output alike; list output rate >= list input rate > GPU rate)'
 assert row['cost']['common_basis']['n_items']==1500
 src=copy.deepcopy(row);src['key']=k;src['status']={'status':'complete'}
 # d1203 small breakdown cells (n < 30) are withheld from every public copy, src included (custody #118203/#120362).
 MINS=L(J/'inputs/BREAKDOWN-POLICY.json')['stored_row_min_n'];sbd=src['v16']['breakdowns']
 for dim in list(sbd):sbd[dim]={x:v for x,v in sbd[dim].items() if int(v['n'])>=MINS}
 if c['cls'] is not None:
  thr=class_throughput(c['peer'],c['cls']);assert abs(1.5235e6/(thr*3600*0.7)/gpu_rate-1)<1e-9,k+' class throughput'
  assert f'{usd:.4f}'==c['usd4'],k+' USD/1k'
  src['cost']={'kind':'estimate','usage_estimated_rows':row['cost']['usage_estimated_rows'],'usd_per_1000':usd}
  usage[k]={'binding':'gpu','cost_all':usd,'usd_per_1000_4dp':c['usd4'],'architecture_class':f"{c['cls'][0]} {c['cls'][1]}, {c['cls'][2]}B active",'list_reference':c['list_ref'],
   'gpu_below_list':True,'n_items':1500,'usage_estimated_rows':row['cost']['usage_estimated_rows'],'rule':'v1.8.0 min(list, GPU-time) over all 1,500 items of the draw; GPU-time leg: RTX PRO 6000, USD 1.5235/hour, 70% load, architecture-class throughput',
   'scorer_cost_kind':row['cost']['kind']}
 else:
  # Public cost null: drop the cost figure, the cost axis and everything the frozen formula derives from it.
  assert reg.get('public_cost',0) is None and reg['public_cost_rule'].startswith('apus-sizeclass-cost-basis')
  src['cost']={'kind':'unpriced','usage_estimated_rows':0,'usd_per_1000':None}
  src['axes']=dict(row['axes'],cost=None)
  OPT=res['options'];AX=('intelligence','calibration','speed','cost')
  src['scores']={o:S15.composite(src['axes'],{a:v['weights'][a]/100 for a in AX},float(v['intelligence_floor'])) for o,v in OPT.items()}
  src['views']={n:S15.composite(src['axes'],dict(zip(AX,w)),50.0) for n,w in S15.SORT_VIEWS.items()}
  assert all(v is None for v in src['scores'].values()) and [n for n,v in src['views'].items() if v is not None]==['Intelligence only']
  src['jevbench_score']=None;src['composite_ci95']={'A':None,'B':None,'C':None}
  assert sorted(src['v16']['ci95']['composite'])==['A','B','C'];src['v16']['ci95']['composite']={'A':None,'B':None,'C':None}
  usage[k]={'binding':None,'cost_all':None,'public_cost':None,'rule':'public cost null: no public tariff or per-1,000-decision price (apus-sizeclass-cost-basis); the private result carries a labelled base-model estimate','n_items':1500}
 scored[k]={'v17-share':src,'pins':{'results':c['results'],'system':c['system'],'registry':c['registry']},'order':c['order']}
 b=row['v16']['breakdowns'];cells[k]={dim:{x:{'n':int(v['n']),'competence':round(float(v['score']),2)} for x,v in (b.get(src_dim) or {}).items() if v.get('score') is not None and int(v['n'])>=MIN_N} for dim,src_dim in [('usecases','usecase'),('languages','lang')]}
# Nothing written below may carry token totals, per-M rates or class throughput (Reserve, d1203 cost strings).
for name,v in [('scored',scored),('usage',usage),('cells',cells)]:
 text=json.dumps(v)
 assert not re.search(r'tokens|/M\b|tok/s|per million|throughput\s*[0-9]',text,re.I),name
 for c in ROWS.values():
  rate=L(IN/c['order']/'REGISTRY.json')[c['src_key']]['price_in_per_m'];assert repr(rate) not in text and f'{rate:.6f}' not in text,name
put(J/'src/scored.json',scored);put(J/'src/usage.json',usage);put(J/'src/cells.json',cells);put(J/'src/new-keys.json',sorted(ROWS))
put(J/'inputs/SOURCE-PINS.json',{**pins,'r230i/frozen/score_v15.py':sha(H)})
print('src written;',{k:(u['cost_all'] and round(u['cost_all'],4)) for k,u in usage.items()})
