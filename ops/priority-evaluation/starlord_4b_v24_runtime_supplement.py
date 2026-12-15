"""Use the reviewed v2.4 offline build for one pinned 4B recipe (CR-988)."""
import hashlib
import json
from pathlib import Path

import measurement_dispatch
import starlord_v24_runtime_supplement as v24

ORDER = '7e6b4d68-84fe-4d68-871d-5e67fd8da08e'
RECIPE_SHA256 = '204842308884c146c9e336c69f740ddb555b13dc3f93a3bfb221c168fa7f8dab'
BASE_IMAGE = v24.BASE_IMAGE
CONTEXT_SHA = v24.CONTEXT_SHA
GPU = v24.REPEAT_GPU


def active(job, recipe):
    if Path(job).name != ORDER or not isinstance(recipe, dict):
        return False
    return hashlib.sha256(json.dumps(recipe, sort_keys=True).encode()).hexdigest() == RECIPE_SHA256


def require(job, rid, recipe, provider, benchmarks, pre_upload_gate, fallback_providers, runtime_preflight):
    if rid != ORDER or not active(job, recipe) or tuple(benchmarks) != ('jevbench',) or runtime_preflight is not None:
        raise measurement_dispatch.OperationalHold('runtime_supplement_unaccepted')
    if (getattr(provider, 'name', None) != 'verda' or getattr(provider, 'sealed_custody_ok', False) is not True
            or fallback_providers or not callable(getattr(provider, 'verify_cut', None)) or not callable(pre_upload_gate)):
        raise measurement_dispatch.OperationalHold('starlord_4b_v24_needs_native_wrapper')


def check_context():
    v24.check_context()


def build(provider, pod_id):
    evidence = v24.build(provider, pod_id)
    return dict(evidence, builder_sha256=evidence['module_sha256'], module_sha256=v24.sha256(__file__))
