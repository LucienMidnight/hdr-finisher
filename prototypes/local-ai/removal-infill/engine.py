"""Source-space CPU candidates, all sharing the very same feathered coverage."""
from contextlib import contextmanager
import os
from pathlib import Path
import sys
from threading import Event, Thread
from time import perf_counter, process_time
from unittest.mock import patch

from source import HERE, CODEBASE, encode, decode, acescg_to_linear_srgb, linear_srgb_to_acescg, INVERSE_PROXY_COLOR
from fetch_model import FILENAME, digest_file, verified
import cv2
import numpy as np

# Standalone reuse of both read-only project environments. An isolated venv
# containing requirements.txt also works without these optional paths.
for path in (HERE.parent / ".venv/Lib/site-packages", *HERE.parent.glob(".venv/lib/python*/site-packages")):
    if path.is_dir():
        sys.path.append(str(path))
from hdr_finisher.retouch import (CpuInpaint, InpaintSettings, RepairInput, NativeRepairInput,
                                  _box_sum, MAX_TARGET_PATCHES)
from hdr_finisher.retouch_recipe import InpaintRecipe, RepairPoint
from hdr_finisher import retouch_transfer

WIDTH = 512
TOE = .04
Y709 = np.array([.2126, .7152, .0722], dtype=np.float32)
METHODS = ("clone", "heal", "inpaint", "telea", "ns", "lama")


class Refusal(ValueError):
    pass


def exact(left, right):
    return (left.shape == right.shape and left.dtype == right.dtype
            and np.array_equal(np.ascontiguousarray(left).view("uint8"),
                               np.ascontiguousarray(right).view("uint8")))


def composite(original, filled, alpha):
    result = original.copy()
    take = alpha > 0
    a = alpha[take, None].astype(np.float64)
    result[take] = original[take] * (1-a) + filled[take] * a
    if not np.isfinite(result[take]).all():
        raise ValueError("invalid patch values")
    return result


def paste_native(original, patch_obj, alpha):
    result = original.copy()
    x, y = patch_obj.origin
    h, w = patch_obj.pixels.shape[:2]
    result[y:y+h, x:x+w] = patch_obj.pixels
    # Do not silently repair a candidate changing zero-alpha pixels.
    if not exact(result[alpha == 0], original[alpha == 0]):
        raise AssertionError("native candidate changed zero-coverage samples")
    return result


def preflight(image, gain):
    rgb = acescg_to_linear_srgb(image) * np.float32(gain)
    lo, hi = float(rgb.min()), float(rgb.max())
    if not np.isfinite(rgb).all():
        raise Refusal("non-finite source")
    if hi > 1:
        raise Refusal(f"SDR headroom exceeded in padded window (linear RGB max {hi:.5f})")
    if lo < -TOE:
        raise Refusal(f"signed shadow/out-of-gamut floor exceeded (linear RGB min {lo:.5f})")
    return rgb


def lama_session(model_dir, threads):
    import onnxruntime as ort
    path = model_dir / FILENAME
    if not verified(path):
        raise ValueError("Big LaMa graph does not match the pinned file")
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = threads
    opts.inter_op_num_threads = 1
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


def geometric_donor(image, mask, delta):
    dx, dy = delta
    h, w = mask.shape
    cy, cx = np.ogrid[:h, :w]
    sx, sy = cx + dx, cy + dy
    valid = (sx >= 2) & (sx < w-2) & (sy >= 2) & (sy < h-2)
    sx, sy = sx.clip(0, w-1), sy.clip(0, h-1)
    exclusion = cv2.dilate(mask.astype("uint8"), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9,9))) > 0
    safe = ~exclusion[sy, sx] & valid
    detail = image - cv2.GaussianBlur(image, (5, 5), 1)
    return np.where(safe[..., None], detail[sy, sx], 0), safe


def lama(image, alpha, gain, delta, session):
    rgb = preflight(image, gain)
    h, w = alpha.shape
    mask = alpha > 0
    # Remove even the low-alpha edge from model conditioning. The mask has
    # nearest/any semantics, preventing missed hints from leaking into the graph.
    preview = encode((rgb + TOE) / (1+TOE))
    if (h, w) != (WIDTH, WIDTH):
        # Area averaging on the binary mask preserves any nonzero covered area.
        binary = cv2.resize(mask.astype("float32"), (WIDTH, WIDTH),
                            interpolation=cv2.INTER_AREA) > 0
        # Zero dirty input before downsampling and renormalize known samples.
        valid = cv2.resize((~mask).astype("float32"), (WIDTH, WIDTH), interpolation=cv2.INTER_AREA)
        preview = cv2.resize(preview * (~mask)[..., None], (WIDTH, WIDTH),
                             interpolation=cv2.INTER_AREA) / np.maximum(valid[..., None], 1e-6)
    else:
        binary = mask
    preview[binary] = 0
    values = session.run(["inpainted"], {
        "rgb": np.ascontiguousarray(preview.transpose(2, 0, 1)[None]),
        "mask": binary[None, None].astype("float32"),
    })[0]
    if values.shape != (1, 3, WIDTH, WIDTH) or not np.isfinite(values).all():
        raise Refusal("model returned an invalid image")
    filled = values[0].transpose(1, 2, 0)
    if filled.min() < 0 or filled.max() > 1:
        raise Refusal("model returned samples outside its display range")
    if (h, w) != (WIDTH, WIDTH):
        filled = cv2.resize(filled, (w, h), interpolation=cv2.INTER_LINEAR)
    restored = decode(filled) * (1+TOE) - TOE
    # Use the nearest clean boundary's smoothed luminance as a modest nudge;
    # never copy the dirty pixels or force flat mean matching across two planes.
    distance, labels = cv2.distanceTransformWithLabels(mask.astype("uint8"), cv2.DIST_L2, 5,
                                                       labelType=cv2.DIST_LABEL_PIXEL)
    known = (~mask).astype("float32")
    smooth = lambda z: cv2.GaussianBlur(z, (9, 9), 2)
    ys = np.maximum(smooth((rgb @ Y709) * known) / np.maximum(smooth(known), 1e-6), .006)
    yp = np.maximum(smooth((restored @ Y709) * mask) / np.maximum(smooth(1-known), 1e-6), .006)
    edges = np.zeros(int(labels.max()) + 1, dtype="float32")
    edges[labels[~mask]] = ys[~mask]
    correction = np.clip(np.log2(np.maximum(edges[labels], .006) / yp), -.2, .2) * np.exp(-distance / 12)
    restored *= np.exp2(correction).astype("float32")[..., None]
    detail, safe = geometric_donor(rgb, mask, delta)
    mix = (.22 * np.clip(distance/8, 0, 1)).astype("float32")
    restored += mix[..., None] * np.clip(detail, -.015, .015)
    result = composite(image, ((restored / gain) @ INVERSE_PROXY_COLOR).astype("float32"), alpha)
    if not np.isfinite(result).all():
        raise Refusal("final scene-linear patch was not finite")
    return result, {"donor_detail_safe_fraction": float(safe[mask].mean())}


def compare(method, image, alpha, delta, gain, session=None, app_spot=False):
    h, w = alpha.shape
    defect = alpha > 0
    if method == "lama":
        return lama(image, alpha, gain, delta, session)
    if method == "inpaint":
        settings = InpaintSettings()
        crop = (slice(None), slice(None))
        origin = (0, 0)
        if app_spot:
            # Saved DSC04375 sample's app-sized 96 px search window.
            x, y = w//2-48, h//2-48
            crop = np.s_[y:y+96, x:x+96]
            origin = (x, y)
            if defect.sum() != defect[crop].sum():
                raise ValueError("saved spot exceeds original app search window")
        region = alpha[crop]
        native = (max(region.shape) > 256 or np.count_nonzero(region) > 4096
                  or np.count_nonzero(_box_sum(region > 0, settings.patch_radius)) > MAX_TARGET_PATCHES)
        kind = NativeRepairInput if native else RepairInput
        fix = CpuInpaint().solve(kind(image[crop], region, origin), settings)
        return paste_native(image, fix, alpha), {}
    if method in ("clone", "heal"):
        dx, dy = delta
        x, y = w//2, h//2
        recipe = InpaintRecipe(mode=method, source_size=(w, h), search_rect=(0, 0, w, h),
                               points=(RepairPoint(x=x/w, y=y/h),),
                               source_point=RepairPoint(x=(x+dx)/w, y=(y+dy)/h), radius_px=1.)
        yy, xx = np.nonzero(defect)
        sy, sx = yy+dy, xx+dx
        if ((sy < 0) | (sx < 0) | (sy >= h) | (sx >= w)).any() or defect[sy, sx].any():
            raise Refusal("fixed donor crosses source edge or intersects target")
        # Only substitute the brush rasterizer. Solve, sampling, blending
        # and patch results are the app's read-only CPU implementations.
        with patch.object(retouch_transfer, "stroke_mask", return_value=alpha):
            fix, _ = retouch_transfer.transfer_repair(recipe, image)
        return paste_native(image, fix, alpha), {}
    if method not in ("telea", "ns"):
        raise ValueError(method)
    mode = cv2.INPAINT_TELEA if method == "telea" else cv2.INPAINT_NS
    mask8 = defect.astype("uint8") * 255
    known = image[~defect]
    lo = known.min(axis=0)
    span = np.maximum(np.ptp(known, axis=0), 1e-6)
    scaled = (image - lo) * (255 / span)
    filled = np.stack([cv2.inpaint(np.ascontiguousarray(scaled[..., i]), mask8, 3, mode)
                       for i in range(3)], axis=-1)
    return composite(image, filled * (span / 255) + lo, alpha), {}


def memory():
    """(Current, process-lifetime peak) resident bytes, where available."""
    if os.name == "nt":
        import ctypes as c
        from ctypes import wintypes as w
        class Counters(c.Structure):
            _fields_ = [("cb", w.DWORD), ("faults", w.DWORD)] + [
                (name, c.c_size_t) for name in ("peak", "rss", "ppp", "pp", "pnp", "np", "pf", "ppf")]
        counters = Counters()
        counters.cb = c.sizeof(counters)
        current = c.windll.kernel32.GetCurrentProcess
        current.restype = w.HANDLE
        info = c.windll.psapi.GetProcessMemoryInfo
        info.argtypes = (w.HANDLE, c.POINTER(Counters), w.DWORD)
        if not info(current(), c.byref(counters), counters.cb):
            raise OSError("GetProcessMemoryInfo")
        return counters.rss, counters.peak
    import resource
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    if sys.platform == "darwin":
        return peak, peak
    rss = int(Path("/proc/self/statm").read_text().split()[1]) * os.sysconf("SC_PAGE_SIZE")
    return rss, peak * 1024


@contextmanager
def measure():
    stats = {}
    done = Event()
    initial, _ = memory()
    peaks = [initial]
    def sample():
        while not done.wait(.01):
            peaks.append(memory()[0])
    watcher = Thread(target=sample, daemon=True)
    watcher.start()
    start, cpu = perf_counter(), process_time()
    try:
        yield stats
    finally:
        wall, cpu = perf_counter() - start, process_time() - cpu
        done.set()
        watcher.join()
        rss, lifetime = memory()
        peak = max(rss, *peaks)
        stats.update(wall_seconds=round(wall, 4), process_cpu_seconds=round(cpu, 4),
                     rss_peak_sampled_mib=round(peak/2**20, 1),
                     rss_at_start_mib=round(initial/2**20, 1),
                     rss_lifetime_peak_mib=round(lifetime/2**20, 1))
