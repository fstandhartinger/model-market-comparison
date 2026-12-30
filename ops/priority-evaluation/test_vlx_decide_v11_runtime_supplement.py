import hashlib
import json
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import measurement_dispatch
import vlx_decide_v11_runtime_supplement as supplement


class VlxDecideV11Tests(unittest.TestCase):
    def setUp(self):
        self.recipe = {"kind": "http_typesafe", "image": supplement.BASE_IMAGE, "model": "VLX-Decide-1.1-27B"}
        canonical = json.dumps(self.recipe, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        binding = patch.object(supplement, "RECIPE_SHA", hashlib.sha256(canonical.encode()).hexdigest())
        binding.start()
        self.addCleanup(binding.stop)
        self.provider = SimpleNamespace(name="verda", sealed_custody_ok=True, verify_cut=lambda: None)

    def test_exact_order_and_recipe(self):
        self.assertTrue(supplement.active(supplement.ORDER, self.recipe))
        self.assertFalse(supplement.active("9dcbe84d-b36f-425e-b47a-e693c93a249b", self.recipe))
        self.assertFalse(supplement.active(supplement.ORDER, self.recipe | {"model": "changed"}))
        self.assertFalse(supplement.active(supplement.ORDER, self.recipe | {"image": "other"}))

    def test_gate_requires_native_verda_and_context(self):
        args = (supplement.ORDER, supplement.ORDER, self.recipe)
        with patch.object(supplement, "require_context") as context:
            supplement.require(*args, self.provider, ("jevbench",), lambda: None, (), None)
            context.assert_called_once_with()
            context.reset_mock()
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args, self.provider, ("jevbench",), None, (), None)
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args, self.provider, ("jevbench",), lambda: None, ("runpod",), None)
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args, self.provider, ("image_jevbench",), lambda: None, (), None)
            self.provider.sealed_custody_ok = False
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args, self.provider, ("jevbench",), lambda: None, (), None)
            context.assert_not_called()

    def test_real_context_if_present(self):
        if supplement.CONTEXT.is_file():
            supplement.check_context()


if __name__ == "__main__":
    unittest.main()
