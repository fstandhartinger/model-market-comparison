"""Load the installed FIN-03 worker package for guarded paid measurements."""

from importlib import import_module
from pathlib import Path
import sys

BUNDLE = Path(__file__).with_name('fin03-bundle')


def load_caller():
    if not BUNDLE.is_symlink():
        return None
    directory = str(BUNDLE.resolve(strict=True))
    if directory not in sys.path:
        sys.path.insert(0, directory)
    caller = import_module('paid_verda_caller')
    if Path(caller.__file__).resolve().parent != Path(directory):
        raise ImportError('FIN-03 caller is outside the installed bundle')
    return caller
