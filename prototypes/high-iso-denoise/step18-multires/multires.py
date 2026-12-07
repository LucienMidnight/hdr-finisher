"""Coarse outer-ring Bayer NLM. This module is only used by the offline study."""

import cv2
import numpy as np

import bayer
from pilot import PilotDistance, accumulate, shifted_slice
from sweep import H, Weighted, project_y


def average2(x):
    h, w, channels = x.shape
    return x.reshape(h//2, 2, w//2, 2, channels).mean(axis=(1, 3))


def halfgrid_area(search, near):
    """Split odd offsets equally between adjacent even representatives."""
    def axis(radius):
        centres = 2*np.arange(-search//2, search//2+1)
        return sum(weight*(np.abs(centres + dx) <= radius)
                   for dx, weight in ((-1, .5), (0, 1.), (1, .5)))

    outer, inner = axis(search), axis(near)
    return np.outer(outer, outer) - np.outer(inner, inner)


def empty_totals(phases, y, hc2, hl2, search, *, self_weight):
    return (Weighted(phases.copy() if self_weight else np.zeros_like(phases),
                     np.full_like(y, self_weight), hc2, search),
            Weighted(y.copy() if self_weight else np.zeros_like(y),
                     np.full_like(y, self_weight), hl2, search))


def accumulate_offsets(phases, var, project, recipe, gate, guide, search, totals, areas=None):
    y = project_y(phases, project)
    yp = cv2.copyMakeBorder(y, *([search]*4), cv2.BORDER_REFLECT_101)
    for dy, dx, cost, shifted in bayer.distances(phases, var, search, recipe.radius):
        reach = max(abs(dy), abs(dx))
        active = [(c, light, 1. if areas is None else areas[near][dy+search, dx+search])
                  for near, (c, light) in totals.items() if areas is not None or near >= reach]
        active = [(c, light, mass) for c, light, mass in active if mass]
        if not active:
            continue
        independent, mean, _ = guide.costs(dy, dx, colour=False)
        gate_exponent = np.maximum(mean - gate.deadzone*independent, 0.) / gate.h**2
        excess = np.maximum(cost - 2, 0.)
        ys = yp[shifted_slice(y.shape, search, dy, dx)]
        for c, light, mass in active:
            bias = gate_exponent if mass == 1. else gate_exponent - np.float32(np.log(mass))
            accumulate(c, excess/c.h_squared + bias, shifted)
            accumulate(light, excess/light.h_squared + bias, ys)


class CoarsePilot(PilotDistance):
    def __init__(self, fine, var, search, kernel):
        # Neighbouring pilot samples share noise. Use effective kernel energy.
        self.image = average2(fine.image)
        self.var = var * np.float32(np.sum(kernel**2)**2)
        self.search, self.sigma = search, fine.sigma/2
        self.padded = cv2.copyMakeBorder(self.image, *([search]*4), cv2.BORDER_REFLECT_101)
        self.padded_var = cv2.copyMakeBorder(self.var, *([search]*4), cv2.BORDER_REFLECT_101)
        self.average = fine.average


def lift_far(far, guide, guide2, var, vavg, k, k2, gate):
    """Lift only outer-ring weighted sums, with the fine Step 13 pilot."""
    c, y = far
    coarse = np.dstack((c.numerator, c.denominator, y.numerator, y.denominator))
    h, w = guide.image.shape[:2]
    lifted = np.empty((h, w, coarse.shape[2]), np.float32)
    yy, xx = np.ogrid[:h//2, :w//2]
    # For either axis, the two coarse neighbours of a fine sample have
    # coarse-cell first sample at offsets d = 0, -1, -2 or +1 from it.
    energy = np.sum(k**2)**2 + np.sum(k2**2)**2
    overlap = np.correlate(k2, k, mode="full")
    cross = {d: overlap[len(k)-1-d] for d in (-2, -1, 0, 1)}

    neighbours = {0: ((-1, .25), (0, .75)), 1: ((0, .75), (1, .25))}
    for py in (0, 1):
        for px in (0, 1):
            parity = np.s_[py::2, px::2]
            weights = np.zeros(coarse.shape[:2], np.float32)
            total = np.zeros_like(coarse)
            neighbours_log, samples = [], []
            for oy, wy in neighbours[py]:
                sy = (yy+oy).clip(0, h//2-1)
                for ox, wx in neighbours[px]:
                    sx = (xx+ox).clip(0, w//2-1)
                    inside = (sy == yy+oy) & (sx == xx+ox)
                    diff = guide.image[parity] - guide2.image[sy, sx]
                    delta_energy = np.float32(energy - 2*cross[2*oy-py]*cross[2*ox-px])
                    diff = np.square(diff)/(delta_energy*.5*(var[parity] + vavg[sy, sx]))
                    mismatch = cv2.transform(diff, guide.average)
                    log_w = -np.maximum(mismatch - gate.deadzone, 0.)/gate.h**2
                    # Include spatial weight in the log before normalizing,
                    # so very strong mismatches do not produce 0/0.
                    log_w += np.float32(np.log(wy*wx))
                    neighbours_log.append(np.where(inside, log_w, -np.inf))
                    samples.append(coarse[sy, sx])
            peak = np.maximum.reduce(neighbours_log)
            for log_w, sample in zip(neighbours_log, samples, strict=True):
                weight = np.exp(log_w - peak)
                weights += weight
                total += weight[..., None]*sample
            lifted[parity] = total/weights[..., None]
    return lifted


def combine(near, far, project, neutral, *, far_luma):
    c, y = near
    colour = (c.numerator + far[..., :4])/(c.denominator + far[..., 4])[..., None]
    light = (y.numerator + far[..., 5])/(y.denominator + far[..., 6]) if far_luma else y.mean()
    return colour + (light - project_y(colour, project))[..., None]*neutral


def filter_variants(phases, noise, project, neutral, recipe, gate, search=30, reaches=(10, 12)):
    """Yield A and B for each square fine radius. P is frame-aligned and even."""
    if (search % 2 or not all(0 < near < search for near in reaches)
            or any(n % 2 for n in phases.shape[:2])):
        raise ValueError("Expected an even outer radius and even, frame-aligned packed crops")
    if (recipe.shadows, recipe.protection) != ("flat", "off") or gate.colour_deadzone is not None:
        raise ValueError("Only the Step 13 split-weight recipe is supported")
    var = bayer.variance(phases, noise)
    hc2, hl2 = ((H*recipe.strength*amount)**2 for amount in (recipe.colour, recipe.lum))
    k = cv2.getGaussianKernel(max(3, round(6*gate.sigma) | 1), gate.sigma).ravel()
    k2 = np.convolve(k, [.5, .5])
    fine = PilotDistance(phases, var, max(reaches), gate.sigma)
    y = project_y(phases, project)
    near_totals = {near: empty_totals(phases, y, hc2, hl2, near, self_weight=1.) for near in reaches}
    accumulate_offsets(phases, var, project, recipe, gate, fine, max(reaches), near_totals)

    p2, vavg, search2 = average2(phases), average2(var), search//2
    guide2 = CoarsePilot(fine, vavg, search2, k2)
    y2 = project_y(p2, project)
    far_totals = {near: empty_totals(p2, y2, hc2, hl2, search2, self_weight=0.) for near in reaches}
    areas = {near: halfgrid_area(search, near) for near in reaches}
    accumulate_offsets(p2, .25*vavg, project, recipe, gate, guide2, search2, far_totals, areas)
    for near in reaches:
        lifted = lift_far(far_totals[near], fine, guide2, var, vavg, k, k2, gate)
        for name, far_luma in (("A", True), ("B", False)):
            yield f"{name}{near}", combine(near_totals[near], lifted, project, neutral, far_luma=far_luma)
