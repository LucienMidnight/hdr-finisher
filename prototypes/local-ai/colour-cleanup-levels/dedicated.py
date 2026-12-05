"""Dedicated opponent-chroma reconstruction. Never filters the luma samples."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from time import perf_counter

from protection import allowance, signal_features
from study import ca, cv2, np, old, rd

LEVELS = {"Level 1": (8, .95, .96), "Level 2": (12, .85, .985), "Level 3": (17, .72, 1.)}
SCALE = 8
CORE = 1280
WORKERS = 5


def halo(labels):
    return (max(LEVELS[label][0] for label in labels)*2 + 15)*SCALE


def tile(rgb, origin, target, labels):
    # Compute scene-opponent ratios conservatively in very dark/negative data.
    # At ordinary brightness, multiplying by the *original pixel's* luma
    # restores tone-following chroma rather than importing another pixel's luma.
    y = rgb @ ca.LUMA
    opp = rgb @ ca.CHROMA.T
    local_y = old.box(y, 2)
    gy = np.maximum(1.2533 * old.box(np.abs(y-local_y), 8), 1e-7)
    denom = np.maximum(y, .25 * np.maximum(local_y, 0) + 2*gy + 1e-7)
    c = opp / denom[..., None]
    native_noise = old.box(old.length(c - old.box(c, 2)), 4)
    pool = lambda x: old.pool(x, SCALE, origin)
    sy, sl, sg, noise = map(pool, (y, denom, gy, native_noise))
    sc = np.stack(tuple(pool(v) / sl for v in np.moveaxis(opp, -1, 0)), axis=-1)
    barriers = list(ca.boundary_guides(sy, sc, sl, sg, noise, SCALE))

    # Remove unreliable isolated speck gradients from the edge evidence by
    # requiring colour or luma step agreement down the same edge. Keep even
    # equal-brightness colour boundaries when the step is strong and coherent.
    for axis, barrier in enumerate(barriers):
        dy, dx = ((1, 0) if axis == 0 else (0, 1))
        k = (5, 1) if axis == 0 else (1, 5)
        step = sc - ca.shift(sc, dy, dx)
        step = old.length(cv2.blur(step, k, borderType=cv2.BORDER_REPLICATE))
        np.maximum(barrier, old.ramp(step, .025 + .20*noise, .073 + .38*noise), out=barrier)
    edge = cv2.dilate(np.maximum(*barriers), np.ones((3, 3), np.uint8))
    coarse_y = old.box(sy, 1)
    shape = np.maximum.reduce([np.abs(a-b) for a, b in ca.pairs(coarse_y, 3)])
    shape /= sl + 3*sg + 1e-7

    near = old.guided_b3(sc, 1, barriers)
    mid = old.guided_b3(near, 3, barriers)
    snug = (0.6*sc + 0.4*near).astype(np.float32)
    x0, y0 = target[:2]
    offset = origin[0] % SCALE + y0, origin[1] % SCALE + x0
    yy, dd, cc, raw = (rd.crop(x, target) for x in (y, denom, c, opp))
    # Lift using original luma and native chroma to favour visible side of
    # the boundary. Keep the original chroma only where native and guide
    # disagree strongly at an already detected edge.
    coarse = sy, sl*.70, sg*.75, sc
    geometry = old.lift_weights((yy, dd, dd, cc), coarse, SCALE, offset)
    cv_shape = yy.shape

    def lift(field):
        if old.native.LIB is not None:
            return old.native.band(field, geometry)
        weights, norm = geometry
        out = np.zeros((*cv_shape, field.shape[-1]), dtype=np.float32)
        for weight, v in zip(weights, old.lift_views(field, SCALE, offset, cv_shape), strict=True):
            out += weight[..., None]*v
        return out / norm[..., None]

    norm = geometry[-1][..., 4] if old.native.LIB is not None else geometry[-1]
    signal = np.dstack((edge, np.zeros_like(edge)))
    edge_native = lift(signal)[..., 0]
    maintain = edge_native * (1 - old.ramp(norm, .10, .52))
    for label in labels:
        radius, preserve, amount = LEVELS[label]
        wide = old.guided_b3(mid, radius, barriers)
        plan = sy, sl, sg, sc, edge, shape
        evidence = 1 - allowance(signal_features(plan, SCALE, noise, near-wide, None), shape)
        shape_signal = old.ramp(shape, .075, .23)
        support = np.maximum(evidence, shape_signal*.80)
        # Hard boundaries never relax at higher strengths. Away from them
        # stronger levels can remove more large ambiguous variations.
        hold = np.maximum(np.float32(preserve) * support, edge*.89)
        shape_target = near + edge[..., None] * (snug - near)
        wanted = wide + hold[..., None]*(shape_target - wide)
        desired = lift(wanted) * dd[..., None]
        delta = (desired - raw) * (np.float32(amount) * (1 - maintain))[..., None]
        yield ca.zero_y(rd.crop(rgb, target), delta)


def frame(source, destinations, workers=WORKERS, core=CORE):
    """CPU-only extra pass. The clock includes checks, output writes and flush."""
    start = perf_counter()
    labels = tuple(destinations)
    margin = halo(labels)
    with ExitStack() as stack:
        rgb = stack.enter_context(source.map("r"))
        outputs = [stack.enter_context(destinations[l].map("w+")) for l in labels]
        pool = stack.enter_context(ThreadPoolExecutor(workers)) if workers > 1 else None
        h, w = rgb.shape[:2]
        rects = [(x, y, min(x+core, w), min(y+core, h))
                 for y in range(0, h, core) for x in range(0, w, core)]

        def work(rect):
            outer = rd.padded(rect, rgb.shape, margin)
            original = rd.crop(rgb, rect)
            layers = tile(rd.crop(rgb, outer), (outer[1], outer[0]), rd.local(rect, outer), labels)
            for output, plane in zip(outputs, layers, strict=True):
                old.invariant(original, plane)
                rd.crop(output, rect)[:] = plane

        for _ in (pool.map if pool else map)(work, rects):
            pass
    return perf_counter() - start
