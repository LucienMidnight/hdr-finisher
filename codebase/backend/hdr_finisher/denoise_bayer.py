"""Signed Bayer source preparation and region geometry for Denoise."""
from dataclasses import dataclass
from pathlib import Path
from stat import S_ISREG

import numpy as np

from . import signed_raw


DEMOSAIC_MARGIN = 12
_OPPONENT = np.array(((.25, .25, .25, .25), (1, -.5, -.5, 0),
                      (0, -.5, -.5, 1), (0, 1, -1, 0)))


@dataclass(frozen=True)
class BayerProfile:
    black: np.ndarray
    span: np.ndarray
    shot: np.ndarray
    read: np.ndarray
    opponent: np.ndarray
    inverse: np.ndarray
    cfa: np.ndarray
    lab: np.ndarray
    inverse_range: np.ndarray
    white_balance: np.ndarray
    acescg: np.ndarray

    @classmethod
    def from_camera(cls, config, camera, lab):
        pattern = camera.raw_pattern
        cfa = camera.raw_channel_to_rgb[pattern]
        colours = cfa.ravel()
        order = np.argsort(colours, kind="stable")
        black = np.asarray(config["black"], np.float32)
        span = np.asarray(config["spans"], np.float32)
        shot, read = np.asarray([(phase["a"], phase["b"]) for phase in config["noise"]], np.float32).T
        read += (1 / span) ** 2 / 12
        inverse_range = (1 / (camera.white_level - camera.black_level)).astype(np.float32)
        white_balance = camera.as_shot_wb.astype(np.float32)
        gain = (camera.as_shot_wb[colours] * np.asarray(config["spans"])
                / (camera.white_level - camera.black_level)[colours])
        opponent = (_OPPONENT @ (np.eye(4)[order] * gain)).astype(np.float32)
        inverse = np.linalg.inv(opponent).astype(np.float32)
        return cls(black, span, shot, read, opponent, inverse, cfa, lab, inverse_range,
                   white_balance, camera.camera_to_acescg.astype(np.float32))


def _expand(rect, shape, margin, *, even=False):
    x, y, right, bottom = rect
    height, width = shape
    if even:
        x, y = (x - margin) // 2 * 2, (y - margin) // 2 * 2
        right, bottom = (right + margin + 1) // 2 * 2, (bottom + margin + 1) // 2 * 2
    else:
        x, y, right, bottom = x - margin, y - margin, right + margin, bottom + margin
    return max(0, x), max(0, y), min(width, right), min(height, bottom)


def _inset(rect, outer, *, step=1):
    x, y, right, bottom = ((a - b) // step for a, b in zip(rect, (*outer[:2], *outer[:2])))
    return np.s_[y:bottom, x:right]


class BayerUnavailable(ValueError):
    pass


class BayerSourceUnavailable(BayerUnavailable):
    pass


def _source_file(frame, method):
    try:
        path = Path(frame.source_path)
        info = path.stat()
        if S_ISREG(info.st_mode):
            return path, info
    except (AttributeError, OSError, TypeError, ValueError) as error:
        raise BayerSourceUnavailable(f"The {method} RAW source is unavailable.") from error
    raise BayerSourceUnavailable(f"The {method} RAW source is unavailable.")


def bayer_unavailable_reason(frame, *, method, check_source=True):
    owner = getattr(frame, "delivery_owner", frame)
    metadata = getattr(owner, "metadata", {})
    if not metadata.get("raw_development", {}).get("signed_sensor_samples") or metadata.get("dng_input"):
        return f"{method} needs an ordinary Bayer RAW."
    if any(edge % 2 for edge in owner.image.shape[:2]):
        return f"{method} needs complete Bayer cells at the sensor edges."
    highlights = owner.raw_import_settings.highlight_reconstruction
    if highlights.enabled and highlights.method == "edge_colour_v1":
        return f"{method} is not available with Edge Colour highlight reconstruction."
    if getattr(owner, "repairs", None):
        return f"{method} is not available with retouch repairs."
    if check_source:
        try:
            _source_file(owner, method)
        except BayerSourceUnavailable as error:
            return str(error)
    return None


def _sensor_rect(rect, shape, flip):
    left, top, right, bottom = rect
    height, width = shape
    if flip == 3:
        return width-right, height-bottom, width-left, height-top
    if flip == 5:
        return width-bottom, left, width-top, right
    if flip == 6:
        return top, height-right, bottom, height-left
    return rect


def prepare_bayer_sensor(path, settings, *, cancelled=None, observe_original=None, reuse_cleanup=False, method="Deep Clean"):
    """Read once, measure the original sensor and return the cleaned Bayer mosaic."""
    import rawpy
    from . import raw_import, raw_pixel_cleanup

    pixel = settings.pixel_cleanup
    clean_sensor = pixel.remove_hot_pixels or pixel.even_out_specks
    # Reuse Grade's exact cleanup when the RAW identity and sensor digest match.
    stamp = (raw_pixel_cleanup.source_stamp(path)
             if clean_sensor and (reuse_cleanup or observe_original is not None) else None)
    try:
        raw_file = rawpy.imread(str(path))
    except (OSError, rawpy.LibRawIOError, rawpy.LibRawFileUnsupportedError, rawpy.LibRawDataError) as error:
        raise BayerSourceUnavailable(f"The {method} RAW source could not be read.") from error
    with raw_file as raw:
        camera = raw_import._camera_linear_metadata_from_libraw(raw)
        mosaic = raw.raw_image_visible
        if camera.raw_pattern.shape != (2, 2):
            raise BayerUnavailable(f"{method} needs a Bayer RAW.")

        profile = None

        def measure_profile(sensor, camera, config):
            nonlocal profile
            if config is None:
                raise BayerUnavailable("Could not measure this Bayer sensor's noise.")
            profile = BayerProfile.from_camera(config, camera, raw_import._ahd_lab_matrix(raw))
            if observe_original is not None:
                observe_original(sensor, camera, config)

        if clean_sensor:
            # Import can supply its noise fit and repairs. The RAW identity
            # and digest of the original sensor must match for a cache hit.
            raw_pixel_cleanup.apply_raw(raw, camera, settings, cancelled=cancelled, source_path=path,
                                        original_stamp=stamp, observe_original=measure_profile)
        else:
            config = raw_pixel_cleanup.configuration(mosaic, camera, cancelled=cancelled)
            measure_profile(mosaic, camera, config)
        raw_import._apply_raw_highlight_reconstruction(raw, camera, settings, cancelled=cancelled)
        return mosaic.copy(), profile, int(raw.sizes.flip)


def read_unfiltered_bayer(sensor, profile, flip, top, left, bottom, right, *, cancelled=None):
    rect = _sensor_rect((left, top, right, bottom), sensor.shape, flip)
    outer = _expand(rect, sensor.shape, DEMOSAIC_MARGIN, even=True)
    rgb = signed_raw.demosaic(sensor[_inset(outer, (0, 0, 0, 0))], profile.cfa,
                             profile.black.reshape(2, 2), profile.lab, cancelled=cancelled)
    rgb *= profile.inverse_range
    rgb *= profile.white_balance
    return signed_raw.orient((rgb @ profile.acescg.T)[_inset(rect, outer)], flip)
