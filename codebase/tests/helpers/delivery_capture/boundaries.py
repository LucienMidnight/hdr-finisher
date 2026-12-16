"""Test-only hashes of the inputs and output of each independent gain-map build."""
from contextlib import closing
from contextvars import ContextVar
from functools import wraps
from hashlib import file_digest, sha256
import json
import os
from pathlib import Path

import numpy as np


def install(receipt_path):
    from hdr_finisher import exporters, gpu_delivery
    from hdr_finisher.delivery_frames import row_bands
    from hdr_finisher.diagnostics import current_action
    from hdr_finisher.hdr_ceiling import channel_nits

    current = ContextVar("gain_map_delivery_boundaries", default=None)

    if os.environ.get("HDR_FINISHER_TEST_CANON_BATCH") == "1":
        # The worker normally replaces PYTHONPATH. Carry only this test hook
        # into its isolated interpreter, just as in the grain batch experiment.
        from hdr_finisher import batch_export
        original = batch_export.subprocess

        class CanonWorker:
            def __getattr__(self, name):
                return getattr(original, name)

            def Popen(self, command, **options):
                assert command[1:3] == ["-m", "hdr_finisher.batch_export_worker"]
                env = options["env"]
                env["PYTHONPATH"] = str(Path(__file__).parent) + os.pathsep + env["PYTHONPATH"]
                env.pop("HDR_FINISHER_TEST_CANON_BATCH")
                return original.Popen(command, **options)

        batch_export.subprocess = CanonWorker()

    def file_hash(path):
        with Path(path).open("rb") as handle:
            return file_digest(handle, "sha256").hexdigest()

    def frame_hash(pixels, white=None):
        digest = sha256()
        peak = 0.0
        finite_peak = True
        with closing(row_bands(pixels, 128)) as bands:
            for band in bands:
                digest.update(memoryview(np.ascontiguousarray(band)).cast("B"))
                if white is not None:
                    with np.errstate(over="ignore", invalid="ignore"):
                        band_peak = float(channel_nits(band, white).max())
                    finite_peak &= bool(np.isfinite(band_peak))
                    peak = max(peak, band_peak)
        record = {"sha256": digest.hexdigest(), "shape": pixels.shape, "dtype": str(pixels.dtype)}
        if white is not None:
            record["peak_nits"] = peak if finite_peak else None
        return record

    execute = exporters._execute_export

    @wraps(execute)
    def trace_export(backend, session, settings, **kwargs):
        if settings.format not in {"avif_gain_map", "jpeg_ultrahdr"}:
            return execute(backend, session, settings, **kwargs)
        # The encoder gets a second staging filename. It does not reliably
        # identify Proof. The export session's owner is the original Grade.
        receipt = {
            "action": current_action(),
            "kind": "proof" if hasattr(session, "delivery_owner") else "export",
            "format": settings.format,
            "source": frame_hash(session.image),
            "gpu_jobs": [],
            "attempts": [],
        }
        if (reference := getattr(session, "sdr_reference_image", None)) is not None:
            receipt["sdr_reference"] = frame_hash(reference)
        token = current.set(receipt)
        try:
            result = execute(backend, session, settings, **kwargs)
            receipt.update(renderer=result.renderer, accepted=result.accepted,
                           fallback_reason=result.fallback_reason)
            if result.accepted:
                receipt["file_sha256"] = file_hash(result.output_path)
            with Path(receipt_path).open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(receipt, allow_nan=False) + "\n")
            return result
        finally:
            current.reset(token)

    atomic = gpu_delivery._atomic

    @wraps(atomic)
    def trace_spool(path, payload):
        receipt = current.get()
        if receipt is not None and path.name == "request.json":
            receipt["gpu_jobs"].append(payload["id"])
            # V1-015 control. The renderer, shared RGBA destinations, validation
            # and encoder stay identical. Only replace the two whole Blob posts.
            if os.environ.get("HDR_FINISHER_TEST_CANON_ROWS") == "1":
                if (list(payload["output"]) != [3464, 5202] or payload["streamed"]
                        or payload["row_upload"] or payload["socket_rows"]):
                    raise ValueError("Expected the full Canon whole-frame transfer")
                payload = dict(payload, row_upload=True, socket_rows=True)
                receipt["test_transfer"] = "socket_rows"
        return atomic(path, payload)

    def trace_writer(original):
        @wraps(original)
        def run(output, hdr, sdr, settings, reference_white_nits=203, **kwargs):
            if (receipt := current.get()) is not None:
                receipt["ceiling_nits"] = kwargs.get("ceiling_nits")
                receipt["encoding_allowance"] = kwargs.get("encoding_allowance", 0)
            return original(output, hdr, sdr, settings, reference_white_nits, **kwargs)
        return run

    def trace_attempt(original):
        @wraps(original)
        def run(output, hdr, sdr, settings, reference_white_nits=203, **kwargs):
            receipt = current.get()
            if receipt is not None:
                peak_white = reference_white_nits if receipt["ceiling_nits"] is not None else None
                attempt = {"hdr": frame_hash(hdr, peak_white), "sdr": frame_hash(sdr)}
                receipt["attempts"].append(attempt)
            result = original(output, hdr, sdr, settings, reference_white_nits, **kwargs)
            if receipt is not None:
                attempt["encoded_sha256"] = file_hash(output)
            return result
        return run

    def trace_staging(original, name):
        @wraps(original)
        def run(path, *args, **kwargs):
            result = original(path, *args, **kwargs)
            if (receipt := current.get()) is not None:
                receipt["attempts"][-1][name] = file_hash(path)
            return result
        return run

    stage_jpeg = exporters._stage_jpeg_gainmap_inputs

    @wraps(stage_jpeg)
    def trace_jpeg(*args, **kwargs):
        hdr_path, sdr_path, peak = stage_jpeg(*args, **kwargs)
        if (receipt := current.get()) is not None:
            receipt["attempts"][-1].update(hdr_f16=file_hash(hdr_path), sdr_jpeg=file_hash(sdr_path),
                                           jpeg_target_nits=peak)
        return hdr_path, sdr_path, peak

    def trace_ceiling(original):
        @wraps(original)
        def run(*args, **kwargs):
            result = original(*args, **kwargs)
            if (receipt := current.get()) is not None:
                attempt = receipt["attempts"][-1]
                attempt["decoded_peak_nits"] = result.peak if hasattr(result, "peak") else float(result.max())
            return result
        return run

    exporters._execute_export = trace_export
    gpu_delivery._atomic = trace_spool
    exporters.write_avif_gainmap_renditions = trace_writer(exporters.write_avif_gainmap_renditions)
    exporters.write_jpeg_gainmap_renditions = trace_writer(exporters.write_jpeg_gainmap_renditions)
    exporters._write_avif_gainmap_once = trace_attempt(exporters._write_avif_gainmap_once)
    exporters._write_jpeg_gainmap_once = trace_attempt(exporters._write_jpeg_gainmap_once)
    exporters._write_hdr_y4m = trace_staging(exporters._write_hdr_y4m, "hdr_y4m")
    exporters._write_sdr_y4m = trace_staging(exporters._write_sdr_y4m, "sdr_y4m")
    exporters._stage_jpeg_gainmap_inputs = trace_jpeg
    exporters.decoded_avif_ceiling = trace_ceiling(exporters.decoded_avif_ceiling)
    exporters.decoded_ultrahdr_ceiling = trace_ceiling(exporters.decoded_ultrahdr_ceiling)
