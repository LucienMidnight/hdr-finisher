"""Apply the unchanged CPU prototype to a native Grade GPU crop's input."""
from dataclasses import replace
import json
from pathlib import Path
import sys

import colour
import numpy as np

from baseline import BT2020_TO_SRGB, acescg_to_linear_bt2020
from candidates import CANDIDATES, Candidate
from sheet import tile_parts
from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split, denoise_grain as grain


def main(meta_file):
    folder = meta_file.parent
    meta = json.loads(meta_file.read_text())
    rx, ry, rw, rh = meta["region"]
    tx, ty = meta["tile"]
    sx, sy, sw, sh = meta["sample"]

    def load(name, w, h):
        raw = np.fromfile(folder / (name + ".rgba16f"), dtype="<f2").reshape(h, w, 4)
        assert np.isfinite(raw).all() and (raw[..., 3] == 1).all(), name
        return raw[..., :3].astype(np.float32)

    source = load("source", rw, rh)
    controls = ad.AdaptiveControls(**meta["controls"])
    model = ad.AdaptiveNoiseModel.from_dict(meta["model"])
    fit = meta["fit"]
    gpu_stock = load("current", sw, sh)
    previous = folder / "previous.rgba16f"
    results = {"variants": {}, "previousEqual": previous.exists() and
               previous.read_bytes() == (folder / "current.rgba16f").read_bytes()}

    def lab(rgb):
        # Extended Grade canvas viewed at its normal reference white. Both
        # lanes get the same sRGB display gamut, with no blur or registration.
        linear = np.clip(acescg_to_linear_bt2020(rgb) @ BT2020_TO_SRGB.T, 0, 1)
        return colour.XYZ_to_Lab(colour.RGB_to_XYZ(linear, "sRGB"))

    if meta.get("savedStronger"):
        def resolve(stronger):
            c = replace(controls, stronger_fringe_repair=stronger)
            spots, fringe, margin = grain._split_margin(c)
            read = lambda y, x, b, r: source[y:b, x:r]
            base, y, var, core, shift = grain._split_tile(
                read, rh, rw, (ty - ry, tx - rx), ad.TILE_SIZE, margin, model, c, fit)
            f, s = split.colour_deltas(base, y, var, c, splotches=spots, fringes=fringe)
            rgb = split.apply(base[core], None if f is None else f[core], None if s is None else s[core], c.color_splotches)
            if shift is not None:
                rgb += np.float32(c.grain_evenness) * shift[core][..., None]
            return rgb

        stock = resolve(False)
        if meta.get("oldCpu"):
            frozen = {"__package__": split.__package__}
            exec(Path(meta["oldCpu"]).read_text(), frozen)
            original = split.colour_deltas
            try:
                split.colour_deltas = frozen["colour_deltas"]
                results["previousCpuEqual"] = stock.tobytes() == resolve(False).tobytes()
            finally:
                split.colour_deltas = original
        cpu_outputs = (("current", stock), ("stronger", resolve(True)))
    else:
        coarse = CANDIDATES["B-1.6"]
        recipes = (("current", Candidate()), ("b", coarse), ("f", CANDIDATES["F"]),
                   ("bf", replace(coarse, midtones=True)), ("bfg", replace(coarse, midtones=True, guarded=True)))
        cpu_outputs = ((key, tile_parts(source, (ty - ry, tx - rx), controls, recipe, model, fit))
                       for key, recipe in recipes)
    for key, cpu in cpu_outputs:
        cpu = cpu[sy-ty:sy-ty+sh, sx-tx:sx-tx+sw]
        gpu = load(key, sw, sh)
        delta = colour.delta_E(lab(cpu), lab(gpu), method="CIE 2000")
        results["variants"][key] = {"mean": float(delta.mean()), "p99": float(np.percentile(delta, 99)),
                                     "different": int(np.count_nonzero(np.any(gpu != gpu_stock, axis=-1)))}
    print(json.dumps(results))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
