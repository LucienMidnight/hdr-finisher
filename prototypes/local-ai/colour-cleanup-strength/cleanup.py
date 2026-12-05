"""CPU-only extra chroma cleanup. Reference and fast routes implement the same settings."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from time import perf_counter

from inputs import rd
import native

np, cv2, ca = rd.np, rd.cv2, rd.ca
split = ca.split
box, ramp = ca.box, ca.ramp
CORE = rd.CASE["cleanup_core"]
FAST_CORE = 1024
FAST_WORKERS = 6


@dataclass(frozen=True)
class Tuning:
    gain: float = 1.
    wide: float = 0.
    slope: float = 1.
    confidence: float = 1.
    response: float = 0.
    quarter: float = .30
    shadow_gain: float = 0.


ROUND2 = Tuning()
RESHAPED = Tuning(gain=1.28, wide=.80, slope=1.30, response=1., quarter=.48, shadow_gain=.34)
RUNGS = {
    "Round 2": ROUND2,
    "Rung 1": replace(RESHAPED, response=1/3),
    "Rung 2": replace(RESHAPED, response=2/3),
    "Rung 3": RESHAPED,
}


def length(field):
    """Avoid the slow strided two-channel reduction."""
    x, y = field[..., 0], field[..., 1]
    return np.sqrt(x*x + y*y)


def fast_specks(rgb):
    """Exact native detector, but visit continuation rings only for candidates."""
    y, light, gy, c = ca.coordinates(rgb)
    target = ca.median(c, 5)
    residual = c - target
    peak = length(residual)
    sigma = np.maximum(1.2533 * box(length(c - ca.median(c, 3)), 8), .001)
    clean = ramp(light, .048, .085)
    strength = ramp(peak / sigma, 1.6, 3.6) * ramp(
        peak, .008 + .045 * clean, .026 + .11 * clean)
    if native.LIB is not None:
        native.specks(c, target, peak, y, light, gy, strength)
        iy, ix = np.nonzero(strength)
        result = rgb.copy()
        result[iy, ix] = ca.zero_y(rgb[iy, ix], -residual[iy, ix] *
                                   (np.float32(.96) * strength[iy, ix] * light[iy, ix])[:, None])
        return result
    iy, ix = np.nonzero(strength)
    result = rgb.copy()
    if not iy.size:
        return result
    w, h = y.shape[1], y.shape[0]
    center = target[iy, ix]
    distance = np.maximum(peak[iy, ix], 1e-8)
    unit = residual[iy, ix] / distance[:, None]
    continuation = np.zeros_like(distance)
    edge = np.zeros_like(distance)

    def sample(values, dy, dx):
        return values[np.clip(iy + dy, 0, h - 1), np.clip(ix + dx, 0, w - 1)]

    for radius in (2, 3, 5):
        for dy, dx in ca.DIRECTIONS:
            dy, dx = dy*radius, dx*radius
            a = (sample(c, dy, dx) - center) * unit
            b = (sample(c, -dy, -dx) - center) * unit
            projection = np.minimum if radius < 5 else np.maximum
            np.maximum(continuation, projection(a[:, 0]+a[:, 1], b[:, 0]+b[:, 1]), out=continuation)
    for dy, dx in ca.DIRECTIONS:
        np.maximum(edge, np.abs(sample(y, 3*dy, 3*dx) - sample(y, -3*dy, -3*dx)), out=edge)
    l = light[iy, ix]
    s = strength[iy, ix]
    s *= 1 - ramp(continuation / distance, .38, .84)
    s *= 1 - ramp(edge / (gy[iy, ix] + .03 * l), 2.5, 6.)
    result[iy, ix] = ca.zero_y(rgb[iy, ix], -residual[iy, ix] * (np.float32(.96) * s * l)[:, None])
    return result


def guided_b3(field, step, barriers):
    """Same tap order and max barriers, using slice views of replicated borders."""
    for axis, barrier in enumerate(barriers):
        h, w = barrier.shape
        reach = 2 * step
        pady, padx = (reach, 0) if axis == 0 else (0, reach)
        gb = cv2.copyMakeBorder(barrier, pady, pady, padx, padx, cv2.BORDER_REPLICATE)
        fb = cv2.copyMakeBorder(field, pady, pady, padx, padx, cv2.BORDER_REPLICATE)

        def view(a, distance):
            y, x = (reach + distance, 0) if axis == 0 else (0, reach + distance)
            return a[y:y + h, x:x + w]

        value = field * np.float32(6)
        total = np.full((h, w), 6, np.float32)
        for sign in (-1, 1):
            blocked = np.zeros_like(barrier)
            for i in range(1, reach + 1):
                np.maximum(blocked, view(gb, i - 1 if sign == 1 else -i), out=blocked)
                if i % step == 0:
                    weight = np.float32(4 if i == step else 1) * (1 - blocked)
                    value += weight[..., None] * view(fb, i * sign)
                    total += weight
        field = value / total[..., None]
    return field


def pool(field, scale, origin):
    """Reference float32 cell sums with fewer strided scans and no stack repeat."""
    # Pool each guide independently, avoiding a six-channel interleaved
    # full-resolution intermediate. Summation order can differ by float ulps.
    oy, ox = (p % scale for p in origin)
    h, w = field.shape
    padded = cv2.copyMakeBorder(field, oy, -(h+oy) % scale, ox, -(w+ox) % scale,
                                cv2.BORDER_REPLICATE)
    return cv2.resize(padded, (padded.shape[1]//scale, padded.shape[0]//scale),
                      interpolation=cv2.INTER_AREA)


def plans(coords, scale, origin, wide, response, fast, noise):
    y, light, gy, c = coords
    if fast:
        sy, sl, sg, cn, sx, sz = [pool(a, scale, origin) for a in (y, light, gy, noise, *c.transpose(2, 0, 1))]
        sc = np.stack((sx, sz), axis=-1)
    else:
        g = ca.grid(np.dstack((y, light, gy, noise, c)), scale, origin)
        sy, sl, sg, cn, sc = g[..., 0], g[..., 1], g[..., 2], g[..., 3], g[..., 4:]
    barriers = ca.boundary_guides(sy, sc, sl, sg, cn, scale)
    smooth = guided_b3 if fast else ca.guided_b3
    fine = smooth(sc, 8 // scale, barriers)
    broad = smooth(fine, 36 // scale if scale == 4 else 4, barriers)
    outer = smooth(broad, 6, barriers) if wide and scale == 8 else None
    alternate = alt_wide = None
    if response:
        # Move the near end down to one guide cell, rather than pushing a
        # scalar gain which can invert the already-cleaned wavelengths.
        narrow = smooth(sc, 1, barriers)
        middle = broad if scale == 8 else smooth(narrow, 9, barriers)
        alternate = narrow - middle
        alt_wide = (middle - outer) if outer is not None else None
    edges = cv2.dilate(np.maximum(*barriers), np.ones((5, 5), np.uint8))
    sy_long = box(sy, 12 // scale)
    slope = np.maximum.reduce([np.abs(a-b) for a, b in ca.pairs(sy_long, 24 // scale)])
    slope /= sl + 3 * sg + 1e-7
    return (sy, sl, sg, sc, edges, slope, fine - broad, (broad - outer if outer is not None else None),
            alternate, alt_wide)


def lift_views(field, scale, offset, shape):
    """Nearest-repeat coarse pixels, with four bilinear-corner views.

    For power-of-two scales the corner indices are exact. Four views share
    one repeated plane, so nothing need gather its pixels four times.
    """
    h, w = shape
    minimum = [(p - scale//2)//scale for p in offset]
    maximum = [(p + n - 1 - scale//2)//scale + 1 for p, n in zip(offset, shape)]
    axes = [np.clip(np.arange(a, b+1), 0, n-1)
            for a, b, n in zip(minimum, maximum, field.shape[:2])]
    cells = field[axes[0][:, None], axes[1][None, :]]
    lift = cv2.resize(cells, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
    start_y, start_x = ((p - scale//2) % scale for p in offset)
    for dy in (0, 1):
        for dx in (0, 1):
            y = start_y + dy*scale
            x = start_x + dx*scale
            yield lift[y:y+h, x:x+w]


def lift_weights(coords, plan, scale, offset):
    if native.LIB is not None:
        return native.weights(coords, plan, scale, offset)
    y, _, _, c = coords
    sy, sl, sg, sc = plan[:4]
    yv = lift_views(sy, scale, offset, y.shape)
    scales = lift_views(.09 * sl + 2.5 * sg + 1e-7, scale, offset, y.shape)
    cv = lift_views(sc, scale, offset, y.shape)
    fractions = [((np.arange(n, dtype=np.float32) + o + .5) / scale - .5) % 1
                 for n, o in zip(y.shape, offset)]
    fy, fx = fractions
    areas = (wy[:, None] * wx[None, :] for wy in (1-fy, fy) for wx in (1-fx, fx))
    norm = np.zeros_like(y)
    weights = []
    for ny, ys, nc, area in zip(yv, scales, cv, areas, strict=True):
        yd = (y - ny) / ys
        cd = length(c - nc) / .26
        weight = area / ((1 + yd * yd) * (1 + cd * cd))
        weights.append(weight)
        norm += weight
    return weights, np.maximum(norm, 1e-10)


def band_field(coords, plan, scale, offset, tuning, lift=None, alternate=False):
    y, _, _, c = coords
    sy, sl, sg, sc, edge, slope = plan[:6]
    inner, wide = plan[8:] if alternate else plan[6:8]
    band = inner if wide is None or not tuning.wide else inner + np.float32(tuning.wide) * wide
    shape = ramp(slope, .09 * tuning.slope, .25 * tuning.slope)
    # On boundaries where the original detector is certain, all rungs stay
    # certain. Relax only the soft shoulder, not the barrier inside the filter.
    veto = (1 - edge) * (1 - shape)
    if tuning.confidence != 1:
        veto *= 1 + (tuning.confidence - 1) * edge
    band = band * veto[..., None]
    if lift is not None:
        if native.LIB is not None:
            return native.band(band, lift)
        summed = np.zeros_like(c)
        weights, den = lift
        for weight, pixel in zip(weights, lift_views(band, scale, offset, y.shape), strict=True):
            summed += weight[..., None] * pixel
        return summed / den[..., None]
    summed = np.zeros_like(c)
    norm = np.zeros_like(y)
    for idx, area in split.neighbours(y.shape, sc, scale, offset):
        yd = (y - sy[idx]) / (.09 * sl[idx] + 2.5 * sg[idx] + 1e-7)
        cd = ca.length(c - sc[idx]) / .26
        weight = area / ((1 + yd*yd) * (1 + cd*cd))
        summed += weight[..., None] * band[idx]
        norm += weight
    return summed / np.maximum(norm, 1e-10)[..., None]


def process(rgb, origin, tunings, fast, *, target=None, specks_done=False):
    if not fast and tuple(tunings) == (ROUND2,):
        yield ca.resolve(rgb, ca.Settings(**rd.CASE["cleanup"]), origin=origin)
        return
    after = rgb if specks_done else (fast_specks(rgb) if fast else ca.color_endpoint(rgb))
    coords = ca.coordinates(after)
    _, _, _, c = coords
    mag = length if fast else ca.length
    noise = box(mag(c - box(c, 2)), 4)
    response = any(t.response for t in tunings)
    plans4 = plans(coords, 4, origin, False, response, fast, noise)
    plans8 = plans(coords, 8, origin, any(t.wide for t in tunings), response, fast, noise)
    # The guides need the full halo. The expensive native lift only needs to
    # produce published core pixels, not the overlapping reads.
    sat = box(c, 8) if any(t.response < 1 for t in tunings) else None
    y0, x0 = target[1::-1] if target is not None else (0, 0)
    if target is not None:
        if not fast:
            raise ValueError("Core-only lift is a fast route")
        coords = tuple(rd.crop(p, target) for p in coords)
        after = rd.crop(after, target)
        if sat is not None:
            sat = rd.crop(sat, target)
    light = coords[1]
    if sat is not None:
        saturation = mag(sat)
        gain = 1.45 + 1.35 * ramp(saturation, .09, .49) * ramp(light, .0016, .016)
        gain += .42 * ramp(light, .065, .17) * (1 - ramp(saturation, .12, .35))
    offset4, offset8 = [(origin[0] % scale + y0, origin[1] % scale + x0) for scale in (4, 8)]
    lift4 = lift_weights(coords, plans4, 4, offset4) if fast else None
    lift8 = lift_weights(coords, plans8, 8, offset8) if fast else None
    cached = {}

    def blend(tuning, alternate):
        q = tuning.quarter if alternate else .30
        key = (alternate, tuning.wide, tuning.slope, tuning.confidence, q)
        if key in cached:
            return cached[key]
        base = np.float32(q) * band_field(coords, plans4, 4, offset4, tuning, lift4, alternate)
        base += np.float32(1-q) * band_field(coords, plans8, 8, offset8, tuning, lift8, alternate)
        # Actual rungs share filter shapes. Bound the preflight sweep's cache.
        if len(cached) < 4:
            cached[key] = base
        return base

    for tuning in tunings:
        if not tuning.response:
            band = blend(tuning, False)
            yield ca.zero_y(after, band * (-gain * np.float32(tuning.gain) * light)[..., None])
            continue
        if tuning.response != 1:
            band = blend(ROUND2, False) * (gain * np.float32(1 - tuning.response))[..., None]
        alt_gain = (np.float32(tuning.gain) + np.float32(tuning.shadow_gain) *
                    (1 - ramp(light, .035, .080))) if tuning.shadow_gain else np.float32(tuning.gain)
        alt = blend(tuning, True) * (alt_gain * np.float32(tuning.response))[..., None]
        band = alt if tuning.response == 1 else band + alt
        yield ca.zero_y(after, band * (-light)[..., None])


def frame(source, destinations, *, fast=True, workers=FAST_WORKERS, check=True):
    """Bounded native traversal. All timing includes opening, flushing and checks if enabled."""
    from contextlib import ExitStack

    start = perf_counter()
    settings = tuple(destinations)
    halo = 232 if any(t.wide for t in settings) else ca.HALO
    side = FAST_CORE if fast else CORE
    with ExitStack() as stack:
        a = stack.enter_context(source.map("r"))
        outputs = [stack.enter_context(destinations[t].map("w+")) for t in settings]
        pool_ = stack.enter_context(ThreadPoolExecutor(workers)) if workers > 1 else None
        h, w = a.shape[:2]
        rects = [(x, y, min(w, x+side), min(h, y+side))
                 for y in range(0, h, side) for x in range(0, w, side)]
        run = pool_.map if pool_ else map
        filtered = np.empty_like(a, subok=False) if fast else a
        if fast:
            # The first stage has a much smaller support than the mottle
            # pyramid. Compute it once into a shared frame instead of
            # evaluating the rings throughout every broad halo.
            def speck_tile(rect):
                outer = rd.padded(rect, a.shape, ca.SPECK_HALO)
                source_tile = rd.crop(a, outer)
                rd.crop(filtered, rect)[:] = rd.crop(fast_specks(source_tile), rd.local(rect, outer))

            for _ in run(speck_tile, rects):
                pass
            halo -= 16

        def tile(rect):
            outer = rd.padded(rect, a.shape, halo)
            fit = rd.local(rect, outer)
            original = rd.crop(a, rect)
            results = process(rd.crop(filtered, outer), (outer[1], outer[0]), settings, fast,
                              target=fit if fast else None, specks_done=fast)
            for dst, candidate in zip(outputs, results, strict=True):
                core = candidate if fast else rd.crop(candidate, fit)
                if check:
                    invariant(original, core)
                rd.crop(dst, rect)[:] = core

        for _ in run(tile, rects):
            pass
    return perf_counter() - start


def invariant(original, candidate):
    stats = ca.invariants(original, candidate)
    if not stats["finite"] or stats["y_outside_roundoff"] or stats["new_negatives"]:
        raise AssertionError(stats)
    return stats
