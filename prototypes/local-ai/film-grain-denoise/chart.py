"""Known-neutral scene with empirical Sony shot/read noise and registered truth."""
from pathlib import Path
from time import perf_counter

from run_experiment import (
    CASE, CASE_PATH, OUTPUT, PreviewKind, ca, crop, cv2, display, log,
    manifest_files, np, photo_root, seam, sha256, sheet, write_json,
)
import rawpy
from hdr_finisher.denoise_adaptive import AdaptiveControls, estimate_adaptive_model, resolve_adaptive
from hdr_finisher.models import DenoiseLiveControls
from tools.denoise_eval import inputs, metrics
from tools.denoise_eval.candidates import ai_highlights as app


def empirical(raw, iso, size):
    """Same nine-source-window fit as the Denoise evaluation harness."""
    shape = raw.raw_image_visible.shape
    observations = [[] for _ in range(4)]
    for fy in (.15, .5, .85):
        for fx in (.15, .5, .85):
            y = int((shape[0]-size)*fy)//2*2
            x = int((shape[1]-size)*fx)//2*2
            box = inputs.normalise_crop(raw, y, x, size)
            for c in range(4):
                observations[c].extend(inputs.flat_observations(box[c//2::2, c%2::2]))
    fits = [inputs.fit_observations(v) for v in observations]
    return {"noise_fit_positions": fits, "iso": iso}


def chart_develop(mosaic, camera, matrix):
    pattern = camera.raw_pattern
    black = camera.raw_black_level[pattern]
    white = camera.raw_white_level[pattern]
    counts = np.empty(mosaic.shape, np.uint16)
    for r in range(2):
        for c in range(2):
            raw = black[r, c] + mosaic[r::2, c::2] * (white[r, c] - black[r, c])
            counts[r::2, c::2] = np.rint(np.clip(raw, 0, white[r, c])).astype(np.uint16)
    out = app.to_scene(app.camera_develop(counts, camera, matrix), camera)
    return out * seam.VIEW_CALIBRATION


def compare(result, truth, rect):
    rgb, ref = crop(result, rect), crop(truth, rect)
    ref_y = ref @ ca.LUMA
    # Use the truth's brightness for both pictures. Noise alone must not
    # change the gain of this ruler. Mean opponent error is not deducted.
    opponent_error = ((rgb - ref) @ ca.CHROMA.T) / np.maximum(ref_y[..., None], 1e-8)
    return {"flat_chroma_rms": float(np.sqrt(np.mean(opponent_error**2, dtype=np.float64))),
            "neutral_cast_opponent_mean": opponent_error.mean(axis=(0, 1), dtype=np.float64).tolist(),
            "delta_e_2000": metrics.summary(metrics.colour_error(rgb, ref))}


def run(output=OUTPUT):
    start = perf_counter()
    cv2.setNumThreads(1)
    chart = CASE["chart"]
    path = photo_root() / chart["camera"]
    expected = next(x["sha256"] for x in manifest_files() if x["name"] == path.name)
    if sha256(path) != expected:
        raise ValueError("Noise fit source differs from approved RAW")
    with rawpy.imread(str(path)) as raw:
        meta = app.raw_import._camera_linear_metadata_from_libraw(raw)
        matrix = app.raw_import._ahd_lab_matrix(raw)
        fit = empirical(raw, 6400, chart["size"])
    cfg = ca.Settings(**CASE["cleanup"])
    chart_rgb = dict(inputs.targets(chart["size"]))["colour-patches"]
    camera = chart_rgb @ np.linalg.inv(meta.camera_to_acescg).T / meta.as_shot_wb
    cfa = meta.raw_channel_to_rgb[meta.raw_pattern]
    bayer = inputs.remosaic(camera, cfa)
    truth = chart_develop(bayer, meta, matrix)
    rows, scores = [], {}
    x, y, r, b = chart["rect"]
    rect = [x, y, r, b]
    for iso, seed in zip(chart["isos"], chart["noise_seeds"], strict=True):
        params = inputs.noise_parameters(fit, iso)
        noisy = chart_develop(inputs.add_noise(bayer, params, seed), meta, matrix)
        controls = DenoiseLiveControls()
        current = resolve_adaptive(noisy, estimate_adaptive_model(noisy), AdaptiveControls(**controls.model_dump()))
        proposed = ca.resolve(current, cfg)
        cases = {"a": noisy, "b": current, "c": proposed}
        results = {key: compare(image, truth, rect) for key, image in cases.items()}
        for result in results.values():
            result["flat_chroma_ratio"] = result["flat_chroma_rms"] / results["a"]["flat_chroma_rms"]
        scores[str(iso)] = {"parameters": params, "arms": results}
        log("chart", iso, {k: (round(v["flat_chroma_ratio"], 4), v["delta_e_2000"])
                            for k, v in results.items()})
        visuals = [np.rint(np.clip(metrics.display(part), 0, 1) * 255).astype(np.uint8)
                   for part in [truth, *cases.values()]]
        rows.append((f"ISO {iso} · full synthetic chart shown at Fit",
                     [cv2.resize(img, (256, 256), interpolation=cv2.INTER_AREA) for img in visuals]))
        # A labelled crop with a common +2 EV lift, for visual diagnosis only.
        rows.append((f"ISO {iso} · neutral crop 100% (+2 EV diagnostic)",
                     [np.rint(np.clip(metrics.display(crop(part, rect)*4), 0, 1) * 255).astype(np.uint8)
                      for part in [truth, *cases.values()]]))
    sheet(output / "00-neutrals.jpg", "Synthetic calibrated dark gray patch / matched clean truth",
          ["Clean truth", "Noisy", "Current", "Targeted"], rows)
    write_json(output / "00-neutrals.json", dict(
        source=path.name, source_sha256=expected, case_sha256=sha256(CASE_PATH),
        clean_controls=controls.model_dump(), noise_fit=fit, views=scores, seconds=perf_counter()-start,
        timing_label="measured under concurrent load, indicative only",
        machine="Windows PC · Ryzen 5 7600 · CPU only"))


if __name__ == "__main__":
    run()
