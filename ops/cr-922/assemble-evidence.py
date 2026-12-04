"""Combine captures from their corresponding checkouts, preserving the baseline receipt."""
import collections
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
p = ROOT / 'ops/cr-922/evidence'
existing = json.loads((p / 'ranking-before-after.json').read_text()) if (p / 'ranking-before-after.json').exists() else {}
before_path = p / '.scratch/ranking-before.json'
after_path = p / '.scratch/ranking-after.json'
before = json.loads(before_path.read_text()) if before_path.exists() else existing['before']
after = json.loads(after_path.read_text()) if after_path.exists() else existing['after']
baseline_path = p / '.scratch/baseline-dataset.json'
baseline_bytes = baseline_path.read_bytes() if baseline_path.exists() else subprocess.check_output(['git', 'show', 'ed80c1d56:data/dataset.json'], cwd=ROOT)
candidate_bytes = (ROOT / 'data/dataset.json').read_bytes()
a = json.loads(baseline_bytes)
b = json.loads(candidate_bytes)
before['dataset_sha256'] = hashlib.sha256(baseline_bytes).hexdigest()
after['dataset_sha256'] = hashlib.sha256(candidate_bytes).hexdigest()
notes = [
    'Before is the retained dataset at ed80c1d56, generated 2026-12-01T01:10:55.828Z. After is the offline rebuild from byte-identical raw files.',
    'Catalog: 949 -> 968 rows (19 new efforts); no baseline model removed. Families remain 728. Offers 3023 -> 3159. Registry observations remain 20643; no baseline observation removed.',
    'Top 20 follows scripts/top5.mjs public default: family collapse, pricing scope, coverage, dominance projection and Benchmaxxing adjustment. Exact selected model IDs and own/attached coverage are included.',
    'Baseline capture used Node 24.22.0; final capture and required checks use production-major Node 20.20.2.',
    'Three preserved Composite regression assertions fail; these are candidate rankings, with no release approval implied.',
]
(p / 'ranking-before-after.json').write_text(json.dumps({'baseline_commit': 'ed80c1d56', 'before': before, 'after': after, 'notes': notes}, indent=2) + '\n')
lines = ['# CR-922 top-five diff (local candidate; release review pending)', '', '| Rank | Before (v1.4) | Score | After (v2.1) | Score |', '| --- | --- | ---: | --- | ---: |']
for i, (x, y) in enumerate(zip(before['top20'][:5], after['top20'][:5]), 1):
    lines.append(f"| {i} | {x['family_key']} | {x['composite']} | {y['family_key']} | {y['composite']} |")
lines += ['', 'Top-ten pairs within 0.1 (unrounded score):']
for label, phase in [('Before', before), ('After', after)]:
    lines += ['', f'{label}:']
    lines += [f"- {t['a']} / {t['b']}: {t['difference']:.10f}" for t in phase['top10_ties_within_0_1']] or ['- None.']
(p / 'top-five-diff.md').write_text('\n'.join(lines) + '\n')
(p / 'v2.1-join-counts.json').write_text(json.dumps({'before': before['observations'], 'after': after['observations']}, indent=2) + '\n')
am = {r['id']: r for r in a['models']}
bm = {r['id']: r for r in b['models']}
changed = []
fields = collections.Counter()
for identity in sorted(am.keys() & bm.keys()):
    keys = [k for k in sorted(am[identity].keys() | bm[identity].keys()) if am[identity].get(k) != bm[identity].get(k)]
    if keys:
        changed.append({'model_id': identity, 'changed_fields': keys})
        fields.update(keys)
ao = {r['id']: r for r in a['benchmark_results']['observations']}
bo = {r['id']: r for r in b['benchmark_results']['observations']}
brief = lambda r: {'id': r['id'], 'benchmark_id': r['benchmark_id'], 'model_id': r.get('subject', {}).get('model_id')}
diff = {'before_counts': a['counts'], 'after_counts': b['counts'], 'added_model_ids': sorted(bm.keys() - am.keys()), 'removed_model_ids': sorted(am.keys() - bm.keys()), 'existing_model_changed_field_counts': dict(fields), 'existing_model_changes': changed,
        'observations_added': [brief(bo[i]) for i in sorted(bo.keys() - ao.keys())], 'observations_removed': [brief(ao[i]) for i in sorted(ao.keys() - bo.keys())]}
assert not diff['removed_model_ids'], diff['removed_model_ids']
assert not diff['observations_removed'], diff['observations_removed']
assert len(diff['added_model_ids']) == 19
(p / 'rebuild-diff.json').write_text(json.dumps(diff, indent=2) + '\n')
print('\n'.join(lines[:10]))
print(f"Baseline models/observations preserved; {len(diff['added_model_ids'])} effort rows added.")
