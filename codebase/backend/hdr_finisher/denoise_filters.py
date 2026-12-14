"""Optional loops with the same ordered float32 arithmetic as NumPy."""

import ctypes
from functools import lru_cache
import os
import sys

import numpy as np

from .config import BIN_DIR

@lru_cache(maxsize=1)
def library():
    suffix = ".dll" if os.name == "nt" else ".dylib" if sys.platform == "darwin" else ".so"
    try:
        native = ctypes.CDLL(str(BIN_DIR / ("denoise_filters" + suffix)))
        floats = np.ctypeslib.ndpointer(dtype=np.float32, flags=("C_CONTIGUOUS", "ALIGNED"))
        for function, dimensions in ((native.atrous, 8), (native.box7, 3)):
            function.argtypes = [floats] * 3 + [ctypes.c_int] * dimensions
            function.restype = None
    except (OSError, AttributeError):
        return None
    # A worktree can still have the older optional binary until setup runs.
    try:
        for function, arrays, dimensions in (
            (native.colour_pair, 10, 3), (native.colour_deltas, 7, 1),
            (native.colour_repair, 12, 1), (native.colour_guides, 11, 1),
        ):
            function.argtypes = [floats] * arrays + [ctypes.c_int] * dimensions
            function.restype = None
        # The first two arguments are aligned views into the padded tap field.
        function = native.colour_pair
        function.argtypes = [np.ctypeslib.ndpointer(dtype=np.float32, flags="ALIGNED")] * 2 + function.argtypes[2:]
        if hasattr(native, "colour_guides_relative"):
            native.colour_guides_relative.argtypes = native.colour_guides.argtypes + [ctypes.c_float]
            native.colour_guides_relative.restype = None
    except AttributeError:
        pass
    if hasattr(native, "clean_grain_sample") and hasattr(native, "clean_grain_lift"):
        native.clean_grain_sample.argtypes = [floats] * 2 + [ctypes.c_int] * 6
        native.clean_grain_sample.restype = None
        native.clean_grain_lift.argtypes = [floats] * 7 + [ctypes.c_int] * 5
        native.clean_grain_lift.restype = None
    if hasattr(native, "deep_clean_ahd"):
        cfa = np.ctypeslib.ndpointer(dtype=np.int32, flags=("C_CONTIGUOUS", "ALIGNED"))
        native.deep_clean_ahd.argtypes = [floats, ctypes.c_int, ctypes.c_int, cfa, floats, floats, floats]
        native.deep_clean_ahd.restype = ctypes.c_int
    if hasattr(native, "deep_clean_search_row_planes"):
        native.deep_clean_search_row_planes.argtypes = [floats] * 5 + [ctypes.c_int] * 9 + [ctypes.c_float, floats, floats]
        native.deep_clean_search_row_planes.restype = None
    if hasattr(native, "deep_clean_lens_remap"):
        native.deep_clean_lens_remap.argtypes = [floats] * 3 + [ctypes.c_int] * 6 + [ctypes.c_float]
        native.deep_clean_lens_remap.restype = ctypes.c_int
    return native


def supports(values):
    return (values.dtype == np.float32 and values.ndim in (2, 3)
            and values.size > 0 and values.size <= np.iinfo(np.int32).max // 2)


def apply(function, values, *args):
    source = np.require(values, requirements=("C", "A"))
    vertical, output = np.empty_like(source), np.empty_like(source)
    height, width, *channels = source.shape
    function(source, vertical, output, height, width, channels[0] if channels else 1, *args)
    return output


def grain_resample(values, shape, scale, guides=()):
    """Return None for older helpers or layouts outside the native tile contract."""
    native = library()
    if not (hasattr(native, "clean_grain_sample") and hasattr(native, "clean_grain_lift")):
        return None
    if not supports(values) or scale not in (2, 4, 8):
        return None
    channels = 1 if values.ndim == 2 else values.shape[2]
    height, width = shape
    if (channels > 3 or height <= 0 or width <= 0
            or int(height) * int(width) * channels > np.iinfo(np.int32).max):
        return None
    coarse = values.shape[:2]
    if guides:
        layouts = (shape, shape + (2,), coarse, coarse + (2,), coarse)
        if (channels != 2 or len(guides) != len(layouts)
                or any(a.shape != layout or not supports(a) for a, layout in zip(guides, layouts))):
            return None
    source = np.require(values, requirements=("C", "A"))
    output = np.empty(shape + values.shape[2:], np.float32)
    if guides:
        arrays = [np.require(a, requirements=("C", "A")) for a in guides]
        native.clean_grain_lift(source, output, *arrays, height, width, *coarse, scale)
    else:
        native.clean_grain_sample(source, output, height, width, *coarse, scale, channels)
    return output
