"""Held-back RAW measurements and the November seam-screen definitions."""
from __future__ import annotations

from lab import CALIBRATION, cv2, metrics, np
from classifier import SAFETY, cell_evidence, dilate, expand, normalized, phases
from methods import camera_develop, edge, local_ratio, masked_edge, opposed, to_scene


def stat(x):
    return dict(n=int(x.size), mean=float(x.mean()), p99=float(np.percentile(x, 99))) if x.size else None


def outside_changes(image, base, footprint):
    """Count spatial float32 changes, including any signed-zero drift."""
    count = 0
    for y in range(0, footprint.shape[0], 128):
        sl = slice(y, y+128)
        a, b = image[sl].view(np.uint32), base[sl].view(np.uint32)
        count += np.count_nonzero((~footprint[sl]) & (a != b).any(axis=2))
    return int(count)


def same_inside(image, base, footprint):
    return outside_changes(image, base, ~footprint) == 0


def box_slices(box):
    x, y, w, h = box
    return slice(y, y+h), slice(x, x+w)


def in_frame(box, shape):
    x, y, w, h = box
    if ((x | y | w | h) & 1 or x < 0 or y < 0 or min(w, h) < 32 or x+w > shape[1] or y+h > shape[0]):
        raise ValueError(f'Expected an even, in-frame crop, got {box} for {shape}')


def seam(image, base, inside, rules):
    """Same SDR Lab/1 px residual/8 px side-band definitions as the November harness."""
    boundary = np.zeros(inside.shape, bool)
    pairs = []
    for axis in (0, 1):
        crossing = inside ^ np.roll(inside, 1, axis=axis)
        if axis == 0:
            crossing[0] = False
        else:
            crossing[:, 0] = False
        boundary |= crossing
        y, x = np.nonzero(crossing)
        pairs.append(((y, x), (y - (axis == 0), x - (axis == 1))))
    band = dilate(boundary, rules['band_half_width_pixels'])
    if not (band & inside).any() or not (band & ~inside).any():
        return None
    result = {}
    for ev in rules['ev']:
        factor = CALIBRATION * np.float32(2.**ev)
        colour = metrics.colour_error(image * factor, base * factor)
        colour_hdr = metrics.colour_error(image * factor / np.float32(.18),
                                         base * factor / np.float32(.18), lane='hdr')
        rates = []
        highs = []
        for source in (image, base):
            luma = metrics.display(source*factor) @ metrics.LUMA
            highs.append(luma - cv2.GaussianBlur(luma, (0, 0), 1.))
        for side in (band & inside, band & ~inside):
            numerator, denominator = float(np.std(highs[0][side])), float(np.std(highs[1][side]))
            rates.append(None if denominator < 1e-9 else numerator/denominator)
        hp = None if None in rates or not rates[1] else rates[0]/rates[1]
        jumps = []
        for a, b in pairs:
            if a[0].size:
                new = metrics.colour_error(image[a][:, None, :]*factor, image[b][:, None, :]*factor)
                old = metrics.colour_error(base[a][:, None, :]*factor, base[b][:, None, :]*factor)
                jumps.append(abs(new-old).ravel())
        whole = stat(colour[band])
        outside = stat(colour[band & ~inside])
        low, high = rules['highpass_ratio_closed']

        def passes(delta):
            return bool(delta['mean'] < rules['delta_e_mean_lt'] and delta['p99'] < rules['delta_e_p99_lt']
                        and hp is not None and low <= hp <= high)

        result[str(ev)] = dict(inside_delta_e=stat(colour[band & inside]), outside_delta_e=outside,
                               entire_band_delta_e=whole, entire_band_delta_itp=stat(colour_hdr[band]),
                               excess_adjacent_jump=stat(np.concatenate(jumps)), highpass_ratio=hp,
                               historical_screen_pass=passes(outside), two_sided_screen_pass=passes(whole))
    return result


def synthetic_cap(sensor, metadata, limit):
    masked = sensor.copy()
    for r, c, raw, _ in phases(metadata):
        black = metadata.raw_black_level[raw]
        white = metadata.raw_white_level[raw]
        cap = int(np.ceil(black + limit*(white-black)))
        plane = masked[r::2, c::2]
        np.minimum(plane, cap, out=plane)
    return masked


def native_error(estimate, truth, mask, metadata):
    """Black-subtracted per-phase normalized errors, plus same-phase gradient error."""
    errors, gradients = [], []
    by_phase = {}
    for r, c, _, rgb in phases(metadata):
        section = np.s_[r::2, c::2]
        keep = mask[section]
        diff = (estimate[section] - truth[section]).astype(np.float64)
        values = diff[keep]
        errors.append(values)
        info = error_values(values)
        for axis in (0, 1):
            same_pair = (keep[1:] & keep[:-1]) if axis == 0 else (keep[:, 1:] & keep[:, :-1])
            gradients.append(np.diff(diff, axis=axis)[same_pair])
        by_phase[f'{"RGB"[rgb]}({r},{c})'] = info
    result = error_values(np.concatenate(errors))
    if result is not None:
        result['same_phase_gradient_error'] = error_values(np.concatenate(gradients))
        result['phase'] = by_phase
    return result


def error_values(errors):
    if not errors.size:
        return None
    return dict(n=int(errors.size), mae=float(np.mean(np.abs(errors))),
                rmse=float(np.sqrt(np.mean(errors**2))), bias=float(errors.mean()))


def heldback(sensor, metadata, matrix, case, methods, measurement):
    """In real partial neighbourhoods, lower the ceiling and hide actual measured sites."""
    x, y, w, h = case['box']
    p = measurement['holdout_context_pixels']
    top, left = max(y-p, 0), max(x-p, 0)
    sensor = np.ascontiguousarray(sensor[top:y+h+p, left:x+w+p])
    roi = box_slices((x-left, y-top, w, h))
    norm = normalized(sensor, metadata)
    real_counts, _, _, _ = cell_evidence(norm, metadata)
    actual_partial = ((real_counts != 0).any(axis=-1) & (real_counts.sum(axis=-1) < 4))
    near_actual = dilate(expand(actual_partial), measurement['holdout_near_real_clip_pixels'])
    crop_interior = np.zeros(sensor.shape, bool)
    crop_interior[roi] = True
    source_camera = camera_develop(sensor, metadata, matrix)
    output = {}
    for limit in measurement['heldback_limits']:
        hidden = synthetic_cap(sensor, metadata, limit)
        masked = normalized(hidden, metadata)
        counts, _, _, _ = cell_evidence(masked, metadata, limit)
        clipped_colors = (counts != 0).sum(axis=-1)
        b = clipped_colors == 1
        c = (clipped_colors >= 2) & (counts.sum(axis=-1) < 4)
        hidden_measured = (hidden != sensor) & (norm < SAFETY) & near_actual & crop_interior
        tests = {'B': hidden_measured & expand(b), 'C': hidden_measured & expand(c)}
        restored, _ = opposed(hidden, metadata, limit)
        ratio, diagnostics = local_ratio(hidden, masked, restored, metadata, b, limit, methods)
        camera = camera_develop(restored, metadata, matrix)
        edge_scene = edge(camera, to_scene(camera.copy(), metadata), methods, limit)[0]
        # Put the RGB-only result back in camera-linear units at the tested
        # positions. Score C Edge and C Opposed in the same *developed* space,
        # not against raw DN. No inverse is used to write sensor data.
        transform = np.diag(metadata.as_shot_wb) @ metadata.camera_to_acescg.T
        edge_scene, _ = masked_edge(to_scene(camera.copy(), metadata), edge_scene, c, methods, measurement)
        edge_camera = edge_scene @ np.linalg.inv(transform).astype(np.float32)
        group = {}
        for key, mask in tests.items():
            candidates = dict(clipped=masked, opposed=normalized(restored, metadata))
            if key == 'B':
                candidates['ratio'] = normalized(ratio, metadata)
            native = {name: native_error(value, norm, mask, metadata) for name, value in candidates.items()}
            edge_comparison = {}
            if key == 'C':
                for name, frame in (('opposed', camera), ('edge', edge_camera)):
                    errors, gradients = [], []
                    for r, c, _, rgb in phases(metadata):
                        selection = mask[r::2, c::2]
                        err = (frame[r::2, c::2, rgb] - source_camera[r::2, c::2, rgb]).astype(np.float64)
                        errors.append(err[selection])
                        gradients.extend((np.diff(err, axis=0)[selection[1:] & selection[:-1]],
                                          np.diff(err, axis=1)[selection[:, 1:] & selection[:, :-1]]))
                    result = error_values(np.concatenate(errors))
                    if result is not None:
                        result['same_phase_gradient_error'] = error_values(np.concatenate(gradients))
                    edge_comparison[name] = result
            group[key] = dict(native=native, developed_camera=edge_comparison,
                              n=int(mask.sum()), minimum_met=int(mask.sum()) >= measurement['minimum_holdout_rgb_sites_for_comparison'])
        output[str(limit)] = dict(classes=group, ratio_gate=diagnostics,
                                  opposed_untouched_at_all_valid_sites=bool(np.array_equal(restored[masked < limit], hidden[masked < limit])),
                                  ratio_untouched_at_all_valid_sites=bool(np.array_equal(ratio[masked < limit], hidden[masked < limit])))
    return output
