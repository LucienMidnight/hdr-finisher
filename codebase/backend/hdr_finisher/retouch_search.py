"""One deterministic proposal stream consumed by CPU and GPU Jacobi search."""
import numpy as np


def proposals(settings, shape, sources, count):
    rng = np.random.Generator(np.random.PCG64(settings.seed))
    initial = sources[rng.integers(len(sources), size=count)]
    phases = []
    for iteration in range(settings.iterations):
        direction = 1 if iteration % 2 == 0 else -1
        turn = [(1 if direction > 0 else 3, None), (2 if direction > 0 else 4, None)]
        turn.append((5, sources[rng.integers(len(sources), size=count)]))
        radius = max(shape)
        while radius >= 1:
            turn.append((6, rng.integers(-radius, radius + 1, size=(count, 2))))
            radius //= 2
        phases.append(turn)
    return initial, phases


def _has_texture(image, ring):
    """Distinguish local variation from a smooth slope or curved highlight."""
    first = second = 0.
    for axis in (0, 1):
        values = np.moveaxis(image, axis, 0)
        known = np.moveaxis(ring, axis, 0)
        triples = known[:-2] & known[1:-1] & known[2:]
        slopes = np.diff(values, axis=0)
        left, right = slopes[:-1][triples], slopes[1:][triples]
        first += np.sum(left**2 + right**2)
        second += np.sum((left - right)**2)
    # Leave gradual changes to the existing quadratic continuation.
    return second > .05 * first


def seed_texture(guide, defect, excluded, settings, field, lookup, checkpoint):
    """Continue overlapping clean patches inward before CPU or GPU refinement.

    Work at the bounded search resolution. The field and guide are the
    existing initial estimates, never a second repair or a larger search.
    """
    from .retouch import MAX_TEXTURE_EDGE, _box_sum

    ys, xs = np.nonzero(defect)
    if max(np.ptp(ys), np.ptp(xs)) + 1 <= MAX_TEXTURE_EDGE:
        return  # The small-spot pass already searches for a single donor.
    radius = settings.patch_radius
    ring = (_box_sum(defect, 2 * radius + 2) > 0) & ~excluded
    if not _has_texture(guide, ring):
        return

    # A 9x9 core plus the complete PatchMatch margin. Even the outermost
    # vote in a copied core must have a clean source neighbourhood.
    half = 4
    step = 2 * half + 1
    r = radius + half
    h, w = defect.shape
    if min(h, w) <= 2 * r:
        return
    valid = _box_sum(excluded, r) == 0
    centres = np.argwhere(valid[r:-r, r:-r]) + r
    if not len(centres):
        return
    checkpoint()
    if len(centres) > 512:
        rng = np.random.Generator(np.random.PCG64(settings.seed))
        centres = centres[rng.choice(len(centres), 512, replace=False)]
    dy, dx = np.mgrid[-r:r+1, -r:r+1].reshape(2, -1)
    samples = guide[centres[:, 0, None] + dy, centres[:, 1, None] + dx]
    core = (abs(dy) <= half) & (abs(dx) <= half)
    blocks = np.unique(np.stack((ys, xs), axis=1) // step, axis=0) * step + half
    by, bx = blocks[:, 0, None] + dy, blocks[:, 1, None] + dx
    inside = (by >= 0) & (bx >= 0) & (by < h) & (bx < w)
    by, bx = by.clip(0, h - 1), bx.clip(0, w - 1)

    # Grow from the best constrained boundary. Newly matched pixels can
    # guide the next tile but never become candidates for a donor.
    known = ~excluded
    remaining = np.ones(len(blocks), bool)
    for _ in blocks:
        checkpoint()
        overlap = inside & known[by, bx]
        counts = overlap.sum(axis=1) * remaining
        i = counts.argmax()
        if counts[i] < 4:
            break
        remaining[i] = False
        y, x = by[i], bx[i]
        match = overlap[i]
        difference = samples[:, match] - guide[y[match], x[match]]
        dc = difference.mean(axis=1)
        # Favour matching structure while penalising large colour shifts.
        score = np.mean((difference - dc[:, None])**2, axis=(1, 2)) + .25 * np.mean(dc**2, axis=1)
        best = score.argmin()
        fill = core & inside[i] & defect[y, x]
        guide[y[fill], x[fill]] = samples[best, fill] - dc[best]
        known[y[fill], x[fill]] = True
        field[lookup[y[fill], x[fill]]] = centres[best] + np.stack((dy[fill], dx[fill]), axis=1)
