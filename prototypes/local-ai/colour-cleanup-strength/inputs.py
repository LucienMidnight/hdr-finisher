"""Use the earlier locked inputs and the application's offline CPU renderer."""
from contextlib import contextmanager
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "film-grain-portraits"))
import run_portraits as rp
from lettering_detail import PHOTO as LETTERING, RECT as WHOLE_MARK

rd = rp.rd
OUT = rd.CODE / "output/local-ai-review/colour-cleanup-strength"
MANIFEST = {row["name"]: row["sha256"] for row in rd.manifest_files()}
LOCKED = json.loads(rp.CASES.read_bytes())["photos"]
SIDE = "_DSC7970.ARW"
CANON = "IMG_0790.CR2"
MACHINE = "Windows PC, Ryzen 5 7600, offline CPU components run serially"


def regions(photo):
    if photo == SIDE:
        return rd.CASE["photos"][photo]["regions"]
    if photo == LETTERING:
        return {**rd.CASE["photos"][photo]["regions"], "Whole red T* mark": WHOLE_MARK}
    return photo["regions"]


@contextmanager
def prepared(photo, directory):
    locked = isinstance(photo, dict)
    entered = (rp.source_session(photo, directory) if locked else
               rd.session_for(photo, rd.CASE["photos"][photo], rd.photo_root(),
                              directory, MANIFEST[photo]))
    with entered as value:
        session, receipt = (value, None) if locked else value
        if locked:
            rp.validate_rects(photo, session.image.shape)
        state = rd.state_for(session.adjustments, False)
        job = rd._StagedDelivery(session, directory, share_hdr=False)
        start = perf_counter()
        parts = rp.prepare_clean(job, session, state, directory)
        clean = perf_counter() - start
        rd.log(photo if isinstance(photo, str) else photo["id"],
               "Clean Grain", parts[0].shape, f"{clean:.2f}s")
        yield parts, state, session.color_context, clean, receipt


@contextmanager
def scratch():
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="scratch-", dir=OUT) as temp:
        yield Path(temp)


def lock_hashes():
    return {p.parent.name: sha256(p.read_bytes()).hexdigest() for p in (rp.CASES, rd.CASE_PATH)}
