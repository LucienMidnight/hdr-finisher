"""Final-size text on authored delivery lanes; never modifies cached GPU pixels."""
from .export_timing import timed as _timed_stage

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .config import FRONTEND_DIR

FONT = FRONTEND_DIR / "assets/fonts/ibm-plex-mono/IBMPlexMono-Regular.ttf"
BOLD = FONT.with_name("IBMPlexMono-Bold.ttf")


@_timed_stage("watermark")
def apply_watermark(image, settings, lane, reference_white_nits=203, ceiling_nits=None, *, in_place: bool = False):
    """Only overwrite pixels when the caller owns the writable render."""
    if settings.mode == "off" or settings.opacity == 0:
        return image
    if settings.mode == "rendition_test":
        return _apply_rendition_badge(image, settings, lane, reference_white_nits, ceiling_nits, in_place)
    text = settings.text.strip()
    if not text:
        return image
    h, w = image.shape[:2]
    size = max(1, round(min(h, w) * settings.size / 100))
    while True:
        font = ImageFont.truetype(str(FONT), size)
        box = font.getbbox(text)
        pad = max(1, round(size * .4))
        bw = box[2] - box[0] + 2 * pad
        bh = box[3] - box[1] + 2 * pad
        if (bw <= w * .9 and bh <= h * .9) or size == 1:
            break
        size = max(1, min(size - 1, int(size * min(w * .9 / bw, h * .9 / bh))))
    bw, bh = min(w, bw), min(h, bh)
    margin = max(0, min(round(min(h, w) * .02), (w-bw)//2, (h-bh)//2))
    x = margin if settings.position.endswith("left") else w - bw - margin
    y = margin if settings.position.startswith("top") else h - bh - margin
    mask = Image.new("L", (bw, bh))
    draw = ImageDraw.Draw(mask)
    draw.text((pad-box[0], pad-box[1]), text, font=font, fill=255)
    alpha = np.asarray(mask, dtype=np.float32)[..., None] / 255
    # HDR is scene-linear ACEScg (.18 = reference white), SDR is linear sRGB
    # (1 = SDR white). Neutral marks avoid gamut differences.
    white = .18 if lane == "hdr" else 1.
    ink = white * .8
    if lane == "hdr" and ceiling_nits is not None:
        ink = min(ink, ceiling_nits / reference_white_nits * .18)
    backing = min(white * .2, ink)
    mark = backing + alpha * (ink - backing)
    result = image if in_place else image.copy()
    region = result[y:y+bh, x:x+bw, :3]
    region[:] = region * (1-settings.opacity) + mark * settings.opacity
    return result


def _apply_rendition_badge(image, settings, lane, reference_white_nits, ceiling_nits, in_place):
    h, w = image.shape[:2]
    size = max(1, round(min(h, w) * settings.size / 100 * 1.5))
    labels = ("HDR", "SDR")
    while True:
        font = ImageFont.truetype(str(BOLD), size)
        boxes = [font.getbbox(label) for label in labels]
        pad = max(1, round(size * .16))
        icon_space = max(1, round(size * .85))
        tile_w = 2 * pad + icon_space + max(box[2] - box[0] for box in boxes)
        tile_h = 2 * pad + max(box[3] - box[1] for box in boxes)
        bw, bh = 2 * tile_w + 3 * pad, tile_h + 2 * pad
        if (bw <= w * .9 and bh <= h * .76) or size == 1:
            break
        size = max(1, min(size - 1, int(size * min(w * .9 / bw, h * .76 / bh))))
    text = settings.text.strip()
    caption_font = ImageFont.truetype(str(FONT), max(1, round(size * .48)))
    caption_box = None
    for end in range(len(text), 0, -1):
        caption = text if end == len(text) else text[:end].rstrip() + "…"
        box = caption_font.getbbox(caption)
        if box[2] - box[0] <= bw - 2 * pad and bh + box[3] - box[1] + pad <= h:
            caption_box = box
            break
    bw, bh = min(w, bw), min(h, bh)
    caption_top = bh
    if caption_box is not None:
        bh += caption_box[3] - caption_box[1] + pad
    mask = Image.new("L", (bw, bh))
    draw = ImageDraw.Draw(mask)
    for index, (label, box) in enumerate(zip(labels, boxes, strict=True)):
        left = pad + index * (tile_w + pad)
        draw.text((left + pad + icon_space - box[0], pad + (tile_h - box[3] + box[1]) // 2 - box[1]),
                  label, font=font, fill=255)
        _draw_badge_icon(draw, left + pad + icon_space // 3, pad + tile_h // 2, size, hdr=index == 0)
    if caption_box is not None:
        draw.text((pad - caption_box[0], caption_top - caption_box[1]), caption, font=caption_font, fill=255)

    # The words and icons do not move or change polarity. Only the selected
    # tile lights up. The HDR tile starts closer to its active brightness so
    # partial gain gives an early, readable switch rather than overlaid text.
    # With the same neutral shapes at both endpoints, ratios stay well inside
    # Ultra HDR's ±4-stop latitude, even over antialiased edges.
    hdr = lane == "hdr"
    white = .18 if hdr else 1.
    # Leave a little room below a low target for ringing around hard edges
    # when the gain map is compressed and enlarged. The ceiling is still
    # enforced independently on the actual composite and encoded result.
    cap = .96 * ceiling_nits / reference_white_nits if hdr and ceiling_nits is not None else 1.8
    tiles = (min(1.8, cap), .24) if hdr else (.38, .72)
    ink = (.08, .19) if hdr else (.24, .08)
    alpha = np.asarray(mask, dtype=np.float32) / 255
    mark = np.full((bh, bw), .20, dtype=np.float32)
    for index, level in enumerate(tiles):
        left = pad + index * (tile_w + pad)
        rect = np.s_[pad:pad + tile_h, left:left + tile_w]
        mark[rect] = level + alpha[rect] * (ink[index] - level)
    if caption_box is not None:
        mark[caption_top:] += alpha[caption_top:] * .62

    margin = max(0, min(round(min(h, w) * .02), (w - bw) // 2, (h - bh) // 2))
    x = margin if settings.position.endswith("left") else w - bw - margin
    y = margin if settings.position.startswith("top") else h - bh - margin
    result = image if in_place else image.copy()
    region = result[y:y + bh, x:x + bw, :3]
    region[:] = region * (1 - settings.opacity) + mark[..., None] * (white * settings.opacity)
    if hdr and ceiling_nits is not None:
        # Convex blending can still round up in float32 or in the primary
        # conversion. Preserve the exact target after compositing, without
        # touching the photo outside the badge or any SDR pixels.
        from .adjustments import _enforce_exact_hdr_output_target
        limited = _enforce_exact_hdr_output_target(region, ceiling_nits, reference_white_nits)
        if limited is not region:
            region[:] = limited
    return result


def _draw_badge_icon(draw, x, y, size, *, hdr):
    r = max(1, round(size * .16))
    t = max(1, round(size * .055))
    if not hdr:
        draw.rectangle((x - r - t, y - t, x + r + t, y + t), fill=255)
        return
    draw.ellipse((x - r, y - r, x + r, y + r), fill=255)
    outer = r + 3 * t
    for dx, dy in ((0, 1), (1, 0), (0, -1), (-1, 0)):
        draw.line((x + dx * (r + t), y + dy * (r + t), x + dx * outer, y + dy * outer),
                  fill=255, width=t)
