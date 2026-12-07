"""Astra display-Lab and Neon exposure-matched scene-linear shadow scores."""

import cv2
import numpy as np

from chroma import blur


BANDS = ((3, 18), (8, 32), (16, 64))
BAND_NAMES = ("8_40", "20_64", "40_160")


def rms(a):
    return float(np.sqrt(np.mean(np.square(a), dtype=np.float64)))


def vector_rms(a):
    return rms(a) * np.sqrt(a.shape[-1])


def band(a, sigmas):
    return blur(a, sigmas[0]) - blur(a, sigmas[1])


def lab(byte_rgb):
    return cv2.cvtColor(byte_rgb.astype(np.float32)/255, cv2.COLOR_RGB2Lab)


def gradient(field):
    return np.sqrt(sum(np.sum(d*d, axis=-1) for d in np.gradient(field, axis=(0, 1))))


def reference_tiles(ref_lab, border):
    """Quietest half of nonoverlapping 32-pixel tiles by DxO Lab gradient."""
    h, w = ref_lab.shape[:2]
    grad = gradient(blur(ref_lab, 4))
    tiles = [(slice(y,y+32), slice(x,x+32))
             for y in range(border,h-border-31,32) for x in range(border,w-border-31,32)]
    return sorted(tiles, key=lambda t: np.mean(grad[t]))[:len(tiles)//2]


def tile_mask(shape, tiles):
    mask = np.zeros(shape, bool)
    for tile in tiles:
        mask[tile] = True
    return mask


def affine_residual(a, ref, flats):
    """Fit registered DxO locally in overlapping 32×32 flat-pixel windows."""
    def pool(v):
        return cv2.boxFilter(v, -1, (32,32), normalize=False)
    w = flats.astype(np.float32)[..., None]
    n = pool(w[..., 0])
    den = np.maximum(n, 1)[..., None]
    mr, ma = pool(ref*w)/den, pool(a*w)/den
    cov = pool(ref*a*w)/den - mr*ma
    var = np.maximum(pool(ref*ref*w)/den - mr*mr, 0)
    # Ridge to a unit slope when the registered reference has no local
    # contrast to fit. Interpolate the coefficients, not tiled residuals.
    ridge = np.maximum(np.median(var[flats], axis=0)*.10, 1e-16)
    slope = np.clip((cov + ridge)/(var + ridge), 0, 4)
    valid = (n >= 64).astype(np.float32)[..., None]
    weight = blur(valid[..., 0], 8)[..., None]
    slope = blur((slope-1)*valid, 8)/np.maximum(weight, .01) + 1
    offset = blur((ma - slope*mr)*valid, 8)/np.maximum(weight, .01)
    return a - slope*ref - offset


def components(hits, area):
    _, _, stats, _ = cv2.connectedComponentsWithStats(hits.astype(np.uint8), connectivity=8)
    sizes = stats[1:, cv2.CC_STAT_AREA]
    sizes = sizes[sizes >= 4]
    return {"per_100k": float(len(sizes)*1e5/area), "area_pct": float(sizes.sum()*100/area)}


def astra_scores(candidate, ref, tiles):
    c = band(candidate[...,1:], (1.5, 7))
    y, dy = [band(v[...,0], (1,5)) for v in (candidate, ref)]
    f = candidate[...,0] - blur(candidate[...,0], 1.2)
    areas = [[], []]
    fine = []
    for t in tiles:
        r = dy[t]
        threshold = 2.5*max(.25, 1.4826*np.median(np.abs(r-np.median(r))))
        v = y[t] - np.median(y[t])
        for sign, out in zip((-1,1), areas, strict=True):
            out.append(components(sign*v > threshold, v.size)["area_pct"])
        fine.append(rms(f[t]))
    p10, p50, p90 = np.percentile(fine, [10,50,90])
    return {"lab_broad_rms": vector_rms(np.array([c[t] for t in tiles])),
            "lab_dark_area_pct": float(np.mean(areas[0])), "lab_bright_area_pct": float(np.mean(areas[1])),
            "lab_fine_rms_median": float(p50), "lab_fine_rms_p90_p10": float(p90/max(p10,1e-12))}


def cdf(y):
    return blur(y - blur(y, 12), 1)


def directional(y, tiles):
    filt = band(y, (.8, 6))
    n = 32
    win = np.outer(np.hanning(n), np.hanning(n))
    f = np.fft.fftfreq(n)
    radius = np.hypot(f[:, None], f)
    radial = (radius >= 1/12) & (radius <= 1/2.5)
    theta = np.arctan2(np.abs(f[:, None]), np.abs(f)[None, :])
    axes = (theta <= np.pi/8) | (theta >= 3*np.pi/8)
    p = np.mean([np.abs(np.fft.fft2(win*filt[t]))**2 for t in tiles], axis=0)
    return float(np.mean(p[radial & axes])/max(np.mean(p[radial & ~axes]), 1e-30))


def nyquist(field, tiles):
    """Exact 2-px phase-locked modulation, as fraction of total fine RMS."""
    high = field - blur(field, 1)
    a = np.array([high[t] for t in tiles])
    sign = (-1.)**np.arange(32)
    weights = (sign[None, :], sign[:, None], sign[:, None]*sign[None, :])
    m = np.hanning(32)
    window = m[:, None]*m
    if a.ndim == 4:
        window = window[..., None]
        weights = tuple(w[..., None] for w in weights)
    # Tile coordinates have common parity. Averaging the signed coefficients
    # tests a phase-locked grid, not unrelated high-frequency grain.
    amp = np.array([np.mean(np.sum(a*window*w, axis=(1,2)), axis=0)/np.sum(window) for w in weights])
    return float(np.linalg.norm(amp)/max(rms(a)*np.sqrt(1 if a.ndim == 3 else a.shape[-1]), 1e-15))


def score(candidates, pixels, luma, opponent, *, mixed=False):
    ref = candidates["dxo-xd3"]
    ref_lab = lab(pixels["dxo-xd3"])
    tiles = reference_tiles(ref_lab, 32)
    astra_tiles = reference_tiles(ref_lab, 24)
    mask = tile_mask(ref.shape[:2], tiles)
    dy, dc = ref @ luma, ref @ opponent.T
    ref_median = float(np.median(dy[mask]))
    d_bands = np.array([band(dc, s) for s in BANDS])
    clump_mask, fit_mask = mask, None
    if mixed:
        grad = gradient(blur(ref_lab, 4))
        inside = np.zeros_like(mask)
        inside[32:-32,32:-32] = True
        fit_mask = inside & (grad <= np.median(grad[inside]))
        clump_mask = cv2.erode(fit_mask.astype(np.uint8), np.ones((13,13),np.uint8)).astype(bool)
    # Absolute XD3 floor remains the denominator on mixed crops rather
    # than the identically zero residual of fitting XD3 to itself.
    d_y_clumps = cdf(dy)
    threshold = 3 * 1.4826 * float(np.median(np.abs(d_y_clumps[clump_mask])))
    ref_broad = [vector_rms(b[clump_mask]) for b in d_bands]
    out = {}
    for name, rgb in candidates.items():
        native_y = rgb @ luma
        gain = ref_median / max(float(np.median(native_y[mask])), 1e-10)
        y, c = native_y*gain, (rgb @ opponent.T)*gain
        v, h = c, y
        if mixed and name != "dxo-xd3":
            res = affine_residual(np.dstack((y,c)), np.dstack((dy,dc)), fit_mask)
            v, h = res[..., 1:], res[..., 0]
        raw_bands = [band(c, s) for s in BANDS]
        csr = [vector_rms(band(v, s)[clump_mask])/max(d,1e-15)
               for s, d in zip(BANDS, ref_broad, strict=True)]
        coarse, fine = band(y, (2,16)), y - blur(y, 2)
        cl = cdf(h)
        # Band agreement is independent of global WB. True shading should
        # recur at corresponding locations, unlike many large noise clouds.
        rb, db = raw_bands[-1][clump_mask], d_bands[-1][clump_mask]
        rb, db = rb - rb.mean(axis=0), db - db.mean(axis=0)
        coherence = np.sum(rb*db)/max(np.linalg.norm(rb)*np.linalg.norm(db),1e-20)
        p = pixels[name]
        ny_y, ny_c = nyquist(y, tiles), nyquist(c, tiles)
        out[name] = {"csr": dict(zip(BAND_NAMES, csr, strict=True)),
                     "raw_broad_rms_per_median_y": vector_rms(raw_bands[-1][clump_mask])/ref_median,
                     "raw_broad_axis_corr": float(coherence),
                     "mean_c_per_median_y": (c[mask].mean(axis=0)/ref_median).tolist(),
                     "dark": components((cl < -threshold) & clump_mask, clump_mask.sum()),
                     "bright": components((cl > threshold) & clump_mask, clump_mask.sum()),
                     "cfs": rms(coarse[mask])/max(rms(fine[mask]),1e-15),
                     "fine_y_rms_per_median_y": rms(fine[mask])/ref_median,
                     "dai": directional(y, tiles), "nyquist_y": ny_y, "nyquist_chroma": ny_c,
                     "nyquist_y_power_fraction": ny_y**2, "nyquist_chroma_power_fraction": ny_c**2,
                     "shadow_mean_pct_vs_best_grain": (
                         None if name == "dxo-xd3" else
                         float(100*(native_y[mask].mean()/(candidates["best-grain"] @ luma)[mask].mean()-1))),
                     "display_black_white_px_pct": [float(100*np.mean(np.any(p[mask] == t, axis=-1))) for t in (0,255)],
                     **astra_scores(lab(p), ref_lab, astra_tiles)}
    return {"tiles": len(tiles), "astra_tiles": len(astra_tiles), "csr_cdf_pixels": int(clump_mask.sum()),
            "dxo_cdf_threshold_y": threshold, "scores": out}
