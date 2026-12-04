"""Fixed-order offline runtime supplement for APUS_Reflex2.2 (paid fast-lane order 7aa24bfa), CR-932.

gump2049/APUS_Reflex2.2 is served by vLLM 0.33.0 (bidirectional readout via --hf-overrides {"is_causal":false}, FlashAttention
backend) behind the customer's own FastAPI runtime (runtime/server.py, render.py, readout.py: fastapi, httpx, uvicorn,
transformers.AutoTokenizer, torch, pydantic) on one GPU. The author's recorded stack (source/model/requirements.txt at
930fcb31) is vllm 0.33.0, torch 2.14.0, triton 3.8.0, transformers 5.20.2, tokenizers 0.23.3, fastapi 0.136.3, pydantic 2.14.3,
httpx 0.28.1 and uvicorn 0.54.0 on Python 3.12, with vLLM's bundled FlashAttention 3 (Hopper, sm_90).

The digest-pinned official vllm/vllm-openai v0.33.0 image already carries every pin except pydantic (read from all 40 amd64
layers' dist-info METADATA, whiteouts applied, without pulling or running it): vllm 0.33.0, torch 2.14.0+cu130, triton 3.8.0,
transformers 5.20.2, tokenizers 0.23.3, fastapi 0.136.3, httpx 0.28.1, uvicorn 0.54.0, and vllm/vllm_flash_attn with
_vllm_fa3_C.abi3.so. The overlay is pydantic 2.14.3 and its exact pin pydantic-core 2.50.4 (PyPI wheels, SHA-256 equal to PyPI's
digests), installed offline with --no-index --no-deps --require-hashes. Plain pip check already fails on the base (torch pins
nvidia-nccl-cu13==2.30.7, image 2.31.2; opentelemetry-exporter-otlp-common pins opentelemetry-sdk~=1.45.2, image 1.40.0), so the
context carries scoped_pip_check.py with exactly those two allowed, like strands_decider_e2b_runtime_supplement. The base python3
is apt Python 3.12 whose EXTERNALLY-MANAGED marker the image history deletes; the pip command still sets PIP_BREAK_SYSTEM_PACKAGES=1.

FlashAttention 3 needs Hopper: the order's GPU candidates are ('H100', 80) first, then ('H200', 141) (deputy rulings #116937 and
#117007 on board #11: H100 SXM at <= USD 6.50/h all-in, single H200 1H200.141S.44V@FIN-03 at <= USD 7.60/h only when no single H100
is available at create time). The generic >= 80 GB preference would also offer A100 (sm_80) and RTX PRO 6000 (sm_120), which have no
FA3. The order's launcher kit binds the exact SKU, location and rate in its GO and maps the Verda instance type; this module only fixes
the Hopper candidate list and the order-scoped attempt rate ATTEMPT_RATE_USD (the approved maximum, USD 7.60/h) that pod_runner uses
for this order instead of the paid-lane default ceiling. The customer code is mounted from the model repository by the trusted runner; this host module imports no model stack and
executes no customer code. Admission is the exact order id (no wildcard, no repository match) or a host-registry admission
(`fastlane-admit`).
"""
import hashlib
import re
import tarfile
from pathlib import Path

import measurement_dispatch
import order_admission_registry
import pod_runner

ORDER = '7aa24bfa-5935-4949-b867-fc287ff9be5a'
ORDERS = frozenset({ORDER})  # exact paid order only, never a pattern
BASE_IMAGE = 'vllm/vllm-openai:v0.33.0@sha256:d825baf9ce4b1b6bfc5ecc7b79880c7e6748c65a72d697ce3d47607aafa84c6e'
CONTEXT = Path('/home/flori/jobs/fastlane-native-7aa24bfa/supplement/PUBLIC-BUILD-CONTEXT.tar')
CONTEXT_SHA = 'f8a021ab5ae8f15a621ea8bc93330c213ec0e9122aa75f5ed293f8c36656391e'
FILES = {
    "Dockerfile.runtime-supplement": "d01a78b1484c0caf9b3773e80be558c874ae01f82a73f82af3bf798357d93491",
    "apus_reflex_assert.py": "ae9a810675c83205f332478a45e6cc87585d9d075fa355e5f0d5a78bf0a9a830",
    "runtime-supplement-requirements.lock.txt": "73179c55ebd102d06485621d9d2e893967e3baa5a5f557529a06e9e276f03cd4",
    "scoped_pip_check.py": "ecbe9c6f97aa82cb1e5a1197fe93d08831180e8730070d66f1d8ffbd1607d009",
    "wheels/pydantic-2.14.3-py3-none-any.whl": "3f7b347782ab7e4cf4c798496ae3a82787d9f21ec12676a9c564355eeef8daa8",
    "wheels/pydantic_core-2.50.4-cp312-cp312-manylinux2014_x86_64.manylinux_2_17_x86_64.whl": "c81d98e27d9d9261909dcccab1ba5d6ea1c98b0bb9470e368604614fd1d36ddd"
}
MEMBER_LIMIT = 16 * 1024 * 1024
CONTEXT_LIMIT = 24 * 1024 * 1024  # ~2.8 MB of pinned public artefacts (pydantic-core 2.3 MB, pydantic 0.5 MB) and three text files
REMOTE_ROOT = '/runtime-supplement/apus-reflex'
BUILD_TIMEOUT_S = 900  # two-wheel offline install, no compilation (the base image is pulled before the build)
SCP_TIMEOUT_S = 300
# FA3 (vLLM's bundled vllm_flash_attn _vllm_fa3_C) is Hopper-only: H100 80 GB first, single H200 141 GB as the ruled fallback
# (#116937, #117007). The installed verda_provider maps only 'H100' ('1H100.80S.30V'); the order kit maps the exact GO SKU.
GPU = ('H100', 80)
GPUS = (GPU, ('H200', 141))
INSTANCE_TYPE = '1H100.80S.30V'
# Order-scoped attempt rate (USD/h, all-in ceiling) for pod_runner._attempt_rate: the approved maximum of the two rulings above
# (H200 <= 7.60; H100 <= 6.50 is enforced by the order kit's exact quote/GO binding). Per-order USD 50 and TTL 3 h are unchanged.
ATTEMPT_RATE_USD = 7.60


def _sha256_stream(stream):
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b''):
        digest.update(chunk)
    return digest.hexdigest()


def sha256(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ValueError('supplement file is not a regular file')
    with path.open('rb') as stream:
        return _sha256_stream(stream)


def active(job, recipe):
    """Only this order's reviewed http_typesafe recipe on the exact pinned base selects the supplement.
    A host-registry admission (order_admission_registry, `fastlane-admit`) counts like a listed order."""
    return (isinstance(recipe, dict) and recipe.get('kind') == 'http_typesafe'
            and recipe.get('image') == BASE_IMAGE
            and (Path(job).name in ORDERS
                 or order_admission_registry.admitted(Path(job).name, __file__, BASE_IMAGE, CONTEXT_SHA)))


def exact_order(job, recipe):
    """The deputy money/GPU exception (#116937, #117007) belongs to this exact paid order only: never to another order that a host
    registry admission lets reuse the supplement build (review MUST 1, 4 Dec 2026)."""
    return Path(job).name == ORDER and active(job, recipe)


def attempt_rate(job, recipe):
    """Order-scoped all-in USD/h ceiling for pod_runner (reserve, create, created-pod price check), or None for every other order."""
    return ATTEMPT_RATE_USD if exact_order(job, recipe) else None


def gpu_candidates(job, recipe, candidates):
    """The pod GPU candidates for this exact order: Hopper (H100, then the ruled H200 fallback); every other order unchanged."""
    return list(GPUS) if exact_order(job, recipe) else candidates


def check_context(context=CONTEXT):
    """The context must be byte-identical to the pinned public-only inventory."""
    context = Path(context)
    if context.is_symlink() or not context.is_file() or context.stat().st_size > CONTEXT_LIMIT \
            or sha256(context) != CONTEXT_SHA:
        raise ValueError('supplement context pin')
    with tarfile.open(context, 'r:') as archive:
        members = archive.getmembers()
        if len(members) != len(FILES) or {m.name for m in members} != set(FILES) \
                or any(not m.isfile() or m.size > MEMBER_LIMIT for m in members):
            raise ValueError('supplement context inventory')
        for member in members:
            with archive.extractfile(member) as content:
                if _sha256_stream(content) != FILES[member.name]:
                    raise ValueError('supplement member pin')


def binding():
    return {'module_sha256': sha256(__file__), 'context_sha256': CONTEXT_SHA, 'base_image': BASE_IMAGE}


def build(provider, pod_id, context=CONTEXT):
    """Build the derived image on the owned pod; returns its evidence record.

    A host-side pin problem is an operational hold (no retry); a pod-side failure raises PodRunError via
    pod_runner._exec and is eligible for the ordinary single fresh-pod retry."""
    try:
        check_context(context)
        evidence = binding()
    except (OSError, ValueError, tarfile.TarError):
        raise measurement_dispatch.OperationalHold('runtime_supplement_unaccepted') from None
    pod_runner._exec(provider, pod_id, ['mkdir', '-p', REMOTE_ROOT])
    provider.scp_to(pod_id, str(context), REMOTE_ROOT + '/context.tar', timeout=SCP_TIMEOUT_S)
    transferred = pod_runner._exec(provider, pod_id, ['sha256sum', REMOTE_ROOT + '/context.tar'])
    if CONTEXT_SHA not in transferred.stdout.split():
        raise pod_runner.PodRunError('runtime supplement context changed in transfer')
    pod_runner._exec(provider, pod_id, ['tar', '-xf', REMOTE_ROOT + '/context.tar', '-C', REMOTE_ROOT])
    pod_runner._exec(provider, pod_id, ['docker', 'build', '--network', 'none', '--pull=false',
                                        '--iidfile', REMOTE_ROOT + '/image.iid',
                                        '-f', REMOTE_ROOT + '/Dockerfile.runtime-supplement', REMOTE_ROOT],
                     timeout=BUILD_TIMEOUT_S)
    image = pod_runner._exec(provider, pod_id, ['cat', REMOTE_ROOT + '/image.iid']).stdout.strip()
    if not re.fullmatch(r'sha256:[0-9a-f]{64}', image):
        raise pod_runner.PodRunError('runtime supplement build has no immutable image id')
    inspected = pod_runner._exec(provider, pod_id, ['docker', 'image', 'inspect', image, '--format', '{{.Id}}'])
    if inspected.stdout.strip() != image:
        raise pod_runner.PodRunError('runtime supplement image identity differs')
    return dict(evidence, effective_image=image)
