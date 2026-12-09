"""Apply the unchanged CPU prototype to a native Grade GPU crop's input."""
from dataclasses import replace
import json
from pathlib import Path
import sys

import colour
import numpy as np

from baseline import BT2020_TO_SRGB, acescg_to_linear_bt2020
from candidates import AB, CANDIDATES, Candidate
from sheet import tile_parts
from hdr_finisher import denoise_adaptive as ad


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

    for key, recipe in (("current", Candidate()), ("ab", AB), ("f", CANDIDATES["F"]),
                        ("abf", replace(AB, midtones=True)), ("abfg", replace(AB, midtones=True, guarded=True))):
        cpu = tile_parts(source, (ty - ry, tx - rx), controls, recipe, model, fit)
        cpu = cpu[sy-ty:sy-ty+sh, sx-tx:sx-tx+sw]
        gpu = load(key, sw, sh)
        delta = colour.delta_E(lab(cpu), lab(gpu), method="CIE 2000")
        results["variants"][key] = {"mean": float(delta.mean()), "p99": float(np.percentile(delta, 99)),
                                     "different": int(np.count_nonzero(np.any(gpu != gpu_stock, axis=-1)))}
    print(json.dumps(results))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
