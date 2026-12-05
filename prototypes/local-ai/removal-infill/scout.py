"""Read-only contact sheet for fixing masks and source coordinates."""
from io import BytesIO
from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageOps
import rawpy


def scout(root, out, names):
    board = Image.new("RGB", (840, 227 * ((len(names) + 3) // 4)), "#202020")
    draw = ImageDraw.Draw(board)
    for pos, name in enumerate(names):
        path = root / name
        try:
            if path.suffix.lower() in {".jpg", ".jpeg", ".png"}:
                with Image.open(path) as photo:
                    proxy = ImageOps.exif_transpose(photo).convert("RGB")
            else:
                with rawpy.imread(str(path)) as raw:
                    t = raw.extract_thumb()
                    proxy = (ImageOps.exif_transpose(Image.open(BytesIO(t.data))).convert("RGB")
                             if t.format == rawpy.ThumbFormat.JPEG else Image.fromarray(t.data))
                    flip = raw.sizes.flip
                    if (flip in (5, 6)) == (proxy.width > proxy.height) and flip in (5, 6):
                        proxy = proxy.transpose(Image.Transpose.ROTATE_270 if flip == 6 else Image.Transpose.ROTATE_90)
            proxy.thumbnail((205, 199))
            x, y = pos % 4 * 210, pos // 4 * 227
            board.paste(proxy, (x, y))
            draw.text((x, y + 200), path.name, fill="white")
        except Exception as exc:
            print(path.name, exc)
    board.save(out, quality=91)


if __name__ == "__main__":
    scout(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:])
