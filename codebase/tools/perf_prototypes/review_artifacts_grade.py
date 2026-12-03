"""Offline adapter at the production CPU delivery's geometry-fixed source seam."""
from contextlib import ExitStack, contextmanager
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from hdr_finisher.cpu_strips import finish_output_highlights, render_staged_grade
from hdr_finisher.delivery_frames import DeliveryFrame
from hdr_finisher.export_timing import export_clock
from hdr_finisher.exporters import (
    _StagedDelivery, _render_mapped, denoise_settings_for_export, share_delivery_grain,
)
from hdr_finisher.models import DenoiseDocumentSettings, PreviewKind, RawImportSettings
from hdr_finisher.preview import encode_processed_rgba8
from hdr_finisher.projects import open_document, validate_saved_document
from hdr_finisher.sessions import SessionStore
from tools.lib.test_photos import photo_root

KIND = PreviewKind.HDR
SIDE_NAMES = {"P7310446.ORF", "DSC00786.ARW", "_DSC7970.ARW", "DSC05622.ARW"}


@contextmanager
def open_photo(path, expected_hash, sidecars, scratch):
    from hdr_finisher import config

    if path.resolve().parent != photo_root().resolve():
        raise ValueError(f"Source must be in the curated RAW folder: {path.name}")
    store = SessionStore(file_back_sources=True)
    original_profile = config.APP_DATA_DIR
    config.APP_DATA_DIR = scratch / "profile"
    sidepath = side_bytes = None
    try:
        if path.name in SIDE_NAMES:
            sidepath = sidecars / (path.name + ".hdrf")
            side_bytes = sidepath.read_bytes()
            side = json.loads(side_bytes)
            if side["format"] != "HDR Finisher Photo" or side["contains_source_pixels"]:
                raise ValueError(f"Expected a metadata-only Photo sidecar: {sidepath.name}")
            payload = side["grade"]
            if payload["source"]["fingerprint_sha256"] != expected_hash:
                raise ValueError(f"Sidecar does not describe the curated RAW: {path.name}")
            document = validate_saved_document(payload)
            session = open_document(store, document, source_path=path)
            if session.grade_notice is not None:
                raise ValueError(f"Saved grade did not open without fallback: {path.name}, {session.grade_notice}")
        else:
            raw = RawImportSettings.model_validate({"lens": {"mode": "off"}, "pixel_cleanup": {
                "even_out_specks": True, "speck_threshold": 2.5, "remove_hot_pixels": False}})
            session = store.prepare_session(path, raw_import_settings=raw, eager_peak_candidates=False)
            session.denoise = DenoiseDocumentSettings.model_validate({"hdr": {
                "enabled": True, "controls": {"splotch_size": "large"}}})
            session.adjustments.hdr.highlight_section_enabled = False
        if session.source_fingerprint_sha256 != expected_hash:
            raise ValueError(f"Curated RAW hash does not match the manifest: {path.name}")
        yield session, dict(saved=sidepath is not None, sha256=expected_hash,
                            sidecar_sha256=sha256(side_bytes).hexdigest() if sidepath else None)
    finally:
        store.clear(drain_recovery=False)
        config.APP_DATA_DIR = original_profile
        if side_bytes is not None and sidepath.read_bytes() != side_bytes:
            raise AssertionError(f"Metadata sidecar changed: {sidepath.name}")


def display(rgb):
    h, w = rgb.shape[:2]
    return np.frombuffer(encode_processed_rgba8(rgb, KIND), np.uint8).reshape(h, w, 4)[..., :3]


class Grade:
    def __init__(self, session, directory):
        self.job = _StagedDelivery(session, directory, share_hdr=False)
        self.adjustments, self.context = session.adjustments, session.color_context
        self.directory = directory

        lane = denoise_settings_for_export(session, KIND)
        if lane is None or lane.controls.method != "clean_grain":
            raise ValueError("This lab needs an active native Clean Grain baseline")
        if session.framing.enabled:
            raise ValueError("A framed sidecar requires a composed-frame crop mapping")

        with ExitStack() as source_maps:
            def render_grain(render):
                frame = _render_mapped(directory / "native-clean-grain.rgb", render)
                if not isinstance(frame, DeliveryFrame):
                    return frame
                # Hand the production seam its native Clean Grain plane
                # without keeping a second full-frame allocation alive.
                mapped = source_maps.enter_context(frame.map("r"))
                self.job.mapped_frames[id(mapped)] = frame
                return mapped

            with share_delivery_grain(session, self.adjustments, render_grain=render_grain):
                self.source, self.reference, self.locals, self.masks = self.job._sources(KIND, self.adjustments)
        self.job.mapped_frames.clear()

    @contextmanager
    def render(self, source=None, *, production=False):
        # The production export context enables bounded Film Grain row workers
        # inside this one render. Do not run photos or candidates concurrently.
        with export_clock(), TemporaryDirectory(prefix="stages-", dir=self.directory) as stages:
            stages = Path(stages)
            if production:
                if source is not None:
                    raise ValueError("The production reference must not have a candidate")
                def unexpected_denoise(_):
                    raise AssertionError("Production reference did not reuse the prepared Clean Grain frame")

                with share_delivery_grain(self.job.session, self.adjustments, render_grain=unexpected_denoise):
                    frame = self.job.grade(KIND, self.adjustments, self.context, stages)
            else:
                frame = render_staged_grade(source or self.source, self.reference, self.adjustments,
                    KIND, stages, local_adjustments=self.locals, compiled_masks=self.masks,
                    color_context=self.context)
            with frame.map("r+") as result:
                finish_output_highlights(result, self.adjustments, KIND, self.context)
                yield result
