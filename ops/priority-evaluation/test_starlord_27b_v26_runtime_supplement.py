import hashlib
import json
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import measurement_dispatch
import starlord_27b_v26_runtime_supplement as supplement


class Starlord27BV26Tests(unittest.TestCase):
    def setUp(self):
        self.recipe = {"kind": "http_typesafe", "image": supplement.BASE_IMAGE, "model": "sample"}
        canonical = json.dumps(self.recipe, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        binding = patch.object(supplement, "RECIPE_SHA", hashlib.sha256(canonical.encode()).hexdigest())
        binding.start()
        self.addCleanup(binding.stop)
        self.provider = SimpleNamespace(name="verda", sealed_custody_ok=True, verify_cut=lambda: None)

    def test_exact_order_and_recipe(self):
        self.assertTrue(supplement.active(supplement.ORDER, self.recipe))
        self.assertFalse(supplement.active("f6e1926b-244a-4fc0-aaa8-8b6da1ee2039", self.recipe))
        self.assertFalse(supplement.active(supplement.ORDER, self.recipe | {"model": "changed"}))

    def test_v261_binding_rejects_other_recipe_or_order(self):
        new_recipe = self.recipe | {"model": "v261"}
        encoded = json.dumps(new_recipe, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        with patch.object(supplement, "V261_RECIPE_SHA", hashlib.sha256(encoded.encode()).hexdigest()):
            self.assertTrue(supplement.active(supplement.V261_ORDER, new_recipe))
            self.assertFalse(supplement.active(supplement.ORDER, new_recipe))
            self.assertFalse(supplement.active(supplement.V261_ORDER, self.recipe))
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(supplement.V261_ORDER, supplement.ORDER, self.recipe,
                                   self.provider, ("jevbench",), lambda: None, (), None)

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
            self.provider.sealed_custody_ok = False
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args, self.provider, ("jevbench",), lambda: None, (), None)
            context.assert_not_called()


if __name__ == "__main__":
    unittest.main()
