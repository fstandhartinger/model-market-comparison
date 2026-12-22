"""Regression tests for the exact paid Starlord v2.6 runtime route."""
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import measurement_dispatch
import native_owner
import starlord_4b_v26_runtime_supplement as supplement


class StarlordV26Tests(unittest.TestCase):
    def setUp(self):
        self.job = Path("/orders") / supplement.ORDER
        self.recipe = {"kind": "http_typesafe", "image": supplement.BASE_IMAGE}
        digest = hashlib.sha256(json.dumps(self.recipe, sort_keys=True).encode()).hexdigest()
        pin = patch.object(supplement, "RECIPE_SHA256", digest)
        pin.start()
        self.addCleanup(pin.stop)

    def test_exact_order_recipe_and_registry(self):
        self.assertTrue(supplement.active(self.job, self.recipe))
        self.assertFalse(supplement.active(self.job.with_name("another"), self.recipe))
        self.assertFalse(supplement.active(self.job, self.recipe | {"model": "another"}))
        registration, = [row for row in native_owner.SUPPLEMENTS if row["family"] == "starlord_4b_v26"]
        self.assertIs(registration["intake_admission"], False)

    def test_v261_is_bound_to_its_own_recipe(self):
        new_job = self.job.with_name(supplement.V261_ORDER)
        new_recipe = self.recipe | {"model": "starlord-4b-v261"}
        digest = hashlib.sha256(json.dumps(new_recipe, sort_keys=True).encode()).hexdigest()
        with patch.object(supplement, "V261_RECIPE_SHA256", digest):
            self.assertTrue(supplement.active(new_job, new_recipe))
            self.assertFalse(supplement.active(new_job, self.recipe))
            self.assertFalse(supplement.active(self.job, new_recipe))
            provider = SimpleNamespace(name="verda", sealed_custody_ok=True, verify_cut=Mock())
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(new_job, supplement.ORDER, new_recipe, provider,
                                   ("jevbench",), Mock(), (), None)

    def test_requires_context_and_verified_verda_native_route(self):
        provider = SimpleNamespace(name="verda", sealed_custody_ok=True, verify_cut=Mock())
        gate = Mock()
        args = (self.job, supplement.ORDER, self.recipe, provider, ("jevbench",), gate, (), None)
        with patch.object(supplement, "check_context") as context:
            supplement.require(*args)
            context.assert_called_once_with()
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args[:5], None, *args[6:])
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args[:6], (provider,), None)
            provider.sealed_custody_ok = False
            with self.assertRaises(measurement_dispatch.OperationalHold):
                supplement.require(*args)
        gate.assert_not_called()
        provider.verify_cut.assert_not_called()

    def test_builder_never_uses_network_and_checks_transferred_context(self):
        image = "sha256:" + "a" * 64
        archive = supplement.REMOTE + "/context.tar"
        provider = Mock()
        stdout = ["", f"{supplement.CONTEXT_SHA} {archive}", "", "", image, image]
        with patch.object(supplement, "check_context") as checked, patch.object(
            supplement.pod_runner, "_exec", side_effect=[SimpleNamespace(stdout=s) for s in stdout]
        ) as command:
            result = supplement.build(provider, "vm")
        checked.assert_called_once_with()
        self.assertEqual(result["effective_image"], image)
        self.assertEqual(result["context_sha256"], supplement.CONTEXT_SHA)
        self.assertEqual(command.call_args_list[3].args[2][2:6], ["--network", "none", "--pull=false", "--iidfile"])
        provider.scp_to.assert_called_once_with("vm", str(supplement.CONTEXT), archive, timeout=supplement.SCP_TIMEOUT_S)
