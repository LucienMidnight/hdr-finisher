"""Avoid a discarded first Q100 integer PQ encode only on a witnessed overshoot."""
from concurrent.futures import CancelledError, ThreadPoolExecutor

import numpy as np

from . import hdr_ceiling as hc
from .color import normalize_to_acescg
from .jpegxl import quantized_hdr_samples


def _rounded_nits(pixels, white):
    samples = quantized_hdr_samples(pixels, "uint16", white)
    rgb = samples.astype(np.float32) * np.float32(1 / 65535)
    return hc.channel_nits(normalize_to_acescg(rgb, "BT.2020", "PQ"))


def correction_witness(image, white, ceiling, cancelled):
    # One candidate per span, including the short tail. The strongest
    # channel can change in BT.2020, so missing is never an all-clear.
    pixels = image.reshape(-1, 3)
    span = 256
    group = 4096 * span
    for start in range(0, len(pixels), group):
        if cancelled():
            raise CancelledError("Delivery cancelled.")
        band = pixels[start:start + group]
        length = len(band) // span * span
        indices = np.argmax(band[:length].reshape(-1, span * 3), axis=1) // 3
        indices += np.arange(len(indices)) * span
        if length < len(band):
            indices = np.append(indices, length + np.argmax(band[length:]) // 3)
        if _rounded_nits(band[indices][None, ...], white).max() > ceiling:
            return True
    return False


def _record_band(grid, top, values, ceiling):
    maximum = float(values.max())
    if maximum > ceiling:
        hc._fill_block_maxima(grid, top, values, ceiling)
    return maximum


def predict_correction(frame, white, ceiling, cancelled):
    """Build the same local correction grid as the integer decoder, in bands."""
    height, width = frame.shape[:2]
    with frame.map("r") as image:
        grid = np.ones((-(-height // hc.BLOCK), -(-width // hc.BLOCK)), dtype=np.float32)
        band = np.empty((hc.BAND_ROWS, width), np.float32)
        peak = 0.
        with ThreadPoolExecutor(max_workers=3) as pool:
            for top in range(0, height, hc.BAND_ROWS):
                if cancelled():
                    raise CancelledError("Delivery cancelled.")
                end = min(top + hc.BAND_ROWS, height)
                values = band[:end - top]
                # At most three small conversions in flight. Consume in row order.
                for first in range(top, end, 21):
                    groups = [(y, pool.submit(_rounded_nits, image[y:min(y + 7, end)], white))
                              for y in range(first, min(first + 21, end), 7)]
                    for y, future in groups:
                        rows = future.result()
                        values[y - top:y - top + len(rows)] = rows
                if not np.isfinite(values).all():
                    return None
                peak = max(peak, _record_band(grid, top, values, ceiling))
        if cancelled():
            raise CancelledError("Delivery cancelled.")
        return hc._DecodedCeiling((height, width), peak, grid) if peak > ceiling else None
