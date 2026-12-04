"""Synthetic first-party tests; no wheels are installed and no container or customer code runs."""
import ast
import hashlib
import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import measurement_dispatch
import pod_runner
import order_admission_registry
import starlord_v22_runtime_supplement
import vlx_decide_runtime_supplement
import verda_provider
import apus_reflex_runtime_supplement as S

IID = 'sha256:' + 'b' * 64
LOCAL_CONTEXT = S.CONTEXT  # host-only (~2.8 MB public artefacts); the real-pin test is skipped where it is absent
LEAD_RECIPE = Path('/home/flori/jobs/fastlane-native-7aa24bfa/bundle/out/POD-RECIPE.json')  # host-only pre-freeze recipe


def recipe(**extra):
    value = {'kind': 'http_typesafe', 'image': S.BASE_IMAGE}
    value.update(extra)
    return value


class FakeProvider:
    def __init__(self, sha=S.CONTEXT_SHA, iid=IID, inspected=None):
        self.calls, self.sha, self.iid, self.inspected = [], sha, iid, inspected or iid

    def exec(self, pod_id, command, timeout=600):
        self.calls.append(('exec', tuple(command), timeout))
        out = ''
        if command[0] == 'sha256sum':
            out = f'{self.sha}  {command[1]}\n'
        elif command[0] == 'cat':
            out = self.iid + '\n'
        elif command[:3] == ['docker', 'image', 'inspect']:
            out = self.inspected + '\n'
        return SimpleNamespace(returncode=0, stdout=out, stderr='')

    def scp_to(self, pod_id, local, remote, timeout=None):
        self.calls.append(('scp_to', local, remote))


class Tests(unittest.TestCase):
    def context(self, files=None):
        """A synthetic context whose pins are patched to match (the real wheelhouse stays untouched)."""
        files = files or {name: name.encode() for name in S.FILES}
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        path = Path(temporary.name) / 'context.tar'
        with tarfile.open(path, 'w') as archive:
            for name, data in files.items():
                info = tarfile.TarInfo(name)
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
        pins = {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}
        return path, pins, hashlib.sha256(path.read_bytes()).hexdigest()


    def test_active_only_for_exact_order_kind_and_base(self):
        root = '/home/flori/jobs/fastlane-evaluations/'
        self.assertEqual(S.ORDERS, frozenset({'7aa24bfa-5935-4949-b867-fc287ff9be5a'}))
        with patch.object(order_admission_registry, 'load', return_value={'entries': []}):
            job = root + S.ORDER
            self.assertTrue(S.active(job, recipe()))
            self.assertFalse(S.active(job[:-1] + ('0' if job[-1] != '0' else '1'), recipe()))
            self.assertFalse(S.active(job + '-x', recipe()))
            self.assertFalse(S.active(root + S.ORDER[:8], recipe()))
            self.assertFalse(S.active(job, recipe(kind='python_inprocess')))
            self.assertFalse(S.active(job, recipe(kind='aplomb_native')))
            self.assertFalse(S.active(job, recipe(image=S.BASE_IMAGE.split('@')[0])))
            self.assertFalse(S.active(job, recipe(image=starlord_v22_runtime_supplement.BASE_IMAGE)))
            self.assertFalse(S.active(job, None))
            # No other reviewed supplement selects this order on this base, and this one selects no earlier order.
            for name in sorted(p.stem for p in Path(S.__file__).parent.glob('*_runtime_supplement.py')):
                if name in ('apus_reflex_runtime_supplement', 'catalogue_runtime_supplement', 'ryotide_runtime_supplement'):
                    continue
                other = __import__(name)
                if hasattr(other, 'active'):
                    self.assertFalse(other.active(job, recipe()), name)
                for order in sorted(getattr(other, 'ORDERS', ()) or ([other.ORDER] if hasattr(other, 'ORDER') else [])):
                    self.assertFalse(S.active(root + order, recipe()), (name, order))

    def test_base_image_is_digest_pinned_and_valid_recipe_image(self):
        self.assertTrue(pod_runner.IMAGE_RE.fullmatch(S.BASE_IMAGE))
        self.assertEqual(S.BASE_IMAGE, 'vllm/vllm-openai:v0.33.0'
                         '@sha256:d825baf9ce4b1b6bfc5ecc7b79880c7e6748c65a72d697ce3d47607aafa84c6e')

    def test_context_inventory_is_public_wheels_lock_dockerfile_and_checks(self):
        fixed = {'Dockerfile.runtime-supplement', 'runtime-supplement-requirements.lock.txt', 'scoped_pip_check.py',
                 'apus_reflex_assert.py'}
        self.assertTrue(fixed <= set(S.FILES))
        for name in set(S.FILES) - fixed:
            self.assertTrue(name.startswith('wheels/') and name.endswith('.whl') and '/' not in name[7:], name)
        self.assertEqual(len(S.FILES), 6)
        self.assertFalse(any(name.endswith(('.pt', '.pth', '.bin', '.pkl', '.tar.gz', '.zip')) for name in S.FILES))
        # vllm, torch, triton, transformers and the CUDA wheels come from the pinned base image; nothing from the customer.
        self.assertFalse(any(name.startswith(('wheels/torch-', 'wheels/vllm-', 'wheels/triton-', 'wheels/transformers-',
                                              'wheels/nvidia_', 'wheels/apus', 'wheels/flash_attn-')) for name in S.FILES))
        self.assertEqual(S.FILES['wheels/pydantic-2.14.3-py3-none-any.whl'],
                         '3f7b347782ab7e4cf4c798496ae3a82787d9f21ec12676a9c564355eeef8daa8')
        self.assertEqual(S.FILES['wheels/pydantic_core-2.50.4-cp312-cp312-manylinux2014_x86_64.manylinux_2_17_x86_64.whl'],
                         'c81d98e27d9d9261909dcccab1ba5d6ea1c98b0bb9470e368604614fd1d36ddd')
        self.assertFalse(any(('cp311' in name or 'cp313' in name) for name in S.FILES))
        self.assertNotEqual(S.REMOTE_ROOT, starlord_v22_runtime_supplement.REMOTE_ROOT)
        self.assertNotEqual(S.REMOTE_ROOT, vlx_decide_runtime_supplement.REMOTE_ROOT)
        self.assertGreaterEqual(S.CONTEXT_LIMIT, 3 * 1024 * 1024)

    def test_gpu_is_hopper_h100_then_h200_for_this_order(self):
        self.assertEqual(S.GPU, ('H100', 80))
        self.assertEqual(S.GPUS, (('H100', 80), ('H200', 141)))
        self.assertIn(S.GPU, pod_runner.GPU_PREFERENCE)
        self.assertEqual(verda_provider.INSTANCE_TYPES[S.GPU[0]], S.INSTANCE_TYPE)
        generic = [g for g in pod_runner.GPU_PREFERENCE if g[1] >= 80]
        self.assertIn(('A100', 80), generic)  # the generic list would allow a non-Hopper GPU without FA3
        job = '/home/flori/jobs/fastlane-evaluations/' + S.ORDER
        with patch.object(order_admission_registry, 'load', return_value={'entries': []}):
            self.assertEqual(S.gpu_candidates(job, recipe(), generic), [('H100', 80), ('H200', 141)])
            self.assertIs(S.gpu_candidates(job, recipe(kind='python_inprocess'), generic), generic)
            self.assertIs(S.gpu_candidates(job[:-1] + '0', recipe(), generic), generic)
        source = Path(pod_runner.__file__).read_text()
        self.assertIn('candidates = apus_reflex_runtime_supplement.gpu_candidates(job_dir, recipe, candidates)', source)
        self.assertIn('apus_reflex_runtime_supplement.build(provider, pod_id)', source)

    def test_attempt_rate_is_scoped_to_this_order(self):
        job = '/home/flori/jobs/fastlane-evaluations/' + S.ORDER
        self.assertEqual(S.ATTEMPT_RATE_USD, 7.60)
        self.assertLessEqual(S.ATTEMPT_RATE_USD, 12.5)  # the paid-lane guard ceiling
        with patch.object(order_admission_registry, 'load', return_value={'entries': []}):
            self.assertEqual(pod_runner._attempt_rate(recipe(), job), S.ATTEMPT_RATE_USD)
            self.assertEqual(pod_runner._attempt_rate(recipe(), job[:-1] + '0'), pod_runner.caps().max_hourly_usd)
            self.assertEqual(pod_runner._attempt_rate(recipe(kind='python_inprocess'), job), pod_runner.caps().max_hourly_usd)

    def test_registry_admitted_other_order_inherits_no_money_or_gpu_exception(self):
        other = '/home/flori/jobs/fastlane-evaluations/0f0e0d0c-7aa2-4bfa-8000-00000000a0a0'
        generic = [g for g in pod_runner.GPU_PREFERENCE if g[1] >= 80]
        with patch.object(order_admission_registry, 'admitted', return_value=True):
            self.assertTrue(S.active(other, recipe()))            # the build may be reused by an admitted order ...
            self.assertFalse(S.exact_order(other, recipe()))      # ... but the deputy exception is exact-order only
            self.assertIsNone(S.attempt_rate(other, recipe()))
            self.assertIs(S.gpu_candidates(other, recipe(), generic), generic)
            self.assertEqual(pod_runner._attempt_rate(recipe(), other), pod_runner.caps().max_hourly_usd)
        job = '/home/flori/jobs/fastlane-evaluations/' + S.ORDER
        with patch.object(order_admission_registry, 'load', return_value={'entries': []}):
            self.assertTrue(S.exact_order(job, recipe()))
            self.assertEqual(S.attempt_rate(job, recipe()), 7.60)
            self.assertIsNone(S.attempt_rate(job, recipe(kind='python_inprocess')))

    def test_pod_runner_reserve_and_created_price_use_the_exact_order_rate(self):
        source = Path(pod_runner.__file__).read_text()
        self.assertEqual(source.count('apus_reflex_runtime_supplement.attempt_rate('), 2)
        self.assertIn('apus_rate if apus_rate is not None else caps().max_hourly_usd)\n'
                      '        reservation = provider.reserve(job, "pod-measure", reserve_hourly, budget, lease_hours)', source)
        self.assertIn('hourly_cap = strands_decider_e2b_runtime_supplement.MAX_HOURLY_USD if strands_e2b else (\n'
                      '            apus_rate if apus_rate is not None else caps().max_hourly_usd)', source)

    @unittest.skipUnless(LEAD_RECIPE.is_file(), 'host-only order recipe not present')
    def test_order_recipe_selects_the_supplement(self):
        import json
        value = json.loads(LEAD_RECIPE.read_text())
        self.assertEqual(value['image'], S.BASE_IMAGE)
        with patch.object(order_admission_registry, 'load', return_value={'entries': []}):
            self.assertTrue(S.active('/home/flori/jobs/fastlane-evaluations/' + S.ORDER, value))

    def test_host_registry_admission_needs_exact_module_base_and_context(self):
        job = '/home/flori/jobs/fastlane-evaluations/11111111-2222-4333-8444-555555555555'
        with patch.object(order_admission_registry, 'admitted', return_value=False) as admitted:
            self.assertFalse(S.active(job, recipe()))
        admitted.assert_called_once_with('11111111-2222-4333-8444-555555555555', S.__file__, S.BASE_IMAGE, S.CONTEXT_SHA)
        with patch.object(order_admission_registry, 'admitted', return_value=True):
            self.assertTrue(S.active(job, recipe()))
            self.assertFalse(S.active(job, recipe(kind='python_inprocess')))


    def test_check_context_accepts_exact_and_rejects_tampering(self):
        path, pins, digest = self.context()
        with patch.object(S, 'FILES', pins), patch.object(S, 'CONTEXT_SHA', digest):
            S.check_context(path)
            extra = dict({name: name.encode() for name in pins}, **{'wheels/unpinned.whl': b'x'})
            bad, _, bad_digest = self.context(extra)
            with patch.object(S, 'CONTEXT_SHA', bad_digest), self.assertRaises(ValueError):
                S.check_context(bad)
            changed = {name: name.encode() for name in pins}
            changed['Dockerfile.runtime-supplement'] = b'FROM evil'
            bad, _, bad_digest = self.context(changed)
            with patch.object(S, 'CONTEXT_SHA', bad_digest), self.assertRaises(ValueError):
                S.check_context(bad)
        with self.assertRaises(ValueError):
            S.check_context(path)


    def test_build_runs_offline_build_and_returns_immutable_identity(self):
        path, pins, digest = self.context()
        provider = FakeProvider(sha=digest)
        with patch.object(S, 'FILES', pins), patch.object(S, 'CONTEXT_SHA', digest):
            result = S.build(provider, 'pod-1', path)
        self.assertEqual(result['effective_image'], IID)
        self.assertEqual(result['context_sha256'], digest)
        self.assertEqual(result['base_image'], S.BASE_IMAGE)
        builds = [call for call in provider.calls if call[0] == 'exec' and call[1][:2] == ('docker', 'build')]
        self.assertEqual(len(builds), 1)
        argv = builds[0][1]
        self.assertIn('--network', argv)
        self.assertEqual(argv[argv.index('--network') + 1], 'none')
        self.assertIn('--pull=false', argv)
        order = [call[1][0] if call[0] == 'exec' else 'scp' for call in provider.calls]
        self.assertLess(order.index('scp'), order.index('sha256sum'))
        self.assertLess(order.index('sha256sum'), order.index('tar'))
        self.assertLess(order.index('tar'), order.index('docker'))


    def test_build_host_pin_failure_is_hold_before_any_pod_effect(self):
        path, _, _ = self.context()
        provider = FakeProvider()
        with self.assertRaises(measurement_dispatch.OperationalHold) as raised:
            S.build(provider, 'pod-1', path)
        self.assertEqual(str(raised.exception), 'runtime_supplement_unaccepted')
        self.assertEqual(provider.calls, [])


    def test_build_pod_side_mismatches_are_retryable_run_errors(self):
        path, pins, digest = self.context()
        for provider in (FakeProvider(sha='c' * 64), FakeProvider(sha=digest, iid='latest'),
                         FakeProvider(sha=digest, inspected='sha256:' + 'd' * 64)):
            with patch.object(S, 'FILES', pins), patch.object(S, 'CONTEXT_SHA', digest), \
                    self.assertRaises(pod_runner.PodRunError):
                S.build(provider, 'pod-1', path)


    @unittest.skipUnless(LOCAL_CONTEXT.is_file(), 'host-only build context not present')
    def test_real_context_matches_every_pin(self):
        S.check_context(LOCAL_CONTEXT)


    def test_host_module_imports_no_model_stack(self):
        tree = ast.parse(Path(S.__file__).read_text())
        names = {alias.name.split('.')[0] for node in ast.walk(tree) if isinstance(node, (ast.Import, ast.ImportFrom))
                 for alias in node.names} | {node.module.split('.')[0] for node in ast.walk(tree)
                                             if isinstance(node, ast.ImportFrom) and node.module}
        self.assertFalse(names & {'torch', 'transformers', 'vllm', 'pydantic', 'fastapi', 'triton', 'subprocess', 'urllib', 'socket'})



if __name__ == '__main__':
    unittest.main()
