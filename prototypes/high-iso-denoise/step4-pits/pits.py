"""Offline Step 4 ingredients. Imports the Step 1 renderer, not app entry points."""

from contextlib import nullcontext
from dataclasses import dataclass
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "step1-wavelet"))
import run as step1
import cv2
import numpy as np

ad, split, grain, wave = step1.ad, step1.split, step1.grain, step1.wave
STOCK_VARIANCE = split._variance
GUIDE, PIT, BOTH = "var-guide-fix", "pit-damper", "var-guide-fix+pit-damper"
WWM = "wwm+"
HALO = 28  # Native B3 6 px + half-lattice support + 8 px scale estimate


@dataclass(frozen=True)
class Trial:
    base: step1.Variant
    guide: bool = False
    damper: bool = False

    def __post_init__(self):
        if self.damper and self.base.fit is not None:
            raise ValueError("The pit pass is qualified on Evenness 0 only")


def guide_y(y, coarse):
    if coarse:
        return split.sample(split.box(split.pool(y, 4), 1), y.shape, 4)
    return split._b3(split._b3(y, 1), 2)


def line_kernels():
    """Five samples along four undirected native-pixel axes."""
    return [np.eye(5, dtype=np.uint8), np.fliplr(np.eye(5, dtype=np.uint8)).copy(),
            np.array([[0]*5, [0]*5, [1]*5, [0]*5, [0]*5], dtype=np.uint8),
            np.array([[0, 0, 1, 0, 0]]*5, dtype=np.uint8)]


LINE_KERNELS = line_kernels()


def pit_delta(y, model):
    """Correction only. Local units are signed scene-linear luminance."""
    fine_base = split._b3(split._b3(y, 1), 2)
    low = split.sample(split._b3(split.pool(fine_base, 2), 2), y.shape, 2)
    residual = low - y  # Combined negative detail through split band 2.
    surround = (169 * split.box(y, 6) - 9 * split.box(y, 1)) / 160
    sigma = np.sqrt(STOCK_VARIANCE(surround, model))
    shadow = 1 - split.ramp(surround / sigma, 3., 8.)

    # Fit the scale of the *remaining* wavelet residue locally. The sensor
    # model floor prevents near-flat or below-black patches over-triggering.
    retained_sigma = np.maximum(1.2533 * split.box(np.abs(residual), 8), .12 * sigma)
    tail = np.maximum(residual - 1.9 * retained_sigma, 0)

    # A dark line continuing two native pixels on both sides of the centre
    # has independent support. Use the weakest depth along each direction.
    depth = np.maximum(residual, 0)
    supported = np.zeros_like(depth)
    for kernel in LINE_KERNELS:
        supported = np.maximum(supported, cv2.erode(depth, kernel, borderType=cv2.BORDER_REPLICATE))
    keep = split.ramp(supported / np.maximum(depth, 1e-12), .35, .70)
    return .65 * tail * shadow * (1 - keep)


def render(frame, rect, trial, *, stages=False):
    """Same stock/Step 1 tile path, with scoped substitutions in serial use."""
    v = trial.base
    splotches, fringes, downstream = grain._split_margin(v.controls)
    reach = wave.MARGIN if v.radii is not None else split.WAVELET_MARGIN
    src, core = step1.crop_region(frame, rect, reach + downstream + (HALO if trial.damper else 0))

    variance_context = nullcontext()
    if trial.guide:
        # wavelet() calls _variance once. Change the guide for that call only,
        # and let its resulting qvar feed the normal colour and lift paths.
        new_guide = guide_y(src @ split.LUMA, True)
        variance_context = patch.object(split, "_variance", lambda _y, model: STOCK_VARIANCE(new_guide, model))
    with variance_context:
        base, source_y, qvar, shift = wave.wavelet(src, v.model, v.controls, v.fit,
                                                   exact_y=v.exact_y, radii=v.radii)
    # Colour estimation uses a trimmed, aligned halo, as in the shipping
    # tile renderer. Only read the wider pit halo to produce that colour area.
    top = max(0, (core[0].start - downstream) // 4 * 4)
    left = max(0, (core[1].start - downstream) // 4 * 4)
    bottom = min(len(base), -(-(core[0].stop + downstream) // 4) * 4)
    right = min(base.shape[1], -(-(core[1].stop + downstream) // 4) * 4)
    region = np.s_[top:bottom, left:right]
    inner = np.s_[core[0].start-top:core[0].stop-top, core[1].start-left:core[1].stop-left]
    quarter = np.s_[top//4:-(-bottom//4), left//4:-(-right//4)]
    delta = None
    if trial.damper:
        pad, local = step1.crop_region(base, (left, top, right-left, bottom-top), HALO)
        delta = pit_delta(pad @ split.LUMA, v.model)[local]
        base[region] += delta[..., None]

    fr, sp = split.colour_deltas(base[region], source_y[region], qvar[quarter], v.controls,
                                 splotches=splotches, fringes=fringes)
    output = split.apply(base[core], None if fr is None else fr[inner],
                         None if sp is None else sp[inner], v.controls.color_splotches)
    # Do not mutate base, which is reported here before separate Evenness.
    if shift is not None:
        output = output + np.float32(v.controls.grain_evenness) * shift[core][..., None]
    if stages:
        return output.copy(), base[core].copy(), None if delta is None else delta[inner].copy()
    return output.copy()
