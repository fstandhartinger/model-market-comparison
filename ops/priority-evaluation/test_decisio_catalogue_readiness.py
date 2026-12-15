"""Offline regression tests for the one-order Decisio readiness route.

Everything is synthetic: temp job folder, made-up input bytes, scripted in-memory pod. No GPU, Docker, network,
sealed material or submitter code. The job folder carries the pinned order id only because the route is keyed on it.
The pod-side scripts are matched, not executed.
"""
import atexit
import copy
import hashlib
import io
import json
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import unittest
from contextlib import contextmanager
from datetime import timedelta
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import test_autopickup  # noqa: E402 - first: it points the fast-lane state roots at a temp folder
from test_autopickup import TORCHCAST_RECIPE, _FakeProvider, pod_git_source, pod_test_pins  # noqa: E402

import catalogue_runtime_supplement  # noqa: E402
import decisio_catalogue_readiness as decisio  # noqa: E402
import measurement_dispatch  # noqa: E402
import order_admission_registry  # noqa: E402
import pod_runner  # noqa: E402
import v16_profiles  # noqa: E402

atexit.register(shutil.rmtree, test_autopickup.TMP, True)

OTHER_ORDER = '0123abcd-0000-4000-8000-00000000c0de'
SENTINEL = b'SYNTHETIC-PROTECTED-INPUT-7f3a'
ITEMS = b'{"task_id":"synthetic","state":{},"question":{"q":"' + SENTINEL + b'"},"labels":[]}\n'
OVERLAY = 'sha256:' + 'b' * 64
DOWNLOADER = 'sha256:' + 'e' * 64
CONTAINER = 'c' * 64
MARKER = ('touch', '/work/readiness-control/start-score')
MOVE = ('python3', '-I', '-S', '-c', 'import os, sys; os.rename(*sys.argv[1:])',
        decisio.PRIVATE_INPUT, decisio.SCORED_INPUT)
FOREIGN_POD = 'someone-elses-pod'
PROBE_BYTES = b'# synthetic public probe; never executed\n'
PUBLIC_EVIDENCE = {
    'raw.jsonl': ''.join(json.dumps({'probe': name, 'ok': True}) + '\n'
                         for name in ('noul', 'choice', 'score')).encode(),
    'receipt.json': (json.dumps({
        'kind': 'public_synthetic_protocol_smoke', 'rows': 3,
        'tagger_revision': '0887d2accdfa8c7f30134083e0d09b386577e03b',
        'tagger_identity': 'sha256:98f184732c7a0149c5796724b58a9986df038726282ab97368eda3f00c1cd704',
        'layout': 'header', 'noul_commit': True,
    }) + '\n').encode(),
}


def bind(provider, destination):
    return next(b for b in provider.binds if b['Destination'] == destination)


def sha(data):
    return hashlib.sha256(data).hexdigest()


class DecisioProvider(_FakeProvider):
    """_FakeProvider plus a tiny pod model: files, one scored container, its binds and its service process."""
    name = 'verda'

    def __init__(self, events, behavior=None):
        super().__init__(behavior)
        self.events = events
        self.pods[FOREIGN_POD] = True  # exact-id teardown must leave it alone
        self.files, self.binds, self.unexpected, self.local_paths = {}, [], [], []
        self.container = None
        self.service = '42 1000'
        self.inode = '64:100'
        self.marked = False
        self.hooks = {}

    def _hook(self, point):
        hook = self.hooks.pop(point, None)
        if hook:
            hook(self)

    def create(self, gpu, ttl_hours, budget):
        pod = super().create(gpu, ttl_hours, budget)
        self.events.append(('create', pod['pod_id']))
        return pod

    def _answer(self, command, stdout='', rc=0):
        return subprocess.CompletedProcess(command, rc, stdout=stdout, stderr='synthetic failure' if rc else '')

    def exec(self, pod_id, command, timeout=600):
        command = [str(part) for part in command]
        self.events.append(('exec', tuple(command)))
        if command[:2] == ['docker', 'pull'] or command[:3] == ['docker', 'image', 'inspect']:
            return super().exec(pod_id, command, timeout)
        if command[:3] == ['docker', 'run', '--rm']:  # weights download
            return super().exec(pod_id, command, timeout)
        if command[:3] == ['docker', 'run', '-d']:
            return self._run_container(command)
        if command[:2] == ['docker', 'inspect']:
            return self._inspect(command)
        if command[:2] == ['docker', 'wait']:
            if self.marked and command[2:] == [CONTAINER]:
                return super().exec(pod_id, command, timeout)
        if command[:2] == ['docker', 'logs'] and command[-1] == CONTAINER:
            return super().exec(pod_id, command, timeout)
        if command[:2] == ['docker', 'exec']:
            return self._in_container(command)
        if command[0] == 'sha256sum':
            if command[1].startswith('/models/'):
                return super().exec(pod_id, command, timeout)
            mounted = f"/proc/{self.container['Pid']}/root/inputs/text/items.jsonl" if self.container else None
            return self._digest(command, decisio.SCORED_INPUT if command[1] == mounted else command[1])
        if command[0] == 'mkdir':
            return self._answer(command)
        if command[:2] == ['tar', '-xf']:
            if command[2] == '/work/public-stage.tar':
                with tarfile.open(fileobj=io.BytesIO(self.files[command[2]])) as archive:
                    for member in archive.getmembers():
                        self.files['/' + member.name] = archive.extractfile(member).read()
                return self._answer(command)
            if command[2] == '/work/code.tar':
                return self._answer(command)
        if command[0] == 'stat' and command[-1] == '/work/inputs':
            return self._answer(command, self.inode + '\n')
        if command[:3] == ['python3', '-I', '-c']:
            script = command[3]
            if script == decisio.PRESERVE_OUTPUT:
                evidence = self.behavior.get('evidence', {key: sha(data) for key, data in PUBLIC_EVIDENCE.items()})
                return self._answer(command, json.dumps(evidence))
            if 'os.listdir("/work/inputs")' in script:
                return self._answer(command, rc=int(any(p.startswith('/work/inputs/') for p in self.files)))
            if 'os.path.lexists' in script:
                return self._answer(command, rc=int(bool(self.behavior.get('scored_output_left'))))
        if command[:5] == ['python3', '-I', '-S', '-c', decisio.SERVICE_IDENTITY]:
            valid = self.service and command[5:] == [self.container['Pid']]
            return self._answer(command, self.service + '\n') if valid else self._answer(command, rc=1)
        if tuple(command) == MOVE:
            self.files[command[-1]] = self.files.pop(command[-2])
            self._hook('after_move')
            return self._answer(command)
        if tuple(command) == MARKER:
            self.marked = True
            return self._answer(command)
        self.unexpected.append(command)
        return self._answer(command, rc=1)

    def _run_container(self, command):
        if self.behavior.get('run_fails'):
            return self._answer(command, rc=1)
        flags = [command[i + 1] for i, part in enumerate(command) if part == '-v']
        self.binds = [{'Type': 'bind', 'Source': value.split(':')[0], 'Destination': value.split(':')[1],
                       'RW': not value.endswith(':ro')} for value in flags]
        self.container = {'Id': self.behavior.get('container_id', CONTAINER), 'Image': command[-2],
                          'Network': command[command.index('--network') + 1], 'Running': 'true',
                          'RestartCount': '0', 'ReadonlyRootfs': str('--read-only' in command).lower(),
                          'StartedAt': '2026-01-01T00:00:00Z', 'Pid': '40'}
        return self._answer(command, self.container['Id'] + '\n')

    def _inspect(self, command):
        if command[2:] == [CONTAINER, '--format', '{{.HostConfig.NetworkMode}}']:
            return self._answer(command, self.container['Network'] + '\n')
        if command[2] != '--format' or command[-1] not in (CONTAINER, self.container['Id']):
            self.unexpected.append(command)
            return self._answer(command, rc=1)
        if command[3] == '{{json .Mounts}}':
            return self._answer(command, json.dumps(self.binds))
        keys = ('Id', 'Image', 'Network', 'Running', 'RestartCount', 'ReadonlyRootfs', 'StartedAt', 'Pid')
        return self._answer(command, ' '.join(self.container[key] for key in keys) + '\n')

    def _in_container(self, command):
        if command[3:6] == ['python3', '-I', '-c']:
            if command[6] == decisio.WAIT_HTTP and command[7:] == [decisio.HEALTH_URL]:
                return self._answer(command, rc=int(bool(self.behavior.get('never_ready'))))
        if command[3] == 'env' and command[-4:] == ['python3', '-I', '-S', '/driver/probe.py']:
            self._hook('during_probe')
            return self._answer(command, rc=int(bool(self.behavior.get('probe_fails'))))
        self.unexpected.append(command)
        return self._answer(command, rc=1)

    def _digest(self, command, path):
        if path not in self.files:
            return self._answer(command, rc=1)
        return self._answer(command, f'{sha(self.files[path])}  {path}\n')

    def scp_to(self, pod_id, local, remote):
        super().scp_to(pod_id, local, remote)
        data = Path(local).read_bytes()
        self.local_paths.append(Path(local))
        self.events.append(('scp_to', remote, data))
        self.files[remote] = data + b'corrupt' if remote == decisio.PRIVATE_INPUT and self.behavior.get(
            'corrupt_transfer') else data
        if remote == decisio.PRIVATE_INPUT:
            self._hook('during_transfer')

    def scp_from(self, pod_id, remote, local):
        if Path(remote).parent == Path(decisio.EVIDENCE_DIR):
            self.events.append(('scp_from_readiness', remote))
            data = PUBLIC_EVIDENCE[Path(remote).name]
            if self.behavior.get('corrupt_readiness_copy'):
                data += b'changed'
            Path(local).write_bytes(data)
            return
        if not self.marked:  # nothing was scored, so the pod has no output to hand back
            self.calls.append(('scp_from', pod_id, remote))
            raise pod_runner.PodRunError('no such remote file')
        super().scp_from(pod_id, remote, local)

    def rm(self, pod_id):
        self.events.append(('rm', pod_id))
        super().rm(pod_id)

    def execs(self):
        return [event[1] for event in self.events if event[0] == 'exec']

    def provider_calls(self, kind):
        return [call for call in self.calls if call[0] == kind]


MUTATIONS = {
    'container replaced': lambda p: p.container.update(Id='d' * 64),
    'container restarted': lambda p: p.container.update(StartedAt='2026-01-01T00:05:00Z'),
    'container restart count': lambda p: p.container.update(RestartCount='1'),
    'container host pid': lambda p: p.container.update(Pid='41'),
    'container root writable': lambda p: p.container.update(ReadonlyRootfs='false'),
    'container stopped': lambda p: p.container.update(Running='false'),
    'container image': lambda p: p.container.update(Image='sha256:' + 'f' * 64),
    'container network': lambda p: p.container.update(Network='bridge'),
    'service replaced': lambda p: setattr(p, 'service', '99 1000'),
    'service pid reused': lambda p: setattr(p, 'service', '42 2000'),
    'service gone': lambda p: setattr(p, 'service', None),
    'mount writable': lambda p: bind(p, '/inputs/text').update(RW=True),
    'mount source': lambda p: bind(p, '/inputs/text').update(Source='/work/elsewhere'),
    'mount removed': lambda p: p.binds.remove(bind(p, '/readiness-control')),
    'extra mount': lambda p: p.binds.append({'Type': 'bind', 'Source': '/', 'Destination': '/host', 'RW': False}),
    'input directory replaced': lambda p: setattr(p, 'inode', '64:101'),
}


class DecisioBase(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory(prefix='decisio-readiness-test-')
        self.addCleanup(holder.cleanup)
        self.tmp = Path(holder.name)
        self.pods_dir = self.tmp / 'state' / 'pods'
        self._patch(pod_runner, 'STATE_ROOT', self.tmp / 'state')
        self._patch(pod_runner, 'PODS_DIR', self.pods_dir)
        self._patch(order_admission_registry, 'REGISTRY', self.tmp / 'no-order-admissions.json')
        # Any path to a real provider CLI or a real alert fails the test.
        self._patch(pod_runner, '_run_cli', mock.Mock(side_effect=AssertionError('real CLI call')))
        self._patch(pod_runner, 'default_alert', mock.Mock(side_effect=AssertionError('real alert')))

        self.job = self.tmp / 'jobs' / decisio.ORDER
        for name in ('source/model/.git', 'trusted-runner', 'review'):
            (self.job / name).mkdir(parents=True)
        commit, tree = pod_git_source(self.job)
        self.recipe = {
            'schema_version': 1, 'kind': 'http_typesafe', 'image': TORCHCAST_RECIPE['image'], 'min_vram_gb': 80,
            'weights': copy.deepcopy(TORCHCAST_RECIPE['weights']), 'code': {'commit': commit, 'tree': tree},
            'services': [{'argv': ['python3', '-m', 'decisio.serve.vllm_engine'], 'env': {},
                          'ready_url': decisio.HEALTH_URL}],
            'endpoint': 'http://127.0.0.1:8000', 'model': 'synthetic-decisio'}
        (self.job / 'source/FETCH-RECEIPT-model.json').write_text(json.dumps(
            {'which': 'model', 'url': 'https://example.com/m', 'commit': self.recipe['weights'][0]['revision'],
             'tree': 'f' * 40}))
        frozen = json.dumps(self.recipe).encode()
        manifest = b'{"files": {}}'
        (self.job / 'trusted-runner/POD-RECIPE.json').write_bytes(frozen)
        (self.job / 'trusted-runner/UPSTREAM-MANIFEST.json').write_bytes(manifest)
        probe = self.job / 'review' / decisio.PROBE
        probe.write_bytes(PROBE_BYTES)
        probe.chmod(0o600)
        # The real pins name the real order's bytes; these tests pin their synthetic stand-ins instead.
        self._patch(decisio, 'RECIPE_SHA', sha(frozen))
        self._patch(decisio, 'RUNNER_SHA', sha(manifest))
        self._patch(decisio, 'PROBE_SHA', sha(PROBE_BYTES))

        self.pins = pod_test_pins(self.tmp)
        items = Path(self.pins['profile']['inputs']['jevbench']['items']['path'])
        items.write_bytes(ITEMS)
        self.pins['profile']['inputs']['jevbench'] = {'count': 1500,
                                                      'items': {'path': str(items), 'sha256': sha(ITEMS)}}
        self.pins['profile']['method'] = 'jevbench-v16'

        self.supplement = {'lock_sha256': decisio.LOCK_SHA, 'image_id': 'vllm-0.31', 'effective_image': OVERLAY,
                           'download_image': DOWNLOADER}
        self.events, self.alerts = [], []
        self.gate_hook = None
        self._patch(catalogue_runtime_supplement, 'build', self._build_overlay)

    def _patch(self, target, name, value):
        patcher = mock.patch.object(target, name, value)
        patcher.start()
        self.addCleanup(patcher.stop)

    def _build_overlay(self, provider, pod_id, job, recipe, state=None):
        provider.events.append(('overlay_build', str(job)))
        return dict(self.supplement)

    def admission(self):
        return {'order_id': decisio.ORDER, 'runtime_preflight': decisio.binding()}

    def dispatch_recheck(self):
        self.events.append(('dispatch_recheck',))
        return True

    def readiness(self):
        return decisio.Readiness(self.job, self.admission(), self.recipe, self.dispatch_recheck)

    @contextmanager
    def gate(self):
        self.events.append(('gate_enter',))
        if self.gate_hook:
            self.gate_hook()
        try:
            yield
        finally:
            self.events.append(('gate_exit',))

    def assert_exact_teardown(self, provider):
        self.assertEqual(provider.removed, ['pod-1'])
        self.assertEqual(provider.releases, 1)
        self.assertEqual(provider.provider_calls('release'), [('release', 'pod-1', 'gpu-fake-reservation')])
        self.assertEqual(provider.pods, {FOREIGN_POD: True})

    def assert_one_allocation(self, provider):
        self.assertEqual(len(provider.provider_calls('reserve')), 1)
        self.assertEqual(len(provider.provider_calls('create')), 1)


class LifecycleTests(DecisioBase):
    """The actual pod_runner._lifecycle, with the staging split done by the actual Readiness.stage."""

    def setUp(self):
        super().setUp()
        self.ready = self.readiness()
        staging = pod_runner.build_staging(self.recipe, self.pins, b'synthetic code tar', ('jevbench',))
        public, private = self.ready.stage(staging)
        self.public_path = pod_runner._stage_tarball(public)
        self.addCleanup(self.public_path.unlink, missing_ok=True)
        self.private_path = decisio.stage_input(private)
        self.addCleanup(self.private_path.unlink, missing_ok=True)

    def lifecycle(self, behavior=None, hooks=None, state=None, provider=None, ttl=3.0):
        if provider is None:
            self.events = []
            provider = DecisioProvider(self.events, {'rows': 3, **(behavior or {})})
        provider.hooks.update(hooks or {})
        state = {'request_id': decisio.ORDER} if state is None else state
        output = Path(tempfile.mkdtemp(prefix='out-', dir=self.tmp))
        self.lifecycle_output = output

        def save_state():
            self.events.append(('save', copy.deepcopy(state)))

        def call():
            return pod_runner._lifecycle(
                provider, 'fastlane-eval-d44cc2ef', self.recipe, self.private_path, output, state, ('H100',), ttl, 20.0,
                self.alerts.append, save_state, ('jevbench',), None, 3, self.gate, None, None, job_dir=self.job,
                candidate_pins=self.pins, catalogue_selected=True, catalogue_readiness=self.ready,
                public_staging_path=self.public_path)
        return provider, state, call

    def index(self, predicate, start=0):
        for position in range(start, len(self.events)):
            if predicate(self.events[position]):
                return position
        self.fail('expected event not found')

    def snapshots(self, key):
        return [event[1].get(key) for event in self.events if event[0] == 'save']

    def test_success_order_overlay_digest_and_live_identity(self):
        provider, state, call = self.lifecycle()
        result = call()
        self.assertEqual(provider.unexpected, [])
        self.assertTrue(result['measurement_completed'])

        scored = [c for c in provider.execs() if c[:3] == ('docker', 'run', '-d')]
        self.assertEqual(len(scored), 1, 'exactly one scored container launch')
        run = scored[0]
        self.assertEqual(run[-2:], (OVERLAY, '/driver/decisio_readiness.sh'))
        self.assertNotIn(self.recipe['image'], run)
        self.assertEqual(run[run.index('--network') + 1], 'none')
        self.assertEqual(run[run.index('--name') + 1], 'jev-pod-run')
        self.assertIn('--read-only', run)
        self.assertEqual(run[run.index('--cap-drop') + 1], 'ALL')
        self.assertIn('/work/inputs:/inputs/text:ro', run)
        self.assertIn('/work/readiness-control:/readiness-control:ro', run)
        self.assertNotIn('/work/private-input', ' '.join(run))
        self.assertEqual([b['Destination'] for b in provider.binds if b['RW']], ['/output'])
        downloads = [c for c in provider.execs() if c[:3] == ('docker', 'run', '--rm')]
        self.assertEqual(len(downloads), 1)
        self.assertIn(DOWNLOADER, downloads[0])
        self.assertNotIn(OVERLAY, downloads[0])

        build = self.index(lambda e: e[0] == 'overlay_build')
        download = self.index(lambda e: e[0] == 'exec' and e[1][:3] == ('docker', 'run', '--rm'))
        launch = self.index(lambda e: e[0] == 'exec' and e[1][:3] == ('docker', 'run', '-d'))
        probe = self.index(lambda e: e[0] == 'exec' and e[1][-1] == '/driver/probe.py')
        proof_files = [self.index(lambda e: e == ('scp_from_readiness', decisio.EVIDENCE_DIR + '/' + name))
                       for name in PUBLIC_EVIDENCE]
        proof_saved = self.index(lambda e: e[0] == 'save' and 'catalogue_readiness' in e[1])
        gate = self.index(lambda e: e == ('gate_enter',))
        authorized = self.index(lambda e: e == ('dispatch_recheck',))
        dispatched = self.index(lambda e: e[0] == 'save' and e[1].get('input_dispatched') is True)
        transfer = self.index(lambda e: e[0] == 'scp_to' and e[1] == decisio.PRIVATE_INPUT)
        private_hash = self.index(lambda e: e == ('exec', ('sha256sum', decisio.PRIVATE_INPUT)))
        move = self.index(lambda e: e == ('exec', MOVE))
        gate_exit = self.index(lambda e: e == ('gate_exit',))
        scored_hash = self.index(lambda e: e == ('exec', ('sha256sum', '/proc/40/root/inputs/text/items.jsonl')))
        started = self.index(lambda e: e[0] == 'save' and e[1].get('execution_started') is True)
        marker = self.index(lambda e: e == ('exec', MARKER))
        wait = self.index(lambda e: e == ('exec', ('docker', 'wait', CONTAINER)))
        sequence = [build, download, launch, probe, *proof_files, proof_saved, gate, authorized, dispatched, transfer,
                    private_hash, move, gate_exit, scored_hash, started, marker, wait]
        self.assertEqual(sequence, sorted(sequence))

        # Same live ids: the container and service are re-read after the proof and again after the transfer.
        identity = lambda e: e[0] == 'exec' and e[1][:2] == ('docker', 'inspect') and e[1][-1] == CONTAINER \
            and '.State.StartedAt' in e[1][3]
        service = lambda e: e[0] == 'exec' and e[1][-2:] == (decisio.SERVICE_IDENTITY, '40')
        for check in (identity, service):
            self.assertTrue(proof_saved < self.index(check, gate) < authorized)
            self.assertTrue(gate_exit < self.index(check, gate_exit) < marker)
        # Network check, wait and logs address the proven container id, never the reusable name.
        self.assertIn(('docker', 'inspect', CONTAINER, '--format', '{{.HostConfig.NetworkMode}}'), provider.execs())
        self.assertIn(('docker', 'logs', '--tail', '20000', CONTAINER), provider.execs())
        self.assertEqual([c for c in provider.execs() if 'jev-pod-run' in c], [run])
        proof = state['catalogue_readiness']
        self.assertEqual((proof['pod_id'], proof['container_id'], proof['image'], proof['service']),
                         ('pod-1', CONTAINER, OVERLAY, '42 1000'))
        self.assertEqual(proof['overlay_lock_sha256'], decisio.LOCK_SHA)
        self.assertEqual(proof['probe_sha256'], sha(PROBE_BYTES))
        self.assertEqual(proof['container_pid'], '40')
        for name, data in PUBLIC_EVIDENCE.items():
            self.assertEqual((self.lifecycle_output / 'readiness' / name).read_bytes(), data)
        self.assertEqual(proof['weights_sha256'], sha(catalogue_runtime_supplement.canonical_json(
            self.recipe['weights'])))

        self.assertEqual([e[1] for e in self.events if e[0] == 'scp_to'],
                         ['/work/public-stage.tar', decisio.PRIVATE_INPUT])
        self.assertEqual(provider.files[decisio.SCORED_INPUT], ITEMS)
        self.assertNotIn(decisio.PRIVATE_INPUT, provider.files)
        self.assertFalse([c for c in provider.execs() if '/work/stage.tar' in c])
        self.assert_one_allocation(provider)
        self.assert_exact_teardown(provider)
        self.assertEqual(self.alerts, [])

    def test_public_stage_holds_no_protected_data(self):
        provider, _, call = self.lifecycle()
        call()
        archive_bytes = next(e[2] for e in self.events if e[0] == 'scp_to' and e[1] == '/work/public-stage.tar')
        self.assertNotIn(SENTINEL, archive_bytes)
        with tarfile.open(fileobj=io.BytesIO(archive_bytes)) as archive:
            members = {m.name: archive.extractfile(m).read() for m in archive.getmembers()}
        self.assertEqual(set(members), decisio.PUBLIC_FILES | {'work/driver/decisio_readiness.sh',
                                                              'work/driver/probe.py'})
        self.assertFalse([name for name in members if name.startswith('work/inputs/')])
        self.assertEqual(members['work/driver/decisio_readiness.sh'], decisio.ENTRYPOINT)
        self.assertEqual(members['work/driver/probe.py'], PROBE_BYTES)
        self.assertEqual(self.private_path.read_bytes(), ITEMS)
        self.assertNotIn(SENTINEL.decode(), json.dumps([e[1] for e in self.events if e[0] == 'save']))

    def test_entrypoint_waits_on_the_host_marker_for_the_first_service(self):
        entry = decisio.ENTRYPOINT.decode()
        self.assertIn('source /input/services.sh || exit 2', entry)
        self.assertIn('while [ ! -f /readiness-control/start-score ]', entry)
        self.assertLess(entry.index('start-score'), entry.index('exec python3 /driver/pod_driver.py'))
        self.assertIn('PID_0=', pod_runner.render_services_sh(self.recipe))
        # The container must see the marker the host touches.
        self.assertEqual(decisio.READ_ONLY_BINDS['/readiness-control'] + '/start-score', MARKER[1])

    def assert_refused_before_dispatch(self, provider, state, call, code=decisio.HOLD):
        with self.assertRaises(measurement_dispatch.OperationalHold) as caught:
            call()
        self.assertEqual(str(caught.exception), code)
        self.assertEqual(provider.unexpected, [])
        self.assertEqual([e[1] for e in self.events if e[0] == 'scp_to' and e[1] != '/work/public-stage.tar'], [])
        self.assertFalse([e for e in self.events if e[0] == 'scp_to' and SENTINEL in e[2]])
        self.assertNotIn(decisio.PRIVATE_INPUT, provider.files)
        self.assertNotIn(decisio.SCORED_INPUT, provider.files)
        self.assertNotIn(MOVE, provider.execs())
        self.assertNotIn(MARKER, provider.execs())
        self.assertNotIn(True, self.snapshots('input_dispatched'))
        self.assertNotIn(True, self.snapshots('execution_started'))
        self.assertEqual(provider.provider_calls('scp_from'), [])
        self.assertEqual((state['creation_attempts'], state['pod_id'], state['last_pod_id'],
                          state['cleanup_uncertain']), (1, None, 'pod-1', False))
        self.assert_one_allocation(provider)
        self.assert_exact_teardown(provider)
        # The same order state may never rent a second pod.
        before = list(self.events)
        _, _, again = self.lifecycle(state=copy.deepcopy(state), provider=provider)
        with self.assertRaisesRegex(pod_runner.PodRunError, 'retry budget exhausted'):
            again()
        self.assert_one_allocation(provider)
        self.events[:] = before  # callers assert on the refused attempt itself

    def test_bad_public_probe_never_transfers_protected_input(self):
        faults = {
            'probe exit status': {'probe_fails': True},
            'service never ready': {'never_ready': True},
            'evidence missing a file': {'evidence': {'raw.jsonl': 'a' * 64}},
            'evidence not a digest': {'evidence': {'raw.jsonl': 'a' * 64, 'receipt.json': 'ok'}},
            'probe left scored output': {'scored_output_left': True},
            'container launch fails': {'run_fails': True},
            'container id is not an id': {'container_id': 'jev-pod-run'},
        }
        for name, behavior in faults.items():
            with self.subTest(name):
                self.assert_refused_before_dispatch(*self.lifecycle(behavior))

    def test_readiness_copy_corruption_and_insufficient_ttl_never_transfer(self):
        for behavior, wait, hold in (({'corrupt_readiness_copy': True}, 0, decisio.HOLD),
                                     ({}, 120, 'decisio_readiness_ttl_margin_insufficient')):
            with self.subTest(hold=hold):
                provider, state, call = self.lifecycle(behavior=behavior)
                with mock.patch.object(pod_runner, '_utcnow',
                                       return_value=pod_runner._utcnow() + timedelta(minutes=wait)):
                    with self.assertRaisesRegex(measurement_dispatch.OperationalHold, hold):
                        call()
                self.assertFalse(state.get('input_dispatched'))
                self.assertNotIn(decisio.PRIVATE_INPUT, provider.files)
                self.assertNotIn(MARKER, provider.execs())
                self.assert_exact_teardown(provider)

    def test_expired_or_rejected_dispatch_authority_stops_before_transfer(self):
        for result in (False, None, 1, PermissionError('synthetic authorization expiry')):
            with self.subTest(result=result):
                provider, state, call = self.lifecycle()

                def receipt():
                    self.assertIn(('gate_enter',), self.events)
                    self.assertNotIn(('gate_exit',), self.events)
                    self.assertFalse(state.get('input_dispatched'))
                    if isinstance(result, Exception):
                        raise result
                    return result

                self.ready.dispatch_recheck = receipt
                with self.assertRaisesRegex(measurement_dispatch.OperationalHold, decisio.DISPATCH_HOLD):
                    call()
                self.assertFalse(state.get('input_dispatched'))
                self.assertNotIn(decisio.PRIVATE_INPUT, provider.files)
                self.assertNotIn(MARKER, provider.execs())
                self.assert_exact_teardown(provider)

    def test_short_ttl_refuses_before_rental(self):
        provider, state, call = self.lifecycle(ttl=1)
        with self.assertRaisesRegex(measurement_dispatch.OperationalHold, 'decisio_readiness_ttl_margin_insufficient'):
            call()
        self.assertFalse(state.get('input_dispatched'))
        self.assertFalse(provider.provider_calls('reserve'))

    def test_wrong_overlay_never_transfers_protected_input(self):
        for key, value in (('lock_sha256', '0' * 64), ('image_id', 'vllm-0.30')):
            with self.subTest(key):
                self.supplement = {**self.supplement, key: value}
                self.assert_refused_before_dispatch(*self.lifecycle())
                self.supplement = {**self.supplement, 'lock_sha256': decisio.LOCK_SHA, 'image_id': 'vllm-0.31'}

    def test_identity_change_during_public_probe_is_refused(self):
        for name, mutate in MUTATIONS.items():
            with self.subTest(name):
                provider, state, call = self.lifecycle(hooks={'during_probe': mutate})
                self.assert_refused_before_dispatch(provider, state, call)
                self.assertEqual(provider.hooks, {}, 'fault was injected')
                self.assertNotIn(('gate_enter',), self.events[:self.index(lambda e: e[0] == 'rm')])
                self.assertNotIn('catalogue_readiness', state)

    def test_identity_change_between_proof_and_dispatch_is_refused(self):
        for name, mutate in MUTATIONS.items():
            with self.subTest(name):
                provider, state, call = self.lifecycle()
                fired = []

                def change():
                    if not fired:
                        fired.append(True)
                        mutate(provider)
                self.gate_hook = change
                self.assert_refused_before_dispatch(provider, state, call)
                self.assertEqual(fired, [True])
                self.assertIn('catalogue_readiness', state, 'the public proof itself had passed')
                self.gate_hook = None

    def test_local_digest_mismatch_never_transfers_protected_input(self):
        self.private_path.write_bytes(ITEMS + b'changed on the host\n')
        self.assert_refused_before_dispatch(*self.lifecycle(), code='decisio_input_digest_differs')

    def assert_refused_after_dispatch(self, provider, state, call):
        with self.assertRaises(measurement_dispatch.OperationalHold) as caught:
            call()
        self.assertEqual(str(caught.exception), 'partial_measurement_requires_reconciliation')
        self.assertEqual(provider.unexpected, [])
        self.assertEqual(provider.hooks, {})
        self.assertNotIn(MARKER, provider.execs())
        self.assertFalse([c for c in provider.execs() if c[:2] == ('docker', 'wait')])
        self.assertNotIn(True, self.snapshots('execution_started'))
        last = [e[1] for e in self.events if e[0] == 'save'][-1]
        self.assertEqual((last['input_dispatched'], last['execution_started'], last['scored_dispatch_uncertain'],
                          last['measurement_completed']), (True, False, True, False))
        dispatched = self.index(lambda e: e[0] == 'save' and e[1].get('input_dispatched') is True)
        self.assertLess(dispatched, self.index(lambda e: e[0] == 'scp_to' and e[1] == decisio.PRIVATE_INPUT))
        self.assertEqual(state['last_pod_id'], 'pod-1')
        self.assert_one_allocation(provider)
        self.assert_exact_teardown(provider)

    def test_wrong_remote_digest_keeps_dispatch_and_never_moves_or_releases(self):
        provider, state, call = self.lifecycle({'corrupt_transfer': True})
        self.assert_refused_after_dispatch(provider, state, call)
        self.assertIn(('sha256sum', decisio.PRIVATE_INPUT), provider.execs())
        self.assertNotIn(MOVE, provider.execs())
        self.assertNotIn(decisio.SCORED_INPUT, provider.files)

    def test_change_during_transfer_or_after_move_never_releases_scoring(self):
        faults = {
            'service replaced during transfer': ('during_transfer', MUTATIONS['service replaced']),
            'container restarted during transfer': ('during_transfer', MUTATIONS['container restarted']),
            'input directory replaced after move': ('after_move', MUTATIONS['input directory replaced']),
            'scored file differs after move': (
                'after_move', lambda p: p.files.__setitem__(decisio.SCORED_INPUT, b'different bytes')),
            'output appears before release': (
                'after_move', lambda p: p.behavior.__setitem__('scored_output_left', True)),
        }
        for name, (point, mutate) in faults.items():
            with self.subTest(name):
                self.assert_refused_after_dispatch(*self.lifecycle(hooks={point: mutate}))


class RunTests(DecisioBase):
    """pod_runner.run around the same lifecycle: staging split, single attempt, receipt, temp-file removal."""

    def setUp(self):
        super().setUp()
        self.accepted = {'lock': {'image_id': 'vllm-0.31'}, 'lock_sha256': decisio.LOCK_SHA}
        self._patch(catalogue_runtime_supplement, 'preflight', lambda job, recipe: self.accepted)
        self.output = self.tmp / 'out'

    def run_order(self, provider, **overrides):
        options = {'rid': decisio.ORDER, 'job': self.job, 'provider': provider, 'alert': self.alerts.append,
                   'pre_upload_gate': self.gate, 'catalogue_readiness': self.readiness(),
                   'measurement_pins_factory': lambda: self.pins}
        options.update(overrides)
        rid, job = options.pop('rid'), options.pop('job')
        return pod_runner.run(rid, job, self.recipe, self.output, self.pins, 20.0, **options)

    def provider(self, **behavior):
        return DecisioProvider(self.events, {'rows': 1500, **behavior})

    def test_success_receipt_carries_the_proof_and_is_reused_without_a_pod(self):
        provider = self.provider()
        receipt = self.run_order(provider)
        self.assertEqual(provider.unexpected, [])
        state = json.loads((self.pods_dir / f'{decisio.ORDER}.json').read_text())
        self.assertEqual(receipt['catalogue_readiness'], state['catalogue_readiness'])
        self.assertEqual(receipt['runtime_supplement']['effective_image'], OVERLAY)
        self.assertEqual((receipt['rows'], receipt['pod_id'], receipt['network_mode']), (1500, 'pod-1', 'none'))
        self.assert_one_allocation(provider)
        self.assert_exact_teardown(provider)
        self.assertEqual(len(provider.local_paths), 2)
        self.assertFalse([path for path in provider.local_paths if path.exists()], 'local stage files removed')

        calls = len(provider.calls)
        self.assertEqual(self.run_order(provider), receipt)
        self.assertEqual(len(provider.calls), calls)
        receipt_file = self.output / 'receipt.json'
        receipt_file.write_text(json.dumps({**receipt, 'catalogue_readiness': {}}))
        with self.assertRaisesRegex(measurement_dispatch.OperationalHold, '^existing_measurement_receipt_changed$'):
            self.run_order(provider)
        self.assertEqual(len(provider.calls), calls)

    def test_retryable_pod_failure_still_gets_only_one_allocation(self):
        provider = self.provider(sha_bad=True)  # PodRunError, which ordinary orders retry on a fresh pod
        with self.assertRaisesRegex(measurement_dispatch.OperationalHold, '^gpu_pod_run_failed$') as caught:
            self.run_order(provider)
        # No second loop pass may replace the real failure with the allocation limit's own refusal.
        self.assertIn('sha256 mismatch', str(caught.exception.__cause__))
        self.assert_one_allocation(provider)
        self.assert_exact_teardown(provider)
        self.assertEqual(provider.local_paths, [])

    def test_failed_probe_removes_local_files_after_one_allocation(self):
        provider = self.provider(probe_fails=True)
        created = []
        real_stage_tarball, real_stage_input = pod_runner._stage_tarball, decisio.stage_input
        self._patch(pod_runner, '_stage_tarball', lambda s: created.append(real_stage_tarball(s)) or created[-1])
        self._patch(decisio, 'stage_input', lambda d: created.append(real_stage_input(d)) or created[-1])
        with self.assertRaisesRegex(measurement_dispatch.OperationalHold, f'^{decisio.HOLD}$'):
            self.run_order(provider)
        self.assert_one_allocation(provider)
        self.assert_exact_teardown(provider)
        self.assertEqual(len(created), 2)
        self.assertFalse([path for path in created if path.exists()])

    def test_corrupt_transfer_is_never_retried(self):
        provider = self.provider(corrupt_transfer=True)
        for _ in range(2):
            with self.assertRaisesRegex(measurement_dispatch.OperationalHold,
                                        '^partial_measurement_requires_reconciliation$'):
                self.run_order(provider)
        self.assert_one_allocation(provider)
        self.assert_exact_teardown(provider)
        self.assertNotIn(MARKER, provider.execs())
        self.assertFalse((self.output / 'receipt.json').exists())

    def assert_held_before_provider(self, provider, **overrides):
        with self.assertRaisesRegex(measurement_dispatch.OperationalHold, f'^{decisio.HOLD}$'):
            self.run_order(provider, **overrides)
        if provider is not None:
            self.assertEqual(provider.calls, [])
            self.assertEqual(self.events, [])
        self.assertFalse(self.pods_dir.exists())
        self.assertFalse(self.output.exists())

    def test_missing_or_foreign_route_arguments_hold_before_the_provider(self):
        class Subclass(decisio.Readiness):
            pass
        good = self.readiness()
        foreign_job = self.tmp / 'jobs' / OTHER_ORDER
        shutil.copytree(self.job, foreign_job)
        cases = {
            'no readiness': {'catalogue_readiness': None},
            'no readiness, order only as request id': {'catalogue_readiness': None, 'job': foreign_job},
            'no readiness, order only as job folder': {'catalogue_readiness': None, 'rid': OTHER_ORDER},
            'readiness subclass': {'catalogue_readiness': Subclass(self.job, self.admission(), self.recipe, self.dispatch_recheck)},
            'duck-typed readiness': {'catalogue_readiness': mock.Mock()},
            'readiness for a foreign request id': {'catalogue_readiness': good, 'rid': OTHER_ORDER},
            'readiness for a foreign job folder': {'catalogue_readiness': good, 'job': foreign_job},
            'allocation gate': {'allocation_gate': mock.Mock(return_value=1)},
            'no upload gate': {'pre_upload_gate': None},
            'image benchmark': {'benchmarks': ('jevbench', 'imagejevbench')},
        }
        for name, overrides in cases.items():
            with self.subTest(name):
                self.assert_held_before_provider(self.provider(), **overrides)
        with self.subTest('fallback provider'):
            self.assert_held_before_provider(self.provider(), fallback_providers=(self.provider(),))
        for name, attribute, value in (('other provider', 'name', 'lium'),
                                       ('unsealed provider', 'sealed_custody_ok', False),
                                       ('truthy custody flag', 'sealed_custody_ok', 1)):
            with self.subTest(name):
                provider = self.provider()
                setattr(provider, attribute, value)
                self.assert_held_before_provider(provider)
        with self.subTest('no provider'):
            self.assert_held_before_provider(None)

    def test_changed_scope_after_construction_holds_before_the_provider(self):
        good_accepted = dict(self.accepted)
        for name, accepted in (('no catalogue lock', None),
                               ('other lock', {**good_accepted, 'lock_sha256': '0' * 64}),
                               ('other image', {**good_accepted, 'lock': {'image_id': 'vllm-0.30'}})):
            with self.subTest(name):
                self.accepted = accepted
                self.assert_held_before_provider(self.provider())
        self.accepted = good_accepted
        with self.subTest('other method'):
            ready = self.readiness()
            self.pins['profile']['method'] = 'jevbench-v15'
            self.assert_held_before_provider(self.provider(), catalogue_readiness=ready)
            self.pins['profile']['method'] = 'jevbench-v16'
        with self.subTest('runtime binding drift'):
            ready = self.readiness()
            ready.binding = {**ready.binding, 'pod_runner_sha256': '0' * 64}
            self.assert_held_before_provider(self.provider(), catalogue_readiness=ready)
        with self.subTest('probe bytes drift'):
            ready = self.readiness()
            ready.probe = b'other probe'
            self.assert_held_before_provider(self.provider(), catalogue_readiness=ready)

    def test_unexpected_staged_file_holds_before_the_provider(self):
        real = pod_runner.build_staging
        for name, change in (('extra protected file', lambda s: {**s, 'work/inputs/extra.jsonl': ITEMS}),
                             ('input missing', lambda s: {k: v for k, v in s.items() if k != decisio.INPUT})):
            with self.subTest(name):
                provider = self.provider()
                with mock.patch.object(pod_runner, 'build_staging', lambda *a, **k: change(real(*a, **k))):
                    with self.assertRaisesRegex(measurement_dispatch.OperationalHold, f'^{decisio.HOLD}$'):
                        self.run_order(provider)
                self.assertEqual(provider.calls, [])


class AdmissionTests(DecisioBase):
    def test_missing_or_foreign_admission_is_refused(self):
        good = self.admission()
        cases = {
            'empty': {},
            'no runtime binding': {'order_id': decisio.ORDER},
            'foreign order': {**good, 'order_id': OTHER_ORDER},
            'foreign binding': {**good, 'runtime_preflight': {**good['runtime_preflight'],
                                                              'recipe_sha256': '0' * 64}},
            'binding with an extra key': {**good, 'runtime_preflight': {**good['runtime_preflight'], 'x': 1}},
        }
        for name, admission in cases.items():
            with self.subTest(name), self.assertRaisesRegex(measurement_dispatch.OperationalHold, f'^{decisio.HOLD}$'):
                decisio.Readiness(self.job, admission, self.recipe, self.dispatch_recheck)

    def test_changed_or_missing_frozen_files_are_refused(self):
        for relative in ('trusted-runner/POD-RECIPE.json', 'trusted-runner/UPSTREAM-MANIFEST.json',
                         'review/' + decisio.PROBE):
            path = self.job / relative
            original = path.read_bytes()
            original_mode = stat.S_IMODE(path.stat().st_mode)
            for name, change in (('changed', lambda: path.write_bytes(original + b' ')), ('missing', path.unlink)):
                with self.subTest(f'{relative} {name}'):
                    change()
                    with self.assertRaisesRegex(measurement_dispatch.OperationalHold, f'^{decisio.HOLD}$'):
                        decisio.Readiness(self.job, self.admission(), self.recipe, self.dispatch_recheck)
                    path.write_bytes(original)
                    path.chmod(original_mode)
        with self.subTest('recipe argument differs'), self.assertRaises(measurement_dispatch.OperationalHold):
            decisio.Readiness(self.job, self.admission(), {**self.recipe, 'model': 'other'}, self.dispatch_recheck)

    def measure_patches(self, admission):
        state_root = self.tmp / 'v16-state'
        (state_root / 'requests').mkdir(parents=True, exist_ok=True)
        (state_root / 'requests' / f'{decisio.ORDER}.json').write_text('{}')
        self._patch(v16_profiles, 'STATE_ROOT', state_root)
        admission = {'generation': 'synthetic', **admission}
        self._patch(v16_profiles, 'accepted', mock.Mock(return_value=(admission, self.pins, {})))
        self._patch(v16_profiles, 'retirement', mock.Mock())  # never load the real rotation tool
        run = mock.Mock(return_value='synthetic record')
        self._patch(pod_runner, 'run', run)
        return run

    def test_measure_passes_the_explicit_provider_and_readiness(self):
        run = self.measure_patches(self.admission())
        provider = DecisioProvider(self.events)
        self.assertEqual(v16_profiles.measure(self.job, provider=provider, dispatch_recheck=self.dispatch_recheck), 'synthetic record')
        options = run.call_args.kwargs
        self.assertIs(options['provider'], provider)
        self.assertIs(type(options['catalogue_readiness']), decisio.Readiness)
        self.assertEqual(options['catalogue_readiness'].dispatch_recheck, self.dispatch_recheck)
        self.assertIsNone(options['allocation_gate'])
        self.assertIsNone(options['runtime_preflight'])
        self.assertTrue(callable(options['pre_upload_gate']))
        self.assertEqual(provider.calls, [])

    def test_measure_refuses_a_foreign_admission_before_the_provider(self):
        run = self.measure_patches({**self.admission(), 'order_id': OTHER_ORDER})
        provider = DecisioProvider(self.events)
        with self.assertRaisesRegex(measurement_dispatch.OperationalHold, f'^{decisio.HOLD}$'):
            v16_profiles.measure(self.job, provider=provider, dispatch_recheck=self.dispatch_recheck)
        run.assert_not_called()
        self.assertEqual(provider.calls, [])

    def test_measure_holds_on_provider_or_topup_before_reading_the_admission(self):
        accepted = mock.Mock(side_effect=AssertionError('admission must not be read'))
        self._patch(v16_profiles, 'accepted', accepted)
        lium, unsealed = DecisioProvider(self.events), DecisioProvider(self.events)
        lium.name, unsealed.sealed_custody_ok = 'lium', False
        for name, options in (('no provider', {}), ('other provider', {'provider': lium}),
                              ('unsealed provider', {'provider': unsealed}),
                              ('scoped top-up', {'provider': DecisioProvider(self.events), 'scoped_topup': True})):
            with self.subTest(name), self.assertRaisesRegex(measurement_dispatch.OperationalHold, f'^{decisio.HOLD}$'):
                v16_profiles.measure(self.job, **options)
        with self.assertRaisesRegex(measurement_dispatch.OperationalHold, decisio.DISPATCH_HOLD):
            v16_profiles.measure(self.job, provider=DecisioProvider(self.events))
        with self.assertRaisesRegex(ValueError, 'scoped to the Decisio readiness route'):
            v16_profiles.measure(self.tmp / 'jobs' / OTHER_ORDER, provider=DecisioProvider(self.events))
        accepted.assert_not_called()


if __name__ == '__main__':
    unittest.main()
