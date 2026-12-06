"""Estimate individual CPU costs, separating duplicate prototype work."""

from statistics import median
from time import perf_counter
from unittest.mock import patch

from stack import GRAIN_AMOUNT, coarse, grain3, guided, split, step1


def measure(frame, rect, recipe):
    # Four paired stock-size core renders per photo. Use identical coordinates
    # for each arm. Large L1 halos are excluded here; Step 2 timed L1 on its
    # own, on 1280 px cores, to avoid that particular small-crop inflation.
    x, y, w, h = rect
    rects = [(x + dx*w, y + dy*h, w, h) for dy in range(2) for dx in range(2)]
    if any(x+w > frame.shape[1] or y+h > frame.shape[0] for x, y, w, h in rects):
        raise ValueError("Timing cores extend beyond the real photo")
    samples = {key: [] for key in ("stock", "guide", "safe", "grain", "l2_kernel",
                                    "safe_extra_lift")}
    stock_lift = split._lift
    safe_wavelet = coarse.wavelet

    def timings(key):
        l2_samples, lifted = [], []
        for tile in rects:
            if key == "stock":
                step1.render(frame, tile, recipe)
            elif key == "grain":
                x, y, w, h = tile
                grain3.apply(frame[y:y+h, x:x+w], frame, tile, recipe.model, 3, GRAIN_AMOUNT)
            elif key == "guide":
                guided(frame, tile, recipe, l2=0.)
            else:
                calls = []

                def lift(*args):
                    result, elapsed = step1.timed(stock_lift, *args)
                    calls.append(elapsed)
                    return result

                def wavelet(*args, **kwargs):
                    with patch.object(split, "_lift", lift):
                        return safe_wavelet(*args, **kwargs)

                with patch.object(coarse, "wavelet", wavelet):
                    guided(frame, tile, recipe, safe=True, timing=l2_samples)
                # Safe lifts (delta, stock) at half resolution and repeats
                # this at quarter resolution. The delta lift is the duplicate
                # pass a fused implementation could reuse, not a free saving
                # from this implementation.
                if len(calls) != 4:
                    raise AssertionError("Unexpected Safe chroma lift count")
                lifted.extend(calls[::2])
        return sum(l2_samples), sum(lifted)

    modes = ("stock", "guide", "safe", "grain")
    for i in range(6):
        for key in modes if i % 2 == 0 else modes[::-1]:
            start = perf_counter()
            l2, lifted = timings(key)
            total = perf_counter() - start
            if i:
                samples[key].append(total)
                if key == "safe":
                    samples["l2_kernel"].append(l2)
                    samples["safe_extra_lift"].append(lifted)
    values = {k: median(v) for k, v in samples.items()}
    paired = lambda a, b: median(x-y for x, y in zip(samples[a], samples[b], strict=True))
    guide_increment = paired("guide", "stock")
    safe_increment = paired("safe", "guide") - values["l2_kernel"]
    # Approximate only a fused path's non-duplicate work. Remaining larger
    # padding and extra gain recalculation inflate this estimate, while a
    # fused lift still has to carry the additional opponent values.
    estimate = {"guide_delta": guide_increment, "l2_kernel": values["l2_kernel"],
                "safe_prototype_delta": safe_increment, "safe_extra_lift": values["safe_extra_lift"],
                "safe_if_duplicate_lift_removed": safe_increment - values["safe_extra_lift"],
                "grain": values["grain"]}
    pixels = sum(w*h for _, _, w, h in rects)
    return {"machine": "MacBook Neo", "core_pixels": pixels, "samples_s": samples,
            "guide_inside_5pct": abs(guide_increment)/values["stock"] <= .05,
            "seconds_at_18mp": {k: v*18e6/pixels for k, v in estimate.items()},
            "seconds_at_42mp": {k: v*42e6/pixels for k, v in estimate.items()}}
