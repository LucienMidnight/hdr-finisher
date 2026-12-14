from __future__ import annotations

import ctypes
from functools import lru_cache
import os
import sys

import numpy as np

from .config import BIN_DIR
from .cpu_budget import logical_cpus
from .delivery_frames import empty_source_array, mapped_source_array
from .import_bands import parallel_import_enabled, run_bands


@lru_cache(maxsize=1)
def _library():
    suffix = ".dll" if os.name == "nt" else ".dylib" if sys.platform == "darwin" else ".so"
    path = BIN_DIR / ("signed_ahd" + suffix)
    library = ctypes.CDLL(str(path))
    floats = np.ctypeslib.ndpointer(dtype=np.float32, flags="C_CONTIGUOUS")
    integers = np.ctypeslib.ndpointer(dtype=np.int32, flags="C_CONTIGUOUS")
    library.signed_ahd.argtypes = [floats, ctypes.c_int, ctypes.c_int, integers, floats, floats]
    library.signed_ahd.restype = ctypes.c_int
    return library


def demosaic(sensor, pattern, black, matrix, *, rows=256, half_size=False, cancelled=None):
    source = np.asarray(sensor)
    cfa = np.ascontiguousarray(pattern, dtype=np.int32)
    levels = np.asarray(black, dtype=np.float32)
    transform = np.ascontiguousarray(matrix, dtype=np.float32)
    if source.ndim != 2 or min(source.shape) < 2 or source.dtype != np.uint16:
        raise ValueError("Signed RAW development needs an unpacked uint16 Bayer mosaic")
    if cfa.shape != (2, 2) or sorted(cfa.ravel()) != [0, 1, 1, 2]:
        raise ValueError("Signed AHD requires an RGB Bayer pattern")
    if levels.shape != (2, 2) or not np.isfinite(levels).all() or np.any(levels < 0) or np.any(levels > 65535):
        raise ValueError("Invalid per-phase RAW black levels")
    if transform.shape != (3, 3) or not np.isfinite(transform).all():
        raise ValueError("Invalid camera-to-Lab matrix")
    if rows < 16 or rows % 2:
        raise ValueError("Signed AHD strip height must be even and at least 16")
    height, width = source.shape
    step = 2 if half_size else 1
    result = empty_source_array(((height + step - 1) // step, (width + step - 1) // step, 3))
    library = _library()
    halo = 8

    def region(top, bottom, left, right):
        if cancelled is not None and cancelled():
            raise InterruptedError("RAW development cancelled")
        first, last = max(0, top - halo), min(height, bottom + halo)
        start, stop = max(0, left - halo), min(width, right + halo)
        strip = source[first:last, start:stop].astype(np.float32, order="C")
        for phase_row in range(2):
            for phase_column in range(2):
                strip[phase_row::2, phase_column::2] -= levels[phase_row, phase_column]
        output = np.empty((*strip.shape, 3), dtype=np.float32)
        status = library.signed_ahd(strip, *strip.shape, cfa, transform, output)
        if status:
            raise MemoryError(f"Signed AHD strip failed ({status})")
        result[top // step:(bottom + step - 1) // step, left // step:(right + step - 1) // step] = (
            output[top - first:bottom - first:step, left - start:right - start:step])

    workers = 1
    if parallel_import_enabled():
        # Keep all active inputs, native scratch and outputs within one
        # original strip, including the halo on all four sides. AHD reads
        # five neighbours. Even origins preserve Bayer and half-size phase.
        scratch_rows = rows + 2 * halo
        workers = min(logical_cpus(), max(1, scratch_rows // (16 + 2 * halo)))
        tile = 256
        if workers > 1 and width > tile and workers * (tile + 2 * halo)**2 <= scratch_rows * width:
            # Pull work as cores become free. Only the disjoint interiors
            # reach the result. Join every worker even on cancellation.
            from threading import Event, Lock
            pending = iter((y, x) for y in range(0, height, tile) for x in range(0, width, tile))
            lock, stop = Lock(), Event()
            failures = []

            def worker(_):
                try:
                    while not stop.is_set():
                        with lock:
                            item = next(pending, None)
                        if item is None:
                            break
                        y, x = item
                        region(y, min(y + tile, height), x, min(x + tile, width))
                except BaseException as error:
                    stop.set()
                    with lock:
                        failures.append(error)

            # Futures must not own exceptions whose traceback reaches the
            # worker and its arrays. Keep the error only until all tiles stop.
            for _ in run_bands(worker, range(workers)):
                pass
            if failures:
                # A pool thread can still reference the completed callable
                # after it marks its future done. Drop the captured arrays.
                del result, source
                try:
                    raise failures[0]
                finally:
                    failures.clear()
            return result
        rows = ((scratch_rows // workers - 2 * halo) // 2) * 2

    def band(top):
        region(top, min(height, top + rows), 0, width)

    starts = range(0, height, rows)
    for offset in range(0, len(starts), workers):
        for _ in run_bands(band, starts[offset:offset + workers]):
            pass
    return result


def orient(image, flip):
    if flip == 3:
        image = image[::-1, ::-1]
    elif flip == 5:
        image = np.rot90(image, 1)
    elif flip == 6:
        image = np.rot90(image, -1)
    if not image.flags.c_contiguous:
        output = mapped_source_array(image.shape, image.dtype)
        if output is not None:
            np.copyto(output, image)
            return output
    return np.ascontiguousarray(image)
