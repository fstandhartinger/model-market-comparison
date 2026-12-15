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

    def test_build_evidence_preserves_builder_pin(self):
        evidence = {'module_sha256': 'builder', 'effective_image': 'immutable'}
        with patch.object(supplement.v24, 'build', return_value=evidence):
            self.assertEqual(supplement.build(None, 'pod'), {
                'builder_sha256': 'builder',
                'module_sha256': supplement.v24.sha256(supplement.__file__),
                'effective_image': 'immutable',
            })
