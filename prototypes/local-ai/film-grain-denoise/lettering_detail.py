"""Secondary visual check. Show the whole T* mark, not only its locked detail crop."""
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory

from run_experiment import (
    CASE, LABELS, OUTPUT, PreviewKind, _StagedDelivery, adj, ca, crop, cv2, display,
    finish_output_highlights, fit, local, manifest_files, padded, photo_root,
    renderer_inputs, session_for, sheet, state_for,
)
from hdr_finisher.hsl_selection import build_frame_maps
from hdr_finisher.global_clarity import global_clarity_field

PHOTO = "DSC00786.ARW"
# Supplemental crop chosen from the development-only Fit after the original
# locked 100% crop showed only part of the mark. Not substituted in scoring.
RECT = (5168, 224, 5888, 700)


def candidate_window(pixels, box):
    settings = ca.Settings(**CASE["cleanup"])
    result = crop(pixels, box).copy()
    h, w = pixels.shape[:2]
    side = CASE["cleanup_core"]
    for y in range(box[1]//side*side, box[3], side):
        for x in range(box[0]//side*side, box[2], side):
            core = (x, y, min(w, x+side), min(h, y+side))
            overlap = (max(x, box[0]), max(y, box[1]), min(core[2], box[2]), min(core[3], box[3]))
            outer = padded(core, pixels.shape, ca.HALO)
            candidate = ca.resolve(crop(pixels, outer), settings, origin=(outer[1], outer[0]))
            crop(result, local(overlap, box))[:] = crop(candidate, local(overlap, outer))
    return result


def run():
    cv2.setNumThreads(1)
    expected = next(row["sha256"] for row in manifest_files() if row["name"] == PHOTO)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="lettering-", dir=OUTPUT) as tmp:
        folder = Path(tmp)
        with session_for(PHOTO, CASE["photos"][PHOTO], photo_root(), folder, expected) as (session, _):
            off = state_for(session.adjustments, False)
            on = state_for(session.adjustments, True)
            job = _StagedDelivery(session, folder, share_hdr=False)
            prepared = renderer_inputs(job, session, off, folder)
            gallery = []
            for kind in (PreviewKind.HDR, PreviewKind.SDR):
                a = prepared[False, kind]
                b = prepared[True, kind]
                if a[1] or b[1] or a[2] or b[2]:
                    raise ValueError("This supplemental case is for the RAW source without locals")
                with ExitStack() as stack:
                    noisy, current = [stack.enter_context(parts[0].map("r")) for parts in (a, b)]
                    shape = current.shape
                    outer = padded(RECT, shape, 96)
                    neutral = state_for(off, False)
                    proxy = fit(current, 920)
                    processed = adj.apply_fixed_source_adjustments(proxy, neutral, kind,
                        color_context=session.color_context, include_output_highlight_compression=False)
                    measured = finish_output_highlights(processed, neutral, kind, session.color_context)
                    if kind == PreviewKind.SDR:
                        anchor = adj.HighlightAnchor(sdr_peak=measured)
                    elif measured is not None:
                        anchor = adj.HighlightAnchor(
                            hdr_source_peak_nits=adj.hdr_peak_nits_from_measured(measured, session.color_context))
                    else:
                        anchor = None
                    hsl = build_frame_maps(current, None, off, kind, session.color_context, 1., geometry_fixed=True)
                    clarity = global_clarity_field(current, None, off, kind, geometry_fixed=True)
                    targeted = candidate_window(current, outer)
                    clean_rgb = crop(current, outer)
                    row = []
                    for arm, source in zip(LABELS, (crop(noisy, outer), clean_rgb, targeted, clean_rgb, targeted)):
                        rgb = adj.apply_fixed_source_adjustments(source, on if arm in "de" else off, kind,
                            color_context=session.color_context, frame_window=adj.FrameWindow(
                                left=outer[0], top=outer[1], width=shape[1], height=shape[0]),
                            hsl_map=hsl, clarity_field=clarity, highlight_anchor=anchor)
                        row.append(display(crop(rgb, local(RECT, outer)), kind))
                    gallery.append((f"{kind.value.upper()} · 100% native", row))
            sheet(OUTPUT / "05b-lettering-whole-mark.jpg", "Sony · supplemental full red T* mark",
                  list(LABELS.values()), gallery)


if __name__ == "__main__":
    run()
