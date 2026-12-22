"""The everyday inventory must cover every collected source file."""
import json
import runpy
from pathlib import Path


def test_everyday_inventory_covers_test_files():
    root = Path(__file__).resolve().parents[1]
    inventory = json.loads((root / 'tests/inventory.json').read_text(encoding='utf-8'))
    expected = {p.relative_to(root).as_posix() for p in [*(root / 'tests').rglob('test_*.py'), *(root / 'tests').glob('*.test.js')]}
    actual = [entry['file'] for entry in inventory['files']]
    assert len(actual) == len(set(actual)), 'Duplicate inventory entries'
    assert set(actual) == expected, 'Refresh tools/test-inventory.py for added/removed files'
    assert actual == sorted(actual)
    assert all(entry['purpose'] and entry['test_count'] > 0 for entry in inventory['files'])


def test_inventory_distinguishes_collection_from_a_measured_run():
    tool = Path(__file__).resolve().parents[1] / 'tools/test-inventory.py'
    update = runpy.run_path(str(tool))['update_seconds']
    previous = {'windows': 7, 'mac': 3}
    assert update(previous, 'mac', [{'seconds': 0}], True) == previous
    assert update(previous, 'mac', [{'seconds': 0.01, 'outcome': 'skipped'}], True) == {'windows': 7, 'mac': 0.01}
    assert update(previous, 'mac', [{'details': {'duration_ms': 250}}], False) == {'windows': 7, 'mac': 0.25}
    assert previous == {'windows': 7, 'mac': 3}
