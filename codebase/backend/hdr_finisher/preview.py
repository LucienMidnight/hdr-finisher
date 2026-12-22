from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from typing import Callable

import numpy as np

from .pixel_rows import resize_plane
from .adjustments import apply_adjustments
from .binaries import resolve_binary
from .subprocess_utils import hidden_window_options
from .color import acescg_to_linear_bt2020, acescg_to_linear_srgb
from .color_context import DEFAULT_HDR_REFERENCE_WHITE_NITS, scene_linear_to_nits
from .config import MAX_PREVIEW_LONG_EDGE, PREVIEW_IMAGE_FORMAT, proof_scratch_root
from .models import AdjustmentState, PreviewKind
from .y4m import write_y4m_bands


class ResizeCancelled(RuntimeError):
    """The caller superseded a filtered source resize."""


# Phase 5 carry-over: a 42 MP cold level resized three channels one after the
# other, so the first progress tick arrived only after a full channel's Lanczos
# (hundreds of ms) and the UI sat on "0/3 channels". Pillow releases the GIL for
# this resize, so the three channels run concurrently on large sources. Small
# sources stay sequential: the pool would cost more than it saves.
PARALLEL_CHANNEL_MIN_PIXELS = 2_000_000
# Three independent RGB channels; further workers have no resize work.
PARALLEL_CHANNEL_MAX_WORKERS = 3


def render_preview_bytes(
    image: np.ndarray,
    adjustments: AdjustmentState,
    kind: PreviewKind,
    long_edge: int = MAX_PREVIEW_LONG_EDGE,
    sdr_reference_image: np.ndarray | None = None,
    reference_white_nits: int = DEFAULT_HDR_REFERENCE_WHITE_NITS,
) -> tuple[bytes, str]:
    processed = apply_adjustments(image, adjustments, kind, sdr_reference_image=sdr_reference_image)
    downsampled = downsample_image(processed, long_edge)
    if kind == PreviewKind.HDR:
        return _encode_hdr_avif(downsampled, reference_white_nits), "image/avif"
    return _encode_png_sdr(downsampled), "image/png"


def encode_processed_preview_bytes(
    processed: np.ndarray,
    kind: PreviewKind,
    *,
    hdr_display: bool = True,
    reference_white_nits: int = DEFAULT_HDR_REFERENCE_WHITE_NITS,
) -> tuple[bytes, str]:
    if kind == PreviewKind.HDR:
        if not hdr_display:
            return _encode_png_sdr(processed, tonemap_hdr=True), "image/png"
        return _encode_hdr_avif(processed, reference_white_nits, banded=True), "image/avif"
    return _encode_png_sdr(processed), "image/png"


RGBA8_PREVIEW_BAND_ROWS = 64


def encode_processed_rgba8_banded(processed: np.ndarray, kind: PreviewKind) -> bytes:
    """Pack the same display pixels without whole-frame conversion scratch."""
    height, width = processed.shape[:2]
    stride = width * 4
    output = bytearray(height * stride)
    for top in range(0, height, RGBA8_PREVIEW_BAND_ROWS):
        bottom = min(height, top + RGBA8_PREVIEW_BAND_ROWS)
        output[top * stride:bottom * stride] = encode_processed_rgba8(processed[top:bottom], kind)
    return bytes(output)


def encode_processed_rgba8(processed: np.ndarray, kind: PreviewKind) -> bytes:
    """Return display-ready RGBA8 for the persistent no-WebGPU canvas path."""
    display = _hdr_to_sdr_display(processed) if kind == PreviewKind.HDR else np.clip(processed, 0.0, 1.0)
    encoded = np.where(
        display <= 0.0031308,
        display * 12.92,
        1.055 * np.power(np.clip(display, 0.0, 1.0), 1.0 / 2.4) - 0.055,
    )
    rgb = (np.clip(encoded, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)
    rgba = np.empty((*rgb.shape[:2], 4), dtype=np.uint8)
    rgba[..., :3] = rgb[..., :3]
    rgba[..., 3] = 255
    return np.ascontiguousarray(rgba).tobytes()


def _hdr_to_sdr_display(image: np.ndarray) -> np.ndarray:
    """Match the deterministic WebGPU HDR fallback used on SDR displays."""
    display = np.clip(acescg_to_linear_srgb(image), 0.0, None)
    return display / (np.float32(1.0) + display)


def _local_range(channel: np.ndarray, target_w: int, target_h: int) -> tuple[np.ndarray, np.ndarray]:
    """Darkest and brightest source value around each output pixel.

    The source is reduced in blocks of one output pixel's footprint, and each
    output pixel takes the range of its block and the eight around it.
    """
    height, width = channel.shape
    block = max(1, int(np.ceil(max(height / target_h, width / target_w))))
    rows = np.minimum(((np.arange(target_h) + 0.5) * height / target_h).astype(np.intp) // block, -(-height // block) - 1)
    columns = np.minimum(((np.arange(target_w) + 0.5) * width / target_w).astype(np.intp) // block, -(-width // block) - 1)
    ranges = []
    for reduce in (np.minimum, np.maximum):
        # Whole-array steps along one axis at a time. This ran per block and
        # per neighbour before and took most of a 42 MP level's build time.
        coarse = _block_reduce(reduce, _block_reduce(reduce, channel, block, 0), block, 1)
        coarse = _neighbour_reduce(reduce, _neighbour_reduce(reduce, coarse, 0), 1)
        ranges.append(coarse.take(rows, axis=0).take(columns, axis=1))
    return ranges[0], ranges[1]


def _block_reduce(reduce: np.ufunc, values: np.ndarray, block: int, axis: int) -> np.ndarray:
    """``reduce`` over consecutive runs of ``block`` along ``axis``; the last run may be short."""
    if block == 1:
        return values
    index = [slice(None)] * values.ndim
    index[axis] = slice(0, None, block)
    result = values[tuple(index)].copy()
    for offset in range(1, block):
        index[axis] = slice(offset, None, block)
        part = values[tuple(index)]
        head = [slice(None)] * values.ndim
        head[axis] = slice(0, part.shape[axis])
        target = result[tuple(head)]
        reduce(target, part, out=target)
    return result


def _neighbour_reduce(reduce: np.ufunc, values: np.ndarray, axis: int) -> np.ndarray:
    """``reduce`` of each element with the one before and after it, edges repeated."""
    padded = np.concatenate([values.take([0], axis=axis), values, values.take([-1], axis=axis)], axis=axis)
    length = values.shape[axis]
    index = [slice(None)] * values.ndim
    parts = []
    for start in range(3):
        index[axis] = slice(start, start + length)
        parts.append(padded[tuple(index)])
    result = reduce(parts[0], parts[1])
    reduce(result, parts[2], out=result)
    return result


def downsample_image_window(image, target_size, rect, *, is_current=None):
    """Read a display-lattice rectangle without building the source mip.

    Stay anchored to the whole frame both for Lanczos and for the local
    anti-ringing envelope. Pillow rounds an offset box to float32, so this
    helper is for the below-native editing display, not native or delivery.
    """
    from PIL import Image

    height, width = image.shape[:2]
    target_w, target_h = target_size
    left, top, right, bottom = rect
    scale_x, scale_y = width / target_w, height / target_h
    block = max(1, int(np.ceil(max(scale_x, scale_y))))
    result = np.empty((bottom - top, right - left, image.shape[2]), dtype=np.float32)

    def axis(start, end, size, target):
        # Include one complete neighbouring block on each side, plus every
        # pixel touched by Lanczos. Align to the same blocks as the full mip.
        cells = np.minimum(
            ((np.arange(start, end) + .5) * size / target).astype(np.intp) // block,
            -(-size // block) - 1,
        )
        scale = size / target
        lo = max(0, int(np.floor(start * scale - 3 * scale)) // block - 1) * block
        hi = min(size, (int(np.ceil(end * scale + 3 * scale)) // block + 2) * block)
        return lo, hi, cells - lo // block

    src_left, src_right, cols = axis(left, right, width, target_w)
    for y in range(top, bottom, 128):
        if is_current is not None and not is_current():
            raise ResizeCancelled("A newer source replaced this display window.")
        end = min(y + 128, bottom)
        src_top, src_bottom, rows = axis(y, end, height, target_h)
        box = (left * scale_x - src_left, y * scale_y - src_top,
               right * scale_x - src_left, end * scale_y - src_top)
        for c in range(image.shape[2]):
            pixels = image[src_top:src_bottom, src_left:src_right, c].astype(np.float32, copy=False)
            band = np.asarray(resize_plane(Image.fromarray(pixels),
                (right - left, end - y), Image.Resampling.LANCZOS, box=box,
            ))
            limits = []
            for reduce in (np.minimum, np.maximum):
                coarse = _block_reduce(reduce, _block_reduce(reduce, pixels, block, 0), block, 1)
                coarse = _neighbour_reduce(reduce, _neighbour_reduce(reduce, coarse, 0), 1)
                limits.append(coarse[rows[:, None], cols])
            np.clip(band, *limits, out=result[y - top:end - top, :, c])
    return result


def downsample_image(
    image: np.ndarray,
    max_long_edge: int,
    *,
    is_current: Callable[[], bool] | None = None,
    progress: Callable[[int, int], None] | None = None,
    bounded: bool = False,
) -> np.ndarray:
    height, width = image.shape[:2]
    long_edge = max(height, width)
    if long_edge <= max_long_edge:
        return image
    scale = max_long_edge / long_edge
    target_h = max(1, int(round(height * scale)))
    target_w = max(1, int(round(width * scale)))
    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError("Pillow is required for filtered preview resizing.") from exc

    source = image if bounded else image.astype(np.float32, copy=False)
    channels = source[..., None] if source.ndim == 2 else source
    channel_count = channels.shape[2]

    def resize_channel(channel_index: int) -> np.ndarray:
        if is_current is not None and not is_current():
            raise ResizeCancelled("A newer source replaced this resize.")
        channel = channels[..., channel_index]
        if bounded:
            # Apply float Lanczos horizontally first, as in resize_plane. Give it
            # the same filter coordinates and float32 intermediate in strips
            # so it never has to pack a whole strided source channel.
            if width != target_w:
                horizontal = np.empty((height, target_w), dtype=np.float32)
                for top in range(0, height, 128):
                    band = channel[top:top + 128].astype(np.float32, copy=False)
                    horizontal[top:top + len(band)] = np.asarray(
                        Image.fromarray(band).resize((target_w, len(band)), Image.Resampling.LANCZOS)
                    )
                channel_for_y = horizontal
            else:
                channel_for_y = channel
            resized = np.empty((target_h, target_w), dtype=np.float32)
            for left in range(0, target_w, 128):
                band = channel_for_y[:, left:left + 128].astype(np.float32, copy=False)
                resized[:, left:left + band.shape[1]] = np.asarray(
                    Image.fromarray(band).resize((band.shape[1], target_h), Image.Resampling.LANCZOS)
                )
        else:
            resized = np.asarray(
                resize_plane(Image.fromarray(channel), (target_w, target_h), Image.Resampling.LANCZOS),
                dtype=np.float32,
            )
        # Filtering must not invent light the source does not hold nearby.
        # Lanczos overshoots beside a clipped highlight; a whole-image limit
        # leaves that overshoot in place and it shows as coloured specks.
        low, high = _local_range(channel.astype(np.float32, copy=False), target_w, target_h)
        return np.clip(resized, low, high, out=resized if bounded else None)

    if bounded:
        # Do not keep every resized plane alive next to another complete RGB
        # stack. The same interleaved result is filled one plane at a time.
        result = np.empty((target_h, target_w, channel_count), dtype=np.float32)
        for channel_index in range(channel_count):
            result[..., channel_index] = resize_channel(channel_index)
            if progress is not None:
                progress(channel_index + 1, channel_count)
    elif channel_count > 1 and channels.shape[0] * channels.shape[1] >= PARALLEL_CHANNEL_MIN_PIXELS:
        # Progress is reported from this thread as each future completes, so a
        # callback never runs on a worker and the count stays monotonic.
        with ThreadPoolExecutor(
            max_workers=min(channel_count, PARALLEL_CHANNEL_MAX_WORKERS),
            thread_name_prefix="mip-resize",
        ) as pool:
            pending = {pool.submit(resize_channel, index): index for index in range(channel_count)}
            completed = [None] * channel_count
            done = 0
            for future in as_completed(pending):
                completed[pending[future]] = future.result()
                done += 1
                if progress is not None:
                    progress(done, channel_count)
        resized_channels = completed
    else:
        resized_channels = []
        for channel_index in range(channel_count):
            resized_channels.append(resize_channel(channel_index))
            if progress is not None:
                progress(channel_index + 1, channel_count)
    if is_current is not None and not is_current():
        raise ResizeCancelled("A newer source replaced this resize.")

    if not bounded:
        result = np.stack(resized_channels, axis=-1)
    if source.ndim == 2:
        return result[..., 0]
    return result


def _encode_png_sdr(image: np.ndarray, *, tonemap_hdr: bool = False) -> bytes:
    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError("Pillow is required for preview rendering.") from exc

    image_8bit = np.empty(image.shape, dtype=np.uint8)
    for top in range(0, len(image), 128):
        band = image[top:top + 128]
        if tonemap_hdr:
            band = _hdr_to_sdr_display(band)
        encoded = np.where(
            band <= 0.0031308,
            band * 12.92,
            1.055 * np.power(np.clip(band, 0.0, 1.0), 1.0 / 2.4) - 0.055,
        )
        image_8bit[top:top + len(band)] = (np.clip(encoded, 0.0, 1.0) * 255.0).astype(np.uint8)
    buffer = BytesIO()
    Image.fromarray(image_8bit).save(buffer, format=PREVIEW_IMAGE_FORMAT)
    return buffer.getvalue()


def _encode_hdr_avif(
    image: np.ndarray,
    reference_white_nits: int = DEFAULT_HDR_REFERENCE_WHITE_NITS,
    quality: int = 82,
    *, banded: bool = False,
) -> bytes:
    scratch_root = proof_scratch_root() if banded else None
    try:
        with TemporaryDirectory(
            prefix="hdr_finisher_preview_",
            dir=scratch_root,
            ignore_cleanup_errors=banded,
        ) as temp_dir_name:
            temp_dir = Path(temp_dir_name)
            y4m_path = temp_dir / "preview_hdr.y4m"
            if banded:
                rows = (image[top:top + 128] for top in range(0, len(image), 128))
                _write_hdr_y4m_bands(y4m_path, *image.shape[:2], rows, reference_white_nits)
            else:
                _write_hdr_y4m(y4m_path, image, reference_white_nits)
            return _encode_hdr_avif_y4m(y4m_path, temp_dir / "preview_hdr.avif", quality)
    except OSError as exc:
        raise RuntimeError("Failed to encode HDR AVIF preview.") from exc


def _encode_hdr_avif_y4m(y4m_path: Path, avif_path: Path, quality: int) -> bytes:
    avifenc = resolve_binary("avifenc")
    if avifenc is None:
        raise RuntimeError("avifenc is required for HDR AVIF preview rendering.")
    result = subprocess.run(
        [
            str(avifenc),
            "--cicp", "9/16/9",
            "-d", "10",
            "-y", "444",
            "-s", "6",
            "-q", str(int(quality)),
            str(y4m_path),
            str(avif_path),
        ],
        capture_output=True,
        text=True,
        check=False,
        **hidden_window_options(),
    )
    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip() or "avifenc failed to encode preview."
        raise RuntimeError(detail)
    return avif_path.read_bytes()


def _write_hdr_y4m(path: Path, image: np.ndarray, reference_white_nits: int = DEFAULT_HDR_REFERENCE_WHITE_NITS) -> None:
    _write_hdr_y4m_bands(path, *image.shape[:2], (image,), reference_white_nits)


def _write_hdr_y4m_bands(path, height, width, bands, reference_white_nits):
    yuv_bands = (_linear_to_bt2020_pq_yuv10(band, reference_white_nits) for band in bands)
    write_y4m_bands(path, height, width, yuv_bands, bit_depth=10, chroma_subsampling="444")


def _linear_to_bt2020_pq_yuv10(image: np.ndarray, reference_white_nits: int = DEFAULT_HDR_REFERENCE_WHITE_NITS) -> np.ndarray:
    linear_bt2020 = acescg_to_linear_bt2020(image)
    pq_rgb = _linear_to_pq_rgb10(linear_bt2020, reference_white_nits).astype(np.float32) / 1023.0

    r = pq_rgb[..., 0]
    g = pq_rgb[..., 1]
    b = pq_rgb[..., 2]

    kr = np.float32(0.2627)
    kb = np.float32(0.0593)
    kg = np.float32(1.0 - kr - kb)

    y = kr * r + kg * g + kb * b
    cb = (b - y) / (2.0 * (1.0 - kb))
    cr = (r - y) / (2.0 * (1.0 - kr))

    y_code = np.clip(np.round(64.0 + (y * 876.0)), 64.0, 940.0)
    cb_code = np.clip(np.round(512.0 + (cb * 896.0)), 64.0, 960.0)
    cr_code = np.clip(np.round(512.0 + (cr * 896.0)), 64.0, 960.0)
    return np.stack([y_code, cb_code, cr_code], axis=-1).astype(np.uint16)


def _linear_to_pq_rgb10(image: np.ndarray, reference_white_nits: int = DEFAULT_HDR_REFERENCE_WHITE_NITS) -> np.ndarray:
    linear = np.clip(image.astype(np.float32, copy=False), 0.0, None)
    nits = np.clip(scene_linear_to_nits(linear, reference_white_nits), 0.0, 10000.0)
    pq = _pq_oetf(nits / 10000.0)
    return np.clip(np.round(pq * 1023.0), 0.0, 1023.0).astype(np.uint16)


def _pq_oetf(normalized_luminance: np.ndarray) -> np.ndarray:
    m1 = 2610.0 / 16384.0
    m2 = 2523.0 / 32.0
    c1 = 3424.0 / 4096.0
    c2 = 2413.0 / 128.0
    c3 = 2392.0 / 128.0
    lm1 = np.power(np.clip(normalized_luminance, 0.0, None), m1)
    numerator = c1 + c2 * lm1
    denominator = 1.0 + c3 * lm1
    return np.power(numerator / denominator, m2)
