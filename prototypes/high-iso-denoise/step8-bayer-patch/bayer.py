"""Joint, signed float Bayer patch experiments. All distances use RAW noise units."""

import cv2
import numpy as np


def pack(sensor):
    h, w = sensor.shape
    return np.ascontiguousarray(sensor.reshape(h//2, 2, w//2, 2)
                                .transpose(0, 2, 1, 3).reshape(h//2, w//2, 4))


def unpack(phases):
    h, w, _ = phases.shape
    return np.ascontiguousarray(phases.reshape(h, w, 2, 2).transpose(0, 2, 1, 3)
                                .reshape(h*2, w*2))


def variance(phases, noise):
    # Estimate the shot term from a lightly smoothed signed pilot, not from
    # the very excursion the patch match is trying to classify.
    return np.maximum(cv2.GaussianBlur(phases, (0, 0), 2), 0) * noise[:, 0] + noise[:, 1]


def distances(pilot, var, search, radius):
    """Stream mean squared patch differences, in pairwise noise units."""
    h, w = pilot.shape[:2]
    p = cv2.copyMakeBorder(pilot, search, search, search, search, cv2.BORDER_REFLECT_101)
    v = cv2.copyMakeBorder(var, search, search, search, search, cv2.BORDER_REFLECT_101)
    average = np.full((1, 4), .25, np.float32)
    for dy in range(-search, search + 1):
        for dx in range(-search, search + 1):
            if dy == dx == 0:
                continue
            sy, sx = search + dy, search + dx
            view = np.s_[sy:sy+h, sx:sx+w]
            diff = pilot - p[view]
            np.square(diff, out=diff)
            diff /= .5 * (var + v[view])
            cost = cv2.boxFilter(cv2.transform(diff, average), -1, (2*radius+1,)*2)
            yield dy, dx, cost, p[view]


def nlm(phases, noise, *, h=1.05, search=20, radius=2):
    num, den = phases.copy(), np.ones(phases.shape[:2], np.float32)
    for _, _, cost, shifted in distances(phases, variance(phases, noise), search, radius):
        # Expected pair distance on identical structure is 2 sigma².
        weight = np.exp(-np.maximum(cost - 2, 0) / (h*h))
        num += weight[..., None] * shifted
        den += weight
    return num / den[..., None]


def groups(pilot, var, *, search, radius, count, stride, expected):
    """Top local nonoverlapping query matches at regularly spaced anchors."""
    h, w = pilot.shape[:2]
    yy, xx = np.meshgrid(np.arange(0, h, stride), np.arange(0, w, stride), indexing="ij")
    yy, xx = yy.ravel(), xx.ravel()
    offsets = [(y, x) for y in range(-search, search+1) for x in range(-search, search+1)
               if max(abs(y), abs(x)) > 2*radius]
    costs = np.empty((len(yy), len(offsets)), np.float32, order="F")
    i = 0
    for dy, dx, cost, _ in distances(pilot, var, search, radius):
        if max(abs(dy), abs(dx)) <= 2*radius:
            continue
        valid = ((yy+dy >= 0) & (yy+dy < h) & (xx+dx >= 0) & (xx+dx < w))
        costs[:, i] = np.where(valid, cost[yy, xx], np.inf)
        i += 1
    top = np.argpartition(costs, count-2, axis=1)[:, :count-1].copy()
    picked = np.take_along_axis(costs, top, axis=1)
    # Do not force unrelated patches into unique edges. Below the threshold,
    # rank only by distance. Replacing rejected matches with the query is
    # avoided so repeated samples cannot dominate overlap aggregation.
    use = picked <= expected
    shift = np.asarray(offsets)[top]
    y, x = yy[:, None] + shift[..., 0], xx[:, None] + shift[..., 1]
    y = np.column_stack((yy, np.where(use, y, yy[:, None])))
    x = np.column_stack((xx, np.where(use, x, xx[:, None])))
    return y, x, np.column_stack((np.ones(len(yy), bool), use))


def bayes_pass(phases, pilot, var, search, radius, count, stride, *, first):
    guide = phases if first else pilot
    matcher = cv2.GaussianBlur(phases, (0, 0), .8) if first else pilot
    y, x, used = groups(matcher, var, search=search, radius=radius, count=count,
                        stride=stride, expected=1.1)
    py, px = np.mgrid[-radius:radius+1, -radius:radius+1].reshape(2, -1)
    h, w = phases.shape[:2]
    output, weights = np.zeros_like(phases), np.zeros((h, w), np.float32)
    for start in range(0, len(y), 192):
        batch = slice(start, start+192)
        yy, xx = y[batch, :, None]+py, x[batch, :, None]+px
        inside = (yy >= 0) & (yy < h) & (xx >= 0) & (xx < w)
        yy, xx = yy.clip(0, h-1), xx.clip(0, w-1)
        good = used[batch, :, None, None]
        n = np.maximum(good.sum(axis=1, keepdims=True), 1).astype(np.float32)
        observed = phases[yy, xx]
        group_guide = guide[yy, xx]
        mu = (group_guide * good).sum(axis=1, keepdims=True) / n
        # Common diagonal preconditioner within a group, including distinct
        # greens. Covariance can then couple spatial positions and phases.
        sigma = np.sqrt((var[yy, xx] * good).sum(axis=1, keepdims=True) / n)
        z = (((group_guide - mu) / sigma) * good).reshape(len(yy), count, -1)
        centered = ((observed - mu) / sigma).reshape(z.shape)
        eig, u = np.linalg.eigh(z @ z.transpose(0, 2, 1) / np.maximum(n[..., 0] - 1, 1))
        # In a 100-dimensional patch with only 24 observations, pure
        # white noise already produces large sample eigenvalues. Shrink
        # below the noise-only Wishart upper edge in the noisy first pass.
        edge = (1 + np.sqrt(z.shape[-1] / np.maximum(n[..., 0, 0] - 1, 1)))**2
        signal = np.maximum(eig - edge, 0) if first else np.maximum(eig, 0)
        # Work in the K×K Gram basis, which spans the same nonzero patch
        # covariance modes as the 100×100 feature matrix.
        v = u.transpose(0, 2, 1) @ z
        power = np.sum(v*v, axis=-1)
        win = signal / (signal + 1)
        coeff = np.divide(win, power, out=np.zeros_like(win), where=power > 1e-10)
        est = ((centered @ v.transpose(0, 2, 1) * coeff[:, None, :]) @ v).reshape(observed.shape)
        est = est * sigma + mu
        # A unique query has no empirical group to estimate. Keep its input
        # rather than falsely counting its own patch as evidence for shrinkage.
        est = np.where(n < 4, observed, est)
        keep = good[..., 0] & inside
        np.add.at(output, (yy[keep], xx[keep]), est[keep])
        np.add.at(weights, (yy[keep], xx[keep]), 1)
    return np.divide(output, weights[..., None], out=phases.copy(), where=weights[..., None] > 0)


def nlbayes(phases, noise, *, search=20, radius=2, count=24, stride=4):
    var = variance(phases, noise)
    pilot = bayes_pass(phases, phases, var, search, radius, count, stride, first=True)
    return bayes_pass(phases, pilot, var, search, radius, count, stride, first=False)


def reconcile_greens(phases, noise, green):
    """Remove a slowly varying G1/G2 offset, not the spatial green slope."""
    green = np.asarray(green)
    g1, g2 = green
    mean = .5*(phases[..., g1] + phases[..., g2])
    dy, dx = np.gradient(cv2.GaussianBlur(mean, (0, 0), .8))
    iy, ix = divmod(g1, 2)
    jy, jx = divmod(g2, 2)
    expected = .5*((iy-jy)*dy + (ix-jx)*dx)
    excess = phases[..., g1] - phases[..., g2] - expected
    mismatch = cv2.GaussianBlur(excess, (0, 0), .8)
    var = np.maximum(mean, 0)*noise[green, 0].mean() + noise[green, 1].mean()
    # High contrast edges can legitimately differ across the diagonal.
    # Retain their samples instead of relying on a first-order predictor.
    keep = np.clip(2 - np.hypot(dx, dy)/np.sqrt(var), 0, 1)
    shift = .5*keep*mismatch
    out = phases.copy()
    out[..., g1] -= shift
    out[..., g2] += shift
    return out
