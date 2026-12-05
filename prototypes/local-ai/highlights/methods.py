"""Small classical challengers around the existing CPU RAW implementation."""
from __future__ import annotations

from types import SimpleNamespace

from lab import cv2, np, raw_import
from classifier import SAFETY, components, crop_for_component, dilate, distance_inside, expand, normalized, phases
from hdr_finisher.local_adjustments import ACESCG_LUMA
from hdr_finisher.highlight_edge_colour import reconstruct_edge_colour
from tools.denoise_eval.candidates.ai_highlights import camera_develop, to_scene
from hdr_finisher.models import RawImportSettings, RawHighlightReconstructionSettings


def opposed(sensor, metadata, effective=SAFETY):
    config = RawImportSettings(highlight_reconstruction=RawHighlightReconstructionSettings(
        enabled=True, method='opposed_color_v1', clipping_threshold=effective/SAFETY))
    repaired = sensor.copy()
    diagnostics = raw_import._apply_raw_highlight_reconstruction(
        SimpleNamespace(raw_image_visible=repaired), metadata, config)
    return repaired, diagnostics


def edge(camera, scene, rules, effective=SAFETY):
    return reconstruct_edge_colour(scene, raw_import._edge_clip_ratio(camera, effective/SAFETY, None),
                                   rules['edge_expand_percent'])


def local_ratio(sensor, norm, base, metadata, b_cells, limit, rules):
    """Only replace missing B phases; veto a poor donor set and fall back to Opposed."""
    items = list(phases(metadata))
    values = [norm[r::2, c::2] for r, c, _, _ in items]
    out = base.copy()
    height, width = b_cells.shape
    attempted = accepted = 0
    for i, (r, c, raw_channel, rgb) in enumerate(items):
        rr_all, cc_all = np.nonzero(b_cells & (values[i] >= limit))
        companion_indices = [j for j, (_, _, _, other) in enumerate(items) if other != rgb]
        for start in range(0, rr_all.size, 100_000):
            rr, cc = rr_all[start:start+100_000], cc_all[start:start+100_000]
            attempted += rr.size
            other = np.stack([values[j][rr, cc] for j in companion_indices], axis=1)
            usable = (other >= rules['ratio_donor_min']) & (other < limit)
            source_index = np.argmax(np.where(usable, other, -1), axis=1)
            source = other[np.arange(rr.size), source_index]
            source_ok = usable.any(axis=1)

            def signal(y, x):
                ret = np.empty(rr.size, np.float32)
                for k, j in enumerate(companion_indices):
                    choose = source_index == k
                    ret[choose] = values[j][y[choose], x[choose]]
                return ret

            # Along the axis with smaller same-colour signal gradients. Reject
            # even that axis if it appears to cross the object's edge.
            yp, ym = np.minimum(rr+1, height-1), np.maximum(rr-1, 0)
            xp, xm = np.minimum(cc+1, width-1), np.maximum(cc-1, 0)
            dy = np.maximum(abs(signal(yp, cc)-source), abs(signal(ym, cc)-source))
            dx = np.maximum(abs(signal(rr, xp)-source), abs(signal(rr, xm)-source))
            use_y = dy < dx
            axis_ok = np.minimum(dy, dx) <= rules['ratio_axis_edge_fraction'] * np.maximum(source, .01)
            ratios = []
            for offset in rules['ratio_axis_offsets_cells']:
                for sign in (-1, 1):
                    y, x = rr + use_y.astype(np.intp)*offset*sign, cc + (~use_y).astype(np.intp)*offset*sign
                    valid = (y >= 0) & (y < height) & (x >= 0) & (x < width)
                    y, x = np.clip(y, 0, height-1), np.clip(x, 0, width-1)
                    signal_here = signal(y, x)
                    target = values[i][y, x]
                    valid &= ((signal_here >= rules['ratio_donor_min']) & (signal_here < limit)
                              & (target >= rules['ratio_donor_min']) & (target < limit)
                              & (abs(signal_here-source) <= rules['ratio_signal_fraction']*source))
                    ratios.append(np.where(valid, target / np.maximum(signal_here, .01), np.nan))
            ratio = np.stack(ratios, axis=1)
            eligible = source_ok & axis_ok & (np.isfinite(ratio).sum(axis=1) >= rules['ratio_min_donors'])
            ratio = ratio[eligible]
            med = np.nanmedian(ratio, axis=1)
            mad = np.nanmedian(abs(ratio-med[:, None]), axis=1)
            select = np.flatnonzero(eligible)[mad <= rules['ratio_dispersion_fraction']*med]
            prediction = med[mad <= rules['ratio_dispersion_fraction']*med] * source[select]
            yy, xx = rr[select], cc[select]
            prediction = np.clip(prediction, values[i][yy, xx], rules['ratio_max_sample'])
            black = metadata.raw_black_level[raw_channel]
            span = metadata.raw_white_level[raw_channel] - black
            out[2*yy+r, 2*xx+c] = np.clip(np.rint(prediction*span + black), 0, 65535).astype(np.uint16)
            accepted += len(yy)
    return out, dict(attempted_sites=attempted, donor_gate_sites=accepted)


def smoothstep(x):
    t = np.clip(x, 0, 1)
    return t*t*(3-2*t)


def masked_edge(base, full_edge, cells, rules, measurements):
    """Use app Edge as-is within the class, feather to Opposed inside the cap."""
    footprint = dilate(expand(cells), rules['edge_footprint_pixels'])
    out = base.copy()
    if footprint.any():
        mix = smoothstep(distance_inside(footprint) / measurements['footprint_fade_pixels'])
        mix[~footprint] = 0
        for y in range(0, mix.shape[0], 128):
            sl = slice(y, y+128)
            alpha = mix[sl, :, None]
            rows = base[sl] + alpha*(full_edge[sl]-base[sl])
            np.copyto(out[sl], rows, where=alpha > 0)
    return out, footprint


def cores(base, classes, peak, rules, classifier_rules, mode):
    """Plausibility only. Core values are never treated as recovered measurements."""
    selected = classes == (5 if mode == 'rolloff' else 4)
    n, ids, stats, _ = components(selected)
    out = base.copy()
    neutral_width = rules['neutral_feather_pixels']
    gradient_width = rules['gradient_pixels']
    context = max(neutral_width+1, gradient_width//2 + 3, classifier_rules['perimeter_cells'] + 2)
    for k in range(1, n):
        box = crop_for_component(stats[k], classes.shape, context)
        pixel_box = tuple(slice(2*s.start, 2*s.stop) for s in box)
        cell = ids[box] == k
        m = expand(cell)
        depth = distance_inside(m)
        original = base[pixel_box]
        luma = np.maximum(original @ ACESCG_LUMA, 0.)
        blend = smoothstep(depth / neutral_width)
        target = luma[..., None]
        if mode == 'rolloff':
            knee, shoulder = rules['rolloff_knee'], rules['rolloff_shoulder']
            over = np.maximum(luma-knee, 0)
            target = (luma - over + shoulder * (-np.expm1(-over/shoulder)))[..., None]
        if mode == 'gradient':
            donor = (dilate(cell, classifier_rules['perimeter_cells']) & ~cell
                     & (peak[box] < SAFETY) & (peak[box] >= classifier_rules['donor_signal_floor']))
            reliable = expand(donor)
            if reliable.any():
                # Extrapolate a local, bounded inward luminance rise from a
                # smooth perimeter. Only nearby bright, valid donors vote.
                support = cv2.GaussianBlur(reliable.astype(np.float32), (0, 0), 1.5)
                plane = cv2.GaussianBlur(original * reliable[..., None], (0, 0), 1.5)
                smoothed = plane / np.maximum(support[..., None], 1e-5)
                donors = cv2.distanceTransformWithLabels((~reliable).astype(np.uint8),
                    cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)[1]
                lut = np.zeros((int(donors.max())+1, 3), np.float32)
                lut[donors[reliable]] = smoothed[reliable]
                near = lut[donors]
                light = np.maximum(near @ ACESCG_LUMA, 1e-6)
                dist = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5)
                gy, gx = np.gradient(cv2.GaussianBlur(luma.astype(np.float32), (0, 0), 1.5))
                ny, nx = np.gradient(cv2.GaussianBlur(dist, (0, 0), 1.))
                rate = np.maximum(gx*nx+gy*ny, 0)
                gain = np.clip(rate*depth/light, 0., rules['gradient_relative_cap'])
                boost = near * (1 + gain[..., None])
                # Never create a dark chromatic pit in an already bright core.
                boost *= np.maximum(1., .95*luma/np.maximum(boost @ ACESCG_LUMA, 1e-6))[..., None]
                chroma_fade = smoothstep(depth/gradient_width)[..., None]
                target = boost*(1-chroma_fade) + (boost @ ACESCG_LUMA)[..., None]*chroma_fade
        b = blend[m, None]
        out[pixel_box][m] = original[m]*(1-b) + target[m]*b
    return out, expand(selected)
