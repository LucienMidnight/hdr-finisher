"""Wire the existing CPU experiments together, without changing the app."""

from dataclasses import replace
from functools import partial
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "step3-grain"))
import grain_trial as grain3
from grain_trial import coarse, cv2, diag, gate, np, split, step1
from pits import Trial, render as render_step4

CURRENT, EV0, DXO = step1.CURRENT, step1.EV0, grain3.DXO
SMOOTH, SMOOTH_CHROMA = "best-smooth", "best-smooth+chroma"
GRAIN, GRAIN_CHROMA = "best-grain", "best-grain+chroma"
CURRENT_STEVE, BEST_STEVE = "cur-clean-grain-steve", "best-grain-steve"
COLUMNS = CURRENT, EV0, SMOOTH, SMOOTH_CHROMA, GRAIN, GRAIN_CHROMA, DXO
STEVE_COLUMNS = CURRENT_STEVE, BEST_STEVE
SMOOTH_CONTROLS = replace(step1.DEFAULT, grain_evenness=0.)
L2_STRENGTH = np.float32(.8)
# Step 3's measured 3 px strength, frozen rather than recalibrated on this stack.
GRAIN_AMOUNT = .17200335946243628


def bend(g, strength=L2_STRENGTH):
    return g - strength * g * (1 - g)


def bend_inplace(gains, strength):
    gains[..., 0] = bend(gains[..., 0], strength)


def guided(frame, rect, variant, *, l2=L2_STRENGTH, safe=False, timing=None):
    """Run the fixed guide, adjusted L2 and optional Safe, then stock colour."""
    stock_gain = split._gain

    def gain(band, variance, controls, model, level, scale):
        out = stock_gain(band, variance, controls, model, level, scale)
        if level == 2 and l2 and controls.strengths()[0] * controls.size_multiplier(level):
            if timing is None:
                bend_inplace(out, l2)
            else:
                _, elapsed = step1.timed(bend_inplace, out, l2)
                timing.append(elapsed)
        return out

    with patch.object(split, "_gain", gain):
        trial = Trial(variant, guide=True)
        if not safe:
            return render_step4(frame, rect, trial)
        # Safe adds a zero-Y correction inside the wavelet result. Fixed L1
        # is downstream, so it sees the actual colour that Safe produces.
        with patch.object(split, "wavelet", partial(coarse.wavelet, strength=1.)), \
                patch.object(split, "WAVELET_MARGIN", coarse.MARGIN):
            return render_step4(frame, rect, trial)


def padded_base(frame, rect, variant, **options):
    region, core = step1.crop_region(frame, rect, gate.halo((1,)))
    x0, y0 = rect[0] - core[1].start, rect[1] - core[0].start
    padded = (x0, y0, region.shape[1], region.shape[0])
    target = (core[1].start, core[0].start, core[1].stop, core[0].stop)
    return guided(frame, padded, variant, **options), (y0, x0), target


def cleanup(rgb, origin, target):
    output, = gate.tile(rgb, origin, target)
    return output


def synthesize(variant, frame, rect, *, safe=True):
    normal = cleanup(*padded_base(frame, rect, variant))
    g = grain3.delta(rect, 3, grain3.local_sigma(frame, rect, variant.model), GRAIN_AMOUNT)
    out = {SMOOTH: normal, GRAIN: normal + g[..., None]}
    if safe:
        coarse_chroma = cleanup(*padded_base(frame, rect, variant, safe=True))
        out[SMOOTH_CHROMA] = coarse_chroma
        out[GRAIN_CHROMA] = coarse_chroma + g[..., None]
    return out, g
