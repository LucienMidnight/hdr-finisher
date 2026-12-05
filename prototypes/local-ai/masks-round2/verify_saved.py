"""Verify the saved native masks in a fresh process without inference."""
import argparse
from pathlib import Path

from evidence import matches_artifact
from freeze import LOCK, load_freeze, read_json
from inputs import OUTPUT
from lab_core import digest
from prepare_models import FILES


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path, nargs='?', default=OUTPUT / 'gallery' / 'accepted')
    folder = parser.parse_args().directory
    frozen = load_freeze()
    freeze_hash = digest(LOCK)
    cases = {c['id']: c for c in frozen['cases']}
    files = sorted(folder.glob('*.png'))
    if not files:
        raise ValueError(f'No saved masks in {folder}')
    for path in files:
        case = cases[path.stem]
        meta = read_json(path.with_suffix('.json'))
        if (meta['fixed_label_manifest_sha256'] != freeze_hash or meta['clicks'] != case['clicks'] or
                meta['model']['graphs_and_config_sha256'] != FILES['sam']):
            raise ValueError(f'Mismatched frozen case or checkpoint: {path}')
        expected = {**meta, 'source_sha256': case['source_sha256'], 'transform': case['transform']}
        raster = matches_artifact(path, expected)
        if raster != meta['coverage_sha256_le_u16']:
            raise ValueError(f'Coverage differs from saved hash: {path}')
        print(path.stem, raster, 'exact')


if __name__ == '__main__':
    main()
