"""Scene-linear, luminance-preserving edge and impulse trials."""

import cv2
import numpy as np

from controls import rgb_with_chroma, smoothstep


FRINGE = {
    "median-low": (.55, 2.5),
    "median-high": (.95, 4.),
    "shoulders-low": (.65, 5.),
    "shoulders-high": (1., 7.),
}
SPECK = {"low": (6., .80), "high": (4.5, 1.)}
DIRECTIONS = ((0, 1), (1, 1), (1, 0), (1, -1))
ANNULUS = tuple((dy, dx) for dy in range(-4, 5) for dx in range(-4, 5)
                if 10 <= dy*dy+dx*dx <= 17)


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


def fix_fringe(rgb, sigma, setting, luma, opponent, *, structure=None):
    """Repair chroma where a coherent edge can supply neighbouring evidence."""
    amount, radius = FRINGE[setting]
    y, c = rgb @ luma, rgb @ opponent.T
    weight, nx, ny = edge_guide(y, c, sigma, structure)
    xx, yy = np.meshgrid(np.arange(y.shape[1], dtype=np.float32), np.arange(y.shape[0], dtype=np.float32))
    if setting.startswith("median"):
        # A median along the edge rejects one or two inconsistent chroma
        # samples without deliberately mixing opposite sides of the edge.
        tx, ty = -ny*radius, nx*radius
        values = [sample(c, xx, yy, tx*step, ty*step) for step in (-1, -.5, .5, 1)]
        target = np.median([*values, c], axis=0)
    else:
        # Restrict the edge chroma to the segment between its two shoulders.
        # Keep the pixel's projection along that segment, so the edge can
        # retain its position and full colour contrast.
        pilot = blur(c, .85)
        dx, dy = nx*radius, ny*radius
        left, right = (sample(pilot, xx, yy, dx*sign, dy*sign) for sign in (-1, 1))
        chord = right-left
        distance = np.sum((c-left)*chord, axis=-1)
        length_sq = np.sum(chord*chord, axis=-1)
        t = np.clip(distance / np.maximum(length_sq, 1e-20), 0, 1)
        projection = left+t[..., None]*chord
        # Keep a small noise allowance around the line segment.
        correction = projection-c
        excess = np.maximum(1-.08*sigma / np.maximum(magnitude(correction), 1e-12), 0)
        target = c + excess[..., None]*correction
    return rgb_with_chroma(rgb, c, c + (amount*weight)[..., None]*(target-c), luma, opponent)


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
