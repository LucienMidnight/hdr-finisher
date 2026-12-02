"""Compare two independently padded native windows at identical scene pixels."""
import argparse
import json
from pathlib import Path

import numpy as np

from hdr_finisher import denoise_adaptive, denoise_grain, hsl
from hdr_finisher.color import acescg_to_linear_srgb
from hdr_finisher.models import DetailAdjustments
from . import clean_grain_multiscale as grain, detail_multiscale as detail, hsl_multiscale as multi_hsl
from .review import CONTROLS, GPU_VIEW, OUTPUT, extract, grow, relative


def verify(fixture):
    left, top, right, bottom = GPU_VIEW
    shape = (bottom-top, right-left)
    packed = np.fromfile(fixture, dtype="<f2", count=shape[0]*shape[1]*4).reshape(*shape, 4)
    rgb = np.ascontiguousarray(packed[..., :3], dtype=np.float32)
    rect = (836, 452, 1084, 624)
    def compare(resolve, inner_halo, align):
        views = []
        for halo in (inner_halo, inner_halo + 40):
            outer = grow(rect, rgb.shape, halo, align)
            views.append(extract(resolve(extract(rgb, outer), outer), relative(rect, outer)))
        return float(np.max(np.abs(views[0]-views[1])))
    model = denoise_adaptive.estimate_adaptive_model(rgb, workers=1)
    fit = denoise_grain.fit_grain(*shape, lambda y,x,b,r: rgb[y:b,x:r], model, CONTROLS)
    tier = detail.tier_f(rgb)
    layer = detail.clarity_layer(tier, np.hypot(*shape), 3.)
    results = {}
    for even, tag in ((False, "A"), (True, "B")):
        results["Clean Grain "+tag] = compare(
            lambda src, _: grain.resolve(src, model, CONTROLS, fit, even_colour=even)[0], 176, 4)
    for px in (0, 4, 48):
        label = f"HSL Grow +4, Feather {px}px"
        recipe = hsl.HSLRecipe(ranges=[hsl.HSLRange(center=35, width=30, feather=20)],
                               hue=55, edge=4, edge_feather=px)
        def edit(src, outer):
            src = acescg_to_linear_srgb(src)
            return multi_hsl.edit(src, recipe, *multi_hsl.prepare(src, outer[:2]))[0]
        results[label] = compare(edit, 136, 8)
    settings = DetailAdjustments(texture_amount=50, clarity_amount=50, clarity_radius_percent=3.,
                                 sharpen_amount=80, sharpen_radius_px=1.2)
    results["Detail combined"] = compare(lambda src, outer: detail.resolve(src, outer, shape, settings, layer), 72, 4)
    # Different crop shapes can select different vectorized reduction loops or
    # OpenCV float32 sliding-sum rounding in shipping Sharpen's 3-box Gaussian.
    # These bounds allow float32 accumulation noise, never a visible join.
    limits = {"Detail combined": 2.5e-5}
    default_limit = 5e-6
    (OUTPUT / "seams.json").write_text(json.dumps(results, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(results, indent=2))
    for name, value in results.items():
        limit = limits.get(name, default_limit)
        if value > limit:
            raise AssertionError(f"Window overlap error for {name} exceeds {limit:g} ({value:g})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    verify(parser.parse_args().fixture)
