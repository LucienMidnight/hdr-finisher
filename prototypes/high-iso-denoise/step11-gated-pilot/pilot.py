"""Offline NLM distance with a coarse guide, using the Step 8/9 fine matcher."""

from dataclasses import dataclass

import cv2
import numpy as np

import bayer
from sweep import H, Weighted, project_y


@dataclass(frozen=True)
class Gate:
    sigma: float = 3.
    deadzone: float = 6.
    h: float = 2.5
    colour_deadzone: float | None = None


PILOT = Gate()
STRONG = Gate(h=2.)
COLOUR_GAIN = .5


class PilotDistance:
    def __init__(self, phases, var, search, sigma):
        size = max(3, round(6*sigma) | 1)
        k = cv2.getGaussianKernel(size, sigma).ravel()
        energy = float(np.sum(np.outer(k, k)**2))
        self.image = cv2.GaussianBlur(phases, (size, size), sigma)
        self.var = energy * var
        self.search, self.sigma = search, sigma
        border = [search]*4
        self.padded = cv2.copyMakeBorder(self.image, *border, cv2.BORDER_REFLECT_101)
        self.padded_var = cv2.copyMakeBorder(self.var, *border, cv2.BORDER_REFLECT_101)
        self.average = np.full((1, 4), .25, np.float32)

    def costs(self, dy, dx, *, colour):
        view = shifted_slice(self.image.shape[:2], self.search, dy, dx)
        diff = self.image - self.padded[view]
        np.square(diff, out=diff)
        diff /= .5 * (self.var + self.padded_var[view])
        # Nearby Gaussian measurements share some of the same source noise.
        independent = 1. - float(np.exp(-(dy*dy+dx*dx)/(4*self.sigma**2)))
        mean = cv2.transform(diff, self.average)
        maximum = None
        if colour:
            a, b, c, d = cv2.split(diff)
            maximum = np.maximum(np.maximum(a, b), np.maximum(c, d))
        return independent, mean, maximum


def shifted_slice(shape, search, dy, dx):
    sy, sx = search+dy, search+dx
    return np.s_[sy:sy+shape[0], sx:sx+shape[1]]


def accumulate(total, exponent, value):
    weight = np.exp(-exponent)
    total.denominator += weight
    total.numerator += (weight[..., None] if value.ndim == 3 else weight) * value
    if total.squared_weights is not None:
        total.squared_weights += weight*weight
    if total.best_weight is not None:
        np.maximum(total.best_weight, weight, out=total.best_weight)


def filter_gated(phases, noise, project, neutral, recipe, jobs, *, count_jobs=(), outlier_safe=False):
    """Compute (reach, gate) jobs in one offset stream for Steve's split NLM."""
    if (recipe.shadows, recipe.protection) != ("flat", "off") or recipe.lum == recipe.colour:
        raise ValueError("Gated sweep expects the flat, split-weight Step 10 recipe")
    if len({gate.sigma for _, gate in jobs}) != 1:
        raise ValueError("The gated jobs must share one coarse pilot")
    search = max(reach for reach, _ in jobs)
    var = bayer.variance(phases, noise)
    coarse = PilotDistance(phases, var, search, jobs[0][1].sigma)
    y = project_y(phases, project)
    padded_y = cv2.copyMakeBorder(y, *([search]*4), cv2.BORDER_REFLECT_101)
    hc2, hl2 = ((H * (recipe.strength * amount))**2 for amount in (recipe.colour, recipe.lum))
    colour_totals, light_totals = {}, {}

    def totals(values, h_squared, reach, count=False):
        return Weighted(np.zeros_like(values) if outlier_safe else values.copy(),
                        np.full_like(y, 0 if outlier_safe else 1), h_squared, reach,
                        squared_weights=np.full_like(y, 0 if outlier_safe else 1) if count else None,
                        best_weight=np.zeros_like(y) if outlier_safe else None)

    for job in jobs:
        reach, gate = job
        colour_totals[job] = totals(phases, hc2, reach, job in count_jobs)
        # Remedy 2 only changes colour weights. Share its unchanged Y fit.
        key = (reach, gate.deadzone, gate.h)
        if key not in light_totals:
            light_totals[key] = totals(y, hl2, reach)

    use_max = any(gate.colour_deadzone is not None for _, gate in jobs)
    deadzones = {gate.deadzone for _, gate in jobs}
    colour_zones = {gate.colour_deadzone for _, gate in jobs if gate.colour_deadzone is not None}
    for dy, dx, cost, shifted in bayer.distances(phases, var, search, recipe.radius):
        reach = max(abs(dy), abs(dx))
        excess = np.maximum(cost - 2, 0)
        ec, ey = excess/hc2, excess/hl2
        shifted_y = padded_y[shifted_slice(y.shape, search, dy, dx)]
        independent, mean, maximum = coarse.costs(dy, dx, colour=use_max)
        gates = {dz: np.maximum(mean-dz*independent, 0.) for dz in deadzones}
        chroma = {dz: COLOUR_GAIN*np.maximum(maximum-dz*independent, 0.) for dz in colour_zones}
        for (_, dz, h), light in light_totals.items():
            if reach <= light.search:
                accumulate(light, ey + gates[dz]/(h*h), shifted_y)
        for (_, gate), colour in colour_totals.items():
            if reach <= colour.search:
                power = gate.h**2
                exponent = ec + gates[gate.deadzone]/power
                if gate.colour_deadzone is not None:
                    exponent += chroma[gate.colour_deadzone]/power
                accumulate(colour, exponent, shifted)

    def add_center(total, values):
        weight = np.maximum(total.best_weight, 1e-6)
        total.numerator += (weight[..., None] if values.ndim == 3 else weight) * values
        total.denominator += weight
        if total.squared_weights is not None:
            total.squared_weights += weight * weight

    if outlier_safe:
        light_blend = {}
        for key, total in light_totals.items():
            t = np.clip((total.denominator - 1.5) / 8.5, 0, 1)
            light_blend[key] = t * t * (3 - 2 * t)
            add_center(total, y)
    means = {key: total.mean() for key, total in light_totals.items()}
    for (reach, gate), colour in colour_totals.items():
        if outlier_safe:
            add_center(colour, phases)
        output = colour.mean()
        key = (reach, gate.deadzone, gate.h)
        residual = means[key] - project_y(output, project)
        if outlier_safe:
            residual *= light_blend[key]
        output += residual[..., None] * neutral
        counts = None if colour.squared_weights is None else colour.denominator**2 / colour.squared_weights
        yield (reach, gate), output, counts
