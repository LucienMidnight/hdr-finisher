"""Make local, anonymous, oriented JPEG proxies. No source writes or model calls."""

import argparse
import hashlib
import io
import json
import os
import random
import re
import warnings
from pathlib import Path

from PIL import Image, ImageCms, ImageDraw, ImageOps, ImageFont

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[2] / 'codebase/output/local-ai-review/tags-faces'
EDGE = 384
SEED = 261205
RAW = set('arw cr2 cr3 nef nrw dng orf rw2 raf pef srw'.split())
TYPES = RAW | set('jpg jpeg jfif png tif tiff bmp gif webp heic heif avif jxl exr hdr pfm'.split())
SRGB = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB'))


def save_json(path, obj):
    path.write_text(json.dumps(obj, indent=2) + '\n', encoding='utf-8')


def entries(path, skipped):
    try:
        with os.scandir(path) as src:
            return sorted((e for e in src if not e.name.startswith('.') and not e.is_symlink()),
                          key=lambda e: e.name.casefold())
    except OSError as e:
        skipped.append({'path': str(path), 'reason': f'could not list: {e}'})
        return []


def photo_files(path, skipped, depth=2):
    for e in entries(path, skipped):
        if e.is_file(follow_symlinks=False) and Path(e.name).suffix.lower()[1:] in TYPES:
            yield Path(e.path)
        elif depth and e.is_dir(follow_symlinks=False) and not getattr(os.path, 'isjunction', lambda _: False)(e.path):
            yield from photo_files(Path(e.path), skipped, depth - 1)


def load_thumbnail(path, edge=EDGE):
    """Read one source through a single route (RAW thumbnails only, no demosaic)."""
    fmt = path.suffix.lower()[1:]
    method = 'rendered'
    raw_flip = 0
    if fmt in RAW:
        import rawpy
        method = 'raw-embedded-jpeg'
        with rawpy.imread(str(path)) as raw:
            raw_flip = raw.sizes.flip
            thumb = raw.extract_thumb()
        if thumb.format != rawpy.ThumbFormat.JPEG:
            raise ValueError('no embedded JPEG (bitmap preview is not used)')
        stream = io.BytesIO(thumb.data)
    else:
        stream = path.open('rb')
    with stream, warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(stream) as source:
            orientation = source.getexif().get(274)
            icc = source.info.get('icc_profile')
            source.draft('RGB', (edge, edge))
            source.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            image = ImageOps.exif_transpose(source)
            if not orientation and raw_flip in (3, 5, 6):
                image = image.transpose({3: Image.Transpose.ROTATE_180, 5: Image.Transpose.ROTATE_90,
                                         6: Image.Transpose.ROTATE_270}[raw_flip])
            if icc:
                image = ImageCms.profileToProfile(image, io.BytesIO(icc), SRGB, outputMode='RGB')
            elif 'A' in image.getbands() or 'transparency' in image.info:
                rgba = image.convert('RGBA')
                matte = Image.new('RGB', rgba.size, (128, 128, 128))
                matte.paste(rgba, mask=rgba.getchannel('A'))
                image = matte
            else:
                image = image.convert('RGB')
    return image, method


def dhash(image):
    vals = list(image.convert('L').resize((9, 8), Image.Resampling.LANCZOS).getdata())
    result = 0
    for y in range(8):
        for x in range(8):
            result = (result << 1) | int(vals[9*y+x] > vals[9*y+x+1])
    return result


def split(event):
    h = hashlib.sha256(f'{SEED}/{event.casefold()}'.encode()).digest()
    return 'calibration' if int.from_bytes(h[:2], 'big') < 26214 else 'held-out'


def sheets(out, records, labels=None, *, prefix='input', selected=None, draw_annotations=None):
    """384 px at 1:1. Tile picture is top-left aligned, with local coordinates."""
    gallery = out / 'gallery'
    gallery.mkdir(exist_ok=True)
    records = [r for r in records if selected is None or r['id'] in selected]
    cols, rows = 4, 3
    width, height, top = 392, 432, 30
    font = ImageFont.load_default(size=14)
    for start in range(0, len(records), cols * rows):
        batch = records[start:start+cols*rows]
        page = Image.new('RGB', (cols*width, top+((len(batch)+cols-1)//cols)*height), (26, 28, 30))
        draw = ImageDraw.Draw(page)
        heading = 'AGENT-MADE VISUAL LABELS' if prefix == 'labels' else prefix.upper()
        draw.text((4, 6), f'{heading} | tile image starts at local (0, 0) | 384 px max edge', font=font, fill='white')
        for n, r in enumerate(batch):
            x, y = 4 + n % cols * width, top + n // cols * height
            with Image.open(out / 'thumbs' / f"{r['id']}.jpg") as im:
                page.paste(im, (x, y))
            draw.text((x, y+EDGE+3), f"{r['id']}   {r['width']}x{r['height']}   {r['split']}   {r['source']}",
                      font=font, fill='white')
            if labels:
                label = labels[r['id']]
                if draw_annotations:
                    description = draw_annotations(draw, x, y, r, label)
                else:
                    description = ', '.join(label['scenes'] + label['objects']) or 'No vocabulary tags'
                    for f in label['faces']:
                        l, t, w, h = f['xywh']
                        draw.rectangle((x+l, y+t, x+l+w, y+t+h), outline='#79f4b1', width=2)
                draw.text((x, y+EDGE+23), description, font=font, fill='#e0e8ee')
        page.save(gallery / f'{prefix}-{1+start//(cols*rows):02}.jpg', quality=92)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--photos', type=Path, default=Path('D:/Photos'))
    parser.add_argument('--output', type=Path, default=OUTPUT)
    parser.add_argument('--library-count', type=int, default=96)
    parser.add_argument('--augment-event', type=Path, action='append', default=[], help='photo-root-relative event')
    parser.add_argument('--per-augment-event', type=int, default=12)
    parser.add_argument('--exclude', nargs='*', default=[], help='visual duplicate IDs, before labels are locked')
    args = parser.parse_args()
    photos = args.photos.resolve(strict=True)
    out = args.output.resolve()
    if out.is_relative_to(photos) or photos.is_relative_to(out):
        parser.error('photo and output roots must be disjoint')
    extend = args.augment_event or args.exclude
    if extend and (out / 'case.json').exists():
        parser.error('sample is frozen')
    if not extend:
        (out / 'thumbs').mkdir(parents=True, exist_ok=False)
    import pillow_heif
    pillow_heif.register_heif_opener(thumbnails=False)
    skipped, records, seen, fingerprints = [], [], set(), {}
    rng = random.Random(SEED)
    next_id = 1
    if extend:
        original = (out / 'sample.json').read_text(encoding='utf-8')
        if not (out / 'initial-sample.json').exists():
            (out / 'initial-sample.json').write_text(original, encoding='utf-8')
        old = json.loads(original)
        skipped.extend(old['skipped'])
        for row in old['records']:
            idx = row['id']
            next_id = max(next_id, int(idx[1:])+1)
            seen.add(str(photos / row['path']).casefold())
            if idx in args.exclude:
                skipped.append({'path': row['path'], 'id': idx, 'reason': 'visual near-duplicate'})
                continue
            records.append(row)
            with Image.open(out / 'thumbs' / f'{idx}.jpg') as im:
                fingerprints[idx] = (dhash(im), im.width/im.height, idx)
        for skip in old['skipped']:
            seen.add(str(photos / skip['path']).casefold())

    def accept(path, event, source):
        nonlocal next_id
        key = str(path).casefold()
        if key in seen:
            return False
        seen.add(key)
        try:
            im, method = load_thumbnail(path)
            fingerprint = dhash(im)
            for last, last_ratio, last_id in fingerprints.values():
                if abs(im.width/im.height-last_ratio) <= .045 and (fingerprint ^ last).bit_count() <= 4:
                    skipped.append({'path': str(path), 'reason': 'near-duplicate', 'kept': last_id})
                    return False
        except Exception as exc:
            skipped.append({'path': str(path), 'reason': f'{type(exc).__name__}: {exc}'})
            return False
        idx = f'P{next_id:03}'
        next_id += 1
        dst = out / 'thumbs' / f'{idx}.jpg'
        im.save(dst, quality=90, subsampling=0, icc_profile=SRGB.tobytes())
        records.append({'id': idx, 'path': str(path.relative_to(photos)), 'event': event,
                        'split': split(event), 'source': source, 'recipe': method,
                        'width': im.width, 'height': im.height, 'sha256': hashlib.sha256(dst.read_bytes()).hexdigest()})
        fingerprints[idx] = (fingerprint, im.width/im.height, idx)
        return True

    if extend:
        for event in args.augment_event:
            event_dir = (photos / event).resolve(strict=True)
            if not event_dir.is_relative_to(photos) or event_dir == photos:
                parser.error('supplement must be an event inside the photo root')
            choices = list(photo_files(event_dir, skipped))
            rng.shuffle(choices)
            taken = 0
            for path in choices[:60]:
                if accept(path, event_dir.relative_to(photos).as_posix(), 'supplement'):
                    taken += 1
                    if taken >= args.per_augment_event:
                        break
        save_json(out / 'sample.json', {'seed': SEED, 'edge': EDGE, 'records': records, 'skipped': skipped})
        sheets(out, records, prefix='sample')
        sheets(out, records, prefix='supplement', selected={r['id'] for r in records if r['source'] == 'supplement'})
        print(f'Reviewed sample: {len(records)} photos, {len(skipped)} skips', flush=True)
        return

    curated = photos / 'HDR Test Images'
    for path in photo_files(curated, skipped, 0):
        # Stems identify bracket/format siblings within the curated directory.
        event = 'curated/' + re.sub(r'(?:_finished|_dxo.*|_01|-2)$', '', path.stem.lower())
        accept(path, event, 'curated')
    print('Curated thumbnails:', len(records), flush=True)
    roots = [Path(e.path) for e in entries(photos, skipped) if e.is_dir(follow_symlinks=False)
             and not os.path.isjunction(e.path) and e.name != curated.name]
    years = {}
    nonyear = []
    for root in roots:
        if re.fullmatch(r'20\d\d', root.name):
            event_dirs = [Path(e.path) for e in entries(root, skipped) if e.is_dir(follow_symlinks=False)
                          and not os.path.isjunction(e.path)]
            years[root.name] = event_dirs + [root]
        else:
            nonyear.append(root)
    years['other'] = nonyear
    for dirs in years.values():
        rng.shuffle(dirs)
    # Round robin across years, not drawn from hand-picked people or subjects.
    keys = list(years)
    rng.shuffle(keys)
    n = 0
    while any(years.values()) and n < args.library_count:
        for key in keys:
            if not years[key] or n >= args.library_count:
                continue
            event_path = years[key].pop()
            event = event_path.relative_to(photos).as_posix()
            options = list(photo_files(event_path, skipped, 0 if event == key else 2))
            rng.shuffle(options)
            take = 0
            for path in options[:40]:
                if accept(path, event, 'library'):
                    take += 1
                    n += 1
                    if take == 3 or n >= args.library_count:
                        break
    save_json(out / 'sample.json', {'seed': SEED, 'edge': EDGE, 'records': records, 'skipped': skipped})
    sheets(out, records)
    print(f'Total: {len(records)} photos, {len(skipped)} skipped from attempted files/folders', flush=True)


if __name__ == '__main__':
    main()
