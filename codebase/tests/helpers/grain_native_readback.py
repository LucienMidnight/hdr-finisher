"""Finish every native GPU pixel and an independent CPU render with the same HDR grade."""
from contextlib import contextmanager
import gc
import json
import os
from pathlib import Path
import sys
import threading
import time
from unittest.mock import patch

import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from hdr_finisher import app_memory, exporters
import colour
from hdr_finisher.color import acescg_to_linear_bt2020
from hdr_finisher.color_context import scene_linear_to_nits
from hdr_finisher.delivery_colour import DeliveryColourDifference
from hdr_finisher.delivery_frames import DeliveryFrame
from hdr_finisher.hdr_ceiling import channel_nits
from hdr_finisher.models import DenoiseDocumentSettings, ExportSettings, PreviewKind
from hdr_finisher.resource_preflight import detect_memory_resources
from hdr_finisher.sessions import SessionStore


@contextmanager
def observe(root):
    samples = []
    stop = threading.Event()

    def watch():
        while not stop.is_set():
            start = time.monotonic()
            resources = detect_memory_resources()
            total = sum(row["chargedBytes"] for row in app_memory.process_tree(os.getpid()))
            samples.append([start, total, resources.available_ram_bytes, resources.mac_pressure_level])
            stop.wait(max(0, .25 - (time.monotonic() - start)))

    thread = threading.Thread(target=watch)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join()
        (root / "reference-memory.json").write_text(json.dumps(samples))
    assert samples and time.monotonic() - samples[-1][0] < 2
    assert all(b[0] - a[0] < 2 for a, b in zip(samples, samples[1:]))
    assert all(0 < s[1] <= app_memory.CEILING and s[2] >= 2_000_000_000 for s in samples)


def assemble(scratch, report):
    height, width = report["height"], report["width"]
    assert (height, width) == (5784, 8660)
    frame = DeliveryFrame(scratch / "gpu.rgb", (height, width, 3))
    x = y = 0
    with (scratch / "native.rgba").open("rb") as stream, frame.map("w+") as dst:
        for chunk in report["chunks"]:
            w, h, stride = chunk["width"], chunk["height"], chunk["stride"]
            assert (chunk["x"], chunk["y"]) == (x, y)
            assert (w, h) == (min(width - x, 4096), min(height - y, 512))
            assert stride == (w * 8 + 255) // 256 * 256
            rgba = np.fromfile(stream, "<f2", h * stride // 2).reshape(h, stride // 8, 4)[:, :w]
            assert np.all(rgba[..., 3] == 1) and np.isfinite(rgba).all()
            dst[y:y+h, x:x+w] = rgba[..., :3]
            x += w
            if x == width:
                y += h
                x = 0
        assert (x, y) == (0, height) and stream.tell() == report["size"] and not stream.read(1)
    return frame


def compare_bands(first, second):
    # Same conversion as compare_finished_pixels. Keep the entire upper 0.1%
    # and both interpolation neighbours, without a full-size percentile copy.
    assert first.shape == second.shape and first.shape[-1] == 3
    count = first.shape[0] * first.shape[1]
    index = (count - 1) * (99.9 / 100)
    keep = count - int(index)
    tail = np.empty(0, dtype=np.float64)
    total, seen = 0., 0
    peaks = [0., 0.]
    for pair in zip(first.bands(32), second.bands(32), strict=True):
        converted = []
        for i, rgb in enumerate(pair):
            assert np.isfinite(rgb).all()
            peaks[i] = max(peaks[i], float(channel_nits(rgb).max()))
            nits = scene_linear_to_nits(acescg_to_linear_bt2020(rgb), 203)
            converted.append(colour.RGB_to_ICtCp(np.maximum(nits, 0), method="ITU-R BT.2100-2 PQ"))
        delta = colour.difference.delta_E_ITP(*converted).ravel()
        assert np.isfinite(delta).all()
        total += float(delta.sum(dtype=np.float64))
        seen += delta.size
        tail = np.concatenate((tail, delta))
        if tail.size > keep:
            tail.partition(tail.size - keep)
            tail = tail[-keep:].copy()
    assert seen == count
    tail.sort()
    p999 = np.quantile(tail[:2], index - int(index))
    return peaks, DeliveryColourDifference("Delta E ITP", total / count, float(p999))


def compare(scratch, source):
    root = scratch.parent
    report = json.loads((root / "gpu.json").read_text())
    start = time.monotonic()
    native = assemble(scratch, report)
    assembly = time.monotonic() - start
    print("Full coverage, finite RGB, opaque. Assembly seconds", assembly)
    store = SessionStore(grade_import_parallel=True, file_back_sources=True)
    session = store.prepare_session(source, eager_peak_candidates=False)
    session.denoise = DenoiseDocumentSettings(enabled=True)
    assert session.denoise.controls.model_dump(mode="json") == report["controls"]
    hdr = session.adjustments.hdr
    hdr.exposure = .25
    hdr.highlight_section_enabled = True
    hdr.highlight_compression_target_nits = 1000
    for key in ("exposure", "highlight_section_enabled", "highlight_compression_target_nits"):
        assert report["settings"][key] == getattr(hdr, key)
    assert session.hdr_reference_white_nits == 203

    def finish(label):
        folder = scratch / label
        folder.mkdir()
        settings = ExportSettings(format="jpegxl_hdr", jpegxl_precision="uint16", quality=100,
            metadata_policy="none", dithering="off", guarantee_hdr_peak=True,
            output_finishing=dict(resize_mode="original", sharpening="off"))
        adjusted = exporters._finishing_adjustments_for_export(session)
        frame, = exporters._render_delivery_files(session, settings, adjusted, folder, lanes=(PreviewKind.HDR,))
        assert frame.shape == native.shape and settings._last_cpu_strips
        return frame

    try:
        # Only the denoised input changes. Both paths run the ordinary bounded
        # grade, highlight compression and finishing before any codec rounding.
        with native.map("r") as pixels, patch.object(exporters, "_resolve_export_denoise", return_value=pixels) as use:
            candidate = finish("candidate")
            use.assert_called_once()
        print("GPU source finished. Starting native CPU reference")
        reference = finish("reference")
    finally:
        store.clear()
    del session, use
    gc.collect()
    print("Comparing all finished HDR pixels")
    peaks, difference = compare_bands(candidate, reference)
    result = dict(assembly_s=assembly, pixels=native.shape[0]*native.shape[1], peaks=peaks,
                  metric=difference.metric, mean=difference.mean, p999=difference.p999)
    (root / "comparison.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
    assert all(0 < peak <= 1000 for peak in peaks)
    assert difference.passed and difference.mean <= .5 and difference.p999 <= 3


if __name__ == "__main__":
    scratch, source = map(Path, sys.argv[1:])
    with observe(scratch.parent):
        compare(scratch, source)
    print("PASS full native readback, HDR colour, peak and memory")
