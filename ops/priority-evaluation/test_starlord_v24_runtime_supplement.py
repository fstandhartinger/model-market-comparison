"""Check the exact-order selection and the pinned offline build staging."""

import hashlib
import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pod_runner
import starlord_v22_runtime_supplement as v22
import starlord_v24_runtime_supplement as v24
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


if __name__ == '__main__':
    unittest.main()
