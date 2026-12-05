"""Read the retained JSON receipts and verify the current review PNGs."""
import json

from PIL import Image
from protection import BASE, BEFORE, LEVELS
from study import CASES, OUT, PORTRAITS, PRIMARY, inputs


def read(name):
    return json.loads((OUT / "receipts" / name).read_bytes())


def fmt(x):
    return f'{x["mean"]:.2f}/{x["p95"]:.2f}'


def main():
    print("Photo | fine/broad backdrop (Current, old Rung 3, Levels 1-3)")
    skin = []
    for name in PORTRAITS:
        data = read(f"dedicated-{name}.json")
        earlier = (OUT if name == PRIMARY else inputs.OUT) / "receipts" / f"{name}.json"
        if name == PRIMARY and not earlier.is_file():
            earlier = OUT / "round3-trial" / "receipts" / f"{name}.json"
        early = json.loads(earlier.read_bytes())
        controls = data["backdrop"]
        rung3 = early["backdrop"][BEFORE if name == PRIMARY else "Rung 3"]
        print(name, *[f'{v["fine_lab_rms"]:.3f}/{v["broad_lab_rms"]:.3f}'
                      for v in (controls[BASE], rung3, *(controls[l] for l in LEVELS))])
        skin.append((name, data["skin"]))
    print("\nSkin | dE2000 mean/p95 | abs(dC) mean/p95 | broad dE2000 mean/p95 | broad signed dC mean")
    for n, data in skin:
        print(n, *[f'{fmt(s["delta_e2000"])} {fmt(s["delta_c_abs"])} '
                    f'{fmt(s["broad_delta_e2000"])} {s["broad_delta_c_signed_mean"]:+.2f}'
                    for s in data.values()], sep=" | ")
    print("\nDetails | minimum strongest-luma edge retention across pinned crops")
    for name in CASES:
        data = read(f"dedicated-{name}.json")
        print(name, *[f'{min(v["strong_luma_edge_retention"] for v in arm.values()):.5f}'
                      for arm in data["detail"].values()])
    supplemental = ("07-skin-protection", "09-round3-primary-comparison")
    kept = tuple(s for s in supplemental if (OUT / f"{s}.png").is_file())
    for name in (*PORTRAITS, f"{PRIMARY}-luminance-off", "08-lettering-check", *kept):
        with Image.open(OUT / f"{name}.png") as im:
            print(name, im.size, "sRGB tag", bool(im.info.get("icc_profile")))
            if name.startswith(PRIMARY) and not im.info.get("affinity_framing"):
                raise AssertionError(f"{name} is missing the Affinity framing")
            if not im.info.get("icc_profile"):
                raise AssertionError(f"{name} is missing a colour profile")
            im.verify()


if __name__ == "__main__":
    main()
