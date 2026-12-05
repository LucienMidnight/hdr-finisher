"""Lock manual source truth, fixed clicks and named veto rasters before inference."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

from inputs import HERE, LAB, OUTPUT, PHOTO_ROOT, proxy, read, source_path
from lab_core import digest, verified_file, write_receipt
from other_trials import boxxy, native_crop, native_label, xy

ANNOTATIONS = HERE / 'annotations.json'
ROUND_ONE = LAB / 'masks/cases.json'
LOCK = OUTPUT / 'freeze.json'


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def raster_hash(mask, dtype):
    return sha256(memoryview(np.ascontiguousarray(mask, dtype=dtype)).cast('B')).hexdigest()


def model_free_label(spec, round_one, image, fit, rgb):
    if key := spec.get('round_one'):
        return native_label(rgb, round_one[key], fit, image)
    points = spec.get('native_polygon') or [xy(p, fit.size, image.size) for p in spec['proxy_polygon']]
    label = Image.new('1', image.size)
    ImageDraw.Draw(label).polygon([tuple(p) for p in points], fill=1)
    return np.asarray(label)


def freeze(photos):
    if LOCK.exists():
        raise FileExistsError(f'Frozen manifest already exists: {LOCK}')
    annotation = read_json(ANNOTATIONS)
    inherited = {c['id']: c for c in read_json(ROUND_ONE)['objects']}
    frozen = []
    dataset = annotation['cases']
    print('Source-only materialization, no model sessions', flush=True)
    for name in dict.fromkeys(c['source'] for c in dataset):
        path = source_path(photos, name)
        source_hash = digest(path)
        image = read(path)
        fit = proxy(image)
        rgb = np.asarray(image)
        rasters = {c['id']: model_free_label(c['label'], inherited, image, fit, rgb)
                   for c in dataset if c['source'] == name}
        for case in (c for c in dataset if c['source'] == name):
            cid = case['id']
            if (list(image.size), list(fit.size)) != (case['native'], case['proxy']):
                raise ValueError(f'Unexpected geometry for {name}')
            truth = rasters[cid]
            clicks = case['clicks']
            if not 1 <= len(clicks) <= annotation['gates']['max_clicks'] or clicks[0][2] != 1:
                raise ValueError(f'Bad click list for {cid}')
            for x, y, label in clicks:
                sx, sy = xy((x, y), fit.size, image.size)
                if truth[sy, sx] != bool(label):
                    raise ValueError(f'{cid}: click {x,y,label} conflicts with source label at {sx,sy}')
            label_dir = OUTPUT / 'labels'
            label_dir.mkdir(parents=True, exist_ok=True)
            masks = {'target': truth}
            for key, rectangles in case['vetoes'].items():
                veto = np.zeros_like(truth)
                for rect in rectangles:
                    x0, y0, x1, y1 = boxxy(rect, fit.size, image.size)
                    veto[y0:y1, x0:x1] = True
                # Keep named veto samples strictly outside the target outline.
                veto &= ~truth
                masks[key] = veto
            if other := case.get('other_straw'):
                if np.any(truth & rasters[other]):
                    raise ValueError('The two straw silhouettes overlap')
                masks[other] = rasters[other]
            if hole := case.get('sky_hole_veto'):
                x0, y0, x1, y1 = boxxy(hole['box'], fit.size, image.size)
                veto = np.zeros_like(truth)
                window = np.s_[y0:y1, x0:x1]
                veto[window] = (cv2.cvtColor(rgb[window], cv2.COLOR_RGB2GRAY) >= hole['min_gray']) & ~truth[window]
                masks['bright-sky-holes'] = veto
            saved = {}
            for key, mask in masks.items():
                label_path = label_dir / f'{cid}--{key}.png'
                Image.fromarray(mask).save(label_path)
                saved[key] = {'file': label_path.relative_to(OUTPUT).as_posix(), 'sha256': digest(label_path),
                              'raster_sha256': raster_hash(mask, np.uint8), 'source_pixels': int(mask.sum())}
            frozen.append({**case, 'source_sha256': source_hash, 'source_bytes': path.stat().st_size,
                           'sdr_sha256': raster_hash(rgb, np.uint8), 'proxy_rgb_sha256': raster_hash(fit, np.uint8),
                           'labels': saved, 'native_crops': {k: native_crop(v[:2], fit.size, image.size, *v[2:])
                                                            for k, v in case['crops'].items()},
                           'transform': transform(fit.size, image.size)})
            print(cid, 'label pixels', saved['target']['source_pixels'], flush=True)
    write_receipt(LOCK, {'frozen_utc': datetime.now(timezone.utc).isoformat(), 'schema': 1,
                         'annotations_sha256': digest(ANNOTATIONS), 'round_one_cases_sha256': digest(ROUND_ONE),
                         'freeze_code_sha256': digest(Path(__file__)), 'gates': annotation['gates'], 'cases': frozen})
    print(LOCK, digest(LOCK), flush=True)


def transform(fit, native):
    return {'orientation': 'LibRaw camera orientation already applied; top-left SDR origin',
            'recipe': 'round-one RawPy AHD, camera white balance, auto-bright, 8-bit sRGB; PIL Lanczos fit',
            'source': list(native), 'proxy': list(fit), 'source_crop_xywh': [0, 0, *native],
            'proxy_to_source_scale_xy': [n / p for n, p in zip(native, fit)],
            'proxy_to_source_pixel_center': '(proxy + 0.5) * scale - 0.5',
            'encoder_content_xywh': [0, 0, *fit], 'encoder_size': [1024, 1024],
            'normalized_zero_pad_right_bottom': [1024 - v for v in fit],
            'proxy_to_encoder_scale': 1.0, 'source_mask': 'oriented, full-size, linear unit coverage'}


def load_freeze():
    frozen = read_json(LOCK)
    verified_file(ANNOTATIONS, frozen['annotations_sha256'])
    verified_file(ROUND_ONE, frozen['round_one_cases_sha256'])
    verified_file(Path(__file__), frozen['freeze_code_sha256'])
    return frozen


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--photos', type=Path, default=PHOTO_ROOT)
    freeze(cli.parse_args().photos)
