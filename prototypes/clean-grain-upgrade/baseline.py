"""Match the offline native CPU grade to the Phase 0 Grade screenshots."""
import argparse
from contextlib import contextmanager
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import perf_counter
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
CODEBASE = ROOT / "codebase"
sys.path[:0] = [str(CODEBASE / "backend"), str(CODEBASE)]

import colour
import cv2
import numpy as np
from PIL import Image, ImageCms

from hdr_finisher import config, denoise_grain as grain, denoise_measurement as measurement
from hdr_finisher.denoise_adaptive import AdaptiveNoiseModel
from hdr_finisher.color import acescg_to_linear_bt2020
from hdr_finisher.color_context import AUTHORING_ANCHOR
from hdr_finisher.models import DenoiseDocumentSettings, RawImportSettings
from hdr_finisher.sessions import SessionStore
from tools.lib.test_photos import manifest_files, photo_root
from tools.perf_prototypes.review_artifacts_grade import Grade

REVIEW = CODEBASE / "output/review/clean-grain-upgrade"
BASELINE = REVIEW / "baseline"
OUTPUT = REVIEW / "phase1"


def captures():
    rows = json.loads((BASELINE / "captures.json").read_text())
    indexed = {(row["name"], row["id"], row["variant"]): row for row in rows}
    control = OUTPUT / "control/DSC04375.ARW.json"
    if control.exists():
        rows.extend(json.loads(control.read_text())["controlRows"])
        indexed = {(row["name"], row["id"], row["variant"]): row for row in rows}
    return {
        name: [dict(row, off=indexed[name, row["id"], "off"]["file"],
                    folder=(OUTPUT / "control" if name == "DSC04375.ARW" else BASELINE))
               for row in rows if row["name"] == name and row["id"] != "fit"
               and row["variant"] == "current"]
        for name in dict.fromkeys(row["name"] for row in rows)
    }


@contextmanager
def open_grade(name, row, scratch, *, use_calibration=True):
    """Use a new unsaved default Grade and the recorded RAW settings."""
    expected = {entry["name"]: entry["sha256"] for entry in manifest_files()}[name]
    store = SessionStore(file_back_sources=True)
    config_var = config.APP_DATA_DIR
    try:
        config.APP_DATA_DIR = scratch / "profile"
        session = store.prepare_session(photo_root() / name,
            raw_import_settings=RawImportSettings.model_validate_json(row["rawSettings"]),
            eager_peak_candidates=False)
        assert session.source_fingerprint_sha256 == expected, name
        assert session.adjustments.hdr.exposure == row["exposure"] == 0, name
        assert list(session.image.shape[:2][::-1]) == row["sourceSize"], name
        session.denoise = DenoiseDocumentSettings.model_validate(
            {"enabled": True, "controls": row["controls"]})
        calibration = OUTPUT / f"control/{name}.json"
        if calibration.exists() and use_calibration:
            recorded = json.loads(calibration.read_text())["calibration"]
            model = AdaptiveNoiseModel.from_dict(recorded["model"])
            fit = recorded["fit"]
            assert recorded["nativeEdge"] == max(session.image.shape[:2]), name
            with patch.object(measurement, "cpu_delivery_model", return_value=model), \
                 patch.object(grain, "fit_grain", return_value=fit):
                grade = Grade(session, scratch)
        else:
            model = measurement.cpu_delivery_model(session)
            # Reuse the exact full-photo production fit for every endpoint.
            stock_fit = grain.fit_grain
            fit = None

            def save_fit(*args, **kwargs):
                nonlocal fit
                fit = stock_fit(*args, **kwargs)
                return fit

            with patch.object(grain, "fit_grain", save_fit):
                grade = Grade(session, scratch)
        yield grade, session, model, fit
    finally:
        store.clear(drain_recovery=False)
        config.APP_DATA_DIR = config_var


# Grade on the Neo uses the extended HDR canvas, not HDR-on-SDR Reinhard.
# Reconstruct the BT.2020 transport and its sRGB screenshot encoding at
# the authored reference white. This does not add exposure to the grade.
BT2020_TO_SRGB = (
    colour.RGB_COLOURSPACES["sRGB"].matrix_XYZ_to_RGB
    @ colour.RGB_COLOURSPACES["ITU-R BT.2020"].matrix_RGB_to_XYZ
).astype(np.float32)


def display(rgb, context):
    white = context.hdr_reference_white_nits
    signal = np.clip(acescg_to_linear_bt2020(rgb), 0, 10_000 * AUTHORING_ANCHOR / white)
    display_linear = (signal @ BT2020_TO_SRGB.T) * (
        white / context.canvas_reference_white_nits / AUTHORING_ANCHOR)
    x = np.clip(display_linear, 0, 1)
    return np.rint(255 * np.where(x < .0031308, 12.92 * x,
                                  1.055 * x ** (1 / 2.4) - .055)).astype(np.uint8)


def rect(image, xywh):
    x, y, w, h = xywh
    return image[y:y+h, x:x+w]


def screenshot(path):
    with Image.open(path) as im:
        im = im.convert("RGB")
        if im.info.get("icc_profile"):
            im = ImageCms.profileToProfile(im,
                ImageCms.ImageCmsProfile(BytesIO(im.info["icc_profile"])),
                ImageCms.createProfile("sRGB"), outputMode="RGB")
        return np.asarray(im)


def blurred_lab(pixels, sigma=1.):
    f = cv2.GaussianBlur(pixels.astype(np.float32) / 255., (0, 0), sigma)
    return colour.XYZ_to_Lab(colour.sRGB_to_XYZ(f))


def compare(native, shot, *, zoom=100, wide=False):
    """Use the same native footprint; wash out Retina rounding, not tone."""
    shot = cv2.resize(shot, native.shape[:2][::-1], interpolation=cv2.INTER_AREA)
    lab_a, lab_b = (blurred_lab(im)[3:-3, 3:-3] for im in (native, shot))
    mask = np.ones(lab_a.shape[:2], bool)
    # Phase 0's very wide screenshots contain a small Navigator at lower right.
    # Exclude a fixed, conservative corner even if the shot caught it hidden.
    if wide:
        h, w = mask.shape
        mask[int(.55 * h):, int(.74 * w):] = False
    de = colour.delta_E(lab_a[mask], lab_b[mask], method="CIE 2000")
    return {"signed_L": float((lab_a[mask, 0] - lab_b[mask, 0]).mean()),
            "mean_DE2000": float(de.mean()), "p95_DE2000": float(np.percentile(de, 95)),
            "viewport_overlay_corner_excluded": bool(wide),
            "grade_screenshot_zoom": zoom,
            "mean_rgb_current": native.mean(axis=(0, 1)).round(2).tolist(),
            "mean_rgb_grade": shot.mean(axis=(0, 1)).round(2).tolist()}


def zoom_registration(cpu_off, grade_off):
    """Recover <1 px screenshot rounding against Off, never the candidate."""
    shot = cv2.resize(grade_off, cpu_off.shape[:2][::-1], interpolation=cv2.INTER_AREA)
    h, w = cpu_off.shape[:2]
    mask = np.full((h, w), 255, np.uint8)
    mask[int(.55*h):, int(.74*w):] = 0
    gray = lambda rgb: cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    ident = np.eye(2, 3, dtype=np.float32)
    try:
        corr, matrix = cv2.findTransformECC(gray(cpu_off), gray(shot), ident.copy(), cv2.MOTION_TRANSLATION,
                                           (3, 60, 1e-5), mask, 5)
    except cv2.error:
        return ident
    return matrix if corr >= .97 and np.abs(matrix[:, 2]).max() < 1 else ident


def register_shot(shot, shape, matrix):
    size = shape[:2][::-1]
    shot = cv2.resize(shot, size, interpolation=cv2.INTER_AREA)
    return cv2.warpAffine(shot, matrix, size, flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("names", nargs="+")
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    crop_index = captures()
    for name in args.names:
        started = perf_counter()
        rows = crop_index[name]
        with TemporaryDirectory(prefix="cg1-baseline-", dir=OUTPUT) as directory:
            with open_grade(name, rows[0], Path(directory)) as (grade, session, model, fit):
                print(name, "prepared", round(perf_counter() - started, 1), flush=True)
                raw = grade.job._frame(session.image, "off.rgb")
                for key, src in (("current", grade.source), ("off", raw)):
                    with grade.render(src) as rendered:
                        for row in rows:
                            crop = display(rect(rendered, row["sourceRect"]), grade.context)
                            path = row["folder"] / row["off" if key == "off" else "file"]
                            result = compare(crop, screenshot(path), zoom=row["zoom"],
                                             wide=row["id"] in {"s7", "cheek", "eye", "logo"})
                            print(name, row["id"], key, json.dumps(result), flush=True)
                            Image.fromarray(crop).save(OUTPUT / f"{path.stem}-cpu.png")
                print(name, "complete", round(perf_counter() - started, 1), flush=True)


if __name__ == "__main__":
    main()
