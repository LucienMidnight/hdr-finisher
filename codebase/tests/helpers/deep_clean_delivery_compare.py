"""Compare the two actual finished Deep Clean encoder inputs, before coding."""
from dataclasses import asdict
import json
from pathlib import Path
import shutil
import sys

import numpy as np

from delivery_comparison import finished_capture
from hdr_finisher.delivery_colour import compare_finished_pixels
from hdr_finisher.hdr_ceiling import channel_nits


def compare(gpu, cpu):
    return compare_captures(*(finished_capture(file) for file in (gpu, cpu)))


def compare_captures(*captures):
    white = captures[0][1]["reference_white_nits"]
    assert white == captures[1][1]["reference_white_nits"]
    result = {}
    for lane in ("hdr", "sdr"):
        images = [np.load(folder / f"{lane}.npy", mmap_mode="r") for folder, _ in captures]
        difference = asdict(compare_finished_pixels(*images, lane, reference_white_nits=white))
        if lane == "hdr":
            peaks = [max(float(channel_nits(image[top:top+128], white).max())
                         for top in range(0,len(image),128)) for image in images]
            assert max(peaks) <= 1000, peaks
            difference["finished_peaks_nits"] = peaks
        result[lane] = difference
    return result


def grade_compare(filename, grade_json):
    from hdr_finisher.adjustments import apply_adjustments
    from hdr_finisher.color_context import RenderColorContext
    from hdr_finisher.models import AdjustmentState, PreviewKind

    directory, delivered = finished_capture(filename)
    white = delivered["reference_white_nits"]
    source = json.loads(Path(grade_json).read_text(encoding="utf-8"))
    adjustments = AdjustmentState.model_validate(source["adjustments"])
    results = {}
    for kind in (PreviewKind.HDR, PreviewKind.SDR):
        expected = np.load(directory / f"{kind.value}.npy", mmap_mode="r")
        grades, delivery = [], []
        for row in source["samples"]:
            x, y, w, h = (row[key] for key in ("x","y","width","height"))
            scene = np.fromfile(row["file"],dtype="<f2").reshape(h,w,4)
            image = np.ascontiguousarray(scene[...,:3],dtype=np.float32)
            assert np.isfinite(image).all() and (scene[...,3] == 1).all()
            grades.append(apply_adjustments(image,adjustments,kind,color_context=RenderColorContext(white)))
            delivery.append(expected[y:y+h,x:x+w])
        results[kind.value] = asdict(compare_finished_pixels(np.concatenate(grades),np.concatenate(delivery),
                                                           kind.value,reference_white_nits=white))
    return results


if __name__ == "__main__":
    if sys.argv[1] == "--grade":
        print(json.dumps(grade_compare(*sys.argv[2:])))
    elif sys.argv[1] in ("--save-reference", "--compare-reference"):
        current, baseline = map(Path, sys.argv[2:])
        capture = finished_capture(current)
        folder = baseline.with_suffix(".finished")
        if sys.argv[1] == "--save-reference":
            baseline.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(current, baseline)
            if folder.exists():
                shutil.rmtree(folder)
            shutil.copytree(capture[0], folder)
        else:
            metadata = json.loads((folder / "metadata.json").read_text(encoding="utf-8"))
            if capture[1]["sha256"] == metadata["sha256"]:
                print(json.dumps({"exact": True}))
            else:
                print(json.dumps({"exact": False, "differences": compare_captures(capture, (folder, metadata))}))
    else:
        print(json.dumps(compare(*sys.argv[1:])))
