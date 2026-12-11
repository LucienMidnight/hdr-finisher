"""Deep Clean CPU Bayer stages from the Step 13 / Step 36 reference."""
import cv2
import numpy as np


def gaussian(radius, sigma):
    return cv2.getGaussianKernel(2 * radius + 1, sigma).ravel().astype(np.float32)


def anchor(raw, noise):
    padded = cv2.copyMakeBorder(raw, 1, 1, 1, 1, cv2.BORDER_REFLECT_101)
    median = cv2.medianBlur(padded, 3)[1:-1, 1:-1]
    var = np.maximum(median, 0) * noise[:, 0] + noise[:, 1]
    difference = raw - median
    return (median + np.sign(difference) * np.maximum(np.abs(difference) - 3.5 * np.sqrt(var), 0),
            np.float32(1 / (8 * 3.5**2)) / var)


def bilateral(raw, guide, inv, fine, coarse=None):
    """Apply two spatial radii with the same separable, centre-led range weight."""
    h, w = raw.shape[:2]
    kernels = (fine,) if coarse is None else (fine, coarse)
    radius = len(kernels[-1]) // 2
    values = [raw] * len(kernels)
    for axis in (1, 0):
        border = (0, 0, radius, radius) if axis == 1 else (radius, radius, 0, 0)
        padded_guide = cv2.copyMakeBorder(guide, *border, cv2.BORDER_REFLECT_101)
        padded = [cv2.copyMakeBorder(v, *border, cv2.BORDER_REFLECT_101) for v in values]
        sums = [np.zeros_like(raw) for _ in kernels]
        normalizers = [np.zeros_like(raw[..., 0]) for _ in kernels]
        for offset in range(-radius, radius + 1):
            at = offset + radius
            roi = np.s_[:, at:at+w] if axis == 1 else np.s_[at:at+h, :]
            diff = padded_guide[roi] - guide
            range_weight = np.exp(-np.sum(diff * diff * inv, axis=2))
            for k, (source, kernel) in enumerate(zip(padded, kernels)):
                r = len(kernel) // 2
                if abs(offset) <= r:
                    weight = kernel[offset+r] * range_weight
                    sums[k] += source[roi] * weight[..., None]
                    normalizers[k] += weight
        values = [value / weight[..., None] for value, weight in zip(sums, normalizers)]
    return values


def prepare(raw, noise, mode):
    guide, inv = anchor(raw, noise)
    if mode == "fix1":
        fine, coarse = gaussian(8, 2), gaussian(9, 3)
        variance, pilot = bilateral(raw, guide, inv, fine, coarse)
    elif mode == "fix2":
        coarse = gaussian(6, 2)
        pilot, = bilateral(raw, guide, inv, coarse)
        variance = pilot
    else:
        raise ValueError(f"Unknown experimental Bayer pilot {mode}")
    return np.maximum(variance, 0) * noise[:, 0] + noise[:, 1], pilot, float(np.sum(coarse**2))**2


def _impulse_clamp(light, den_c, den_y):
    """Selectively remove isolated Bayer-cell luminance impulses."""
    h, w = light.shape
    padded = cv2.copyMakeBorder(light, 1, 1, 1, 1, cv2.BORDER_REFLECT_101)
    neighbours = np.sort(np.stack([
        padded[y:y+h, x:x+w] for y in range(3) for x in range(3) if (y, x) != (1, 1)
    ]), axis=0)
    trust = _ramp(den_c, 2.5, 6.)
    lo = neighbours[0] + trust * (neighbours[1] - neighbours[0])
    hi = neighbours[7] + trust * (neighbours[6] - neighbours[7])
    return light + (1 - _ramp(den_y, 1.5, 10.)) * (np.clip(light, lo, hi) - light)


def _ramp(value, lo, hi):
    t = np.clip((value - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def reconcile_greens(phases, noise, green):
    """Remove a slowly varying G1/G2 offset, not the spatial green slope."""
    green = np.asarray(green)
    g1, g2 = green
    mean = .5*(phases[..., g1] + phases[..., g2])
    dy, dx = np.gradient(cv2.GaussianBlur(mean, (0, 0), .8))
    iy, ix = divmod(g1, 2)
    jy, jx = divmod(g2, 2)
    expected = .5*((iy-jy)*dy + (ix-jx)*dx)
    excess = phases[..., g1] - phases[..., g2] - expected
    mismatch = cv2.GaussianBlur(excess, (0, 0), .8)
    var = np.maximum(mean, 0)*noise[green, 0].mean() + noise[green, 1].mean()
    # High contrast edges can legitimately differ across the diagonal.
    # Retain their samples instead of relying on a first-order predictor.
    keep = np.clip(2 - np.hypot(dx, dy)/np.sqrt(var), 0, 1)
    shift = .5*keep*mismatch
    out = phases.copy()
    out[..., g1] -= shift
    out[..., g2] += shift
    return out


def bayer_search(raw, noise, project, neutral, *, stronger, cancelled, region=None):
    """The radius-one 61 × 61 signed search with separate Y/chroma weights."""
    from .denoise_filters import library

    native = library()
    if native is None or not hasattr(native, "deep_clean_search_row_planes"):
        raise ValueError("The installed Deep Clean CPU renderer is missing. Run setup to rebuild the native filters.")
    variance, guide, energy = prepare(raw, noise, "fix2" if stronger else "fix1")
    y = cv2.transform(raw, project[None])
    height, width = y.shape
    left, top, right, bottom = region or (0, 0, width, height)
    # The impulse clamp needs only one neighbouring fit. Do not search the
    # 42-cell raw input apron that supplies the stencil but is never output.
    x0, y0, x1, y1 = max(0,left-1), max(0,top-1), min(width,right+1), min(height,bottom+1)
    rw, rh = x1-x0, y1-y0
    reach = 30
    padded = [cv2.copyMakeBorder(data, reach, reach, reach, reach, cv2.BORDER_REFLECT_101)
              for data in (raw, variance, guide, energy*variance, y)]
    totals = np.zeros((9,rh,rw),np.float32)
    scratch = np.empty((rh+2,rw+2),np.float32)
    for dy in range(-reach,reach+1):
        if cancelled():
            raise InterruptedError("Deep Clean Bayer search cancelled.")
        native.deep_clean_search_row_planes(*padded, width, height, width+2*reach, x0, y0, rw, rh,
                                     dy, reach, 2. if stronger else 3., scratch, totals)

    roi = np.s_[y0:y1,x0:x1]
    light, den_c, den_y, best_c, best_y = totals[4:]
    rare = np.maximum(1 - _ramp(den_c, 1.5, 7.5), 1e-6)
    wc, wy = np.maximum(best_c, rare), np.maximum(best_y, rare)
    light = (light + wy*y[roi]) / (den_y+wy)
    light = _impulse_clamp(light, den_c, den_y)
    colour = (np.moveaxis(totals[:4],0,-1) + wc[..., None]*raw[roi]) / (den_c+wc)[..., None]
    colour += (light - cv2.transform(colour, project[None]))[..., None] * neutral
    return colour[top-y0:bottom-y0,left-x0:right-x0]
