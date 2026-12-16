"""Exercise the exact Starlord-4B recipe and repeat routing with synthetic data."""
from contextlib import ExitStack, nullcontext
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import autopickup
import measurement_dispatch
import native_owner
import pod_runner
import starlord_4b_v24_runtime_supplement as supplement
import supplement_admission
import test_autopickup as fixtures
import v16_adoption
from test_starlord_v22_runtime_supplement import IID


class Starlord4BRuntimeTests(unittest.TestCase):
    def setUp(self):
        self.job = Path('/orders') / supplement.ORDER
        self.recipe = {'kind': 'http_typesafe', 'image': supplement.BASE_IMAGE}
        recipe_pin = hashlib.sha256(json.dumps(self.recipe, sort_keys=True).encode()).hexdigest()
        pin = patch.object(supplement, 'RECIPE_SHA256', recipe_pin)
        pin.start()
        self.addCleanup(pin.stop)

    def test_exact_order_and_recipe(self):
        self.assertTrue(supplement.active(self.job, self.recipe))
        self.assertFalse(supplement.active(self.job.with_name(self.job.name[:8]), self.recipe))
        self.assertFalse(supplement.active(self.job, self.recipe | {'model': 'different'}))

    def test_requires_verified_verda_native_route(self):
        def pre_upload():
            raise AssertionError('checking the gate must not invoke it')

        provider = SimpleNamespace(name='verda', sealed_custody_ok=True, verify_cut=pre_upload)
        args = (self.job, supplement.ORDER, self.recipe, provider, ('jevbench',), pre_upload, (), None)
        supplement.require(*args)
        with self.assertRaises(measurement_dispatch.OperationalHold):
            supplement.require(*args[:5], None, *args[6:])
        with self.assertRaises(measurement_dispatch.OperationalHold):
            supplement.require(*args[:6], (provider,), None)
        with self.assertRaises(measurement_dispatch.OperationalHold):
            supplement.require(*args[:1], 'different', *args[2:])
        provider.sealed_custody_ok = False
        with self.assertRaises(measurement_dispatch.OperationalHold):
            supplement.require(*args)

    def test_ampere_builder_uses_pinned_context_and_offline_docker(self):
        image = 'sha256:' + 'a' * 64
        archive = supplement.REMOTE + '/context.tar'
        outputs = ['', f'{supplement.CONTEXT_SHA} {archive}', '', '', image, image]
        provider = unittest.mock.Mock()
        with patch.object(supplement, 'require_context') as context, \
                patch.object(supplement.pod_runner, '_exec', side_effect=[
                    SimpleNamespace(stdout=output) for output in outputs
                ]) as execute:
            evidence = supplement.build(provider, 'pod')
        context.assert_called_once_with(supplement.CONTEXT)
        provider.scp_to.assert_called_once_with('pod', str(supplement.CONTEXT), archive,
                                                timeout=supplement.v24.SCP_TIMEOUT_S)
        self.assertIn('--network', execute.call_args_list[3].args[2])
        self.assertIn('none', execute.call_args_list[3].args[2])
        self.assertEqual(evidence['context_sha256'], supplement.CONTEXT_SHA)
        self.assertEqual(evidence['effective_image'], image)


class RepeatAdmissionTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.job = self.root / '11111111-2222-4333-8444-555555555555'
        self.source = self.job / 'source'
        commit, tree = fixtures.pod_git_source(self.job, 'model')
        self.fetch = self.source / 'FETCH-RECEIPT-model.json'
        self.fetch.write_text(json.dumps({'which': 'model', 'url': 'https://' + supplement.MODEL_REPO,
                                          'commit': commit, 'tree': tree}))
        app = (self.source / 'model/app.py').read_bytes()
        listing = {
            'schema_version': 1, 'provenance': 'trusted_host_pinned_git_ls_tree',
            'which': 'model', 'commit': commit, 'tree': tree, 'file_count': 1,
            'files': [{'path': 'app.py', 'mode': '100644',
                       'git_blob_oid': hashlib.sha1(f'blob {len(app)}\0'.encode() + app).hexdigest()}],
        }
        self.listing = self.source / 'TREE-LISTING-model.json'
        self.listing.write_text(json.dumps(listing))
        self.recipe = {
            'schema_version': 1, 'kind': 'http_typesafe', 'image': supplement.BASE_IMAGE, 'min_vram_gb': 40,
            'weights': [{'repo': 'xsdfasfgsa/Starlord-4B-v2.4', 'revision': commit, 'dir': 'starlord-4b-v2.4',
                         'sha256': {'model.safetensors': 'a' * 64}}],
            'code': {'source': 'model', 'commit': commit, 'tree': tree},
            'services': [{'argv': ['python3', '/code/app.py'], 'env': {'HF_HUB_OFFLINE': '1'},
                          'ready_url': 'http://127.0.0.1:8000/health'}],
            'model': 'starlord', 'endpoint': 'http://127.0.0.1:8000',
        }
        self.row = {'id': self.job.name, 'model_link': 'https://' + supplement.MODEL_REPO}
        self.bundle = self.job / 'runner-prepare/trusted-runner'
        self.bundle.mkdir(parents=True)
        for name, value in (('POD-RECIPE', self.recipe), ('RUNTIME', {}), ('MEASUREMENT-META', {})):
            (self.bundle / f'{name}.json').write_text(json.dumps(value))
        digest = hashlib.sha256(json.dumps(self.recipe, sort_keys=True).encode()).hexdigest()
        spec = supplement_admission.FAMILIES[supplement.FAMILY]
        patches = ExitStack()
        self.addCleanup(patches.close)
        patches.enter_context(patch.object(supplement, 'RECIPE_SHA256', digest))
        fixture_spec = {**spec, 'revision': (commit, tree), 'files': {'model/app.py': hashlib.sha256(app).hexdigest()}}
        del fixture_spec['tree']
        patches.enter_context(patch.dict(supplement_admission.FAMILIES, {supplement.FAMILY: fixture_spec}))

    def freeze(self):
        admitted = supplement_admission.write_receipt(self.job, self.bundle)
        self.assertEqual(admitted['family'], supplement.FAMILY)
        autopickup.freeze_runner_bundle(self.job)

    def test_static_generator_gets_weight_pins_without_precedent_commit_or_prices(self):
        precedent = self.root / supplement.ORDER / 'trusted-runner'
        precedent.mkdir(parents=True)
        recipe, runtime = precedent / 'POD-RECIPE.json', precedent / 'RUNTIME.json'
        recipe.write_text(json.dumps(self.recipe))
        runtime.write_text(json.dumps({'jevbench': {'backend': 'gpu_pod', 'price_input_per_m': 1.23456789}}))
        prompt_pins = tuple(hashlib.sha256(path.read_bytes()).hexdigest() for path in (recipe, runtime))
        spec = supplement_admission.FAMILIES[supplement.FAMILY]
        with patch.dict(spec, prompt_pins=prompt_pins):
            hint = supplement_admission.generator_hint(self.job)
            self.assertIn(self.recipe['weights'][0]['sha256']['model.safetensors'], hint)
            self.assertNotIn(self.recipe['code']['commit'], hint)
            self.assertNotIn('1.23456789', hint)
            recipe.write_text('{}')
            self.assertEqual(supplement_admission.generator_hint(self.job), '')

    def test_receipt_requires_exact_recipe_and_is_frozen_per_order(self):
        self.assertFalse(supplement.active(self.job, self.recipe))
        wrong = self.recipe | {'min_vram_gb': 80}
        (self.bundle / 'POD-RECIPE.json').write_text(json.dumps(wrong))
        self.assertIsNone(supplement_admission.write_receipt(self.job, self.bundle))
        (self.bundle / 'POD-RECIPE.json').write_text(json.dumps(self.recipe))
        self.freeze()
        self.assertTrue(supplement.active(self.job, self.recipe))
        self.assertFalse(supplement.active(self.job, wrong))
        receipt = self.job / 'trusted-runner' / supplement_admission.RECEIPT
        receipt.write_text(receipt.read_text() + ' ')
        self.assertFalse(supplement.active(self.job, self.recipe))

    def test_changed_revision_or_separate_code_needs_native_resolution(self):
        self.freeze()
        fetch = json.loads(self.fetch.read_text())
        changed = {'commit': 'f' * 40, 'tree': 'e' * 40}
        self.fetch.write_text(json.dumps(fetch | changed))
        self.listing.write_text(json.dumps(json.loads(self.listing.read_text()) | changed))
        self.assertFalse(supplement.active(self.job, self.recipe))
        self.assertTrue(supplement.repeat_route(self.job, self.recipe))
        self.fetch.write_text(json.dumps(fetch))
        self.listing.write_text(json.dumps(json.loads(self.listing.read_text()) |
                                           {key: fetch[key] for key in ('commit', 'tree')}))
        (self.source / 'FETCH-RECEIPT-code.json').write_text('{}')
        self.assertFalse(supplement.active(self.job, self.recipe))

    def test_pickup_routes_to_native_before_generic_dispatch_or_paid_transition(self):
        self.freeze()
        with patch.object(autopickup, 'validate_review_gate'), patch.object(autopickup, 'load_row', return_value=self.row), \
                patch.object(autopickup, 'auto_admit_hook') as generic:
            with self.assertRaisesRegex(measurement_dispatch.OperationalHold, native_owner.STARLORD_4B_REPEAT_HOLD):
                autopickup.dispatch_measurement(self.job.name, self.job)
            generic.assert_not_called()
        with patch.object(autopickup, 'validate_review_gate'), patch.object(autopickup, 'load_state', return_value={}), \
                patch.object(autopickup, 'STATE_ROOT', self.root), patch.object(autopickup, 'text_checkout_plan', return_value=None), \
                patch.object(autopickup, 'set_operational_hold') as hold, patch.object(autopickup, 'update_row') as update, \
                patch.object(v16_adoption, 'selected', return_value=({'generation': 'synthetic'}, {}, {})), \
                patch.object(v16_adoption.v16_profiles, 'measure') as measure:
            self.assertEqual(autopickup.evaluate_v16_generation(self.job.name, self.job, self.row), 0)
            hold.assert_called_once_with({}, native_owner.STARLORD_4B_REPEAT_HOLD, transient=False)
            self.assertNotIn("evaluation_status='running'", [call.args[1] for call in update.call_args_list])
            measure.assert_not_called()
        self.assertTrue(autopickup.native_owner_due(self.job.name, native_owner.STARLORD_4B_REPEAT_HOLD))

    def test_unadmitted_or_non_native_repeat_stops_before_pins(self):
        with patch.object(measurement_dispatch, 'pins') as pins:
            with self.assertRaisesRegex(measurement_dispatch.OperationalHold, 'runtime_supplement_unaccepted'):
                pod_runner.run(self.job.name, self.job, self.recipe, self.root / 'out', {}, 20)
            self.freeze()
            for recipe, error in (
                (self.recipe, native_owner.STARLORD_4B_REPEAT_HOLD),
                (self.recipe | {'image': 'pytorch/pytorch:other@sha256:' + 'b' * 64}, 'runtime_supplement_unaccepted'),
            ):
                with self.assertRaisesRegex(measurement_dispatch.OperationalHold, error):
                    pod_runner.run(self.job.name, self.job, recipe, self.root / 'out', {}, 20)
            pins.assert_not_called()

    def replay(self, hardware):
        self.freeze()
        pins = fixtures.pod_test_pins(self.root)
        recipe = self.recipe

        class CutProvider(fixtures._FakeProvider):
            name = 'verda'

            def verify_cut(self, pod_id):
                self.calls.append(('verify_cut', pod_id))

            def exec(self, pod_id, command, timeout=600):
                if command[:3] == ['docker', 'image', 'inspect']:
                    stdout = recipe['image']
                elif command[0] == 'nvidia-smi':
                    stdout = hardware
                elif command[0] == 'sha256sum':
                    stdout = 'a' * 64 + '\n'
                else:
                    return super().exec(pod_id, command, timeout)
                return subprocess.CompletedProcess(command, 0, stdout=stdout, stderr='')

        provider = CutProvider()
        with patch.object(pod_runner, 'PODS_DIR', self.root / 'pods'), patch.object(supplement, 'require_context') as context, \
                patch.object(supplement, 'build', return_value={'effective_image': IID}) as build:
            def run():
                return pod_runner.run(
                    self.job.name, self.job, recipe, self.root / 'out', pins, 20, provider=provider,
                    measurement_pins_factory=lambda: pins, pre_upload_gate=nullcontext)
            if hardware == 'NVIDIA A100-SXM4-40GB, 8.0':
                result = run()
                build.assert_called_once_with(provider, 'pod-1', context=supplement.REPEAT_CONTEXT)
                self.assertEqual(result['network_mode'], 'none')
                self.assertLess(provider.calls.index(('verify_cut', 'pod-1')),
                                provider.calls.index(('scp_to', 'pod-1', '/work/stage.tar')))
            else:
                with self.assertRaisesRegex(measurement_dispatch.OperationalHold, 'starlord_4b_v24_gpu_unaccepted'):
                    run()
                build.assert_not_called()
                self.assertFalse(any(call[0] == 'scp_to' for call in provider.calls))
        context.assert_called_once_with(supplement.REPEAT_CONTEXT)
        self.assertEqual(next(call[1] for call in provider.calls if call[0] == 'create'), 'A100')
        self.assertEqual(provider.removed, ['pod-1'])

    def test_replay_checks_cut_before_upload_and_removes_exact_pod(self):
        self.replay('NVIDIA A100-SXM4-40GB, 8.0')

    def test_replay_rejects_wrong_hardware_and_removes_exact_pod(self):
        self.replay('NVIDIA A100-SXM4-80GB, 8.0')
