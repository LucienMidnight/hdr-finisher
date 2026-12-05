"""Read-only Library peaking and interchangeable SDR adjustment comparators."""
from pathlib import Path
import sys

import cv2
import numpy as np

from photos import box_slices, encode, linear, pixel
from model import project, sample_field


def peak(rgb):
    # Call the actual Library code. Its scalar luma weights expect ACEScg.
    backend = str(Path(__file__).resolve().parents[3] / 'codebase' / 'backend')
    if backend not in sys.path:
        sys.path.insert(0, backend)
    previous = sys.dont_write_bytecode
    try:
        sys.dont_write_bytecode = True
        from hdr_finisher.library_focus import focus_map
        from hdr_finisher.library_overlays import pool_cell
    finally:
        sys.dont_write_bytecode = previous
    wide = linear(rgb) @ np.array([[.6131, .0702, .0206], [.3395, .9163, .1096],
                                  [.0474, .0135, .8698]], np.float32)
    values, noise = focus_map(wide)
    cell = pool_cell(*rgb.shape[:2])
    return np.repeat(np.repeat(values, cell, axis=0), cell, axis=1)[:rgb.shape[0], :rgb.shape[1]] / np.float32(255), noise


def clean_gradient(rgb):
    gray = linear(rgb) @ np.array([.2126, .7152, .0722], np.float32)
    gray = np.sqrt(np.clip(gray / max(1e-6, np.percentile(gray[::4, ::4], 99)), 0, 4)).astype(np.float32)
    broad = cv2.GaussianBlur(gray, (0, 0), 1.2)
    fine = cv2.GaussianBlur(gray, (0, 0), .65)
    y, x = np.gradient(fine)
    noise = 1.4826 * np.median(np.abs(gray[::4, ::4] - broad[::4, ::4]))
    return np.maximum(x*x + y*y - (2*noise)**2, 0)


def top_mean(vals):
    vals = np.asarray(vals).ravel()
    if vals.size < 64:
        return 0.
    k = max(1, round(vals.size * .05))
    return float(np.partition(vals, -k)[-k:].mean())


def point_sample(grid, point, frac=.006):
    x, y = pixel(point, grid.shape)
    r = max(1, round(min(grid.shape) * frac))
    return float(np.median(grid[max(0, y-r):y+r+1, max(0, x-r):x+r+1]))


def focus(rgb, field, spec, thresholds):
    center = point_sample(field, spec['band_point'])
    areas, panels = {}, []
    for label, box in spec['regions'].items():
        ys, xs = box_slices(box, rgb.shape)
        crop = rgb[ys, xs]
        d = sample_field(field, rgb.shape, np.arange(ys.start, ys.stop), np.arange(xs.start, xs.stop))
        p, noise = peak(crop)
        g = clean_gradient(crop)
        band = np.abs(d - center) <= thresholds['focus_band_half_width']
        areas[label] = {'peaking': top_mean(p), 'depth_only': float(np.median(d)),
                        'band_peaking': top_mean(p[band]), 'gradient_energy': top_mean(g),
                        'band_fraction': float(band.mean()), 'peaking_noise': float(noise)}
        panels.append((label, crop, p, band))
    return {'band_center': center, 'regions': areas}, panels


def smooth(x, lo, hi):
    t = np.clip((x - lo) / max(1e-6, hi - lo), 0, 1)
    return t*t*(3-2*t)


def soft_interval(field, low, high, feather, invert=False):
    if not 0 <= low <= high <= 1 or feather <= 0:
        raise ValueError('Invalid normalized depth band')
    left = 1 if low == 0 else smooth(field, low - feather, low + feather)
    right = 1 if high == 1 else 1 - smooth(field, high - feather, high + feather)
    mask = (left * right) * np.ones_like(field, dtype=np.float32)
    return 1 - mask if invert else mask


def polygon(shape, points):
    a = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(a, [np.array([pixel(pt, shape) for pt in points], dtype=np.int32)], 1)
    return a.astype(bool)


def edit(rgb, mask, ev):
    return encode(linear(rgb) * np.exp2(ev * mask[..., None]))


def color_features(rgb):
    h, s, _ = cv2.split(cv2.cvtColor(rgb.astype(np.float32)/255, cv2.COLOR_RGB2HSV))
    a = h * np.float32(np.pi/180)
    luma = (rgb.astype(np.float32) / 255) @ np.array([.2126,.7152,.0722], np.float32)
    return np.stack((s * np.cos(a) * .65, s * np.sin(a) * .65, luma), axis=-1)


def sample_color(features, pt):
    return np.array([point_sample(features[..., i], pt) for i in range(3)], np.float32)


def mask_setup(rgb, d, spec, params):
    feature = color_features(rgb)
    near, far = spec['near'], spec['far']
    target, negative = (far, near) if spec.get('invert', False) else (near, far)
    a, b = point_sample(d, near), point_sample(d, far)
    g0, g1 = map(np.asarray, spec.get('gradient', [negative, target]))
    direction = g1 - g0
    if not np.any(direction):
        raise ValueError('Gradient start and end must differ')
    brush = polygon(rgb.shape, spec['brush']).astype(np.float32)
    brush = cv2.GaussianBlur(brush, (0, 0), params['brush_feather_px_at_proxy'])
    return dict(near=a, far=b, threshold=(a+b)/2, t=sample_color(feature, target),
                n=sample_color(feature, negative), start=g0, direction=direction, brush=brush)


def masks(rgb, d, native_shape, yy, xx, setup, spec, params):
    # d is already sampled on this window. Color/luma is measured from the
    # same native patch rather than upsampling a proxy mask for the baseline.
    h, w = native_shape[:2]
    q = setup['threshold']
    if setup['near'] - setup['far'] < params['depth_click_min_separation']:
        depth = np.zeros_like(d)
    else:
        depth = soft_interval(d, max(1e-6, q), 1, params['mask_half_feather'], spec.get('invert', False))
    gy, gx = np.asarray(yy)[:, None] / max(1, h-1), np.asarray(xx)[None, :] / max(1, w-1)
    delta = setup['direction']
    pos = ((gx-setup['start'][0])*delta[0] + (gy-setup['start'][1])*delta[1]) / (delta @ delta)
    g = smooth(pos, .20, .80).astype(np.float32)
    feat = color_features(rgb)
    a = np.linalg.norm(feat - setup['t'], axis=2)
    b = np.linalg.norm(feat - setup['n'], axis=2)
    c = smooth((b-a) / np.maximum(a+b, 1e-6), -.22, .22)
    brush = sample_field(setup['brush'], native_shape, yy, xx)
    return {'depth': depth, 'gradient': g, 'hue/luma': c, 'coarse manual brush': brush}


def score_mask(mask, neutral, positive, negative):
    # Labels contain intentionally unscored uncertain edges. They are checked at
    # native size instead of treating a coarse hand-traced outline as pixel truth.
    t, f = mask[positive], mask[negative]
    gap = (float(np.mean(1-t)) + float(np.mean(f))) / 2
    return {'positive_mean': float(t.mean()), 'protected_mean': float(f.mean()),
            'protected_p99_ev': 2 * float(np.percentile(f, 99)), 'balanced_error': gap,
            'soft_iou': float(t.sum() / (len(t) + f.sum())),
            'unscored_fraction': float(neutral.mean())}
