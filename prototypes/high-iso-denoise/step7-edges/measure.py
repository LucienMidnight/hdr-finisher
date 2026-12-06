"""Fixed masks and neutral SDR measurements for the edge review."""

import colour

from edges import np, cv2, step5

diag = step5.diag
BLUE_INSET = step5.INSETS["786-blueS"]
RED_INSET = np.s_[64:392, 45:268]
DISTANCES = np.asarray([d for d in range(-10, 9) if d])
BLUE_LIFTS = (2.04, 1.10)  # Same fixed lifts as Neon's edge diagnosis.


def blue_masks(reference):
    dxo = diag.acescg_to_linear_srgb(reference[BLUE_INSET]) * 2**BLUE_LIFTS[1]
    mask = ((dxo[..., 2] - dxo[..., 0]) > .25).astype(np.uint8)
    signed = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    signed -= cv2.distanceTransform(1 - mask, cv2.DIST_L2, 5)
    h, w = signed.shape
    y, x = np.mgrid[:h, :w]
    valid = ((y >= 8) & (y < h - 8) & (x >= 8) & (x < w - 8)
             & (y <= 82 + .85 * x) & (y >= 62 - .85 * x))
    gx = cv2.Sobel(-signed, -1, 1, 0)
    gy = cv2.Sobel(-signed, -1, 0, 1)
    outward = (gx + gy) / (np.hypot(gx, gy) + 1e-6)
    rim = valid & (signed >= -4) & (signed <= -1.5)
    bg = valid & (signed >= -12) & (signed <= -7)
    bins = [valid & (signed >= d - .5) & (signed < d + .5) for d in DISTANCES]
    return rim & (outward > .4), bg, bins


def width(profile):
    low, high = profile[:3].mean(), profile[-3:].mean()
    segment = (DISTANCES >= -5) & (DISTANCES <= 6)
    monotone = np.maximum.accumulate(profile[segment])
    levels = low + np.array([.2, .8]) * (high - low)
    a, b = np.interp(levels, monotone, DISTANCES[segment])
    return float(b - a)


def blue_edge(rgb, ev, masks):
    rim, bg, bins = masks
    rgb = rgb[BLUE_INSET] * 2**ev
    y = rgb @ diag.LUMA
    r, g, b = np.moveaxis(diag.acescg_to_linear_srgb(rgb), -1, 0)
    br, gr = b - r, g - r
    profile = np.asarray([br[mask].mean() for mask in bins])
    return {"rim_blue_b_minus_r": float(br[rim].mean()),
            "rim_teal_g_minus_r": float(gr[rim].mean()),
            "rim_y_above_background_pct": float(100 * (y[rim].mean() / y[bg].mean() - 1)),
            "colour_width_20_80_px": width(profile),
            "luma_width_20_80_px": width(np.asarray([y[mask].mean() for mask in bins])),
            "blue_b_minus_r_at_minus_4px": float(br[bins[6]].mean()),
            "red_at_minus_2px": float(r[bins[8]].mean())}


def red_masks(reference):
    r, g, _ = np.moveaxis(diag.acescg_to_linear_srgb(reference), -1, 0)
    rg = r - g
    core = rg > np.percentile(rg, 99.2)
    inner = cv2.dilate(core.astype(np.uint8), np.ones((3, 3), np.uint8))
    outer = cv2.dilate(core.astype(np.uint8), np.ones((9, 9), np.uint8))
    return core, outer > inner


def red_edge(rgb, ev, masks):
    r, g, _ = np.moveaxis(diag.acescg_to_linear_srgb(rgb) * 2**ev, -1, 0)
    rg = r - g
    core, ring = masks
    center, outside = float(rg[core].mean()), float(rg[ring].mean())
    return {"core_r_minus_g": center, "ring_r_minus_g": outside, "ring_to_core": outside / center}


def skin_mean(baseline, variants, lift):
    def region_lab(rgb):
        linear = diag.sdr_linear(diag.blur(rgb, 3)[diag.INNER], lift)
        return colour.XYZ_to_Lab(colour.RGB_to_XYZ(linear, colour.RGB_COLOURSPACES["sRGB"])).mean((0, 1))

    anchor = region_lab(baseline)
    return {name: float(colour.difference.delta_E_CIE2000(anchor, region_lab(rgb)))
            for name, rgb in variants.items()}
