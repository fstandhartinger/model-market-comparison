"""Protect the exact Starlord-4B route before it can reserve a GPU."""
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import measurement_dispatch
import starlord_4b_v24_runtime_supplement as supplement


class Starlord4BRuntimeTests(unittest.TestCase):
    def setUp(self):
        self.job = Path('/orders') / supplement.ORDER
        self.recipe = {'kind': 'http_typesafe', 'image': supplement.BASE_IMAGE}
        from hashlib import sha256
        recipe_pin = sha256(json.dumps(self.recipe, sort_keys=True).encode()).hexdigest()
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
        context.assert_called_once_with()
        provider.scp_to.assert_called_once_with('pod', str(supplement.CONTEXT), archive,
                                                timeout=supplement.v24.SCP_TIMEOUT_S)
        self.assertIn('--network', execute.call_args_list[3].args[2])
        self.assertIn('none', execute.call_args_list[3].args[2])
        self.assertEqual(evidence['context_sha256'], supplement.CONTEXT_SHA)
        self.assertEqual(evidence['effective_image'], image)
