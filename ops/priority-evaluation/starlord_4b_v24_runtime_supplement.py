"""Use the reviewed v2.4 stack on a single Ampere VM for the exact paid 4B order."""
import hashlib
import json
from pathlib import Path
import re
import tarfile

import measurement_dispatch
import pod_runner
import starlord_v24_runtime_supplement as v24

ORDER = '7e6b4d68-84fe-4d68-871d-5e67fd8da08e'
RECIPE_SHA256 = 'f4e8f39a851765a1ce055220d470413d172d0f1a1f356c304e6d39dace05bcc9'
BASE_IMAGE = v24.BASE_IMAGE
CONTEXT = Path('/home/flori/jobs/fastlane-native-7e6b4d68/supplement/PUBLIC-BUILD-CONTEXT-A100.tar')
CONTEXT_SHA = '6a44ef495a19a2a7494ca354b26dc870f2e3658d770d4bcde2f4e95bc472bd06'
DOCKERFILE = 'Dockerfile.runtime-supplement'
DOCKERFILE_SHA = '9657d4a35bb0335d7fb8c1f6ebe473a07f00bf63b7eba969086d2efddc51d730'
REMOTE = '/runtime-supplement/starlord-4b-a100'
GPU = ('A100', 40)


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


def require_context():
    try:
        check_context()
    except (OSError, ValueError, tarfile.TarError):
        raise measurement_dispatch.OperationalHold('runtime_supplement_unaccepted') from None


def build(provider, pod_id):
    require_context()
    evidence = {'context_sha256': CONTEXT_SHA, 'base_image': BASE_IMAGE,
                'module_sha256': v24.sha256(__file__), 'builder_sha256': v24.sha256(v24.__file__)}
    archive = REMOTE + '/context.tar'
    iid_file = REMOTE + '/image.iid'
    pod_runner._exec(provider, pod_id, ['mkdir', '-p', REMOTE])
    provider.scp_to(pod_id, str(CONTEXT), archive, timeout=v24.SCP_TIMEOUT_S)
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
