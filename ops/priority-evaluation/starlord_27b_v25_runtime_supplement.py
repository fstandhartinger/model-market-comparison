"""Offline runtime for exact Starlord-27B v2.5, v2.6, v2.7 and v2.8 paid orders."""
import hashlib
import json
import re
import tarfile
from pathlib import Path

import measurement_dispatch
import pod_runner
from starlord_v22_runtime_supplement import (
    BASE_IMAGE, BUILD_TIMEOUT_S, CONTEXT_LIMIT, MEMBER_LIMIT, SCP_TIMEOUT_S, _sha256_stream, sha256,
)

ORDER = "50817470-ded8-46f5-b4e7-68571af24d6f"
RECIPE_SHA = "d9f442c2dd81045dd8d7b338bfb4ee516d8ed53f5fb52256a5e6a6f05f95a602"
V26_ORDER = "ed5bc9c1-da79-44f1-a550-3e36af6dd704"
V26_RECIPE_SHA = "41fca4f47cd5b9c9d041a66126629ecc98e97e8ac0004eb732e50be49d1139ec"
V27_ORDER = "4669406d-ed75-4ca7-b727-b14c95253849"
V27_RECIPE_SHA = "4c81252bdd7109da509bf42bb4d63a81f4a33b48cd02b27682d8083f6140665b"
V28_ORDER = "c89e4d04-98ad-4470-a6aa-0e7a4e285ca2"
V28_RECIPE_SHA = "9c9e71080fc705c82b0f8c539662aa366ec8ea672c69e9acf944fe162fcc90d0"
ORDERS = frozenset((ORDER, V26_ORDER, V27_ORDER, V28_ORDER))
CONTEXT = Path("/home/flori/jobs/fastlane-native-50817470/supplement/PUBLIC-BUILD-CONTEXT.tar")
CONTEXT_SHA = "75a208b71ca18860245c666bff433313b596833a631e0d588c52d8cba1f6acc9"
REMOTE_ROOT = "/runtime-supplement/starlord-v25-27b"
HOLD = "starlord_27b_v25_needs_native_launcher"
FILES = {
  "Dockerfile.runtime-supplement": "b8c9c08c28112104bca0a433a72610a7b0f82c3a0a352026a1f4ba4d596083ce",
  "flash-attn-sdist.lock.txt": "8e15ff9f0daa7b5f8d83ccd8fff6b1ec35035929dccafc44ecc4ce528759bc0e",
  "runtime-supplement-requirements.lock.txt": "cf746c68aea2636c7e405edbebc4557417efdddbd88fe71abc51e41ff59add98",
  "sdist/flash_attn-2.8.3.tar.gz": "1e71dd64a9e0280e0447b8a0c2541bad4bf6ac65bdeaa2f90e51a9e57de0370d",
  "wheels/accelerate-1.15.0-py3-none-any.whl": "97eacca0b73e45cb867dbf8c5d5d4dc32219544300e0c8992c7334dc2ef33cec",
  "wheels/annotated_doc-0.0.6-py3-none-any.whl": "361ca0950cc7082f53fa69e9328409f40a62c61e57e0a47e1825a08078a58a53",
  "wheels/annotated_types-0.8.0-py3-none-any.whl": "f072f4d804ea359e4eaf198b1af7a8b0943881a87f31bb764f8bf219bb9419e0",
  "wheels/anyio-4.16.0-py3-none-any.whl": "c66ae634e0b8228396b801741beb3294326d4b6102f7bba4041c0dfb58c29026",
  "wheels/causal_conv1d-1.7.0-cp311-cp311-linux_x86_64.whl": "815388d4c13bd1cc578f3a148c5892630c14c7ae455295f9ad52e648d1cb8d8b",
  "wheels/einops-0.8.2-py3-none-any.whl": "54058201ac7087911181bfec4af6091bb59380360f069276601256a76af08193",
  "wheels/fla_core-0.4.2-py3-none-any.whl": "cba3db29380002da3cbfc0db94d6efac19aaf528900d19c05c2765e8f3cc485b",
  "wheels/flash_linear_attention-0.4.2-py3-none-any.whl": "c08be006ce4dbe1be81f54938ee8e6fc7968cfba397c8d06c7669e97b8c44c0d",
  "wheels/h11-0.16.0-py3-none-any.whl": "63cf8bbe7522de3bf65932fda1d9c2772064ffb3dae62d55932da54b31cb6c86",
  "wheels/hf_xet-1.8.0-cp38-abi3-manylinux2014_x86_64.manylinux_2_17_x86_64.whl": "29dab7c904cd1914a0439c6e1306c12c7497c8bd32290fbe563ebf51ca4b6d6d",
  "wheels/httpcore-1.0.9-py3-none-any.whl": "2d400746a40668fc9dec9810239072b40b4484b640a8c38fd654a024c7a1bf55",
  "wheels/httpx-0.28.1-py3-none-any.whl": "d909fcccc110f8c7faf814ca82a9a4d816bc5a6dbfea25d6591d6985b8ba59ad",
  "wheels/huggingface_hub-1.4.1-py3-none-any.whl": "9931d075fb7a79af5abc487106414ec5fba2c0ae86104c0c62fd6cae38873d18",
  "wheels/markdown_it_py-4.3.0-py3-none-any.whl": "7aa1511a46c39138de78d9eba92ce47e63124d8003fc98b3a351909e04239efa",
  "wheels/mdurl-0.1.2-py3-none-any.whl": "84008a41e51615a49fc9966191ff91509e3c40b939176e643fd50a5c2196b8f8",
  "wheels/pydantic-2.14.3-py3-none-any.whl": "3f7b347782ab7e4cf4c798496ae3a82787d9f21ec12676a9c564355eeef8daa8",
  "wheels/pydantic_core-2.50.4-cp311-cp311-manylinux2014_x86_64.manylinux_2_17_x86_64.whl": "0574866e05f6adeecc520d87e87dd06210c0a51706341f6ef8421572f5a64444",
  "wheels/regex-2026.11.9-cp311-cp311-manylinux2014_x86_64.manylinux_2_17_x86_64.manylinux_2_28_x86_64.whl": "0447593c5f4e2b88446da7466c83fc913ddf191600bbb7aebc6c8856595ccfb1",
  "wheels/rich-15.0.0-py3-none-any.whl": "33bd4ef74232fb73fe9279a257718407f169c09b78a87ad3d296f548e27de0bb",
  "wheels/safetensors-0.6.2-cp38-abi3-manylinux_2_17_x86_64.manylinux2014_x86_64.whl": "8045db2c872db8f4cbe3faa0495932d89c38c899c603f21e9b6486951a5ecb8f",
  "wheels/shellingham-1.5.4-py2.py3-none-any.whl": "7ecfff8f2fd72616f7481040475a65b2bf8af90a56c89140852d1120324e8686",
  "wheels/tokenizers-0.22.1-cp39-abi3-manylinux_2_17_x86_64.manylinux2014_x86_64.whl": "e2ef6063d7a84994129732b47e7915e8710f27f99f3a3260b8a38fc7ccd083f4",
  "wheels/tqdm-4.70.1-py3-none-any.whl": "c293e525e6fef9c20e8728fd4612df02a0aa31bb5fe91ecd93e123b1b7bffa73",
  "wheels/transformers-5.3.0-py3-none-any.whl": "50ac8c89c3c7033444fb3f9f53138096b997ebb70d4b5e50a2e810bf12d3d29a",
  "wheels/typer-0.29.1-py3-none-any.whl": "00dbc549c13428bec1be55fe1f4d0fb8c6637a310e4f178ef14abe9534ee7b58",
  "wheels/typer_slim-0.24.0-py3-none-any.whl": "d5d7ee1ee2834d5020c7c616ed5e0d0f29b9a4b1dd283bdebae198ec09778d0e",
  "wheels/typing_extensions-4.16.0-py3-none-any.whl": "481caa481374e813c1b176ada14e97f1f67a4539ce9cfeb3f350d78d6370c2e8",
  "wheels/typing_inspection-0.4.5-py3-none-any.whl": "bc210535442b39e1bf2805e0c7a17dfd6a4ace760c84c7f7d16245d23a6b1c39"
}


def active(job, recipe):
    order = Path(job).name
    if order not in ORDERS or not isinstance(recipe, dict) or recipe.get("image") != BASE_IMAGE:
        return False
    try:
        frozen = json.dumps(recipe, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    except (TypeError, ValueError, RecursionError):
        return False
    expected = {ORDER: RECIPE_SHA, V26_ORDER: V26_RECIPE_SHA, V27_ORDER: V27_RECIPE_SHA,
                V28_ORDER: V28_RECIPE_SHA}[order]
    return hashlib.sha256(frozen.encode()).hexdigest() == expected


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
    # ~220 MB of pinned public artefacts (causal-conv1d alone is 197 MB); a generous timeout for slow pod uplinks (8c7dbe11 lesson).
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
