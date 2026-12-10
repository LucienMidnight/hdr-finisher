"""CPU reference for the test-only Splotches endpoint, not used in delivery."""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

from edge_metrics import difference, halo_rows
from metrics import edge_lines
from mottle2_reference import wide_colour, chroma_nlm
from hdr_finisher import denoise_adaptive as ad, denoise_clean_split as split
from hdr_finisher.color import acescg_to_linear_srgb


def broad_mottle(stock, shift, qvar):
    """Protect local colour while moving shadow chroma to a 17-cell mean."""
    y = stock @ split.LUMA + shift
    uv = stock @ split.CHROMA.T
    q = split.pool(np.dstack((uv, y)), 4)
    pilot = split.box(q, 1)
    target = split.sample(split.box(pilot[..., :2], 8), y.shape, 4)
    fine = split.sample(pilot, y.shape, 4)
    peak = cv2.dilate(q[..., 2], np.ones((5, 5), np.uint8))
    peak = split.sample(peak, y.shape, 4)
    sigma = np.maximum(split.sample(np.sqrt(qvar), y.shape, 4), 1e-10)
    smooth = split.smoothstep
    magnitude = lambda values: np.sqrt(np.sum(values * values, axis=-1))
    dark = (1 - smooth(5, 16, fine[..., 2] / sigma)) * (1 - smooth(8, 16, peak / sigma))
    local = split.box(uv, 1)
    stroke = smooth(1, 3, magnitude(local - target) / sigma)
    direction = local / np.maximum(magnitude(local)[..., None], 1e-9)
    agreed = np.maximum(np.sum(direction * fine[..., :2], axis=-1), 0)
    fraction = np.sum((fine[..., :2] - target) * direction, axis=-1)
    fraction /= np.maximum(magnitude(fine[..., :2]), sigma)
    trust = smooth(.8, 1.65, agreed / sigma) * smooth(.025, .18, fraction)
    delta = target - uv
    delta -= trust[..., None] * direction * np.sum(delta * direction, axis=-1)[..., None]
    return split.apply(stock, None, (.96 * dark * (1 - stroke))[..., None] * delta, 1)


def rim_red_gain(current, candidate):
    """Linear display red before clipping or the Grade transfer curve."""
    stock = acescg_to_linear_srgb(current)
    dark = stock.max(axis=-1) <= .0022
    assert dark.any(), "No stock-dark pixels in the fixed ROG inner-rim crop"
    gain = (acescg_to_linear_srgb(candidate)[..., 0] - stock[..., 0])[dark]
    # 0.001 linear is about three code values in the near-black sRGB toe.
    return {"dark_pixels": int(dark.sum()), "max": float(gain.max()),
            "p99": float(np.percentile(gain, 99))}


def main(file):
    meta = json.loads(file.read_text())
    rx, ry, rw, rh = meta["region"]
    sx, sy, sw, sh = meta["sample"]
    core = np.s_[sy-ry:sy-ry+sh, sx-rx:sx-rx+sw]

    def load(name, height, width):
        plane = np.fromfile(file.parent / (name + ".rgba16f"), dtype="<f2").reshape(height, width, 4)
        assert np.isfinite(plane).all() and (plane[..., 3] == 1).all(), name
        return plane[..., :3].astype(np.float32)

    controls = ad.AdaptiveControls(**meta["controls"])
    model = ad.AdaptiveNoiseModel.from_dict(meta["model"])
    source = load("source", rh, rw)
    wave, y, qvar, shift = split.wavelet(source, model, controls, meta["fit"], separate_evenness=True)
    if shift is None:
        shift = np.zeros_like(y)
    fringe, spots = split.colour_deltas(wave, y, qvar, controls, splotches=controls.clean_splotches,
                                       fringes=controls.clean_fringes)
    start = split.apply(wave, fringe, None, 0)
    stock = split.apply(wave, fringe, spots, 1)
    recipes = dict(s=broad_mottle, aw=wide_colour, cn=chroma_nlm)
    variants = meta.get("variants", ["s"])
    mix = np.float32(controls.color_splotches)
    even = np.float32(controls.grain_evenness) * shift[..., None]
    pairs, cpu = {}, {}
    gpu = {key: load(key, sh, sw) for key in ("current", *variants)}
    for key in gpu:
        end = stock if key == "current" else recipes[key](stock, shift, qvar)
        cpu[key] = ((start + mix * (end - start)) + even)[core]
        pairs[key] = difference(gpu[key],cpu[key])
    diffs = {key: difference(gpu["current"],gpu[key]) for key in variants}
    findings = dict(name=meta["name"], id=meta["id"], sample=meta["sample"], parity=pairs,
                    trialDifference=diffs if variants != ["s"] else diffs["s"])
    if meta["id"] == "logo":
        x, y, dx, dy, component = edge_lines("logo")["red_logo"]
        line = x + 2379 - sx, y + 1898 - sy, dx, dy, component
        raw = source[core]
        findings["halo"] = {key: halo_rows(image, raw, line) for key, image in gpu.items()}
        for metric in ("red_at_4px", "width_px_at_0.01"):
            for key in variants:
                assert findings["halo"][key][metric] <= findings["halo"]["current"][metric], findings["halo"]
    if meta["id"] == "earbud-rim":
        gains = {route: rim_red_gain(images["current"], images["cn"])
                 for route, images in (("cpu", cpu), ("gpu", gpu))}
        assert all(g["max"] < .001 and g["p99"] < .0005 for g in gains.values()), gains
        findings["dark_rim_red_gain"] = gains
    print(json.dumps(findings, allow_nan=False))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
