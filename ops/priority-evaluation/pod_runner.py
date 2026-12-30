"""Host-only GPU pod measurement for open-weights fast-lane orders.

A reviewed POD-RECIPE.json (kind http_typesafe | python_inprocess) is executed on a disposable
rented GPU pod: digest-pinned image, publicly downloaded weights verified by sha256, the reviewed
source tree exported by git archive, the pinned harness/drivers/input, and the fixed
pod_entry.sh/pod_driver.py running under `docker --network none`. Nothing else reaches the pod —
no secrets, no gold/scoring files, only the label-free input.

Providers implement the Provider interface; LiumProvider uses the same `lium` CLI commands the
manual runs used (up/exec/scp/rm/ps/spend) plus ~/bin/gpu-pod-guard reserve/attach/release.
RunPodProvider is a documented stub that raises OperationalHold("gpu_pod_capacity") — a second
provider is future work.

Up to two fresh-pod retries (three pod allocations per order) on a run failure -> OperationalHold("gpu_pod_run_failed"); no capacity ->
OperationalHold("gpu_pod_capacity"). A partial raw.jsonl is kept and never resumed. The returned
receipt has the same shape measurement_dispatch.run returns so dispatch_measurement and
score_measurement work unchanged.
"""
from __future__ import annotations

import fcntl
import hashlib
import io
import json
import os
import re
import math
import stat
from urllib.parse import urlparse
import shlex
import subprocess
import tarfile
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import measurement_dispatch
import execution_source
import native_admission
from contextlib import nullcontext
import dataclasses
import functools
import paid_lane_caps
import pod_capacity
import sys

ROOT = Path(__file__).resolve().parent
STATE_ROOT = Path(os.environ.get("FASTLANE_STATE_ROOT") or Path.home() / ".local/state/fastlane-autopickup")
PODS_DIR = STATE_ROOT / "pods"
HOME = Path.home()
LIUM = HOME / ".local/bin/lium"
GUARD = HOME / "bin/gpu-pod-guard"

# CR-858 (Florian 24 Nov 2026: price caps and limits are config, not constants): MAX_HOURLY_USD (USD 5/h, Florian 6 Oct 2026),
# PER_ORDER_CAP_USD (USD 50 per order, Florian 22 Nov 2026, key fastlane-zero-wait-1122) and TTL_CAP_HOURS (3 h per attempt) now
# come from paid-lane-caps.json via paid_lane_caps.py (shipped default = these exact values; operator override under the state
# root). They are read per dispatch through caps(); the module attributes MAX_HOURLY_USD / PER_ORDER_CAP_USD / TTL_CAP_HOURS
# still resolve (module __getattr__ below) for existing callers and tests. An invalid config raises the operational hold
# paid_lane_caps_invalid before any spend.
# Order-specific authorities (v16_allocation.FreshAllocation, ScopedTopUp, the Strands/Chon supplements) are written against the
# original accounting (USD 20 per order, one retry, USD 5/h, 3 h) and keep it as literals: run() pins exactly these for every
# allocation-gated order, so a config edit can never move them. The scoped top-up has its own lifetime cap.
ORIGINAL_ORDER_CAP_USD = 20.0
ORIGINAL_MAX_ATTEMPTS = 2
ORIGINAL_MAX_HOURLY_USD = 5.00
ORIGINAL_TTL_CAP_HOURS = 3.0
EXPECTED_ROWS = 1624
GPU_PREFERENCE = (("H100", 80), ("A100", 80), ("L40S", 48), ("RTX6000", 48), ("RTXPRO6000", 96))  # lium marketplace names

# Host-staged route time budget inside one pod TTL: build <= 30 min, weight stream <= 45 min (streamer),
# checks/copy/teardown margin 10 min, container wait up to 60 min. A pod attempt needs a TTL of >= 2.75 h, and
# sealed inputs are only dispatched while (TTL - elapsed) still covers the container wait plus the margin.
HOST_BUILD_TIMEOUT_S = 1800
HOST_MIN_TTL_HOURS = 2.75
HOST_RUN_RESERVE_S = 3600 + 600


HOST_MAX_RAW_BYTES = 256 << 20
HOST_MAX_RECEIPT_BYTES = 4 << 20
HOST_MAX_LINE_BYTES = 4 << 20
SECRETISH_ENV_RE = re.compile(r"(?i)(token|secret|passw|credential|apikey|api_key|auth|private)")
ORIGIN_SNIPPET = "import os,sys,site\nout=[];bases=[p for p in sys.path if p]\ntry: bases+=list(site.getsitepackages())\nexcept Exception: pass\ntry: bases.append(site.getusersitepackages())\nexcept Exception: pass\nbases+=[p for p in os.environ.get('PYTHONPATH','').split(os.pathsep) if p]\nbases.append(os.getcwd())\nif os.environ.get('PYTHONHOME'): out.append('HIT env:PYTHONHOME')\ndef boom(e): raise e\ndone=set();queue=list(bases)\nwhile queue:\n    real=os.path.realpath(queue.pop(0))\n    if real in done or real=='/code': continue\n    done.add(real)\n    if not os.path.exists(real): continue\n    if not os.path.isdir(real):\n        out.append('HIT nondir:'+real); continue\n    out.append('BASE '+real)\n    if real=='/':\n        out+=['HIT /'+n for n in os.listdir('/') if n.lower().startswith(('aplomb','run_aplomb'))]; continue\n    for root,dirs,files in os.walk(real,onerror=boom):\n        if root[len(real):].count(os.sep)>=4: dirs[:]=[]\n        for n in dirs+files:\n            low=n.lower()\n            if low.startswith('aplomb') or low.startswith('run_aplomb'): out.append('HIT '+os.path.join(root,n))\n            if n in ('sitecustomize.py','usercustomize.py') and root==real: out.append('CODE '+os.path.join(root,n))\n            if n.endswith('.pth') and root==real:\n                for line in open(os.path.join(root,n),errors='replace').read().splitlines():\n                    if not line.strip() or line.startswith('#'): continue\n                    if line.startswith(('import ','import\\t')): out.append('CODE pth:'+n+':'+line.strip()[:200])\n                    elif 'aplomb' in line.lower(): out.append('HIT pth:'+n+':'+line.strip()[:200])\n                    else: queue.append(os.path.join(root,line.rstrip()))\nprint('\\n'.join(sorted(set(out))))\n"


def _utcnow():
    return datetime.now(timezone.utc)


def caps() -> paid_lane_caps.Caps:
    """The paid-lane caps in force (the snapshot run() pinned for this dispatch, else read from config now).

    Fail closed: an invalid or unreadable config is the transient operational hold paid_lane_caps_invalid, never a default."""
    try:
        return paid_lane_caps.current(STATE_ROOT)
    except paid_lane_caps.CapsInvalid:
        raise measurement_dispatch.OperationalHold(paid_lane_caps.HOLD_REASON) from None


class _ConfiguredCeiling:
    """Default of Provider.create(max_hourly=...): "the configured max_hourly_usd, resolved at call time" (an explicit None stays invalid)."""
    def __repr__(self):
        return 'CONFIG_CEILING'


CONFIG_CEILING = _ConfiguredCeiling()
_CAP_ATTRIBUTES = {'MAX_HOURLY_USD': 'max_hourly_usd', 'PER_ORDER_CAP_USD': 'per_order_cap_usd', 'TTL_CAP_HOURS': 'ttl_cap_hours'}


def __getattr__(name):
    """pod_runner.MAX_HOURLY_USD / PER_ORDER_CAP_USD / TTL_CAP_HOURS keep working for outside callers; they read the config."""
    field = _CAP_ATTRIBUTES.get(name)
    if field is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    return getattr(caps(), field)


def _original_caps(config: paid_lane_caps.Caps) -> paid_lane_caps.Caps:
    """The original accounting every allocation-gated (order-specific authority) run is written against; no config value moves it."""
    return dataclasses.replace(config, max_hourly_usd=ORIGINAL_MAX_HOURLY_USD, per_order_cap_usd=ORIGINAL_ORDER_CAP_USD,
                               ttl_cap_hours=ORIGINAL_TTL_CAP_HOURS, max_pod_allocations=pod_capacity.MAX_ALLOCATIONS,
                               source='original-accounting')


def _order_ttl_cap(job, recipe):
    """Attempt TTL cap in hours: the configured ttl_cap_hours, except one exact order with a recorded deputy exception."""
    import chon_runtime_supplement
    if chon_runtime_supplement.active(job, recipe):
        return chon_runtime_supplement.TTL_CAP_HOURS
    return caps().ttl_cap_hours


def _attempt_rate(recipe, job=None):
    """USD/h used for the per-attempt TTL and upper-bound charge.

    Host-staged native recipes pin the exact hourly price (validated 0 < price <= the configured max_hourly_usd, compared with the live
    pod price right after creation, hold if the live price exceeds the pin), so the per-order caps (config: USD 5/h, USD 50/order, 3 h TTL,
    3 creations) are accounted at that pinned price. All other routes keep the configured hourly ceiling."""
    if job is not None:
        import chon_runtime_supplement
        if chon_runtime_supplement.active(job, recipe):
            # One exact order with a recorded deputy exception: its attempts are accounted (and created) at a
            # pinned provider-side price ceiling instead of the USD 5/h route ceiling.
            return chon_runtime_supplement.ATTEMPT_RATE_USD
        import strands_decider_e2b_runtime_supplement
        if strands_decider_e2b_runtime_supplement.active(job, recipe):
            # Order 0616c39d (2x RTX PRO 6000 VM, one GPU used): Strands-only all-in ceiling, not the USD 5/h route ceiling.
            return strands_decider_e2b_runtime_supplement.MAX_HOURLY_USD
        import apus_reflex_runtime_supplement
        apus_rate = apus_reflex_runtime_supplement.attempt_rate(job, recipe)
        if apus_rate is not None:
            # Exact order 7aa24bfa only (FA3 needs Hopper; Verda H100/H200 list above USD 5/h): deputy #116937/#117007 all-in ceiling.
            return apus_rate
    ceiling = caps().max_hourly_usd
    if "host_staging" in recipe and type(recipe.get("hourly_usd")) in (int, float) and 0 < recipe["hourly_usd"] <= ceiling:
        return float(recipe["hourly_usd"])
    return ceiling
IMAGE_RE = re.compile(r"^[A-Za-z0-9._/-]+(?::[A-Za-z0-9_.-]+)?@sha256:[0-9a-f]{64}$")
SHA40_RE = re.compile(r"[0-9a-f]{40}")
SHA64_RE = re.compile(r"[0-9a-f]{64}")
DIR_RE = re.compile(r"[A-Za-z0-9_.-]{1,64}")
ENV_KEY_RE = re.compile(r"[A-Z_][A-Z0-9_]*")
LOOPBACK_RE = re.compile(r"http://127\.0\.0\.1:\d{1,5}(/[A-Za-z0-9_./-]*)?")
REPO_RE = re.compile(r"[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+")
LOADER_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*:[A-Za-z_][A-Za-z0-9_]*")


class PodRunError(Exception):
    """A pod-side lifecycle step failed; eligible for a fresh-pod retry (up to two per order)."""


class PodCapacityError(Exception):
    """No provider could offer a suitable pod.

    A provider may set `offer_usd_h` (the cheapest hourly price it did quote) so the T-24h handoff can name it."""
    offer_usd_h = None


# Fixed fallback order for fast-lane (sealed) orders. Only providers that are implemented AND flagged
# sealed_custody_ok may appear here (DECISIONS 17 Oct 2026 lium-sealed-data-ban, custody #21023(3): Verda EU non-spot only).
# Lium and the RunPod stub are deliberately absent; Sandy/LeChonk are never GPU providers.
ADMITTED_PROVIDER_ORDER = ("verda",)


def provider_chain(primary, fallbacks=()):
    """[primary, *admitted fallbacks] in ADMITTED_PROVIDER_ORDER, no duplicates; everything else is dropped."""
    chain = [primary]
    seen = {getattr(primary, 'name', None)}
    extras = [f for f in fallbacks if getattr(f, 'sealed_custody_ok', False) is True
              and getattr(f, 'name', None) in ADMITTED_PROVIDER_ORDER]
    extras.sort(key=lambda f: ADMITTED_PROVIDER_ORDER.index(f.name))
    for extra in extras:
        if extra.name not in seen:
            seen.add(extra.name)
            chain.append(extra)
    return chain


# ---------------------------------------------------------------------------
# Recipe validation
# ---------------------------------------------------------------------------

def _loopback(value) -> bool:
    return isinstance(value, str) and bool(LOOPBACK_RE.fullmatch(value))


def _has_forbidden_url(value) -> bool:
    """Any '://' that is not a loopback URL is forbidden in recipe values."""
    if not isinstance(value, str) or "://" not in value:
        return False
    return not _loopback(value)


def validate_recipe(recipe, job_dir: Path) -> dict:
    """Strictly validate trusted-runner/POD-RECIPE.json against the host fetch receipts."""
    if not isinstance(recipe, dict) or recipe.get("schema_version") != 1:
        raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    allowed = {"schema_version", "kind", "image", "min_vram_gb", "weights", "code",
               "services", "endpoint", "model", "pythonpath", "loader", "model_dir", "load_kwargs", "hourly_usd", "host_staging"}
    if set(recipe) - allowed or recipe.get("kind") not in ("http_typesafe", "python_inprocess", "aplomb_native"):
        raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    if not isinstance(recipe.get("image"), str) or not IMAGE_RE.fullmatch(recipe["image"]):
        raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    vram = recipe.get("min_vram_gb")
    if not isinstance(vram, int) or isinstance(vram, bool) or not 1 <= vram <= 96:
        raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    if 'hourly_usd' in recipe and (isinstance(recipe['hourly_usd'], bool)
            or not isinstance(recipe['hourly_usd'], (int, float))
            or not 0 < recipe['hourly_usd'] <= caps().max_hourly_usd):
        raise measurement_dispatch.OperationalHold('pod_recipe_invalid')
    weights = recipe.get("weights")
    if not isinstance(weights, list) or not 1 <= len(weights) <= 8:
        raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    dirs = set()
    for entry in weights:
        if not isinstance(entry, dict) or set(entry) != {"repo", "revision", "dir", "sha256"}:
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        if not REPO_RE.fullmatch(str(entry["repo"])) or not SHA40_RE.fullmatch(str(entry["revision"])):
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        if not DIR_RE.fullmatch(str(entry["dir"])) or ".." in entry["dir"].split("/"):
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        hashes = entry["sha256"]
        if not isinstance(hashes, dict) or not hashes \
                or any(not isinstance(k, str) or not re.fullmatch(r"[A-Za-z0-9_./-]{1,200}", k)
                       or ".." in k.split("/") or k.startswith("/")
                       or not SHA64_RE.fullmatch(str(v)) for k, v in hashes.items()):
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        dirs.add(entry["dir"])
    if "host_staging" in recipe:
        _validate_host_staging(recipe)
    code = recipe.get("code")
    if not isinstance(code, dict) or set(code) not in ({"commit", "tree"}, {"source", "commit", "tree"}) \
            or not SHA40_RE.fullmatch(str(code["commit"])) or not SHA40_RE.fullmatch(str(code["tree"])):
        raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    execution_source.validate_code_binding(code, job_dir)
    if recipe["kind"] == "http_typesafe":
        services = recipe.get("services")
        if not isinstance(services, list) or not 1 <= len(services) <= 3:
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        for service in services:
            if not isinstance(service, dict) or set(service) - {"argv", "env", "ready_url"} \
                    or not isinstance(service.get("argv"), list) or not service["argv"] \
                    or any(not isinstance(a, str) or not a or _has_forbidden_url(a) for a in service["argv"]):
                raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
            env = service.get("env") or {}
            if not isinstance(env, dict) \
                    or any(not ENV_KEY_RE.fullmatch(str(k)) or not isinstance(v, (str, int, float, bool))
                           or _has_forbidden_url(str(v)) for k, v in env.items()):
                raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
            if not _loopback(service.get("ready_url")):
                raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        if not _loopback(recipe.get("endpoint")):
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        if not isinstance(recipe.get("model"), str) or not recipe["model"]:
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    elif recipe['kind'] == 'python_inprocess':
        pythonpath = recipe.get("pythonpath")
        if not isinstance(pythonpath, list) or not pythonpath \
                or any(not isinstance(p, str) or not p.startswith("/code") or ".." in Path(p).parts
                       for p in pythonpath):
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        if not LOADER_RE.fullmatch(str(recipe.get("loader"))) or recipe.get("model_dir") not in dirs:
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        kwargs = recipe.get("load_kwargs") or {}
        if not isinstance(kwargs, dict) \
                or any(not isinstance(k, str) or not isinstance(v, (str, int, float, bool)) or v is None
                       for k, v in kwargs.items()):
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
        if not isinstance(recipe.get("model"), str) or not recipe["model"]:
            raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    else:
        # A fixed first-party loader follows the documented native CLI. No generated
        # loader, kwargs, alternate code path or inference switches enter this route.
        if recipe.get('code', {}).get('source') != 'model' or recipe.get('model_dir') not in dirs \
                or any(name in recipe for name in ('pythonpath', 'loader', 'load_kwargs', 'services', 'endpoint')) \
                or not isinstance(recipe.get('model'), str) or not recipe['model']:
            raise measurement_dispatch.OperationalHold('pod_recipe_invalid')
    # Receipt bindings: the pinned commits must be exactly what the host fetched.
    for which, expect in (("model", {e["revision"] for e in weights}),):
        try:
            receipt = json.loads((job_dir / "source" / f"FETCH-RECEIPT-{which}.json").read_text())
        except (OSError, json.JSONDecodeError):
            raise measurement_dispatch.OperationalHold("pod_recipe_unbound") from None
        if receipt.get("commit") not in expect:
            raise measurement_dispatch.OperationalHold("pod_recipe_mismatched_fetch")
        if recipe['kind'] == 'aplomb_native':
            repository = urlparse(str(receipt.get('url', ''))).path.strip('/').removesuffix('.git')
            if len(weights) != 1 or weights[0]['repo'] != repository or weights[0]['revision'] != receipt.get('commit'):
                raise measurement_dispatch.OperationalHold('pod_recipe_mismatched_fetch')
    return recipe


def _safe_relative(value):
    return (isinstance(value, str) and bool(re.fullmatch(r"[A-Za-z0-9_./-]{1,200}", value))
            and all(part not in ("", ".", "..") for part in value.split("/")))


def _validate_host_staging(recipe):
    staging = recipe["host_staging"]
    invalid = measurement_dispatch.OperationalHold("pod_recipe_invalid")
    if recipe["kind"] != "aplomb_native" or not isinstance(staging, dict) or set(staging) != {
            "weights_manifest", "weights_manifest_sha256", "image_build"}:
        raise invalid
    manifest = staging["weights_manifest"]
    if not isinstance(manifest, list) or not 1 <= len(manifest) <= 256:
        raise invalid
    paths = set()
    for entry in manifest:
        if not isinstance(entry, dict) or set(entry) != {"path", "sha256", "size"} \
                or not _safe_relative(entry["path"]) or entry["path"] in paths \
                or not isinstance(entry["sha256"], str) or not SHA64_RE.fullmatch(entry["sha256"]) \
                or type(entry["size"]) is not int or entry["size"] < 0:
            raise invalid
        paths.add(entry["path"])
    # Canonical form shared with the host streamer: entries sorted by path, sorted keys, compact separators.
    digest = hashlib.sha256(json.dumps(sorted(manifest, key=lambda e: e["path"]), sort_keys=True,
                                       separators=(",", ":")).encode()).hexdigest()
    if staging["weights_manifest_sha256"] != digest:
        raise invalid
    # The host manifest must cover exactly the previously reviewed weights hashes.
    if len(recipe["weights"]) != 1 or not _safe_relative(recipe["weights"][0]["dir"]) or {e["path"]: e["sha256"] for e in manifest} != recipe["weights"][0]["sha256"]:
        raise invalid
    build = staging["image_build"]
    if not isinstance(build, dict) or set(build) != {"context_sha256", "target", "tag"} \
            or not isinstance(build["context_sha256"], str) or not SHA64_RE.fullmatch(build["context_sha256"]) \
            or build["target"] != "optimized" or build["tag"] != "aplomb-runtime:" + build["context_sha256"][:12]:
        raise invalid


def _unique_json_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def _host_staging_acceptance(job_dir, rid, recipe, model_receipt, weights_streamer):
    """The trusted injected streamer exposes its reviewed source hash as `sha256`.

    Only hashes enter durable runner evidence; acceptance names and source acquisition
    credentials are never copied. A receipt grants neither admission nor dispatch.
    """
    path = job_dir / "source/HOST-STAGING-ACCEPTANCE.json"
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, "rb") as handle:
            info = os.fstat(handle.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o022:
                raise ValueError("receipt is not host owned")
            raw = handle.read()
        accepted = json.loads(raw, object_pairs_hook=_unique_json_pairs)
        staging = recipe["host_staging"]
        streamer_sha = getattr(weights_streamer, "sha256", None)
        if not isinstance(accepted, dict) or set(accepted) != {"schema_version", "request_id", "model_commit",
                "weights_manifest_sha256", "image_context_sha256", "streamer_sha256", "accepted_by", "accepted_at"} \
                or type(accepted["schema_version"]) is not int or accepted["schema_version"] != 1 \
                or accepted["request_id"] != rid or accepted["model_commit"] != model_receipt["commit"] \
                or accepted["weights_manifest_sha256"] != staging["weights_manifest_sha256"] \
                or accepted["image_context_sha256"] != staging["image_build"]["context_sha256"] \
                or not isinstance(accepted["streamer_sha256"], str) or not SHA64_RE.fullmatch(accepted["streamer_sha256"]) \
                or not isinstance(accepted["accepted_by"], str) or not accepted["accepted_by"].strip() \
                or not isinstance(accepted["accepted_at"], str) or not accepted["accepted_at"].strip():
            raise ValueError("acceptance mismatch")
        timestamp = datetime.fromisoformat(accepted["accepted_at"].replace("Z", "+00:00"))
        if timestamp.tzinfo is None:
            raise ValueError("acceptance timestamp lacks timezone")
        # A missing implementation gets its explicit configuration error, even if
        # an otherwise valid receipt is already present.
        if weights_streamer is None:
            raise PodRunError("weights_streamer_not_configured")
        if not callable(weights_streamer) or streamer_sha != accepted["streamer_sha256"]:
            raise ValueError("streamer mismatch")
        return {"weights_manifest_sha256": staging["weights_manifest_sha256"],
                "acceptance_receipt_sha256": hashlib.sha256(raw).hexdigest(),
                "image_context_sha256": staging["image_build"]["context_sha256"],
                "streamer_sha256": streamer_sha}
    except (OSError, ValueError, TypeError, KeyError):
        raise measurement_dispatch.OperationalHold("host_staging_unaccepted") from None


def _build_host_image(provider, pod_id, recipe, job_dir, image_context_provider, state, save_state):
    if image_context_provider is None:
        raise PodRunError("image_context_provider_not_configured")
    build = recipe["host_staging"]["image_build"]
    try:
        context = Path(image_context_provider(job_dir))
    except Exception:
        raise PodRunError("image_build_context_unavailable") from None
    # Copy and hash the same bytes that will be transferred, preventing a mutable
    # provider path from changing after the host-side hash check.
    with tempfile.TemporaryDirectory(prefix="host-image-context-") as temporary:
        checked = Path(temporary) / "context.tar"
        digest = hashlib.sha256()
        try:
            with context.open("rb") as source, checked.open("wb") as target:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    digest.update(chunk)
                    target.write(chunk)
        except OSError:
            raise PodRunError("image_build_context_unavailable") from None
        if digest.hexdigest() != build["context_sha256"]:
            raise PodRunError("image_build_context_sha256_mismatch")
        try:
            with tarfile.open(checked) as archive:
                for member in archive:
                    name = member.name.rstrip("/")
                    if ((name == "." and not member.isdir())
                            or (name != "." and not _safe_relative(name.removeprefix("./")))
                            or not (member.isfile() or member.isdir())):
                        raise PodRunError("image_build_context_unsafe")
        except (tarfile.TarError, OSError):
            raise PodRunError("image_build_context_invalid") from None
        _exec(provider, pod_id, ["mkdir", "-p", "/work/host-image-context"])
        provider.scp_to(pod_id, str(checked), "/work/host-image-context.tar")
    _exec(provider, pod_id, ["tar", "-xf", "/work/host-image-context.tar", "-C", "/work/host-image-context"])
    _exec(provider, pod_id, ["docker", "build", "--target", build["target"], "-t", build["tag"],
                            "/work/host-image-context"], timeout=HOST_BUILD_TIMEOUT_S)
    image_id = _exec(provider, pod_id, ["docker", "image", "inspect", build["tag"], "--format", "{{.Id}}"]).stdout.strip()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
        raise PodRunError("image_build_id_invalid")
    freeze = _exec(provider, pod_id, ["docker", "run", "--rm", "--network", "none", "--entrypoint", "python",
                                    build["tag"], "-m", "pip", "freeze", "--all"]).stdout
    # pip direct-URL metadata can contain credentials. Fail closed instead of
    # persisting such output; standard package/version lines are credential-free.
    # The only direct-URL form allowed is the build-time kernel wheel directory of the reviewed
    # Dockerfile (pip records local wheel installs as `name @ file:///...whl#sha256=<hex>`); no host,
    # query or userinfo, and the only fragment allowed is pip's own sha256 of the wheel.
    if any(not (re.fullmatch(r"[A-Za-z0-9_.-]+==[A-Za-z0-9_.+!-]+", line)
                or re.fullmatch(r"[A-Za-z0-9_.-]+ @ file:///tmp/kernel-wheels/[A-Za-z0-9_.+-]+\.whl(?:#sha256=[0-9a-f]{64})?", line))
           for line in freeze.splitlines()):
        raise PodRunError("image_pip_freeze_unsafe")
    # Host-side evidence that the image carries no copy of the customer package outside /code (the customer
    # process is never started here: `python -I -S -c`, so no site/.pth/sitecustomize code runs; startup code is listed as CODE).
    listing = _exec(provider, pod_id, ["docker", "run", "--rm", "--network", "none", "-e", "HOME=/tmp",
                                       "--entrypoint", "python", build["tag"], "-I", "-S", "-c", ORIGIN_SNIPPET]).stdout
    if not listing.strip() or any(line.startswith("HIT ") for line in listing.splitlines()):
        raise PodRunError("image_contains_customer_package")
    # Image-level environment is checked BEFORE any sealed dispatch (the run container adds only HOME and two empty keys).
    image_env_names = _env_names_checked(_exec(provider, pod_id, ["docker", "image", "inspect", build["tag"],
                                                                   "--format", "{{json .Config.Env}}"]).stdout)
    state["host_staging"].update(image_id=image_id, pip_freeze=freeze,
        pip_freeze_sha256=hashlib.sha256(freeze.encode()).hexdigest(),
        module_origin_listing_sha256=hashlib.sha256(listing.encode()).hexdigest(), image_env_names=image_env_names)
    save_state()
    return build["tag"]


def _env_names_checked(raw):
    """Names of an env list; refuse secret-looking names (HF_TOKEN / OPENAI_API_KEY only when empty;
    HF_HUB_DISABLE_IMPLICIT_TOKEN only as the switch value 1, which stops huggingface_hub using a token)."""
    try:
        env = json.loads(raw)
        if env is None:
            env = []
        if not isinstance(env, list) or not all(isinstance(item, str) and "=" in item for item in env):
            raise ValueError
    except (ValueError, TypeError):
        raise PodRunError("run_container_inspect_invalid") from None
    names = []
    for item in env:
        name, _, value = item.partition("=")
        names.append(name)
        if SECRETISH_ENV_RE.search(name) and not ((name in ("HF_TOKEN", "OPENAI_API_KEY") and value == "")
                                                  or (name == "HF_HUB_DISABLE_IMPLICIT_TOKEN" and value == "1")):
            raise PodRunError("run_container_env_secret_name")
    return sorted(set(names))


def _bounded_remote_size(provider, pod_id, remote, limit):
    out = _exec(provider, pod_id, ["env", "LC_ALL=C", "stat", "-c", "%F:%s", remote]).stdout.strip()
    kind, _, size = out.partition(":")
    if kind != "regular file" and kind != "regular empty file":
        raise PodRunError("host_output_not_regular")
    if not size.isdigit() or int(size) > limit:
        raise PodRunError("host_output_too_large")


def _stream_host_weights(provider, pod_id, recipe, weights_streamer):
    if weights_streamer is None:
        raise PodRunError("weights_streamer_not_configured")
    target = "/models/" + recipe["weights"][0]["dir"]
    manifest = recipe["host_staging"]["weights_manifest"]
    try:
        weights_streamer(provider, pod_id, [dict(e) for e in manifest], remote_root=target)
    except PodRunError:
        raise
    except Exception:
        # Never surface argv/paths/timeouts from the host streamer; teardown follows from the PodRunError.
        raise PodRunError("host_weights_stream_failed") from None
    # Reject symlinks (including directories), devices, FIFOs and every extra file.
    unexpected = _exec(provider, pod_id, ["find", target, "!", "-type", "d", "!", "-type", "f", "-print"]).stdout
    if unexpected.strip():
        raise PodRunError("host_weights_non_regular")
    files = _exec(provider, pod_id, ["find", target, "-type", "f", "-print"]).stdout.splitlines()
    if sorted(files) != sorted(target + "/" + e["path"] for e in manifest):
        raise PodRunError("host_weights_file_set_mismatch")
    for entry in manifest:
        filename = target + "/" + entry["path"]
        check = _exec(provider, pod_id, ["sha256sum", filename])
        if entry["sha256"] not in check.stdout.split():
            raise PodRunError("host_weights_sha256_mismatch")
        size = _exec(provider, pod_id, ["stat", "-c", "%s", filename]).stdout.strip()
        if size != str(entry["size"]):
            raise PodRunError("host_weights_size_mismatch")


# ---------------------------------------------------------------------------
# services.sh rendering (host-side, strict quoting)
# ---------------------------------------------------------------------------

def render_services_sh(recipe) -> str:
    """One `env -i ... argv &` per service; each readiness probe polls ready_url up to 20 min
    while verifying the service pid is alive. Every token is shlex.quote'd."""
    lines = ["#!/bin/bash", "set -u"]
    for index, service in enumerate(recipe.get("services") or []):
        env_assigns = " ".join(f"{k}={shlex.quote(str(v))}" for k, v in (service.get("env") or {}).items())
        argv = " ".join(shlex.quote(a) for a in service["argv"])
        # Plain `env K=V argv` so the container env (CUDA, LD_LIBRARY_PATH, image PATH) is
        # inherited and the recipe's variables are added on top — env -i broke that.
        lines.append(f"env {env_assigns}{' ' if env_assigns else ''}{argv} "
                     f"> /output/service-{index}.log 2>&1 &")
        lines.append(f"PID_{index}=$!")
        lines.append(f"READY_{index}=0")
        lines.append("for _ in $(seq 1 1200); do")
        lines.append(f"  kill -0 $PID_{index} 2>/dev/null || exit 1")
        probe = ("import urllib.request,sys;urllib.request.urlopen("
                 + json.dumps(service["ready_url"]) + ",timeout=5);sys.exit(0)")
        lines.append(f"  if python3 -c {shlex.quote(probe)} >/dev/null 2>&1; "
                     f"then READY_{index}=1; break; fi")
        lines.append("  sleep 1")
        lines.append("done")
        lines.append(f"[ $READY_{index} -eq 1 ] || exit 1")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# Providers
# ---------------------------------------------------------------------------

class Provider:
    name = "provider"
    # Every run() stages sealed benchmark inputs. Only providers reviewed as trusted sealed-custody hosts set this
    # (DECISIONS 17 Oct 2026 lium-sealed-data-ban: never Lium or another marketplace GPU).
    sealed_custody_ok = False

    def reserve(self, job: str, name: str, hourly: float, cost_cap: float, hours: float) -> str:
        raise NotImplementedError

    def attach(self, reservation: str, job: str, pod_id: str, hourly: float) -> None:
        raise NotImplementedError

    def release(self, job: str, pod_id: str | None, reservation: str | None) -> None:
        raise NotImplementedError

    def preflight(self, gpu, recipe, benchmarks, capacity_remaining=pod_capacity.MAX_REFUSALS, allow_two_gpu=False):
        return None

    def create(self, gpu: str, ttl_hours: float, budget: float, max_hourly: float | _ConfiguredCeiling = CONFIG_CEILING) -> dict:
        raise NotImplementedError

    def exec(self, pod_id: str, command: list[str], timeout: int = 600) -> subprocess.CompletedProcess:
        raise NotImplementedError

    def scp_to(self, pod_id: str, local: str, remote: str, timeout: int = 900) -> None:
        raise NotImplementedError

    def scp_from(self, pod_id: str, remote: str, local: str) -> None:
        raise NotImplementedError

    def rm(self, pod_id: str) -> None:
        raise NotImplementedError

    def ps_ids(self) -> set[str]:
        raise NotImplementedError


def _run_cli(argv: list[str], timeout: int = 600, input_text: str | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(argv, input=input_text, text=True, capture_output=True, timeout=timeout, check=False)


def _original_aplomb_cheaper_quote(order_id, gpu, count, recipe, benchmarks, rate):
    """Exact original paid recipe only; account at .65 while accepting cheaper actual rent."""
    if (order_id != 'acad951a-1b9d-4f3c-a449-350d1c04bd23' or gpu != 'RTX5090'
            or type(count) is not int or count != 1
            or tuple(benchmarks) != ('jevbench', 'imagejevbench')
            or type(rate) not in (int, float) or not math.isfinite(rate) or not 0 < rate <= .65):
        return False
    try:
        fingerprint = hashlib.sha256(json.dumps(recipe, sort_keys=True,
            separators=(',', ':'), allow_nan=False).encode()).hexdigest()
    except (ValueError, TypeError):
        return False
    return fingerprint == '9d036d56462878a0f5a011bd028c4cd2fa36314a34335518b877ca92b95de511'


class LiumProvider(Provider):
    """Lium via the `lium` CLI (same commands the manual runs used) + gpu-pod-guard accounting."""

    name = "lium"

    def __init__(self, order_id=None):
        self._order_id = order_id

    def reserve(self, job, name, hourly, cost_cap, hours):
        result = _run_cli([str(GUARD), "reserve", "--job", job, "--provider", "lium",
                           "--name", name, "--hourly-price", str(caps().max_hourly_usd),
                           "--max-hourly-price", str(caps().max_hourly_usd), "--cost-cap", str(cost_cap),
                           "--runtime-hours", str(hours)], timeout=60)
        if result.returncode:
            raise PodCapacityError(f"guard reserve failed: {result.stderr.strip()[-200:]}")
        match = re.search(r"gpu-[0-9a-f]{24}", result.stdout)
        if not match:
            raise PodCapacityError("guard reserve returned no reservation id")
        return match.group(0)

    def attach(self, reservation, job, pod_id, hourly):
        result = _run_cli([str(GUARD), "attach", "--reservation-id", reservation, "--job", job,
                           "--provider", "lium", "--pod-id", pod_id, "--hourly-price", str(hourly)],
                          timeout=60)
        if result.returncode:
            raise PodRunError(f"guard attach failed: {result.stderr.strip()[-200:]}")

    def release(self, job, pod_id, reservation):
        argv = [str(GUARD), "release", "--job", job, "--reason", "measurement finished"]
        if reservation:
            argv += ["--reservation-id", reservation]
        if pod_id:
            argv += ["--pod-id", pod_id]
        result = _run_cli(argv, timeout=60)
        if result.returncode:
            raise PodRunError('guard release failed')

    def preflight(self, gpu, recipe, benchmarks, capacity_remaining=pod_capacity.MAX_REFUSALS, allow_two_gpu=False):
        self._placement = None
        counts = [1]
        if allow_two_gpu and recipe['kind'] == 'http_typesafe' and recipe['min_vram_gb'] == 96 and gpu == 'RTXPRO6000' and tuple(benchmarks) == ('jevbench',):
            counts.append(2)
        refusals = []
        counts = counts[:capacity_remaining]
        try:
            for count in counts:
                quote = pod_capacity.quote(gpu, count, _run_cli, LIUM, _attempt_rate(recipe))
                if quote.get('refused'):
                    refusals.append(quote)
                    continue
                if ((recipe['kind'] == 'aplomb_native' or 'imagejevbench' in benchmarks)
                        and quote['hourly_usd'] != recipe.get('hourly_usd')
                        and not _original_aplomb_cheaper_quote(self._order_id, gpu, count, recipe, benchmarks, quote['hourly_usd'])):
                    raise measurement_dispatch.OperationalHold('gpu_pod_quote_changed')
                self._placement = quote
                return {'quote': quote, 'refusals': refusals, 'quote_count': len(refusals) + 1}
        except pod_capacity.CapacityEvidenceError as exc:
            raise measurement_dispatch.OperationalHold('gpu_pod_quote_changed') from exc
        return {'quote': None, 'refusals': refusals, 'quote_count': len(refusals)}

    def create(self, gpu, ttl_hours, budget, max_hourly=CONFIG_CEILING):
        ceiling = caps().max_hourly_usd
        if max_hourly is CONFIG_CEILING:
            max_hourly = ceiling
        if type(max_hourly) not in (int, float) or not 0 < max_hourly <= ceiling:
            raise PodRunError('invalid provider price ceiling')
        before = self.ps_ids()
        placement = getattr(self, '_placement', None)
        if placement:
            if (placement['gpu'] != gpu or (datetime.now(timezone.utc) - datetime.fromisoformat(placement['quoted_at'])).total_seconds() > 120):
                raise measurement_dispatch.OperationalHold('gpu_pod_quote_changed')
            argv = [sys.executable, str(ROOT / 'lium_bounded_up.py'), gpu, str(placement['gpu_count']),
                    str(ttl_hours), str(budget), str(max_hourly)]
        else:
            argv = [sys.executable, str(ROOT / 'lium_bounded_up.py'), gpu, '1',
                    str(ttl_hours), str(budget), str(max_hourly)]
        started = datetime.now(timezone.utc).isoformat()
        result = _run_cli(argv, timeout=900)
        if result.returncode:
            after = self.ps_ids()
            if after != before:
                raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain')
            # A listing alone cannot authenticate a refusal. Only the CLI's
            # pre-rent selection failure plus its exact provider audit qualifies.
            try:
                envelopes = []
                decoder = json.JSONDecoder()
                for match in re.finditer(r'\{', result.stderr):
                    try:
                        value, _ = decoder.raw_decode(result.stderr[match.start():])
                        if isinstance(value, dict) and value.get('ok') is False:
                            envelopes.append(value)
                    except ValueError:
                        pass
                if len(envelopes) != 1 or envelopes[0].get('error', {}).get('code') != 'node_selection_failed':
                    raise pod_capacity.CapacityEvidenceError('ambiguous provider create failure')
                request = envelopes[0].get('data', {}).get('request_id')
                event = pod_capacity.audit_refusal(_run_cli, LIUM, request, started)
            except (pod_capacity.CapacityEvidenceError, ValueError, TypeError) as exc:
                raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain') from exc
            error = PodCapacityError('authenticated provider refused before allocation')
            error.proof = {'phase': 'create_refused', 'event': event, 'started_at': started}
            error.before_ids, error.after_ids = before, after
            raise error
        # `up -y --json` prints the pod as JSON (dict or one-item list); progress lines may
        # surround it. The keys match `lium ps --format json` (id, huid, price_per_hour).
        pod = None
        # Some builds print the pod JSON to stderr behind the progress output; parse both.
        text = result.stdout + "\n" + result.stderr
        start = min((i for i in (text.find("{"), text.find("[")) if i >= 0), default=-1)
        end = max(text.rfind("}"), text.rfind("]")) + 1
        for candidate in (result.stdout, result.stderr, text, text[start:end] if 0 <= start < end else ""):
            try:
                value = json.loads(candidate)
            except (json.JSONDecodeError, TypeError):
                continue
            if isinstance(value, dict) and isinstance(value.get('pod'), dict):
                value = value['pod']
            if isinstance(value, list) and len(value) == 1 and isinstance(value[0], dict):
                value = value[0]
            if isinstance(value, dict) and (value.get("id") or value.get("huid")):
                pod = value
                break
        if pod is None:
            # This build reports the ready pod as wrapped text:
            # "Pod <huid> (name: <node>, id:\n<uuid>) ready" — the uuid may be on the next line.
            match = re.search(r"Pod ([A-Za-z0-9_-]+) \(name:[^)]*?id:\s*([0-9a-f]{8}(?:-[0-9a-f]{4,})+)\)", text)
            if match:
                pod = {"huid": match.group(1), "id": match.group(2)}
        if pod is None or not (pod.get("id") or pod.get("pod_id") or pod.get("huid")):
            # `up` printed nothing parseable. Exactly one new pod in ps means it is the one
            # this call created — adopt it by exact id (state-saved/attached/torn down as
            # usual). Zero means nothing came up. Two or more: never remove anything, since
            # another job's concurrently created pod would be among them; surface the ids.
            # A global listing delta cannot prove which concurrent job owns a pod.
            # Successful create with no authenticated ID is always uncertainty.
            uncertain = measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain')
            uncertain.candidate_pod_ids = sorted(self.ps_ids() - before)
            raise uncertain
        pod_id = pod.get("id") or pod.get("pod_id")
        try:
            if str(uuid.UUID(str(pod_id))) != pod_id or pod_id in before:
                raise ValueError('pod id not a new exact UUID')
        except (ValueError, TypeError, AttributeError):
            raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain') from None
        hourly = pod.get("price_per_hour") or pod.get("hourly_price") or pod.get("price")
        count = pod.get('gpu_count')
        invalid_metadata = False
        if hourly is None or count is None:
            look = _run_cli([str(LIUM), "ps", pod_id, "--format", "json"], timeout=60)
            try:
                if look.returncode:
                    raise ValueError('exact pod metadata lookup failed')
                value = json.loads(look.stdout)
                if isinstance(value, dict) and isinstance(value.get('pod'), dict):
                    value = value['pod']
                row = value[0] if isinstance(value, list) and len(value) == 1 else value
                if not isinstance(row, dict) or row.get('id') != pod_id:
                    raise ValueError('exact pod metadata identity differs')
                hourly = row.get("price_per_hour") or row.get("hourly_price") or row.get("price")
                count = row.get('gpu_count')
            except (ValueError, TypeError):
                invalid_metadata = True
        if type(count) is not int or count < 1:
            invalid_metadata = True
        try:
            rate = float(hourly) if not isinstance(hourly, bool) else None
        except (TypeError, ValueError):
            rate = None
        return {"pod_id": pod_id, "huid": str(pod.get("huid", "")), "gpu": gpu,
                "gpu_count": count, "hourly_usd": rate, 'metadata_invalid': invalid_metadata}

    def exec(self, pod_id, command, timeout=600):
        # `lium exec <pod> "cmd"` takes ONE command string; join the argv safely.
        result = _run_cli([str(LIUM), "exec", pod_id, shlex.join(command)], timeout=timeout + 60)
        # lium exec prepends a "Executing on <node>" line to stdout; it is not pod output.
        result.stdout = "".join(line for line in result.stdout.splitlines(keepends=True)
                                if not line.startswith("Executing on "))
        return result

    def scp_to(self, pod_id, local, remote, timeout=900):
        result = _run_cli([str(LIUM), "scp", pod_id, local, remote], timeout=timeout)
        if result.returncode:
            raise PodRunError(f"scp upload failed: {result.stderr.strip()[-200:]}")

    def scp_from(self, pod_id, remote, local):
        result = _run_cli([str(LIUM), "scp", pod_id, remote, local, "-d"], timeout=900)
        if result.returncode:
            raise PodRunError(f"scp download failed: {result.stderr.strip()[-200:]}")

    def rm(self, pod_id):
        # --yes is required non-interactively; without it rm asks on stdin and removes nothing.
        result = _run_cli([str(LIUM), "rm", pod_id, "--yes"], timeout=300)
        if result.returncode:
            raise PodRunError('provider removal failed')

    def ps_ids(self):
        result = _run_cli([str(LIUM), "ps", "--format", "json"], timeout=60)
        if result.returncode:
            raise PodRunError('provider listing failed')
        try:
            pods = json.loads(result.stdout)
            if not isinstance(pods, list) or any(not isinstance(p, dict) or not (p.get('id') or p.get('pod_id')) for p in pods):
                raise ValueError('invalid provider listing')
            return {str(p.get("id") or p.get("pod_id")) for p in pods}
        except (json.JSONDecodeError, ValueError):
            raise PodRunError('provider listing invalid') from None


class RunPodProvider(Provider):
    """Documented stub: a second provider is future work; for now it reports no capacity."""

    name = "runpod"

    def create(self, gpu, ttl_hours, budget, max_hourly=CONFIG_CEILING):
        raise measurement_dispatch.OperationalHold("gpu_pod_capacity")


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------

def _stage_tarball(staging: dict[str, bytes]) -> Path:
    tmp = tempfile.NamedTemporaryFile(prefix="fastlane-pod-", suffix=".tar", delete=False)
    with tarfile.open(fileobj=tmp, mode="w") as tar:
        for name, content in staging.items():
            info = tarfile.TarInfo(name)
            info.size = len(content)
            info.mode = 0o755 if name.endswith((".sh", ".py")) else 0o644
            tar.addfile(info, io.BytesIO(content))
    tmp.close()
    return Path(tmp.name)


def _checked_text(pin) -> bytes:
    return measurement_dispatch.checked(pin).read_bytes()


def build_staging(recipe, pins, code_tar: bytes, benchmarks=('jevbench',)) -> dict[str, bytes]:
    """Everything the pod sees, assembled on the host from pinned inputs only."""
    profile = pins["profile"]
    staging: dict[str, bytes] = {"work/input/recipe.json": json.dumps(recipe, indent=2).encode(),
                                 "work/input/services.sh": render_services_sh(recipe).encode()}
    for relative in ("run_v15.py", "jevbench/adapters/base.py", "jevbench/adapters/typesafe.py"):
        staging[f"work/harness/{relative}"] = _checked_text(profile["code"][relative])
    for relative in ("jevbench/__init__.py", "jevbench/adapters/__init__.py"):
        staging[f"work/harness/{relative}"] = b""
    for relative in ("pod_drivers/pod_driver.py", "pod_drivers/pod_entry.sh", "pod_drivers/scored_marker.py"):
        dest = relative.split("/", 1)[1]
        staging[f"work/driver/{dest}"] = _checked_text(profile["code"][relative])
    if 'jevbench' in benchmarks:
        items = measurement_dispatch.checked(profile["inputs"]["jevbench"]["items"])
        staging["work/inputs/items.jsonl"] = items.read_bytes()
        if profile.get("method") == "jevbench-v16":
            if profile["inputs"]["jevbench"]["count"] != 1500:
                raise measurement_dispatch.OperationalHold("v16_input_count_invalid")
            staging["work/input/text-config.json"] = json.dumps({"method": "jevbench-v16", "count": 1500}).encode()
    staging["work/code.tar"] = code_tar
    if recipe.get('image') == 'docker.io/underlabsai/decisor-sglang@sha256:60aee212ef25b0d303213b1c144b32f01403191b923d93d09a610770f8a6ad60':
        import decisor_runtime_preflight
        decisor_runtime_preflight.recipe_shape(recipe)
        staging['work/driver/decisor_shim.py'] = decisor_runtime_preflight.shim_bytes()
    if recipe['kind'] == 'aplomb_native' or 'imagejevbench' in benchmarks:
        if set(benchmarks) - {'jevbench', 'imagejevbench'} or len(set(benchmarks)) != len(benchmarks):
            raise measurement_dispatch.OperationalHold('unsupported_order_runtime')
        for name in ('pod_order_driver.py', 'native_image.py', 'aplomb_loader.py'):
            staging['work/driver/' + name] = _checked_text(profile['code']['pod_drivers/' + name])
        config = {'benchmarks': list(benchmarks),
                  'counts': {name: profile['inputs'][name]['count'] for name in benchmarks}}
        staging['work/input/run-config.json'] = json.dumps(config).encode()
        if 'imagejevbench' in benchmarks:
            mounts, _, _ = measurement_dispatch.input_mounts(profile, 'imagejevbench')
            for root, destination in mounts:
                for path in sorted(root.rglob('*')):
                    if path.is_file():
                        staging['work' + destination + '/' + path.relative_to(root).as_posix()] = path.read_bytes()
    return staging


def export_source(job_dir: Path, commit: str, tree: str, source: str = 'code') -> bytes:
    return execution_source.export_bound_source({'source': source, 'commit': commit, 'tree': tree}, job_dir)


WEIGHTS_SNIPPET = (
    "import sys; from huggingface_hub import snapshot_download; "
    "snapshot_download(repo_id=sys.argv[1], revision=sys.argv[2], local_dir=sys.argv[3], "
    "local_dir_use_symlinks=False)"
)


PINNED_WEIGHTS_SNIPPET = (
    "import sys; from huggingface_hub import snapshot_download; "
    "snapshot_download(repo_id=sys.argv[1], revision=sys.argv[2], local_dir=sys.argv[3], "
    "allow_patterns=sys.argv[4:], token=False)"
)


def _note_capacity_offer(state, provider, gpu_choice, exc):
    """Remember the cheapest offer any provider quoted but we could not take (cap/capacity), for the T-24h handoff."""
    price = getattr(exc, 'offer_usd_h', None)
    if type(price) not in (int, float) or not 0 < price < 1000:
        return
    best = state.get('cheapest_offer')
    if not isinstance(best, dict) or type(best.get('hourly_usd')) not in (int, float) or price < best['hourly_usd']:
        state['cheapest_offer'] = {'provider': getattr(provider, 'name', 'provider'), 'gpu': gpu_choice[0],
                                   'hourly_usd': round(float(price), 4), 'at': datetime.now(timezone.utc).isoformat()}


def _exec(provider, pod_id, command, timeout=600):
    result = provider.exec(pod_id, command, timeout=timeout)
    if result.returncode:
        raise PodRunError(f"pod exec failed ({command[0]}): {(result.stderr or result.stdout).strip()[-300:]}")
    return result


def _teardown(provider, job, pod_id, reservation, alert):
    problems = []
    try:
        provider.rm(pod_id)
    except Exception as exc:  # noqa: BLE001
        problems.append(f"rm: {type(exc).__name__}")
    try:
        if pod_id in provider.ps_ids():
            problems.append("pod still listed in ps")
    except Exception as exc:  # noqa: BLE001
        problems.append(f"ps check: {type(exc).__name__}")
    if not problems:
        try:
            provider.release(job, pod_id, reservation)
        except Exception as exc:  # noqa: BLE001
            problems.append(f"guard release: {type(exc).__name__}")
    if problems and alert:
        alert("🚨 DRINGEND\n\n- A fast-lane GPU pod teardown failed: " + "; ".join(problems)
              + f". Pod {pod_id}. Check `lium ps` and remove it by exact id if it is still there.\n  Time: 5 minutes")
    if problems:
        raise measurement_dispatch.OperationalHold('gpu_pod_teardown_uncertain')


def _lifecycle(provider, job, recipe, staging_path, output, state, gpu_choice, ttl, budget,
               alert, save_state, benchmarks=('jevbench',), quote_budget=None, expected_rows=EXPECTED_ROWS, pre_upload_gate=None, allocation_gate=None, runtime_preflight=None, *, job_dir=None, image_context_provider=None, weights_streamer=None, native_code_archive=None, candidate_pins=None, catalogue_selected=False, catalogue_readiness=None, public_staging_path=None, starlord_v24_repeat=False, starlord_4b_repeat=False, fin03=None):
    """One pod attempt; raises PodRunError on any step failure (teardown still runs)."""
    import starlord_27b_v25_runtime_supplement
    import vlx_decide_v11_runtime_supplement
    import starlord_4b_v24_runtime_supplement
    import starlord_4b_v26_runtime_supplement as starlord_v26

    exact_starlord_v26 = starlord_v26.active(job_dir or job, recipe)
    from scoped_native_topup import ScopedTopUp
    from starlord_4b_v25_runtime_supplement import ParisRecovery

    if getattr(runtime_preflight, 'supplemented', False):
        import ryotide_runtime_supplement
        if type(allocation_gate) is ScopedTopUp:
            allocation_gate.recovery_bounds(job_dir, state, ttl, budget)
        else:
            ryotide_runtime_supplement.recovery_bounds(job_dir, state, ttl, budget)
    pod_id = None
    reservation = None
    strands_io = None
    quote_budget = {'remaining': 2} if quote_budget is None else quote_budget
    if catalogue_readiness is not None and ttl * 3600 <= HOST_RUN_RESERVE_S:
        raise measurement_dispatch.OperationalHold('decisio_readiness_ttl_margin_insufficient')
    if "host_staging" in recipe and ttl < HOST_MIN_TTL_HOURS:
        # Original caps leave this attempt too little TTL for build + stream + run: hold before any quote/reserve/create.
        raise measurement_dispatch.OperationalHold("host_staging_ttl_too_short")
    import strands_decider_e2b_runtime_supplement
    strands_e2b = strands_decider_e2b_runtime_supplement.active(job_dir or job, recipe)
    lease_hours = ttl
    if strands_e2b:
        lease_hours += strands_decider_e2b_runtime_supplement.CLEANUP_HOURS
    try:
        if fin03 is not None:
            pod_id, reservation = fin03.open(job, state, save_state, ttl, budget, recipe, candidate_pins)
        else:
            attempts = state.get('creation_attempts', 0)
            try:
                allocations = pod_capacity.allocation_count(state, PODS_DIR)
                limit = allocation_gate('check', state) if allocation_gate is not None else caps().max_pod_allocations
                if catalogue_readiness is not None:
                    limit = min(limit, 1)
                ceiling = (allocation_gate.allowed_total if type(allocation_gate) in (ScopedTopUp, ParisRecovery)
                           else pod_capacity.MAX_ALLOCATIONS)
                if type(limit) is not int or not 1 <= limit <= ceiling:
                    raise PodRunError('invalid trusted allocation limit')
                if allocations >= limit:
                    raise PodRunError('original per-order fresh-pod retry budget exhausted')
                recipe_binding = hashlib.sha256(json.dumps(
                    {'recipe': recipe, 'benchmarks': list(benchmarks)}, sort_keys=True).encode()).hexdigest()
                allow_two = state.get('two_gpu_placement_recipe_sha256') == recipe_binding
                if quote_budget['remaining'] <= 0:
                    error = PodCapacityError('original per-run read-only quote budget exhausted')
                    error.read_only_preflight = True
                    raise error
                selection = provider.preflight(gpu_choice[0], recipe, benchmarks,
                    quote_budget['remaining'], allow_two)
                if selection is not None:
                    used = selection.get('quote_count', len(selection['refusals']) + (1 if selection['quote'] else 0))
                    if type(used) is not int or not 0 < used <= quote_budget['remaining']:
                        raise pod_capacity.CapacityEvidenceError('read-only quote budget differs')
                    quote_budget['remaining'] -= used
                    for proof in selection['refusals']:
                        pod_capacity.store_refusal(state, PODS_DIR, proof)
                        save_state()
                    if selection['quote'] is None:
                        error = PodCapacityError('authenticated preflight proved no capacity')
                        error.read_only_preflight = True
                        raise error
                    state['placement_quote'] = selection['quote']
                    save_state()
            except pod_capacity.CapacityEvidenceError as exc:
                raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain') from exc
            if allocation_gate is not None:
                allocation_gate('before_reserve', state)
            import apus_reflex_runtime_supplement
            apus_rate = apus_reflex_runtime_supplement.attempt_rate(job_dir or job, recipe)  # exact order 7aa24bfa only, else None
            reserve_hourly = strands_decider_e2b_runtime_supplement.MAX_HOURLY_USD if strands_e2b else (
                apus_rate if apus_rate is not None else caps().max_hourly_usd)
            reservation = provider.reserve(job, "pod-measure", reserve_hourly, budget, lease_hours)
            state['creation_attempts'] = attempts + 1
            state['attempt_started_at'] = datetime.now(timezone.utc).isoformat()
            state.pop('torn_down_at', None)
            state['cleanup_uncertain'] = True
            state['attempt_ttl_hours'] = ttl
            state['attempt_reserved_upper_bound_usd'] = lease_hours * _attempt_rate(recipe, job_dir or job)
            extra = allocation_gate.contingency_usd if allocation_gate is not None else 0
            state['attempt_contingency_usd'] = extra
            state['spent_upper_bound_usd'] = state.get('spent_upper_bound_usd', 0.0) + state['attempt_reserved_upper_bound_usd'] + extra
            state['reservation_id'] = reservation
            state['attempt_provider'] = provider.name
            state['input_dispatched'] = False
            state['execution_started'] = False
            state['measurement_completed'] = False
            save_state()
            try:
                if allocation_gate is not None:
                    try:
                        allocation_gate('before_create', state)
                    except Exception:
                        if strands_e2b:
                            # The exact order's reservation remains for audited reconciliation.
                            raise
                        # No create call happened. Release only our reservation; keep
                        # monotonic attempts and full conservative charge/one-use claim.
                        provider.release(job, None, reservation)
                        reservation = None
                        state['cleanup_uncertain'] = False
                        state['torn_down_at'] = datetime.now(timezone.utc).isoformat()
                        save_state()
                        raise
                if strands_e2b:
                    strands_rate = strands_decider_e2b_runtime_supplement.MAX_HOURLY_USD
                    work_budget = budget - strands_decider_e2b_runtime_supplement.CLEANUP_HOURS * strands_rate
                    pod = provider.create(gpu_choice[0], ttl, work_budget, max_hourly=strands_rate)
                elif "host_staging" in recipe or _attempt_rate(recipe, job_dir or job) != caps().max_hourly_usd:
                    # Provider-side price ceiling = the pinned price the charge is accounted at, so the recorded
                    # upper bound holds even for an unclear create or a failed teardown.
                    pod = provider.create(gpu_choice[0], ttl, budget, max_hourly=_attempt_rate(recipe, job_dir or job))
                else:
                    pod = provider.create(gpu_choice[0], ttl, budget)
            except PodCapacityError as exc:
                if strands_e2b:
                    # Never credit a charged attempt or release a reservation from a
                    # generic capacity exception. Reconcile its exact journal first.
                    raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_requires_reconciliation') from exc
                proof = getattr(exc, 'proof', None)
                if isinstance(provider, LiumProvider) and proof is None:
                    raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain') from exc
                # Release must be confirmed before creating an immutable credit.
                provider.release(job, None, reservation)
                reservation = None
                if proof:
                    try:
                        pod_capacity.store_refusal(state, PODS_DIR, proof, attempt=attempts + 1,
                            before=exc.before_ids, after=exc.after_ids, released=True)
                    except pod_capacity.CapacityEvidenceError as evidence_error:
                        raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain') from evidence_error
                state['cleanup_uncertain'] = False
                state['spent_upper_bound_usd'] -= state['attempt_reserved_upper_bound_usd']
                state['attempt_reserved_upper_bound_usd'] = 0.0
                state['torn_down_at'] = datetime.now(timezone.utc).isoformat()
                save_state()
                raise
            pod_id = pod["pod_id"]
            hourly = pod.get("hourly_usd")
            state.update(pod_id=pod_id, gpu=pod.get("gpu", gpu_choice[0]),
                         hourly_usd=hourly, reservation_id=reservation,
                         created_at=datetime.now(timezone.utc).isoformat())
            save_state()  # persist immediately: a crashed process must find this pod by exact id
            if pod.get('metadata_invalid'):
                raise measurement_dispatch.OperationalHold('gpu_pod_quote_changed')
            if strands_e2b:
                strands_decider_e2b_runtime_supplement.verify_created_pod(pod, state['native_launch'])
            try:
                hourly = float(hourly)
            except (TypeError, ValueError):
                hourly = 0.0
            hourly_cap = strands_decider_e2b_runtime_supplement.MAX_HOURLY_USD if strands_e2b else (
                apus_rate if apus_rate is not None else caps().max_hourly_usd)
            if not 0 < hourly <= hourly_cap:
                raise PodCapacityError(f"pod {pod_id} hourly price {pod.get('hourly_usd')} "
                                       f"exceeds the {hourly_cap} cap")
            if (recipe['kind'] == 'aplomb_native' or 'imagejevbench' in benchmarks) and (
                    hourly > recipe.get('hourly_usd') if 'host_staging' in recipe else hourly != recipe.get('hourly_usd')):
                # Host-staged recipes: the pinned price is the accounted AND provider-side ceiling; a cheaper node is safe
                # (real spend <= recorded spend), a dearer one can never be created. Other recipes keep exact equality.
                raise measurement_dispatch.OperationalHold('gpu_pod_quote_changed')
            placement = state.get('placement_quote') if selection is not None else None
            if placement and (hourly != placement['hourly_usd'] or pod.get('gpu_count') != placement['gpu_count']):
                raise measurement_dispatch.OperationalHold('gpu_pod_quote_changed')
            provider.attach(reservation, job, pod_id, hourly)
            if exact_starlord_v26:
                starlord_v26.require_gpu(provider, pod_id)
            if starlord_4b_repeat:
                starlord_4b_v24_runtime_supplement.require_repeat_gpu(provider, pod_id)
            if type(allocation_gate) is ScopedTopUp:
                allocation_gate.bind_created_hardware(provider, pod_id, state)
                save_state()
        image = recipe["image"]
        weights_image = None
        if "host_staging" in recipe:
            if weights_streamer is None:
                raise PodRunError("weights_streamer_not_configured")
            image = _build_host_image(provider, pod_id, recipe, job_dir, image_context_provider, state, save_state)
        else:
            _exec(provider, pod_id, ["docker", "pull", image], timeout=1800)
            inspect = _exec(provider, pod_id, ["docker", "image", "inspect", image,
                                               "--format", "{{json .RepoDigests}}"])
            if image.split("@", 1)[1] not in inspect.stdout:
                raise PodRunError("pulled image digest does not match the pin")
            if strands_e2b:
                state['runtime_supplement'] = strands_decider_e2b_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import standardone_runtime_supplement
            if standardone_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline build of the documented stack on the pinned base, before weights/inputs.
                state['runtime_supplement'] = standardone_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import krino_runtime_supplement
            if krino_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline build of Krino's pinned serving closure before weights/inputs.
                state['runtime_supplement'] = krino_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import torchcast_runtime_supplement
            if torchcast_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline build of Torchcast's documented torch 2.9.1/fla stack before weights/inputs.
                state['runtime_supplement'] = torchcast_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import lychee_runtime_supplement
            if lychee_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline build of Lychee-27B's documented torch 2.14/transformers 5.17/fla stack.
                state['runtime_supplement'] = lychee_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import jeva_runtime_supplement
            if jeva_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline build of Jeva-4B's documented torch 2.9.1/transformers 5.17/peft/fla stack
                # plus the receipted host-side head.safetensors conversion.
                state['runtime_supplement'] = jeva_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import cue_reflex_runtime_supplement
            if cue_reflex_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline build of CueReflex-E4B's torch 2.9.1/transformers 5.20/peft 0.21.2/fastapi stack
                # plus the receipted no-unpickle head.safetensors conversion.
                state['runtime_supplement'] = cue_reflex_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import sieve_runtime_supplement
            if sieve_runtime_supplement.active(job_dir or job, recipe):
                # Exact-order offline candidate: torch 2.9.1 / transformers 5.17 / peft 0.21.2 / accelerate 1.15.
                # Public wheels only; native preflight must establish Sieve letters correctness and fit.
                state['runtime_supplement'] = sieve_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import wps_decision_runtime_supplement
            if wps_decision_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of wps-decision-1's recorded transformers 5.17/accelerate/numpy stack on the
                # official torch 2.14.0+cu130 image; the customer's d3_server.py is mounted unchanged.
                state['runtime_supplement'] = wps_decision_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import minimodels_decision_runtime_supplement
            if minimodels_decision_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of Minimodels Decision 1.0's documented stack (transformers 5.23 and pip's commit-date
                # releases) on the author's digest-pinned torch 2.7.0+cu128 runtime image; the customer's serve_torch_jev.py is mounted unchanged.
                state['runtime_supplement'] = minimodels_decision_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import minimodels_hard_candy_runtime_supplement
            if minimodels_hard_candy_runtime_supplement.supplement_active(job_dir or job, recipe):
                # Fixed-order offline builder of Minimodels Decision 1 hard-candy's documented Skyfall stack (MLX 0.32.4 CUDA, Rust,
                # pinned FetchContent sources) on the author's digest-pinned CUDA 12.8.1 devel base; /code/skyfall is compiled in the run container.
                # supplement_active() also admits a host-registry order (fastlane-admit); the TTL-bounded run wait below stays exact-order.
                state['runtime_supplement'] = minimodels_hard_candy_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import starlord_runtime_supplement
            if starlord_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of Starlord-27B-preview's recorded transformers 5.3 stack (plus three stdlib-only
                # decision_index files) on the official torch 2.10.0+cu130 image; the customer's serve_systemone.py is mounted unchanged.
                state['runtime_supplement'] = starlord_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import starlord_v2_runtime_supplement
            if starlord_v2_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of Starlord-27B-v2.0-preview's recorded stack: the reviewed v1 transformers 5.3 overlay
                # plus the official flash-attn 2.8.3 release wheel; the customer's serve_systemone.py is mounted unchanged.
                state['runtime_supplement'] = starlord_v2_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import starlord_v22_runtime_supplement
            if starlord_v22_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline build of Starlord-4B/27B-v2.2-preview's recorded stack on the official torch 2.9.0+cu128 image:
                # the reviewed v2 transformers 5.3 overlay (cp311), the README's causal-conv1d 1.7.0 release wheel and flash-attn 2.8.3
                # compiled from its pinned PyPI sdist; the customer's serve_systemone.py is mounted unchanged.
                state['runtime_supplement'] = starlord_v22_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import starlord_v24_runtime_supplement
            if starlord_v24_repeat or (Path(job_dir or job).name == starlord_v24_runtime_supplement.ORDER
                                       and starlord_v24_runtime_supplement.active(job_dir or job, recipe)):
                if starlord_v24_repeat and image != recipe['image']:
                    raise measurement_dispatch.OperationalHold('runtime_supplement_conflict')
                state['runtime_supplement'] = starlord_v24_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            if starlord_27b_v25_runtime_supplement.active(job_dir or job, recipe):
                if image != recipe["image"]:
                    raise measurement_dispatch.OperationalHold("runtime_supplement_conflict")
                state["runtime_supplement"] = starlord_27b_v25_runtime_supplement.build(provider, pod_id)
                image = state["runtime_supplement"]["effective_image"]
                save_state()
            import starlord_27b_v26_runtime_supplement
            import starlord_4b_v25_runtime_supplement

            for supplement in (starlord_27b_v26_runtime_supplement, starlord_4b_v25_runtime_supplement):
                if supplement.active(job_dir or job, recipe):
                    if image != recipe["image"]:
                        raise measurement_dispatch.OperationalHold("runtime_supplement_conflict")
                    state["runtime_supplement"] = supplement.build(provider, pod_id)
                    image = state["runtime_supplement"]["effective_image"]
                    save_state()
            if starlord_4b_repeat or starlord_4b_v24_runtime_supplement.active(job_dir or job, recipe):
                if image != recipe['image']:
                    raise measurement_dispatch.OperationalHold('runtime_supplement_conflict')
                context = (starlord_4b_v24_runtime_supplement.REPEAT_CONTEXT if starlord_4b_repeat
                           else starlord_4b_v24_runtime_supplement.CONTEXT)
                state['runtime_supplement'] = starlord_4b_v24_runtime_supplement.build(provider, pod_id, context=context)
                image = state['runtime_supplement']['effective_image']
                save_state()
            if exact_starlord_v26:
                if image != recipe["image"]:
                    raise measurement_dispatch.OperationalHold("runtime_supplement_conflict")
                state["runtime_supplement"] = starlord_v26.build(provider, pod_id)
                image = state["runtime_supplement"]["effective_image"]
                save_state()
            import vlx_decide_runtime_supplement
            if vlx_decide_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of VLX-Decide-1.0-27B's recorded stack on the official torch 2.10.0+cu126 image:
                # transformers 5.17 / fla 0.5.2 wheels, the causal-conv1d 1.7.0 cu12torch2.10 cp312 release wheel and Triton 3.8.0;
                # the customer's vlx_decide_server.py is mounted unchanged.
                state['runtime_supplement'] = vlx_decide_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            if vlx_decide_v11_runtime_supplement.active(job_dir or job, recipe):
                if image != recipe["image"]:
                    raise measurement_dispatch.OperationalHold("runtime_supplement_conflict")
                state["runtime_supplement"] = vlx_decide_v11_runtime_supplement.build(provider, pod_id)
                image = state["runtime_supplement"]["effective_image"]
                save_state()
            import apus_reflex_runtime_supplement
            if apus_reflex_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of APUS_Reflex2.2's recorded stack on the official vllm/vllm-openai v0.33.0 image
                # (vllm 0.33.0, torch 2.14.0+cu130, triton 3.8.0, transformers 5.20.2 already in the base): pydantic 2.14.3 and
                # pydantic-core 2.50.4 wheels only; the customer's runtime/server.py is mounted unchanged.
                state['runtime_supplement'] = apus_reflex_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import karpo_decision_runtime_supplement
            if karpo_decision_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of Karpo-Decision-31B's recorded transformers 5.21 stack on the official
                # torch 2.14.1+cu130 image; the customer's karpo_decision.serve.server is mounted unchanged.
                state['runtime_supplement'] = karpo_decision_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import chon_runtime_supplement
            if chon_runtime_supplement.supplement_active(job_dir or job, recipe):
                # Fixed-order offline build of Chon-1.0-12B's documented torch 2.9.1/transformers 5.20/peft 0.18.1
                # /fastapi stack for the customer's own chon.serve. supplement_active() also admits a host-registry
                # order; the exact-order TTL/rate/wait exceptions elsewhere in this file stay on active().
                state['runtime_supplement'] = chon_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import quyet_runtime_supplement
            if quyet_runtime_supplement.active(job_dir or job, recipe):
                # Fixed-order offline overlay of Quyet 1.2's documented transformers 5.17/accelerate stack on the official
                # torch 2.14.0+cu130 image; the customer's quyet package is mounted unchanged and run in process (quyet:load).
                state['runtime_supplement'] = quyet_runtime_supplement.build(provider, pod_id)
                image = state['runtime_supplement']['effective_image']
                save_state()
            import catalogue_runtime_supplement
            if catalogue_selected or (job_dir is not None and catalogue_runtime_supplement.selected(job_dir)):
                # Data-admitted catalogue overlay: locked wheels fetched by hash on the pod, offline build, before weights/inputs.
                if image != recipe["image"]:
                    raise measurement_dispatch.OperationalHold('runtime_supplement_conflict')
                if job_dir is None:
                    raise measurement_dispatch.OperationalHold(catalogue_runtime_supplement.HOLD)
                state['runtime_supplement'] = catalogue_runtime_supplement.build(provider, pod_id, job_dir, recipe, state)
                image = state['runtime_supplement']['effective_image']
                # Pinned weights are fetched (network on) with the catalogue's reviewed downloader image, never with
                # the order overlay image, so no order-locked wheel runs with network.
                weights_image = state['runtime_supplement']['download_image']
                save_state()
        if runtime_preflight is not None:
            state['runtime_preflight'] = runtime_preflight(provider, pod_id)
            save_state()
            if isinstance(state['runtime_preflight'], dict) and 'effective_image' in state['runtime_preflight']:
                import ryotide_runtime_supplement
                image = ryotide_runtime_supplement.effective_image(job_dir or job, recipe, state['runtime_preflight'])
                if not callable(getattr(runtime_preflight, 'after_weights', None)):
                    raise PodRunError('supplement requires pre-input native proof')
        if Path(job_dir or job).name == '3687485f-5a51-4964-bd9a-73973f3494d7':
            if not callable(getattr(runtime_preflight, 'after_weights', None)):
                raise PodRunError('Decisor requires fixed native pre-input proof')
        if "host_staging" in recipe:
            _stream_host_weights(provider, pod_id, recipe, weights_streamer)
            import aplomb_5090_preflight
            if aplomb_5090_preflight.active(state.get('request_id'), recipe):
                try:
                    state['aplomb_candidate_preinput_proof'] = aplomb_5090_preflight.run(
                        provider, pod_id, recipe, candidate_pins, image, _exec)
                except aplomb_5090_preflight.ProofError:
                    raise measurement_dispatch.OperationalHold('aplomb_candidate_preinput_proof_failed') from None
                save_state()
        else:
            for entry in recipe["weights"]:
                target = f"/models/{entry['dir']}"
                # This order uses only the trusted base for networked acquisition.
                # Keep the author's wheel and unrelated Hub objects out of that process.
                if strands_e2b:
                    download_image = recipe["image"]
                    snippet = PINNED_WEIGHTS_SNIPPET
                    patterns = sorted(entry["sha256"])
                else:
                    # Catalogue orders: the reviewed downloader image, never the order overlay image.
                    download_image = weights_image or image
                    snippet = WEIGHTS_SNIPPET
                    patterns = []
                _exec(provider, pod_id, ["docker", "run", "--rm", "-v", "/models:/models",
                                         "-e", "HOME=/tmp", "--tmpfs", "/tmp",
                                         "-e", "HF_HUB_DISABLE_TELEMETRY=1",
                                         "-e", "HF_TOKEN=", "--entrypoint", "python3", download_image,
                                         "-c", snippet, entry["repo"], entry["revision"], target, *patterns],
                      timeout=5400)
                for relative, digest in entry["sha256"].items():
                    check = _exec(provider, pod_id, ["sha256sum", f"{target}/{relative}"])
                    if digest not in check.stdout.split():
                        raise PodRunError(f"weight file {entry['dir']}/{relative} sha256 mismatch: "
                                          f"{check.stdout.strip()[-200:]}")
        if isinstance(state.get('runtime_preflight'), dict) and 'effective_image' in state['runtime_preflight']:
            state['runtime_preflight'] = runtime_preflight.after_weights(provider, pod_id, state['runtime_preflight'], native_code_archive)
            save_state()
            import ryotide_runtime_supplement
            image = ryotide_runtime_supplement.effective_image(job_dir or job, recipe, state['runtime_preflight'])
            if state['runtime_preflight'].get('native_proof_accepted') is not True:
                raise PodRunError('native pre-input proof missing')
        if Path(job_dir or job).name == '3687485f-5a51-4964-bd9a-73973f3494d7':
            import decisor_native_preinput
            state['runtime_preflight'] = runtime_preflight.after_weights(provider, pod_id, state['runtime_preflight'], native_code_archive)
            save_state()
            decisor_native_preinput.accepted(job_dir or job, pod_id, recipe, state['runtime_preflight'])
        _exec(provider, pod_id, ["mkdir", "-p", "/work", "/work/out", "/work/code"])
        if strands_e2b:
            strands_io = strands_decider_e2b_runtime_supplement.AttemptIO(
                provider, pod_id, allocation_gate, state, _utcnow, ttl)
        run_command = strands_io.exec if strands_io else lambda command, maximum=600: _exec(
            provider, pod_id, command, timeout=maximum)
        readiness_container = None
        if catalogue_readiness is not None:
            import decisio_catalogue_readiness as decisio
            readiness_container = decisio.start(provider, run_command, pod_id, public_staging_path, image)
            state['catalogue_readiness'] = decisio.prove(
                provider, run_command, pod_id, readiness_container, image,
                state['runtime_supplement'], recipe['weights'], output)
            save_state()
        # Optional trusted context holds the canonical custody lock across upload.
        with pre_upload_gate() if pre_upload_gate is not None else nullcontext():
            if (starlord_v24_repeat or starlord_4b_repeat or exact_starlord_v26
                    or starlord_27b_v25_runtime_supplement.active(job_dir or job, recipe)
                    or vlx_decide_v11_runtime_supplement.active(job_dir or job, recipe)
                    or starlord_4b_v24_runtime_supplement.active(job_dir or job, recipe)):
                provider.verify_cut(pod_id)
            if type(allocation_gate) is ScopedTopUp:
                allocation_gate.check_created_hardware(pod_id, state)
            if "host_staging" in recipe or readiness_container is not None:
                # Checked inside the custody lock, immediately before the sealed transfer becomes durable.
                try:
                    started = datetime.fromisoformat(state['attempt_started_at'])
                    ok = started.tzinfo is not None and (_utcnow() - started).total_seconds() <= ttl * 3600 - HOST_RUN_RESERVE_S
                except (KeyError, TypeError, ValueError):
                    ok = False
                if not ok:
                    if readiness_container is not None:
                        raise measurement_dispatch.OperationalHold('decisio_readiness_ttl_margin_insufficient')
                    raise PodRunError("host_staging_ttl_margin_insufficient")
            if readiness_container is not None:
                input_digest = candidate_pins['profile']['inputs']['jevbench']['items']['sha256']
                if hashlib.sha256(staging_path.read_bytes()).hexdigest() != input_digest:
                    raise measurement_dispatch.OperationalHold('decisio_input_digest_differs')
                decisio.verify(run_command, pod_id, readiness_container, image, state['catalogue_readiness'])
                catalogue_readiness.require_dispatch_authority()
            upload_timeout = 900
            if strands_e2b:
                provider.verify_dispatch_identity(pod_id)
                upload_timeout = strands_io.timeout(upload_timeout, HOST_RUN_RESERVE_S)
            state['input_dispatched'] = True
            save_state()  # dispatch is durable before the first sealed transfer
            if readiness_container is not None:
                provider.scp_to(pod_id, str(staging_path), decisio.PRIVATE_INPUT)
                decisio.require_input_hash(run_command, decisio.PRIVATE_INPUT, input_digest)
                decisio.publish_input(run_command)
            elif strands_e2b:
                provider.scp_to(pod_id, str(staging_path), "/work/stage.tar", timeout=upload_timeout)
            else:
                provider.scp_to(pod_id, str(staging_path), "/work/stage.tar")
        if readiness_container is not None:
            decisio.verify(run_command, pod_id, readiness_container, image, state['catalogue_readiness'])
            mounted_input = f"/proc/{state['catalogue_readiness']['container_pid']}/root/inputs/text/items.jsonl"
            decisio.require_input_hash(run_command, mounted_input, input_digest)
            decisio.clean_output(run_command)
        else:
            run_command(["tar", "-xf", "/work/stage.tar", "-C", "/"])
            run_command(["tar", "-xf", "/work/code.tar", "-C", "/work/code"])
        if strands_io:
            strands_io.timeout(600, strands_decider_e2b_runtime_supplement.RESULT_COLLECTION_RESERVE_S)
        state['execution_started'] = True
        save_state()  # crash after launch is never eligible for automatic scored retry
        if readiness_container is not None:
            run_command(['touch', '/work/readiness-control/start-score'])
        else:
            # Order 0616c39d runs on a 2-GPU VM and measures on ONE GPU; every other order keeps all GPUs.
            run_command(["docker", "run", "-d", "--name", "jev-pod-run", "--gpus",
                                     strands_decider_e2b_runtime_supplement.DOCKER_GPUS if strands_e2b else "all",
                                     "--network", "none", "--shm-size", "16g",
                                     "--tmpfs", "/tmp:exec,size=16g",
                                     "-e", "HOME=/tmp", "-e", "HF_TOKEN=", "-e", "OPENAI_API_KEY=",
                                     "--entrypoint", "bash",
                                     "-v", "/models:/models:ro", "-v", "/work/code:/code:ro",
                                     "-v", "/work/harness:/harness:ro", "-v", "/work/driver:/driver:ro",
                                     *(['-v', '/work/inputs:/inputs/text:ro'] if 'jevbench' in benchmarks else []),
                                     "-v", "/work/input:/input:ro",
                                     *(['-v', '/work/inputs/public:/inputs/public:ro',
                                        '-v', '/work/inputs/sealed:/inputs/sealed:ro'] if 'imagejevbench' in benchmarks else []),
                                     "-v", "/work/out:/output", image, "/driver/pod_entry.sh"])
        scored_container = readiness_container or "jev-pod-run"
        mode = run_command(["docker", "inspect", scored_container, "--format", "{{.HostConfig.NetworkMode}}"])
        network_mode = mode.stdout.strip()
        if network_mode != "none":
            raise PodRunError(f"run container network mode is {network_mode!r}, not 'none'")
        if strands_io:
            actual = run_command(["docker", "inspect", "jev-pod-run", "--format", "{{.Image}}"])
            if actual.stdout.strip() != image:
                raise PodRunError('Strands measurement effective image differs')
        if isinstance(state.get('runtime_preflight'), dict) and 'effective_image' in state['runtime_preflight']:
            actual = _exec(provider, pod_id, ['docker', 'inspect', 'jev-pod-run', '--format', '{{.Image}}'])
            if actual.stdout.strip() != image:
                raise PodRunError('measurement effective image differs')
            state['effective_image'] = image
        state["network_mode"] = network_mode
        if "host_staging" in recipe:
            # Record the actual run-container isolation flags as evidence (no environment values).
            try:
                host = json.loads(_exec(provider, pod_id, ["docker", "inspect", "jev-pod-run",
                                                           "--format", "{{json .HostConfig}}"]).stdout)
                if not isinstance(host, dict):
                    raise ValueError
            except (ValueError, TypeError):
                raise PodRunError("run_container_inspect_invalid") from None
            state["host_staging"]["run_container"] = {key: host.get(key) for key in (
                "NetworkMode", "Binds", "Privileged", "CapAdd", "ReadonlyRootfs", "Devices", "PidMode", "IpcMode", "UsernsMode")}
            state["host_staging"]["run_container"]["env_names"] = _env_names_checked(
                _exec(provider, pod_id, ["docker", "inspect", "jev-pod-run", "--format", "{{json .Config.Env}}"]).stdout)
            save_state()
        import minimodels_hard_candy_runtime_supplement
        if minimodels_hard_candy_runtime_supplement.active(job_dir or job, recipe):
            # A zero/invalid budget must exit to the exact-ID teardown without starting a remote wait.
            wait = minimodels_hard_candy_runtime_supplement.wait_for_container(
                provider, pod_id, state.get('attempt_started_at'), ttl)
        else:
            wait_s = 3600
            import chon_runtime_supplement
            if chon_runtime_supplement.active(job_dir or job, recipe):
                # Chon's longer run uses its remaining TTL rule only for that exact order.
                wait_s = chon_runtime_supplement.run_wait_seconds(state.get('attempt_started_at'), ttl)
            wait = run_command(["docker", "wait", scored_container], maximum=wait_s)
        rc = wait.stdout.strip().splitlines()[-1] if wait.stdout.strip() else ""
        log_command = ["docker", "logs", "--tail", "20000", scored_container]
        logs = (strands_io.exec(log_command, 120, strands_decider_e2b_runtime_supplement.CLEANUP_HANDOFF_S)
                if strands_io else run_command(log_command, 120))
        (output / "pod-driver.log").write_bytes((logs.stdout + logs.stderr).encode(errors="replace"))
        if rc != "0":
            raise PodRunError(f"pod driver exited {rc or 'unknown'}")
        combined = recipe['kind'] == 'aplomb_native' or 'imagejevbench' in benchmarks
        if combined:
            for name in benchmarks:
                target = output / name
                target.mkdir(exist_ok=True)
                if "host_staging" in recipe:
                    _bounded_remote_size(provider, pod_id, f'/work/out/{name}/raw.jsonl', HOST_MAX_RAW_BYTES)
                    _bounded_remote_size(provider, pod_id, f'/work/out/{name}/receipt.json', HOST_MAX_RECEIPT_BYTES)
                provider.scp_from(pod_id, f'/work/out/{name}/raw.jsonl', str(target / 'raw.jsonl'))
                provider.scp_from(pod_id, f'/work/out/{name}/receipt.json', str(target / 'pod-receipt.json'))
                if "host_staging" in recipe and max((len(line) for line in (target / 'raw.jsonl').read_bytes().split(b"\n")), default=0) > HOST_MAX_LINE_BYTES:
                    raise PodRunError("host_output_line_too_long")
                expected = json.loads((target / 'pod-receipt.json').read_text()).get('rows')
                count = (target / 'raw.jsonl').read_bytes().count(b'\n')
                if type(expected) is not int or count != expected:
                    raise PodRunError('incomplete native benchmark output')
            state['measurement_completed'] = True
            save_state()
            return state
        # The pod-side driver receipt is kept as evidence; only our host receipt below owns
        # the canonical receipt.json path.
        if strands_io:
            strands_io.fetch("/work/out/raw.jsonl", output / "raw.jsonl")
            strands_io.fetch("/work/out/receipt.json", output / "pod-receipt.json")
        else:
            provider.scp_from(pod_id, "/work/out/raw.jsonl", str(output / "raw.jsonl"))
            provider.scp_from(pod_id, "/work/out/receipt.json", str(output / "pod-receipt.json"))
        rows = (output / "raw.jsonl").read_bytes().count(b"\n")
        if rows != expected_rows:
            raise PodRunError(f"raw.jsonl has {rows} rows, expected {expected_rows}")
        state['measurement_completed'] = True
        save_state()
        return state
    except Exception as exc:
        if getattr(exc, 'candidate_pod_ids', None):
            state['unidentified_candidate_pod_ids'] = list(exc.candidate_pod_ids)
            save_state()
        if pod_id and state.get('input_dispatched') and not state.get('measurement_completed'):
            if strands_io:
                if state.get('execution_started'):
                    for name in ('raw.jsonl', 'scored-loop-started.json'):
                        try:
                            strands_io.fetch('/work/out/' + name, output / name, maximum=90)
                        except Exception:
                            pass
                state['scored_dispatch_uncertain'] = True
                save_state()
                raise measurement_dispatch.OperationalHold('partial_measurement_requires_reconciliation') from None
            # Preserve every available partial raw. A failed evidence fetch is ambiguity,
            # never evidence that scoring did not begin.
            for name in benchmarks:
                target = output / name if recipe['kind'] == 'aplomb_native' or 'imagejevbench' in benchmarks else output
                target.mkdir(parents=True, exist_ok=True)
                remote = f'/work/out/{name}/raw.jsonl' if target != output else '/work/out/raw.jsonl'
                try:
                    provider.scp_from(pod_id, remote, str(target / 'raw.jsonl'))
                except Exception:
                    pass
            try:
                provider.scp_from(pod_id, '/work/out/scored-loop-started.json', str(output / 'scored-loop-started.json'))
            except Exception:
                pass
            state['scored_dispatch_uncertain'] = True
            save_state()
            raise measurement_dispatch.OperationalHold('partial_measurement_requires_reconciliation') from None
        raise
    finally:
        if fin03 is not None:
            if pod_id:
                fin03.return_attempt(job, state, save_state)
        elif pod_id:
            # Full TTL worst-case charge is durable before create/teardown and is
            # retained until separately authenticated billing reconciliation.
            if strands_e2b:
                state['native_teardown'] = strands_decider_e2b_runtime_supplement.teardown(
                    provider, job, pod_id, reservation, state['native_launch'])
            else:
                _teardown(provider, job, pod_id, reservation, alert)
            ended = datetime.now(timezone.utc)
            # Keep full TTL upper bound: provider billing quantum has not been
            # authenticated. Only a separate reviewed billing reconciliation may
            # reduce this conservative charge; elapsed-time estimates never do.
            state.update(torn_down_at=ended.isoformat(), cleanup_uncertain=False,
                         last_pod_id=pod_id, pod_id=None, attempt_reserved_upper_bound_usd=0.0)
            save_state()
        elif reservation:
            if state.get('cleanup_uncertain'):
                save_state()
                raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain')
            provider.release(job, None, reservation)


def _save_pod_state(state_path, state):
    tmp = state_path.with_suffix('.json.tmp')
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as handle:
        handle.write(json.dumps(state, indent=2) + '\n')
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(tmp, state_path)
    directory = os.open(state_path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def default_alert(text: str) -> None:
    subprocess.run([str(HOME / "bin/notify"), "urgent", text], capture_output=True, timeout=45, check=False)


def _order_supplement_active(job_dir, recipe) -> bool:
    """True when any order-scoped supplement (native_owner.SUPPLEMENTS) would also build for this order; an error counts
    as active (fail closed), so a catalogue order can never get two supplements."""
    import importlib
    import native_owner
    for entry in native_owner.SUPPLEMENTS:
        try:
            module = importlib.import_module(entry['module'][:-3])
            check = getattr(module, 'active', None)
            if check is not None and check(job_dir, recipe):
                return True
        except Exception:  # noqa: BLE001 - fail closed
            return True
    return False


def _run(rid: str, job_dir: Path, recipe: dict, output: Path, expected_pins: dict, max_usd: float,
        *, provider: Provider | None = None, alert=None, benchmarks=('jevbench',), native_source_pins=None, measurement_pins_factory=None, pre_upload_gate=None, allocation_gate=None, runtime_preflight=None, image_context_provider=None, weights_streamer=None, fallback_providers=(), catalogue_readiness=None, fin03=None) -> dict:
    """Measure the reviewed recipe on one disposable GPU pod; idempotent via receipt + pod state."""
    import native_owner
    import strands_decider_e2b_runtime_supplement
    strands_e2b = any(native_owner.is_strands_e2b_order(value) for value in (rid, Path(job_dir).name))
    if strands_e2b:
        strands_decider_e2b_runtime_supplement.require(
            job_dir, recipe, rid, provider, benchmarks, pre_upload_gate, allocation_gate, fallback_providers)
        # The measurement pins factory may hash the protected input. Keep the
        # order's explicit early authority check ahead of that first access.
        strands_launch = strands_decider_e2b_runtime_supplement.launch_binding(
            allocation_gate('before_protected_read', {}))
    import decisio_catalogue_readiness as decisio
    if catalogue_readiness is not None or decisio.ORDER in (rid, Path(job_dir).name):
        if (rid != decisio.ORDER or Path(job_dir).name != decisio.ORDER
                or type(catalogue_readiness) is not decisio.Readiness or allocation_gate is not None
                or fallback_providers or getattr(provider, 'name', None) != 'verda'
                or getattr(provider, 'sealed_custody_ok', False) is not True):
            raise measurement_dispatch.OperationalHold(decisio.HOLD)
    validate_recipe(recipe, job_dir)
    import starlord_4b_v26_runtime_supplement as starlord_v26
    if starlord_v26.ORDERS.intersection((rid, Path(job_dir).name)):
        starlord_v26.require(job_dir, rid, recipe, provider, benchmarks, pre_upload_gate,
                             fallback_providers, runtime_preflight)
    import starlord_4b_v24_runtime_supplement as starlord_4b_v24
    exact_starlord_4b = starlord_4b_v24.ORDER in (rid, Path(job_dir).name)
    starlord_4b_repeat = not exact_starlord_4b and starlord_4b_v24.repeat_route(job_dir, recipe)
    if exact_starlord_4b or starlord_4b_repeat:
        starlord_4b_v24.require(job_dir, rid, recipe, provider, benchmarks, pre_upload_gate,
                                fallback_providers, runtime_preflight)
    import starlord_v24_runtime_supplement as starlord_v24
    starlord_v24_repeat = starlord_v24.repeat_route(job_dir, recipe)
    if starlord_v24_repeat and (
        Path(job_dir).name != rid or tuple(benchmarks) != ('jevbench',)
        or runtime_preflight is not None or not starlord_v24.active(job_dir, recipe)
    ):
        raise measurement_dispatch.OperationalHold('runtime_supplement_unaccepted')
    if starlord_v24_repeat and (
        getattr(provider, 'name', None) != 'verda' or getattr(provider, 'sealed_custody_ok', False) is not True
        or fallback_providers or not callable(getattr(provider, 'verify_cut', None)) or not callable(pre_upload_gate)
    ):
        raise measurement_dispatch.OperationalHold(native_owner.STARLORD_REPEAT_HOLD)
    import starlord_27b_v25_runtime_supplement as starlord_27b_v25
    if starlord_27b_v25.ORDERS.intersection((rid, Path(job_dir).name)):
        starlord_27b_v25.require(job_dir, rid, recipe, provider, benchmarks, pre_upload_gate,
                                 fallback_providers, runtime_preflight)
    import starlord_27b_v26_runtime_supplement as starlord_27b_v26
    if starlord_27b_v26.ORDERS.intersection((rid, Path(job_dir).name)):
        starlord_27b_v26.require(job_dir, rid, recipe, provider, benchmarks, pre_upload_gate,
                                 fallback_providers, runtime_preflight)
    import starlord_4b_v25_runtime_supplement as starlord_4b_v25
    if starlord_4b_v25.ORDER in (rid, Path(job_dir).name):
        starlord_4b_v25.require(job_dir, rid, recipe, provider, benchmarks, pre_upload_gate,
                               fallback_providers, runtime_preflight)
    import vlx_decide_v11_runtime_supplement as vlx_decide_v11
    if vlx_decide_v11.ORDERS.intersection((rid, Path(job_dir).name)):
        vlx_decide_v11.require(job_dir, rid, recipe, provider, benchmarks, pre_upload_gate,
                               fallback_providers, runtime_preflight)
    paris_recovery = type(allocation_gate) is starlord_4b_v25.ParisRecovery
    if paris_recovery:
        allocation_gate.require_entry(job_dir, rid, provider)
    current = measurement_pins_factory() if measurement_pins_factory is not None else measurement_dispatch.pins()
    if current != expected_pins:
        raise measurement_dispatch.OperationalHold("measurement_pins_differ_from_review")
    import catalogue_runtime_supplement
    # Runtime catalogue (data-admitted base image + hash-locked wheel overlay): fully accepted on the host before any
    # reservation or pod, so a refused lock costs nothing; never combined with host staging, a native preflight or an
    # order-scoped supplement. The decision is carried into every attempt (a vanished lock cannot fall back to the base).
    accepted_catalogue = catalogue_runtime_supplement.preflight(job_dir, recipe)
    catalogue_selected = accepted_catalogue is not None
    if catalogue_selected and ('host_staging' in recipe or runtime_preflight is not None
                               or _order_supplement_active(job_dir, recipe)):
        raise measurement_dispatch.OperationalHold(catalogue_runtime_supplement.HOLD)
    if catalogue_readiness is not None:
        catalogue_readiness.require(rid, job_dir, recipe, accepted_catalogue, current, benchmarks, pre_upload_gate)
    if not benchmarks or len(set(benchmarks)) != len(benchmarks) or set(benchmarks) - {'jevbench', 'imagejevbench'}:
        raise measurement_dispatch.OperationalHold('unsupported_order_runtime')
    if ('imagejevbench' in benchmarks and recipe['kind'] != 'aplomb_native') or (recipe['kind'] == 'aplomb_native' and 'hourly_usd' not in recipe):
        raise measurement_dispatch.OperationalHold('unsupported_gpu_pod_route')
    try:
        model_receipt = json.loads((job_dir / 'source/FETCH-RECEIPT-model.json').read_text())
    except (OSError, ValueError):
        raise measurement_dispatch.OperationalHold('pod_recipe_unbound') from None
    # The source helper grants no credential to model processes or remote pods.
    # An explicit host acquisition receipt is a separate reviewed dependency.
    host_binding = None
    if 'host_staging' in recipe:
        host_binding = _host_staging_acceptance(job_dir, rid, recipe, model_receipt, weights_streamer)
        if image_context_provider is None:
            raise PodRunError('image_context_provider_not_configured')
    if model_receipt.get('credential_repository') and host_binding is None:
        raise measurement_dispatch.OperationalHold('gated_weights_require_host_acquisition')
    admission_binding = None
    if recipe['kind'] == 'aplomb_native':
        if not isinstance(native_source_pins, dict) or native_source_pins.get('official_measurement') != current:
            raise measurement_dispatch.OperationalHold('native_admission_pin_mismatch')
        try:
            request_state = json.loads((STATE_ROOT / 'requests' / f'{rid}.json').read_text())
        except (OSError, ValueError):
            raise measurement_dispatch.OperationalHold('native_admission_missing') from None
        admission_binding = native_admission.validate_native_admission(job_dir, request_state, recipe, benchmarks, native_source_pins)
    if fin03 is not None:
        from fin03_worker import load_caller
        caller = load_caller()
        if (caller is None or type(fin03) is not caller.PaidFin03 or provider is not None or fallback_providers
                or allocation_gate is not None or catalogue_readiness is not None
                or tuple(benchmarks) != ('jevbench',) or pre_upload_gate is None
                or recipe['kind'] not in ('http_typesafe', 'python_inprocess')
                or 'host_staging' in recipe or _order_supplement_active(job_dir, recipe)):
            raise measurement_dispatch.OperationalHold('fin03_paid_route_incompatible')
        chain = (fin03.transport,)
    else:
        if provider is None or getattr(provider, 'sealed_custody_ok', False) is not True:
            raise measurement_dispatch.OperationalHold('sealed_run_needs_trusted_provider')
        chain = provider_chain(provider, fallback_providers)
    output = Path(output)
    if output.is_symlink():
        raise measurement_dispatch.OperationalHold("measurement_output_unsafe")
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    receipt_file = output / "receipt.json"
    recipe_sha = hashlib.sha256(json.dumps({'recipe': recipe, 'benchmarks': list(benchmarks)}, sort_keys=True).encode()).hexdigest()
    alert = alert if alert is not None else default_alert
    state_path = PODS_DIR / f"{rid}.json"
    state_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    job = f"fastlane-eval-{str(uuid.UUID(rid))[:8]}"
    state = {}
    resume_fin03 = False
    if state_path.exists():
        # A previous attempt may have died mid-lifecycle; remove its recorded pod by exact id.
        try:
            previous = json.loads(state_path.read_text())
        except json.JSONDecodeError:
            raise measurement_dispatch.OperationalHold('partial_measurement_requires_reconciliation') from None
        state = previous
        if state.get('request_id', rid) != rid:
            raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_uncertain')
        active = state.get('pod_id') or state.get('cleanup_uncertain') or (
            state.get('attempt_started_at') and not state.get('torn_down_at'))
        if active and state.get('attempt_provider') == 'verda-fin03':
            if fin03 is None:
                raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_requires_reconciliation')
            if state.get('input_dispatched') or state.get('execution_started'):
                fin03.collect(job, state, output, lambda: _save_pod_state(state_path, state), recipe, current)
                raise measurement_dispatch.OperationalHold('partial_measurement_requires_reconciliation')
            resume_fin03 = True
        elif active:
            if strands_e2b:
                # Exact-order recovery authenticates the original provider journal.
                raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_requires_reconciliation')
            # A crash may have occurred inside provider.create before exact ID was saved.
            # Retain the precharged full TTL bound and never start another rental.
            if 'attempt_reserved_upper_bound_usd' not in state:
                # Legacy crash state is not trusted as zero cost. Charge the maximum
                # original TTL while requiring exact-id/billing reconciliation.
                # (the larger of the configured and the original maximum, so lowering a cap later never shrinks this charge)
                state['attempt_reserved_upper_bound_usd'] = (max(caps().ttl_cap_hours, ORIGINAL_TTL_CAP_HOURS)
                                                             * max(caps().max_hourly_usd, ORIGINAL_MAX_HOURLY_USD))
                state['spent_upper_bound_usd'] = state.get('spent_upper_bound_usd', 0.0) + state['attempt_reserved_upper_bound_usd']
                _save_pod_state(state_path, state)
            if state.get('pod_id'):
                original_provider = next((route for route in chain if route.name == state.get('attempt_provider')), None)
                if original_provider is None:
                    raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_requires_reconciliation')
                if state.get('input_dispatched') or state.get('execution_started'):
                    for name in benchmarks:
                        target = output / name if recipe['kind'] == 'aplomb_native' or 'imagejevbench' in benchmarks else output
                        target.mkdir(parents=True, exist_ok=True)
                        remote = f'/work/out/{name}/raw.jsonl' if target != output else '/work/out/raw.jsonl'
                        try:
                            if not (target / 'raw.jsonl').exists():
                                original_provider.scp_from(state['pod_id'], remote, str(target / 'raw.jsonl'))
                        except Exception:
                            pass
                    try:
                        if not (output / 'scored-loop-started.json').exists():
                            original_provider.scp_from(state['pod_id'], '/work/out/scored-loop-started.json', str(output / 'scored-loop-started.json'))
                    except Exception:
                        pass
                    state['scored_dispatch_uncertain'] = True
                    _save_pod_state(state_path, state)
                _teardown(original_provider, job, state['pod_id'], state.get('reservation_id'), alert)
                state.update(last_pod_id=state['pod_id'], pod_id=None,
                             torn_down_at=datetime.now(timezone.utc).isoformat(), cleanup_uncertain=False)
                _save_pod_state(state_path, state)
            raise measurement_dispatch.OperationalHold('gpu_pod_cleanup_requires_reconciliation')
        if (state.get('input_dispatched') or state.get('execution_started')) and not state.get('measurement_completed'):
            raise measurement_dispatch.OperationalHold('partial_measurement_requires_reconciliation')
    if receipt_file.is_file():
        prior = json.loads(receipt_file.read_text())
        if prior.get("pins") != current or prior.get("recipe_sha256") != recipe_sha or prior.get('admission_binding_sha256') != admission_binding:
            raise measurement_dispatch.OperationalHold("existing_measurement_receipt_changed")
        if strands_e2b:
            strands_decider_e2b_runtime_supplement.verify_receipt(prior, state, strands_launch)
        if host_binding is not None and any(prior.get('host_staging', {}).get(k) != v for k, v in host_binding.items()):
            raise measurement_dispatch.OperationalHold('existing_measurement_receipt_changed')
        for name, record in prior.get('benchmarks', {'jevbench': prior}).items():
            path = output / name / 'raw.jsonl' if 'benchmarks' in prior else output / 'raw.jsonl'
            if hashlib.sha256(path.read_bytes()).hexdigest() != record.get('raw_sha256'):
                raise measurement_dispatch.OperationalHold('existing_measurement_receipt_changed')
        if catalogue_readiness is not None and (not state.get('catalogue_readiness')
                or prior.get('catalogue_readiness') != state['catalogue_readiness']):
            raise measurement_dispatch.OperationalHold("existing_measurement_receipt_changed")
        return prior
    if (output / "raw.jsonl").exists() or any((output / name / 'raw.jsonl').exists() for name in benchmarks):
        # A partial attempt is kept, never resumed (same rule as the API path).
        raise measurement_dispatch.OperationalHold("partial_measurement_requires_reconciliation")
    if host_binding is not None:
        if state.get('host_staging') and any(state['host_staging'].get(k) != v for k, v in host_binding.items()):
            raise measurement_dispatch.OperationalHold('host_staging_unaccepted')
        state['host_staging'] = dict(host_binding)
    state['request_id'] = rid
    from scoped_native_topup import ScopedTopUp
    scoped = type(allocation_gate) is ScopedTopUp
    # Ordinary orders: the per-order cap. A scoped top-up carries its own lifetime cap; a fresh-generation authority
    # (v16_allocation.FreshAllocation) stays on the original USD 20 accounting it is hash-pinned to.
    cap = allocation_gate.lifetime_cap_usd if scoped or paris_recovery else (caps().per_order_cap_usd if allocation_gate is None else ORIGINAL_ORDER_CAP_USD)
    if scoped:
        allocation_gate('check', state)
    budget = min(cap, max_usd)
    prior_spend = state.get('spent_upper_bound_usd', 0.0)
    if isinstance(prior_spend, bool) or not isinstance(prior_spend, (int, float)) or not 0 <= prior_spend <= cap:
        raise measurement_dispatch.OperationalHold('partial_measurement_requires_reconciliation')
    budget -= prior_spend
    if allocation_gate is not None:
        budget = min(budget, allocation_gate.max_new_usd)
    if resume_fin03:
        # The saved term was already charged in full. A restart cannot create a new lease.
        budget = state['attempt_reserved_upper_bound_usd']
    if budget <= 0:
        raise measurement_dispatch.OperationalHold("gpu_pod_budget_exhausted")
    ttl_cap = _order_ttl_cap(job_dir, recipe)
    ttl = min(ttl_cap, budget / _attempt_rate(recipe, job_dir))
    import aplomb_5090_preflight
    try:
        exact_candidates = aplomb_5090_preflight.candidates(rid, recipe, benchmarks, host_binding)
    except aplomb_5090_preflight.ProofError:
        raise measurement_dispatch.OperationalHold('aplomb_candidate_shape_unaccepted') from None
    candidates = exact_candidates if exact_candidates is not None else [g for g in GPU_PREFERENCE if g[1] >= recipe["min_vram_gb"]]
    import apus_reflex_runtime_supplement
    # Exact order 7aa24bfa: vLLM's bundled FlashAttention 3 is Hopper-only: H100 80 GB, then the ruled single-H200 fallback (#117007).
    candidates = apus_reflex_runtime_supplement.gpu_candidates(job_dir, recipe, candidates)
    if scoped:
        candidates = [allocation_gate.gpu_choice(recipe)]
    if strands_e2b:
        candidates = [strands_decider_e2b_runtime_supplement.GPU]
        if state.get('native_launch', strands_launch) != strands_launch:
            raise measurement_dispatch.OperationalHold('existing_measurement_receipt_changed')
        state['native_launch'] = strands_launch
    if starlord_v24_repeat:
        candidates = [candidate for candidate in candidates if candidate == starlord_v24.REPEAT_GPU]
        starlord_v24.require_context()
    if starlord_4b_repeat and not scoped:
        candidates = [starlord_4b_v24.GPU]
    if exact_starlord_4b or starlord_4b_repeat:
        candidates = [candidate for candidate in candidates if candidate == starlord_4b_v24.GPU]
        context = starlord_4b_v24.REPEAT_CONTEXT if starlord_4b_repeat else starlord_4b_v24.CONTEXT
        starlord_4b_v24.require_context(context)
    if not candidates:
        raise measurement_dispatch.OperationalHold("pod_recipe_invalid")
    started = datetime.now(timezone.utc)
    code_tar = export_source(job_dir, recipe["code"]["commit"], recipe["code"]["tree"], recipe['code'].get('source', 'code'))
    if strands_e2b and allocation_gate('before_protected_read', state) != strands_launch:
        raise measurement_dispatch.OperationalHold('strands_e2b_native_admission_required')
    staging_path = public_staging_path = None
    save_state = lambda: _save_pod_state(state_path, state)
    try:
        staging = build_staging(recipe, current, code_tar, benchmarks)
        if catalogue_readiness is not None:
            public_stage, private_input = catalogue_readiness.stage(staging)
            public_staging_path = _stage_tarball(public_stage)
            staging_path = decisio.stage_input(private_input)
        else:
            staging_path = _stage_tarball(staging)
        run_error: Exception | None = None
        quote_budget = {'remaining': 2}
        provider_index = 0  # advances only after a capacity miss; the attempt budget below is unchanged
        single_attempt = fin03 is not None or catalogue_readiness is not None or strands_e2b or scoped or paris_recovery or (
            rid == '3687485f-5a51-4964-bd9a-73973f3494d7' and allocation_gate is not None)
        if single_attempt:
            max_attempts = 1
        elif allocation_gate is not None:
            max_attempts = ORIGINAL_MAX_ATTEMPTS  # fresh-generation exceptions keep their original single retry
        else:
            max_attempts = caps().max_pod_allocations  # first pod + two fresh-pod retries (config; code ceiling pod_capacity.MAX_ALLOCATIONS)
        for attempt in range(max_attempts):
            gpu_choice = candidates[attempt % len(candidates)]
            run_spend = state.get('spent_upper_bound_usd', 0.0) - prior_spend
            remaining = budget if resume_fin03 else min(budget - run_spend, cap - state.get('spent_upper_bound_usd', 0.0))
            if remaining <= 0:
                raise measurement_dispatch.OperationalHold('gpu_pod_budget_exhausted')
            ttl = min(ttl_cap, remaining / _attempt_rate(recipe, job_dir),
                      allocation_gate.max_ttl_hours if allocation_gate is not None else ttl_cap)
            if strands_e2b:
                ttl -= strands_decider_e2b_runtime_supplement.CLEANUP_HOURS
                if ttl <= 0:
                    raise measurement_dispatch.OperationalHold("gpu_pod_budget_exhausted")
            try:
                state = _lifecycle(chain[provider_index % len(chain)], job, recipe, staging_path, output, state,
                                   gpu_choice, ttl, remaining, alert, save_state, benchmarks, quote_budget,
                                   current['profile']['inputs']['jevbench']['count'], pre_upload_gate, allocation_gate, runtime_preflight,
                                   job_dir=job_dir, image_context_provider=image_context_provider, weights_streamer=weights_streamer, native_code_archive=code_tar, candidate_pins=current,
                                   catalogue_readiness=catalogue_readiness, public_staging_path=public_staging_path,
                                   catalogue_selected=catalogue_selected, starlord_v24_repeat=starlord_v24_repeat,
                                   starlord_4b_repeat=starlord_4b_repeat, fin03=fin03)
                break
            except PodCapacityError as exc:
                _note_capacity_offer(state, chain[provider_index % len(chain)], gpu_choice, exc)
                save_state()
                provider_index += 1  # next attempt: next admitted provider (wraps to the primary when there is none)
                continue  # try the next GPU candidate; capacity only if every attempt was capacity
            except PodRunError as exc:
                run_error = exc
                if (output / 'raw.jsonl').exists() or any((output / name / 'raw.jsonl').exists() for name in benchmarks):
                    raise measurement_dispatch.OperationalHold('partial_measurement_requires_reconciliation') from None
        else:
            if run_error is not None:
                raise measurement_dispatch.OperationalHold("gpu_pod_run_failed") from run_error
            raise measurement_dispatch.OperationalHold("gpu_pod_capacity")
    finally:
        for path in (staging_path, public_staging_path):
            if path is not None:
                path.unlink(missing_ok=True)
    ended = datetime.now(timezone.utc)
    hours = (ended - started).total_seconds() / 3600
    cost = round(min(budget, (state.get("hourly_usd") or caps().max_hourly_usd) * hours), 4)
    receipt = {"pins": current, "recipe_sha256": recipe_sha, 'admission_binding_sha256': admission_binding, "pod_id": state.get("last_pod_id"),
               "gpu": state.get("gpu"), "hourly_usd": state.get("hourly_usd"),
               "started_at": started.isoformat(), "ended_at": ended.isoformat(),
               "cost_estimate_usd": cost, "network_mode": state.get("network_mode", "none"),
               "charged_or_reserved_usd": state['spent_upper_bound_usd']}
    if host_binding is not None:
        receipt['host_staging'] = dict(state['host_staging'])
    if state.get('runtime_supplement'):
        receipt['runtime_supplement'] = dict(state['runtime_supplement'])
    if catalogue_readiness is not None:
        receipt['catalogue_readiness'] = dict(state['catalogue_readiness'])
    if strands_e2b:
        receipt['native_launch'] = strands_launch
        receipt['native_teardown'] = state['native_teardown']
    combined = recipe['kind'] == 'aplomb_native' or 'imagejevbench' in benchmarks
    if combined:
        receipt['benchmarks'] = {}
        for index, name in enumerate(benchmarks):
            raw = output / name / 'raw.jsonl'
            count = current['profile']['inputs'][name]['count']
            if raw.read_bytes().count(b'\n') != count:
                raise measurement_dispatch.OperationalHold('official_measurement_changed_or_incomplete')
            receipt['benchmarks'][name] = {**receipt, 'rows': count,
                'raw_sha256': hashlib.sha256(raw.read_bytes()).hexdigest(),
                'charged_or_reserved_usd': receipt['charged_or_reserved_usd'] if index == 0 else 0.0}
            receipt['benchmarks'][name].pop('benchmarks', None)
    else:
        receipt.update(rows=current['profile']['inputs']['jevbench']['count'], raw_sha256=hashlib.sha256((output / 'raw.jsonl').read_bytes()).hexdigest())
    receipt_file.write_text(json.dumps(receipt, indent=2) + "\n")
    state.update(ended_at=ended.isoformat(), cost_estimate_usd=cost)
    save_state()
    return receipt


@functools.wraps(_run)
def run(*args, **kwargs):
    """Measure the reviewed recipe on one disposable GPU pod (see _run), with the paid-lane caps read ONCE, first.

    Nothing is touched before the caps are validated: an invalid config is the operational hold paid_lane_caps_invalid
    (fail closed, no reservation, no pod). One dispatch then uses one snapshot from reserve to teardown, so an operator edit
    mid-run cannot change the accounting of an attempt in flight. Every allocation-gated order (FreshAllocation, ScopedTopUp,
    Strands) runs on the original accounting those authorities are written against, whatever the config says."""
    from starlord_4b_v25_runtime_supplement import ParisRecovery

    config = caps()
    gate = kwargs.get('allocation_gate')
    with paid_lane_caps.pinned(_original_caps(config) if gate is not None and type(gate) is not ParisRecovery else config):
        if kwargs.get('fin03') is None:
            return _run(*args, **kwargs)
        rid = str(uuid.UUID(args[0] if args else kwargs['rid']))
        PODS_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
        with (PODS_DIR / f'{rid}.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            return _run(*args, **kwargs)


run.__name__ = run.__qualname__ = 'run'
