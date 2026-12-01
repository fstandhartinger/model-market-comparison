"""One reviewed Decisio order. Prove the running service before handing it inputs."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

import catalogue_runtime_supplement as catalogue
from measurement_dispatch import OperationalHold

ORDER = 'd44cc2ef-3ec1-4dc1-91b3-2dec4b8f86ad'
HOLD = 'decisio_catalogue_readiness_unaccepted'
DISPATCH_HOLD = 'decisio_dispatch_authority_unaccepted'
RECIPE_SHA = 'b5e95f960848645d3286716abe8edd337993951858660582d0c3f3fc015fe420'
RUNNER_SHA = 'e62c6ef849de4391324c5334cce99324ad629415f5d112b58d056383d4da9a24'
LOCK_SHA = '19a772955b4e443adbf20ca476419804b0b771151dfda29006bb2a8b643efa95'
PROBE_SHA = 'f8128f91fdc528ba924a67b5ccf6caa76eab648c49c31ee41e6ee1a860502d93'
PROBE = 'DECISIO-PUBLIC-PROBE.py'
# These files contain the fixed three public pass records and their fixed receipt.
PUBLIC_OUTPUT_SHA256 = {
    'raw.jsonl': '90a138089f1dd9ca2c2b5d21cfaa02c2a8cdcd830d586ad3e4e1d63fc7af6aae',
    'receipt.json': '6e3ea49be4686b4eff0cb63d01384b1929a6a8e0f3b3f4498371e2e4be03039b',
}
EVIDENCE_DIR = '/work/readiness-evidence'
HEALTH_URL = 'http://127.0.0.1:8000/health'
INPUT = 'work/inputs/items.jsonl'
PRIVATE_INPUT = '/work/private-input/items.jsonl'
SCORED_INPUT = '/work/inputs/items.jsonl'
READ_ONLY_BINDS = {
    '/inputs/text': '/work/inputs', '/readiness-control': '/work/readiness-control',
    '/models': '/models', '/code': '/work/code', '/driver': '/work/driver',
    '/harness': '/work/harness', '/input': '/work/input',
}
PUBLIC_FILES = {
    'work/input/recipe.json', 'work/input/services.sh', 'work/input/text-config.json',
    'work/harness/run_v15.py', 'work/harness/jevbench/__init__.py',
    'work/harness/jevbench/adapters/__init__.py', 'work/harness/jevbench/adapters/base.py',
    'work/harness/jevbench/adapters/typesafe.py', 'work/driver/pod_driver.py',
    'work/driver/pod_entry.sh', 'work/driver/scored_marker.py', 'work/code.tar',
}

ENV = ('HF_HUB_OFFLINE=1', 'TRANSFORMERS_OFFLINE=1', 'HF_TOKEN=', 'OPENAI_API_KEY=',
       'VLLM_NO_USAGE_STATS=1', 'DO_NOT_TRACK=1', 'HOME=/tmp')
ENTRYPOINT = ('''#!/bin/bash
set -u
export ''' + ' '.join(ENV) + '''
source /input/services.sh || exit 2
while [ ! -f /readiness-control/start-score ]; do
    kill -0 "$PID_0" 2>/dev/null || exit 2
    sleep 1
done
kill -0 "$PID_0" 2>/dev/null || exit 2
exec python3 /driver/pod_driver.py
''').encode()
WAIT_HTTP = '''import sys
import time
import urllib.request

deadline = time.monotonic() + 1200
while time.monotonic() < deadline:
    try:
        with urllib.request.urlopen(sys.argv[1], timeout=5):
            break
    except OSError:
        time.sleep(1)
else:
    raise SystemExit(1)
'''
# Derive identity from the kernel, independently of the service's HTTP payload.
SERVICE_IDENTITY = '''from pathlib import Path
import sys

parent = sys.argv[1]
matches = []
for pid in Path('/proc', parent, 'task', parent, 'children').read_text().split():
    process = Path('/proc') / pid
    try:
        argv = (process / 'cmdline').read_bytes().split(b'\\0')
        if argv[1:3] == [b'-m', b'decisio.serve.vllm_engine']:
            stat = (process / 'stat').read_text().rsplit(')', 1)[1].split()
            if stat[0] != 'Z':
                matches.append((pid, stat[19]))
    except FileNotFoundError:
        pass
if len(matches) != 1:
    raise SystemExit(1)
print(*matches[0])
'''
PRESERVE_OUTPUT = '''import hashlib
import json
import os
from pathlib import Path
import stat

hashes = {}
for name in ('raw.jsonl', 'receipt.json'):
    source = Path('/work/out') / name
    target = Path('/work/readiness-evidence') / name
    fd = os.open(source, os.O_PATH | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= 65536:
            raise SystemExit(1)
        with open(f'/proc/self/fd/{fd}', 'rb') as handle:
            data = handle.read(65537)
        if len(data) != info.st_size:
            raise SystemExit(1)
    finally:
        os.close(fd)
    target.write_bytes(data)
    source.unlink()
    hashes[name] = hashlib.sha256(data).hexdigest()
print(json.dumps(hashes))
'''


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def binding():
    """Exact runtime bytes independently admitted with the v1.6 profile."""
    here = Path(__file__).parent
    return {
        'schema_version': 1, 'recipe_sha256': RECIPE_SHA, 'runner_manifest_sha256': RUNNER_SHA,
        'overlay_lock_sha256': LOCK_SHA, 'probe_sha256': PROBE_SHA,
        **{name + '_sha256': _sha(catalogue.read_regular(here / (name + '.py'), 1024 * 1024))
           for name in ('decisio_catalogue_readiness', 'pod_runner', 'v16_profiles')},
    }


class Readiness:
    def __init__(self, job, admission, recipe, dispatch_recheck):
        if not callable(dispatch_recheck):
            raise OperationalHold(DISPATCH_HOLD)
        self.dispatch_recheck = dispatch_recheck
        job = Path(job)
        try:
            self.binding = binding()
            frozen = catalogue.read_regular(job / 'trusted-runner/POD-RECIPE.json', 65536)
            manifest = catalogue.read_regular(job / 'trusted-runner/UPSTREAM-MANIFEST.json', catalogue.JSON_LIMIT)
            self.probe = catalogue.read_regular(job / 'review' / PROBE, 65536, host_owned=True)
            self.recipe = json.loads(frozen)
            if (job.name != ORDER or not isinstance(admission, dict) or admission.get('order_id') != ORDER
                    or admission.get('runtime_preflight') != self.binding or _sha(frozen) != RECIPE_SHA
                    or _sha(manifest) != RUNNER_SHA or self.recipe != recipe
                    or _sha(self.probe) != PROBE_SHA or recipe['kind'] != 'http_typesafe'
                    or [service['ready_url'] for service in recipe['services']] != [HEALTH_URL]):
                raise ValueError('readiness pins differ')
        except (OSError, ValueError, TypeError, KeyError, catalogue.CatalogueError):
            raise OperationalHold(HOLD) from None

    def require(self, rid, job, recipe, accepted, current, benchmarks, pre_upload_gate):
        try:
            if (rid != ORDER or Path(job).name != ORDER or tuple(benchmarks) != ('jevbench',)
                    or self.recipe != recipe or current['profile']['method'] != 'jevbench-v16' or not callable(pre_upload_gate)
                    or self.binding != binding() or _sha(self.probe) != PROBE_SHA
                    or accepted['lock']['image_id'] != 'vllm-0.31' or accepted['lock_sha256'] != LOCK_SHA):
                raise ValueError('readiness scope differs')
        except (OSError, ValueError, TypeError, KeyError, catalogue.CatalogueError):
            raise OperationalHold(HOLD) from None

    def require_dispatch_authority(self):
        try:
            allowed = self.dispatch_recheck()
        except Exception:
            raise OperationalHold(DISPATCH_HOLD) from None
        if allowed is not True:
            raise OperationalHold(DISPATCH_HOLD)

    def stage(self, staging):
        if staging.keys() != PUBLIC_FILES | {INPUT}:
            raise OperationalHold(HOLD)
        public = {path: staging[path] for path in sorted(PUBLIC_FILES)}
        public['work/driver/decisio_readiness.sh'] = ENTRYPOINT
        public['work/driver/probe.py'] = self.probe
        return public, staging[INPUT]


def stage_input(data):
    with tempfile.NamedTemporaryFile(prefix='fastlane-decisio-', suffix='.jsonl', delete=False) as handle:
        path = Path(handle.name)
        try:
            handle.write(data)
            handle.flush()
        except BaseException:
            path.unlink(missing_ok=True)
            raise
    return path


def require_input_hash(command, path, digest):
    result = command(['sha256sum', path]).stdout.split()
    if not result or result[0] != digest:
        raise OperationalHold('decisio_input_digest_differs')


def publish_input(command):
    command(['python3', '-I', '-S', '-c', 'import os, sys; os.rename(*sys.argv[1:])',
             PRIVATE_INPUT, SCORED_INPUT])


def clean_output(command):
    command(['python3', '-I', '-c',
             'import os; from pathlib import Path; raise SystemExit(any(os.path.lexists(Path("/work/out") / n) '
             'for n in ("raw.jsonl", "receipt.json", "scored-loop-started.json")))'])


def start(provider, command, pod_id, public_tar, image):
    try:
        # These directories must be new. No protected files are staged here.
        command(['mkdir', '-m', '0700', '/work/inputs', '/work/private-input', '/work/readiness-control',
                 EVIDENCE_DIR])
        provider.scp_to(pod_id, str(public_tar), '/work/public-stage.tar')
        command(['tar', '-xf', '/work/public-stage.tar', '-C', '/'])
        command(['tar', '-xf', '/work/code.tar', '-C', '/work/code'])
        flags = ['-v', '/work/out:/output']
        for target, source in READ_ONLY_BINDS.items():
            flags.extend(('-v', f'{source}:{target}:ro'))
        result = command(['docker', 'run', '-d', '--name', 'jev-pod-run', '--gpus', 'all',
                          '--network', 'none', '--read-only', '--cap-drop', 'ALL',
                          '--security-opt', 'no-new-privileges', '--shm-size', '16g', '--tmpfs', '/tmp:exec,size=16g',
                          '-e', 'HOME=/tmp', '-e', 'HF_TOKEN=', '-e', 'OPENAI_API_KEY=',
                          '--entrypoint', 'bash', *flags, image, '/driver/decisio_readiness.sh'])
        return result.stdout.strip()
    except Exception:
        raise OperationalHold(HOLD) from None


def inspect(command, container, image):
    output = command(['docker', 'inspect', '--format',
                      '{{.Id}} {{.Image}} {{.HostConfig.NetworkMode}} {{.State.Running}} '
                      '{{.RestartCount}} {{.HostConfig.ReadonlyRootfs}} {{.State.StartedAt}} {{.State.Pid}}',
                      container]).stdout.split()
    if (len(output) != 8 or output[:6] != [container, image, 'none', 'true', '0', 'true']
            or not re.fullmatch(r'[0-9a-f]{64}', container)
            or not re.fullmatch(r'sha256:[0-9a-f]{64}', image)
            or not re.fullmatch(r'[1-9][0-9]*', output[7])):
        raise ValueError('scored container identity differs')
    return output[6], output[7]


def _service(command, container_pid):
    value = command(['python3', '-I', '-S', '-c', SERVICE_IDENTITY, container_pid]).stdout.strip()
    if not re.fullmatch(r'[1-9][0-9]* [0-9]+', value):
        raise ValueError('scored service identity differs')
    return value


def _mount_identity(command, container):
    mounts = json.loads(command(['docker', 'inspect', '--format', '{{json .Mounts}}', container]).stdout)
    actual = sorted((m['Destination'], m['Source'], m['RW']) for m in mounts if m['Type'] == 'bind')
    expected = [(target, source, False) for target, source in READ_ONLY_BINDS.items()]
    expected.append(('/output', '/work/out', True))
    if actual != sorted(expected):
        raise ValueError('scored read-only binds differ')
    identity = command(['stat', '-c', '%d:%i', '/work/inputs']).stdout.strip()
    if not re.fullmatch(r'[0-9]+:[0-9]+', identity):
        raise ValueError('scored input directory identity differs')
    return identity


def prove(provider, command, pod_id, container, image, supplement, weights, output):
    """Run the exact reviewed public probe. Preserve probe outputs outside the score output."""
    try:
        if (supplement['lock_sha256'] != LOCK_SHA or supplement['image_id'] != 'vllm-0.31'
                or supplement['effective_image'] != image):
            raise ValueError('scored overlay differs')
        started, container_pid = inspect(command, container, image)
        bound_input = _mount_identity(command, container)
        command(['python3', '-I', '-c',
                 'import os; raise SystemExit(bool(os.listdir("/work/inputs")))'])
        clean_output(command)
        command(['docker', 'exec', container, 'python3', '-I', '-c', WAIT_HTTP, HEALTH_URL], 1220)
        service = _service(command, container_pid)
        command(['docker', 'exec', container, 'env', *ENV, 'python3', '-I', '-S', '/driver/probe.py'], 300)
        evidence = json.loads(command(['python3', '-I', '-c', PRESERVE_OUTPUT]).stdout)
        if evidence != PUBLIC_OUTPUT_SHA256:
            raise ValueError('readiness evidence differs')
        target = output / 'readiness'
        target.mkdir(mode=0o700)
        for name, digest in PUBLIC_OUTPUT_SHA256.items():
            provider.scp_from(pod_id, EVIDENCE_DIR + '/' + name, str(target / name))
            if _sha(catalogue.read_regular(target / name, 65536)) != digest:
                raise ValueError('readiness evidence transfer differs')
        clean_output(command)
        result = {'pod_id': pod_id, 'container_id': container, 'image': image, 'started_at': started,
                  'container_pid': container_pid, 'service': service, 'input_mount_identity': bound_input,
                  'overlay_lock_sha256': LOCK_SHA,
                  'weights_sha256': _sha(catalogue.canonical_json(weights)), 'probe_sha256': PROBE_SHA,
                  'public_output_sha256': evidence}
        verify(command, pod_id, container, image, result)
        return result
    except Exception:
        # Pod stderr is not an authoritative readiness result and may include noisy application output.
        raise OperationalHold(HOLD) from None


def verify(command, pod_id, container, image, proof):
    try:
        if (proof['pod_id'] != pod_id or proof['container_id'] != container or proof['image'] != image
                or inspect(command, container, image) != (proof['started_at'], proof['container_pid'])
                or _service(command, proof['container_pid']) != proof['service']
                or _mount_identity(command, container) != proof['input_mount_identity']):
            raise ValueError('live scored service differs from public proof')
    except Exception:
        raise OperationalHold(HOLD) from None
