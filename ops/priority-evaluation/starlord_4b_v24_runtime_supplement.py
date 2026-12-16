"""Use the reviewed v2.4 stack on a single Ampere VM for the paid 4B order and exact repeats."""
import hashlib
import json
from pathlib import Path
import re
import tarfile

import measurement_dispatch
import native_owner
import pod_runner
import starlord_v24_runtime_supplement as v24
import supplement_admission

ORDER = '7e6b4d68-84fe-4d68-871d-5e67fd8da08e'
FAMILY = 'starlord_4b_v24'
MODEL_REPO = 'huggingface.co/xsdfasfgsa/starlord-4b-v2.4'
RECIPE_SHA256 = 'f4e8f39a851765a1ce055220d470413d172d0f1a1f356c304e6d39dace05bcc9'
BASE_IMAGE = v24.BASE_IMAGE
CONTEXT = Path('/home/flori/jobs/fastlane-native-7e6b4d68/supplement/PUBLIC-BUILD-CONTEXT-A100.tar')
CONTEXT_SHA = '6a44ef495a19a2a7494ca354b26dc870f2e3658d770d4bcde2f4e95bc472bd06'
REPEAT_CONTEXT = Path.home() / '.local/share/priority-evaluation/worker-assets' / f'starlord-4b-a100-{CONTEXT_SHA}.tar'
DOCKERFILE = 'Dockerfile.runtime-supplement'
DOCKERFILE_SHA = '9657d4a35bb0335d7fb8c1f6ebe473a07f00bf63b7eba969086d2efddc51d730'
REMOTE = '/runtime-supplement/starlord-4b-a100'
GPU = ('A100', 40)


def recipe_matches(recipe):
    return isinstance(recipe, dict) and (
        hashlib.sha256(json.dumps(recipe, sort_keys=True).encode()).hexdigest() == RECIPE_SHA256
    )


def active(job, recipe):
    if not recipe_matches(recipe):
        return False
    return Path(job).name == ORDER or supplement_admission.admitted(job, FAMILY)


def repeat_route(job, recipe):
    """Recognize the 4B supplement route before accepting the recipe or reading model inputs."""
    if Path(job).name == ORDER:
        return False
    # The exact fetched revision belongs on the reviewed native route even if
    # the generator supplied a different image.
    if supplement_admission.evaluate(job, FAMILY) is not None:
        return True
    if not isinstance(recipe, dict) or recipe.get('image') != BASE_IMAGE:
        return False
    weights = recipe.get('weights')
    if isinstance(weights, list) and any(
        isinstance(entry, dict) and str(entry.get('repo')).lower() == MODEL_REPO.split('/', 1)[1]
        for entry in weights
    ):
        return True
    try:
        return supplement_admission.repo_keys(Path(job) / 'source', ('model',))['model'] == MODEL_REPO
    except (OSError, ValueError, RecursionError):
        return False


def require(job, rid, recipe, provider, benchmarks, pre_upload_gate, fallback_providers, runtime_preflight):
    if Path(job).name != rid or not active(job, recipe) or tuple(benchmarks) != ('jevbench',) or runtime_preflight is not None:
        raise measurement_dispatch.OperationalHold('runtime_supplement_unaccepted')
    if (getattr(provider, 'name', None) != 'verda' or getattr(provider, 'sealed_custody_ok', False) is not True
            or fallback_providers or not callable(getattr(provider, 'verify_cut', None)) or not callable(pre_upload_gate)):
        raise measurement_dispatch.OperationalHold(native_owner.STARLORD_4B_REPEAT_HOLD)


def require_repeat_gpu(provider, pod_id):
    inventory = pod_runner._exec(provider, pod_id, [
        'nvidia-smi', '--query-gpu=name,compute_cap', '--format=csv,noheader,nounits',
    ], timeout=30)
    if not re.fullmatch(r'(?:NVIDIA )?A100-(?:SXM4|PCIE)-40GB,\s*8\.0', inventory.stdout.strip()):
        raise measurement_dispatch.OperationalHold('starlord_4b_v24_gpu_unaccepted')


def check_context(context=CONTEXT):
    context = Path(context)
    if context.is_symlink() or not context.is_file() or context.stat().st_size > v24.CONTEXT_LIMIT \
            or v24.sha256(context) != CONTEXT_SHA:
        raise ValueError('Ampere build context pin')
    pins = v24.FILES | {DOCKERFILE: DOCKERFILE_SHA}
    with tarfile.open(context, 'r:') as archive:
        members = archive.getmembers()
        if len(members) != len(pins) or {member.name for member in members} != set(pins) \
                or any(not member.isfile() or member.size > v24.MEMBER_LIMIT for member in members):
            raise ValueError('Ampere build context inventory')
        for member in members:
            with archive.extractfile(member) as content:
                if v24._sha256_stream(content) != pins[member.name]:
                    raise ValueError('Ampere build context member pin')


def require_context(context=CONTEXT):
    try:
        check_context(context)
    except (OSError, ValueError, tarfile.TarError):
        raise measurement_dispatch.OperationalHold('runtime_supplement_unaccepted') from None


def build(provider, pod_id, context=CONTEXT):
    require_context(context)
    evidence = {'context_sha256': CONTEXT_SHA, 'base_image': BASE_IMAGE,
                'module_sha256': v24.sha256(__file__), 'builder_sha256': v24.sha256(v24.__file__)}
    archive = REMOTE + '/context.tar'
    iid_file = REMOTE + '/image.iid'
    pod_runner._exec(provider, pod_id, ['mkdir', '-p', REMOTE])
    provider.scp_to(pod_id, str(context), archive, timeout=v24.SCP_TIMEOUT_S)
    remote_sha = pod_runner._exec(provider, pod_id, ['sha256sum', archive]).stdout.split()
    if remote_sha != [CONTEXT_SHA, archive]:
        raise pod_runner.PodRunError('Ampere build context changed in transfer')
    pod_runner._exec(provider, pod_id, ['tar', '-xf', archive, '-C', REMOTE])
    pod_runner._exec(provider, pod_id, ['docker', 'build', '--network', 'none', '--pull=false', '--iidfile',
                                        iid_file, '-f', REMOTE + '/' + DOCKERFILE, REMOTE],
                     timeout=v24.BUILD_TIMEOUT_S)
    image = pod_runner._exec(provider, pod_id, ['cat', iid_file]).stdout.strip()
    if not re.fullmatch(r'sha256:[0-9a-f]{64}', image):
        raise pod_runner.PodRunError('Ampere build returned no immutable image ID')
    actual = pod_runner._exec(provider, pod_id, ['docker', 'image', 'inspect', image, '--format', '{{.Id}}'])
    if actual.stdout.strip() != image:
        raise pod_runner.PodRunError('Ampere build image identity changed')
    return dict(evidence, effective_image=image)
