"""Use the reviewed Hopper/Blackwell build context for paid order 927356f1."""
import hashlib
import json
from pathlib import Path

import measurement_dispatch
import starlord_v24_runtime_supplement as reviewed

ORDER = "927356f1-0ee1-4ae2-9348-10a09a0fb3a7"
RECIPE_SHA256 = "0e40ec9696b19847b4344ec1b0c04161435ca1494f8caed9aed80c5519fbecd4"
BASE_IMAGE = reviewed.BASE_IMAGE
CONTEXT = reviewed.CONTEXT
CONTEXT_SHA = "6b0d8d74ae60e850eb41ae8b5a3d6ce3dc2d8efab77530ba95ebaaedea4c12b8"
PARIS_RECOVERY_AUTHORITY_SHA = "465345367214364a5f6df4f3181faff0b59bc7479ba09ef9d6299b45b6d4def4"
PARIS_TARGET = {"cloud": "scaleway", "region": "paris-france-1", "shade_instance_type": "H100"}
HOLD = "starlord_4b_v25_requires_reviewed_native_path"


def active(job, recipe):
    if Path(job).name != ORDER or not isinstance(recipe, dict) or recipe.get("image") != BASE_IMAGE:
        return False
    return hashlib.sha256(json.dumps(recipe, sort_keys=True).encode()).hexdigest() == RECIPE_SHA256


def require(job, rid, recipe, provider, benchmarks, pre_upload_gate, fallback_providers, runtime_preflight):
    provider_name = getattr(provider, "name", None)
    shadeform_h100 = provider_name == "shadeform" and getattr(provider, "target", None) in (
        {"cloud": "lambdalabs", "region": "atlanta-usa-3", "shade_instance_type": "H100_sxm5"},
        PARIS_TARGET,
    )
    if (rid != ORDER or not active(job, recipe) or tuple(benchmarks) != ("jevbench",)
            or not (provider_name == "verda" or shadeform_h100)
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


class ParisRecovery:
    """One fourth allocation under board 162427, after a confirmed pre-input failure."""

    allowed_total = 4
    lifetime_cap_usd = 50.0
    max_ttl_hours = 1.75  # An additional 15 minutes is reserved for cleanup.
    max_new_usd = 7.4375  # Runner work budget at USD 4.25/h; the guard charges up to USD 8.50.
    contingency_usd = 0.0

    def __init__(self, job, provider):
        self.job = Path(job)
        self.provider = provider
        if self.job.name != ORDER or getattr(provider, "name", None) != "shadeform" or getattr(provider, "target", None) != PARIS_TARGET:
            raise measurement_dispatch.OperationalHold(HOLD)
        self.root = Path.home() / "jobs/fastlane-native-927356f1"
        self.authority = self.root / "receipts/PARIS-RECOVERY-AUTHORITY.json"
        self.reconciliation = self.root / "receipts/LAMBDA-PREINPUT-RECONCILED.json"
        self.claim = self.root / "sealed/PARIS-ALLOCATION-CLAIM.json"
        self.verify_evidence()

    def verify_evidence(self):
        if reviewed.sha256(self.authority) != PARIS_RECOVERY_AUTHORITY_SHA:
            raise measurement_dispatch.OperationalHold(HOLD)
        authority = json.loads(self.authority.read_bytes())
        history = json.loads(self.reconciliation.read_bytes())
        if (reviewed.sha256(self.reconciliation) != authority["history_sha256"]
                or history["current_state_sha256"] != authority["ledger_sha256"]
                or history["guard_reservation_released"] is not True or history["vm_gone"] is not True
                or history["protected_input_dispatched"] is not False):
            raise measurement_dispatch.OperationalHold(HOLD)
        return authority

    def require_entry(self, job, rid, provider):
        self.verify_evidence()
        if Path(job) != self.job or rid != ORDER or provider is not self.provider or getattr(provider, "target", None) != PARIS_TARGET:
            raise measurement_dispatch.OperationalHold(HOLD)

    def __call__(self, phase, state):
        authority = self.verify_evidence()
        if state.get("request_id") != ORDER or any(state.get(field) for field in (
                "input_dispatched", "execution_started", "scored_dispatch_uncertain", "measurement_completed", "pod_id")):
            raise measurement_dispatch.OperationalHold(HOLD)
        if phase in ("check", "before_reserve"):
            from pod_runner import PODS_DIR

            if (self.claim.exists() or state.get("creation_attempts") != 3
                    or state.get("spent_upper_bound_usd") != 33.75 or not state.get("torn_down_at")
                    or state.get("cleanup_uncertain") is not False
                    or reviewed.sha256(PODS_DIR / f"{ORDER}.json") != authority["ledger_sha256"]):
                raise measurement_dispatch.OperationalHold(HOLD)
            if phase == "before_reserve":
                from scoped_native_topup import exclusive

                exclusive(self.claim, {"authority_sha256": PARIS_RECOVERY_AUTHORITY_SHA, "prior_attempts": 3})
        elif phase == "before_create":
            if (json.loads(self.claim.read_bytes())["authority_sha256"] != PARIS_RECOVERY_AUTHORITY_SHA
                    or state.get("creation_attempts") != 4 or state.get("attempt_provider") != "shadeform"
                    or state.get("attempt_ttl_hours") != self.max_ttl_hours
                    or state.get("attempt_reserved_upper_bound_usd") != self.max_new_usd
                    or state.get("spent_upper_bound_usd") != 33.75 + self.max_new_usd):
                raise measurement_dispatch.OperationalHold(HOLD)
        else:
            raise ValueError("invalid Paris recovery phase")
        return self.allowed_total
