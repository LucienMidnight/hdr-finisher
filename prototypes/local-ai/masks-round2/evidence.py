"""Score locked masks, persist losslessly and make labelled 1:1 SDR evidence."""
from pathlib import Path
from time import perf_counter

from inputs import OUTPUT
import cv2
import numpy as np
from PIL import Image, ImageDraw

from engine import elapsed, u16
from freeze import raster_hash, read_json
from lab_core import digest, verified_file, write_receipt
from refine import ev
from trial import overlay, panel


def labels(case):
    masks = {}
    for key, rec in case['labels'].items():
        file = verified_file(OUTPUT / rec['file'], rec['sha256'])
        with Image.open(file) as image:
            mask = np.asarray(image, dtype=bool)
        if raster_hash(mask, np.uint8) != rec['raster_sha256']:
            raise ValueError(f'Wrong ground truth raster: {file}')
        masks[key] = mask
    return masks


def downsample_labels(masks, size):
    # Majority label per FIT pixel. Narrow vetoes can disappear at proxy size.
    return {k: cv2.resize(v.astype(np.uint8) * 255, size, interpolation=cv2.INTER_AREA) >= 128
            for k, v in masks.items()}


def metrics(alpha, masks):
    hard = alpha if alpha.dtype == bool else alpha >= 32768
    target = masks['target']
    tp = np.count_nonzero(hard & target)
    fp = np.count_nonzero(hard & ~target)
    target_count = np.count_nonzero(target)

    def fraction(num, den):
        return float(num / den) if den else None

    def coverage(correct):
        pixels = int(np.count_nonzero(correct))
        over_half = int(np.count_nonzero(hard & correct))
        mean_alpha = over_half if alpha.dtype == bool else np.sum(alpha, where=correct, dtype=np.uint64) / 65535
        return {'pixels': pixels, 'covered_at_half': fraction(over_half, pixels),
                'coverage_mean': fraction(mean_alpha, pixels)}

    return {'iou': fraction(tp, target_count + fp), 'precision_at_half': fraction(tp, tp + fp),
            'predicted_pixels_at_half': int(tp + fp), 'false_positive_pixels_at_half': int(fp),
            'false_negative_pixels_at_half': int(target_count - tp), 'target': coverage(target),
            'vetoes': {k: coverage(v) for k, v in masks.items() if k != 'target'}}


def overlap(a, b):
    union = np.count_nonzero(a | b)
    return float(np.count_nonzero(a & b) / union) if union else None


def box(array, rect):
    x, y, x1, y1 = rect
    return array[y:y1, x:x1]


def matches_artifact(path, provenance):
    meta = read_json(path.with_suffix('.json'))
    for key in ('source_sha256', 'transform', 'model', 'coverage_sha256_le_u16'):
        if meta.get(key) != provenance.get(key):
            raise ValueError(f'Wrong mask metadata: {key}')
    verified_file(path, meta['png_sha256'])
    with Image.open(path) as image:
        if image.mode != 'I;16' or list(image.size) != meta['transform']['source']:
            raise ValueError('Mask does not match stored depth or source geometry')
        return raster_hash(image, '<u2')


def persist(out, case, accepted, model, freeze_hash):
    path = out / 'accepted' / f"{case['id']}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    t = perf_counter()
    expected = raster_hash(accepted, '<u2')
    # This is a lab commit for verification, not approval of the mask quality.
    Image.fromarray(accepted).save(path)
    data = {'schema': 1, 'source': case['source'], 'source_sha256': case['source_sha256'],
            'source_bytes': case['source_bytes'], 'transform': case['transform'], 'model': model,
            'fixed_label_manifest_sha256': freeze_hash, 'clicks': case['clicks'],
            'coverage_sha256_le_u16': expected, 'png_sha256': digest(path), 'png_bytes': path.stat().st_size}
    write_receipt(path.with_suffix('.json'), data)
    saved_ms = elapsed(t)
    t = perf_counter()
    actual = matches_artifact(path, data)
    return {'mask': path.relative_to(out).as_posix(), 'hash_on_save': expected, 'hash_on_reload': actual,
            'exact': expected == actual, 'save_ms': saved_ms, 'verified_reload_ms': elapsed(t)}


def with_clicks(rgb, clicks):
    frame = Image.fromarray(rgb)
    draw = ImageDraw.Draw(frame)
    for i, (x, y, fg) in enumerate(clicks, 1):
        draw.ellipse((x-6, y-6, x+6, y+6), outline='black', width=3,
                     fill='#70f99d' if fg else '#ff7899')
        draw.text((x+9, y-9), str(i), fill='white', stroke_width=2, stroke_fill='black')
    return frame


def gallery(out, case, rgb, fit, masks, alpha, proxy_masks, variants, timing_rows):
    cid = case['id']
    target = masks['target']
    gallery_dir = out / 'gallery'
    gallery_dir.mkdir(parents=True, exist_ok=True)
    fit_rgb = np.asarray(fit)
    native_fit = cv2.resize(alpha, fit.size, interpolation=cv2.INTER_AREA)
    label_fit = u16(proxy_masks['target'])
    veto_fit = u16(np.logical_or.reduce([a for k, a in proxy_masks.items() if k != 'target']))
    row = [('Source / fixed clicks: green add, pink subtract', with_clicks(fit_rgb, case['clicks'])),
           ('Hard source label', overlay(fit_rgb, label_fit)), ('Fixed veto samples', overlay(fit_rgb, veto_fit))]
    strips = [('Committed source mask shown in Fit', overlay(fit_rgb, native_fit))]
    for i, preview in enumerate(variants['progressive'], 1):
        arm = timing_rows[i-1]
        if preview is not None:
            strips.append((f'Click {i} quick Fit / {arm["quick_fit_display_ready_ms"]:.0f} ms',
                           with_clicks(overlay(fit_rgb, u16(preview)), case['clicks'][:i])))
    panel(gallery_dir, f'{cid}-fit', [row, strips], f'{cid} | {case["source"]}', fit=(460, 440))
    crops = {}
    for name, rect in case['native_crops'].items():
        photo, final, truth = box(rgb, rect), box(alpha, rect), box(target, rect)
        ref = u16(truth)
        hard = final >= 32768
        diagnostic = photo.copy()
        miss, spill = truth & ~hard, hard & ~truth
        for where, color in ((miss, [72, 220, 255]), (spill, [255, 61, 185])):
            diagnostic[where] = np.rint(diagnostic[where] * .4 + np.asarray(color) * .6).astype(np.uint8)
        hard_ev = [(stop, ev(photo, ref, stop)) for stop in (2, -2)]
        final_ev = [(stop, ev(photo, final, stop)) for stop in (2, -2)]
        rows = [[('Source SDR', photo), ('Committed coverage overlay', overlay(photo, final)),
                 ('Cyan missed / pink extra, against label', diagnostic)],
                [('Committed +2 EV', final_ev[0][1]), ('Committed -2 EV', final_ev[1][1])],
                [('Hard label +2 EV (reference)', hard_ev[0][1]), ('Hard label -2 EV (reference)', hard_ev[1][1])]]
        panel(gallery_dir, f'{cid}-{name}-100pct', rows,
              f'{cid} / {name} | 100% source pixels per panel | {rect}')
        changed = {}
        # Supporting error counts, not a numerical replacement for visual review.
        for stop, found in final_ev:
            off = np.abs(found.astype(np.int16) - photo.astype(np.int16)).max(axis=2)
            changed[str(stop)] = {'outside_label_pixels_changed_at_least_8_of_255': int(np.count_nonzero((off >= 8) & ~truth))}
        crops[name] = {'rect': rect, 'hard_iou': overlap(truth, hard), 'miss_pixels_at_half': int(miss.sum()),
                       'spill_pixels_at_half': int(spill.sum()), 'sdr_edit': changed,
                       'file': f'gallery/{cid}-{name}-100pct.jpg'}
    return crops
