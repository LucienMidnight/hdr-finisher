"""Save a packed Bayer tile, its NLM parameters and the CPU Step 13 NLM output.

The GPU port is checked against these exact prototype values. Run from the ai root:
  codebase/.venv/bin/python -B prototypes/high-iso-denoise/step14-gpu-nlm/make_reference.py
"""

import argparse
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "step13-combined"))

from run_combined import (LUMA, PICK, PILOT, SETTING, filter_gated, np,  # noqa: E402
                          phase_luminance, step1, step8)
import rows  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=step1.ROOT.parent / "Photos/HDR Test Images")
    parser.add_argument("--photo", default="DSC00786.ARW")
    parser.add_argument("--size", type=int, default=192, help="packed tile edge")
    parser.add_argument("--output", type=Path, default=step1.CB / "output/step14-gpu-nlm")
    args = parser.parse_args()
    step1.cv2.setNumThreads(1)
    with step1.rawpy.imread(str(args.photos / args.photo)) as raw:
        sensor = np.array(raw.raw_image_visible)
        meta, noise, _ = step8.ahd.prepare(raw)
    black = meta.raw_black_level[meta.raw_pattern].ravel()
    offsets, _ = rows.port(sensor, black, (0, 0, 16, 16))
    edge = 2 * args.size
    h, w = sensor.shape
    # A dark, flat-to-textured area of the Sony frame centre.
    y0, x0 = (h // 2 - edge // 2) // 8 * 8, (w // 2 - edge // 2) // 8 * 8
    packed = step8.bayer.pack(sensor[y0:y0 + edge, x0:x0 + edge].astype(np.float32))
    packed -= black.astype(np.float32)
    packed -= offsets[y0 // 2:y0 // 2 + packed.shape[0], None, :]
    packed = np.ascontiguousarray(packed, dtype=np.float32)
    project, neutral = phase_luminance(meta, LUMA)
    _, output, _ = next(filter_gated(packed, noise, project, neutral, PICK, [(SETTING.search, PILOT)]))
    args.output.mkdir(parents=True, exist_ok=True)
    np.savez(args.output / f"reference-{Path(args.photo).stem}-{args.size}.npz",
             packed=packed, output=output.astype(np.float32), noise=noise.astype(np.float32),
             project=project, neutral=neutral, origin=np.array([y0, x0]))
    print(args.output / f"reference-{Path(args.photo).stem}-{args.size}.npz")


if __name__ == "__main__":
    main()
