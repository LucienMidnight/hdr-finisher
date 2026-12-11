"""Deep Clean CPU scene stages, ported from the qualified Step 13 reference.

These are the native post-demosaic stages. Inputs include the same aligned
halo as the Grade shader, not a resized photo or a generic Fine Grain solve.
"""
import cv2
import numpy as np

from . import denoise_adaptive as ad, denoise_clean_split as split
from .denoise_high_iso import coarse_band_sigmas

SPECK = {"high": (4.5, 1.)}
DIRECTIONS = ((0, 1), (1, 1), (1, 0), (1, -1))
ANNULUS = tuple((dy, dx) for dy in range(-4, 5) for dx in range(-4, 5)
                if 10 <= dy*dy+dx*dx <= 17)

def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x*x*(3-2*x)


def rgb_with_chroma(rgb, original, target, luma, opponent):
    correction = (target - original) @ opponent
    correction -= ((correction @ luma)/luma.sum())[..., None]
    return rgb + correction


def median_chroma(c, size):
    return np.stack([cv2.medianBlur(channel, size) for channel in c.transpose(2, 0, 1)], axis=-1)


def guided_chroma(y, c, noise, radius, range_sigma):
    """Joint bilateral over a small window with luma and median chroma guides."""
    # A little pooling keeps high-frequency Y grain out of the colour weights.
    guide_y = cv2.GaussianBlur(y, (0, 0), .7)
    guide_c = median_chroma(c, 3)
    guide = np.dstack((guide_y, guide_c))
    inv_sigma = 1 / np.maximum(noise[..., None] * np.array([range_sigma, 4., 4.], np.float32), 1e-10)
    border = cv2.BORDER_REFLECT_101
    padded = cv2.copyMakeBorder(guide, radius, radius, radius, radius, border)
    padded_c = cv2.copyMakeBorder(c, radius, radius, radius, radius, border)
    weight_sum = np.zeros_like(y)
    total = np.zeros_like(c)
    h, w = y.shape
    for j in range(2*radius+1):
        for i in range(2*radius+1):
            other = padded[j:j+h, i:i+w]
            distance = (other-guide)*inv_sigma
            spatial = ((i-radius)**2 + (j-radius)**2) / (radius*.67)**2
            weight = np.exp(-.5*(np.sum(distance*distance, axis=-1) + spatial))
            total += weight[..., None]*padded_c[j:j+h, i:i+w]
            weight_sum += weight
    return total/weight_sum[..., None]


def magnitude(v):
    return np.sqrt(np.sum(v*v, axis=-1))


def blur(field, scale):
    return cv2.GaussianBlur(field, (0, 0), scale)


def gradients(field):
    return tuple(cv2.Sobel(field, -1, dx, dy, ksize=3, scale=1/8)
                 for dx, dy in ((1, 0), (0, 1)))


def edge_structure(y, c, sigma):
    """Use both brightness and colour to find coherent, including isoluminant, edges."""
    feature = blur(np.dstack((1.5*y, c)), 1.25)
    dx, dy = gradients(feature)
    xx, xy, yy = (blur(np.sum(a*b, axis=-1), 1.4)
                  for a, b in ((dx, dx), (dx, dy), (dy, dy)))
    strength = np.hypot(xx-yy, 2*xy)
    coherence = strength / np.maximum(xx+yy, 1e-20)
    slope = np.sqrt(.5*(xx+yy+strength)) / sigma
    angle = .5 * np.arctan2(2*xy, xx-yy)
    return slope, coherence, np.cos(angle), np.sin(angle)


def edge_guide(y, c, sigma, structure=None):
    slope, coherence, nx, ny = edge_structure(y, c, sigma) if structure is None else structure
    weight = smoothstep((slope-.16)/.24) * smoothstep((coherence-.45)/.30)
    return weight, nx, ny


def sample(field, x, y, dx, dy):
    return cv2.remap(field, x+dx, y+dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)


def fix_guarded_fringe(rgb, sigma, luma, opponent, structure):
    """Match Grade's full-strength guarded shoulder repair, seven pixels each way."""
    y, uv = rgb @ luma, rgb @ opponent.T
    amount, nx, ny = edge_guide(y, uv, sigma, structure)
    xx, yy = np.meshgrid(np.arange(y.shape[1], dtype=np.float32),
                         np.arange(y.shape[0], dtype=np.float32))
    pilot = blur(np.dstack((y, uv)), .85)
    left = sample(pilot, xx, yy, -7*nx, -7*ny)
    right = sample(pilot, xx, yy, 7*nx, 7*ny)
    chord = right[..., 1:] - left[..., 1:]
    along = np.sum((uv-left[..., 1:])*chord, axis=-1)
    t = np.clip(along / np.maximum(np.sum(chord*chord, axis=-1), 1e-20), 0, 1)
    projected = left[..., 1:] + t[..., None]*chord

    chroma = magnitude(uv)
    shrink = smoothstep((chroma-magnitude(projected)) / np.maximum(.05*chroma+.08*sigma, 1e-6))
    floor = 2*sigma + 1e-6
    saturation = chroma / (np.maximum(pilot[..., 0], 0) + floor)
    def shoulder_saturation(shoulder):
        return magnitude(shoulder[..., 1:]) / (np.maximum(shoulder[..., 0], 0) + floor)
    lower = np.minimum(shoulder_saturation(left), shoulder_saturation(right))
    shoulder_ok = smoothstep((saturation-lower) / np.maximum(.10*saturation, 1e-4))
    hi = np.maximum(left[..., 0], right[..., 0])
    ridge_ok = 1-smoothstep((pilot[..., 0]-hi) / np.maximum(.25*hi+2*sigma, 1e-5))
    correction = projected-uv
    excess = np.maximum(1-.08*sigma / np.maximum(magnitude(correction), 1e-12), 0)
    delta = ((amount*shrink*shoulder_ok*ridge_ok*excess)[..., None]*correction) @ opponent
    delta -= (delta @ luma / luma.sum())[..., None]
    scale = np.ones_like(rgb)
    np.divide(.999999*rgb, -delta, out=scale, where=(rgb >= 0) & (delta < 0))
    return rgb + np.minimum(1, scale.min(axis=-1))[..., None]*delta


def shifted(field, offsets):
    reach = max(max(abs(dy), abs(dx)) for dy, dx in offsets)
    h, w = field.shape[:2]
    pad = cv2.copyMakeBorder(field, reach, reach, reach, reach, cv2.BORDER_REFLECT_101)
    return [pad[reach+dy:reach+dy+h, reach+dx:reach+dx+w] for dy, dx in offsets]


def speck_evidence(mixed, sigma, luma, opponent):
    """Estimate supported colour and detect isolated departures in noise units."""
    y, c = mixed @ luma, mixed @ opponent.T
    # Use an annulus with radius 3–4 px. The interior may contain several
    # pixels influenced by the same Bayer-site impulse.
    neighbours = np.stack(shifted(c, ANNULUS))
    target = np.median(neighbours, axis=0)
    local_colour = np.median(magnitude(neighbours-target), axis=0)
    # The input estimate is pre-NLM. A residual floor prevents a quiet
    # post-NLM neighbourhood from classifying negligible colour as an impulse.
    noise = np.maximum(.05*sigma, 1.4826*local_colour)
    difference = c-target
    departure = magnitude(difference)
    z = departure / noise

    # A real bright/dark feature, or a brightness edge through the pixel,
    # protects its colour. Measure Y separately so no brightness is changed.
    soft_y = blur(y, .55)
    around_y = np.stack(shifted(soft_y, ANNULUS))
    local_y = np.median(around_y, axis=0)
    spread_y = np.median(np.abs(around_y-local_y), axis=0)
    y_point = np.abs(soft_y-local_y)
    y_edge = magnitude(np.stack(gradients(blur(y, 1.6)), axis=-1))
    in_luma = np.maximum.reduce([.85*sigma, 2.5*spread_y, .35*departure])
    point = y_point > in_luma
    edge = y_edge > np.maximum(.32*sigma, .70*spread_y)

    # Keep thin lines and their ends. A compact impulse has neither
    # opposite-side support nor two matching samples extending to 4 px.
    pairs = [(2*dy, 2*dx) for dy, dx in DIRECTIONS]
    signed = pairs + [(-dy, -dx) for dy, dx in pairs]
    near = [magnitude(neighbour-c) for neighbour in shifted(c, signed)]
    far = shifted(c, [(2*dy, 2*dx) for dy, dx in signed])
    through = [np.maximum(a, b) for a, b in zip(near[:4], near[4:], strict=True)]
    along = [np.maximum(a, magnitude(b-c)) for a, b in zip(near, far, strict=True)]
    support = np.minimum.reduce(through + along)
    direction = difference / np.maximum(departure[..., None], 1e-12)
    score = np.where(point | edge | (support <= 2*noise), 0., z)
    return score, np.where(point, 0., z), direction


def fix_specks(rgb, evidence, setting, luma, opponent):
    """Replace the chroma of impulses before the base cleanup can spread it."""
    score, cluster_score, direction = evidence
    threshold, amount = SPECK[setting]
    seeds = score > threshold
    blend = amount*smoothstep((score-threshold)/1.5)
    if setting == "high":
        # Adjacent seeds can share a one-pixel shoulder. Restore only a
        # weaker departure in the same direction, with no luma point of its own.
        count = cv2.boxFilter(seeds.astype(np.float32), -1, (3, 3), normalize=False)
        supported = cv2.boxFilter(direction*seeds[..., None], -1, (3, 3), normalize=False)
        dot = np.sum(direction*supported, axis=-1)
        shoulder = (count >= 2) & (dot >= .70*count) & ~seeds
        blend = np.maximum(blend, shoulder*smoothstep((cluster_score-2.5)/2))
    mask = blend > 0
    if not np.any(mask):
        return rgb, mask
    c = rgb @ opponent.T
    target = np.median([neighbour[mask] for neighbour in shifted(c, ANNULUS)], axis=0)
    original = c[mask]
    repaired = rgb.copy()
    repaired[mask] = rgb_with_chroma(rgb[mask], original, original+blend[mask, None]*(target-original),
                                     luma, opponent)
    return repaired, mask


def smooth_tangent(y, sigma, structure, *, strength):
    slope, coherence, nx, ny = structure
    amount = strength * smoothstep((slope - .12) / .20) * smoothstep((coherence - .30) / .35)
    amount *= 1 - .95 * smoothstep((slope - .55) / .35)
    x, yy = np.meshgrid(np.arange(y.shape[1], dtype=np.float32),
                        np.arange(y.shape[0], dtype=np.float32))
    offsets = (-2.2, -1.1, 0, 1.1, 2.2)
    taps = [sample(y, x, yy, -ny * s, nx * s) if s else y for s in offsets]
    median = np.median(taps, axis=0)
    scale = np.maximum(1.8 * sigma, .025 * np.abs(y) + 1e-5)
    numerator = np.zeros_like(y)
    density = np.zeros_like(y)
    for s, tap in zip(offsets, taps, strict=True):
        weight = np.exp(-.5 * ((s / (2.2 * .65)) ** 2 + ((tap - median) / scale) ** 2))
        numerator += weight * tap
        density += weight
    return y + amount * (numerator / density - y)


def chroma_lowpass(values, guide, noise, step):
    """Separable 5-tap B3 with the same chromaticity guide on both axes."""
    scale2 = (.08 + 3 * noise) ** 2
    for axis, size in enumerate(values.shape[:2][::-1]):
        positions = np.arange(size)
        numerator = np.zeros_like(values)
        density = np.zeros(values.shape[:2], dtype=np.float32)
        for offset, space in zip(range(-2, 3), ad.B3, strict=True):
            q = np.abs(positions + offset * step)
            q = np.minimum(q, 2 * (size - 1) - q)
            diff = np.take(guide, q, axis=1-axis) - guide
            weight = space / (1 + np.sum(diff * diff, axis=-1) / scale2) ** 2
            numerator += weight[..., None] * np.take(values, q, axis=1-axis)
            density += weight
        values = numerator / density[..., None]
    return values


def repair_colour(rgb, denoised, model, luma, opponent, *, step4=4, extras=False, tangents=None):
    y = rgb @ luma
    c = rgb @ opponent.T
    variance = split._variance(split._b3(split._b3(denoised @ luma, 1), 2), model)
    qvar = split.pool(variance, 4)
    sigmas = coarse_band_sigmas(model)

    def correction(band, var, level, radius):
        power = split.box(band * band, radius)
        noise = (2 * sigmas[level - 2]) ** 2 * var[..., None]
        den = np.maximum(power, 1e-20)
        full = np.maximum(power - noise, 0) / den
        delta = band * (full - 1)
        extra = band * (np.maximum(power - 4 * noise, 0) / den - full) if extras else None
        return delta, extra

    light = np.maximum(split.box(y, 1), 0) + 2 * split.sample(np.sqrt(qvar), y.shape, 4) + 1e-7
    native_c = c / light[..., None]
    hy, qy = split.pool(y, 2), split.pool(y, 4)
    hc, qc = split.pool(native_c, 2), split.pool(native_c, 4)
    residual = qc - split.box(qc, 1)
    noise = np.maximum(1.25 * split.box(np.hypot(residual[..., 0], residual[..., 1]), 4), .004)
    hnoise = split.sample(noise, hc.shape[:2], 2)

    half = split.pool(c, 2)
    low = chroma_lowpass(half, hc, hnoise, 2)
    half_delta, half_extra = correction(half - low, split.pool(variance, 2), 2, 2)
    quarter = split.pool(low, 2)
    low = chroma_lowpass(quarter, qc, noise, 2)
    q3, q3_extra = correction(quarter - low, qvar, 3, 1)
    q4, q4_extra = correction(low - chroma_lowpass(low, qc, noise, step4), qvar, 4, 1)

    def lift(h, q):
        return (split._lift(h, y, native_c, hy, hc, hnoise, 2)
                + split._lift(q, y, native_c, qy, qc, noise, 4))

    def chroma_rgb(delta):
        result = delta @ opponent
        return result - ((result @ luma) / luma.sum())[..., None]

    clean = split._bounded(rgb, chroma_rgb(lift(half_delta, q3 + q4)), rgb >= 0)
    if tangents is not None:
        default_y, refined_y = tangents
        clean += ((default_y - y) / luma.sum())[..., None]
    if not extras:
        return clean
    # The extra smooth is a small guided spatial pass on native values, with
    # separate weights so strong colour edges do not soften with luminance.
    values = np.dstack((y, c))
    guide = np.dstack((y, native_c))
    pad = lambda v: cv2.copyMakeBorder(v, 2, 2, 2, 2, cv2.BORDER_REPLICATE)
    padded, padded_guide = pad(values), pad(guide)
    scale = np.maximum(2.5 * np.sqrt(split._variance(y, model)), .01 * np.abs(y) + 1e-5)
    h, w = y.shape
    if tangents is None:
        default_y = refined_y = y
    refined_pad = pad(refined_y)
    refined_scale = np.maximum(2.5 * np.sqrt(split._variance(refined_y, model)), .01 * np.abs(refined_y) + 1e-5)
    chroma_sum = np.zeros_like(c)
    chroma_density = np.zeros_like(y)
    y_sum = np.zeros_like(y)
    y_density = np.zeros_like(y)
    best = np.zeros_like(y)
    for row, wy in enumerate(ad.B3):
        for col, wx in enumerate(ad.B3):
            diff = padded_guide[row:row+h, col:col+w] - guide
            dy, dc = diff[..., 0] / scale, diff[..., 1:] / .08
            yw = wy * wx / (1 + dy * dy) ** 2
            cw = yw / (1 + np.sum(dc * dc, axis=-1))
            chroma_density += cw
            chroma_sum += cw[..., None] * padded[row:row+h, col:col+w, 1:]
            if tangents is None or (row, col) != (2, 2):
                sample_y = refined_pad[row:row+h, col:col+w]
                diff_y = (sample_y - refined_y) / refined_scale
                weight_y = wy * wx / (1 + diff_y * diff_y) ** 2
                y_density += weight_y
                y_sum += weight_y * sample_y
                np.maximum(best, weight_y, out=best)
    if tangents is not None:
        center = np.minimum(ad.B3[2] ** 2, np.maximum(best, 1e-12))
        y_density += center
        y_sum += center * refined_y
    extra_y = (refined_y - default_y + .85 * (y_sum / y_density - refined_y)) / luma.sum()
    extra_c = chroma_rgb(.65 * (chroma_sum / chroma_density[..., None] - c) + lift(half_extra, q3_extra + q4_extra))
    return clean, extra_y, split._bounded(clean, extra_c, clean >= 0) - clean
