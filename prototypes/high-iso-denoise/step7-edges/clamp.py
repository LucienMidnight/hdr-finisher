"""Temporary native signed AHD with step-weighted red/blue interpolation."""

import ctypes
from pathlib import Path
from statistics import median
import subprocess

from edges import np, step5

ahd = step5.ahd


def source_with_clamp(stock):
    substitute = ahd.substitute
    helper = Path(__file__).with_name("rb_clamp.h").read_text(encoding="utf-8")
    source = substitute(stock, "API int signed_ahd(", helper + "\nAPI int signed_ahd(")
    source = substitute(source, "float *output) {", "float *output, const float *fit) {")
    source = substitute(source, "        float *plane = green + direction * count;",
                        """        float *plane = green + direction * count;
        const int horizontal_sites[] = {-1, 1};
        const int vertical_sites[] = {-width, width};
        const int diagonal_sites[] = {-width - 1, -width + 1, width - 1, width + 1};""")
    for direction, stride in (("horizontal", "1"), ("vertical", "width")):
        assignment = (f"pixel[{direction}] = transport(values[index] + floorf((values[index - {stride}]"
                      f" + values[index + {stride}] - plane[index - {stride}] - plane[index + {stride}]) / 2));")
        value = assignment.removeprefix(f"pixel[{direction}] = transport(").removesuffix(");")
        source = substitute(source, assignment,
                            f"pixel[{direction}] = transport(rb_clamp({value}, values[index],"
                            f" values + index, plane + index, {direction}_sites, 2, fit, {direction}, 1, width));")
    return substitute(source, "pixel[2 - channel] = transport(plane[index] + floorf((difference + 1) / 4));",
                      """pixel[2 - channel] = transport(rb_clamp(
                        plane[index] + floorf((difference + 1) / 4), plane[index],
                        values + index, plane + index, diagonal_sites, 4, fit, 2 - channel, channel, width));""")


def build(directory):
    stock = (ahd.BACKEND / "hdr_finisher/signed_ahd.c").read_text(encoding="utf-8")
    libraries = {}
    args = ahd.signed_raw._library().signed_ahd.argtypes
    for name, source in (("stock", stock), ("clamp", source_with_clamp(stock))):
        path, lib = directory / f"{name}.c", directory / f"{name}.so"
        path.write_text(source, encoding="utf-8")
        subprocess.run(["cc", "-O3", "-std=c11", "-ffp-contract=off", "-shared", "-fPIC",
                        str(path), "-o", str(lib), "-lm"], check=True)
        fn = ctypes.CDLL(str(lib)).signed_ahd
        fn.argtypes = [*args, args[0]] if name == "clamp" else args
        fn.restype = ctypes.c_int
        libraries[name] = fn
    return libraries


def fit_by_colour(meta, noise):
    cfa = meta.raw_channel_to_rgb[meta.raw_pattern].ravel()
    by_channel = np.stack([noise[cfa == channel].mean(axis=0) for channel in range(3)])
    inverse_span = (1 / (meta.white_level - meta.black_level)).astype(np.float32)
    return np.concatenate((by_channel.ravel(), inverse_span))


def benchmark(raw, meta, functions, y, timed):
    sensor = raw.raw_image_visible
    top = min(len(sensor) - 272, max(0, (y - 136) // 2 * 2))
    source = sensor[top:top + 272].astype(np.float32)
    pattern = meta.raw_pattern
    black = meta.raw_black_level[pattern]
    for iy in range(2):
        for ix in range(2):
            source[iy::2, ix::2] -= black[iy, ix]
    cfa = np.ascontiguousarray(meta.raw_channel_to_rgb[pattern], dtype=np.int32)
    lab = ahd.raw_import._ahd_lab_matrix(raw)
    output = np.empty((*source.shape, 3), dtype=np.float32)
    names = tuple(functions)
    rows = {name: [] for name in names}
    for trial in range(7):
        for name in names if trial % 2 == 0 else names[::-1]:
            status, time = timed(functions[name], source, *source.shape, cfa, lab, output)
            if status:
                raise RuntimeError(f"Benchmark AHD failed for {name}")
            if trial:
                rows[name].append(time)
    pixels = 256 * source.shape[1]
    deltas = np.asarray(rows["clamp"]) - rows["stock"]
    return {"machine": "MacBook Neo", "seconds_per_strip": rows, "strip_core_pixels": pixels,
            "median_added_pct": 100 * median(deltas) / median(rows["stock"]),
            "added_seconds_by_mp": {str(mp): median(deltas) * mp * 1e6 / pixels for mp in (18, 42)}}
