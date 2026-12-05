"""Build/load the optional tiny CPU kernels with the repo's research toolchain."""
from contextlib import contextmanager
import ctypes
from ctypes import CDLL, c_int, c_void_p, wintypes
import os
from pathlib import Path

from inputs import rd, scratch
from tools.denoise_eval.candidates.native_build import build_shared

np = rd.np
LIB = None


@contextmanager
def enabled(active=True):
    global LIB
    if not active:
        yield
        return
    with scratch() as folder:
        binary = folder / ("cleanup.dll" if os.name == "nt" else "cleanup.so")
        build_shared(Path(__file__).with_name("kernels.c"), binary)
        library = CDLL(str(binary))
        for name, ints, arrays in (("speck_strength", 2, 7), ("weights", 5, 8), ("lift", 3, 5)):
            function = getattr(library, name)
            function.argtypes = [c_int]*ints + [c_void_p]*arrays
            function.restype = None
        LIB = library
        try:
            yield
        finally:
            LIB = None
            if os.name == "nt":
                unload = ctypes.WinDLL("kernel32", use_last_error=True).FreeLibrary
                unload.argtypes = [wintypes.HMODULE]
                unload.restype = wintypes.BOOL
                if not unload(library._handle):
                    raise OSError("Could not unload the temporary cleanup library")


def address(*arrays):
    return [a.ctypes.data for a in arrays]


def specks(c, target, peak, y, light, gy, strength):
    c, target, peak, y, light, gy = map(np.ascontiguousarray, (c, target, peak, y, light, gy))
    LIB.speck_strength(*y.shape, *address(c, target, peak, y, light, gy, strength))


def weights(coords, plan, scale, offset):
    y, _, _, c = coords
    sy, sl, sg, sc = plan[:4]
    guide = np.dstack((sy, .09 * sl + 2.5 * sg + 1e-7, sc))
    axes = [(np.arange(n, dtype=np.float32) + p + .5) / scale - .5
            for n, p in zip(y.shape, offset)]
    floors = [np.floor(a) for a in axes]
    fractions = [a - lo for a, lo in zip(axes, floors)]
    indices = [np.clip(lo[:, None].astype(np.int32) + np.arange(2, dtype=np.int32), 0, n-1)
               for lo, n in zip(floors, sy.shape)]
    if y.strides[1] != 4 or c.strides[1:] != (8, 4):
        y, c = map(np.ascontiguousarray, (y, c))
    out = np.empty(y.shape + (5,), dtype=np.float32)
    LIB.weights(*y.shape, y.strides[0]//4, c.strides[0]//4, sy.shape[1],
                *address(y, c, guide, *indices, *fractions, out))
    return (*indices, out)


def band(band_, prepared):
    h, w = prepared[-1].shape[:2]
    out = np.empty((h, w, 2), dtype=np.float32)
    LIB.lift(h, w, band_.shape[1], *address(np.ascontiguousarray(band_), *prepared, out))
    return out
