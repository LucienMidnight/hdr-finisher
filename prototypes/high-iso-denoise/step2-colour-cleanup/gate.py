"""CPU-only, signed-luminance-preserving follow-up to approved Colour Cleanup."""
import ast
from functools import lru_cache
from pathlib import Path
import subprocess
from types import SimpleNamespace

import cv2
import numpy as np

from tools.perf_prototypes import clean_grain_artifacts as ca

APPROVED_REV = "33852bc1ebf4135f65f8587c77d4d95e1c26d23a"
ROOT = Path(__file__).resolve().parents[3]
SCALE = 8
LEVELS = {1: (8, .95, .96), 2: (12, .85, .985), 3: (17, .72, 1.)}


def halo(levels):
    return (2 * max(LEVELS[level][0] for level in levels) + 15) * SCALE


def crop(a, rect):
    x, y, right, bottom = rect
    return a[y:bottom, x:right]


def _approved_functions(path, names, scope):
    # Same CPU fallback as Astra's probe, loaded from the exact approved Git
    # object. Don't import the old review entry points or their global settings.
    source = f"{APPROVED_REV}:prototypes/local-ai/{path}"
    tree = ast.parse(subprocess.check_output(["git", "show", source], cwd=ROOT, text=True))
    tree.body = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names]
    exec(compile(tree, source, "exec"), scope)
    return SimpleNamespace(**{name: scope[name] for name in names})


@lru_cache(maxsize=1)
def approved():
    old = _approved_functions("colour-cleanup-strength/cleanup.py",
                              ("length", "pool", "guided_b3", "lift_views", "lift_weights"),
                              dict(np=np, cv2=cv2, native=SimpleNamespace(LIB=None)))
    old.native, old.box, old.ramp = SimpleNamespace(LIB=None), ca.box, ca.ramp
    scope = dict(np=np, cv2=cv2, old=old, ca=ca)
    protection = _approved_functions("colour-cleanup-levels/protection.py",
                                     ("allowance", "signal_features"), scope)
    exact = _approved_functions("colour-cleanup-levels/dedicated.py", ("tile",),
                                dict(scope, rd=SimpleNamespace(crop=crop), SCALE=SCALE,
                                     LEVELS={f"Level {i}": v for i, v in LEVELS.items()},
                                     **vars(protection)))
    return old, protection, exact.tile


def coarse_sigma(sc, old):
    """Robust local component sigma from undecimated 8 px cell differences."""
    # For independent Gaussian cell noise, a second difference has sqrt(6)
    # times the component sigma, and its vector magnitude has Rayleigh median
    # sqrt(2 log(2)). The robust local median limits isolated real-edge votes.
    residuals = []
    for dy, dx in ((1, 0), (0, 1)):
        derivative = 2 * sc - ca.shift(sc, dy, dx) - ca.shift(sc, -dy, -dx)
        residuals.append(cv2.medianBlur(old.length(derivative), 5))
    return ca.box((residuals[0] + residuals[1]) * np.float32(.5 / np.sqrt(12 * np.log(2))), 1)


def edge_barriers(sy, sc, sl, sg, noise, sigma, old):
    # Before: thresholds mostly follow fine chroma. After the wavelet, much
    # of the remaining noise is in the 8 px cells, so use the larger of the
    # approved floors and the measured coarse-noise thresholds.
    barriers = list(ca.boundary_guides(sy, sc, sl, sg, noise, SCALE)) if sigma is None else []
    for axis, (dy, dx) in enumerate(((1, 0), (0, 1))):
        step = sc - ca.shift(sc, dy, dx)
        if sigma is None:
            k = (5, 1) if axis == 0 else (1, 5)
            coherent = old.length(cv2.blur(step, k, borderType=cv2.BORDER_REPLICATE))
            np.maximum(barriers[axis], ca.ramp(coherent, .025 + .20*noise, .073 + .38*noise),
                       out=barriers[axis])
            continue
        y_step = sy - ca.shift(sy, dy, dx)
        k = (3, 1) if axis == 0 else (1, 3)
        y_step = np.abs(cv2.blur(y_step, k, borderType=cv2.BORDER_REPLICATE))
        y_edge = ca.ramp(y_step / (sl * .06 + sg + 1e-7), 1., 2.8)
        local = np.maximum(sigma, ca.shift(sigma, dy, dx))
        c_edge = np.zeros_like(sigma)
        for width, lo, hi, s0, s1 in ((3, .038, .105, 2.4, 4.4),
                                      (5, .025, .073, 2.1, 4.0)):
            k = (width, 1) if axis == 0 else (1, width)
            coherent = old.length(cv2.blur(step, k, borderType=cv2.BORDER_REPLICATE))
            lower = np.maximum(lo + .20 * noise, s0 * local)
            upper = np.maximum(hi + (.60 if width == 3 else .38) * noise, s1 * local)
            np.maximum(c_edge, ca.ramp(coherent, lower, upper), out=c_edge)
        barriers.append(np.maximum(y_edge, c_edge))
    return barriers


def lift_weights(y, dd, c, plan, offset, sigma, noise, old):
    if sigma is None:
        return old.lift_weights((y, dd, dd, c), plan, SCALE, offset)
    sy, sl, sg, sc = plan
    lift = lambda field: old.lift_views(field, SCALE, offset, y.shape)
    tolerance = np.maximum(.26, 5 * np.maximum(sigma, noise * .5))
    fy, fx = (((np.arange(n, dtype=np.float32) + o + .5) / SCALE - .5) % 1
              for n, o in zip(y.shape, offset))
    areas = (wy[:, None] * wx[None, :] for wy in (1-fy, fy) for wx in (1-fx, fx))
    weights, norm = [], np.zeros_like(y)
    for ny, ys, nc, tol, area in zip(lift(sy), lift(.09*sl + 2.5*sg + 1e-7),
                                    lift(sc), lift(tolerance), areas, strict=True):
        yd = (y - ny) / ys
        cd = old.length(c - nc) / tol
        weight = area / ((1 + yd * yd) * (1 + cd * cd))
        weights.append(weight)
        norm += weight
    return weights, np.maximum(norm, 1e-10)


def tile(rgb, origin, target, levels=(1,), *, fix_gate=True, smooth_dd=True, receipt=None):
    """Cleanup on any already-denoised RGB tile, with an absolute (y, x) origin."""
    old, protection, _ = approved()
    y = rgb @ ca.LUMA
    opp = rgb @ ca.CHROMA.T
    local_y = ca.box(y, 2)
    gy = np.maximum(1.2533 * ca.box(np.abs(y - local_y), 8), 1e-7)
    denom = np.maximum(y, .25 * np.maximum(local_y, 0) + 2*gy + 1e-7)
    c = opp / denom[..., None]
    native_noise = ca.box(old.length(c - ca.box(c, 2)), 4)
    pool = lambda field: old.pool(field, SCALE, origin)
    sy, sl, sg, noise = map(pool, (y, denom, gy, native_noise))
    sc = np.stack(tuple(pool(v) / sl for v in np.moveaxis(opp, -1, 0)), axis=-1)
    sigma = coarse_sigma(sc, old) if fix_gate or receipt is not None else None
    gate_sigma = sigma if fix_gate else None
    barriers = edge_barriers(sy, sc, sl, sg, noise, gate_sigma, old)
    edge = cv2.dilate(np.maximum(*barriers), np.ones((3, 3), np.uint8))
    coarse_y = ca.box(sy, 1)
    shape = np.maximum.reduce([np.abs(a-b) for a, b in ca.pairs(coarse_y, 3)])
    shape /= sl + 3*sg + 1e-7

    near = old.guided_b3(sc, 1, barriers)
    mid = old.guided_b3(near, 3, barriers)
    snug = (0.6*sc + 0.4*near).astype(np.float32)
    x0, y0 = target[:2]
    offset = (origin[0] % SCALE + y0, origin[1] % SCALE + x0)
    yy, dd, cc, raw = (crop(v, target) for v in (y, denom, c, opp))
    weights, norm = lift_weights(yy, dd, cc, (sy, sl*.70, sg*.75, sc),
                                 offset, gate_sigma, noise, old)

    def lift(field):
        out = np.zeros((*yy.shape, field.shape[-1]), dtype=np.float32)
        for weight, v in zip(weights, old.lift_views(field, SCALE, offset, yy.shape), strict=True):
            out += weight[..., None] * v
        return out / norm[..., None]

    edge_native = lift(np.dstack((edge, np.zeros_like(edge))))[..., 0]
    maintain = edge_native * (1 - ca.ramp(norm, .10, .52))
    restored = dd
    if smooth_dd:
        # Low-pass only the multiplier of reconstructed chroma. Leave the
        # original Y and lift geometry intact. Let a native luminance step
        # larger than the local measured grain continue to drive chroma.
        # 2.2 px also catches the residual grain just past the finest band.
        smoothed = crop(cv2.GaussianBlur(denom, (15, 15), 2.2), target)
        signal = ca.ramp(np.abs(dd - smoothed) / crop(gy, target), 2.5, 5.)
        restored = smoothed + signal * (dd - smoothed)

    original = crop(rgb, target)
    if receipt is not None:
        interior = np.s_[32:-32, 32:-32]

        def stat(field):
            core = field[interior]
            return {"mean": float(core.mean()), "p90": float(np.percentile(core, 90)),
                    "over_half": float((core > .5).mean())}

        receipt.update(barrier=stat(lift(np.dstack((np.maximum(*barriers), edge)))[..., 0]),
                       edge=stat(edge_native), maintain=stat(maintain),
                       coarse_sigma=stat(lift(np.dstack((sigma, sigma)))[..., 0]),
                       fine_sigma_proxy=stat(crop(native_noise, target)))
    for level in levels:
        radius, preserve, amount = LEVELS[level]
        wide = old.guided_b3(mid, radius, barriers)
        plan = sy, sl, sg, sc, edge, shape
        evidence = 1 - protection.allowance(protection.signal_features(plan, SCALE, noise, near-wide, None), shape)
        shape_signal = ca.ramp(shape, .075, .23)
        support = np.maximum(evidence, shape_signal*.80)
        hold = np.maximum(np.float32(preserve) * support, edge*.89)
        shape_target = near + edge[..., None] * (snug - near)
        wanted = wide + hold[..., None] * (shape_target - wide)
        desired = lift(wanted) * restored[..., None]
        delta = (desired - raw) * (np.float32(amount) * (1 - maintain))[..., None]
        yield ca.zero_y(original, delta)
