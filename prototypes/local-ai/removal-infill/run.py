"""CPU-only repair bake, checksum, timing and review renders."""
import argparse
from io import BytesIO
import json
from pathlib import Path
import platform

from PIL import Image
from engine import (HERE, METHODS, Refusal, compare, cv2, digest_file, exact,
                    lama_session, measure, np)
from source import MODELS, OUTPUT, render, linear_srgb_to_acescg

QUALIFIER = "measured under concurrent load, indicative only"


def patch_bake(original, edited, coverage, source_alpha):
    """Roundtrip the accepted pixels without rerunning any candidate."""
    x, y = np.nonzero(coverage > 0)[::-1]
    l, t, r, b = x.min(), y.min(), x.max()+1, y.max()+1
    packet = BytesIO()
    np.savez_compressed(packet, bounds=[l, t, r, b], accepted=edited[t:b, l:r],
                        coverage=coverage[t:b, l:r])
    packet.seek(0)
    replay, alpha = original.copy(), source_alpha.copy()
    with np.load(packet, allow_pickle=False) as saved:
        l, t, r, b = saved["bounds"]
        # A 127-pixel tile grid deliberately crosses accepted-patch edges.
        for ty in range((t//127)*127, b, 127):
            for tx in range((l//127)*127, r, 127):
                x0, y0, x1, y1 = max(l, tx), max(t, ty), min(r, tx+127), min(b, ty+127)
                s = np.s_[y0-t:y1-t, x0-l:x1-l]
                np.copyto(replay[y0:y1, x0:x1], saved["accepted"][s],
                          where=saved["coverage"][s][..., None] > 0)
    return replay, alpha


def fixture(row, scratch, output, manifest):
    ident = row["id"]
    source = row.get("source_id", ident)
    with np.load(scratch / f"{source}.npz") as data:
        image, source_alpha = data["roi"], data["alpha"]
        source_box, source_hw = data["box"].tolist(), data["full_shape"].tolist()
    path = output / "masks" / f"{ident}.png"
    if digest_file(path) != manifest[ident]["mask_sha256"]:
        raise ValueError(f"coverage changed after mask lock: {ident}")
    with Image.open(path) as mask:
        a = np.asarray(mask).astype("float32") / 255
    truth = None
    if row.get("inject"):
        truth = image.copy()
        h, w = a.shape
        for control in row["inject"]:
            x, y = control["x"], control["y"]
            radius, style = control["radius"], control["kind"]
            yy, xx = np.ogrid[:h, :w]
            d = np.hypot(xx-x, yy-y)
            if style == "dust":
                image *= (1 - .55*np.exp(-d*d/10)*(d <= radius))[..., None].astype("float32")
            elif style == "ink":
                image[d <= radius] *= np.float32(.32)
            elif style == "light":
                rgb = np.array([[[3.0, 2.8, 2.1]]], dtype="float32")
                image[d <= radius] = linear_srgb_to_acescg(rgb)[0, 0]
            else:
                raise ValueError(style)
    return image, source_alpha, a, truth, source_box, source_hw


def view_bounds(a):
    yy, xx = np.nonzero(a > 0)
    h, w = a.shape
    l, t = max(0, int(xx.min())-50), max(0, int(yy.min())-50)
    r, b = min(w, int(xx.max())+51), min(h, int(yy.max())+51)
    return l, t, r, b


def save_views(variant, row, a, source_box, source_hw, scratch, base_scratch, root):
    source = row.get("source_id", row["id"])
    gain = row.get("gain", 1)
    for mode in ("sdr", "shoulder"):
        for ev in (-2, 0, 2):
            l, t, r, b = view_bounds(a)
            render(variant[t:b, l:r], gain=gain, ev=ev, mode=mode).save(
                scratch / f"native-{mode}-{ev:+}.jpg", quality=95, subsampling=0)
    tile = render(variant, gain=gain)
    tile.thumbnail((400, 400), Image.Resampling.LANCZOS)
    tile.save(scratch / "region.jpg", quality=94)
    with Image.open(base_scratch / f"{source}-full.jpg") as f:
        whole = f.copy()
    h, w = source_hw
    x, y, r, b = source_box
    fw, fh = whole.size
    box = [round(x*fw/w), round(y*fh/h), round(r*fw/w), round(b*fh/h)]
    size = (box[2]-box[0], box[3]-box[1])
    # Match the fit image's base exposure. Overlay only at accepted coverage.
    fit = render(variant).resize(size, Image.Resampling.LANCZOS)
    opacity = Image.fromarray((a > 0).astype("uint8")*255).resize(size, Image.Resampling.BOX)
    whole.paste(fit, box[:2], opacity)
    whole.save(scratch / "fit.jpg", quality=92)


def run(args):
    manifest_path = args.output / "masks/locked.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    plan = json.loads(args.cases.read_text(encoding="utf-8"))
    vi = args.scratch / "renders"
    args.output.mkdir(parents=True, exist_ok=True)
    report = {"machine": "Windows Ryzen 5 7600 / 63 GB RAM" if platform.system() == "Windows"
              else platform.platform(), "qualifier": QUALIFIER, "ort_threads": args.threads,
              "case_file_sha256": digest_file(args.cases), "locked_masks_sha256": digest_file(manifest_path),
              "cv2_version": cv2.__version__, "records": []}
    cv2.setNumThreads(1)
    rows = [row for row in plan["cases"] if (row["id"] in args.case if args.case
                                            else not row.get("post_inspection"))]
    for method in args.method or METHODS:
        session = None
        if method == "lama":
            with measure() as stats:
                session = lama_session(args.models / "removal-infill", args.threads)
            report["lama_load_and_verify"] = stats
        for row in rows:
            ident = row["id"]
            image, source_alpha, a, truth, box, form = fixture(row, args.scratch, args.output, manifest)
            scale = a.shape[1] / 512
            delta = tuple(round(v * scale) for v in row["donor"])
            retry = getattr(args, "retry", None)
            if retry:
                if ident not in retry:
                    continue
                delta = tuple(retry[ident])
            row_out = {"case": ident, "method": method, "source_box": box, "native_shape": list(a.shape),
                       "model_edge": 512 if method == "lama" else None,
                       "mask_pixels": int((a>0).sum()), "donor_offset_native": list(delta)}
            if retry:
                row_out["retry"] = "clean donor geometry and boundary match, no footprint change"
            try:
                with measure() as timing:
                    result, extra = compare(method, image, a, delta, row.get("gain", 1),
                                            session, row["mask"]["kind"] == "saved-spot")
                omission = a == 0
                if not exact(image[omission], result[omission]):
                    raise AssertionError("outside accepted coverage changed bits")
                replay, replay_alpha = patch_bake(image, result, a, source_alpha)
                if not exact(replay, result) or not exact(replay_alpha, source_alpha):
                    raise AssertionError("lossless tiled replay or alpha mismatch")
                row_out.update(result="ok", external_rgb_bit_exact=True, alpha_bit_exact=True,
                               tiled_replay_bit_exact=True, **extra)
                if truth is not None and all(i["kind"] != "light" for i in row["inject"]):
                    truth_area = a > 0
                    rmse = lambda p: np.mean((p[truth_area]-truth[truth_area])**2)**.5
                    row_out["truth_roi_rmse"] = {"before": float(rmse(image)), "after": float(rmse(result))}
                if not args.no_images:
                    folder = vi / ident / method
                    folder.mkdir(parents=True, exist_ok=True)
                    save_views(result, row, a, box, form, folder, args.scratch, args.output)
            except (Refusal, ValueError) as exc:
                # Report genuine refusals separately from hard identity assertion failures.
                row_out.update(result="refused" if isinstance(exc, Refusal) else "failed",
                               reason=str(exc))
            row_out.update(timing)
            report["records"].append(row_out)
            print(json.dumps(row_out), flush=True)
            orig = vi / ident / "before"
            if not args.no_images and not orig.exists():
                orig.mkdir(parents=True)
                save_views(image, row, a, box, form, orig, args.scratch, args.output)
                if truth is not None and all(i["kind"] != "light" for i in row["inject"]):
                    clean = vi / ident / "truth"
                    clean.mkdir(parents=True, exist_ok=True)
                    save_views(truth, row, a, box, form, clean, args.scratch, args.output)
        del session
    (args.output / args.results_name).write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, default=HERE / "cases.json")
    parser.add_argument("--scratch", type=Path, default=OUTPUT / "_scratch")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--models", type=Path, default=MODELS)
    parser.add_argument("--case", action="append")
    parser.add_argument("--method", choices=METHODS, action="append")
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--no-images", action="store_true")
    parser.add_argument("--results-name", default="timings.json")
    run(parser.parse_args())
