"""CPU references for the test-only stronger prepared Splotches endpoints."""
import cv2
import numpy as np

from hdr_finisher import denoise_clean_split as split

LUMA = split.LUMA
CHROMA = split.CHROMA
# Rows convert opponent chroma to RGB while contributing zero scene Y.
RGB_FROM_CHROMA = CHROMA - (CHROMA @ LUMA)[:, None]
smooth = split.smoothstep


def gaussian(array, sigma):
    return cv2.GaussianBlur(array, (0, 0), sigma, borderType=cv2.BORDER_REPLICATE)


def magnitude(array):
    return np.linalg.norm(array, axis=-1)


def project_chroma(desired, luma, nonnegative):
    """Closest opponent colour satisfying signed-channel bounds at fixed Y."""
    rgb = desired @ RGB_FROM_CHROMA + luma[..., None]
    outside = np.any((rgb < 0) & nonnegative, axis=-1)
    result = desired.copy()
    if not outside.any():
        return result

    uv = desired[outside]
    y = luma[outside]
    protect = nonnegative[outside]
    rgb = rgb[outside]
    best_cost = np.full(y.shape, np.inf)
    best = np.empty_like(uv)

    def consider(vertex):
        valid = np.all((vertex @ RGB_FROM_CHROMA + y[:, None] >= -1e-8) | ~protect, axis=-1)
        cost = np.sum((vertex - uv) ** 2, axis=-1)
        take = valid & (cost < best_cost)
        best[take] = vertex[take]
        best_cost[take] = cost[take]

    # In two dimensions, the closest feasible point lies on one boundary or at an intersection.
    for i in range(3):
        normal = RGB_FROM_CHROMA[:, i]
        consider(uv - (rgb[:, i] / (normal @ normal))[:, None] * normal)
        for j in range(i):
            unit = np.linalg.solve(RGB_FROM_CHROMA[:, [i, j]].T, -np.ones(2, np.float32))
            consider(y[:, None] * unit)
    assert np.isfinite(best_cost).all()
    result[outside] = best
    return result


def wide_colour(stock, shift, quarter_variance, *, density_floor=.07, feedback=1.1, passes=2):
    """Filter the prepared stock Splotches endpoint. Use measured RGB noise on every sensor."""
    y = stock @ LUMA
    uv = stock @ CHROMA.T
    size = (stock.shape[1], stock.shape[0])

    def lift(coarse):
        return cv2.resize(coarse, size, interpolation=cv2.INTER_LINEAR)

    q = split.pool(np.dstack((uv, y + shift)), 8)
    colour, light = q[:, :, :2], q[:, :, 2]
    sigma_q = np.sqrt(quarter_variance)
    sigma = np.maximum(lift(sigma_q), 1e-12)
    sigma_e = split.pool(sigma_q, 2)
    pilot = gaussian(uv, 3.2)
    stable = lift(gaussian(colour, 1.8))
    stable_y = lift(gaussian(light, 1.8))

    weights = (1 - smooth(10, 18, light / sigma_e)) / (1 + (magnitude(colour) / (8 * sigma_e)) ** 4)
    target = lift(gaussian(colour * weights[..., None], 4) /
                  np.maximum(gaussian(weights, 4), 1e-12)[..., None])
    brightest = lift(cv2.dilate(light, np.ones((5, 5), np.uint8)))
    amount = 1 - smooth(9, 16, brightest / sigma)
    saturation = magnitude(colour) / np.maximum(light, .38 * sigma_e)
    vivid = smooth(.65, .95, saturation) * smooth(4, 8, magnitude(colour) / sigma_e)
    amount *= 1 - lift(cv2.dilate(vivid, np.ones((7, 7), np.uint8)))

    saturation = magnitude(stable) / np.maximum(stable_y, .38 * sigma)
    snr = magnitude(stable) / sigma
    ink = smooth(.60 * .88, 1.02 * .88, saturation) * smooth(.25, .55, snr)
    ink *= smooth(.06, .4, magnitude(pilot - target) / sigma)
    faint = 1 - smooth(.22, .8, magnitude(target) / sigma)
    target *= 1 - .7 * faint[..., None]
    target += (pilot - target) * ink[..., None]
    amount *= 1 - smooth(.78, 1.13, saturation) * smooth(.3, .7, snr)
    desired = uv + (target - uv) * amount[..., None]

    positive = stock >= 0
    field = project_chroma(desired, y, positive)
    error = field - desired
    constrained = (magnitude(error) > 1e-8).astype(np.float32)
    # A small neighbourhood shares the colour required by very dark pixels.
    spread = gaussian(error, 1.8) / (density_floor + gaussian(constrained, 1.8)[..., None])
    field = project_chroma(desired + spread * amount[..., None], y, positive)
    if feedback:
        offset = lift(gaussian(split.pool(field - desired, 8), .9))
        field = project_chroma(field - feedback * offset * amount[..., None], y, positive)
    for _ in range(passes):
        smoothed = gaussian(field, 1.15)
        field = project_chroma(field + (smoothed - field) * amount[..., None], y, positive)

    result = stock + (field - uv) @ RGB_FROM_CHROMA
    result = np.where(positive, np.maximum(result, 0), result)
    return np.where((amount > 0)[..., None], result, stock)


def tukey_nlm(colour, guide, sigma, radius, chroma_scale):
    """Two-dimensional, 3×3 patch distance, two coarse cells per search step."""
    h, w = colour.shape[:2]
    light = guide[..., 2]
    sy = 2.2 * sigma + .22 * np.maximum(light, 0)
    sc = chroma_scale * sigma + .34 * np.maximum(light - 2 * sigma, 0)
    inv = 1 / np.maximum(np.dstack((sc, sc, sy)) ** 2, 1e-14)
    span = 2 * radius
    def padded(value):
        return cv2.copyMakeBorder(value, span, span, span, span, cv2.BORDER_REFLECT_101)

    cpad, gpad = padded(colour), padded(guide)
    numerator = colour.copy()
    total = np.ones((h, w), np.float32)
    for dy in range(0, 2 * span + 1, 2):
        for dx in range(0, 2 * span + 1, 2):
            if dx == dy == span:
                continue
            region = np.s_[dy:dy+h, dx:dx+w]
            d2 = np.sum((gpad[region] - guide) ** 2 * inv, axis=-1)
            weight = np.maximum(1 - split.box(d2, 1) * .5, 0) ** 2
            numerator += cpad[region] * weight[..., None]
            total += weight
    return numerator / total[..., None]


def dilate(channel, radius):
    return cv2.dilate(channel, np.ones((2 * radius + 1,) * 2, np.uint8))


def mark_surround(stock_uv, end, fine, sig, qg, qstd, wide):
    """Restore nearby plate colour without including the ink in the estimate."""
    coarse_light = qg[..., 2]
    chroma = magnitude(qg[..., :2])
    sigma = np.maximum(qstd, 1e-10)
    snr = chroma / sigma
    saturation = chroma / np.maximum(coarse_light, .7 * sigma)
    seed = smooth(.95, 1.6, snr) * smooth(.40, .70, saturation) * smooth(.85, 1.5, coarse_light / sigma)
    weight = (1 - smooth(.11, .31, chroma / np.maximum(coarse_light, 1.5 * sigma))) * (1 - smooth(.35, .78, snr))
    taps = np.arange(-13, 14, dtype=np.float32)
    kernel = np.exp(-.5 * (taps / 5.5)**2) * (1 - smooth(10, 13, np.abs(taps)))
    field = split.pool(np.dstack((weight[..., None] * qg[..., :2], weight, seed)), 2)
    field = cv2.sepFilter2D(field, -1, kernel / kernel.sum(), kernel / kernel.sum(),
                            borderType=cv2.BORDER_REPLICATE)
    reach = split.sample(split.sample(field[..., 3], qg.shape[:2], 2), sig.shape, 4)
    light = fine[..., 2] / sig
    surround = smooth(.0005, .014, reach) * (1 - smooth(10, 16, light))
    # Keep the ordinary patch match on wide, coherent warm material. The
    # green support separates yellow-brown material from red/magenta spill.
    warm_material = smooth(.18, .42, wide[..., 0] / sig) * smooth(-.06, .025, -wide[..., 1] / sig)
    warm_material *= smooth(1.45, 1.65, light)
    # A wide sample near a bright mark can be dominated by its light.
    # Judge the warm rim independently, from resolved chroma and luminance.
    local_warmth = 1 - np.maximum(fine[..., 1], 0) / np.maximum(fine[..., 0], 1e-12)
    warm_rim = (smooth(4, 8, wide[..., 0] / sig) * smooth(1.2, 1.75, fine[..., 0] / sig)
                * smooth(2.7, 4, light) * smooth(0, .2, local_warmth))
    if not surround.any():
        return end, surround
    substrate = 1 - np.maximum(warm_material, warm_rim)
    bg = split.sample(field[..., :2] / np.maximum(field[..., 2:3], .02), sig.shape, 8)
    chroma = magnitude(fine[..., :2])
    snr = chroma / sig
    saturation = chroma / np.maximum(fine[..., 2], .7 * sig)
    keep_bright = smooth(.32, .64, saturation) * smooth(1.25, 3.5, snr)
    keep_dim = smooth(.46, 1.12, snr) * smooth(.34, .60, saturation) * smooth(.77, 1.5, light)
    dark = 1 - smooth(1.3, 3., light)
    neutral = (1 - .9 * dark[..., None]) * bg
    ink = end + dark[..., None] * (stock_uv - end)
    repair = neutral + np.maximum(keep_bright, keep_dim)[..., None] * (ink - neutral)
    resolved = end + (surround * substrate)[..., None] * (repair - end)
    return resolved + (surround * warm_rim)[..., None] * (stock_uv - resolved), surround


def subtractive_delta(before, base, wanted):
    """Keep CN inside the stock chroma radius throughout the live blend."""
    limited = wanted * np.minimum(1, magnitude(before) / np.maximum(magnitude(wanted), 1e-20))[..., None]
    delta = limited - before
    dot = lambda a, b: np.sum(a * b, axis=-1)
    outward = np.maximum(dot(base, delta), 0)
    delta -= (outward / np.maximum(dot(base, base), 1e-30))[..., None] * base
    return delta * np.clip(-2 * dot(before, delta) / np.maximum(dot(delta, delta), 1e-30), 0, 1)[..., None]


def finish_cn(stock, base, uv, end, fine, sig, wide, env, marked):
    # Patch matching can agree on a broad red bias at the read-noise floor.
    # Remove only the positive red component, retaining luminance.
    red = np.array([.5, .8660254], np.float32)
    floor_amount = (1 - smooth(.75, 1.2, fine[..., 2] / sig)) * ((env > 0) | (marked > 0))
    u, v = np.moveaxis(wide / sig[..., None], -1, 0)
    dim_red = smooth(.13, .22, u) * smooth(.015, .07, v) * smooth(0, .1, u - .65 * v)
    dim_red *= 1 - smooth(.015, .10, marked)
    read_floor = .74 * floor_amount * (1 - dim_red) * smooth(-.055, .1, (fine[..., :2] @ red) / sig)
    end = end - (read_floor * np.maximum(end @ red, 0))[..., None] * red
    end += (.45 * floor_amount * dim_red)[..., None] * (uv - end)
    delta = subtractive_delta(uv, base @ CHROMA.T, end) @ RGB_FROM_CHROMA
    # Existing signed read-noise pixels do not pin neighbouring channels.
    return split._bounded(stock, delta, np.all(stock >= 0, axis=-1, keepdims=True))


def chroma_nlm(stock, shift, qvar, *, base=None):
    """CNLM-r4s2 with separate dim-colour and lettering coherence checks."""
    y = stock @ LUMA + shift
    uv = stock @ CHROMA.T
    if base is None:
        base = stock
    q = split.pool(np.dstack((uv, y)), 4)
    qg = split.box(q, 1)
    qstd = np.sqrt(np.maximum(qvar, 1e-20))
    def lift(array, scale=4):
        return split.sample(array, y.shape, scale)

    sig = np.maximum(lift(qstd), 1e-10)
    lo, hi = [], []
    for k in range(2):
        hi.append(dilate(qg[..., k], 1))
        lo.append(-dilate(-qg[..., k], 1))
    edge = dilate(np.hypot(hi[0] - lo[0], hi[1] - lo[1]), 3)
    fine = lift(qg)
    env = (1 - smooth(8.5, 15, fine[..., 2] / sig))
    env *= 1 - smooth(9, 16, lift(dilate(q[..., 2], 2)) / sig)
    env *= 1 - smooth(2.5, 5, lift(edge) / sig)
    bg = lift(split.box(split.pool(qg[..., :2], 2), 8), 8)
    if not env.any():
        end, marked = mark_surround(uv, uv, fine, sig, qg, qstd, bg)
        return finish_cn(stock, base, uv, end, fine, sig, bg, env, marked)

    q_nlm = tukey_nlm(q[..., :2], qg, qstd, 3, .62)
    e = split.pool(np.dstack((q_nlm, q[..., 2])), 2)
    eg = np.dstack((e[..., :2], split.box(e[..., 2], 1)))
    estd = np.sqrt(np.maximum(split.pool(qvar, 2), 1e-20))
    e_nlm = tukey_nlm(e[..., :2], eg, estd, 4, .40)
    q_clean = split.sample(e_nlm, q.shape[:2], 2)

    local = split.box(uv, 1)
    sy = np.maximum(.9 * sig + .10 * np.maximum(y, 0), 1e-7)
    sc = np.maximum(.35 * sig + .08 * magnitude(local), 1e-7)
    target = np.zeros_like(uv)
    weight = np.zeros_like(y)
    for idx, area in split.neighbours(y.shape, q_clean, 4):
        d2 = ((y - q[idx][..., 2]) / sy) ** 2 + np.sum(((local - q[idx][..., :2]) / sc[..., None]) ** 2, axis=-1)
        tap = area / (1 + d2) ** 2
        target += q_clean[idx] * tap[..., None]
        weight += tap
    target /= np.maximum(weight[..., None], 1e-12)
    dim = lift(split.box(q[..., :2], 3))
    direction = dim / np.maximum(magnitude(dim)[..., None], 1e-9)
    def dot(a, b):
        return np.sum(a * b, axis=-1)

    trust_dim = smooth(.36, .62, magnitude(dim) / sig)
    trust_dim *= smooth(.28, .48, dot(dim - bg, direction) / np.maximum(magnitude(dim), sig))
    delta = target - uv
    delta += (trust_dim * dot(dim - target, direction))[..., None] * direction

    direction = local / np.maximum(magnitude(local)[..., None], 1e-9)
    support = np.maximum(dot(dim - bg, direction), 0) / sig
    ink = smooth(1.1, 2, np.maximum(dot(direction, fine[..., :2]), 0) / sig)
    ink *= smooth(.12, .30, dot(fine[..., :2] - bg, direction) / np.maximum(magnitude(fine[..., :2]), sig))
    ink *= smooth(.125, .25, support)
    delta -= (ink * dot(delta, direction))[..., None] * direction
    stroke = smooth(2.4, 4.5, magnitude(local - bg) / sig)
    stroke *= smooth(.175, .35, support)

    # Small blue/cyan islands can fool the dim-colour guard even when
    # there is no edge. Restore the broad background tint only when it
    # does not support the excess blue and the region is very dark. The
    # wide tint can include a bright light across an edge. Accept it as
    # a replacement only if the edge-aware local match corroborates it.
    light = lift(split.box(q[..., 2], 2)) / sig
    isolated_blue = smooth(.10, .30, (bg[..., 0] - dim[..., 0]) / sig)
    isolated_blue *= (1 - smooth(.15, .42, -bg[..., 0] / sig)) * (1 - smooth(.8, 2.8, light))
    isolated_blue *= 1 - smooth(.5, 1.5, magnitude(bg - target) / sig)
    end = uv + (.98 * (1 - stroke))[..., None] * delta
    end += (bg - end) * isolated_blue[..., None]
    cast = smooth(.045, .13, (bg[..., 1] - 1.25 * np.abs(bg[..., 0])) / sig)
    weak_tint = .9 * (1 - smooth(.70, 1.2, light))
    weak_tint *= (1 - smooth(.45, .92, magnitude(fine[..., :2]) / sig)) * cast
    end *= 1 - weak_tint[..., None]
    end, marked = mark_surround(uv, uv + env[..., None] * (end - uv), fine, sig, qg, qstd, bg)
    return finish_cn(stock, base, uv, end, fine, sig, bg, env, marked)
