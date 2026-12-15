"""Exercise Starlord v2.4 admission and build staging with synthetic inputs."""

import contextlib
import copy
import hashlib
import io
import json
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import test_autopickup as pickup_tests
import autopickup
import native_owner
import pod_runner
import starlord_v22_runtime_supplement as v22
import starlord_v24_runtime_supplement as v24
import supplement_admission
from test_starlord_v22_runtime_supplement import FakeProvider, IID


class StarlordV24RuntimeTests(unittest.TestCase):
    def test_exact_order_recipe_and_image(self):
        recipe = {'kind': 'http_typesafe', 'image': v24.BASE_IMAGE}
        root = Path('/jobs/fastlane-evaluations')
        self.assertTrue(v24.active(root / v24.ORDER, recipe))
        for order in (*v22.ORDERS, v24.ORDER[:8], v24.ORDER + '-other'):
            self.assertFalse(v24.active(root / order, recipe))
        self.assertFalse(v24.active(root / v24.ORDER, dict(recipe, kind='python_inprocess')))
        self.assertFalse(v24.active(root / v24.ORDER, dict(recipe, image=v24.BASE_IMAGE.split('@')[0])))

    def test_reviewed_cuda_artifacts_and_new_fla_pins(self):
        legacy_wheels = {name: pin for name, pin in v22.FILES.items() if name.startswith('wheels/')}
        current_wheels = {name: pin for name, pin in v24.FILES.items() if name.startswith('wheels/')}
        self.assertEqual(set(legacy_wheels) - set(current_wheels), {
            'wheels/fla_core-0.4.1-py3-none-any.whl',
            'wheels/flash_linear_attention-0.4.1-py3-none-any.whl',
        })
        self.assertEqual(set(current_wheels) - set(legacy_wheels), {
            'wheels/fla_core-0.4.2-py3-none-any.whl',
            'wheels/flash_linear_attention-0.4.2-py3-none-any.whl',
        })
        self.assertEqual({name: current_wheels[name] for name in current_wheels.keys() & legacy_wheels},
                         {name: legacy_wheels[name] for name in current_wheels.keys() & legacy_wheels})
        self.assertEqual(v24.FILES['sdist/flash_attn-2.8.3.tar.gz'], v22.FILES['sdist/flash_attn-2.8.3.tar.gz'])

    def test_build_verifies_transfer_and_uses_an_offline_build(self):
        with tempfile.TemporaryDirectory() as temporary:
            context = Path(temporary) / 'context.tar'
            content = b'first-party test fixture'
            name = 'Dockerfile.runtime-supplement'
            info = tarfile.TarInfo(name)
            info.size = len(content)
            with tarfile.open(context, 'w') as archive:
                archive.addfile(info, io.BytesIO(content))
            digest = hashlib.sha256(context.read_bytes()).hexdigest()
            with patch.object(v24, 'FILES', {name: hashlib.sha256(content).hexdigest()}), \
                    patch.object(v24, 'CONTEXT_SHA', digest):
                pod = FakeProvider(sha=digest)
                self.assertEqual(v24.build(pod, 'test-pod', context)['effective_image'], IID)
                build = next(call[1] for call in pod.calls if call[0] == 'exec' and call[1][:2] == ('docker', 'build'))
                self.assertEqual(build[2:5], ('--network', 'none', '--pull=false'))
                wrong = FakeProvider(sha='e' * 64)
                with self.assertRaises(pod_runner.PodRunError):
                    v24.build(wrong, 'test-pod', context)
                self.assertFalse(any(call[0] == 'exec' and call[1][0] == 'docker' for call in wrong.calls))


class RepeatAdmissionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.job = self.root / '11111111-2222-4333-8444-555555555555'
        self.source = self.job / 'source'
        commit, tree = pickup_tests.pod_git_source(self.job, 'model')
        self.fetch = self.source / 'FETCH-RECEIPT-model.json'
        self.fetch.write_text(json.dumps({'which': 'model', 'url': 'https://' + v24.MODEL_REPO,
                                          'commit': commit, 'tree': tree}))
        serving = self.source / 'model/inference'
        serving.mkdir()
        self.serve = serving / 'serve.py'
        self.serve.write_text('# synthetic source, never executed\n')
        config = self.source / 'model/config.json'
        config.write_text('{}')
        self.weights = {'model.safetensors': 'a' * 64, 'tokenizer.json': 'b' * 64,
                        'config.json': hashlib.sha256(config.read_bytes()).hexdigest()}
        self.listing = {'schema_version': 1, 'provenance': 'trusted_host_pinned_git_ls_tree',
                        'which': 'model', 'commit': commit, 'tree': tree,
                        'files': [{'path': name, 'mode': '100644', **(
                            {} if name == 'config.json' else {'lfs_oid_sha256': digest}
                        )} for name, digest in self.weights.items()]}
        serve = self.serve.read_bytes()
        blob = b'blob ' + str(len(serve)).encode() + b'\0' + serve
        self.listing['files'].append({'path': 'inference/serve.py', 'mode': '100644',
                                      'git_blob_oid': hashlib.sha1(blob).hexdigest()})
        self.listing['file_count'] = len(self.listing['files'])
        self.listing_path = self.source / 'TREE-LISTING-model.json'
        self.listing_path.write_text(json.dumps(self.listing))
        self.recipe = {
            'schema_version': 1, 'kind': 'http_typesafe', 'image': v24.BASE_IMAGE, 'min_vram_gb': 80,
            'weights': [{'repo': 'xsdfasfgsa/Starlord-27B-v2.4', 'revision': commit,
                         'dir': 'starlord', 'sha256': self.weights}],
            'code': {'source': 'model', 'commit': commit, 'tree': tree},
            'services': [{'argv': ['python3', '/code/inference/serve.py'], 'env': {'HF_HUB_OFFLINE': '1'},
                          'ready_url': 'http://127.0.0.1:8000/health'}],
            'model': 'starlord', 'endpoint': 'http://127.0.0.1:8000',
        }
        shape = native_owner._recipe_shape(self.recipe, keep_weight_names=True)
        patches = contextlib.ExitStack()
        self.addCleanup(patches.close)
        patches.enter_context(patch.object(v24, 'RECIPE_SHAPE_SHA', hashlib.sha256(
            json.dumps(shape, sort_keys=True).encode()).hexdigest()))
        # Unit fixture pins from our own source. The precedent replay checks the shipped pins separately.
        spec = supplement_admission.FAMILIES[v24.FAMILY]
        patches.enter_context(patch.dict(supplement_admission.FAMILIES, {v24.FAMILY: {
            **spec, 'files': {'model/config.json': self.weights['config.json']},
            'tree': ('model/inference', supplement_admission.tree_sha256(self.source, 'model/inference')),
        }}))
        self.bundle = self.job / 'runner-prepare/trusted-runner'
        self.bundle.mkdir(parents=True)
        (self.bundle / 'POD-RECIPE.json').write_text(json.dumps(self.recipe))
        (self.bundle / 'RUNTIME.json').write_text('{"jevbench":{"backend":"gpu_pod"}}')
        (self.bundle / 'MEASUREMENT-META.json').write_text('{}')

    def freeze(self):
        self.assertIsNotNone(supplement_admission.write_receipt(self.job, self.bundle))
        autopickup.freeze_runner_bundle(self.job)

    def test_receipt_requires_same_repo_stack_and_pinned_recipe(self):
        self.assertFalse(v24.active(self.job, self.recipe))
        self.freeze()
        self.assertTrue(v24.active(self.job, self.recipe))
        self.assertFalse(v24.active(self.job, dict(self.recipe, image='pytorch/pytorch:latest')))
        altered = copy.deepcopy(self.recipe)
        altered['services'][0]['argv'].append('--different')
        self.assertFalse(v24.active(self.job, altered))
        (self.serve.parent / 'added.py').write_text('# unreviewed new module\n')
        self.assertFalse(v24.active(self.job, self.recipe))

    def test_refuses_sibling_repo_alternate_code_and_tokenizer_pointer_hash(self):
        fetch = self.fetch.read_text()
        self.fetch.write_text(fetch.replace('starlord-27b-v2.4', 'starlord-27b-v2.5'))
        self.assertIsNone(supplement_admission.write_receipt(self.job, self.bundle))
        self.fetch.write_text(fetch)
        code = self.source / 'FETCH-RECEIPT-code.json'
        code.write_text('{}')
        self.assertIsNone(supplement_admission.write_receipt(self.job, self.bundle))
        code.unlink()
        self.recipe['weights'][0]['sha256']['tokenizer.json'] = 'c' * 64
        (self.bundle / 'POD-RECIPE.json').write_text(json.dumps(self.recipe))
        self.assertIsNone(supplement_admission.write_receipt(self.job, self.bundle))

    def test_refuses_git_files_absent_from_the_sparse_checkout(self):
        self.assertIsNotNone(supplement_admission.write_receipt(self.job, self.bundle))
        self.listing['files'].append({'path': 'inference/additional.dat', 'mode': '100644',
                                      'git_blob_oid': '1' * 40})
        self.listing['file_count'] = len(self.listing['files'])
        self.listing_path.write_text(json.dumps(self.listing))
        self.assertIsNone(supplement_admission.write_receipt(self.job, self.bundle))
        self.assertFalse((self.bundle / supplement_admission.RECEIPT).exists())
        self.assertIsNone(supplement_admission.evaluate(self.job, v24.FAMILY))

    def test_frozen_recipe_requires_matching_revision_and_weight_hash(self):
        self.freeze()
        for field in ('tree', 'weight'):
            with self.subTest(field=field):
                altered = copy.deepcopy(self.recipe)
                if field == 'tree':
                    altered['code']['tree'] = 'f' * 40
                else:
                    altered['weights'][0]['sha256']['model.safetensors'] = 'd' * 64
                self.assertFalse(v24.active(self.job, altered))

    def test_pickup_routes_repeat_to_native_owner_before_generic_admission(self):
        self.freeze()
        row = {'id': self.job.name, 'model_link': 'https://' + v24.MODEL_REPO}
        with patch.object(autopickup, 'validate_review_gate'), patch.object(autopickup, 'load_row', return_value=row), \
                patch.object(autopickup, 'auto_admit_hook') as generic:
            with self.assertRaisesRegex(pod_runner.measurement_dispatch.OperationalHold, native_owner.STARLORD_REPEAT_HOLD):
                autopickup.dispatch_measurement(self.job.name, self.job)
        generic.assert_not_called()
        self.assertTrue(autopickup.native_owner_due(self.job.name, native_owner.STARLORD_REPEAT_HOLD))

    def test_pod_runner_requires_admission_and_native_wrapper_before_input_reads(self):
        with patch.object(pod_runner.measurement_dispatch, 'pins') as pins:
            with self.assertRaisesRegex(pod_runner.measurement_dispatch.OperationalHold, 'runtime_supplement_unaccepted'):
                pod_runner.run(self.job.name, self.job, self.recipe, self.root / 'out', {}, 20)
            self.freeze()
            with self.assertRaisesRegex(pod_runner.measurement_dispatch.OperationalHold, native_owner.STARLORD_REPEAT_HOLD):
                pod_runner.run(self.job.name, self.job, self.recipe, self.root / 'out', {}, 20)
            pins.assert_not_called()

    def test_synthetic_native_run_checks_network_cut_before_upload(self):
        self.freeze()
        pins = pickup_tests.pod_test_pins(self.root)
        recipe = self.recipe

        class CutProvider(pickup_tests._FakeProvider):
            name = 'verda'

            def verify_cut(self, pod_id):
                self.calls.append(('verify_cut', pod_id))

            def exec(self, pod_id, command, timeout=600):
                if command[:3] == ['docker', 'image', 'inspect']:
                    return subprocess.CompletedProcess(command, 0, stdout=recipe['image'], stderr='')
                if command[0] == 'sha256sum':
                    filename = Path(command[1]).name
                    return subprocess.CompletedProcess(command, 0, stdout=self_weights[filename] + '\n', stderr='')
                return super().exec(pod_id, command, timeout)

        self_weights = self.weights
        provider = CutProvider()
        with patch.object(pod_runner, 'PODS_DIR', self.root / 'pods'), patch.object(v24, 'require_context'), \
                patch.object(v24, 'build', return_value={'effective_image': IID}) as build:
            result = pod_runner.run(
                self.job.name, self.job, self.recipe, self.root / 'out', pins, 20, provider=provider,
                measurement_pins_factory=lambda: pins, pre_upload_gate=contextlib.nullcontext)
        build.assert_called_once_with(provider, 'pod-1')
        self.assertEqual(next(call[1] for call in provider.calls if call[0] == 'create'), 'RTXPRO6000')
        self.assertLess(provider.calls.index(('verify_cut', 'pod-1')),
                        provider.calls.index(('scp_to', 'pod-1', '/work/stage.tar')))
        self.assertEqual(result['network_mode'], 'none')
        self.assertEqual(provider.removed, ['pod-1'])


if __name__ == '__main__':
    unittest.main()
