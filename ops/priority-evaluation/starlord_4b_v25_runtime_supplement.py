"""Use the reviewed Hopper/Blackwell build context for paid order 927356f1."""
import hashlib
import json
from pathlib import Path

import measurement_dispatch
import starlord_v24_runtime_supplement as reviewed

ORDER = "927356f1-0ee1-4ae2-9348-10a09a0fb3a7"
RECIPE_SHA256 = "6aa25c37b68af57d84ba0be4bcc63803b35c473a2435a431a8439f5fdf38f15e"
BASE_IMAGE = reviewed.BASE_IMAGE
CONTEXT = reviewed.CONTEXT
CONTEXT_SHA = "6b0d8d74ae60e850eb41ae8b5a3d6ce3dc2d8efab77530ba95ebaaedea4c12b8"
HOLD = "starlord_4b_v25_requires_reviewed_native_path"


def active(job, recipe):
    if Path(job).name != ORDER or not isinstance(recipe, dict) or recipe.get("image") != BASE_IMAGE:
        return False
    return hashlib.sha256(json.dumps(recipe, sort_keys=True).encode()).hexdigest() == RECIPE_SHA256


def require(job, rid, recipe, provider, benchmarks, pre_upload_gate, fallback_providers, runtime_preflight):
    if (rid != ORDER or not active(job, recipe) or tuple(benchmarks) != ("jevbench",)
            or getattr(provider, "name", None) != "verda"
            or getattr(provider, "sealed_custody_ok", False) is not True
            or not callable(getattr(provider, "verify_cut", None))
            or not callable(pre_upload_gate) or fallback_providers or runtime_preflight is not None):
        raise measurement_dispatch.OperationalHold(HOLD)
    check_context()


def check_context():
    if reviewed.CONTEXT_SHA != CONTEXT_SHA:
        raise measurement_dispatch.OperationalHold(HOLD)
    reviewed.require_context(CONTEXT)


def build(provider, pod_id):
    check_context()
    evidence = reviewed.build(provider, pod_id, context=CONTEXT)
    return dict(evidence, builder_sha256=evidence["module_sha256"], module_sha256=reviewed.sha256(__file__))
