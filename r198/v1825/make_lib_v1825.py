import pathlib,json
J=pathlib.Path(__file__).resolve().parent;W=J.parents[1];D=W/'data/raw/benchmarks/jevbench/v1.8';L=lambda p:json.loads(p.read_text());pr=L(D/'jevbench-v1.8.25-proof.json');pub=L(D/'jevbench-v1.8.25-publication.json');T=L(J/'inputs/NOT-RANKED-TEXT.json')
s=(J/'lib-v1825.template.mjs').read_text()
for key,v in {'CELLS':L(J/'src/cells.json'),'SCOPE':L(J/'inputs/BREAKDOWN-POLICY.json'),'HASHES':{k:v['sha256'] for k,v in pub['files'].items()},'ROWS':L(J/'receipts/NEW-ROWS.json'),'BOUNDS':L(J/'receipts/BOUNDS.json'),'PROOF':pr,'TEXT_EXCEPTIONS':L(J/'inputs/TEXT-EXCEPTIONS.json'),'NOTE':T['NOTE'],'G_DISC':T['G_MED_DISCLOSURE'],'D1122_NOTE':T['D1122_AFTER'],'D1122_REPL':T['D1122_REPLACEMENTS']}.items():
 assert s.count('/*'+key+'*/')==1,key;s=s.replace('/*'+key+'*/',json.dumps(v,sort_keys=True,ensure_ascii=False))
target=W/'lib/jevbench-v1825-release.mjs';tmp=target.with_name(target.name+'.v1825-tmp');tmp.write_text(s);tmp.replace(target)
