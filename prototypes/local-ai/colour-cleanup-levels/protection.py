"""Local signal/noise screening on the round-three coarse chroma guides."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from time import perf_counter

from study import ca, cv2, np, old, rd

RUNG3 = old.RUNGS["Rung 3"]
LEVELS = {"Level 1": 1., "Level 2": 5/3, "Level 3": 7/3}
BASE = "Current"
BEFORE = "Rung 3 without protection"
HALO = 280


def signal_features(plan, scale, noise, inner, wide):
    """Measure directional colour steps that agree over neighbouring cells.

    A true cast can be uniform, in which case the bandpass already leaves it
    alone. Test gradual changes of the cast, not its hue or saturation.
    """
    sc = plan[3]
    inner = inner if wide is None else inner + np.float32(RUNG3.wide) * wide
    smoothed = old.box(sc, 1)
    k = max(1, 28 // scale)
    sx = smoothed - ca.shift(smoothed, 0, k)
    sy = smoothed - ca.shift(smoothed, k, 0)

    def path(s):
        return old.length(old.box(s, k)) / np.maximum(old.box(old.length(s), k), 1e-8)

    def contrast(s, dy, dx):
        mean = old.box(s, k)
        return np.maximum(old.length(mean), old.length(ca.shift(mean, -dy, -dx)))

    cx = contrast(sx, 0, k)
    cy = contrast(sy, k, 0)
    coherence = np.maximum(path(sx), path(sy))
    contrast_ratio = np.maximum(cx, cy) / np.maximum(old.box(noise, k), .001)
    band_ratio = old.box(old.length(inner), 1) / np.maximum(noise, .001)
    return coherence, contrast_ratio, band_ratio


def guides(coords, origin):
    _, _, _, c = coords
    noise = old.box(old.length(c - old.box(c, 2)), 4)
    for scale in (4, 8):
        plan = old.plans(coords, scale, origin, scale == 8, True, True, noise)
        coarse_noise = old.pool(noise, scale, origin)
        yield scale, plan, signal_features(plan, scale, coarse_noise, *plan[8:])


def allowance(features, slope):
    coherence, contrast, band = features
    # Measured chroma noise already has spatial correlation after demosaicing
    # and Clean Grain. Deliberately do not divide it by sqrt(cell area),
    # which would call even ordinary backdrop mottle significant.
    follow = old.ramp(coherence, .57, .91)
    significance = old.ramp(contrast, 1.45, 3.65)
    # A same-region brightness slope supports coherent chroma in softly
    # modelled surfaces, but it does not identify a skin hue.
    shape = old.ramp(slope, .035, .105) * old.ramp(contrast, 1.0, 2.4)
    large = old.ramp(band, 4.2, 8.0) * old.ramp(coherence, .54, .85)
    keep = np.maximum(follow * np.maximum(significance, shape), large)
    return 1 - old.box(keep, 1)


def tile(after, origin, target, labels):
    full_coords = ca.coordinates(after)
    y0, x0 = target[1::-1]
    rgb = rd.crop(after, target)
    core = tuple(rd.crop(value, target) for value in full_coords)
    light = core[1]
    before = protected = base = None
    need_base = any(LEVELS.get(label, 0) > 1 for label in labels)
    for scale, plan, features in guides(full_coords, origin):
        offset = origin[0] % scale + y0, origin[1] % scale + x0
        lift = old.lift_weights(core, plan, scale, offset)
        allow = allowance(features, plan[5])[..., None]
        q3 = np.float32(RUNG3.quarter if scale == 4 else 1 - RUNG3.quarter)
        if BEFORE in labels:
            band = q3 * old.band_field(core, plan, scale, offset, RUNG3, lift, True)
            before = band if before is None else before + band
        if any(label in LEVELS for label in labels):
            masked = (*plan[:8], plan[8] * allow,
                      None if plan[9] is None else plan[9] * allow)
            band = q3 * old.band_field(core, masked, scale, offset, RUNG3, lift, True)
            protected = band if protected is None else protected + band
        if need_base:
            masked = (*plan[:6], plan[6] * allow, *plan[7:])
            q2 = np.float32(.30 if scale == 4 else .70)
            band = q2 * old.band_field(core, masked, scale, offset, old.ROUND2, lift)
            base = band if base is None else base + band
    gain3 = np.float32(RUNG3.gain) + np.float32(RUNG3.shadow_gain) * (1 - old.ramp(light, .035, .080))
    if need_base:
        sat = old.length(rd.crop(old.box(full_coords[3], 8), target))
        gain2 = 1.45 + 1.35 * old.ramp(sat, .09, .49) * old.ramp(light, .0016, .016)
        gain2 += .42 * old.ramp(light, .065, .17) * (1 - old.ramp(sat, .12, .35))
        base *= gain2[..., None]
    if protected is not None:
        protected *= gain3[..., None]
    for label in labels:
        if label == BEFORE:
            band = before * gain3[..., None]
        else:
            reach = LEVELS[label]
            band = protected if reach == 1 else protected + np.float32(reach - 1) * (protected - base)
        yield ca.zero_y(rgb, band * (-light)[..., None])


def frame(source, destinations, *, workers=old.FAST_WORKERS, core=old.FAST_CORE):
    """Measure the whole extra pass, including tile checks and disk flush."""
    start = perf_counter()
    labels = tuple(destinations)
    with ExitStack() as stack:
        a = stack.enter_context(source.map("r"))
        outputs = [stack.enter_context(destinations[label].map("w+")) for label in labels]
        pool = stack.enter_context(ThreadPoolExecutor(workers)) if workers > 1 else None
        run = pool.map if pool else map
        h, w = a.shape[:2]
        rects = [(x, y, min(w, x+core), min(h, y+core))
                 for y in range(0, h, core) for x in range(0, w, core)]
        filtered = np.empty_like(a, subok=False)

        def specks(rect):
            outer = rd.padded(rect, a.shape, ca.SPECK_HALO)
            result = old.fast_specks(rd.crop(a, outer))
            rd.crop(filtered, rect)[:] = rd.crop(result, rd.local(rect, outer))

        for _ in run(specks, rects):
            pass

        def finish(rect):
            outer = rd.padded(rect, a.shape, HALO)
            target = rd.local(rect, outer)
            original = rd.crop(a, rect)
            for dst, candidate in zip(outputs, tile(rd.crop(filtered, outer),
                                      (outer[1], outer[0]), target, labels), strict=True):
                old.invariant(original, candidate)
                rd.crop(dst, rect)[:] = candidate

        for _ in run(finish, rects):
            pass
    return perf_counter() - start
