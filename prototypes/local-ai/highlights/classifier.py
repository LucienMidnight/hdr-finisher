"""Classify native Bayer cells without using repaired RGB as evidence."""
from __future__ import annotations

import math

from lab import CALIBRATION, cv2, np, raw_import
from hdr_finisher.color import acescg_to_linear_srgb

COLOURS = {1: (85, 194, 255), 2: (251, 218, 58), 3: (248, 126, 36),
           4: (233, 81, 202), 5: (237, 53, 71)}
NAMES = dict(enumerate(('A display-white only', 'B one colour clipped',
                        'C two colours / mixed', 'D compact supported core',
                        'E unreliable or large core'), 1))
SAFETY = float(raw_import.OPPOSED_COLOR_THRESHOLD_SAFETY)


def phases(metadata):
    for r in range(2):
        for c in range(2):
            raw_channel = metadata.raw_pattern[r, c]
            yield r, c, int(raw_channel), int(metadata.raw_channel_to_rgb[raw_channel])


def expand(cells):
    return cells.repeat(2, axis=0).repeat(2, axis=1)


def normalized(sensor, metadata):
    return raw_import._normalize_raw_mosaic_float32(sensor, metadata)


def cell_evidence(norm, metadata, limit=1.):
    """Support counts for both green phases, including both before clustering."""
    size = tuple(n//2 for n in norm.shape)
    per_rgb = np.zeros(size + (3,), np.uint8)
    peak = np.full(size, -np.inf, np.float32)
    camera = np.zeros(size + (3,), np.float32)
    phase_counts = []
    for r, c, k, rgb in phases(metadata):
        plane = norm[r::2, c::2]
        saturated = plane >= limit
        per_rgb[..., rgb] += saturated
        np.maximum(peak, plane, out=peak)
        camera[..., rgb] += plane * (.5 if rgb == 1 else 1.)
        phase_counts.append(dict(row=r, col=c, raw_channel=k, rgb=rgb,
                                 sites=int(saturated.sum()),
                                 black=float(metadata.raw_black_level[k]), white=float(metadata.raw_white_level[k])))
    return per_rgb, peak, camera, phase_counts


def components(mask):
    return cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)


def dilate(mask, radius):
    side = 2 * radius + 1
    return cv2.dilate(mask.astype(np.uint8), np.ones((side, side), np.uint8)) != 0


def distance_inside(mask):
    # An object touching the image boundary has a finite distance to its rim.
    return cv2.distanceTransform(np.pad(mask, 1).astype(np.uint8), cv2.DIST_L2,
                                 cv2.DIST_MASK_PRECISE)[1:-1, 1:-1]


def crop_for_component(stats, shape, pad):
    left, top, w, h, _ = map(int, stats)
    return slice(max(0, top-pad), min(shape[0], top+h+pad)), slice(max(0, left-pad), min(shape[1], left+w+pad))


def classify(norm, metadata, off_scene, rules, off_camera=None):
    per_rgb, peak, camera, phase_counts = cell_evidence(norm, metadata)
    touches_rgb = (per_rgb != 0).sum(axis=-1, dtype=np.uint8)
    all_clipped = (touches_rgb == 3) & (per_rgb[..., 1] == 2)
    classes = np.zeros(peak.shape, np.uint8)
    classes[touches_rgb == 1] = 2
    classes[(touches_rgb >= 2) & ~all_clipped] = 3
    classes[all_clipped] = 5

    # Exact signed production development, first at scene headroom and then at
    # the fixed SDR viewing calibration. Neither is used to infer clipping.
    pre_limit = rules['scene_headroom_level']
    for y in range(0, off_scene.shape[0], 128):
        band = off_scene[y:y+128]
        scene_hot = np.max(band, axis=-1) >= pre_limit
        if off_camera is not None:
            scene_hot |= np.max(off_camera[y:y+128] * metadata.as_shot_wb.astype(np.float32), axis=-1) >= pre_limit
        display_hot = np.max(acescg_to_linear_srgb(band), axis=-1) * CALIBRATION >= rules['display_level']
        hot = (scene_hot | display_hot).reshape(band.shape[0]//2, 2, -1, 2).any(axis=(1, 3))
        out = classes[y//2:(y + band.shape[0])//2]
        out[hot & (out == 0)] = 1

    wb = metadata.as_shot_wb.astype(np.float32)
    n, ids, stats, _ = components(all_clipped)
    core_info = []
    for k in range(1, n):
        area = int(stats[k, 4])
        box = crop_for_component(stats[k], peak.shape, rules['perimeter_cells'] + 1)
        mask = ids[box] == k
        radius = float(distance_inside(mask).max())
        rim = dilate(mask, rules['perimeter_cells']) & ~mask
        # Use only all-measured donors. Near-white camera samples distinguish a
        # bright shoulder from unrelated dark background. Robust colour test
        # cannot establish the correct centre hue, only donor agreement.
        donor = rim & (peak[box] < SAFETY) & (peak[box] >= rules['donor_signal_floor'])
        donor_count = int(donor.sum())
        coverage = donor_count / max(1, int(rim.sum()))
        dispersion = None
        if donor_count:
            rgb = np.maximum(camera[box][donor] * wb, 0)
            chroma = rgb / np.maximum(rgb.sum(axis=-1, keepdims=True), 1e-5)
            dispersion = float(np.quantile(np.sum(np.abs(chroma - np.median(chroma, axis=0)), axis=-1), .75))
        accepted = (area <= rules['compact_cells'] and radius <= rules['compact_radius_cells']
                    and coverage >= rules['donor_coverage_min']
                    and donor_count >= rules['donor_min_count'] and dispersion is not None
                    and dispersion <= rules['donor_colour_dispersion_max'])
        if accepted:
            classes[box][mask] = 4
        core_info.append(dict(label='D' if accepted else 'E', cell_area=area, radius_cells=radius,
                              valid_perimeter_fraction=coverage, perimeter_colour_dispersion=dispersion,
                              bbox_xywh=[2*int(v) for v in stats[k, :4]]))
    # C includes cells with an edge disambiguator, reported independently. A
    # low-support C location is still partial clipping rather than a lost core.
    c_close_edge = (classes == 3) & dilate(peak < SAFETY, rules['partial_edge_cells'])
    return classes, peak, phase_counts, core_info, int(c_close_edge.sum())


def class_counts(classes):
    result = {}
    for code in NAMES:
        mask = classes == code
        n, _, stats, _ = components(mask)
        size = int(mask.sum())
        result[chr(64 + code)] = dict(regions=n-1, cells=size, area_px=4*size,
                                     percent=100*size/mask.size,
                                     largest_area_px=4*int(stats[1:, 4].max()) if n > 1 else 0)
    return result


def overlay(display, classes):
    rgb = display.copy()
    if display.shape[:2] == tuple(2*n for n in classes.shape):
        for key, colour in COLOURS.items():
            mask = expand(classes == key)
            rgb[mask] = np.rint(.29 * rgb[mask] + .71 * np.asarray(colour)).astype(np.uint8)
        return rgb
    # Fit view exposes isolated cells otherwise lost to averaging. Winner is
    # the highest-confidence-loss class present in a thumbnail pixel.
    for key, colour in COLOURS.items():
        mask = cv2.resize((classes == key).astype(np.float32), (rgb.shape[1], rgb.shape[0]),
                          interpolation=cv2.INTER_AREA) > 0
        rgb[mask] = np.rint(.25 * rgb[mask] + .75 * np.asarray(colour)).astype(np.uint8)
    return rgb
