"""Vary Bayer NLM weights while streaming the original Step 8 patch costs."""

from dataclasses import dataclass
from time import perf_counter

import bayer
import cv2
import numpy as np


@dataclass(frozen=True)
class Filter:
    strength: float = 1.
    lum: float = 1.
    colour: float = 1.
    radius: int = 2
    search: int = 20
    shadows: str = "flat"
    protection: str = "off"

    def weight(self, amount):
        return self.strength * amount, self.shadows, self.protection, self.search


BASE = Filter()
H = 1.05


def phase_luminance(meta, luma):
    """Project packed camera counts to Y and lift Y along the neutral axis."""
    cfa = meta.raw_channel_to_rgb[meta.raw_pattern].ravel()
    scale = meta.as_shot_wb / (meta.white_level - meta.black_level)
    transform = meta.camera_to_acescg * scale
    counts = np.bincount(cfa, minlength=3)
    project = (luma @ transform)[cfa] / counts[cfa]
    neutral = np.linalg.solve(transform, np.ones(3))[cfa]
    return project.astype(np.float32), (neutral / (project @ neutral)).astype(np.float32)


def project_y(phases, project):
    return cv2.transform(phases, project[None])


def strength_maps(phases, noise, project, var):
    pilot = cv2.GaussianBlur(phases, (0, 0), 2)
    read = np.sum(project**2 * noise[:, 1])
    shot = project_y(np.maximum(pilot, 0), project**2 * noise[:, 0])
    ratio = shot / max(read, np.finfo(np.float32).tiny)
    brightness = {
        "flat": 1.,
        "gentle": .72 + .43 / (1. + ratio),
        "strong": .55 + .80 / (1. + ratio**1.5),
    }
    dy, dx = np.gradient(project_y(pilot, project))
    sigma = np.sqrt(project_y(var, project**2))
    structure = np.clip((2 * np.hypot(dx, dy) / sigma - 1.5) / 3.5, 0, 1)
    protection = {"off": 1., "low": 1. - .28*structure, "high": 1. - .57*structure}
    return brightness, protection


@dataclass
class Weighted:
    numerator: np.ndarray
    denominator: np.ndarray
    h_squared: float | np.ndarray
    search: int
    seconds: float = 0.
    squared_weights: np.ndarray | None = None
    best_weight: np.ndarray | None = None

    def add(self, excess, value):
        w = np.exp(-excess / self.h_squared)
        self.denominator += w
        self.numerator += (w[..., None] if value.ndim == 3 else w) * value
        if self.squared_weights is not None:
            self.squared_weights += w*w

    def mean(self):
        den = self.denominator[..., None] if self.numerator.ndim == 3 else self.denominator
        return self.numerator / den


def filter_radius(phases, noise, project, neutral, recipes, *, effective_counts=None):
    """Match once per patch radius, optionally reporting effective colour matches."""
    started = perf_counter()
    var = bayer.variance(phases, noise)
    brightness, protection = strength_maps(phases, noise, project, var)
    y = project_y(phases, project)
    search = max(recipe.search for recipe in recipes)
    radius = recipes[0].radius
    padded_y = cv2.copyMakeBorder(y, search, search, search, search, cv2.BORDER_REFLECT_101)
    colour_keys = {r.weight(r.colour) for r in recipes}
    y_keys = {r.weight(r.lum) for r in recipes} - colour_keys

    def accumulator(key, source):
        strength, shadows, protect, limit = key
        h = H * strength * brightness[shadows] * protection[protect]
        return Weighted(source.copy(), np.ones(y.shape, np.float32), h*h, limit)

    colours = {key: accumulator(key, phases) for key in sorted(colour_keys)}
    lum = {key: accumulator(key, y) for key in sorted(y_keys)}
    if effective_counts is not None:
        for key in {r.weight(r.colour) for r in recipes if r in effective_counts}:
            # The centre patch already contributes one to the denominator.
            colours[key].squared_weights = np.ones_like(y)
    setup_s = perf_counter() - started
    match_s = {r.search: 0. for r in recipes}
    t = perf_counter()
    for dy, dx, cost, shifted in bayer.distances(phases, var, search, radius):
        reach = max(abs(dy), abs(dx))
        excess = np.maximum(cost - 2, 0)
        sy, sx = search + dy, search + dx
        shifted_y = padded_y[sy:sy+y.shape[0], sx:sx+y.shape[1]]
        elapsed = perf_counter() - t
        for limit in match_s:
            if reach <= limit:
                match_s[limit] += elapsed
        for a in colours.values():
            if reach <= a.search:
                t = perf_counter()
                a.add(excess, shifted)
                a.seconds += perf_counter() - t
        for a in lum.values():
            if reach <= a.search:
                t = perf_counter()
                a.add(excess, shifted_y)
                a.seconds += perf_counter() - t
        t = perf_counter()

    for recipe in recipes:
        c_key, y_key = recipe.weight(recipe.colour), recipe.weight(recipe.lum)
        colour = colours[c_key]
        t = perf_counter()
        output = colour.mean()
        luma_s = 0.
        if c_key != y_key:
            light = lum.get(y_key) or colours[y_key]
            mean_y = light.mean()
            if mean_y.ndim == 3:
                mean_y = project_y(mean_y, project)
            output += (mean_y - project_y(output, project))[..., None] * neutral
            luma_s = light.seconds
        seconds = setup_s + match_s[recipe.search] + colour.seconds + luma_s + perf_counter() - t
        if effective_counts is not None and recipe in effective_counts:
            effective_counts[recipe] = colour.denominator**2 / colour.squared_weights
        yield recipe, output, seconds
