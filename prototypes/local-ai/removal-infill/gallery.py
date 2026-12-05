"""Build labeled review sheets and separately blinded A/B images."""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from source import HERE, OUTPUT

NAMES = {"before": "Before", "truth": "Clean reference", "clone": "Native Clone",
         "heal": "Native Heal", "inpaint": "Native Inpaint", "telea": "OpenCV Telea",
         "ns": "OpenCV NS", "lama": "Big LaMa"}


def panel(cards, title, note, path, size=(335, 320), cols=3, native=False):
    w, h = size
    board = Image.new("RGB", (cols*(w+12)+12, 62+((len(cards)+cols-1)//cols)*(h+34)), "#181b1e")
    draw = ImageDraw.Draw(board)
    draw.text((12, 8), title, fill="white", font=ImageFont.load_default(size=15))
    draw.text((12, 29), note, fill="#c7ccd0", font=ImageFont.load_default(size=12))
    for i,(label, file) in enumerate(cards):
        x = 12 + i % cols * (w+12)
        y = 52 + i // cols * (h+34)
        draw.text((x,y), label, fill="white")
        with Image.open(file) as f:
            picture = f.copy()
        if native:
            l,t = max(0,(picture.width-w)//2),max(0,(picture.height-h)//2)
            picture = picture.crop((l,t,min(l+w,picture.width),min(t+h,picture.height)))
        else:
            picture.thumbnail(size, Image.Resampling.LANCZOS)
        board.paste(picture, (x+(w-picture.width)//2,y+18+(h-picture.height)//2))
    board.save(path, quality=93, subsampling=0, optimize=True)


def export(args):
    plan = json.loads(args.cases.read_text(encoding="utf-8"))["cases"]
    data = json.loads((args.output/"timings.json").read_text(encoding="utf-8"))
    results = {(r["case"],r["method"]):r for r in data["records"]}
    verdicts = json.loads(args.verdicts.read_text(encoding="utf-8")) if args.verdicts else {}
    if verdicts:
        labelled, native, exposures, ab = [args.output/n for n in ["labelled","native","exposure","AB"]]
    else:
        labelled = native = exposures = ab = args.scratch/"inspect"
    for p in (labelled,native,exposures,ab):
        p.mkdir(parents=True, exist_ok=True)
    key = []
    for row in plan:
        name = row["id"]
        if not any(k[0] == name for k in results):
            continue
        root = args.scratch/"renders"/name
        variants = [m for m in NAMES if (root/m/"region.jpg").exists()]
        errors = [f"{NAMES[m]} {r['result']}" for (n,m),r in results.items()
                  if n == name and r["result"] != "ok"]
        cards = lambda ms, f: [(NAMES[m],root/m/f) for m in ms]
        note = "0 EV, padded region" + (" | " + ", ".join(errors) if errors else "")
        panel(cards(variants,"region.jpg"), name.upper() + " | " + row["label"], note, labelled/f"{name}.jpg")
        if not verdicts:
            panel(cards(variants,"native-sdr-+2.jpg"), name.upper(), "Native 1:1 centre at +2 EV",
                  labelled/f"{name}-detail.jpg", native=True)
            continue
        best = verdicts[name]["best"]
        ms = ["before", best] + (["lama"] if "lama" in variants and best != "lama" else [])
        panel(cards(ms,"fit.jpg"), name.upper(), "Whole photo at fit size",
              labelled/f"{name}-fit.jpg", cols=len(ms))
        panel(cards(ms,"native-sdr-+0.jpg"), name.upper(), "Native 1:1, centred for large targets",
              native/f"{name}-100pct.jpg", cols=len(ms), native=True)
        for mode, label in [("sdr","sRGB"),("shoulder","highlight shoulder view, not HDR output")]:
            frames = [(f"{NAMES[m]}  {ev:+} EV",root/m/f"native-{mode}-{ev:+}.jpg")
                      for m in ms for ev in (-2,0,2)]
            panel(frames, name.upper(), f"Native 1:1 at -2, 0, +2 EV | {label}",
                  exposures/f"{name}-{mode}.jpg", native=True, size=(330,275))
        if "lama" in variants and best != "lama":
            blind = [best,"lama"]
            if hashlib.sha256(name.encode()).digest()[0]&1:
                blind.reverse()
            panel([(c,root/m/"region.jpg") for c,m in zip("AB",blind)],
                  name.upper(), "Choose A, B or neither. Note any remaining object, seam, or broken structure.",
                  ab/f"{name}-AB.jpg", size=(400,400), cols=2)
            frames = [(f"{c}   {ev:+} EV",root/m/f"native-sdr-{ev:+}.jpg")
                      for c,m in zip("AB",blind) for ev in (-2,0,2)]
            panel(frames, name.upper(), "Blind comparison. Centre detail at native 1:1.",
                  ab/f"{name}-AB-exposure.jpg", native=True, size=(330,275))
            key.append(f"{name} | A = {NAMES[blind[0]]} | B = {NAMES[blind[1]]}")
    if verdicts:
        (args.output/"AB-key.txt").write_text("Open only after scoring the A/B files.\n\n" + "\n".join(key)+"\n",
                                              encoding="utf-8")
        (ab/"Scoring.txt").write_text(
            "Choose A, B or neither. Check fit and exposure views. The primary cases are insect, temple,\n"
            "zebra and buoy. A refusal or tie does not count as a win. Check for broken lines, duplicates,\n"
            "leftover shadows, texture loss and visible patch boundaries. Look at the key after scoring.\n",
            encoding="utf-8")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cases", type=Path, default=HERE/"cases.json")
    cli.add_argument("--scratch", type=Path, default=OUTPUT/"_scratch")
    cli.add_argument("--output", type=Path, default=OUTPUT)
    cli.add_argument("--verdicts", type=Path)
    export(cli.parse_args())
