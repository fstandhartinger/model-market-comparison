#!/usr/bin/env python3
"""Trusted adapter for frozen official scorers. Run only in the host's offline sandbox.

Inputs are raw predictions, source-reviewed system metadata, and repository-pinned reference
files. No evaluator aggregate, RESULT.json, arbitrary Python or requested reference path enters.
"""
from __future__ import annotations
import ast
import importlib.util
import json
import math
import random
import statistics
import sys
from pathlib import Path


def jsonl(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines() if line.strip()]


def jevbench(meta, raw, refs):
    baseline = json.loads((refs / 'baseline.json').read_text())
    if baseline.get('method') == 'jevbench-v16':
        return jevbench_v16(meta, raw, refs, baseline)
    spec = importlib.util.spec_from_file_location('frozen_scorer', refs / 'scorer.py')
    s = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = s
    spec.loader.exec_module(s)
    base = json.loads((refs / 'baseline.json').read_text())
    if base['headline_option'] != 'A' or base['B'] != 2000 or base['bootstrap_seed'] != 15:
        raise ValueError('invalid frozen baseline')
    gold = s.load_gold(refs / 'gold.jsonl')
    rows = jsonl(raw)
    if len(rows) != len(gold) or {r.get('task_id') or r.get('id') for r in rows} != set(gold):
        raise ValueError('raw prediction coverage differs from the official reference')
    system = s.build_system(meta['system_key'], meta['system'], gold, rows)
    sys.modules['score_v15'] = s
    headline_spec = importlib.util.spec_from_file_location('headline', refs / 'headline.py')
    headline = importlib.util.module_from_spec(headline_spec)
    headline_spec.loader.exec_module(headline)
    row = headline.system_row(system, base['G_med'])
    reps = headline.bootstrap([system], {system.key}, gold, B=2000, seed=15,
                              g_med_fixed=base['G_med'])['scores'][system.key]
    row['composite_ci95'] = {o: [s.percentile(sorted(reps[o]), .025), s.percentile(sorted(reps[o]), .975)] for o in reps}
    comp, intel, cal = row['comp'], row['intel'], row['cal']
    aggregate = {key: row[key] for key in ('axes', 'scores', 'views', 'composite_ci95')}
    aggregate.update(
        full_coverage=s.full_coverage(meta['system']), support=meta['system']['support'],
        planned_weight_denominator=comp['planned_weight'],
        status={'status': 'complete', 'rows': len(rows), 'missing': 0,
                'answered_ok': sum(bool(r.get('ok', True)) and not r.get('error') for r in rows)},
        intelligence={**{key: comp[key] for key in ('I_open','I_sealed','base','gap')},
                      **{key: intel[key] for key in ('excess','penalty')},
                      'per_type_split': {'|'.join(key): val for key,val in comp['per'].items()}},
        calibration={'score': cal['C'], 'parts': cal['parts']},
        validity={typ: {'n': sum(g.type == typ for g, _ in system.scored),
                        'invalid_rate': sum(not item['valid'] for g,item in system.scored if g.type == typ)
                                        / max(1, sum(g.type == typ for g,_ in system.scored))}
                  for typ in ('choice','noul','score')},
        speed={'p50_s_raw': row['p50'], 'p95_s_raw': row['p95'], 'p50_s_adjusted': row['p50_adj'],
               'p95_s_adjusted': row['p95_adj'], 'n': len(system.latencies),
               'adjustment': 'none (production API)' if meta['system']['endpoint_kind']=='api'
                             else 'x2 + 0.15 s (assumption, not measured)'},
        cost={'kind': meta['system'].get('price_kind', 'estimate'), 'usd_per_1000': system.usd_per_1000,
              'basis': meta['system'].get('cost_basis', 'reviewed measurement metadata')})
    return {'system_key': meta['system_key'], 'score': row['scores']['A'], 'aggregate': aggregate}


def nonnegative_number(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def publication_cost(system, rows, excluded, refs, work):
    """Price both legs over the same reviewed work, including failed decisions."""
    constant = work['throughput_constant']
    if constant not in {'C_dense_gemma', 'C_dense_qwen', 'C_small', 'C_moe', 'C_moe_gemma', 'C_small_gemma'}:
        raise ValueError('unknown publication architecture')
    active_b = work['active_parameters_b']
    rates = [system['price_in_per_m'], system['price_out_per_m']]
    if not nonnegative_number(active_b) or active_b == 0 or not all(map(nonnegative_number, rates)):
        raise ValueError('invalid publication architecture size or list rates')

    table = json.loads((refs / 'reference-params.json').read_text())
    scenario = table['scenarios']['c']
    throughput = min(table['tok_s_max'], table[constant] / active_b)
    common = [row for row in rows if (row.get('task_id') or row.get('id')) not in excluded]
    usage = [row['usage'] for row in common]
    columns = [[item.get(name) for item in usage] for name in ('input_tokens', 'output_tokens')]
    if not all(nonnegative_number(value) for column in columns for value in column):
        raise ValueError('missing token usage on the common publication cost basis')
    totals = [sum(column) for column in columns]
    list_cost = sum(tokens * rate for tokens, rate in zip(totals, rates)) / (1000 * len(common))

    basis = work['basis']
    if basis == 'input_output_tokens':
        gpu_tokens = sum(totals)
    elif basis == 'measured_work_tokens':
        measured = [item.get('gpu_work_tokens') for item in usage]
        if not all(map(nonnegative_number, measured)):
            raise ValueError('missing measured GPU work on the common publication cost basis')
        gpu_tokens = sum(measured)
    else:
        raise ValueError('invalid publication work basis')
    gpu_cost = 1000 * gpu_tokens * scenario['usd_h'] / (3600 * scenario['load'] * throughput * len(common))
    return {'list_usd_per_1000': list_cost, 'gpu_time_usd_per_1000': gpu_cost,
            'usd_per_1000': min(list_cost, gpu_cost), 'common_basis': {'rule': 'common', 'n_items': len(common)},
            'gpu_work_basis': basis}


def jevbench_v16(meta, raw, refs, baseline):
    """One native entrant scored against the independently accepted cohort reference."""
    import os
    if baseline.get('protocol') != 'jevbench::v1.6' or baseline.get('noul_method') != 'O1S' \
            or baseline.get('count') != 1500 or baseline.get('B') != 1000 \
            or baseline.get('bootstrap_seed') != 16:
        raise ValueError('invalid v16 baseline')
    gm = baseline.get('G_med')
    if baseline.get('phase') != 'completed_cohort' or isinstance(gm, bool) \
            or not isinstance(gm, (int, float)) or not math.isfinite(gm):
        raise ValueError('completed independently accepted v16 cohort baseline required')
    # These exact dependencies are host-pinned and mounted by the offline scorer.
    sys.path.insert(0, str(refs))
    os.environ['JEV_NOUL_METHOD'] = 'O1S'
    import score_v16 as v
    gold = v.load_gold(refs / 'gold.jsonl')
    rows = jsonl(raw)
    ids = [r.get('task_id') or r.get('id') for r in rows]
    if len(gold) != 1500 or len(rows) != 1500 or len(set(ids)) != 1500 or set(ids) != set(gold):
        raise ValueError('raw coverage differs from v16 reference')
    if sum(g.split == 'sealed' for g in gold.values()) != 1200 \
            or sum(g.split == 'open' for g in gold.values()) != 300:
        raise ValueError('invalid v16 split counts')
    cost = json.loads((refs / 'cost-basis.json').read_text())
    excluded = cost.get('exclude_opaque_ids')
    if not isinstance(excluded, list) or len(set(excluded)) != len(excluded) \
            or set(excluded) - set(gold) or len(excluded) >= len(gold):
        raise ValueError('invalid v16 common cost basis')
    system = dict(meta['system'])
    if system.get('endpoint_kind') != 'gpu':
        raise ValueError('v16 fast lane supports controlled native pods only')
    system['lane'] = 'selfhosted'
    # Reject the official scorer's historical missing-usage fallback on this route.
    for row in rows:
        if row.get('ok', True) and not row.get('error'):
            for name in ('input_tokens', 'output_tokens'):
                value = (row.get('usage') or {}).get(name)
                if isinstance(value, bool) or not isinstance(value, (int, float)) \
                        or not math.isfinite(value) or value < 0:
                    raise ValueError('missing valid native token usage')
    v.COST_BASIS = {'exclude': set(excluded), 'rule': cost.get('rule'),
                    'reference': cost.get('reference')}
    scorer = v
    published_cost = None
    if (refs / 'score_v17.py').is_file():
        if not all(nonnegative_number(row.get('latency_s')) for row in rows):
            raise ValueError('publication scoring requires every raw request time')
        published_cost = publication_cost(system, rows, set(excluded), refs, meta['publication_work'])
        system['usd_per_1000_override'] = published_cost['usd_per_1000']
        system['cost_basis'] = 'minimum of list price and GPU time on common rows'
        os.environ['JEV_HARNESS'] = str(refs)
        import score_v17
        score_v17.CONFIG.update(limit=10, treatment='share')
        scorer = score_v17
    key = meta['system_key']
    result = scorer.score_release(gold, {key: system}, {key: rows}, B=1000, seed=16,
                             workers=1, g_med_fixed=gm)
    row = result['systems'][0]
    if published_cost is not None:
        row['cost'].update(published_cost)
    if row['status']['status'] != 'complete' or not row['full_coverage'] \
            or row['cost'].get('common_basis') is None:
        raise ValueError('incomplete native v16 result')
    return {'system_key': key, 'score': row['scores']['A'], 'aggregate': row}


def imagejevbench(meta, raw, refs):
    # Only the frozen scorer's function definitions are needed; skip its historical global
    # roster/file loading and CLI. Function bodies remain byte-for-byte the pinned official code.
    tree = ast.parse((refs / 'scorer.py').read_text())
    tree.body = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name != 'main']
    ns = {'math': math, 'median': statistics.median, 'OLD_CHECK': False, 'W_PUB': .35,
          'W_SEA': .65, 'GAP_ALLOW': 15., 'MATCH_MIN': 10, 'rj': jsonl}
    inputs = {}
    for name in ('old-public-inputs.jsonl', 'old-sealed-inputs.jsonl', 'fresh-inputs.jsonl'):
        inputs.update({row['token']: row for row in jsonl(refs / name)})
    parts = {'public': jsonl(refs / 'public-map.jsonl'), 'sealed': jsonl(refs / 'sealed-map.jsonl')}
    tokens = {row['token'] for rows in parts.values() for row in rows}
    if len(parts['public']) != 228 or len(parts['sealed']) != 456 or len(tokens) != 684:
        raise ValueError('invalid frozen image reference')
    manifest = {r['token']: r for r in jsonl(refs / 'manifest.jsonl')}
    ns.update(inputs={t: inputs[t] for t in tokens}, parts=parts, manifest=manifest,
              pred_files={meta['system_key']: [raw]},
              fam_of=lambda tok: manifest[tok]['dataset'] if manifest[tok]['track'] == 'core' else 'Everyday photo')
    exec(compile(tree, 'pinned-image-scorer', 'exec'), ns)
    data = ns['load_system'](meta['system_key'])
    tracks = {group: ns['score_group'](meta['system'], data, group)
              for group in ('all', 'core', 'everyday_photo')}
    return {'system_key': meta['system_key'], 'score': tracks['all']['composite']['score'],
            'aggregate': {'tracks': tracks}}


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ('jevbench', 'imagejevbench'):
        raise ValueError('unsupported benchmark')
    meta = json.loads(Path('/input/meta.json').read_text())
    result = globals()[sys.argv[1]](meta, Path('/input/raw.jsonl'), Path('/refs'))
    print(json.dumps(result, sort_keys=True, allow_nan=False))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # Never include sealed input values or private metadata in a traceback.
        print('official scorer rejected its inputs', file=sys.stderr)
        raise SystemExit(1) from None
