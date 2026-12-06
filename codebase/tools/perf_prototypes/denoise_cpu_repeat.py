"""Reproduce CPU grain repeat drift without changing the app or test guards.

Run from codebase with the project Python:
    python tools/perf_prototypes/denoise_cpu_repeat.py
    python tools/perf_prototypes/denoise_cpu_repeat.py --sony output/test-photos/DSC00636.ARW

Only the optional Micro Grain replay reads a photo. It does not modify it.
"""

import argparse
from collections import Counter
from contextlib import contextmanager
from hashlib import sha256
from itertools import combinations
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from hdr_finisher import denoise_adaptive as adaptive, denoise_grain as grain


def destination(shape, residue):
    size = int(np.prod(shape))
    words = np.empty(size + 7, dtype=np.float32)
    start = (residue - words.ctypes.data) % 32 // 4
    image = words[start:start + size].reshape(shape)
    assert image.ctypes.data % 32 == residue
    return image


@contextmanager
def test_magnitude_destination(residue):
    """Change only where OpenCV writes, for the lifetime of this offline probe."""
    original = cv2.magnitude

    def magnitude(a, b, dst=None):
        result = original(a, b, destination(a.shape, residue))
        if dst is not None:
            dst[...] = result
            return dst
        return result

    cv2.magnitude = magnitude
    try:
        yield
    finally:
        cv2.magnitude = original


def summarize(outputs):
    samples, counts = {}, Counter()
    for image in outputs:
        key = sha256(np.ascontiguousarray(image)).hexdigest()[:16]
        counts[key] += 1
        if key not in samples:
            samples[key] = image.copy()
    pairs = list(combinations(samples.values(), 2))
    return dict(
        outputs=dict(counts),
        distinct=len(samples),
        max_changed=max((int(np.count_nonzero(a.view(np.uint32) != b.view(np.uint32)))
                         for a, b in pairs), default=0),
        max_abs=max((float(np.max(np.abs(a - b))) for a, b in pairs), default=0.),
    )


def magnitude_replay(repeats, threads):
    rng = np.random.default_rng(658)
    shape = (105, 114)
    a, b = (rng.normal(size=shape).astype(np.float32) for _ in range(2))
    targets = [destination(shape, residue) for residue in (0, 16)]
    old_ipp = cv2.ipp.useIPP()
    try:
        for count in (1, threads):
            cv2.setNumThreads(count)
            for ipp in (True, False):
                cv2.ipp.setUseIPP(ipp)
                print("Magnitude, threads", count, "IPP", cv2.ipp.useIPP(),
                      summarize(cv2.magnitude(a, b, targets[i % 2]) for i in range(repeats)), flush=True)
    finally:
        cv2.ipp.setUseIPP(old_ipp)


def render_replay(label, render, repeats, threads):
    for count in (1, threads):
        cv2.setNumThreads(count)
        print(label, "threads", count, "unmodified", summarize(render() for _ in range(repeats)), flush=True)
        with test_magnitude_destination(0):
            print(label, "threads", count, "fixed destination",
                  summarize(render() for _ in range(repeats)), flush=True)

    def controlled():
        for i in range(repeats):
            with test_magnitude_destination(16 * (i % 2)):
                yield render()

    print(label, "only destination residue alternates", summarize(controlled()), flush=True)


def clean_renderer():
    h, w = 419, 454
    rgb = np.random.default_rng(157).normal(.013, .009, (h, w, 3)).astype(np.float32)
    rgb[100:141, 144:191] += (.13, .16, .08)
    rgb[151:165, 182:192] += (.015, -.004, -.014)
    rgb[250:310, 123:260, 2] -= .01
    model = adaptive.AdaptiveNoiseModel(.0003, .00008, 0, ((1., .6, .36, .21, .12),) * 3)
    controls = adaptive.AdaptiveControls(method="clean_grain", splotch_size="small",
        protect_color_edges=False, clean_fringes=True, grain_evenness=0, color_splotches=.83)
    render = grain._grain_tile_renderer(rgb, model, controls, serial=True)
    return lambda: render((0, 0))


def micro_replay(photo, repeats, threads):
    from hdr_finisher.denoise_micro_grain import MicroGrainControls, MicroGrainSource
    from hdr_finisher.models import RawImportSettings

    source = MicroGrainSource(photo, RawImportSettings())
    if source.shape != (5784, 8660):
        raise ValueError("The two replay rectangles are for the curated 50 MP Sony DSC00636.ARW.")
    controls = MicroGrainControls(.85, .85, .35)
    for y in (2048, 2560):
        rect = (8448, y, 8660, y + 512)
        render_replay(f"Micro Grain {rect}", lambda: source.render_core(controls, rect), repeats, threads)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repeats", type=int, default=20)
    parser.add_argument("--sony", type=Path)
    args = parser.parse_args()
    if args.repeats < 2:
        parser.error("--repeats must be at least 2")
    threads = cv2.getNumThreads()
    try:
        magnitude_replay(args.repeats, threads)
        render_replay("Clean Grain", clean_renderer(), args.repeats, threads)
        if args.sony is not None:
            micro_replay(args.sony.resolve(strict=True), args.repeats, threads)
    finally:
        cv2.setNumThreads(threads)


if __name__ == "__main__":
    main()
