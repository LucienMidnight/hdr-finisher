"""Reproduce the Step 11 pick and vary one stage at a time."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "step11-gated-pilot"))
from run_pilot import (CROPS, CROP_ORDER, DXO, GRAIN, INSETS, LUMA, MACHINE, OPP,
                       PICKS, PILOT, PICK, build_confidence, cv2, filter_gated, load_areas,
                       np, phase_luminance, prior, read_json, step1, step8, step10)
from sweep import filter_radius


BASE = "base"
STEP11_PICK = PICKS["search-30"] + "+pilot"
SETTING = step10.SETTINGS[PICKS["search-30"]]
DIAGNOSIS = ("no-NLM", "no-pilot", "no-green-reconcile", "no-AHD", "no-NLM-or-AHD",
             "no-fine-grain", "no-guided-colour")
DIAGNOSTIC_CROPS = ("786-blueS", "5622-cheek")


def bilinear(packed, meta):
    """Demosaic signed Bayer without AHD votes or colour-difference interpolation."""
    cfa = meta.raw_channel_to_rgb[meta.raw_pattern]
    raw = step8.bayer.unpack(packed)
    rgb = np.empty((*raw.shape, 3), dtype=np.float32)
    kernel = np.array([.5, 1., .5], np.float32)
    for channel in range(3):
        mask = np.tile(cfa == channel, packed.shape[:2]).astype(np.float32)
        weights = cv2.sepFilter2D(mask, -1, kernel, kernel)
        interp = cv2.sepFilter2D(raw * mask, -1, kernel, kernel) / weights
        rgb[..., channel] = np.where(mask, raw, interp)
    raw_import = step8.ahd.raw_import
    return raw_import._camera_rgb_to_acescg_float32(
        raw_import._normalize_camera_rgb_float32(rgb, meta), meta)


def develop_stages(packed, core, develop_args, model, diagnose):
    green, meta, noise, matrix, confidence = develop_args
    compact, small_core = prior.smaller_context(packed, core)
    untreated = prior.develop(compact, *develop_args)
    project, neutral = phase_luminance(meta, LUMA)
    _, phases, _ = next(filter_gated(compact, noise, project, neutral, PICK,
                                       [(SETTING.search, PILOT)]))
    reconciled = step8.bayer.reconcile_greens(phases, noise, green)
    developed = step8.to_rgb(reconciled, meta, matrix, confidence)
    mixed = step10.mix_grain(developed, untreated, SETTING)
    band_sigma = np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))
    chroma_sigma = np.sqrt(step10.variance(developed, model)) * band_sigma

    def guided(rgb, sigma):
        return step10.clean_colour(rgb, SETTING.colour[0], sigma, LUMA, OPP)

    result = {BASE: guided(mixed, chroma_sigma), "mixed": mixed, "chroma_sigma": chroma_sigma}
    if not diagnose:
        return small_core, result

    def finish(rgb, reference=untreated):
        sigma = np.sqrt(step10.variance(rgb, model)) * band_sigma
        return guided(step10.mix_grain(rgb, reference, SETTING), sigma)

    _, with_no_pilot, _ = next(filter_radius(compact, noise, project, neutral, [SETTING.recipe]))
    raw_bilinear = bilinear(step8.bayer.reconcile_greens(compact, noise, green), meta)
    result.update({
        "no-NLM": finish(untreated),
        "no-pilot": finish(prior.develop(with_no_pilot, *develop_args)),
        "no-green-reconcile": finish(step8.to_rgb(phases, meta, matrix, confidence)),
        "no-AHD": finish(bilinear(reconciled, meta), raw_bilinear),
        "no-NLM-or-AHD": finish(raw_bilinear, raw_bilinear),
        "no-fine-grain": guided(developed, chroma_sigma),
        "no-guided-colour": mixed,
    })
    return small_core, result


def check_step11(key, row, pixels, directory, receipt):
    original = receipt["crops"][key]
    for field in ("rect", "dxo_registration_xy"):
        if list(row[field]) != original[field]:
            raise ValueError(f"{key}: Step 11 {field} mismatch")
    for field in ("ev", "ref_ev"):
        if row[field] != original[field]:
            raise ValueError(f"{key}: Step 11 {field} mismatch")
    sheet, = (s for s in receipt["sheets"] if s["axis"] == "search-30" and
              s["crop"] == key and s["zoom"] == 100)
    exact = {}
    for label, reference in ((BASE, STEP11_PICK), (GRAIN, GRAIN), (DXO, DXO)):
        im = pixels[label]
        expected = step10.extract_panel(directory, sheet, reference, (im.shape[1], im.shape[0]))
        np.testing.assert_array_equal(im, expected, err_msg=f"{key} {label} vs Step 11")
        exact[label] = im.shape[0] * im.shape[1]
    return exact
