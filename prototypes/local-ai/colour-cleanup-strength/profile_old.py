"""Profile the unchanged round-two pass in two workers, including its write."""
from collections import defaultdict
from contextlib import ExitStack
from functools import wraps
from threading import Lock
from time import perf_counter
from unittest.mock import patch

from inputs import LOCKED, MACHINE, OUT, prepared, rd, scratch


def profile(frame, directory):
    times = defaultdict(float)
    lock = Lock()

    def timer(name):
        original = getattr(rd.ca, name)

        @wraps(original)
        def measured(*args, **kwargs):
            start = perf_counter()
            result = original(*args, **kwargs)
            elapsed = perf_counter() - start
            with lock:
                times[name] += elapsed
            return result

        return measured

    with ExitStack() as stack:
        for name in ("color_endpoint", "mottle_endpoint", "coordinates",
                     "coarse_band", "guided_b3", "invariants"):
            stack.enter_context(patch.object(rd.ca, name, timer(name)))
        result, stats = rd.ready_cleanup(directory / "old.rgb", frame, workers=2)
    return result, {**stats, "inclusive_summed_worker_seconds": dict(times)}


if __name__ == "__main__":
    rd.cv2.setNumThreads(1)
    with scratch() as directory, prepared(LOCKED[3], directory) as (parts, _, _, clean, _):
        _, old = profile(parts[0], directory)
        rd.log("42 MP original", old)
        rd.write_json(OUT / "initial-profile.json",
                      {"machine": MACHINE, "clean_seconds": clean, "original": old,
                       "peak_working_set_bytes": rd.seam.peak_rss()})
