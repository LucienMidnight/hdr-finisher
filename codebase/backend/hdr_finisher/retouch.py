"""Bounded experimental CPU repair engine; deliberately not in the render path.

SPDX-FileCopyrightText: 2017 Eugene Ingerman
SPDX-License-Identifier: GPL-3.0-only
PatchMatch search adapted from Krita kis_inpaint.cpp (Eugene Ingerman, 2017,
GPL-2.0-or-later). See THIRD_PARTY_NOTICES.md for revision and provenance.
No Qt, paint-device, colour-space or pyramid code is imported.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

ALGORITHM = "hdrf-patchmatch-cpu-v3"
MAX_REGION_EDGE = 256
MAX_DEFECT_PIXELS = 4096
MAX_TARGET_PATCHES = 8192
MAX_TEXTURE_EDGE = 33
MAX_TEXTURE_CANDIDATES = 2048


@dataclass(frozen=True)
class InpaintSettings:
    patch_radius: int = 3
    iterations: int = 6
    seed: int = 20261021
    algorithm: str = ALGORITHM

    def __post_init__(self):
        if self.algorithm != ALGORITHM:
            raise ValueError("Unsupported repair algorithm version")
        for value, low, high in ((self.patch_radius, 1, 5), (self.iterations, 1, 12),
                                 (self.seed, 0, 2**32 - 1)):
            if type(value) is not int or not low <= value <= high:
                raise ValueError("Invalid inpaint settings")


@dataclass(frozen=True)
class RepairInput:
    """One full-resolution source ROI, never a display tier or output tile.

    mask is both the blend alpha and defect exclusion (every nonzero pixel).
    excluded additionally marks other defects that must not be sampled.
    origin is the ROI's (x,y) in the uncropped source. The caller must fetch
    the entire search ROI, including context outside the viewport/crop.
    """
    pixels: np.ndarray
    mask: np.ndarray
    origin: tuple[int, int] = (0, 0)
    excluded: np.ndarray | None = None
    standard: bool = True

    region_edge = MAX_REGION_EDGE
    defect_pixels = MAX_DEFECT_PIXELS

    def owned(self) -> "RepairInput":
        p, m = self.pixels, self.mask
        if p.dtype != np.float32 or p.ndim != 3 or p.shape[2] != 3:
            raise ValueError("Repair requires float32 working RGB")
        h, w = p.shape[:2]
        if not 3 <= min(h, w) or max(h, w) > self.region_edge:
            raise ValueError(f"Repair ROI must be 3..{self.region_edge} pixels on each axis")
        if m.shape != (h, w) or not np.isfinite(m).all() or np.any((m < 0) | (m > 1)):
            raise ValueError("Repair mask must be finite alpha in [0,1]")
        if not np.isfinite(p).all():
            raise ValueError("Repair pixels must be finite")
        if not 1 <= np.count_nonzero(m) <= self.defect_pixels:
            raise ValueError(f"Repair must cover 1..{self.defect_pixels} pixels")
        if len(self.origin) != 2 or any(type(v) is not int or v < 0 for v in self.origin):
            raise ValueError("Invalid source origin")
        e = m > 0
        if self.excluded is not None:
            if self.excluded.shape != m.shape or self.excluded.dtype != np.bool_:
                raise ValueError("Additional exclusion must be a boolean ROI mask")
            e = e | self.excluded
        return type(self)(p.copy(), m.astype(np.float32, copy=True), self.origin, e.copy(), self.standard)


class NativeRepairInput(RepairInput):
    """Bounded native authoring window; solved at an automatic working scale."""
    region_edge = 2048
    defect_pixels = 2048 * 2048


@dataclass(frozen=True)
class RepairPatch:
    """Completed replacement rectangle, already blended; no full-frame owner."""
    origin: tuple[int, int]
    pixels: np.ndarray
    # PatchMatch proposal centres, ROI-relative (y,x), for inspection.
    # A coherent texture donor, when used, supersedes their detail votes.
    source_centres: np.ndarray
    target_centres: np.ndarray
    tone_aligned: bool = False
    texture_offset: tuple[int, int] | None = None  # Native-source (dx,dy).

    renderer: str = "cpu"
    fallback_reason: str | None = None

    @property
    def nbytes(self):
        return self.pixels.nbytes + self.source_centres.nbytes + self.target_centres.nbytes


def _box_sum(mask, radius):
    padded = np.pad(mask.astype(np.int32), radius)
    integral = np.pad(padded, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    k = 2 * radius + 1
    return integral[k:, k:] - integral[:-k, k:] - integral[k:, :-k] + integral[:-k, :-k]


def _patch_mean(image, radius):
    padded = np.pad(image, ((radius, radius), (radius, radius), (0, 0)), mode="edge")
    integral = np.pad(padded, ((1, 0), (1, 0), (0, 0))).cumsum(0).cumsum(1)
    k = 2 * radius + 1
    return (integral[k:, k:] - integral[:-k, k:] - integral[k:, :-k] + integral[:-k, :-k]) / (k * k)


def _tone_guide(image, defect, excluded, radius):
    """Quadratic continuation from a local known ring, never dirty pixels.

    A degree-two surface can continue local highlight curvature and gradients;
    fitting it to the whole search region would flatten that curvature. This
    guide carries tone only; patch search still supplies detail and edges.
    """
    h, w = excluded.shape
    yy, xx = np.mgrid[:h, :w]
    ring = (_box_sum(defect, 2 * radius + 2) > 0) & ~excluded
    if np.count_nonzero(ring) < 6:
        raise ValueError("Not enough clean context for tone continuation")
    ys, xs = np.nonzero(defect)
    u = (xx - xs.mean()) / max(float(np.ptp(xs)), 1)
    v = (yy - ys.mean()) / max(float(np.ptp(ys)), 1)
    design = np.stack((np.ones_like(u), u, v, u * u, u * v, v * v), axis=-1)
    # Very narrow image borders may not constrain all quadratic terms. Least
    # squares uses a minimum-norm solution; no inverse or random fallback.
    fit = np.linalg.lstsq(design[ring], image[ring].astype(np.float64), rcond=None)[0]
    # A large isolated known-pixel jump indicates a structural edge, where a
    # smooth tone continuation would invent a ramp across it. Disable DC
    # alignment for that solve. Compare RGB gradient norms, not luminance, so
    # an isoluminant colour boundary is protected as well.
    gradients = []
    for axis in (0, 1):
        adjacent = np.take(ring, range(ring.shape[axis] - 1), axis=axis) & np.take(
            ring, range(1, ring.shape[axis]), axis=axis)
        delta = np.diff(image.astype(np.float64), axis=axis)
        gradients.extend(np.linalg.norm(delta[adjacent], axis=-1))
    gradients = np.asarray(gradients)
    median = float(np.median(gradients)) if len(gradients) else 0.0
    peak = float(gradients.max()) if len(gradients) else 0.0
    residual_rms = float(np.sqrt(np.mean((design[ring] @ fit - image[ring]) ** 2)))
    signal_rms = float(np.sqrt(np.mean(image[ring].astype(np.float64) ** 2)))
    align_tone = (peak <= max(12 * median, float(np.max(np.abs(image[ring]))) * 1e-6)
                  and residual_rms <= max(.1 * signal_rms, 1e-30))
    guide = image.astype(np.float64)
    if align_tone:
        guide[excluded] = (design[excluded] @ fit)
    else:
        fit = np.linalg.lstsq(design[~excluded, :3], image[~excluded].astype(np.float64), rcond=None)[0]
        guide[excluded] = design[excluded, :3] @ fit
    return guide, align_tone


def _restore_texture(image, defect, excluded, baseline, align_tone, radius, seed, checkpoint):
    """Replace averaged detail with one context-selected, contiguous donor.

    This small-spot pass is gated by lost local high-frequency energy. Smooth
    and already textured repairs retain the original reconstruction. All donor
    context, including the area corresponding to the hole, must be clean.
    """
    checkpoint()
    ys, xs = np.nonzero(defect)
    if max(np.ptp(ys), np.ptp(xs)) + 1 > MAX_TEXTURE_EDGE:
        return None
    ring = (_box_sum(defect, 2 * radius + 2) > 0) & (_box_sum(excluded, 1) == 0)
    if not ring.any():
        return None
    high = baseline - _patch_mean(baseline, 1)
    inside_power = float(np.mean(high[defect] ** 2))
    ring_power = float(np.mean(high[ring] ** 2))
    scale = max(float(np.max(np.abs(image[~excluded]))), 1e-12)
    if ring_power <= (scale * 1e-7)**2 or inside_power >= .5 * ring_power:
        return None

    ih, iw = defect.shape
    y0, y1 = max(0, int(ys.min()) - radius), min(ih, int(ys.max()) + radius + 1)
    x0, x1 = max(0, int(xs.min()) - radius), min(iw, int(xs.max()) + radius + 1)
    h, w = y1 - y0, x1 - x0
    integral = np.pad(excluded.astype(np.int32), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    counts = integral[h:, w:] - integral[:-h, w:] - integral[h:, :-w] + integral[:-h, :-w]
    candidates = np.argwhere(counts == 0)
    if not len(candidates):
        return None  # PatchMatch's smaller donors remain usable.
    rng = np.random.Generator(np.random.PCG64(seed))
    if len(candidates) > MAX_TEXTURE_CANDIDATES:
        candidates = candidates[np.sort(rng.choice(len(candidates), MAX_TEXTURE_CANDIDATES, replace=False))]
    target = image[y0:y1, x0:x1].astype(np.float64) / scale
    hole = defect[y0:y1, x0:x1]
    known = ~excluded[y0:y1, x0:x1]
    if np.count_nonzero(known) < 6:
        return None
    yy, xx = np.mgrid[:h, :w].astype(np.float64)
    u, v = (xx - w / 2) / w, (yy - h / 2) / h
    basis = np.stack((np.ones_like(u), u, v, u * u, u * v, v * v), axis=-1)
    projection = np.linalg.pinv(basis[known])
    fit = projection @ target[known]
    residual = (target[known] - basis[known] @ fit if align_tone
                else target[known] - target[known].mean(axis=0))
    variance = float(np.mean(residual**2))
    if variance <= 1e-30:
        return None
    windows = np.lib.stride_tricks.sliding_window_view(image, (h, w), axis=(0, 1)).transpose(0, 1, 3, 4, 2)
    best_error, donor, donor_fit, donor_start = float("inf"), None, None, None
    # Chunked gathers bound scratch independently of candidate count. The view
    # above owns no expanded image; only 64 actual donor windows are gathered.
    for start in range(0, len(candidates), 64):
        checkpoint()
        positions = candidates[start:start + 64]
        patches = windows[positions[:, 0], positions[:, 1]].astype(np.float64) / scale
        fits = np.einsum("ij,njc->nic", projection, patches[:, known])
        samples = patches[:, known]
        detail = (samples - np.einsum("ij,njc->nic", basis[known], fits) if align_tone
                  else samples - samples.mean(axis=1, keepdims=True))
        power = np.mean(detail**2, axis=(1, 2))
        if align_tone:
            error = np.mean((detail / np.sqrt(power[:, None, None] + 1e-30)
                             - residual / np.sqrt(variance))**2, axis=(1, 2))
        else:
            error = np.mean((samples - target[known])**2, axis=(1, 2)) / variance
        # Plain SSD favours flat donors for uncorrelated noise. Match boundary
        # contrast as well as pattern, without amplifying a flat patch later.
        error += np.log((power + 1e-30) / variance)**2
        winner = int(np.argmin(error))
        if error[winner] < best_error:
            best_error = float(error[winner])
            donor, donor_fit = patches[winner].copy(), fits[winner].copy()
            donor_start = positions[winner].copy()
    if align_tone:
        donor += basis @ (fit - donor_fit)
    # Preserve donor gradients while smoothly matching the known boundary.
    # For structural context, a screened term anchors broad tone to PatchMatch
    # so an unrelated leaf/shadow cannot replace the whole destination shape.
    anchor = baseline[y0:y1, x0:x1] / scale - donor
    correction = anchor.copy()  # Other excluded defects use clean inferred tone.
    correction[known] = target[known] - donor[known]
    correction[hole] = correction[known].mean(axis=0)
    strength = 0.0 if align_tone else .5
    for step in range(256):
        if step % 8 == 0:
            checkpoint()
        padded = np.pad(correction, ((1, 1), (1, 1), (0, 0)), mode="edge")
        updated = (padded[:-2, 1:-1] + padded[2:, 1:-1] + padded[1:-1, :-2]
                   + padded[1:-1, 2:] + strength * anchor) / (4 + strength)
        correction[hole] = updated[hole]
    baseline[y0:y1, x0:x1][hole] = (donor + correction)[hole] * scale
    return int(donor_start[1]) - x0, int(donor_start[0]) - y0


class CpuInpaint:
    """Single-scale PatchMatch with bounded coherent detail for small dust.

    Alternating propagation and shrinking random search follow Krita's NNF;
    NumPy executes patch scoring/gathers in compiled loops. Jacobi propagation
    batches all target centres, unlike Krita's scanline updates. No SDR clamp,
    integer distance quantisation or independent per-tier pyramid is used.
    Overlap votes supply tone/structure; a context-selected whole donor can
    replace lost fine detail without mixing unrelated texture samples.
    """
    def solve(self, request, settings=InpaintSettings(), checkpoint=lambda: None):
        checkpoint()
        request = request.owned()
        if isinstance(request, NativeRepairInput):
            return self._solve_native(request, settings, checkpoint)
        image, alpha, excluded = request.pixels, request.mask, request.excluded
        h, w = alpha.shape
        r = settings.patch_radius
        if min(h, w) < 2 * r + 1:
            raise ValueError("ROI too small for patch radius")
        valid = _box_sum(excluded, r) == 0
        valid[:r] = valid[-r:] = False
        valid[:, :r] = valid[:, -r:] = False
        sources = np.argwhere(valid)
        if not len(sources):
            raise ValueError("No complete defect-free source patch in search ROI")
        defect = alpha > 0
        targets = np.argwhere(_box_sum(defect, r) > 0)
        if len(targets) > MAX_TARGET_PATCHES:
            raise ValueError("Repair has too many target patches; use smaller spots")
        dy, dx = np.mgrid[-r:r + 1, -r:r + 1]
        offsets = np.stack((dy.ravel(), dx.ravel()), axis=1)
        ty = np.clip(targets[:, 0, None] + offsets[:, 0], 0, h - 1)
        tx = np.clip(targets[:, 1, None] + offsets[:, 1], 0, w - 1)
        lookup = np.full((h, w), -1, dtype=np.int32)
        lookup[targets[:, 0], targets[:, 1]] = np.arange(len(targets))
        from .retouch_search import proposals, seed_texture
        field, phases = proposals(settings, (h, w), sources, len(targets))
        known = ~excluded
        work, align_tone = _tone_guide(image, defect, excluded, r)
        if request.standard:
            seed_texture(work, defect, excluded, settings, field, lookup, checkpoint)
        guide_mean = _patch_mean(work, r)[targets[:, 0], targets[:, 1]]
        # Common scalar avoids overflow without changing RGB SSD ordering.
        scale = max(float(np.max(np.abs(image[known]))), 1e-12)
        # Zero excluded values before integral means: even an extreme dirty
        # value must not cause cancellation error in a distant clean patch.
        source = np.where(excluded[..., None], 0, image).astype(np.float64) / scale
        source_mean = _patch_mean(source, r)
        confidence = np.where(excluded[ty, tx], 0.0, 1.0)
        confidence[defect[ty, tx]] = 0.25

        def score(candidate, target):
            from .retouch_parallel import score as parallel_score
            return parallel_score(candidate, target, source, source_mean, offsets,
                                  confidence, align_tone, checkpoint)

        for iteration in range(settings.iterations):
            checkpoint()
            target_samples = work[ty, tx] / scale
            target = target_samples - target_samples.mean(axis=1, keepdims=True) if align_tone else target_samples
            distance = score(field, target)

            def consider(candidate):
                nonlocal field, distance
                in_bounds = ((candidate[:, 0] >= r) & (candidate[:, 0] < h - r)
                             & (candidate[:, 1] >= r) & (candidate[:, 1] < w - r))
                safe = np.clip(candidate, (r, r), (h - r - 1, w - r - 1))
                allowed = in_bounds & valid[safe[:, 0], safe[:, 1]]
                trial = score(safe, target)
                better = allowed & (trial < distance)
                field[better] = safe[better]
                distance[better] = trial[better]

            for kind, proposal in phases[iteration]:
                checkpoint()
                if kind <= 4:
                    shift = ((1, 0), (0, 1), (-1, 0), (0, -1))[kind - 1]
                    neighbour = targets - shift
                    inside = ((neighbour[:, 0] >= 0) & (neighbour[:, 0] < h)
                              & (neighbour[:, 1] >= 0) & (neighbour[:, 1] < w))
                    ni = lookup[np.clip(neighbour[:, 0], 0, h - 1), np.clip(neighbour[:, 1], 0, w - 1)]
                    candidate = field[np.maximum(ni, 0)] + shift
                    candidate[~inside | (ni < 0)] = -1
                else:
                    candidate = proposal if kind == 5 else field + proposal
                consider(candidate)
            # Overlapping patches reconstruct only the defect. Rejecting full
            # source patches above means no vote can contain any marked defect.
            votes = np.zeros_like(work)
            weights = np.zeros((h, w), dtype=np.float64)
            for oy, ox in offsets:
                vy, vx = targets[:, 0] + oy, targets[:, 1] + ox
                inside = (vy >= 0) & (vy < h) & (vx >= 0) & (vx < w)
                vy, vx = vy[inside], vx[inside]
                values = image[field[inside, 0] + oy, field[inside, 1] + ox].astype(np.float64)
                if align_tone:
                    values += (guide_mean[inside] - source_mean[field[inside, 0], field[inside, 1]] * scale)
                np.add.at(votes, (vy, vx), values)
                np.add.at(weights, (vy, vx), 1)
            work[defect] = votes[defect] / weights[defect, None]
        texture_offset = _restore_texture(image, defect, excluded, work, align_tone,
                                          r, settings.seed, checkpoint)
        checkpoint()
        ys, xs = np.nonzero(defect)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        result = image[y0:y1, x0:x1].copy()
        local = defect[y0:y1, x0:x1]
        a = alpha[y0:y1, x0:x1][local, None].astype(np.float64)
        result[local] = (work[y0:y1, x0:x1][local] * a + result[local] * (1 - a)).astype(np.float32)
        if not np.isfinite(result).all():
            raise ValueError("Repair produced non-finite pixels")
        for array in (result, field, targets):
            array.flags.writeable = False
        return RepairPatch((request.origin[0] + int(x0), request.origin[1] + int(y0)),
                           result, field, targets, align_tone, texture_offset)


    def _solve_native(self, request, settings, checkpoint):
        """Keep patch search bounded as native brush size grows.

        Exclusion uses conservative block coverage, so dirty pixels never enter
        coarse donors. Only the final native alpha feathers the replacement.
        """
        from PIL import Image
        image, alpha, excluded = request.pixels, request.mask, request.excluded
        h, w = alpha.shape
        scale = 2
        while True:
            checkpoint()
            ph, pw = (-h) % scale, (-w) % scale
            def blocks(a):
                return a.reshape((h + ph) // scale, scale, (w + pw) // scale, scale)
            defect = blocks(np.pad(alpha > 0, ((0, ph), (0, pw)))).any(axis=(1, 3))
            if (max(defect.shape) <= 128 and np.count_nonzero(defect) <= 1024
                    and np.count_nonzero(_box_sum(defect, settings.patch_radius)) <= MAX_TARGET_PATCHES):
                break
            scale *= 2
        clean = ~excluded
        count = blocks(np.pad(clean, ((0, ph), (0, pw)))).sum(axis=(1, 3))
        coarse = np.stack([
            blocks(np.pad(np.where(clean, image[..., c], 0), ((0, ph), (0, pw)))).sum(axis=(1, 3), dtype=np.float64)
            / np.maximum(count, 1) for c in range(3)], axis=-1).astype(np.float32)
        other = blocks(np.pad(excluded, ((0, ph), (0, pw)))).any(axis=(1, 3))
        low = self.solve(RepairInput(coarse, defect.astype(np.float32), excluded=other, standard=request.standard),
                         settings, checkpoint)
        x, y = low.origin
        lh, lw = low.pixels.shape[:2]
        coarse[y:y+lh, x:x+lw] = low.pixels
        checkpoint()
        ys, xs = np.nonzero(alpha)
        x0, x1, y0, y1 = int(xs.min()), int(xs.max())+1, int(ys.min()), int(ys.max())+1
        # Restore native detail at the same pixel phase in each winning
        # source block. The search radius keeps the full bilinear footprint
        # clean. Work one channel and at most 64 native rows at a time.
        if request.standard:
            offsets = np.zeros((*defect.shape, 2), dtype=np.int32)
            offsets[tuple(low.target_centres.T)] = (low.source_centres - low.target_centres) * scale
        filled = np.empty((y1 - y0, x1 - x0, 3), dtype=np.float32)
        for c in range(3):
            checkpoint()
            up = np.asarray(Image.fromarray(coarse[..., c]).resize(
                (w + pw, h + ph), Image.Resampling.BILINEAR))
            filled[..., c] = up[y0:y1, x0:x1]
            if request.standard:
                for top in range(y0, y1, 64):
                    checkpoint()
                    yy, xx = np.nonzero(alpha[top:min(top + 64, y1), x0:x1])
                    yy += top
                    xx += x0
                    dy, dx = offsets[yy // scale, xx // scale].T
                    sy, sx = yy + dy, xx + dx
                    filled[yy - y0, xx - x0, c] += image[sy, sx, c] - up[sy, sx]
            del up
        result = image[y0:y1, x0:x1].copy()
        a = alpha[y0:y1, x0:x1, None]
        result = (filled * a + result * (1 - a)).astype(np.float32)
        if not np.isfinite(result).all():
            raise ValueError("Repair produced non-finite pixels")
        result.flags.writeable = False
        checkpoint()
        sources, targets = low.source_centres * scale, low.target_centres * scale
        sources.flags.writeable = targets.flags.writeable = False
        return RepairPatch((request.origin[0] + x0, request.origin[1] + y0), result,
                           sources, targets, low.tone_aligned)
