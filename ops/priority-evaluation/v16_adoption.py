"""Host-selected generation adoption and offline scoring continuation."""
import hashlib
import json
from pathlib import Path
import shutil

import native_owner
import official_scoring_v16 as official_scoring
import v16_profiles


def selected(job, state):
    # Presence, even a malformed/rejected record, must never fall back to v1.5.
    if 'v16_profile_admission' not in state:
        return None
    return v16_profiles.accepted(job)


def raw_paths(admission):
    return {'jevbench': f"results/raw/{admission['generation']}/jevbench.jsonl"}


def baseline_complete(package):
    profile = package[2]['profiles']['jevbench']
    baseline = json.loads(Path(profile['files']['baseline.json']['path']).read_text())
    return baseline.get('phase') == 'completed_cohort'


def host_measurement(job, package):
    """Verify the original host receipt and raw bytes without modifying them."""
    if native_owner.is_strands_e2b_order(Path(job).name):
        raise ValueError("separate_native_measurement_wrapper_required")
    admission, measured, _ = package
    root = v16_profiles.STATE_ROOT / 'measurements' / Path(job).name / admission['generation'] / 'jevbench'
    receipt_path = root / 'receipt.json'
    receipt_sha = v16_profiles._sha(receipt_path)
    receipt_bytes = receipt_path.read_bytes()
    if hashlib.sha256(receipt_bytes).hexdigest() != receipt_sha:
        raise ValueError('v16 host receipt changed while reading')
    receipt = json.loads(receipt_bytes)
    raw = root / 'raw.jsonl'
    if receipt.get('pins') != measured or receipt.get('rows') != 1500 \
            or receipt.get('raw_sha256') != v16_profiles._sha(raw):
        raise ValueError('v16 adoption requires the exact host generation receipt')
    return receipt, raw, receipt_sha


def adopt_raw(job, package):
    """Copy only the authenticated receipt into an immutable generation namespace."""
    admission = package[0]
    receipt, raw, _ = host_measurement(job, package)
    target = Path(job) / raw_paths(admission)['jevbench']
    for parent in (target, *target.parents):
        if parent.is_symlink():
            raise ValueError('v16 generation raw path is unsafe')
        if parent == Path(job):
            break
    if target.exists() and v16_profiles._sha(target) != receipt['raw_sha256']:
        raise ValueError('v16 generation raw copy changed')
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not target.exists():
        shutil.copyfile(raw, target)
    return receipt, raw


def binding_sha256(binding):
    return hashlib.sha256(json.dumps(binding, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def scoring_reference(job, path):
    path = Path(path)
    if not path.is_absolute() or path.resolve().is_relative_to(Path(job).resolve()):
        raise ValueError('v16 scoring references must be absolute host paths outside the request')
    return {'path': str(path), 'sha256': v16_profiles._sha(path)}


def scoring_binding(job, state, package, manifest):
    """Derive the exact continuation subject for the existing independent reviewer."""
    admission, _, original = package
    generation = admission['generation']
    if baseline_complete(package) or state.get('scoped_native_topup') is not None:
        raise ValueError('v16 continuation requires an original measurement-only admission')
    receipt, raw, receipt_sha = host_measurement(job, package)
    if state.get('v16_host_measurements', {}).get(generation, {}).get('jevbench') != receipt:
        raise ValueError('v16 continuation requires the adopted host receipt')

    manifest_pin = scoring_reference(job, manifest)
    scored = official_scoring.pins(['jevbench'], manifest)
    if scored['manifest_sha256'] != manifest_pin['sha256'] or not baseline_complete((admission, None, scored)):
        raise ValueError('v16 continuation requires the immutable completed scoring profile')
    old_profile = original['profiles']['jevbench']
    new_profile = scored['profiles']['jevbench']
    old_files, new_files = old_profile['files'], new_profile['files']
    if old_profile.keys() != new_profile.keys() or any(
        old_profile[key] != new_profile[key] for key in old_profile if key != 'files'
    ) or old_files.keys() != new_files.keys() or any(
        old_files[name]['sha256'] != new_files[name]['sha256']
        for name in old_files.keys() - {'baseline.json', 'cost-basis.json'}
    ):
        raise ValueError('v16 continuation changed original gold, membership or scorer')

    original_acceptance = state['v16_profile_admission']
    binding = {
        'schema_version': 1,
        'order_id': admission['order_id'],
        'draw_release': admission['draw_release'],
        'generation': generation,
        'admission_sha256': original_acceptance['receipt_sha256'],
        'admission_review_sha256': original_acceptance['independent_review_sha256'],
        'source_review_sha256': state['source_review_gate']['review_sha256'],
        'receipt_sha256': receipt_sha,
        'raw_sha256': receipt['raw_sha256'],
        'scoring_manifest': manifest_pin,
        'scoring_adapter_sha256': scored['adapter_sha256'],
    }
    return binding, scored, raw


def scoring_continuation(job, state, package, record):
    """Revalidate the original admission, exact receipt and final peer acceptance."""
    binding = record['binding']
    current, scored, raw = scoring_binding(job, state, package, binding['scoring_manifest']['path'])
    if current != binding:
        raise ValueError('v16 scoring continuation pins changed')
    review_pin = record['independent_review']
    review_path = Path(review_pin['path'])
    if scoring_reference(job, review_path) != review_pin:
        raise ValueError('v16 scoring independent acceptance changed')
    review_bytes = review_path.read_bytes()
    review = json.loads(review_bytes)
    if hashlib.sha256(review_bytes).hexdigest() != review_pin['sha256'] \
            or review.get('schema_version') != 1 or review.get('verdict') != 'ACCEPTED' \
            or review.get('reviewer_engine') != 'claude' or review.get('binding_sha256') != binding_sha256(binding):
        raise ValueError('v16 scoring independent acceptance missing or stale')
    return scored, raw


def score_continuation(record, scored, raw, meta):
    """Run the existing isolated scorer over the verified original host output."""
    binding = record['binding']
    if v16_profiles._sha(raw) != binding['raw_sha256']:
        raise ValueError('v16 original raw changed before scoring')
    result = official_scoring.run('jevbench', raw, meta, scored, manifest=binding['scoring_manifest']['path'])
    if v16_profiles._sha(raw) != binding['raw_sha256']:
        raise ValueError('v16 original raw changed during scoring')
    return result
