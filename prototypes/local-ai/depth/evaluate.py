"""Replay fixed photographic depth cases as isolated, two-thread CPU jobs."""
import argparse
from contextlib import contextmanager
import gc
import json
import os
from pathlib import Path
from random import Random
import subprocess
import sys
from threading import Event, Thread
from time import perf_counter

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw
import psutil

from compare import (edit, focus, mask_setup, masks, peak, point_sample, polygon,
                     score_mask)
from model import cache_field, project, sample_field, GRAPH
from photos import RECIPE, digest, load, pixel, proxy

HERE = Path(__file__).resolve().parent
DEFAULT_SPEC = HERE / 'cases.json'
TIMING = 'Measured under concurrent load, indicative only'
_probe = None


def save_json(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + '\n', encoding='utf-8')


def greyscale(x):
    return np.repeat(np.round(np.clip(x, 0, 1)[..., None]*255).astype(np.uint8), 3, axis=2)


def grid_jpg(path, rows, title, edge=None):
    # No resampling when edge is None. The native comparison must be opened at 1:1.
    images = [[(name, Image.fromarray(proxy(x, edge) if edge else x)) for name, x in row] for row in rows]
    w = max(sum(x.width for _, x in row) for row in images)
    h = 26 + sum(max(x.height for _, x in row) + 21 for row in images)
    page = Image.new('RGB', (w, h), '#171717')
    draw = ImageDraw.Draw(page)
    draw.text((5, 5), title, fill='white')
    y = 26
    for row in images:
        x = 0
        for name, im in row:
            draw.text((x + 5, y + 3), name, fill='white')
            page.paste(im, (x, y + 20))
            x += im.width
        y += max(im.height for _, im in row) + 21
    page.save(path, quality=95, subsampling=0)


def window(point, shape, width=320, height=230):
    h, w = shape[:2]
    cx, cy = pixel(point, shape)
    width, height = min(width, w), min(height, h)
    x0, y0 = max(0, min(cx-width//2, w-width)), max(0, min(cy-height//2, h-height))
    return np.arange(y0, y0+height), np.arange(x0, x0+width)


def tint(rgb, strength, color, amount=.7):
    a = np.clip(strength * amount, 0, 1)[..., None]
    return np.round(rgb*(1-a) + np.array(color)*a).astype(np.uint8)


def peak_overlay(rgb, values):
    return tint(rgb, np.sqrt(values), (255, 64, 38))


def fit_order(rgb, spec, rows):
    im = Image.fromarray(rgb)
    draw = ImageDraw.Draw(im)
    for i, ((_, n, f), row) in enumerate(zip(spec.get('pairs', []), rows), 1):
        for point, label, col in ((n, f'N{i}', '#ffb237'), (f, f'F{i}', '#5ddaff')):
            x, y = pixel(point, rgb.shape)
            draw.ellipse((x-9, y-9, x+9, y+9), outline=col, width=3)
            draw.text((x+11, y-7), label, fill=col, stroke_width=2, stroke_fill='black')
    return np.asarray(im)


def focus_panels(path, panels, ident):
    rows = []
    for label, rgb, pk, band in panels:
        cy, cx = rgb.shape[0]//2, rgb.shape[1]//2
        ys = slice(max(0, cy-105), cy+105)
        xs = slice(max(0, cx-150), cx+150)
        im = rgb[ys, xs]
        sharp, selected = pk[ys, xs], band[ys, xs]
        rows.append([(label, im), ('peaking', peak_overlay(im, sharp)),
                     ('peaking inside selected depth band', peak_overlay(tint(im, selected, (35, 139, 246), .22), sharp*selected))])
    grid_jpg(path, rows, f'{ident}   |   100% source pixels   |   blue = selected depth band, red = fine detail')


def mask_trial(rgb, pr, field, d, spec, settings, ident, gallery):
    setup = mask_setup(pr, d, spec, settings)
    ps = polygon(pr.shape, spec['positive'])
    ns = np.logical_or.reduce([polygon(pr.shape, r) for r in spec['protected']]) & ~ps
    u = ~(ps | ns)
    fit_masks = masks(pr, d, pr.shape, np.arange(pr.shape[0]), np.arange(pr.shape[1]), setup, spec, settings)
    scores = {k: score_mask(v, u, ps, ns) for k, v in fit_masks.items()}
    order = list(scores)
    Random(20261205 + int(ident[:2])).shuffle(order)
    labels = dict(zip('ABCD', order))
    fit = [(label, fit_masks[m]) for label, m in labels.items()]
    ground = tint(tint(pr, ps, (74, 231, 113), .45), ns, (255, 67, 52), .45)
    grid_jpg(gallery / (ident + '-fit.jpg'),
             [[('original', pr), ('labels (green target, red protect)', ground), ('depth (white near)', greyscale(d))],
              [(letter + ' mask', greyscale(mask)) for letter, mask in fit],
              [(letter + ' +2 EV', edit(pr, mask, 2)) for letter, mask in fit],
              [(letter + ' -2 EV', edit(pr, mask, -2)) for letter, mask in fit]],
             f'{ident}   |   Fit view   |   A-D key in results.json and README', edge=282)
    yy, xx = window(spec['crop'], rgb.shape)
    exact = rgb[yy[0]:yy[-1]+1, xx[0]:xx[-1]+1]
    exact_depth = sample_field(field, rgb.shape, yy, xx)
    native_masks = masks(exact, exact_depth, rgb.shape, yy, xx, setup, spec, settings)
    grid_jpg(gallery / (ident + '-100pct.jpg'),
             [[('original crop', exact), ('depth (white near)', greyscale(exact_depth))],
              [(letter + ' mask', greyscale(native_masks[m])) for letter, m in labels.items()],
              [(letter + ' +2 EV', edit(exact, native_masks[m], 2)) for letter, m in labels.items()],
              [(letter + ' -2 EV', edit(exact, native_masks[m], -2)) for letter, m in labels.items()]],
             f'{ident}   |   100% (view at actual pixels)   |   same blind A-D ordering as Fit')
    dscore = scores['depth']
    return dict(near=setup['near'], far=setup['far'], abstained=setup['near'] - setup['far'] < settings['depth_click_min_separation'],
                methods=scores, blind_key=labels, native_crop_xywh=[int(xx[0]), int(yy[0]), len(xx), len(yy)],
                depth_passes_quantitative_screen=dscore['positive_mean'] >= settings['mask_positive_mean_min'] and
                dscore['protected_p99_ev'] <= settings['mask_protected_p99_ev_max'])


def memory():
    if _probe is not None:
        return _probe() / 1024**2
    proc = psutil.Process()
    m = proc.memory_info()
    if hasattr(m, 'peak_wset'):
        return m.peak_wset / 1024**2
    import resource
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1024**2 if sys.platform == 'darwin' else 1024)


@contextmanager
def sample_peak():
    """Fresh per-image high-water sample when reusing an already-started process."""
    global _probe
    gc.collect()
    proc = psutil.Process()
    highest = proc.memory_info().rss
    stop = Event()

    def sample():
        nonlocal highest
        highest = max(highest, proc.memory_info().rss)
        return highest

    def loop():
        while not stop.wait(.02):
            sample()

    worker = Thread(target=loop, daemon=True)
    _probe = sample
    worker.start()
    try:
        yield
    finally:
        stop.set()
        worker.join()
        _probe = None


def case_run(case, a, settings, choices):
    start = perf_counter()
    cv2.setNumThreads(a.threads)
    gallery = a.output / 'gallery'
    cache = a.output / 'cache'
    per_photo = a.output / 'per-photo'
    for folder in [gallery, cache, per_photo]:
        folder.mkdir(parents=True, exist_ok=True)
    ident = case['id']
    path = a.photos / case['photo']
    source = digest(path)
    if source != case['sha256']:
        raise ValueError(f'Source changed: {path}')
    decode_start = perf_counter()
    rgb = load(path)
    pr = proxy(rgb)
    decode_ts = perf_counter() - decode_start
    native_shape = rgb.shape
    depth_start = perf_counter()
    field, diag = cache_field(pr, source, native_shape, a.models, cache, a.threads, a.force)
    depth_total = perf_counter() - depth_start
    peak_depth = memory()
    d = project(field, pr.shape)
    row = dict(id=ident, photo=case['photo'], source_sha256=source, native_shape=list(native_shape[:2]),
               proxy_shape=list(pr.shape[:2]), intent=case['intent'], decode_s=decode_ts,
               depth_subtotal_s=depth_total, peak_through_depth_mib=peak_depth,
               peak_method='20 ms sampled working-set high water' if _probe else 'process lifetime high water',
               order_scope=case.get('order_scope', 'clear'), **diag)
    row['pairs'] = []
    for name, near, far in case.get('pairs', []):
        val_n, val_f = [point_sample(field, point) for point in (near, far)]
        delta = val_n - val_f
        row['pairs'].append(dict(label=name, near=val_n, far=val_f, margin=delta,
                                 verdict='correct' if delta >= settings['order_delta'] else 'reversed' if -delta >= settings['order_delta'] else 'tie'))
    if 'focus' in case:
        focus_result, panels = focus(rgb, field, case['focus'], settings)
        row['focus'] = focus_result
        if not a.timing_only:
            focus_panels(gallery / (ident + '-focus-100pct.jpg'), panels, ident)
            pk, _ = peak(pr)
            band = np.abs(d-focus_result['band_center']) <= settings['focus_band_half_width']
            grid_jpg(gallery / (ident + '-focus-fit.jpg'),
                     [[('oriented SDR + pair labels', fit_order(pr, case, row['pairs'])),
                       ('relative depth (white near)', greyscale(d)), ('noise-subtracted peaking', peak_overlay(pr, pk)),
                       ('band peaking (blue band)', peak_overlay(tint(pr, band, (35,139,246), .25), pk*band))]],
                     f'{ident}   |   Fit view   |   Native peaking is a separate crop check', edge=310)
        for trial in choices:
            if 'band_points' in trial and ident in trial['frames']:
                point = trial['band_points'][trial['frames'].index(ident)]
                res, _ = focus(rgb, field, {'band_point': point, 'regions': case['focus']['regions']}, settings)
                row.setdefault('focus_override', {})[trial['id']] = res
    if 'mask' in case and not a.timing_only:
        row['mask'] = mask_trial(rgb, pr, field, d, case['mask'], settings, ident, gallery)
    row.update(total_s=perf_counter() - start, peak_entire_job_mib=memory(), timing_note=TIMING)
    save_json(per_photo / (ident + '.json'), row)
    print(f"{ident} | decode {decode_ts:.2f}s | depth {depth_total:.2f}s | peak {peak_depth:.0f} MiB | {TIMING}", flush=True)


def choose(scores, floor, ratio):
    ordered = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    if not ordered or ordered[0][1] < floor:
        return 'insufficient texture'
    if len(ordered) > 1 and ordered[0][1] <= ordered[1][1] * ratio:
        return 'too close'
    return ordered[0][0]


def decisions(spec, rows):
    s = spec['thresholds']
    focus = {'single_frame': {}, 'frame_choices': []}
    methods = {'peaking': s['focus_peaking_min'], 'band_peaking': s['focus_peaking_min'],
               'gradient_energy': s['focus_gradient_min']}
    for case in spec['cases']:
        label = case.get('focus', {}).get('target')
        ident = case['id']
        if not label or ident not in rows:
            continue
        focus['single_frame'][ident] = {'expected':label, **{
            method: choose({name: values[method] if method != 'band_peaking' or values['band_fraction'] >= s['focus_min_band_coverage'] else 0
                            for name, values in rows[ident]['focus']['regions'].items()}, floor, s['focus_winner_ratio'])
            for method, floor in methods.items()}}
        focus['single_frame'][ident]['depth_only_nearest_control'] = choose({
            name: val['depth_only'] for name, val in rows[ident]['focus']['regions'].items()}, s['order_delta'], 1.0)
    for trial in spec['frame_choices']:
        frames, region = trial['frames'], trial['region']
        if not all(x in rows for x in frames):
            continue
        data = {x: rows[x].get('focus_override',{}).get(trial['id'], rows[x]['focus'])['regions'][region] for x in frames}
        out = dict(trial)
        for method, floor in methods.items():
            scores = {x: values[method] if method != 'band_peaking' or values['band_fraction'] >= s['focus_min_band_coverage'] else 0
                      for x, values in data.items()}
            out[method] = dict(scores=scores, winner=choose(scores, floor, s['focus_winner_ratio']))
        out['depth_only'] = 'no cross-frame focus prediction (relative units, not sharpness)'
        focus['frame_choices'].append(out)
    return focus


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--photos', type=Path, required=True, help='Root containing HDR Test Images and Focus Stacks')
    p.add_argument('--models', type=Path, required=True)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--spec', type=Path, default=DEFAULT_SPEC)
    p.add_argument('--threads', type=int, default=2)
    p.add_argument('--only', action='append')
    p.add_argument('--force', action='store_true', help='Retime model inference instead of reusing the field')
    p.add_argument('--timing-only', action='store_true')
    p.add_argument('--reuse-process', action='store_true', help='Avoid repeated imports and sample a fresh RSS peak per image')
    p.add_argument('--worker', action='store_true', help=argparse.SUPPRESS)
    a = p.parse_args()
    if a.output.resolve().is_relative_to(a.photos.resolve()):
        p.error('choose an output directory outside the read-only photos root')
    spec = json.loads(a.spec.read_text(encoding='utf-8'))
    selected = [c for c in spec['cases'] if not a.only or c['id'] in a.only]
    if not 1 <= a.threads <= 4 or not selected or (a.only and len(selected) != len(a.only)):
        p.error('use 1–4 threads and existing case ids')
    if a.worker:
        case_run(selected[0], a, spec['thresholds'], spec['frame_choices'])
        return
    env = {**os.environ, 'OMP_NUM_THREADS':str(a.threads), 'OPENBLAS_NUM_THREADS':str(a.threads),
           'MKL_NUM_THREADS':str(a.threads), 'PYTHONUTF8':'1'}
    for case in selected:
        if a.reuse_process:
            with sample_peak():
                case_run(case, a, spec['thresholds'], spec['frame_choices'])
            continue
        cmd = [sys.executable, __file__, '--photos', str(a.photos), '--models', str(a.models), '--output', str(a.output),
               '--spec', str(a.spec), '--threads', str(a.threads), '--only', case['id'], '--worker']
        subprocess.run(cmd + (['--force'] if a.force else []) + (['--timing-only'] if a.timing_only else []), env=env, check=True)
    rows = {c['id']: json.loads((a.output / 'per-photo' / (c['id'] + '.json')).read_text(encoding='utf-8')) for c in selected}
    pairs = [pair for c in rows.values() if c['order_scope'] == 'clear' for pair in c['pairs']]
    n = sum(p['verdict'] == 'correct' for p in pairs)
    result = dict(cases_sha256=digest(a.spec), graph_sha256=GRAPH[1], developer_recipe=RECIPE,
                  order_correct=n, order_total=len(pairs), order_passed=n/len(pairs) >= spec['thresholds']['order_rate'] if pairs else None,
                  ort=ort.__version__, provider='CPUExecutionProvider', timing_note=TIMING, machine='Windows / AMD Ryzen 5 7600',
                  threads=a.threads, focus=decisions(spec, rows), cases=list(rows.values()), missing=spec['missing'])
    save_json(a.output / 'results.json', result)
    print(f'{n}/{len(pairs)} clear pairs correct. See {a.output / "results.json"}.')


if __name__ == '__main__':
    main()
