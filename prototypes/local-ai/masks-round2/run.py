"""Run only the frozen Windows/Mac CPU prototype. No app or GPU is launched."""
import argparse
from collections import defaultdict
from datetime import datetime, timezone
import os
from pathlib import Path
import platform
import statistics
from time import perf_counter

from inputs import HERE, MODELS, OUTPUT, PHOTO_ROOT, proxy, read, source_path
import cv2
import numpy as np
import onnxruntime as ort
import psutil

from engine import Config, Session, elapsed
from evidence import box, downsample_labels, gallery, labels, metrics, overlap, persist
from freeze import LOCK, load_freeze, raster_hash
from lab_core import digest, verified_file, write_receipt
from prepare_models import FILES

PROCESS = psutil.Process()
cv2.setNumThreads(2)
SWEEP = {
    'round1-2t': Config(2, 2), 'split-4e-2d': Config(4, 2), 'balanced-4t': Config(4, 4),
    'physical-6t': Config(6, 6), 'split-6e-4d': Config(6, 4),
    '4t-spin': Config(4, 4, spinning=True), '4t-no-arena': Config(4, 4, arena=False),
}


def now():
    return datetime.now(timezone.utc).isoformat()


def cpu_start():
    return perf_counter(), psutil.cpu_times(), PROCESS.cpu_times()


def load_during(start):
    t, cpu, proc = start
    stop = psutil.cpu_times()
    proc_stop = PROCESS.cpu_times()
    own = (proc_stop.user - proc.user) + (proc_stop.system - proc.system)
    total = sum(stop) - sum(cpu)
    busy = total - (stop.idle - cpu.idle)
    # Windows includes interrupt/DPC time in system; use fields without duplication.
    if platform.system() == 'Windows':
        busy = stop.user - cpu.user + stop.system - cpu.system
        total = busy + stop.idle - cpu.idle
    return {'period_ms': elapsed(t), 'machine_busy_percent_all_logical': 100 * busy / max(total, .001),
            'estimated_other_busy_percent_all_logical': 100 * max(0., busy - own) / max(total, .001)}


def memory():
    info = PROCESS.memory_info()
    return {'working_set_bytes_at_read': info.rss,
            'os_peak_working_set_bytes': getattr(info, 'peak_wset', None),
            'os_peak_pagefile_usage_bytes': getattr(info, 'peak_pagefile', None)}


def prepare_photo(case, photos):
    path = verified_file(source_path(photos, case['source']), case['source_sha256'], case['source_bytes'])
    t = perf_counter()
    photo = read(path)
    fit = proxy(photo)
    rgb = np.asarray(photo)
    ms = elapsed(t)
    if raster_hash(rgb, np.uint8) != case['sdr_sha256'] or raster_hash(fit, np.uint8) != case['proxy_rgb_sha256']:
        raise ValueError(f'Source development differs from this Windows freeze: {path}')
    return rgb, fit, ms


def replay(session, rgb, case, mode, true_first_start=None, masks=None, p_masks=None):
    session.start_object()
    viewport = next(iter(case['native_crops'].values()))
    clicks = case['clicks']
    rows, previews, prior_proxy = [], [], None
    for i in range(len(clicks)):
        result = session.step(clicks[:i+1], rgb, viewport, mode, i == 0,
                              after_encode=true_first_start if i == 0 else None)
        times = result['timing']
        if i == 0:
            times['warm_first_final_sum_ms'] = (session.encode_times['total_ms'] +
                                               times['committed_display_ready_since_decode_start_ms'])
        if masks is not None:
            item = {'click': i+1, 'timing': times, 'committed_source': metrics(result['accepted'], masks),
                    'completed_proxy': metrics(result['proxy'], p_masks), 'preview_proxy': None}
            if result['preview'] is not None:
                live = result['preview']
                near_proxy = case['crops'][next(iter(case['crops']))]
                x, y, cw, ch = near_proxy
                pw, ph = case['proxy']
                nw, nh = case['native']
                dx, dy = max(1, round(.5 * cw * pw/nw)), max(1, round(.5 * ch * ph/nh))
                area = (max(0, x-dx), max(0, y-dy), min(pw, x+dx), min(ph, y+dy))
                item['preview_proxy'] = metrics(live, p_masks)
                item['preview_vs_completed_proxy_iou'] = overlap(live, result['proxy'])
                item['preview_vs_completed_proxy_iou_in_viewport'] = overlap(box(live, area), box(result['proxy'], area))
                item['preview_changed_pixels_in_viewport'] = int(np.count_nonzero(box(live ^ result['proxy'], area)))
                item['quick_changed_proxy_pixels_vs_previous_completed'] = int(np.count_nonzero(live ^ prior_proxy))
            if prior_proxy is not None:
                item['completed_changed_proxy_pixels_vs_previous_completed'] = int(np.count_nonzero(result['proxy'] ^ prior_proxy))
            prior_proxy = result['proxy']
            previews.append(result['preview'])
            rows.append(item)
        else:
            rows.append(times)
        if i + 1 == len(clicks):
            return rows, previews, result
        del result


def warm_session(config, models, prepared):
    session = Session(models, config)
    # Exercise real-sized kernels, then explicitly re-encode measured photos.
    session.prepare(prepared)
    session.decode([(prepared.width // 2, prepared.height // 2, 1)])
    session.start_object()
    return session


def sweep(args, report, cases):
    chosen = [c for c in cases if c['id'] in ('zebra', 'clear-straw', 'tree')]
    if not chosen:
        raise ValueError('Sweep uses zebra, clear-straw and tree only')
    prepared = [(c, *prepare_photo(c, args.photos)) for c in chosen]
    entries = {}
    for name, config in SWEEP.items():
        session = warm_session(config, args.models, prepared[0][2])
        samples = []
        for case, rgb, fit, _ in prepared:
            cpu = cpu_start()
            t = perf_counter()
            session.prepare(fit)
            rows, _, final = replay(session, rgb, case, 'progressive', t)
            samples.append({'id': case['id'], 'encode': session.encode_times, 'clicks': rows, 'cpu': load_during(cpu),
                            'final_proxy_sha256': raster_hash(final['proxy'], np.uint8),
                            'final_mask_sha256': raster_hash(final['accepted'], '<u2')})
            del final
        first = [s['clicks'][0]['warm_first_final_ms'] for s in samples]
        nxt = [r['quick_crop_display_ready_ms'] for s in samples for r in s['clicks'][1:]]
        stats = {'first_worst_ms': max(first), 'first_median_ms': statistics.median(first),
                 'quick_crop_worst_ms': max(nxt), 'quick_crop_median_ms': statistics.median(nxt)}
        entries[name] = {'settings': session.config, 'session_create_ms': session.startup_ms,
                         'cases': samples, 'summary': stats}
        print(name, {k: round(v, 1) for k, v in stats.items()}, flush=True)
        del session
    report['sweep'] = entries


def report_or_serial(args, out, report, cases):
    session = None
    by_source = defaultdict(list)
    for c in cases:
        by_source[c['source']].append(c)
    entries = []
    for _, group in by_source.items():
        rgb, fit, prep_ms = prepare_photo(group[0], args.photos)
        if session is None:
            session = warm_session(SWEEP[args.config], args.models, fit)
            report['config'] = {'name': args.config, 'session': session.config, 'session_create_ms': session.startup_ms}
        for iteration in range(args.repeat):
            source_runs = []
            t = None
            if args.lane == 'serial':
                load_mark = cpu_start()
                t = perf_counter()
                session.prepare(fit)
            else:
                session.prepare(fit)
            for index, case in enumerate(group):
                result = {'id': case['id'], 'run': iteration+1, 'prepared_source_ms': prep_ms,
                          'encoded_photo_at_case': index == 0, 'encode': session.encode_times,
                          'viewport_xyxy': next(iter(case['native_crops'].values()))}
                if args.lane == 'serial':
                    rows, _, final = replay(session, rgb, case, 'progressive', t if index == 0 else None)
                    result['clicks'] = rows
                    result['final_mask_sha256'] = raster_hash(final['accepted'], '<u2')
                    result['process_memory'] = memory()
                    source_runs.append(result)
                    print(case['id'], iteration+1, 'first', round(rows[0]['warm_first_final_sum_ms']),
                          'next crop', [round(r['quick_crop_display_ready_ms']) for r in rows[1:]], flush=True)
                    del final
                    continue
                native_masks = labels(case)
                proxy_masks = downsample_labels(native_masks, fit.size)
                result['modes'] = {}
                variants = {}
                for mode in ('full', 'one', 'progressive'):
                    load_mark = cpu_start()
                    rows, previews, final = replay(session, rgb, case, mode, masks=native_masks, p_masks=proxy_masks)
                    result['modes'][mode] = {'clicks': rows, 'cpu': load_during(load_mark),
                                             'final_mask_sha256': raster_hash(final['accepted'], '<u2')}
                    variants[mode] = previews
                if result['modes']['full']['final_mask_sha256'] != result['modes']['progressive']['final_mask_sha256']:
                    raise AssertionError('Progressive feedback changed the committed coverage')
                result['persistence'] = persist(out, case, final['accepted'], report['model'], report['freeze_sha256'])
                result['crops'] = gallery(out, case, rgb, fit, native_masks, final['accepted'], proxy_masks,
                                          variants, [r['timing'] for r in rows])
                print(case['id'], 'IoU', round(rows[-1]['committed_source']['iou'], 4),
                      'exact reload', result['persistence']['exact'], flush=True)
                entries.append(result)
                del final, native_masks, proxy_masks
            if args.lane == 'serial':
                load = load_during(load_mark)
                for result in source_runs:
                    result['source_interval_cpu_including_hashes'] = load
                entries.extend(source_runs)
        del rgb, fit
    report['cases'] = entries


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('lane', choices=('sweep', 'gallery', 'serial'))
    p.add_argument('--photos', type=Path, default=PHOTO_ROOT)
    p.add_argument('--models', type=Path, default=MODELS)
    p.add_argument('--config', choices=SWEEP, default='balanced-4t')
    p.add_argument('--repeat', type=int, default=1)
    p.add_argument('--only', nargs='+')
    p.add_argument('--tag', help='Optional new directory name under the round-two output')
    args = p.parse_args()
    if not 1 <= args.repeat <= 10 or (args.lane != 'serial' and args.repeat != 1):
        p.error('Repeats 1..10 are supported only for serial timing')
    folder = args.tag or args.lane
    if Path(folder).name != folder or folder in ('.', '..', 'labels', 'annotation'):
        p.error('--tag must be a single non-reserved folder name')
    out = OUTPUT / folder
    out.mkdir(parents=True, exist_ok=True)
    frozen = load_freeze()
    cases = [c for c in frozen['cases'] if not args.only or c['id'] in args.only]
    if not cases or (args.only and set(args.only) != {c['id'] for c in cases}):
        p.error('Unknown frozen case')
    for name, expected in FILES['sam'].items():
        verified_file(args.models / name, expected)
    model = {'id': 'mask-object-sam21-tiny', 'release': 'darktable-ai release-5.6.0',
             'graphs_and_config_sha256': FILES['sam'], 'provider': 'CPUExecutionProvider', 'ort': ort.__version__,
             'coverage_recipe': 'SAM guided proxy and seed component, then round-one guided source radius 8, eps .003'}
    report = {'schema': 1, 'started_utc': now(), 'lane': args.lane, 'freeze_sha256': digest(LOCK), 'model': model,
              'code_sha256': {p.name: digest(p) for p in HERE.glob('*.py')}, 'gates': frozen['gates'],
              'host': {'os': platform.platform(), 'cpu': platform.processor(), 'logical_cpus': os.cpu_count(),
                       'physical_memory_bytes': psutil.virtual_memory().total}, 'rss_before': memory()}
    if args.lane == 'sweep':
        sweep(args, report, cases)
    else:
        report_or_serial(args, out, report, cases)
    report.update({'finished_utc': now(), 'rss_after': memory()})
    write_receipt(out / 'results.json', report)
    print(out / 'results.json', flush=True)


if __name__ == '__main__':
    main()
