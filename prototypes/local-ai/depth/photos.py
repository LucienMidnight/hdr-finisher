"""Decode source-orientation SDR, without writing any photo or app state."""
from hashlib import file_digest
from io import BytesIO
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageDraw, ImageOps
import rawpy

RECIPE = 'oriented-srgb-libraw-ahd-camera-wb-no-autobright-v1'
RAW = {'.arw', '.cr2', '.cr3', '.nef', '.dng', '.orf', '.rw2', '.raf'}


def digest(path):
    with open(path, 'rb') as fh:
        return file_digest(fh, 'sha256').hexdigest()


def load(path):
    if path.suffix.lower() in RAW:
        with rawpy.imread(str(path)) as raw:
            return raw.postprocess(demosaic_algorithm=rawpy.DemosaicAlgorithm.AHD,
                                   use_camera_wb=True, no_auto_bright=True,
                                   output_color=rawpy.ColorSpace.sRGB, gamma=(2.4, 12.92))
    with Image.open(path) as source:
        if 'transparency' in source.info or 'A' in source.getbands():
            raise ValueError('Use an opaque SDR source')
        frame = ImageOps.exif_transpose(source)
        icc = source.info.get('icc_profile')
        if icc:
            frame = ImageCms.profileToProfile(frame, BytesIO(icc), ImageCms.createProfile('sRGB'), outputMode='RGB')
        return np.asarray(frame.convert('RGB'))


def proxy(rgb, edge=1024):
    h, w = rgb.shape[:2]
    scale = min(1., edge / max(h, w))
    return cv2.resize(rgb, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1 else rgb


def linear(rgb):
    a = rgb.astype(np.float32) / 255
    return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)


def encode(rgb):
    a = np.clip(rgb, 0, 1)
    return np.round(np.where(a <= .0031308, 12.92 * a, 1.055 * a ** (1 / 2.4) - .055) * 255).astype(np.uint8)


def pixel(point, shape):
    h, w = shape[:2]
    return min(w - 1, int(point[0] * w)), min(h - 1, int(point[1] * h))


def box_slices(box, shape):
    h, w = shape[:2]
    x0, y0, x1, y1 = box
    return slice(round(y0 * h), round(y1 * h)), slice(round(x0 * w), round(x1 * w))


def contact(paths, target, individual=None):
    sheet = Image.new('RGB', (960, 268 * ((len(paths) + 2) // 3)), '#222222')
    for i, path in enumerate(paths):
        rgb = load(path)
        p = Image.fromarray(proxy(rgb, 240))
        x, y = i % 3 * 320, i // 3 * 268
        sheet.paste(p, (x, y + 18))
        ImageDraw.Draw(sheet).text((x + 1, y + 3), path.name, fill='white')
        print(path.name, rgb.shape[:2], flush=True)
        if individual:
            p = Image.fromarray(proxy(rgb, 840))
            draw = ImageDraw.Draw(p)
            for j in range(1, 10):
                x, y = round(p.width*j/10), round(p.height*j/10)
                draw.line((x, 0, x, p.height), '#d8b026')
                draw.line((0, y, p.width, y), '#d8b026')
                draw.text((x + 1, 0), str(j), 'white', stroke_width=1, stroke_fill='black')
                draw.text((0, y + 1), str(j), 'white', stroke_width=1, stroke_fill='black')
            p.save(individual / (path.stem + '-grid.jpg'), quality=89)
    sheet.save(target, quality=89)


if __name__ == '__main__':
    import argparse
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('sheet', type=Path)
    p.add_argument('photos', nargs='+', type=Path)
    p.add_argument('--grids', action='store_true')
    a = p.parse_args()
    contact(a.photos, a.sheet, a.sheet.parent if a.grids else None)
