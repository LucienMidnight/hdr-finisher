"""Common CPU-only helpers for the offline highlight experiment."""
from __future__ import annotations

import os
from pathlib import Path
import sys

for variable in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS',
                 'VECLIB_MAXIMUM_THREADS', 'HDR_CPU_THREADS', 'OPENCV_FOR_THREADS_NUM'):
    os.environ[variable] = '1'

CODEBASE = Path(__file__).resolve().parents[3] / 'codebase'
sys.path[:0] = [str(CODEBASE / 'backend'), str(CODEBASE)]

import cv2
import numpy as np
from PIL import Image, ImageDraw
import rawpy

from hdr_finisher import raw_import
from hdr_finisher.import_defaults import RAW_CALIBRATION_EV
from tools.denoise_eval import metrics

cv2.setNumThreads(1)
cv2.ocl.setUseOpenCL(False)

DEFAULT_OUTPUT = CODEBASE / 'output/local-ai-review/highlights'
DEFAULT_PHOTOS = Path('D:/Photos/HDR Test Images')
PHOTOS = ('IMG_3129.CR2', 'IMG_0790.CR2', '2025_0730_1331_3.arw', 'IMG_0114.CR2')
CALIBRATION = np.float32(2. ** RAW_CALIBRATION_EV)


def read_raw(path):
    with rawpy.imread(str(path)) as raw:
        metadata = raw_import._camera_linear_metadata_from_libraw(raw)
        matrix = raw_import._ahd_lab_matrix(raw)
        sensor = raw.raw_image_visible.copy()
        flip = int(raw.sizes.flip)
    if sensor.shape[0] % 2 or sensor.shape[1] % 2:
        raise ValueError(f'Odd Bayer sensor dimensions are outside this trial: {sensor.shape}')
    return sensor, metadata, matrix, flip


def render(scene, ev, hdr_proxy=False):
    scene = scene * (CALIBRATION * np.float32(2. ** ev))
    if hdr_proxy:
        # SDR visualisation, not an HDR display claim. PQ relationship remains
        # visible, with 1000-nit full scale and BT.2020 projected onto the JPG.
        scene = metrics.display(scene * np.float32(1/.18), lane='hdr') / metrics.pq(1000.)
    else:
        scene = metrics.display(scene)
    return np.rint(np.clip(scene, 0, 1) * 255).astype(np.uint8)


def save_sheet(path, panels, columns=None):
    if not panels:
        return
    columns = columns or len(panels)
    width = max(im.shape[1] for _, im in panels)
    height = max(im.shape[0] for _, im in panels)
    canvas = Image.new('RGB', ((width + 8) * columns + 8,
                               (height + 34) * ((len(panels) + columns - 1)//columns) + 8), '#181818')
    draw = ImageDraw.Draw(canvas)
    for i, (label, pixels) in enumerate(panels):
        x, y = 8 + (width+8)*(i % columns), 8 + (height+34)*(i // columns)
        draw.text((x + 3, y + 4), label, fill='#eeeeee')
        canvas.paste(Image.fromarray(pixels, 'RGB'), (x, y+24))
    canvas.save(path, quality=95, subsampling=0)
