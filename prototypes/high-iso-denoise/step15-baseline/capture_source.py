"""Exercise shared app Bayer preparation for review and real-RAW timing."""
from argparse import ArgumentParser
from pathlib import Path
import json
import sys

from make_reference import SCRATCH, cpu, np, cv2, write_array
from hdr_finisher.denoise_high_iso import HighIsoBayerSource
from hdr_finisher.models import RawImportSettings


def compare_source(photo, source, manifest):
    for key, row in manifest["crops"].items():
        if row["photo"] != photo:
            continue
        x, y = (value//2 for value in row["sensor_xy"])
        w, h = row["shape"]
        packed, rows = source.packed_region((x, y, x+w, y+h))
        expected = np.fromfile(SCRATCH / f"{key}-input.f32", dtype="<f4").reshape(h, w, 4)
        np.testing.assert_array_equal(packed, expected, err_msg=key)
        if "rows" in row["modes"]:
            expected_rows = np.fromfile(SCRATCH / f"{key}-rows.f32", dtype="<f4").reshape(h, 4)
            np.testing.assert_array_equal(rows, expected_rows, err_msg=key)
        for name, expected_value in row["calibration"].items():
            np.testing.assert_array_equal(np.asarray(source.calibration[name], dtype=np.float32),
                                          np.asarray(expected_value, dtype=np.float32),
                                          err_msg=f"{key} {name}")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("photo", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--verify-reference", action="store_true")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    settings = RawImportSettings.model_validate({"lens": {"mode": "off"}})
    manifest = cpu.read_json(SCRATCH / "reference.json") if args.verify_reference else None
    holdout = None
    if manifest is not None and args.photo.name == cpu.SONY:
        x, _, width, _ = manifest["crops"][cpu.DARKBODY]["rect"]
        holdout = (x//2, (x+width)//2)
    photo = HighIsoBayerSource(args.photo, settings, row_holdout=holdout)
    if manifest is not None:
        compare_source(args.photo.name, photo, manifest)
    if args.output is not None:
        output = args.output
        output.mkdir(parents=True, exist_ok=True)
        w, h = photo.frame
        with (output / "packed.f32").open("wb") as target:
            for y in range(0, h, 64):
                packed, _ = photo.packed_region((0, y, w, min(y+64, h)))
                np.ascontiguousarray(packed, dtype="<f4").tofile(target)
        if photo.rows is not None:
            write_array(output / "rows.f32", photo.rows[:h])
        receipt = {"frame": photo.frame, "calibration": photo.calibration, "hasRows": photo.rows is not None,
                   "preparedBytes": photo.prepared_nbytes, "rowFits": photo.row_fits,
                   "ms": {"decode and RAW preparation": photo.decode_ms, "row fit": photo.row_fit_ms,
                          "scene noise model": photo.model_fit_ms}}
        if sys.platform == "darwin":
            from resource import RUSAGE_SELF, getrusage
            receipt["prepPeakBytes"] = getrusage(RUSAGE_SELF).ru_maxrss
        (output / "source.json").write_text(json.dumps(receipt, allow_nan=False, indent=2) + "\n",
                                            encoding="utf-8")
    print(f"{args.photo.name}: source prepared" + (" and reference matched" if manifest is not None else ""),
          flush=True)


if __name__ == "__main__":
    main()
