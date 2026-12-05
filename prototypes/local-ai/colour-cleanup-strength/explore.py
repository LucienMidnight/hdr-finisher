"""Repeat the pre-ladder frequency/gain screen on the locked backdrop crops."""
from argparse import ArgumentParser
from dataclasses import asdict

from cleanup import ROUND2, RUNGS, Tuning, process
from inputs import LOCKED, OUT, prepared, rd, rp, scratch
import native


def sweep(photo, mode):
    if mode == "initial":
        settings = (*RUNGS.values(), *(Tuning(gain=g, wide=w, response=1.)
                                       for g in (.9, 1.1, 1.3, 1.5, 1.7) for w in (0., .4, .8)))
    else:
        settings = (ROUND2, *(Tuning(gain=g, wide=w, slope=s, response=r, quarter=q)
                             for g in (1.2, 1.45, 1.65, 1.85)
                             for w in (.45, .8)
                             for s in (1., 1.3)
                             for r in (.5, 1.)
                             for q in (.48, .72)))
    with scratch() as temp, prepared(photo, temp) as (parts, state, context, _, _):
        source = parts[0]
        rect = photo["regions"]["Backdrop"]
        pad = rd.padded(rect, source.shape, 384)
        with source.map("r") as rgb:
            local = rd.crop(rgb, pad)
            tiles = process(local, (pad[1], pad[0]), settings, True, target=rd.local(rect, pad))
            report = []
            for tuning, result in zip(settings, tiles, strict=True):
                grade = rd.adj.apply_fixed_source_adjustments(result, state, rp.KIND, color_context=context)
                report.append({"settings": asdict(tuning), **rp.chroma(grade)})
            del local
        report.sort(key=lambda x: x["broad_lab_rms"])
        rd.log(photo["id"], [(r["settings"], round(r["broad_lab_rms"], 3)) for r in report[:8]])
        rd.write_json(OUT / "receipts" / f"explore-{mode}-{photo['id']}.json", report)


if __name__ == "__main__":
    rd.cv2.setNumThreads(1)
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("photo", nargs="*", choices=tuple(p["id"] for p in LOCKED))
    parser.add_argument("--mode", choices=("initial", "extended"), default="extended")
    opts = parser.parse_args()
    with native.enabled():
        for case in LOCKED:
            if case["id"] in opts.photo:
                sweep(case, opts.mode)
