"""Row-only approval shared by release-owner helpers; no fairness waiver for ranked changes."""
import json,copy,hashlib,re

def check_approval(W,proof):
 a=json.loads((W/'r198/v1825/inputs/APPROVAL.json').read_text())
 assert a['status'].startswith('GO ('), 'the release owner binds the GO text in inputs/APPROVAL.json and rebuilds before any flip'
 assert proof['publication_approval']==a and a['scope'].split(':')[0]=='row-only' and a['fairness_review_required'] is False
 D=W/'data/raw/benchmarks/jevbench/v1.8'
 old=json.loads((D/'jevbench-v1.8.24-results.json').read_text());new=json.loads((D/'jevbench-v1.8.25-results.json').read_text())
 keys=set(proof['new_rows']);assert len(keys)==5 and keys=={*json.loads((W/'r198/v1825/src/new-keys.json').read_text())}
 assert new['board']==old['board'] and new['n_ranked']==old['n_ranked']
 carried=copy.deepcopy([s for s in new['systems'] if s['key'] not in keys]);by={s['key']:s for s in carried}
 ex=json.loads((W/'r198/v1825/inputs/TEXT-EXCEPTIONS.json').read_text())
 d1122=sorted(k for k,s in by.items() if (s.get('draw') or {}).get('id')=='v1.6-regular-20261122');assert len(d1122)==16
 # The 16 enumerated 22 Nov not-ranked texts plus the enumerated equating sentences (fix round 1); nothing outside those 16 rows.
 assert sorted({e['key'] for e in ex})==d1122 and sorted(e['key'] for e in ex if e['path']=='not_ranked_because')==d1122, 'v1.8.25 permits only enumerated 22 Nov texts'
 assert all(re.fullmatch(r'not_ranked_because|disclosure|notes|underlying|disclosures\.\d+',e['path']) for e in ex) and len({(e['key'],e['path']) for e in ex})==len(ex)
 assert new['not_measured']==old['not_measured']
 def ref(r,path):
  f,_,i=path.partition('.');return (r[f],int(i)) if i else (r,f)
 for e in ex:
  o,k=ref(by[e['key']],e['path']);assert o[k]==e['after']
  for f in ['before','after']:assert hashlib.sha256(e[f].encode()).hexdigest()==e[f+'_sha256']
  o[k]=e['before']
 assert carried==old['systems']
 for s in new['systems']:
  if s['key'] in keys:assert s['ranked'] is False and s['rank'] is None
 return True
