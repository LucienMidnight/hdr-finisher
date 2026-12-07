"""Check the port against Neon's 0790-railing result before making sheets."""

import argparse
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "step10-clean-grain"))
import run_clean_grain as step10
from run_clean_grain import LUMA, PICK, ahd, cv2, np, prior, step1, step8
from sweep import filter_radius, phase_luminance

from pilot import PILOT, filter_gated
from profiles import railing


EXPECTED = {
    "grain-base": {"gap_fwhm_px": 55.4, "depth_pct": 27.8, "post_width_px": 33.1},
    "grain-base+pilot": {"gap_fwhm_px": 66.6, "depth_pct": 44.0, "post_width_px": 27.9},
}
# The comparison numbers are reported to one decimal place.
TOLERANCE = .2


def reproduction(photos, areas, confidence):
    name = "IMG_0790.CR2"
    rect = step1.rect_for({a["id"]: a for a in areas[name]}, "D4")
    with step1.rawpy.imread(str(photos / name)) as raw:
        meta, noise, _ = ahd.prepare(raw)
        matrix = ahd.raw_import._ahd_lab_matrix(raw)
        bound = ahd.bind(confidence, noise)
        green = np.flatnonzero(meta.raw_channel_to_rgb[meta.raw_pattern].ravel() == 1)
        compact, core = prior.smaller_context(*step8.pack_crop(raw.raw_image_visible, rect, meta))
        project, neutral = phase_luminance(meta, LUMA)
        _, base, _ = next(filter_radius(compact, noise, project, neutral, [PICK]))
        _, gated, _ = next(filter_gated(compact, noise, project, neutral, PICK, [(PICK.search, PILOT)]))
        measured = {}
        for label, phases in ((step10.BASE, base), (step10.BASE+"+pilot", gated)):
            rgb = prior.develop(phases, green, meta, noise, matrix, bound)
            report = railing(rgb[core], LUMA)
            for quantity, target in EXPECTED[label].items():
                actual = report[quantity]
                if abs(actual-target) > TOLERANCE:
                    raise ValueError(f"{label} {quantity}: got {actual:.3f}, Neon {target:.1f} ± {TOLERANCE}")
            measured[label] = report
    return {"expected": EXPECTED, "measured": measured, "tolerance_px_and_percentage_points": TOLERANCE}


def load_areas():
    return json.loads((step1.CB / "tools/denoise_eval/steve-areas-2026-11-18.json")
                      .read_text(encoding="utf-8"))["photos"]


def build_confidence(directory):
    step1.config.APP_DATA_DIR = directory
    stock = ahd.build(directory)[ahd.CONFIDENCE]
    return step8.floating_confidence(directory, stock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=step1.ROOT.parent / "Photos/HDR Test Images")
    args = parser.parse_args()
    cv2.setNumThreads(1)
    with TemporaryDirectory(prefix="step11-railing-") as tmp:
        report = reproduction(args.photos, load_areas(), build_confidence(Path(tmp)))
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
