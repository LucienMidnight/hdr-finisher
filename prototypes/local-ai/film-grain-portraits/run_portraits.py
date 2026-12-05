"""CPU-only portrait holdout. Keep the original RAWs and round-one code read-only."""
from argparse import ArgumentParser
from contextlib import ExitStack, contextmanager
from hashlib import sha256
import json
from pathlib import Path
import random
import sys
import tempfile
from time import perf_counter

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'film-grain-denoise'))
import run_experiment as rd
from hdr_finisher.exporters import _StagedDelivery, _render_mapped, share_delivery_grain

from survey import ROOT, rawpy, iso
from PIL import Image, ImageCms, ImageDraw
import cv2
import numpy as np

OUT = rd.CODE / 'output/local-ai-review/film-grain-portraits'
CASES = HERE / 'cases.json'
KIND = rd.PreviewKind.SDR
TITLES = {'b': 'Current Clean Grain', 'c': 'Current Clean Grain + extra colour cleanup',
          'd': 'Current Clean Grain + Film Grain', 'e': 'Current Clean Grain + extra colour cleanup + Film Grain'}
PAIR_LABELS = {'1': 'No Film Grain on either side', '2': 'Same Film Grain on both sides'}


@contextmanager
def source_session(photo, directory):
    store = rd.SessionStore(file_back_sources=True)
    old_profile = rd.config.APP_DATA_DIR
    rd.config.APP_DATA_DIR = directory / 'profile'
    options = rd.RawImportSettings()
    options.lens.mode = 'off'  # keep the oriented RAW grid fixed for the marked rectangles
    path = ROOT / photo['source']
    try:
        with rawpy.imread(str(path)) as raw:
            if 'iso' in photo and iso(raw) != photo['iso']:
                raise AssertionError(f'Unexpected ISO for {path.name}')
        session = store.prepare_session(path, raw_import_settings=options, eager_peak_candidates=False)
        if 'sha256' in photo and photo['sha256'] != session.source_fingerprint_sha256:
            raise AssertionError(f'RAW has changed: {path.name}')
        if not rd.geometry_is_identity(session.adjustments.shared.geometry) or session.framing.enabled:
            raise AssertionError('Crop coordinates require identity geometry and no framing')
        session.adjustments.hdr.highlight_section_enabled = False
        session.adjustments.sdr.exposure = photo.get('exposure_ev', 0)
        yield session
    finally:
        store.clear(drain_recovery=False)
        rd.config.APP_DATA_DIR = old_profile


def prepare_clean(job, session, state, directory):
    """Round-one delivery source, only the enabled SDR input needed by B–E."""
    session.denoise = rd.DenoiseDocumentSettings(enabled=True)
    with ExitStack() as maps:
        def mapped(render):
            frame = _render_mapped(directory / f'clean-{len(job.mapped_frames)}.rgb', render)
            if not isinstance(frame, rd.DeliveryFrame):
                return frame
            array = maps.enter_context(frame.map('r'))
            job.mapped_frames[id(array)] = frame
            return array

        with share_delivery_grain(session, state, render_grain=mapped):
            parts = job._sources(KIND, state)
        job.mapped_frames.clear()
    return parts


def lab(rgb):
    # SDR output from Grade is linear sRGB. Measure before PNG quantization.
    return cv2.cvtColor(np.clip(rgb, 0., 1.), cv2.COLOR_LRGB2Lab)


def chroma(rgb):
    """Same fine and broad spatial scales as round one, on displayed SDR Lab."""
    opp = np.ascontiguousarray(lab(rgb)[..., 1:])
    fine = opp - cv2.GaussianBlur(opp, (7, 7), 1.2)
    broad = cv2.GaussianBlur(opp, (0, 0), 6.) - cv2.GaussianBlur(opp, (0, 0), 27.)
    # Stay outside even the broad Gaussian's support so crop edge padding is irrelevant.
    def rms(field):
        interior = field[82:-82, 82:-82]
        if min(interior.shape[:2]) < 28:
            raise ValueError('Backdrop crop too small for the broad chroma measure')
        return float(np.sqrt(np.mean(np.sum(interior ** 2, axis=-1), dtype=np.float64)))

    return {'fine_lab_rms': rms(fine), 'broad_lab_rms': rms(broad),
            'mean_lab_ab': opp[82:-82, 82:-82].mean(axis=(0, 1), dtype=np.float64).tolist()}


def blind_key(cases):
    rng = random.Random(cases['blind_seed'])
    key = {}
    for pair_id, pair in {'1': 'bc', '2': 'de'}.items():
        for photo in cases['photos']:
            left, right = rng.sample(list(pair), 2)
            key[f'{pair_id}-{photo["id"]}.png'] = {'left': left, 'right': right}
    return key


def write_sheet(path, title, rows):
    """One lossless sheet, with the crop pixels pasted exactly once at 1:1."""
    margin, gap = 16, 16
    width = max(img.shape[1] for _, pair in rows for img in pair)
    heights = [max(img.shape[0] for img in pair) + 24 for _, pair in rows]
    image = Image.new('RGB', (2 * (margin + width) + gap, sum(heights) + 64), '#191919')
    draw = ImageDraw.Draw(image)
    cols = (margin, margin + width + gap)
    draw.text((margin, 13), title, font_size=16, fill='#ffffff')
    for x, label in zip(cols, ('LEFT', 'RIGHT'), strict=True):
        draw.text((x, 38), label, font_size=14, fill='#ffffff')
    y = 58
    for (label, pair), height in zip(rows, heights, strict=True):
        for x, rgb in zip(cols, pair, strict=True):
            draw.text((x, y), label, font_size=12, fill='#cccccc')
            image.paste(Image.fromarray(rgb), (x, y + 19))
        y += height
    path.parent.mkdir(parents=True, exist_ok=True)
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
    image.save(path, format='PNG', icc_profile=profile)


def validate_rects(photo, shape):
    h, w = shape[:2]
    if [w, h] != photo['size']:
        raise AssertionError(f'Unexpected app orientation/size for {photo["id"]}: {w} x {h}')
    for tag, (x0, y0, x1, y1) in photo['regions'].items():
        if not (0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h):
            raise AssertionError(f'Out-of-bounds region: {tag}')
        if tag == 'Backdrop' and min(x1 - x0, y1 - y0) < 192:
            raise AssertionError('Backdrop lacks a usable interior')


def scout(relpaths):
    """Source-only real app mapping, without any Denoise or Film Grain arm."""
    dest = OUT / 'scout'
    dest.mkdir(parents=True, exist_ok=True)
    for i, rel in enumerate(relpaths, 1):
        with tempfile.TemporaryDirectory(prefix='app-scout-', dir=OUT) as tmp:
            with source_session({'source': rel}, Path(tmp)) as session:
                state = rd.state_for(session.adjustments, False)
                h, w = session.image.shape[:2]
                proxy = rd.fit(session.image, 1120)
                result = rd.adj.apply_fixed_source_adjustments(proxy, state, KIND, color_context=session.color_context)
                image = Image.fromarray(rd.display(result, KIND))
                draw = ImageDraw.Draw(image)
                for p in range(5, 100, 5):
                    x, y = image.width * p // 100, image.height * p // 100
                    draw.line((x, 0, x, image.height), fill='#aaaaaa', width=1)
                    draw.line((0, y, image.width, y), fill='#aaaaaa', width=1)
                    draw.text((x + 2, 2), str(p), fill='white', stroke_width=1, stroke_fill='black')
                    draw.text((2, y + 2), str(p), fill='white', stroke_width=1, stroke_fill='black')
                output = dest / (Path(rel).stem + '-app.png')
                image.save(output)
                rd.log(rel, [w, h], session.source_fingerprint_sha256, output.name)


def run_photo(photo, key, case_hash, workers):
    start = perf_counter()
    start_peak = rd.seam.peak_rss()
    with tempfile.TemporaryDirectory(prefix='render-', dir=OUT) as tmp:
        directory = Path(tmp)
        with source_session(photo, directory) as session:
            validate_rects(photo, session.image.shape)
            state = rd.state_for(session.adjustments, False)
            on = rd.state_for(session.adjustments, True)
            seed = state.shared.film_grain_seed
            rd.log(photo['id'], 'opened', photo['size'])
            job = _StagedDelivery(session, directory, share_hdr=False)
            t = perf_counter()
            base = prepare_clean(job, session, state, directory)
            clean_seconds = perf_counter() - t
            if base[1] is not None:
                raise AssertionError('Research grade should use the same native RAW for SDR')
            rd.log(photo['id'], 'current Clean Grain prepared', f'{clean_seconds:.2f}s')
            candidate, cleanup = rd.ready_cleanup(directory / 'targeted.rgb', base[0], workers=workers)
            rd.log(photo['id'], 'extra cleanup ready', f'{cleanup["seconds"]:.2f}s')
            targeted = (candidate, *base[1:])
            # The round-one renderer exposes float native windows for its seam probes.
            # Route every locked crop through that path, with no special processing.
            rects = {'seam-' + label: rect for label, rect in photo['regions'].items()}
            cache, shots, measurements, grain = {}, {}, {}, {}
            for arm, parts in {'b': base, 'c': targeted, 'd': base, 'e': targeted}.items():
                with_grain = arm in 'de'
                fit, native, calls, tile = rd.render_bounded(parts, on if with_grain else state,
                    KIND, session.color_context, rects, cache, with_grain)
                if with_grain:
                    if ([c['view'] for c in calls] != ['Fit proxy', *rects]
                            or any(c['seed'] != seed for c in calls)
                            or len(tile) != 1 or tile[0] > rd.CASE['gates']['grain_tile_max_abs']):
                        raise AssertionError(f'Grain seed, count or tile check failed: {arm}')
                elif calls or tile:
                    raise AssertionError(f'Grain unexpectedly ran: {arm}')
                grain[arm] = {'calls': calls, 'tile_max_abs': tile}
                shots[arm] = {**fit, **{name: rd.display(native['seam-' + name], KIND)
                                       for name in photo['regions']}}
                measurements[arm] = chroma(native['seam-Backdrop'])
                rd.log(photo['id'], arm, 'ready')
            for pair_id, pair_title in PAIR_LABELS.items():
                name = f'{pair_id}-{photo["id"]}.png'
                left, right = (key[name][side] for side in ('left', 'right'))
                rows = [(title, [shots[arm][region] for arm in (left, right)]) for title, region in
                        [('Whole photo (Fit)', 'Fit'), *[(f'{region} (100%)', region) for region in photo['regions']]]]
                write_sheet(OUT / 'blind' / name, f'Portrait {photo["id"][:2]} / Round {pair_id} / {pair_title}', rows)
            result = {'photo': photo, 'case_sha256': case_hash, 'source_grain_seed': seed,
                      'clean_grain_prepare_seconds': clean_seconds, 'whole_extra_cleanup': cleanup,
                      'grain_checks': grain, 'backdrop_chroma': measurements}
    result.update(timing_label='Windows PC, Ryzen 5 7600, CPU only, concurrent load, indicative',
                  cleanup_workers=workers, process_peak_working_set_bytes=rd.seam.peak_rss(),
                  process_peak_before_photo_bytes=start_peak, total_harness_wall_seconds=perf_counter() - start)
    rd.write_json(OUT / 'receipts' / f'{photo["id"]}.json', result)


def main():
    cv2.setNumThreads(1)
    args = ArgumentParser(description=__doc__)
    args.add_argument('--scout', nargs='+', metavar='RELATIVE_PHOTO_PATH')
    args.add_argument('--photo', action='append', help='run only the specified case ID(s)')
    args.add_argument('--cleanup-workers', type=int, choices=(1, 2), default=2)
    options = args.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    if options.scout:
        scout(options.scout)
        return
    case_bytes = CASES.read_bytes()
    case_hash = sha256(case_bytes).hexdigest()
    cases = json.loads(case_bytes)
    photos = cases['photos']
    if not 4 <= len(photos) <= 6 or len({p['id'] for p in photos}) != len(photos):
        raise AssertionError('Expected four to six unique locked photos')
    if {p['sha256'] for p in photos} & {p['sha256'] for p in rd.manifest_files() if p['name'] in rd.CASE['photos']}:
        raise AssertionError('A round-one photo was reused')
    if set(options.photo or ()) - {p['id'] for p in photos}:
        args.error('unknown photo ID')
    key = blind_key(cases)
    rd.write_json(OUT / 'blind-key.json', {'case_sha256': case_hash, 'arms': TITLES, 'sheets': key})
    for photo in photos:
        if not options.photo or photo['id'] in options.photo:
            run_photo(photo, key, case_hash, options.cleanup_workers)


if __name__ == '__main__':
    main()
