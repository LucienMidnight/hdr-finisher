"""Capture High ISO CPU outputs and their signed Bayer inputs."""
from argparse import ArgumentParser
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import sys
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "step13-combined"))
import run_combined as cpu

np, cv2, step8, step10 = cpu.np, cpu.cv2, cpu.step8, cpu.step10
raw_import = step8.ahd.raw_import
REVIEW = cpu.step1.CB / "output/review/high-iso-denoise"
SCRATCH = Path(os.environ.get("HDR_FINISHER_HIGH_ISO_PARITY_REFERENCE",
                              cpu.step1.CB / "output/step15-baseline"))
ORDER = (*cpu.CROP_ORDER, *(item[0] for item in cpu.EXTRA.values()))
GATES = {cpu.GATE: cpu.shadow.ASTRA, cpu.GENTLE: cpu.shadow.GENTLE}


def write_array(path, array):
    np.ascontiguousarray(array, dtype="<f4").tofile(path)


def capture_crop(output, receipt_path, receipt, key, raw, develop_args, model, offsets, pilot_mode):
    row = receipt["crops"][key]
    _, meta, noise, matrix, _ = develop_args
    packed, core = cpu.prior.smaller_context(*step8.pack_crop(raw.raw_image_visible, row["rect"], meta))
    x, y, w, h = row["rect"]
    top, left = y - core[0].start, x - core[1].start
    project, neutral = cpu.phase_luminance(meta, cpu.LUMA)
    sheet, = (item for item in receipt["sheets"] if
              item["axis"] == "combined" and item["crop"] == key and item["zoom"] == 100)
    write_array(output / f"{key}-input.f32", packed)
    modes = {}
    for mode in ("published", "rows") if offsets is not None else ("published",):
        start = time.perf_counter()
        record = {}
        row_offsets = offsets[top//2:top//2+packed.shape[0]] if mode == "rows" else None
        source = packed if row_offsets is None else packed - row_offsets[:, None, :]
        _, edge, guide, sigma_y = cpu.develop(source, develop_args, model, record=record, pilot_mode=pilot_mode)
        final = {label: cpu.shadow.apply(edge, guide, gate, cpu.LUMA)[core] for label, gate in GATES.items()}
        if mode == "published" and pilot_mode == "current":
            _, old_edge, old_guide, _ = cpu.develop(source, develop_args, model, coarse_step=None, edge_cleanup=False)
            historical = {label: cpu.shadow.apply(old_edge, old_guide, gate, cpu.LUMA)[core]
                          for label, gate in GATES.items()}
            for label, pixels in step8.pixels_for(row, historical).items():
                approved = step10.extract_panel(receipt_path.parent, sheet, label, (w, h))
                np.testing.assert_array_equal(pixels, approved, err_msg=f"{key} {label} vs Step 13")
        # Stage arrays are cores only. Bayer arrays are on the 2×2 lattice.
        packed_core = tuple(slice(s.start//2, (s.stop+1)//2) for s in core)
        diagnostic = {"corrected": source[packed_core]}
        diagnostic.update((name, value[packed_core if name == "nlm" else core])
                          for name, value in record.items())
        np.savez(output / f"{key}-{mode}.npz", **diagnostic, **final)
        if row_offsets is not None:
            write_array(output / f"{key}-rows.f32", row_offsets)
        modes[mode] = {"cpu_s": time.perf_counter()-start, "read_sigma_y": sigma_y}
        print(f"{key} {mode}: {modes[mode]['cpu_s']:.2f} s", flush=True)
    return {**{name: row[name] for name in ("photo", "rect", "ev")},
            "sensor_xy": [left, top], "shape": [packed.shape[1], packed.shape[0]],
            "core": [core[1].start, core[0].start, w, h], "modes": modes,
            "calibration": {
                "cfa": meta.raw_channel_to_rgb[meta.raw_pattern].ravel().tolist(),
                "noiseA": noise[:, 0].tolist(), "noiseB": noise[:, 1].tolist(),
                "project": project.tolist(), "neutral": neutral.tolist(),
                "lab": matrix.tolist(), "whiteBalance": meta.as_shot_wb.tolist(),
                "inverseRange": (1 / (meta.white_level - meta.black_level)).tolist(),
                "acescg": meta.camera_to_acescg.tolist(),
                "luma": cpu.LUMA.tolist(), "opponent": cpu.OPP.tolist(),
                "varianceLuma": step10.adaptive.ACESCG_LUMINANCE.tolist(),
                "variance": [model.a, model.b, model.c],
                "bandSigma": float(np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))),
                "coarseSigma": cpu.coarse_band_sigmas(model).tolist(),
                "readSigmaY": sigma_y}}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=cpu.step1.ROOT.parent / "Photos/HDR Test Images")
    parser.add_argument("--receipt", type=Path, default=REVIEW / "step13-combined/metrics.json")
    parser.add_argument("--output", type=Path, default=SCRATCH)
    parser.add_argument("--key", action="append", choices=ORDER, help="Capture just the selected crops")
    parser.add_argument("--pilot", choices=("current", "fix1", "fix2"), default="fix1")
    options = parser.parse_args()
    if options.pilot != "fix1" and options.output.resolve() == (cpu.step1.CB / "output/step15-baseline").resolve():
        parser.error("Use a separate --output directory for a non-default pilot")
    cv2.setNumThreads(1)
    source = cpu.read_json(options.receipt)
    selected = options.key or ORDER
    output = options.output
    output.mkdir(parents=True, exist_ok=True)
    crops = {}
    with TemporaryDirectory(prefix="cpu-build-", dir=output) as directory:
        confidence = cpu.build_confidence(Path(directory))
        for photo in dict.fromkeys(source["crops"][key]["photo"] for key in selected):
            with cpu.step1.rawpy.imread(str(options.photos / photo)) as raw:
                offsets = None
                if photo == cpu.SONY:
                    meta = raw_import._camera_linear_metadata_from_libraw(raw)
                    black = meta.raw_black_level[meta.raw_pattern].ravel()
                    offsets, _ = cpu.rows.port(raw.raw_image_visible, black, source["crops"][cpu.DARKBODY]["rect"])
                meta, noise, _ = step8.ahd.prepare(raw)
                green = np.flatnonzero(meta.raw_channel_to_rgb[meta.raw_pattern].ravel() == 1)
                develop_args = (green, meta, noise, raw_import._ahd_lab_matrix(raw),
                                step8.ahd.bind(confidence, noise))
                stock = step8.ahd.develop(raw, cpu.step1.rawpy, meta)
                model = cpu.step1.ad.estimate_adaptive_model(stock, workers=1)
                del stock
                for key in selected:
                    if source["crops"][key]["photo"] == photo:
                        crops[key] = capture_crop(output, options.receipt, source, key, raw,
                                                  develop_args, model, offsets, options.pilot)
    manifest = {"crops": {key: crops[key] for key in selected}, "gates": list(GATES), "fringe_recipe": "guarded-7px",
                "pilot_mode": options.pilot, "step13_commit": (options.receipt.parent / "commit.txt").read_text(encoding="utf-8").strip()}
    (output / "reference.json").write_text(json.dumps(manifest, allow_nan=False, indent=2) + "\n",
                                           encoding="utf-8")


if __name__ == "__main__":
    main()
