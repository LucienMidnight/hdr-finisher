"""Orientation-correct SDR source reads and model-free annotation views."""
import argparse
from io import BytesIO
import os
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "2")
from PIL import Image, ImageCms, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[3]
PHOTO_ROOT = Path(r"D:\Photos\HDR Test Images")
OUTPUT = ROOT / "codebase/output/local-ai-review/masks"
RAW = {".arw", ".cr2", ".cr3", ".dng", ".nef", ".orf", ".raf", ".rw2"}
SOURCES = (
    "DSC_3931.NEF _DSC7970.ARW DSC05622.ARW A7R00619.ARW IMG_7723.CR3 "
    "DSC00264.ARW DSC04375.ARW DSC01212.ARW DSC06615.ARW 2025_0730_1331_3.arw "
    "DSC00950.ARW DSC00636.ARW IMG_0114.CR2 IMG_0790.CR2 IMG_3129.CR2 "
    "P1010004.ORF P1150601.RW2 DSCF6495.RAF Leica-X2-L1021324.DNG "
    "DJI_0071-2.JPG _DSC6328.jpg VKNS0418.JPEG IMG_6717.PNG "
    "DSC00512.ARW DSC00786.ARW PA310516.ORF PC131157.ORF DSC05293.ARW DSC08360.ARW "
    "P7310446.ORF P7310465.ORF _DSC6510-1.png IMG_6705.HEIC iphone_16_pro_IMG_3324.HEIC "
    "DSC08883.avif 5M071612_finished.avif"
).split()


def read(path, half=False):
    if path.suffix.lower() in RAW:
        import rawpy
        try:
            from threadpoolctl import threadpool_limits
        except ImportError:
            from contextlib import nullcontext
            threadpool_limits = lambda **_: nullcontext()
        with rawpy.imread(str(path)) as raw, threadpool_limits(limits=2):
            rgb = raw.postprocess(
                half_size=half, demosaic_algorithm=rawpy.DemosaicAlgorithm.AHD,
                use_camera_wb=True, no_auto_bright=False, output_bps=8,
                output_color=rawpy.ColorSpace.sRGB,
            )
            return Image.fromarray(rgb)
    if path.suffix.lower() == ".heic":
        import pillow_heif
        pillow_heif.register_heif_opener()
    with Image.open(path) as original:
        frame = ImageOps.exif_transpose(original)
        icc = original.info.get("icc_profile")
        if icc:
            return ImageCms.profileToProfile(frame, BytesIO(icc), ImageCms.createProfile("sRGB"), outputMode="RGB")
        return frame.convert("RGB")


def proxy(image):
    return ImageOps.contain(image, (1024, 1024), Image.Resampling.LANCZOS)


def annotate(path, photo_root):
    annotation = OUTPUT / "annotation"
    annotation.mkdir(parents=True, exist_ok=True)
    if path == "contact":
        for group in range(0, len(SOURCES), 12):
            sheet = Image.new("RGB", (1140, 780), "#222730")
            draw = ImageDraw.Draw(sheet)
            for i, name in enumerate(SOURCES[group:group+12]):
                x, y = i % 4 * 285, i // 4 * 260
                draw.text((x+9, y+7), name, fill="white")
                try:
                    small = ImageOps.contain(read(photo_root / name, half=True), (275, 230))
                    sheet.paste(small, (x+5, y+26))
                except Exception as ex:
                    draw.text((x+9, y+40), str(ex)[:36], fill="white")
            sheet.save(annotation / f"contact-{group}.jpg", quality=91)
    elif path == "drone":
        full = read(photo_root / "DJI_0071-2.JPG")
        assert full.size == (8000, 6000)
        for group in range(4):
            sheet = Image.new("RGB", (1000, 1250), "#181d26")
            draw = ImageDraw.Draw(sheet)
            for j in range(2):
                x0, y0 = group*2000 + j*1000, 1450
                y = 32 + 625*j
                sheet.paste(full.crop((x0, y0, x0+1000, y0+565)), (0, y))
                draw.text((10, y-22), f"SOURCE x={x0} to {x0+999}, y={y0} to {y0+564} | tick = 50 px", fill="white")
                for sx in range(0, 1000, 50):
                    draw.text((sx, y+566), str(x0+sx), fill="white")
                    for sy in range(0, 565, 50):
                        draw.point((sx, y+sy), fill="red")
                        if sx % 250 == 0:
                            draw.text((sx+2, y+sy-8), str(y0+sy), fill="yellow")
            sheet.save(annotation / f"drone-{group}.jpg", quality=95)
    else:
        full = read(photo_root / path)
        frame = proxy(full)
        pad = 25
        sheet = Image.new("RGB", (frame.width+2*pad, frame.height+2*pad), "#222730")
        sheet.paste(frame, (pad, pad))
        draw = ImageDraw.Draw(sheet)
        for x in range(0, frame.width, 50):
            draw.text((x+pad, 3), str(x), fill="white")
            for y in range(0, frame.height, 50):
                draw.ellipse((x+pad-1, y+pad-1, x+pad+1, y+pad+1), fill="red")
        for y in range(0, frame.height, 50):
            draw.text((0, y+pad-6), str(y), fill="white")
        print(path, full.size, frame.size, flush=True)
        sheet.save(annotation / f"{path}.jpg", quality=95)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs="+")
    parser.add_argument("--photos", type=Path, default=PHOTO_ROOT)
    args = parser.parse_args()
    for source in args.sources:
        annotate(source, args.photos)
