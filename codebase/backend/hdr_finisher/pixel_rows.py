import numpy as np


PIXEL_ROWS = 128


def row_slices(height):
    """Keep the tail with its preceding band to avoid tiny BLAS calls."""
    stop = height - height % PIXEL_ROWS
    for top in range(0, height, PIXEL_ROWS):
        bottom = top + PIXEL_ROWS
        if bottom >= stop:
            yield slice(top, height)
            return
        yield slice(top, bottom)


def render_rows(image, render, *, preserve_order=False):
    """Render independent rows without full-frame temporary pixel arrays."""
    if image.ndim < 3 or len(image) < 2 * PIXEL_ROWS:
        return render(image, slice(None))
    output = None
    for rows in row_slices(len(image)):
        pixels = render(image[rows], rows)
        if output is None:
            shape = (len(image), *pixels.shape[1:])
            output = (np.empty_like(pixels, shape=shape, subok=False) if preserve_order
                      else np.empty(shape, dtype=pixels.dtype))
        output[rows] = pixels
    return output


def resize_plane(image, size, resample, *, box=None):
    """Keep the horizontal-first rounding shared by whole frames and strips."""
    width, height = size
    # Pillow 13 reverses the passes when the height reduction is more
    # than twice the width reduction. Both float and byte intermediates
    # round between passes. Keep its single call for all other shapes.
    if image.height - height <= max(0, 2 * (image.width - width)):
        return image.resize(size, resample, box=box)

    left, top, right, bottom = box or (0, 0, image.width, image.height)
    if left != 0 or right != width or image.width != width:
        image = image.resize((width, image.height), resample, box=(left, 0, right, image.height))
    return image.resize(size, resample, box=(0, top, width, bottom))


def sep_filter_frame_columns(values, x_kernel, y_kernel, border, left, width):
    """Filter a haloed window at the same SIMD row columns as the full frame.

    OpenCV's vector and scalar filter loops don't round identically. Keep the
    original row layout without reading or holding the entire frame. The
    caller already supplies the real filter support for pixels it will use.
    """
    import cv2

    right = left + values.shape[1]
    if left == 0 and right == width:
        return cv2.sepFilter2D(values, -1, x_kernel, y_kernel, borderType=border)

    result = np.empty_like(values)
    reach_x, reach_y = len(x_kernel) // 2, len(y_kernel) // 2
    pad_left, pad_right = min(left, reach_x), min(width - right, reach_x)
    for top in range(0, len(values), PIXEL_ROWS):
        bottom = min(top + PIXEL_ROWS, len(values))
        start, stop = max(0, top - reach_y), min(len(values), bottom + reach_y)
        part = cv2.copyMakeBorder(values[start:stop], 0, 0, pad_left, pad_right, border)
        row_shape = (len(part), width, *values.shape[2:])
        frame_rows = np.zeros(row_shape, dtype=values.dtype)
        frame_rows[:, left-pad_left:right+pad_right] = part
        filtered = cv2.sepFilter2D(frame_rows, -1, x_kernel, y_kernel, borderType=border)
        result[top:bottom] = filtered[top-start:bottom-start, left:right]
    return result
