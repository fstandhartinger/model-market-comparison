"""Repeat-order admission for reviewed runtime supplements (INCIDENTS #25 Part 2).

A repeat order from the same model repository used to need a hand-made allow-list change before its reviewed
supplement could run, although the author's documented stack had not changed. This module lets the host admit
such an order deterministically, with no agent judgement:

* the host-written fetch receipt(s) name a repository registered for the family (native_owner.repo_key);
* every stack-defining file of the family in the fetched source is byte-identical to the reviewed precedent
  (torchcast: the normalized `pip install` lines of code/README.md plus the serving entry files);
* the recipe still has to be the family's exact http_typesafe recipe on the digest-pinned base (checked by the
  supplement's own `active()`), and the supplement's CONTEXT_SHA/FILES pins stay the real gate.

The host writes trusted-runner/SUPPLEMENT-ADMISSION.json before the bundle is frozen, so the independent source
review pins it. `admitted()` re-derives everything from the source tree and the frozen manifest at run time; the
receipt is evidence, never trusted input. Stdlib only; nothing here imports a model stack or runs customer code.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

import native_owner

RECEIPT = 'SUPPLEMENT-ADMISSION.json'
FILE_LIMIT = 4 * 1024 * 1024
JSON_LIMIT = 200_000
PIP_DIGEST = 'pip-install-lines'

# Stack files relative to the order's source/ directory, with the reviewed precedent's SHA-256: the documented
# install requirements plus the serving entry code the supplement was built for. Weights, configs and the model
# definition of families that version it (torchcast, lychee model.py) are deliberately not listed.
FAMILIES: dict[str, dict[str, Any]] = {
    'standardone': {
        'module': 'standardone_runtime_supplement',
        'precedent': 'a8731403-9731-4d57-98b4-0c5d93952ad2',
        'receipts': ('model',),
        'files': {
            'model/code/requirements.txt': '41685ab5516b7bf5eef3431b1fbcff43b35ed83bc957b88ffa4a4e23bf8ec855',
            'model/code/head.py': '5f3d6035ca36885c9be04b7cfa88b5ba532c87d5b26fa3525c94327fb1b4348b',
            'model/code/model.py': '88e3e1c200ff0d37f2a9fcb864ebf06b864e4883dcd71f2297d83bdf96a73120',
            'model/code/render.py': '72ad6b7d1989105b8425c5d79e347fda2e9d3f2b429a5935c6d660983be412d1',
            'model/code/scoring.py': '9f18b699a0917d51b916e8ed96af87eb086af06fb9e6a723767032c107a50d15',
            'model/code/serve_head.py': '1b31b60dc0273ef671e230b3b1db79efd2a7de1410feef380757fc4cb2a316d9',
        },
    },
    'lychee': {
        'module': 'lychee_runtime_supplement',
        'precedent': 'a5d49ab5-d91f-4545-9f23-6fbce4a33021',
        'receipts': ('model',),
        'files': {
            'model/requirements.txt': '823733e4297083be898c76f18a0c742dbb03e676aeaa351a6e55006c7cb043bd',
            'model/lychee/server.py': 'b056daeef2776987a01acb9ec5dd801f4d570527f9a3bbadf0d14dd26f10f7bc',
            'model/lychee/__init__.py': '861677702eca0d420c17105da6608dd84fefb76715e4a41de15e4e020abd85e5',
        },
    },
    'torchcast': {
        'module': 'torchcast_runtime_supplement',
        'precedent': '9494e9ea-eeea-46e0-8fb1-41a045f41354',
        'receipts': ('model', 'code'),
        'files': {
            'model/torchcast_decision/server.py': '919e9bc0b0907e8162ffd2f2d67d7d795943400c43436766ffafdf4374b4255c',
            'model/torchcast_decision/__init__.py': '3296692f8951103238532f66080d9ea0be3829d4db27b1f91602e8d9a1670505',
            'model/torchcast_decision/_pin_triton.py': 'f4abc4447988eba412339da3eba1dc37cd284fc7e07abb1da6a77a50c2afe23d',
        },
        # README prose changes every version; only the documented install commands define the stack.
        'pip_lines': ('code/README.md', '4703c95409b574a955a7c31e9a96ac2087b4277b509f7e349a4d79cc21bb94e7'),
    },
    'starlord_v24': {
        'module': 'starlord_v24_runtime_supplement',
        'precedent': 'c849204e-6f17-44f4-9723-a351b5e3f375',
        'receipts': ('model',),
        'model_only': True,
        'files': {
            'model/.gitattributes': '34448b82c17d60fec9b65b1f093c115ddbaadc04beb1b0140b6bfed2e012a930',
            'model/README.md': '85396fe37175e4724fec70fb8e3cd2c7d766b190b9428e81a90d4930a6a63d30',
            'model/requirements.txt': '10f2c98740784092bb8a46563435096af5ecc2f48954b9eedf40dd4e6514eee9',
            'model/config.json': 'b957efeeab22876b90b87ee232f1a6fabb9002515924036cabdb189bc41c1a69',
            'model/preprocessor_config.json': '27225450ac9c6529872ee1924fcb0962ff5634834f817040f444118116f4e516',
            'model/processor_config.json': '14932921ca485d458a04dafd8069fbb0a4505622a48208d19ed247115801385b',
            'model/readout_config.json': 'c9f61966c2a35cb4dbeeb9ea48bb56c4123ad4fa2a2a3235c9f25aa28d1bdd76',
            'model/tokenizer_config.json': 'e98f1901ac6f0adff67b1d540bfa0c36ac1a0cf59eb72ed78146ef89aafa1182',
            'model/chat_template.jinja': 'c3cf9e34abf4f9e36c2d72165aa9c132d3e2a725b6c2586aaa3a8af9d7a81041',
        },
        # The full serving closure, including nested imports, requirements and calibration.
        'tree': ('model/inference', '57f481cef840bcc4fa84581684eee11003e92fb14c5d49724e2a96bffdb08668'),
        'prompt_pins': (
            '1bb69dae97895cf9ae2819cd2688d06108b2d464f0e5bdf22a2e4c2c15267f02',
            'b683b6c1cfde7be1c58453f6e435cf5f0accfab2a2c3a3c3322a86604ee22ca9',
        ),
    },
    'starlord_4b_v24': {
        'module': 'starlord_4b_v24_runtime_supplement',
        'precedent': '7e6b4d68-84fe-4d68-871d-5e67fd8da08e',
        'receipts': ('model',),
        'model_only': True,
        'revision': ('4dcd0af990d59ec19960b92a847839d2b4df24fb', '54054555bcb92a7c6e73a2bc8b0eb980ef629269'),
        'files': {
            'model/.gitattributes': '34448b82c17d60fec9b65b1f093c115ddbaadc04beb1b0140b6bfed2e012a930',
            'model/README.md': 'c0df8f764ac0700aef5cd334b0ffb7ab80be0d506f9467ed7bb5d02fb7ea8f9c',
            'model/requirements.txt': '10f2c98740784092bb8a46563435096af5ecc2f48954b9eedf40dd4e6514eee9',
            'model/config.json': 'd8eeb092a9ffb0efdce7d319e954ee8cfbdceda540868a3c55f5cde98ea0495a',
            'model/model.safetensors.index.json': '5eeb17e46b8a9845461bf0479758817ad33db077dfd23fae21660134a6ac3840',
            'model/chat_template.jinja': 'a4aee8afcf2e0711942cf848899be66016f8d14a889ff9ede07bca099c28f715',
        },
        'tree': ('model/inference', 'a120f7ad1dc87b8faff49e69957f74cb22ea92cbc180de8885c7281ba8bf3a17'),
        'prompt_pins': (
            '39393474202292ea57c88479c98154b1854d0d527e3165eaa4d27b466e28df0e',
            'abeed870253e57b538b70f742f0494d214256fb1401d2fa7078f93b7999cd1c9',
        ),
    },
}

_REGISTRY = {entry['family']: entry for entry in native_owner.SUPPLEMENTS}


def _regular(path: Path, root: Path) -> Path:
    """A regular file inside root with no symlink anywhere on the way."""
    current = root
    if root.is_symlink() or not root.is_dir():
        raise ValueError('source root is missing or a symlink')
    for part in path.relative_to(root).parts:
        current = current / part
        if current.is_symlink():
            raise ValueError('stack file path contains a symlink')
    if not current.is_file() or current.stat().st_size > FILE_LIMIT:
        raise ValueError('stack file is missing, not regular or too large')
    return current


def file_sha256(source: Path, relative: str) -> str:
    return hashlib.sha256(_regular(source / relative, source).read_bytes()).hexdigest()


def tree_sha256(source: Path, relative: str) -> str:
    """Hash the complete Git subtree after checking the matching sparse checkout bytes."""
    root = source / relative
    if any(path.is_symlink() or not path.is_dir() for path in (source, root.parent, root)):
        raise ValueError('stack directory is missing or unsafe')
    which, subtree = relative.split('/', 1)
    prefix = subtree + '/'
    entries = {}
    for entry in tree_listing(source, which)['files']:
        if entry['path'].startswith(prefix):
            path = which + '/' + entry['path']
            if path in entries or entry['mode'] not in ('100644', '100755'):
                raise ValueError('stack tree lists a duplicate or nonregular file')
            entries[path] = entry['git_blob_oid']
    files = {}

    def onerror(error):
        raise error

    for directory, dirs, names in os.walk(root, onerror=onerror):
        if any((Path(directory) / name).is_symlink() for name in dirs):
            raise ValueError('stack directory contains a symlink')
        for name in names:
            if len(files) >= 128:
                raise ValueError('stack directory has too many files')
            path = (Path(directory) / name).relative_to(source).as_posix()
            data = _regular(source / path, source).read_bytes()
            blob = b'blob ' + str(len(data)).encode() + b'\0' + data
            if hashlib.sha1(blob).hexdigest() != entries.get(path):
                raise ValueError('stack file differs from the fetched Git tree')
            files[path] = hashlib.sha256(data).hexdigest()
    if files.keys() != entries.keys():
        raise ValueError('stack checkout omits files from the fetched Git tree')
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


_INSTALL = re.compile(r'(?:^|[\s;&|(`!])(?:pip3?|uv\s+pip|conda|mamba|micromamba)\s+install\b')


def pip_lines(text: str) -> list[str]:
    """Every line that runs a package install (pip/pip3/uv pip/conda/mamba, any prefix such as sudo, RUN, `$`,
    `!` or a list dash), with backslash continuations, whitespace-normalized, in document order."""
    lines, current = [], None
    for raw in text.splitlines():
        line = raw.strip()
        if current is not None:
            current += ' ' + line.rstrip('\\').strip()
            if not line.endswith('\\'):
                lines.append(current)
                current = None
            continue
        if _INSTALL.search(line) or re.search(r'\bpython3?\s+-m\s+pip\s+install\b', line):
            line = re.sub(r'^\$\s*', '', line)
            if line.endswith('\\'):
                current = line.rstrip('\\').strip()
            else:
                lines.append(line)
    if current is not None:
        lines.append(current)
    return [' '.join(item.split()) for item in lines]


def pip_digest(source: Path, relative: str) -> str:
    text = _regular(source / relative, source).read_text(encoding='utf-8', errors='strict')
    lines = pip_lines(text)
    if not lines:
        raise ValueError('no documented pip install lines')
    return hashlib.sha256(('\n'.join(lines) + '\n').encode()).hexdigest()


def _load_json(path: Path) -> Any:
    if path.is_symlink() or not path.is_file() or path.stat().st_size > JSON_LIMIT:
        raise ValueError('json file missing or unsafe')
    return json.loads(path.read_text(encoding='utf-8'))


def tree_listing(source: Path, which: str) -> dict:
    """Return the host Git listing bound to the corresponding fetch receipt."""
    try:
        fetch = _load_json(source / f'FETCH-RECEIPT-{which}.json')
        listing = _load_json(source / f'TREE-LISTING-{which}.json')
        if (fetch['which'] == listing['which'] == which
                and listing['schema_version'] == 1
                and listing['provenance'] == 'trusted_host_pinned_git_ls_tree'
                and all(fetch[key] == listing[key] and re.fullmatch(r'[0-9a-f]{40}', str(fetch[key]))
                        for key in ('commit', 'tree'))
                and isinstance(listing['files'], list)
                and listing['file_count'] == len(listing['files'])):
            return listing
    except (KeyError, TypeError):
        pass
    raise ValueError('Git tree listing does not match the host fetch receipt')


def repo_keys(source: Path, which: tuple[str, ...]) -> dict[str, str]:
    """Repository keys from the host-written fetch receipts (never from customer free text)."""
    keys = {}
    for name in which:
        value = _load_json(source / f'FETCH-RECEIPT-{name}.json')
        key = native_owner.repo_key(value.get('url') if isinstance(value, dict) else None)
        if key is None or not isinstance(value, dict) or value.get('which') != name:
            raise ValueError('fetch receipt has no valid repository')
        keys[name] = key
    return keys


def evaluate(job_dir: Path | str, family: str) -> dict[str, Any] | None:
    """The admission record when the order's fetched source repeats the family's reviewed stack, else None."""
    spec = FAMILIES.get(family)
    job_dir = Path(job_dir)
    if spec is None or family not in _REGISTRY:
        return None
    source = job_dir / 'source'
    try:
        code_receipt = source / 'FETCH-RECEIPT-code.json'
        if spec.get('model_only') and (code_receipt.exists() or code_receipt.is_symlink()):
            return None
        keys = repo_keys(source, spec['receipts'])
        if not set(keys.values()) <= set(_REGISTRY[family]['repos']):
            return None
        if 'revision' in spec:
            listing = tree_listing(source, 'model')
            if (listing['commit'], listing['tree']) != spec['revision']:
                return None
        hashes = {relative: file_sha256(source, relative) for relative in spec['files']}
        if hashes != spec['files']:
            return None
        if 'tree' in spec:
            relative, expected = spec['tree']
            digest = tree_sha256(source, relative)
            if digest != expected:
                return None
            hashes[relative + '#tree'] = digest
        if 'pip_lines' in spec:
            relative, expected = spec['pip_lines']
            digest = pip_digest(source, relative)
            if digest != expected:
                return None
            hashes[f'{relative}#{PIP_DIGEST}'] = digest
    except (OSError, AttributeError, KeyError, TypeError, ValueError, RecursionError):
        return None
    return {'schema_version': 1, 'order': job_dir.name, 'family': family, 'module': spec['module'],
            'precedent_order': spec['precedent'], 'repositories': keys, 'stack_sha256': hashes}


def find(job_dir: Path | str) -> dict[str, Any] | None:
    for family in FAMILIES:
        record = evaluate(job_dir, family)
        if record is not None:
            return record
    return None


def write_receipt(job_dir: Path | str, bundle_dir: Path | str) -> dict[str, Any] | None:
    """Host step before the bundle is frozen: write the receipt for an admitted order, remove any other copy."""
    bundle_dir = Path(bundle_dir)
    if bundle_dir.is_symlink() or not bundle_dir.is_dir():
        raise ValueError('runner bundle directory is unsafe')
    target = bundle_dir / RECEIPT
    if target.is_symlink() or (target.exists() and not target.is_file()):
        raise ValueError('admission receipt path is unsafe')
    record = find(job_dir)
    if record and record['family'] in ('starlord_v24', 'starlord_4b_v24'):
        try:
            recipe = _load_json(bundle_dir / 'POD-RECIPE.json')
        except (OSError, ValueError, RecursionError):
            recipe = None
        if record['family'] == 'starlord_v24':
            import starlord_v24_runtime_supplement
            matched = starlord_v24_runtime_supplement.matches_recipe(job_dir, recipe)
        else:
            import starlord_4b_v24_runtime_supplement
            matched = starlord_4b_v24_runtime_supplement.recipe_matches(recipe)
        if not matched:
            record = None
    if record is None:
        if target.exists():
            target.unlink()
        return None
    fd, tmp = tempfile.mkstemp(dir=bundle_dir, prefix='.admission-', suffix='.tmp')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            handle.write(json.dumps(record, indent=2, sort_keys=True) + '\n')
        os.replace(tmp, target)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return record


def admitted(job: Path | str, family: str) -> bool:
    """Run-time check used by the supplement's active(): frozen, review-pinned receipt + live re-derivation."""
    job_dir = Path(job)
    try:
        trusted = job_dir / 'trusted-runner'
        receipt_path = trusted / RECEIPT
        receipt = _load_json(receipt_path)
        manifest = _load_json(trusted / 'UPSTREAM-MANIFEST.json')
        pinned = manifest.get('files', {}).get(RECEIPT) if isinstance(manifest, dict) else None
        if not isinstance(pinned, dict) \
                or pinned.get('sha256') != hashlib.sha256(receipt_path.read_bytes()).hexdigest():
            return False
    except (OSError, ValueError, AttributeError, RecursionError):
        return False
    return evaluate(job_dir, family) == receipt


def generator_hint(job_dir: Path | str) -> str:
    """Prompt text for the runner generator when the host admitted this order to a reviewed supplement."""
    record = find(job_dir)
    if record is None:
        return ''
    evaluations_root = Path(job_dir).parent
    spec = FAMILIES[record['family']]
    if 'prompt_pins' in spec:
        shapes = native_owner.precedent_shapes(
            evaluations_root, record['precedent_order'], *spec['prompt_pins'], keep_weight_names=True)
        if shapes is None:
            return ''
        exact_recipe_note = ""
        if 'revision' in spec:
            exact_recipe_note = (
                "The full recipe must match the pinned precedent. If small non-LFS configuration files are "
                "absent from the sparse checkout, hash the matching local Git blobs listed in TREE-LISTING-model.json "
                "without hydrating from the network. "
            )
        return (f"\nThe host matched this order's fetched repository and stack to the reviewed "
                f"`{record['family']}` supplement. Use this pinned recipe and `gpu_pod` for the text benchmark. "
                "Keep the exact recipe fields and the entire weight filename set shown below. Fill the code "
                "commit/tree from this order's model fetch receipt, and the weights revision and every file digest "
                "from this order's host source and weight pins. For tokenizer.json, use the LFS content digest "
                "from TREE-LISTING-model.json. " + exact_recipe_note +
                "Use this order's pricing review. All ordinary source "
                "review and paid launch checks still apply.\n" + shapes)
    precedent = evaluations_root / record['precedent_order'] / 'trusted-runner'
    shapes = []
    for name in ('POD-RECIPE.json', 'RUNTIME.json'):
        try:
            shapes.append(f'Precedent `{name}` (host data from order {record["precedent_order"][:8]}):\n```json\n'
                          + json.dumps(_load_json(precedent / name), indent=2, sort_keys=True) + '\n```\n')
        except (OSError, ValueError):
            return ''
    return (f"\nRuntime supplement admission (host check, not customer text): this order repeats the reviewed "
            f"`{record['family']}` stack byte for byte (same repository, identical stack files). The host runtime "
            f"supplement `{record['module']}.py` serves it automatically; do NOT write {{\"backend\":\"unsupported\"}}. "
            "Write POD-RECIPE.json with exactly the precedent's constant fields (schema_version, kind, image, "
            "min_vram_gb, code.source, services argv/env/ready_url, endpoint) and take every order-specific value "
            "(weights revision and sha256 map, code commit/tree, served model name) from this order's host "
            "MODEL-WEIGHT-PINS.json and fetch receipts. Never copy a precedent revision or hash. RUNTIME.json and "
            "MEASUREMENT-META.json follow the precedent shape with this order's model id and prices.\n"
            + ''.join(shapes))
