"""Fixed-order offline runtime supplement for VLX-Decide-1.1-27B-Preview (paid fast-lane order 72f1f523), CR-1258.

A Qwen3.5-27B package (om-ai-lab/VLX-Decide-1.1-27B-Preview) with Mixture-of-Readouts heads served by the customer's
stdlib-HTTP vlx_decide_server.py (POST /v1/systemone, --mode jevbench) on one 80 GB GPU. The author's documented
reference stack (README "Software" row, requirements.txt, requirements-flash-attn.txt) is Python 3.12, PyTorch
2.10.0+cu126, torchvision 0.25.0, transformers 5.17.0, flash-linear-attention 0.5.2, causal-conv1d 1.7.0,
flash-attn>=2.1,<3, and Triton 3.8.0. Both causal-conv1d and flash-attn are compiled CUDA extensions and no catalogue
image carries torch 2.10, so the runtime catalogue cannot serve it.

The digest-pinned official PyTorch 2.10.0 CUDA 12.6 devel image (Python 3.12, torch 2.10.0+cu126, torchvision
0.25.0+cu126) carries the exact torch build. This supplement overlays the rest offline with every artefact SHA-256
pinned:
* the exact 27 PyPI wheels + causal-conv1d 1.7.0 GitHub release wheel reviewed for VLX-Decide-1.0-27B (CR-929/930);
* flash-attn 2.8.1: the exact Dao-AILab/flash-attention v2.8.1 GitHub release asset for this torch/CUDA/Python
  (cu12torch2.10cxx11abiTRUE cp312, sha256 f47361af..., equal to the GitHub asset digest) under the standard wheel
  name; its metadata requires only torch (in base) and einops (in this wheelhouse).
Customer code is mounted read-only at /code by the trusted runner; nothing from the customer is pip-installed.
Admission is the exact order ID together with its exact canonical frozen recipe hash, plus Verda non-spot custody,
host network cut and pre-upload gate.
"""
import hashlib
import json
import re
import tarfile
from pathlib import Path

import measurement_dispatch
import pod_runner
from vlx_decide_runtime_supplement import (
    BASE_IMAGE, BUILD_TIMEOUT_S, MEMBER_LIMIT, SCP_TIMEOUT_S, _sha256_stream, sha256,
)

ORDER = "72f1f523-22a4-4672-a66c-0a6e372ff5ed"
RECIPE_SHA = "d870cc04041e49e2585b2c874a238b19affc2030968ad3ae637cdc18e7c4ce40"
ORDERS = frozenset((ORDER,))
CONTEXT = Path("/home/flori/jobs/fastlane-native-72f1f523/supplement/PUBLIC-BUILD-CONTEXT.tar")
CONTEXT_SHA = "6672c07b0afc0ba33a5dca4e7fdb306647c27fe4c49deb539cd4919a8cf5075e"
CONTEXT_LIMIT = 838860800  # 800 MiB; ~631 MiB of pinned public wheels (triton 248 MB, causal-conv1d 197 MB, flash-attn 121 MB)
REMOTE_ROOT = "/runtime-supplement/vlx-decide-v11"
HOLD = "vlx_decide_v11_needs_native_launcher"
FILES = {
    "Dockerfile.runtime-supplement": "35aa73fee7fd93c9f5b4cbc1e86c7f9d7b1190ab29aad26a568c27157a1e395d",
    "runtime-supplement-requirements.lock.txt": "9c8698957afbae25494c7ecd1dac982240ac00071591c12f4a2c339cbd03d8e3",
    "wheels/accelerate-1.15.0-py3-none-any.whl": "97eacca0b73e45cb867dbf8c5d5d4dc32219544300e0c8992c7334dc2ef33cec",
    "wheels/annotated_doc-0.0.7-py3-none-any.whl": "6bc31bbbec6dfaaedc1676dbc11dbda96fe22a2b5c400e9ebad113fec44a9dc6",
    "wheels/annotated_types-0.8.0-py3-none-any.whl": "f072f4d804ea359e4eaf198b1af7a8b0943881a87f31bb764f8bf219bb9419e0",
    "wheels/anyio-4.14.2-py3-none-any.whl": "9f505dda5ac9f0c8309b5e8bd445a8c2bf7246f3ce950121e45ea15bc41d1494",
    "wheels/causal_conv1d-1.7.0-cp312-cp312-linux_x86_64.whl": "8e81f8c76435ad31aa41edc6c0c9d26de971a293b190183d2816da71547614d7",
    "wheels/einops-0.8.2-py3-none-any.whl": "54058201ac7087911181bfec4af6091bb59380360f069276601256a76af08193",
    "wheels/fla_core-0.5.2-py3-none-any.whl": "5e830c85bad3d0d34677f98ac7074d08687a3756f0f0499d95ceb96eb6920761",
    "wheels/flash_attn-2.8.1-cp312-cp312-linux_x86_64.whl": "f47361af0ebe127db80040cb72e947e3a2ef97c59d641df0c167c5b48cafdc28",
    "wheels/flash_linear_attention-0.5.2-py3-none-any.whl": "dcf405d81f5426393b59037097aa700d0f4a841465d5028d5aa543f4502f2400",
    "wheels/h11-0.16.0-py3-none-any.whl": "63cf8bbe7522de3bf65932fda1d9c2772064ffb3dae62d55932da54b31cb6c86",
    "wheels/hf_xet-1.8.0-cp38-abi3-manylinux2014_x86_64.manylinux_2_17_x86_64.whl": "29dab7c904cd1914a0439c6e1306c12c7497c8bd32290fbe563ebf51ca4b6d6d",
    "wheels/httpcore-1.0.9-py3-none-any.whl": "2d400746a40668fc9dec9810239072b40b4484b640a8c38fd654a024c7a1bf55",
    "wheels/httpx-0.29.0-py3-none-any.whl": "6734dcf742ced6e8018e45d3f9f7728975b6b3e1085a24f3e2c056069d858bd1",
    "wheels/huggingface_hub-1.16.1-py3-none-any.whl": "64340de934b9ce37857ef85a82de72f5629e8a270f9119eabb12bf495eb53c22",
    "wheels/markdown_it_py-4.3.0-py3-none-any.whl": "7aa1511a46c39138de78d9eba92ce47e63124d8003fc98b3a351909e04239efa",
    "wheels/mdurl-0.1.2-py3-none-any.whl": "84008a41e51615a49fc9966191ff91509e3c40b939176e643fd50a5c2196b8f8",
    "wheels/opencv_python_headless-5.1.0.95-cp37-abi3-manylinux_2_28_x86_64.whl": "7d387d4a64abe0c737440d38b5a90822f9bbcc10c8ce06a35904d6ecf7a2fb30",
    "wheels/pydantic-2.13.5-py3-none-any.whl": "346a034f080da3755d8e9cb5e00e8b07de1d39e4f6e2c87d8ab7cafa0b269a73",
    "wheels/pydantic_core-2.46.5-cp312-cp312-manylinux_2_17_x86_64.manylinux2014_x86_64.whl": "0fc5be0abd4a407e200d844b404e33639a554e7bd0d448e7b9ae181be4789ac2",
    "wheels/regex-2026.12.2-cp312-cp312-manylinux2014_x86_64.manylinux_2_17_x86_64.manylinux_2_28_x86_64.whl": "0f936d294db51e03444eebf1f59b7293ee37d8293d876ed82032a4214667701c",
    "wheels/rich-15.0.0-py3-none-any.whl": "33bd4ef74232fb73fe9279a257718407f169c09b78a87ad3d296f548e27de0bb",
    "wheels/safetensors-0.8.0-cp310-abi3-manylinux_2_17_x86_64.manylinux2014_x86_64.whl": "fd6f3f93c9a0a7cc2788ee63fb763353d4bd2e89b0751bc78fcf7dda00bea774",
    "wheels/shellingham-1.5.4-py2.py3-none-any.whl": "7ecfff8f2fd72616f7481040475a65b2bf8af90a56c89140852d1120324e8686",
    "wheels/tokenizers-0.23.3-cp310-abi3-manylinux_2_17_x86_64.manylinux2014_x86_64.whl": "376851d22bcf9d650a5c3090bb83e6cf9e895fbf0595369fa4cd43c1f69b5f87",
    "wheels/tqdm-4.70.1-py3-none-any.whl": "c293e525e6fef9c20e8728fd4612df02a0aa31bb5fe91ecd93e123b1b7bffa73",
    "wheels/transformers-5.17.0-py3-none-any.whl": "78ec1ce21579b38dfb83950a0658cd119f87212a2fcfdff478096ce9d6c03801",
    "wheels/triton-3.8.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl": "e91ffa46d095b252248297292dd22bcbacd53a125a0c2eefbbbf74925a320bc3",
    "wheels/typer-0.29.3-py3-none-any.whl": "1fd37275046faecc86caa2e0e313978c10db71533fc0fe1a48f4e03a60efc23c",
    "wheels/typing_inspection-0.4.5-py3-none-any.whl": "bc210535442b39e1bf2805e0c7a17dfd6a4ace760c84c7f7d16245d23a6b1c39",
}


def active(job, recipe):
    order = Path(job).name
    if order not in ORDERS or not isinstance(recipe, dict) or recipe.get("image") != BASE_IMAGE:
        return False
    try:
        frozen = json.dumps(recipe, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    except (TypeError, ValueError, RecursionError):
        return False
    return hashlib.sha256(frozen.encode()).hexdigest() == RECIPE_SHA


def require(job, rid, recipe, provider, benchmarks, pre_upload_gate, fallback_providers, runtime_preflight):
    if (rid not in ORDERS or Path(job).name != rid or not active(job, recipe) or tuple(benchmarks) != ("jevbench",)
            or getattr(provider, "name", None) != "verda" or getattr(provider, "sealed_custody_ok", False) is not True
            or not callable(getattr(provider, "verify_cut", None)) or not callable(pre_upload_gate)
            or fallback_providers or runtime_preflight is not None):
        raise measurement_dispatch.OperationalHold(HOLD)
    require_context()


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


def require_context(context=CONTEXT):
    try:
        check_context(context)
    except (OSError, ValueError, tarfile.TarError):
        raise measurement_dispatch.OperationalHold('runtime_supplement_unaccepted') from None


def build(provider, pod_id, context=CONTEXT):
    """Build the derived image on the owned pod; returns its evidence record.

    A host-side pin problem is an operational hold (no retry); a pod-side failure raises PodRunError via
    pod_runner._exec and is eligible for the ordinary single fresh-pod retry."""
    require_context(context)
    try:
        evidence = binding()
    except OSError:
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
