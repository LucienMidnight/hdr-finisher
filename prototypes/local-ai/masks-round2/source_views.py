"""Inspect only source pixels. No model modules or pack are used here."""
import argparse
from pathlib import Path

from inputs import OUTPUT, PHOTO_ROOT, proxy, read, source_path
from PIL import Image, ImageDraw, ImageOps


def indexed(image, rect, step, zoom):
    x0, y0, x1, y1 = rect
    view = image.crop(rect)
    if zoom > 1:
        view = view.resize((view.width * zoom, view.height * zoom), Image.Resampling.NEAREST)
    sheet = Image.new('RGB', (view.width + 45, view.height + 25), '#182029')
    sheet.paste(view, (45, 25))
    draw = ImageDraw.Draw(sheet)
    for x in range(x0, x1, step):
        sx = 45 + (x - x0) * zoom
        draw.text((sx, 3), str(x), fill='white')
        for y in range(y0, y1, step):
            sy = 25 + (y - y0) * zoom
            draw.point((sx, sy), fill='#ff8080')
    for y in range(y0, y1, step):
        draw.text((1, 20 + (y - y0) * zoom), str(y), fill='white')
    return sheet


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('names', nargs='+')
    p.add_argument('--photos', type=Path, default=PHOTO_ROOT)
    p.add_argument('--contact', action='store_true')
    p.add_argument('--native', action='store_true')
    p.add_argument('--rect', nargs=4, type=int)
    p.add_argument('--step', type=int, default=50)
    p.add_argument('--zoom', type=int, default=1)
    p.add_argument('--tag', default='fit')
    args = p.parse_args()
    out = OUTPUT / 'annotation'
    out.mkdir(parents=True, exist_ok=True)
    if args.contact:
        for start in range(0, len(args.names), 12):
            group = args.names[start:start+12]
            sheet = Image.new('RGB', (1280, 240 * ((len(group) + 3) // 4)), '#182029')
            draw = ImageDraw.Draw(sheet)
            for i, name in enumerate(group):
                x, y = i % 4 * 320, i // 4 * 240
                draw.text((x + 6, y + 5), name, fill='white')
                try:
                    piece = ImageOps.contain(read(source_path(args.photos, name), half=True), (310, 210))
                    sheet.paste(piece, (x + 5, y + 24))
                except (ValueError, OSError) as err:
                    draw.text((x+5, y+27), str(err)[:39], fill='white')
            sheet.save(out / f'contact-{start}.jpg', quality=94)
        return
    for name in args.names:
        full = read(source_path(args.photos, name))
        fit = proxy(full)
        image = full if args.native else fit
        print(name, full.size, fit.size, flush=True)
        area = args.rect or (0, 0, *image.size)
        indexed(image, area, args.step, args.zoom).save(out / f'{Path(name).stem}-{args.tag}.jpg', quality=97)


if __name__ == '__main__':
    main()
