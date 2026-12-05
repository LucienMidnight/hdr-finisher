"""Locked inputs and CPU-only reuse of the round-three cleanup and review code."""
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parent / "colour-cleanup-strength"))
import cleanup as old
import inputs
import review as prior

rd, rp = inputs.rd, inputs.rp
np, cv2, ca = old.np, old.cv2, old.ca
OUT = inputs.OUT.with_name(HERE.name)
PRIMARY = "00-primary-dsc05622"
SIDE = "06-sony-side"
CASES = {PRIMARY: "DSC05622.ARW", **prior.CASES}
LETTERING = tuple(CASES)[-1]
PORTRAITS = tuple(name for name in CASES if name != LETTERING)
MACHINE = inputs.MACHINE

SKIN = dict(zip(PORTRAITS, ("Lit cheek",
    "Lit skin", "Lit skin", "Blue light on skin", "Lit skin", "Amber light on skin", "Lit cheek",
), strict=True))
# Locked from the Current Fit picture in the already published round-3 Sony
# sheet, before rendering any candidate in this study. About 47–52% of the
# frame width, 36–43% of its height, away from the silhouette and eye.
SONY_CHEEK = (3744, 1920, 4160, 2312)
# Primary windows come from Current in round one's 04-sony-close-sdr.jpg.
PRIMARY_REGIONS = {"Backdrop": (1120, 3504, 1584, 3896),
                   "Lit cheek": (4352, 2312, 4744, 2704),
                   "Lashes": (4370, 1350, 4820, 1760),
                   "Face and backdrop edge": (3832, 1696, 4320, 2152)}

def regions(name):
    if name == PRIMARY:
        return {**rd.CASE["photos"][CASES[name]]["regions"], **PRIMARY_REGIONS}
    rects = dict(inputs.regions(CASES[name]))
    if name == SIDE:
        rects[SKIN[name]] = SONY_CHEEK
    return rects


def backdrop(name):
    return "mottle" if name == SIDE else "Backdrop"


@contextmanager
def scratch():
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="scratch-", dir=OUT) as folder:
        yield Path(folder)


@contextmanager
def native():
    # Reuse the compiler wrapper without placing even a temporary build in
    # the round-three review folder.
    with patch.object(old.native, "scratch", scratch), old.native.enabled():
        yield


def case_locks():
    via = repr({name: regions(name)[SKIN[name]] for name in PORTRAITS})
    return inputs.lock_hashes() | {"skin_coordinates_sha256": sha256(via.encode("ascii")).hexdigest()}
