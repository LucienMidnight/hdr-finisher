"""Distinguish an HDR file's authored SDR picture from an automatic conversion."""
import base64
import json
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from hdr_finisher.adjustments import apply_adjustments
from hdr_finisher.delivery_colour import compare_finished_pixels
from hdr_finisher.models import PreviewKind
from hdr_finisher.sessions import SessionStore


def check(path, captured):
    session = SessionStore().prepare_session(path, owns_source_path=False)
    reference = session.sdr_reference_image
    assert reference is not None
    settings = session.starting_adjustments()
    hdr = apply_adjustments(session.image, settings, PreviewKind.HDR, color_context=session.color_context)
    settings.sdr.use_authored_base = False
    generated = apply_adjustments(session.image, settings, PreviewKind.SDR, color_context=session.color_context)

    def unpack(data):
        return np.frombuffer(base64.b64decode(data), dtype="<f2").reshape(reference.shape).astype(np.float32)

    library = unpack(captured["library"]["sdr"])
    grade = unpack(captured["grade"])
    for name, first, second, lane, expected in (
        ("Library HDR", unpack(captured["library"]["hdr"]), hdr, "hdr", True),
        ("Library SDR vs authored", library, reference, "sdr", True),
        ("Grade SDR vs authored", grade, reference, "sdr", True),
        ("Library vs Grade", library, grade, "sdr", True),
        ("Library SDR vs generated", library, generated, "sdr", False),
        ("Grade SDR vs generated", grade, generated, "sdr", False),
    ):
        difference = compare_finished_pixels(first, second, lane)
        print(name, difference, flush=True)
        assert difference.passed == expected, (name, difference)


if __name__ == "__main__":
    check(Path(sys.argv[1]), json.load(sys.stdin))
