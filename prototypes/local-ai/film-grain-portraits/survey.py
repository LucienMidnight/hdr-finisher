"""Make read-only source scouts. This does not run any candidate finish."""
from argparse import ArgumentParser
from io import BytesIO
from pathlib import Path
import os

os.environ['OMP_NUM_THREADS'] = '1'
import rawpy
from PIL import Image, ImageDraw, ImageOps

ROOT = Path('D:/Photos')
OUT = Path(__file__).resolve().parents[3] / 'codebase/output/local-ai-review/film-grain-portraits/scout'
CURATED = 'HDR Test Images'
OLD = {'IMG_0790.CR2', 'P7310446.ORF', 'P7310465.ORF', 'PA310516.ORF',
       'DSC00786.ARW', 'DSC05622.ARW', '_DSC7970.ARW'}
FOLDERS = [CURATED, '2026/20260421 Sameera recital', '2025/20250818 ISO test',
           '2025/20251208 Power Out', '2026/20261114 Lucas 8 bday',
           '2025/Lucas Kiddos Graduation', '2025/20250823 Yasmine Bday',
           '2025/20251010 HOCO', '2025/20251225 Kakek birthday', 'Headshots']
RAW = {'.arw', '.cr2', '.cr3', '.dng', '.nef', '.orf', '.raf', '.rw2'}


def iso(raw):
    return int(raw.other.iso_speed)


def thumb(raw):
    t = raw.extract_thumb()
    if t.format == rawpy.ThumbFormat.JPEG:
        return ImageOps.exif_transpose(Image.open(BytesIO(t.data))).convert('RGB')
    return Image.fromarray(t.data).convert('RGB')


def survey(folders=FOLDERS, *, pattern=None, prefix=''):
    OUT.mkdir(parents=True, exist_ok=True)
    for fi, folder in enumerate(folders):
        root = ROOT / folder
        paths = sorted(p for p in root.glob(pattern or ('*' if folder == CURATED else '**/*'))
                       if p.is_file() and p.suffix.lower() in RAW and p.name not in OLD)
        if len(paths) > 30 and folder != CURATED:
            paths = [paths[round(i * (len(paths) - 1) / 29)] for i in range(30)]
        canvas = Image.new('RGB', (1000, ((len(paths) + 4) // 5) * 145 + 25), '#202020')
        draw = ImageDraw.Draw(canvas)
        draw.text((8, 6), folder, fill='white')
        for i, p in enumerate(paths):
            try:
                with rawpy.imread(str(p)) as raw:
                    speed, image = iso(raw), thumb(raw)
                image.thumbnail((192, 119))
                x, y = i % 5 * 200, i // 5 * 145 + 25
                canvas.paste(image, (x, y))
                draw.text((x, y + 121), f'{i:02d} {p.name} ISO {speed}', fill='white')
                print(f'{fi:02d}/{i:02d} ISO {speed:5d} {p.relative_to(ROOT)}', flush=True)
            except Exception as e:
                print(p.name, e, flush=True)
        canvas.save(OUT / f'{prefix}{fi:02d}.jpg', quality=86)


def inspect(relpaths):
    OUT.mkdir(parents=True, exist_ok=True)
    for i, rel in enumerate(relpaths, 1):
        with rawpy.imread(str(ROOT / rel)) as raw:
            # LibRaw applies orientation for this source-only scout. Native app
            # mapping is confirmed against the unfiltered app development later.
            print(rel, iso(raw), raw.sizes, flush=True)
            rgb = raw.postprocess(use_camera_wb=True, no_auto_bright=False,
                                  half_size=True, demosaic_algorithm=rawpy.DemosaicAlgorithm.AHD)
        im = Image.fromarray(rgb)
        im.thumbnail((1200, 1000))
        for x in range(1, 10):
            px, py = im.width * x // 10, im.height * x // 10
            draw = ImageDraw.Draw(im)
            draw.line((px, 0, px, im.height), fill='#a0a0a0', width=1)
            draw.line((0, py, im.width, py), fill='#a0a0a0', width=1)
            draw.text((px + 2, 2), str(x * 10), fill='white', stroke_width=1, stroke_fill='black')
            draw.text((2, py + 2), str(x * 10), fill='white', stroke_width=1, stroke_fill='black')
        im.save(OUT / f'pick-{i}.jpg', quality=91)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('path', nargs='*', help='source paths relative to D:/Photos')
    parser.add_argument('--folder', action='append', help='scout a specific directory')
    parser.add_argument('--glob', help='limit folder scouting to a specific filename pattern')
    parser.add_argument('--prefix', default='', help='prefix for contact sheet filenames')
    args = parser.parse_args()
    if args.path:
        inspect(args.path)
    else:
        survey(args.folder or FOLDERS, pattern=args.glob, prefix=args.prefix)
