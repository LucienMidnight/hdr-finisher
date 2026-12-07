"""Compare real Grade Fit and native-corner captures to CPU export pixels."""
import json
from pathlib import Path
import sys

import numpy as np

from preview_export_compare import display_encode, export_to_presentation_linear
from reference_session import open_reference_session, write_project_archive

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "helpers"))
from denoise_grade_comparison import capture, compare


def main(root):
    from hdr_finisher.exporters import _finishing_adjustments_for_export, _render_export_branch
    from hdr_finisher.models import ExportSettings, PreviewKind
    from hdr_finisher.preview import downsample_image

    document = json.loads((root / "document.json").read_text(encoding="utf-8"))
    _, session = open_reference_session(write_project_archive(document, root / "reference.hdrfinisher"))
    assert session.metadata["lens_correction"]["applied"]
    assert session.denoise.enabled and session.denoise.controls.method == "micro_grain"
    finishing = _finishing_adjustments_for_export(session)
    for lane in ("hdr", "sdr"):
        hdr = lane == "hdr"
        render = _render_export_branch(session, ExportSettings(), PreviewKind(lane), finishing)
        for view in ("Fit", "corner"):
            stem = f"lens-{lane}-{view}"
            meta, preview = capture(root, stem)
            height, width = preview.shape[:2]
            region = meta["region"]
            if view == "Fit":
                assert region is None
                cpu = downsample_image(render, max(height, width), bounded=True)
            else:
                assert region["x"] == region["y"] == 0, region
                assert (region["frameHeight"], region["frameWidth"]) == render.shape[:2]
                cpu = render[:height, :width]
            assert cpu.shape[:2] == (height, width), (cpu.shape, preview.shape)
            assert np.isfinite(preview).all() and np.isfinite(cpu).all()
            assert np.all(preview[..., 3] == (1 if hdr else 255)), f"Incomplete coverage: {stem}"
            encoded = display_encode(export_to_presentation_linear(
                cpu, lane=lane, hdr_surface=hdr, reference_white_nits=session.hdr_reference_white_nits))
            if not hdr:
                encoded *= 255
                if meta["format"].startswith("bgra"):
                    encoded = encoded[..., ::-1]
            result = compare(preview, encoded, hdr, meta["format"])
            print(json.dumps({"case": stem, "metric": "dEITP" if hdr else "dE2000", **result}), flush=True)
            assert result["mean"] < 1 and result["p99"] < 3, (stem, result)
        del render


if __name__ == "__main__":
    main(Path(sys.argv[1]))
