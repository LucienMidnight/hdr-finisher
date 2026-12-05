"""Source-grid refinement. Only one haloed tile of floating-point data is live."""
import cv2
import numpy as np


def guided(gray, proposal, radius=8, eps=.003):
    def mean(x):
        return cv2.blur(x, (2 * radius + 1,) * 2, borderType=cv2.BORDER_REFLECT)
    i, p = mean(gray), mean(proposal)
    a = (mean(gray * proposal) - i * p) / (mean(gray * gray) - i * i + eps)
    return np.clip(mean(a) * gray + mean(p - a * i), 0, 1)


def tiles(rgb, proposal, tile=512, radius=8):
    """Yield nonoverlapping cores, each computed from a 2-radius overlap/halo.

    The half-pixel map is global, so adjacent tiles sample the same proxy grid.
    Float working sets are bounded independent of source size. Rounding is
    identical for all candidates and quantizes accepted coverage only once.
    """
    h, w = rgb.shape[:2]
    ph, pw = proposal.shape
    halo = 2 * radius
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            y1, x1 = min(y + tile, h), min(x + tile, w)
            ya, yb, xa, xb = max(0, y-halo), min(h, y1+halo), max(0, x-halo), min(w, x1+halo)
            mx = (np.arange(xa, xb, dtype=np.float32) + .5) * (pw / w) - .5
            my = (np.arange(ya, yb, dtype=np.float32) + .5) * (ph / h) - .5
            coarse = proposal[
                max(0, int(np.floor(my[0]))):min(ph, int(np.floor(my[-1])) + 2),
                max(0, int(np.floor(mx[0]))):min(pw, int(np.floor(mx[-1])) + 2),
            ]
            first = coarse[0, 0]
            if np.all(coarse == first):
                chunk = np.full((y1-y, x1-x), np.uint16(np.rint(first*65535)))
            else:
                coords = np.meshgrid(mx, my)
                interp = cv2.remap(proposal, *coords, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
                if radius:
                    gray = cv2.cvtColor(rgb[ya:yb, xa:xb], cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
                    interp = guided(gray, interp, radius)
                core = interp[y-ya:y1-ya, x-xa:x1-xa]
                chunk = np.rint(core * 65535).astype(np.uint16)
            yield (slice(y, y1), slice(x, x1)), chunk


def full_refine(rgb, proposal, radius=8, tile=512):
    coverage = np.empty(rgb.shape[:2], dtype=np.uint16)
    proposal = proposal.astype(np.float32, copy=False)
    for roi, alpha in tiles(rgb, proposal, tile=tile, radius=radius):
        coverage[roi] = alpha
    return coverage


def extend_edges(alpha, rgb, depth=96, probes=8, max_rgb_delta=20):
    """Try continuing nearby strongly selected sky to the frame boundary.

    This is a generic candidate, not a label-based fix. A ray is filled only
    when it reaches a confident run and the guide along the entire ray remains
    close to that run's RGB. Corners run after the horizontal border.
    """
    count = 0
    for a, guide in ((alpha, rgb), (alpha[::-1], rgb[::-1]),
                     (alpha.T, rgb.transpose(1, 0, 2)),
                     (alpha.T[::-1], rgb.transpose(1, 0, 2)[::-1])):
        near = a[:min(depth+probes, a.shape[0])]
        if len(near) < probes:
            continue
        strong = near >= 49152
        strong_run = np.lib.stride_tricks.sliding_window_view(strong, probes, axis=0).all(axis=-1)
        limit = strong_run.argmax(axis=0)
        columns = np.arange(a.shape[1])
        valid = strong_run.any(axis=0) & (limit <= depth) & (a[0] < 32768)
        colors = guide[:len(near)].astype(np.int16)
        anchor = colors[limit, columns]
        close = np.abs(colors - anchor).max(axis=-1) <= max_rgb_delta
        path = np.arange(len(near))[:, None] < limit
        fill = path & valid & (close | ~path).all(axis=0)
        count += int(np.count_nonzero(fill & (near < 32768)))
        near[fill] = 65535
    return count


def ev(rgb, coverage, stops):
    val = rgb.astype(np.float32) / 255
    linear = np.where(val <= .04045, val / 12.92, ((val+.055)/1.055)**2.4)
    linear = (linear * np.exp2(stops * coverage.astype(np.float32) / 65535)[..., None]).clip(0, 1)
    srgb = np.where(linear <= .0031308, 12.92*linear, 1.055*linear**(1/2.4)-.055)
    return np.rint(srgb*255).astype(np.uint8)
