"""Six cold workers, one real test queue. No shipping hooks or saved edits."""
from contextlib import ExitStack
from pathlib import Path
from time import sleep, time

from grain_batch import SHAPES, inspect, load, observe_workers, save, serve, tile_count

ORDER = ("DSC00636.ARW", "IMG_7723.CR3", "P1010004.ORF") * 2
# Full-frame and file hashes and every brightness plane from the independent
# Canon batch-survey-4rzcEk and Olympus after b32d137a (December 21). The Sony
# goes through the original Proof and map guards in grain_batch.inspect.
REFERENCES = {
    "IMG_7723.CR3": (
        "14dfe808eac597a2915f7ab03e6f0486a3e9150c5186da54420358942661371b",
        "d4a77549a729af6e3fff9eb76cc122e994049ff588d4f07891a5b0165a0695b8",
        ["e0416dd7451a9d551af56e1cedb64b44743e8f7e732f30803fa20db002c6bd31"]),
    "P1010004.ORF": (
        "9fbaf711c8c8aa8e955cbac67ab970b087b3fdcdd13144d9f10a080f73d27d9c",
        "e543aa11655705e2ed694aa6879ade096769ca0a07254c13f21ce2ac355f3516",
        ["96be6a3c1095d6d24494916530497a8d7d4ac79893f3e494f13d9b53c8741c46",
         "07a33936f22f04ce60a71890d3a5603f86a96a68d1da25e937acdb90f5d749a3"]),
}


def verify(root, photos, start, job, progress, *, production=False):
    assert job["state"] == "finished" and job["completed"] == job["total"] == len(ORDER), job
    assert job["progress"] == 1 and job["estimated_seconds"] == 0
    assert len(list(root.glob("*.jxl"))) == 6 and not list(root.glob(".hdr-export-*"))
    assert all(a[1] <= b[1] for a, b in zip(progress, progress[1:]))
    if production:
        turns = load(root / "admissions.json")
        assert len(turns) == len(set(turns)) == len(ORDER)
    previous, results = 0., []
    for i, (name, key, row) in enumerate(zip(ORDER, photos, job["results"], strict=True), 1):
        folder = root / str(i)
        assert row["outcome"] == "exported" and row["photo"] == key, row
        path = Path(row["output_path"])
        assert path.parent.samefile(root) and path.name == f"{i}_{Path(name).stem}.jxl"
        shape = SHAPES[name]
        if production:
            assert load(folder / "turns.json") == [turns[i-1]]
            renderer = load(folder / "renderer.json")
            assert renderer["tiled"] and renderer["renderer"] == row["renderer"] == "gpu+cpu"
            assert not renderer.get("fallback_reason")
            assert not (folder / "request.json").exists()
        inspect(folder, "production" if production else "gpu-sample", path,
                row["renderer"], row.get("fallback_reason"), shape)
        record = load(folder / "delivery.json")
        maps = [record["prediction"]["sha256"]] if record["prediction"] else []
        maps += [load(folder / f"decode-{n+1}.json")["sha256"] for n in range(len(record["decoded"]))]
        if name in REFERENCES:
            assert (record["finished"], record["sha256"], maps) == REFERENCES[name]
        if i > 3:
            assert results[i-4]["sha256"] == record["sha256"]
        stamp = load(folder / "published.json") - start
        assert stamp > previous and all(t >= stamp for t, _, count, *_ in progress if count >= i)
        ticks = load(folder / "section-ticks.json")
        assert len(ticks) == tile_count(shape, 4096) and ticks[-1][1] == shape[0] * shape[1]
        first, last = ticks[0][0] - start, ticks[-1][0] - start
        changes = [b[0] for a, b in zip(progress, progress[1:]) if first < b[0] < last and b[1] > a[1]]
        gap = max(b-a for a, b in zip([first, *changes], [*changes, last]))
        assert changes and gap <= 2, gap
        results.append(dict(name=name, publication_s=stamp, interval_s=stamp-previous, max_gap_s=gap,
                            sha256=record["sha256"], maps=maps, pid=load(folder / "pid.json")))
        previous = stamp
    save(root / "results.json", results)
    assert all(value < 1 or (count == 6 and elapsed >= previous) for elapsed, value, count, *_ in progress)
    # Compare equal halves of the ordered queue at the third publication.
    elapsed, _, _, eta, *_ = next(row for row in progress if row[2] == 3)
    assert eta and abs(eta - (previous-elapsed)) <= .25 * (previous-elapsed), (eta, previous-elapsed)


def run(root, preset, *, production=False):
    from hdr_finisher import batch_export
    from hdr_finisher.delivery import preferences
    assert batch_export.BatchExports._parallel() == 1 and not preferences()["effective_force_cpu"]
    preset.versions[0].pattern = "{sequence}_{filename}"
    # Distinct queue identities, identical read-only source paths on pass two.
    photos = {}
    for i, name in enumerate(ORDER, 1):
        (root / str(i)).mkdir()
        photo = load(root / name / "photo.json")
        assert Path(photo["source_path"]).name == name == photo["grade"]["source"]["filename"]
        key = f"{i}-{name}"
        photos[key] = dict(photo, path=key, name=name)
    queue = batch_export.BatchExports(photos.__getitem__, record_path=root / "records.json")
    progress = []
    with observe_workers(root, "production-six" if production else "six"), ExitStack() as cleanup:
        cleanup.callback(queue.close)
        start = time()
        job = queue.start(list(photos), preset, str(root))
        served = finished = 0
        with ExitStack() as lease:
            while True:
                job = queue.status(job["id"])
                state = [job["progress"], job["completed"], job["estimated_seconds"], job["stage"],
                         job["photo_progress"], job["active_photo"]]
                if not progress or state != progress[-1][1:]:
                    progress.append([time()-start, *state])
                while finished < job["completed"]:
                    row = job["results"][finished]
                    if row["outcome"] != "exported":
                        queue.control(job["id"], "cancel")
                        break
                    finished += 1
                    save(root / str(finished) / "done.json", row)
                if job["state"] in {"cancelled", "failed", "finished"}:
                    break
                if served and (root / str(served) / "reply.json").exists():
                    lease.close()
                request = root / str(served+1) / "request.json"
                if not production and served < len(ORDER) and request.exists():
                    lease.enter_context(serve(request.parent, load(request), SHAPES[ORDER[served]]))
                    served += 1
                if (root / "stop").exists() or time()-start > 540:
                    queue.control(job["id"], "cancel")
                sleep(.025)
        save(root / "queue.json", dict(start=start, elapsed=time()-start, job=job, progress=progress))
    verify(root, photos, start, job, progress, production=production)
