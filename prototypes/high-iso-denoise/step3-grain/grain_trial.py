"""Source-space grain, independent of both Clean Grain Evenness and Film Look."""

from dataclasses import dataclass, replace
from functools import partial
from pathlib import Path
import sys
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / name) for name in (
    "step4-pits", "step2-colour-cleanup", "step1b-chroma-coarse")]
from pits import STOCK_VARIANCE, Trial, render as render_step4, split, step1
import coarse
import gate
import cv2
import numpy as np


CURRENT = step1.CURRENT
BASE = "base"
SIZES = (2, 3, 5)
GRAIN = {size: f"grain-{size}px" for size in SIZES}
SAFE = "base+chroma-coarse-safe+grain-3px"
DXO = "dxo-xd3"
COLUMNS = (CURRENT, BASE, *GRAIN.values(), SAFE, DXO)
SEED = 0xDA550315
GUIDE_HALO = 12
diag = step1.diag


def smooth_base(frame, rect, model, *, safe=False):
    """Offline Step 4 variance guide → stock colour → fixed Level 1."""
    controls = replace(step1.DEFAULT, grain_evenness=0.)
    trial = Trial(step1.Variant(controls, model), guide=True)
    region, core = step1.crop_region(frame, rect, gate.halo((1,)))
    y0, x0 = rect[1] - core[0].start, rect[0] - core[1].start
    padded = (x0, y0, region.shape[1], region.shape[0])
    if safe:
        with patch.object(split, "wavelet", partial(coarse.wavelet, strength=1.)), \
                patch.object(split, "WAVELET_MARGIN", coarse.MARGIN):
            rgb = render_step4(frame, padded, trial)
    else:
        rgb = render_step4(frame, padded, trial)
    target = (core[1].start, core[0].start, core[1].stop, core[0].stop)
    fixed, = gate.tile(rgb, (y0, x0), target)
    return fixed


def local_sigma(frame, rect, model):
    """Sample the same coarse source-brightness guide on absolute 4 px cells."""
    src, core = step1.crop_region(frame, rect, GUIDE_HALO)
    quarter = split.box(split.pool(src @ split.LUMA, 4), 1)
    _, _, w, h = rect
    y = split.sample(quarter, (h, w), 4, origin=(core[0].start, core[1].start))
    return np.sqrt(STOCK_VARIANCE(y, model))


def hash_noise(rect, halo, seed):
    """Symmetric triangular integers from a mixed 32-bit source coordinate."""
    x, y, w, h = rect
    xx = np.arange(x-halo, x+w+halo, dtype=np.int64).astype(np.uint32)
    yy = np.arange(y-halo, y+h+halo, dtype=np.int64).astype(np.uint32)
    k = (xx[None, :] * np.uint32(0x9E3779B1)
         ^ yy[:, None] * np.uint32(0x85EBCA77) ^ np.uint32(seed))
    k ^= k >> 16
    k *= np.uint32(0x7FEB352D)
    k ^= k >> 15
    k *= np.uint32(0x846CA68B)
    k ^= k >> 16
    return (k & 127).astype(np.float32) - ((k >> 16) & 127).astype(np.float32)


@dataclass(frozen=True)
class Filter:
    kernel: np.ndarray
    narrow: np.ndarray | None = None
    wide: np.ndarray | None = None

    def __post_init__(self):
        # A zero-DC filter cannot create a mean term from the white source.
        assert self.kernel.sum() == 0

    @property
    def radius(self):
        return len(self.kernel) // 2

    @property
    def unit_scale(self):
        return np.float32(1 / np.sqrt(np.sum(self.kernel.astype(np.float64)**2) * (128**2-1) / 6))

    def apply(self, values):
        if self.narrow is None:
            return cv2.filter2D(values, -1, self.kernel)
        return (cv2.sepFilter2D(values, -1, self.narrow, self.narrow)
                - cv2.sepFilter2D(values, -1, self.wide, self.wide))


def gaussian(sigma, radius):
    x = np.arange(-radius, radius + 1)
    raw = np.exp(-x*x / (2*sigma*sigma))
    values = np.rint(256 * raw / raw.sum()).astype(np.float32)
    values[radius] += 256 - values.sum()
    return values


def dog(lo, hi, r):
    a, b = gaussian(lo, r), gaussian(hi, r)
    return Filter(np.outer(a, a) - np.outer(b, b), a, b)


# Small: approximate isotropic discrete Laplacian, whose full-band median is
# ~2 px. Larger: two separable Gaussians with the same DC gain. Integer-valued
# float32 convolution (integer sums < 2**24) keeps the result exact across
# independent OpenCV tile shapes, including SIMD tails.
FILTERS = {
    2: Filter(np.array([[-1, -4, -1], [-4, 20, -4], [-1, -4, -1]], dtype=np.float32)),
    3: dog(.65, 1., 4),
    5: dog(1.05, 1.7, 5),
}


def field(rect, size, seed=SEED):
    filt = FILTERS[size]
    r = filt.radius
    white = hash_noise(rect, r, seed)
    return np.ascontiguousarray(filt.apply(white)[r:-r, r:-r]) * filt.unit_scale


def delta(rect, size, sigma, amount, seed=SEED):
    g = field(rect, size, seed)
    g *= sigma
    g *= np.float32(amount)
    return g


def apply(rgb, frame, rect, model, size, amount, seed=SEED):
    # Deliberately skip even the noise fit lookup and allocation when off.
    if amount == 0:
        return rgb
    g = delta(rect, size, local_sigma(frame, rect, model), amount, seed)
    return rgb + g[..., None]


def fine(y):
    return (y - diag.blur(y, 3))[diag.INNER]


def calibration(current, base, rect, sigma):
    ev100_rms, base_rms = (diag.rms(fine(v @ split.LUMA)) for v in (current, base))
    # Compare equal-strength grain, not current residual + another full
    # measure of that residual. Add the gap in variance on this flat shadow.
    added_rms = np.sqrt(max(0., ev100_rms**2 - base_rms**2))
    amounts = {size: float(added_rms / diag.rms(fine(delta(rect, size, sigma, 1.))))
               for size in SIZES}
    return {"ev100_fine_y": ev100_rms, "base_fine_y": base_rms,
            "target_added_fine_y": float(added_rms), "amounts": amounts}


def seam_check(rgb, frame, rect, model, size, amount):
    whole = apply(rgb, frame, rect, model, size, amount)
    x, y, w, h = rect
    # Odd splits deliberately break alignment and SIMD boundaries.
    rows, cols = h//2 + 1, w//2 - 3
    horizontal = np.concatenate((apply(rgb[:, :cols], frame, (x, y, cols, h), model, size, amount),
                                 apply(rgb[:, cols:], frame, (x+cols, y, w-cols, h), model, size, amount)), axis=1)
    vertical = np.concatenate((apply(rgb[:rows], frame, (x, y, w, rows), model, size, amount),
                               apply(rgb[rows:], frame, (x, y+rows, w, h-rows), model, size, amount)), axis=0)

    def measure(stitched):
        return {"bit_exact": bool(np.array_equal(whole, stitched)),
                "max_abs": float(np.abs(whole - stitched).max())}

    return {"left_right": measure(horizontal), "top_bottom": measure(vertical)}
