"""Inspect measured signal/noise distributions on the prelocked patches."""
from argparse import ArgumentParser

from study import OUT, PORTRAITS, SKIN, CASES, backdrop, cv2, inputs, native, np, old, rd, regions, scratch
from protection import HALO, guides


def run(name):
    with scratch() as folder, inputs.prepared(CASES[name], folder) as (parts, *_):
        source = parts[0]
        rects = regions(name)
        data = {}
        with source.map("r") as rgb:
            for label in (backdrop(name), SKIN[name]):
                box = rd.padded(rects[label], source.shape, HALO)
                tile = old.fast_specks(rd.crop(rgb, box))
                origin = box[1], box[0]
                rect = rd.local(rects[label], box)
                data[label] = {}
                for scale, plan, features in guides(old.ca.coordinates(tile), origin):
                    left, top, right, bottom = (
                        (u + origin[1 - i % 2] % scale)//scale for i, u in enumerate(rect))
                    data[label][scale] = {
                        key: np.quantile(a[top:bottom, left:right], (.1, .5, .9)).round(4).tolist()
                        for key, a in zip(("coherence", "contrast_ratio", "band_ratio", "luma_slope",
                                           "guide_y", "barrier"), (*features, plan[5], plan[0], plan[4]),
                                          strict=True)}
        rd.log(name, data)
        rd.write_json(OUT / "receipts" / f"probe-{name}.json", data)


if __name__ == "__main__":
    cv2.setNumThreads(1)
    args = ArgumentParser(description=__doc__)
    args.add_argument("--photo", action="append", choices=PORTRAITS)
    selected = args.parse_args().photo
    with native():
        for photo in selected or PORTRAITS:
            run(photo)
