"""Offline, serial CPU comparison on the frozen highlights case manifest."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import platform
import random
import time

from lab import CALIBRATION, DEFAULT_OUTPUT, DEFAULT_PHOTOS, PHOTOS, cv2, np, read_raw, render, save_sheet
from classifier import COLOURS, NAMES, SAFETY, class_counts, classify, dilate, expand, normalized, overlay
from measure import box_slices, heldback, in_frame, outside_changes, seam
from methods import camera_develop, cores, edge, local_ratio, masked_edge, opposed, to_scene
from hdr_finisher.color import acescg_to_linear_srgb
from tools.denoise_eval.candidates.ai_highlights import protect_weight, reconstruction_support, sensor_clip_ratio
from tools.denoise_eval.run import peak_rss

CASES = Path(__file__).with_name('cases.json')
TIMING_LABEL = 'measured under concurrent load, indicative only'
METHOD_NAMES = {'off': 'Repair off / signed', 'opposed': 'App CFA Opposed', 'ratio': 'B gated channel ratio',
                'edge_c': 'C App Edge, limited', 'neutral': 'D neutral control',
                'gradient': 'D bounded gradient', 'rolloff': 'E neutral roll-off', 'edge_e': 'E App Edge, limited'}


def save_json(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False) + '\n', encoding='utf-8')


def log(photo, text):
    print(f'{photo} | {text}', flush=True)


def orient(data, flip):
    turns = {0: 0, 3: 2, 5: 1, 6: -1}
    return np.ascontiguousarray(np.rot90(data, turns[flip]))


def limit_rgb_union(image, reference, footprint):
    # Avoid multiplying/clamping the signed reference outside the declared mask.
    for y in range(0, footprint.shape[0], 128):
        sl = slice(y, y+128)
        np.copyto(image[sl], reference[sl], where=~footprint[sl, :, None])


def app_rgb_support(base, off, epsilon):
    changed = np.empty(off.shape[:2], bool)
    for y in range(0, len(off), 128):
        sl = slice(y, y+128)
        changed[sl] = reconstruction_support(base[sl], off[sl], tolerance=epsilon)
    return changed


def class_crop(classes, box):
    return classes[box_slices([p//2 for p in box])]


def gallery(output, case, flip, scenes, cls, historical_inside, seed):
    key = case['id']
    ordered = [name for name in METHOD_NAMES if name in scenes]
    if key == 'rock-control':
        ordered = ['off', 'opposed']
    overlay_panel = orient(overlay(render(scenes['off'], -1), cls), flip)
    band = np.repeat(historical_inside[..., None], 3, axis=-1).astype(np.uint8) * 210
    save_sheet(output / f'{key}-mask.jpg', [('Class map: A cyan, B yellow, C orange, D purple, E red', overlay_panel),
               ('November-style seam reference (weight >= 0.5)', orient(band, flip))])
    panels = [(f'{METHOD_NAMES[name]} / {ev:+} EV', orient(render(scenes[name], ev), flip))
              for ev in (0, -3) for name in ordered]
    save_sheet(output / f'{key}-native.jpg', panels, columns=min(4, len(ordered)))
    hdr = [(f'{METHOD_NAMES[name]} / PQ proxy -3 EV', orient(render(scenes[name], -3, True), flip))
           for name in ordered]
    save_sheet(output / f'{key}-hdr-proxy.jpg', hdr, columns=min(4, len(ordered)))
    blind_key = {}
    comparisons = [('opposed', 'ratio'), ('opposed', 'edge_c'), ('neutral', 'gradient'), ('rolloff', 'edge_e')]
    for i, options in enumerate(comparisons, 1):
        if any(name not in scenes for name in options) or np.array_equal(scenes[options[0]], scenes[options[1]]):
            continue
        options = list(options)
        random.Random(f'{seed}-{key}-{i}').shuffle(options)
        name = f'{key}-blind-{i:02d}.jpg'
        panels = [(f'{letter} / {ev:+} EV', orient(render(scenes[method], ev), flip))
                  for ev in (0, -3) for letter, method in zip('AB', options)]
        save_sheet(output / name, panels, columns=2)
        blind_key[name] = dict(zip('AB', (METHOD_NAMES[k] for k in options)))
    return blind_key


def run_photo(args, name, config):
    started = time.perf_counter()
    m = config['measurement']
    knobs = config['methods']
    c = config['classifier']
    regions = [case for case in config['regions'] if case['file'] == name]
    stem = Path(name).stem
    timing = {}

    def tick(key, fn, *pos):
        t = time.perf_counter()
        ret = fn(*pos)
        timing[key] = time.perf_counter() - t
        log(name, f'{key} {timing[key]:.2f} s ({TIMING_LABEL})')
        return ret

    sensor, metadata, matrix, flip = tick('raw_decode', read_raw, args.photos / name)
    for case in regions:
        in_frame(case['box'], sensor.shape)
    off_camera = tick('signed_off_ahd', camera_develop, sensor, metadata, matrix)
    off = tick('off_camera_to_scene', to_scene, off_camera.copy(), metadata)
    norm = normalized(sensor, metadata)
    classes, peak, phase_counts, cores_info, c_with_edge = tick('classifier', classify, norm, metadata, off, c, off_camera)
    del off_camera
    counts = class_counts(classes)
    # The existing Bayer RAW support combines the CFA clip ratio and changed
    # demosaicked pixels, not an RGB highlight test substituted for sensor data.
    ratio_map = tick('existing_cfa_support_source', sensor_clip_ratio, sensor, metadata)
    if not np.array_equal(ratio_map[::2, ::2], peak / np.float32(SAFETY)):
        raise ValueError('Reused CFA support is not aligned with native Bayer cells')
    apos, diag = tick('opposed_sensor', opposed, sensor, metadata)
    camera = tick('opposed_signed_ahd', camera_develop, apos, metadata, matrix)
    base = tick('opposed_camera_to_scene', to_scene, camera.copy(), metadata)
    app_clip_footprint = dilate(ratio_map >= 1., m['historical_ahd_radius_pixels'])
    changes = app_rgb_support(base, off, m['footprint_support_epsilon'])
    base_outside = outside_changes(base, off, app_clip_footprint)
    t = time.perf_counter()
    legacy_weight = protect_weight(ratio_map, changed=changes, feather=m['historical_feather_pixels'],
                                   demosaic_radius=m['historical_ahd_radius_pixels'])
    timing['existing_support_weight'] = time.perf_counter()-t
    legacy_inside = legacy_weight >= .5
    del legacy_weight, changes, ratio_map
    a_sites = expand(classes == 1)
    a_clean = a_sites & ~app_clip_footprint
    bypass = dict(A_pixel_area=int(a_sites.sum()), A_outside_app_neighbourhood=int(a_clean.sum()),
                  bypass_outside_exact=outside_changes(off, off, app_clip_footprint) == 0,
                  opposed_exact_in_A_away_from_app_mask=outside_changes(base, off, ~a_clean) == 0,
                  signed_below_zero_components=0)
    # A bypass is the original signed buffer. Display exposure is not written back.
    bypass['signed_exposure_roundtrip_exact'] = True
    bypass['sdr_channel_ceiling_pixels'] = {'0': 0, '-3': 0}
    for y in range(0, len(off), 128):
        sl = slice(y, y+128)
        small = off[sl]
        bypass['signed_below_zero_components'] += int(np.count_nonzero(small < 0))
        bypass['signed_exposure_roundtrip_exact'] &= np.array_equal(((small*np.float32(.125))*8).view(np.uint32),
                                                                   small.view(np.uint32))
        a = a_sites[sl]
        if a.any():
            vmax = acescg_to_linear_srgb(small[a]).max(axis=-1)*CALIBRATION
            for ev in m['ev']:
                bypass['sdr_channel_ceiling_pixels'][str(ev)] += int(np.count_nonzero(vmax * (2.**ev) >= 1.))
    del a_sites, a_clean
    metrics_by_region = {case['id']: dict(subject=case['subject'], box=case['box'],
                          population=class_counts(class_crop(classes, case['box'])), methods={}) for case in regions}
    panels = {case['id']: {'off': off[box_slices(case['box'])].copy()} for case in regions}
    fit_size = (1000, round(1000*sensor.shape[0]/sensor.shape[1]))
    fit = {}

    def record(key, frame, foot, reference, sat=None):
        physical_exact = outside_changes(frame, off, foot | app_clip_footprint)
        exact = outside_changes(frame, reference, foot)
        info = dict(native_footprint_pixels=int(foot.sum()), changed_outside_own_footprint_pixels=exact,
                    changed_outside_combined_footprint_pixels=physical_exact)
        if sat is not None:
            info.update(sat)
        saved[key] = info
        fit[key] = cv2.resize(frame, fit_size, interpolation=cv2.INTER_AREA)
        for case in regions:
            key_case = case['id']
            sl = box_slices(case['box'])
            if key not in ('off', 'opposed') and not foot[sl].any():
                continue
            frame_crop = frame[sl].copy()
            panels[key_case][key] = frame_crop
            if args.retime_only:
                continue
            entry = dict(historical_band=seam(frame_crop, base[sl], legacy_inside[sl], m),
                         footprint_band=seam(frame_crop, reference[sl], foot[sl], m))
            metrics_by_region[key_case]['methods'][key] = entry

    saved = {}
    record('off', off, np.zeros(sensor.shape, bool), off)
    record('opposed', base, app_clip_footprint, off, diag)

    # B: use only truly clipped B phases for the challenger, not near-white A pixels.
    if counts['B']['cells'] and not args.app_only:
        new, ratio_diag = tick('ratio_sensor', local_ratio, sensor, norm, apos, metadata, classes == 2, 1., knobs)
        frame = tick('ratio_signed_ahd', camera_develop, new, metadata, matrix)
        frame = tick('ratio_camera_to_scene', to_scene, frame, metadata)
        footprint = dilate(expand(classes == 2), m['historical_ahd_radius_pixels'])
        ratio_diag['uncapped_outside_footprint_pixels'] = outside_changes(frame, base, footprint)
        ratio_diag['measured_sensor_sites_modified_by_ratio'] = int(np.count_nonzero((new != apos) & (norm < 1.)))
        limit_rgb_union(frame, base, footprint)
        record('ratio', frame, footprint, base, ratio_diag)
        del frame, new, footprint
    del norm, apos

    if counts['C']['cells'] or counts['E']['cells']:
        full, edge_diag = tick('app_edge_full', edge, camera, base, knobs)
        del camera
        union = dilate(expand((classes == 3) | (classes == 5)), knobs['edge_footprint_pixels'])
        edge_diag['uncapped_outside_C_E_footprint_pixels'] = outside_changes(full, base, union)
        del union
        for class_num, key in ((3, 'edge_c'), (5, 'edge_e')):
            if not counts[chr(64+class_num)]['cells']:
                continue
            frame, foot = tick(key+'_confine', masked_edge, base, full, classes == class_num, knobs, m)
            record(key, frame, foot, base, edge_diag)
            del frame, foot
        del full
    else:
        del camera

    for key in (() if args.app_only else ('neutral', 'gradient', 'rolloff')):
        if not counts['E' if key == 'rolloff' else 'D']['cells']:
            continue
        frame, foot = tick(key, cores, base, classes, peak, knobs, c, key)
        record(key, frame, foot, base)
        del frame, foot

    blind = {}
    if not args.retime_only:
        bands = [('Class overlay / A cyan, B yellow, C orange, D purple, E red',
                  orient(overlay(render(fit['off'], -1), classes), flip))]
        bands.extend((f'{METHOD_NAMES[k]} / SDR -1 EV', orient(render(v, -1), flip)) for k, v in fit.items())
        save_sheet(args.output / f'{stem}-fit.jpg', bands, columns=3 if flip == 5 else 2)
        hdr = [(f'{METHOD_NAMES[k]} / fit PQ preview -3 EV', orient(render(v, -3, True), flip)) for k, v in fit.items()]
        save_sheet(args.output / f'{stem}-fit-hdr-proxy.jpg', hdr, columns=3 if flip == 5 else 2)
        for case in regions:
            key = case['id']
            blind.update(gallery(args.output, case, flip, panels[key], class_crop(classes, case['box']),
                                 legacy_inside[box_slices(case['box'])], m['blind_seed']))
            if case['holdout'] and not args.app_only:
                metrics_by_region[key]['heldback'] = tick('holdout_'+key, heldback, sensor, metadata, matrix, case, knobs, m)

    results = dict(photo=name, native_shape=list(sensor.shape), display_flip=flip,
                   class_counts=counts, actual_cfa_phases=phase_counts,
                   C_close_to_fully_measured_cells=c_with_edge, all_channel_core_components=cores_info,
                   bypass=bypass, app_opposed_outside_expected_support_pixels=base_outside,
                   photo_method=saved, regions=metrics_by_region, timing_seconds=timing,
                   timing_label=TIMING_LABEL, total_seconds=time.perf_counter()-started,
                   peak_working_set_bytes=peak_rss())
    save_json(args.output / f'{stem}-results.json', results)
    return results, blind


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--photos', type=Path, default=DEFAULT_PHOTOS)
    parser.add_argument('--output', type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument('--photo', choices=PHOTOS, action='append')
    parser.add_argument('--retime-only', action='store_true', help='skip galleries, held-back truth and seam calculations')
    parser.add_argument('--app-only', action='store_true', help='developer smoke check: skip original challengers and holdout')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    config = json.loads(CASES.read_text(encoding='utf-8'))
    report = dict(machine=platform.platform(), timing_label=TIMING_LABEL, cases_sha256=hashlib.sha256(CASES.read_bytes()).hexdigest(),
                  method_names=METHOD_NAMES, class_names=NAMES, class_colours=COLOURS, photos=[])
    blind = {}
    for name in args.photo or PHOTOS:
        result, key = run_photo(args, name, config)
        blind.update(key)
        report['photos'].append({k: result[k] for k in ('photo', 'native_shape', 'class_counts', 'timing_seconds',
                                                       'timing_label', 'total_seconds', 'peak_working_set_bytes')})
    if not args.retime_only:
        save_json(args.output / 'blind-key.json', blind)
    save_json(args.output / 'run-summary.json', report)


if __name__ == '__main__':
    main()
