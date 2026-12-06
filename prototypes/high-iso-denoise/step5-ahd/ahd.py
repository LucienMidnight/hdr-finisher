"""Build temporary AHD controls from the exact local backend source."""

import ctypes
from pathlib import Path
from statistics import median
import subprocess
import sys
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np


HERE = Path(__file__).resolve().parent
BACKEND = HERE.parents[2] / "codebase/backend"
sys.path.insert(0, str(BACKEND))
from hdr_finisher import raw_import, raw_pixel_cleanup, signed_raw
from hdr_finisher.models import RawImportSettings

STOCK, NOVOTE, CONFIDENCE = "ahd-stock", "ahd-novote", "ahd-confidence"
MODES = (STOCK, NOVOTE, CONFIDENCE)
STOCK_VOTE = ("totals[0] == totals[1] ? floorf((first + second) / 2) : "
              "(totals[0] > totals[1] ? first : second)")
NO_VOTE = "floorf((first + second) / 2)"


def substitute(source, before, after):
    if source.count(before) != 1:
        raise ValueError(f"Signed AHD source drifted at {before!r}")
    return source.replace(before, after)


def confidence_source(stock):
    source = substitute(stock, "API int signed_ahd(",
                        (HERE / "confidence.h").read_text(encoding="utf-8") + "\nAPI int signed_ahd(")
    source = substitute(source, "float *output) {", "float *output, const float *noise) {")
    source = substitute(source, "    if (!values ||",
                        "    float *weights = calloc(count, sizeof(float));\n    if (!weights || !values ||")
    source = substitute(source, "        return 1;", "        free(weights);\n        return 1;")
    source = substitute(source, "    int offsets[4]", """    for (int row = 2; row < height - 2; row++) {
        int first_green = phase(cfa, row, 2) == 1 ? 2 : 3;
        for (int column = first_green; column < width - 2; column += 2) {
            size_t i = (size_t)row * width + column;
            weights[i] = green_weight(values, i, width, noise + 2 * ((row & 1)*2 + (column & 1)));
        }
    }
    int offsets[4]""")
    source = substitute(source, """                for (int channel = 0; channel < 3; channel++) {
                    float first = rgb""",
                        """                float keep = vote_weight(weights, index, width, phase(cfa, row, column));
                for (int channel = 0; channel < 3; channel++) {
                    float first = rgb""")
    source = substitute(source, "                    output[index * 3 + channel] = value;",
                        """                    float average = floorf((first + second) / 2);
                    output[index * 3 + channel] = keep == 1.0f ? value : average + keep * (value - average);""")
    return substitute(source, "    return 0;", "    free(weights);\n    return 0;")


def build(directory):
    stock = (BACKEND / "hdr_finisher/signed_ahd.c").read_text(encoding="utf-8")
    sources = dict(zip(MODES, (stock, substitute(stock, STOCK_VOTE, NO_VOTE), confidence_source(stock)), strict=True))
    libraries = {}
    for mode, source in sources.items():
        path, lib = directory / (mode + ".c"), directory / (mode + ".so")
        path.write_text(source, encoding="utf-8")
        # Match tools/build_signed_ahd.py. Fused multiply-add in Lab can
        # cross a quantisation boundary and alter even the stock hard vote.
        subprocess.run(["cc", "-O3", "-std=c11", "-ffp-contract=off", "-shared", "-fPIC",
                        str(path), "-o", str(lib), "-lm"], check=True)
        library = ctypes.CDLL(str(lib))
        args = signed_raw._library().signed_ahd.argtypes
        library.signed_ahd.argtypes = [*args, args[0]] if mode == CONFIDENCE else args
        library.signed_ahd.restype = ctypes.c_int
        libraries[mode] = library.signed_ahd
    return libraries


def prepare(raw):
    """Shared app Bayer cleanup and highlight preparation, once per photo."""
    if raw.sizes.flip:
        raise ValueError("Step 5 coordinates are for unrotated Bayer photos")
    meta = raw_import._camera_linear_metadata_from_libraw(raw)
    model = raw_pixel_cleanup.configuration(raw.raw_image_visible, meta)
    if not model:
        raise ValueError("No per-phase RAW shot/read measurement for the confidence vote")
    noise = np.asarray([[m["a"] * span, m["b"] * span**2]
                        for m, span in zip(model["noise"], model["spans"], strict=True)], dtype=np.float32)
    settings = RawImportSettings.model_validate({"lens": {"mode": "off"}})
    # Use precisely the same normalized fit as the usual cleanup, without
    # measuring it twice. Keep it frozen for every demosaic and denoise fit.
    with patch.object(raw_pixel_cleanup, "configuration", return_value=model):
        cleanup = raw_pixel_cleanup.apply_raw(raw, meta, settings)
    highlights = raw_import._apply_raw_highlight_reconstruction(raw, meta, settings)
    return meta, noise, {"shot_read_in_raw_counts": noise.tolist(), "raw_cleanup": cleanup,
                         "reconstructed_photosites": highlights.get("reconstructed_photosites_per_rgb")}


def bind(fn, noise=None):
    if noise is None:
        return fn

    def call(*args):
        return fn(*args, noise)

    return call


def develop(raw, rawpy, meta, fn=None):
    if fn is None:
        camera = raw_import._develop_libraw_camera_rgb(raw, rawpy)
    else:
        # Reuse the 256-row app strips and eight-row halo. Do not allocate
        # another full-frame buffer or edit the working backend library.
        with patch.object(signed_raw, "_library", return_value=SimpleNamespace(signed_ahd=fn)):
            camera = raw_import._develop_libraw_camera_rgb(raw, rawpy)
    normal = raw_import._normalize_camera_rgb_float32(camera, meta)
    return raw_import._camera_rgb_to_acescg_float32(normal, meta)


def benchmark(raw, meta, funcs, y, timed):
    """Interleaved native demosaic timings, same compiler and equivalent strip."""
    sensor = raw.raw_image_visible
    top = min(len(sensor) - 272, max(0, (y - 136) // 2 * 2))
    source = sensor[top:top + 272].astype(np.float32)
    pattern = meta.raw_pattern
    black = meta.raw_black_level[pattern]
    for iy in range(2):
        for ix in range(2):
            source[iy::2, ix::2] -= black[iy, ix]
    cfa = np.ascontiguousarray(meta.raw_channel_to_rgb[pattern], dtype=np.int32)
    lab = raw_import._ahd_lab_matrix(raw)
    output = np.empty((*source.shape, 3), dtype=np.float32)
    rows = {mode: [] for mode in MODES}
    for trial in range(7):
        for mode in MODES[trial % 3:] + MODES[:trial % 3]:
            duration = timed(funcs[mode], source, *source.shape, cfa, lab, output)
            if duration[0] != 0:
                raise RuntimeError(f"Benchmark AHD failed for {mode}")
            if trial:
                rows[mode].append(duration[1])
    pixels = 256 * source.shape[1]
    standard = median(rows[STOCK])
    return {"machine": "MacBook Neo", "seconds_per_strip": rows, "strip_core_pixels": pixels,
            "added_seconds_by_mp": {mode: {str(mp): (median(rows[mode]) - standard) * (mp * 1e6 / pixels)
                                           for mp in (18, 42)} for mode in MODES}}
