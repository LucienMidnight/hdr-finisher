from __future__ import annotations

from collections import OrderedDict
from concurrent.futures import Future, wait
from contextlib import ExitStack
from contextvars import Context
from dataclasses import InitVar, dataclass, field
import hashlib
import json
import logging
import os
from pathlib import Path
import shutil
import struct
from tempfile import TemporaryDirectory
from threading import Condition, Event, Lock, RLock, get_ident
import time
from typing import Any, Callable
import zlib
import weakref

import numpy as np

from .adjustments import apply_adjustments
from .color_context import DEFAULT_HDR_REFERENCE_WHITE_NITS, RenderColorContext
from .config import APP_DATA_DIR, proof_scratch_root
from .delivery_frames import DeliveryFrame, SOURCE_SPILL_BYTES
from .cpu_strips import (
    DEFAULT_STRIP_BUDGET_BYTES,
    StripCancelled,
    StripExecutionRefused,
    StripReport,
    render_in_strips,
    scan_sharpening_halo,
    strip_execution_refusals,
)
from .finishing import (
    _crop_bounds,
    _oriented_view,
    apply_geometry,
    apply_geometry_region,
    geometry_coordinate_map,
    geometry_output_dimensions,
    geometry_resample_stage,
)
from .local_adjustments import (
    ACESCG_LUMA,
    compile_geometry_fixed_mask,
    compile_geometry_fixed_mask_region,
    compile_geometry_fixed_mask_to_frame,
    mask_influence_opacity,
    sample_luminance_evs,
    spatial_mask_signature,
)
from .mask_work import (
    checkpoint as mask_checkpoint,
    cache_lock as mask_cache_lock,
    obsolete_checkpoint as mask_obsolete_checkpoint,
    phase as mask_phase,
    shared_work as mask_shared_work,
)
from .models import AdjustmentState, FilmLookAdjustments, GeometryAdjustments, LocalAdjustment, MaskExpression, MaskPoint, PreviewKind
from .preview import ResizeCancelled, downsample_image, downsample_image_window
from .preview_geometry import limit_geometry_overshoot


logger = logging.getLogger(__name__)


class StaleRender(RuntimeError):
    """Raised before expensive work when a newer render superseded this one."""


class MicroScopeSourceUnavailable(RuntimeError):
    """Raised when a scope cannot reuse a matching whole-picture Micro source."""


def adjustment_signature(adjustments: AdjustmentState) -> str:
    payload = adjustments.model_dump(mode="json")
    shared = payload.get("shared", {})
    for key in ("overlay_mode", "false_color_band_anchor", "false_color_ceiling_nits", "overlay_opacity", "overlay_threshold"):
        shared.pop(key, None)
    # The model is already validated. Revalidating this large nested payload on
    # every slider event adds pure scheduling latency and cannot normalize it
    # further; compact JSON preserves the model field order used by cache keys.
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def local_adjustment_signature(local_adjustments: list[LocalAdjustment] | None) -> str:
    if not local_adjustments:
        return "[]"
    return "[" + ",".join(item.model_dump_json() for item in local_adjustments) + "]"


def scope_region_view(
    image: np.ndarray,
    region: tuple[float, float, float, float] | None,
) -> np.ndarray:
    """Return a normalized post-geometry ROI without copying scope pixels."""
    if region is None:
        return image
    height, width = image.shape[:2]
    x, y, region_width, region_height = region
    x0 = min(width - 1, max(0, int(np.floor(x * width))))
    y0 = min(height - 1, max(0, int(np.floor(y * height))))
    x1 = min(width, max(x0 + 1, int(np.ceil((x + region_width) * width))))
    y1 = min(height, max(y0 + 1, int(np.ceil((y + region_height) * height))))
    return image[y0:y1, x0:x1]



class TileUnavailableError(RuntimeError):
    """Raised when a bounded tile cannot reproduce the whole-frame result."""


def _clamp_output_rect(rect: tuple[int, int, int, int], width: int, height: int) -> tuple[int, int, int, int]:
    left = min(max(int(rect[0]), 0), max(0, width - 1))
    top = min(max(int(rect[1]), 0), max(0, height - 1))
    right = min(max(int(rect[2]), left + 1), width)
    bottom = min(max(int(rect[3]), top + 1), height)
    return left, top, right, bottom


SOURCE_MIP_FORMAT_VERSION = 3
SOURCE_MIP_MAGIC = b"HDRMIP01"
_SOURCE_MIP_HEADER = struct.Struct("<8sIIIIIIQI")
_SOURCE_MIP_DTYPE_FLOAT32 = 1
from . import app_memory
DEFAULT_SOURCE_MIP_MEMORY_BYTES = app_memory.limit('working')
DEFAULT_SOURCE_MIP_DISK_BYTES = 1024 * 1024 * 1024


def downsample_target_dimensions(width: int, height: int, long_edge: int) -> tuple[int, int]:
    """The dimensions ``downsample_image`` would produce for this long edge."""
    long_side = max(int(width), int(height))
    if long_side <= int(long_edge):
        return int(width), int(height)
    scale = int(long_edge) / long_side
    return max(1, int(round(width * scale))), max(1, int(round(height * scale)))


@dataclass(frozen=True)
class SourceMipIdentity:
    """Everything a persisted source level depends on, and nothing else.

    The levels hold pre-adjustment canonical scene-linear pixels, so moving a
    slider, changing an overlay, or retargeting the presentation must never
    invalidate them (PRD 5.3). What does invalidate them is anything that
    changes the decoded pixels: the source content itself, the decoder, the
    color transform, the reference white used at decode, a user color
    interpretation override, the RAW recipe, and the orientation the loader
    normalized away. ``lane`` separates the HDR source from an authored SDR
    base decoded from the same file.
    """

    content_key: str
    byte_size: int
    width: int
    height: int
    decoder_version: str
    color_transform_version: str
    orientation: int = 1
    lane: str = "hdr"
    reference_white_nits: int = DEFAULT_HDR_REFERENCE_WHITE_NITS
    interpretation: str = ""
    format_version: int = SOURCE_MIP_FORMAT_VERSION

    def payload(self) -> dict[str, Any]:
        return {
            "content": self.content_key,
            "bytes": int(self.byte_size),
            "width": int(self.width),
            "height": int(self.height),
            "decoder": self.decoder_version,
            "color_transform": self.color_transform_version,
            "orientation": int(self.orientation),
            "lane": self.lane,
            "reference_white_nits": int(self.reference_white_nits),
            "interpretation": self.interpretation,
            "format": int(self.format_version),
        }

    def digest(self) -> str:
        serialized = json.dumps(self.payload(), sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(serialized).hexdigest()

    @property
    def native_long_edge(self) -> int:
        return max(int(self.width), int(self.height))


class SourceMipStore:
    """Persistent, byte-bounded multi-resolution source cache (PRD 5.3).

    Levels are keyed by a ``SourceMipIdentity`` digest and a long edge, and
    hold correctly filtered scene-linear data produced by the same
    ``downsample_image`` the session has always used, so a warm level is
    pixel-identical to a cold one. Memory and disk are separate byte-bounded
    LRUs; a level is built from the decoded source only on a miss, written to
    disk atomically (temp file plus replace), and a level that fails
    validation on read is discarded and rebuilt rather than served. Disk
    entries under stale format versions are removed when the store first
    runs, and interrupted temp files are swept.
    """

    def __init__(
        self,
        root: str | Path,
        *,
        memory_budget_bytes: int = DEFAULT_SOURCE_MIP_MEMORY_BYTES,
        disk_budget_bytes: int = DEFAULT_SOURCE_MIP_DISK_BYTES,
    ) -> None:
        self.root = Path(root)
        self.memory_budget_bytes = max(0, int(memory_budget_bytes))
        self.disk_budget_bytes = max(0, int(disk_budget_bytes))
        self._lock = RLock()
        self._memory: OrderedDict[tuple[str, int], np.ndarray] = OrderedDict()
        self._inflight: dict[tuple[str, int], Event] = {}
        self._build_progress: dict[tuple[str, int], tuple[int, int]] = {}
        self._memory_bytes = 0
        from . import app_memory
        self._ram_key='grade-mips-'+str(id(self))
        app_memory.register(self._ram_key,'working',self.trim_memory)
        self._cleanup_lock = Lock()
        self._cleaned = False
        self._last_failure: dict[str, str] | None = None
        self._logged_failures: set[str] = set()
        self._counters: dict[str, float] = {
            "memory_hits": 0,
            "disk_hits": 0,
            "cold_builds": 0,
            "native_passes": 0,
            "bytes_read": 0,
            "bytes_generated": 0,
            "build_ms_total": 0.0,
            "build_count": 0,
            "memory_evictions": 0,
            "disk_evictions": 0,
            "corrupt_discards": 0,
            "stale_removed": 0,
            "write_failures": 0,
            "disk_read_failures": 0,
            "disk_write_failures": 0,
            "disk_delete_failures": 0,
            "singleflight_waits": 0,
        }

    def peek_level(self, identity: SourceMipIdentity, edge: int) -> np.ndarray | None:
        with self._lock:
            return self._memory.get((identity.digest(), edge))

    def has_disk_level(self, identity: SourceMipIdentity, edge: int) -> bool:
        try:
            return self.disk_budget_bytes > 0 and self._level_path(identity, edge).is_file()
        except OSError:
            return False

    def level(
        self,
        identity: SourceMipIdentity,
        long_edge: int,
        image: np.ndarray,
        *,
        is_current: Callable[[], bool] | None = None,
        progress: Callable[[int, int], None] | None = None,
        persist: bool = True,
        bounded: bool = False,
        cached_only: bool = False,
    ) -> tuple[np.ndarray, str]:
        """Return the level for ``long_edge`` and how it was answered.

        States are ``native`` (no downscale was needed; the decoded image is
        returned unchanged), ``memory``, ``disk`` and ``built``. Building is
        single-flight per identity and level. A cancelled build raises
        ``StaleRender`` and never populates either cache.
        """
        edge = max(256, int(long_edge))
        if edge >= identity.native_long_edge:
            if is_current is not None and not is_current():
                raise StaleRender("A newer source replaced this mip request.")
            with self._lock:
                self._counters["native_passes"] += 1
            return image, "native"
        key = (identity.digest(), edge)
        while True:
            with self._lock:
                cached = self._memory.get(key)
                if cached is not None:
                    if is_current is not None and not is_current():
                        raise StaleRender("A newer source replaced this mip request.")
                    self._memory.move_to_end(key)
                    self._counters["memory_hits"] += 1
                    return cached, "memory"
                flight = self._inflight.get(key)
                if flight is None:
                    flight = Event()
                    self._inflight[key] = flight
                    break
                self._counters["singleflight_waits"] += 1
            while not flight.wait(timeout=0.05):
                if is_current is not None and not is_current():
                    raise StaleRender("A newer source replaced this mip request.")
        try:
            if persist:
                self._ensure_cleaned()
            array, state = self._load_or_build(identity, edge, image, is_current, progress, persist, bounded, cached_only)
            with self._lock:
                if is_current is not None and not is_current():
                    raise StaleRender("A newer source replaced this mip request.")
                self._insert_memory_locked(key, array)
            return array, state
        finally:
            with self._lock:
                if self._inflight.get(key) is flight:
                    self._inflight.pop(key, None)
                self._build_progress.pop(key, None)
            flight.set()

    def persist_cached(self, identity: SourceMipIdentity, long_edge: int,
                       *, is_current: Callable[[], bool]) -> None:
        """Post-response housekeeping with no retained/queued image owner.

        Chunk copies are smaller than the old whole-level byte buffers. A
        weak owner check aborts if the LRU evicts this level. No memory lock
        is held during disk I/O or pruning, so another open cannot wait on it.
        """
        if self.disk_budget_bytes <= 0 or not is_current():
            return
        edge = max(256, int(long_edge))
        key = (identity.digest(), edge)
        with self._lock:
            array = self._memory.get(key)
            if array is None:
                return
            owner = weakref.ref(array)
            width, height, byte_size = array.shape[1], array.shape[0], int(array.nbytes)
            del array
        self._ensure_cleaned()
        path = self._level_path(identity, edge)
        temp = None
        published = False
        try:
            if path.exists() or not is_current():
                return
            path.parent.mkdir(parents=True, exist_ok=True)
            temp = path.with_name(f".{path.name}.{os.getpid()}.{get_ident()}.tmp")
            header = _SOURCE_MIP_HEADER.pack(
                SOURCE_MIP_MAGIC, int(identity.format_version), width, height,
                3, _SOURCE_MIP_DTYPE_FLOAT32, 0, byte_size, 0,
            )
            crc = 0
            with temp.open("wb") as stream:
                stream.write(header)
                for offset in range(0, byte_size, 1024 * 1024):
                    with self._lock:
                        if not is_current():
                            return
                        array = self._memory.get(key)
                        if array is None or array is not owner():
                            return
                        chunk = memoryview(array).cast("B")[offset:offset + 1024 * 1024].tobytes()
                        del array
                    crc = zlib.crc32(chunk, crc)
                    stream.write(chunk)
                    del chunk
                if not is_current():
                    return
                stream.seek(0)
                stream.write(_SOURCE_MIP_HEADER.pack(
                    SOURCE_MIP_MAGIC, int(identity.format_version), width, height,
                    3, _SOURCE_MIP_DTYPE_FLOAT32, 0, byte_size, crc & 0xFFFFFFFF,
                ))
            if not is_current():
                return
            # A cancellation racing replace still only publishes a complete,
            # immutable level of this exact identity, never a partial entry.
            os.replace(temp, path)
            published = True
        except OSError as exc:
            self._record_filesystem_failure("write", path, exc)
        finally:
            if temp is not None:
                try:
                    temp.unlink(missing_ok=True)
                except OSError as exc:
                    self._record_filesystem_failure("delete", temp, exc)
        if published:
            self._prune_disk()

    def refresh_repair_levels(
        self, previous: SourceMipIdentity, identity: SourceMipIdentity, image: np.ndarray,
        dirty_rects: tuple[tuple[int, int, int, int], ...],
    ) -> None:
        """Replace warm levels in the existing byte-bounded LRU, one at a time."""
        from .retouch_preview import refresh_repair_level
        old_digest, new_digest = previous.digest(), identity.digest()
        with self._lock:
            keys = [key for key in self._memory if key[0] == old_digest]
        for key in keys:
            with self._lock:
                level = self._memory.get(key)
            if level is None:
                continue
            try:
                updated = refresh_repair_level(image, level, dirty_rects)
            except MemoryError:
                # Warming this level is optional. Keep the normal cold path
                # when transient headroom disappears during an edit.
                updated = None
            with self._lock:
                if self._memory.get(key) is not level:
                    continue
                self._memory_bytes -= int(self._memory.pop(key).nbytes)
                if updated is not None:
                    self._insert_memory_locked((new_digest, key[1]), updated)
                else:
                    app_memory.claim(self._ram_key, "working", self._memory_bytes)

    def discard_memory(self, identity: SourceMipIdentity) -> None:
        """Drop this identity's in-memory levels; disk entries stay reusable."""
        digest = identity.digest()
        with self._lock:
            for key in [item for item in self._memory if item[0] == digest]:
                self._memory_bytes -= int(self._memory.pop(key).nbytes)
            from . import app_memory
            app_memory.claim(self._ram_key,'working',self._memory_bytes)

    def clear_memory(self) -> None:
        with self._lock:
            self._memory.clear()
            self._memory_bytes = 0
            from . import app_memory
            app_memory.claim(self._ram_key,'working',0)

    def diagnostics(self) -> dict[str, Any]:
        with self._lock:
            counters = dict(self._counters)
            memory_entries = len(self._memory)
            memory_bytes = self._memory_bytes
            last_failure = dict(self._last_failure) if self._last_failure is not None else None
            active_builds = [
                {"identity": digest, "long_edge": edge, "completed": done, "total": total}
                for (digest, edge), (done, total) in self._build_progress.items()
            ]
        disk_bytes, disk_entries = self._disk_usage()
        payload: dict[str, Any] = dict(counters)
        payload.update(
            {
                "warm_hits": int(counters["memory_hits"] + counters["disk_hits"]),
                "build_ms_mean": (counters["build_ms_total"] / counters["build_count"]) if counters["build_count"] else 0.0,
                "memory_entries": memory_entries,
                "memory_bytes": memory_bytes,
                "memory_budget_bytes": self.memory_budget_bytes,
                "disk_entries": disk_entries,
                "disk_bytes": disk_bytes,
                "disk_budget_bytes": self.disk_budget_bytes,
                "root": str(self.root),
                "last_failure": last_failure,
                "active_builds": active_builds,
            }
        )
        return payload

    def build_progress(self) -> list[dict[str, Any]]:
        """Small lock-only snapshot for polling while a build is running."""
        with self._lock:
            return [
                {"identity": digest, "long_edge": edge, "completed": done, "total": total}
                for (digest, edge), (done, total) in self._build_progress.items()
            ]

    # -- internals ----------------------------------------------------------

    def _load_or_build(
        self,
        identity: SourceMipIdentity,
        edge: int,
        image: np.ndarray,
        is_current: Callable[[], bool] | None,
        progress: Callable[[int, int], None] | None,
        persist: bool,
        bounded: bool,
        cached_only: bool,
    ) -> tuple[np.ndarray, str]:
        if self.disk_budget_bytes > 0:
            loaded = self._read_disk_level(identity, edge)
            if loaded is not None:
                if is_current is not None and not is_current():
                    raise StaleRender("A newer source replaced this mip request.")
                with self._lock:
                    self._counters["disk_hits"] += 1
                    self._counters["bytes_read"] += int(loaded.nbytes)
                return loaded, "disk"
        if cached_only:
            raise StaleRender("The reserved source mip is no longer available.")
        if is_current is not None and not is_current():
            raise StaleRender("A newer source replaced this mip build.")
        started = time.perf_counter()
        key = (identity.digest(), edge)
        with self._lock:
            self._build_progress[key] = (0, image.shape[2] if image.ndim == 3 else 1)
        def report(completed: int, total: int) -> None:
            with self._lock:
                self._build_progress[key] = (completed, total)
            if progress is not None:
                progress(completed, total)
        try:
            array = np.ascontiguousarray(
                downsample_image(image, edge, is_current=is_current, progress=report, bounded=bounded),
                dtype=np.float32,
            )
        except ResizeCancelled as exc:
            raise StaleRender("A newer source replaced this mip build.") from exc
        array.setflags(write=False)
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        with self._lock:
            self._counters["cold_builds"] += 1
            self._counters["build_count"] += 1
            self._counters["build_ms_total"] += elapsed_ms
            self._counters["bytes_generated"] += int(array.nbytes)
        if is_current is not None and not is_current():
            raise StaleRender("A newer source replaced this mip build.")
        if persist and self.disk_budget_bytes > 0:
            self._write_disk_level(identity, edge, array)
            self._prune_disk()
        return array, "built"

    def _identity_dir(self, identity: SourceMipIdentity) -> Path:
        return self.root / f"v{int(identity.format_version)}" / identity.digest()

    def _level_path(self, identity: SourceMipIdentity, edge: int) -> Path:
        return self._identity_dir(identity) / f"{int(edge)}.f32"

    def _record_filesystem_failure(self, category: str, path: Path, exc: OSError) -> None:
        """Count, remember, and log a filesystem failure without raising.

        Cache failures stay nonfatal, but diagnostics must not confuse them
        with an ordinary miss: the last category and path travel with the
        counters, and each category is logged at most once.
        """
        with self._lock:
            self._counters[f"disk_{category}_failures"] += 1
            self._last_failure = {"category": category, "path": str(path)}
            if category == "write":
                self._counters["write_failures"] += 1
            first = category not in self._logged_failures
            if first:
                self._logged_failures.add(category)
        if first:
            logger.warning("Source mip cache %s failed for %s: %s", category, path, exc)

    def _read_disk_level(self, identity: SourceMipIdentity, edge: int) -> np.ndarray | None:
        path = self._level_path(identity, edge)
        expected_width, expected_height = downsample_target_dimensions(identity.width, identity.height, edge)
        header_size = _SOURCE_MIP_HEADER.size
        expected_bytes = header_size + expected_width * expected_height * 12
        try:
            with path.open("rb") as stream:
                data = stream.read(expected_bytes + 1)
        except FileNotFoundError:
            return None
        except OSError as exc:
            self._record_filesystem_failure("read", path, exc)
            return None
        if len(data) != expected_bytes:
            self._discard_corrupt(path)
            return None
        magic, version, width, height, channels, dtype, _reserved, data_bytes, crc = _SOURCE_MIP_HEADER.unpack_from(data, 0)
        valid = (
            magic == SOURCE_MIP_MAGIC
            and version == int(identity.format_version)
            and dtype == _SOURCE_MIP_DTYPE_FLOAT32
            and channels == 3
            and width == expected_width
            and height == expected_height
            and data_bytes == len(data) - header_size
            and (zlib.crc32(memoryview(data)[header_size:]) & 0xFFFFFFFF) == crc
        )
        if not valid:
            self._discard_corrupt(path)
            return None
        array = np.frombuffer(
            data,
            dtype="<f4",
            count=int(width) * int(height) * 3,
            offset=header_size,
        ).reshape(int(height), int(width), 3)
        try:
            os.utime(path, None)
        except OSError:
            pass
        return array

    def _write_disk_level(self, identity: SourceMipIdentity, edge: int, array: np.ndarray) -> None:
        path = self._level_path(identity, edge)
        temp = None
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            # The cache level is already contiguous and immutable. Write its
            # buffer directly: no pixel copy or header+payload byte copy.
            payload = memoryview(array).cast("B")
            crc = zlib.crc32(payload) & 0xFFFFFFFF
            header = _SOURCE_MIP_HEADER.pack(
                SOURCE_MIP_MAGIC, int(identity.format_version), int(array.shape[1]),
                int(array.shape[0]), 3, _SOURCE_MIP_DTYPE_FLOAT32, 0, len(payload), crc,
            )
            temp = path.with_name(f".{path.name}.{os.getpid()}.{get_ident()}.tmp")
            with temp.open("wb") as stream:
                stream.write(header)
                stream.write(payload)
            os.replace(temp, path)
        except OSError as exc:
            self._record_filesystem_failure("write", path, exc)
        finally:
            if temp is not None:
                try:
                    temp.unlink(missing_ok=True)
                except OSError as exc:
                    self._record_filesystem_failure("delete", temp, exc)

    def _discard_corrupt(self, path: Path) -> None:
        try:
            path.unlink()
        except OSError:
            return
        with self._lock:
            self._counters["corrupt_discards"] += 1

    def _insert_memory_locked(self, key: tuple[str, int], array: np.ndarray) -> None:
        if self.memory_budget_bytes <= 0:
            return
        existing = self._memory.pop(key, None)
        if existing is not None:
            self._memory_bytes -= int(existing.nbytes)
        self._memory[key] = array
        self._memory_bytes += int(array.nbytes)
        from . import app_memory
        while self._memory and (self._memory_bytes>self.memory_budget_bytes or
                not app_memory.claim(self._ram_key,'working',self._memory_bytes)):
            _,evicted=self._memory.popitem(last=False)
            self._memory_bytes-=int(evicted.nbytes)
            self._counters['memory_evictions']+=1
        app_memory.claim(self._ram_key,'working',self._memory_bytes)

    def trim_memory(self,target):
        from . import app_memory
        with self._lock:
            while self._memory and self._memory_bytes>target:
                _,entry=self._memory.popitem(last=False)
                self._memory_bytes-=int(entry.nbytes)
            app_memory.claim(self._ram_key,'working',self._memory_bytes)

    def _ensure_cleaned(self) -> None:
        if self._cleaned:
            return
        # Gate new disk writes until the one-time scratch sweep finishes,
        # without taking the lock used by foreground memory hits.
        with self._cleanup_lock:
            if not self._cleaned:
                self._sweep_stale_files()
                self._cleaned = True

    def _sweep_stale_files(self) -> None:
        removed = 0
        try:
            children = list(self.root.iterdir())
        except OSError as exc:
            self._record_filesystem_failure("read", self.root, exc)
            children = []
        for child in children:
            try:
                is_stale_version = (
                    child.is_dir()
                    and child.name.startswith("v")
                    and child.name[1:].isdigit()
                    and int(child.name[1:]) != SOURCE_MIP_FORMAT_VERSION
                )
            except OSError as exc:
                self._record_filesystem_failure("read", child, exc)
                continue
            if not is_stale_version:
                continue
            try:
                shutil.rmtree(child)
            except OSError as exc:
                self._record_filesystem_failure("delete", child, exc)
                continue
            removed += 1
        try:
            stale_temps = list(self.root.rglob("*.tmp"))
        except OSError as exc:
            self._record_filesystem_failure("read", self.root, exc)
            stale_temps = []
        for path in stale_temps:
            try:
                path.unlink(missing_ok=True)
            except OSError as exc:
                self._record_filesystem_failure("delete", path, exc)
        with self._lock:
            self._counters["stale_removed"] += removed

    def _prune_disk(self) -> None:
        if self.disk_budget_bytes <= 0:
            return
        entries: list[tuple[float, int, Path]] = []
        total = 0
        try:
            for path in self.root.rglob("*.f32"):
                try:
                    stat = path.stat()
                except OSError:
                    continue
                entries.append((stat.st_mtime, stat.st_size, path))
                total += stat.st_size
        except OSError:
            return
        if total <= self.disk_budget_bytes:
            return
        entries.sort(key=lambda item: item[0])
        removed = 0
        for _mtime, size, path in entries:
            if total <= self.disk_budget_bytes:
                break
            try:
                path.unlink()
            except OSError as exc:
                self._record_filesystem_failure("delete", path, exc)
                continue
            total -= size
            removed += 1
        if removed:
            with self._lock:
                self._counters["disk_evictions"] += removed

    def _disk_usage(self) -> tuple[int, int]:
        total = 0
        count = 0
        try:
            for path in self.root.rglob("*.f32"):
                try:
                    total += path.stat().st_size
                except OSError:
                    continue
                count += 1
        except OSError:
            return 0, 0
        return total, count


def _env_int(name: str, fallback: int) -> int:
    raw = os.environ.get(name)
    if not raw:
        return fallback
    try:
        return max(0, int(raw))
    except ValueError:
        return fallback


_default_source_mip_store: SourceMipStore | None = None
_default_source_mip_store_resolved = False
_default_source_mip_store_lock = Lock()
_source_mip_root_failure_logged = False


def _log_source_mip_root_failure(root: Path, exc: OSError) -> None:
    """Report an unusable persistent cache root once, then stay quiet."""
    global _source_mip_root_failure_logged
    if _source_mip_root_failure_logged:
        return
    _source_mip_root_failure_logged = True
    logger.warning("Source mip cache root %s is unavailable: %s", root, exc)


def default_source_mip_store() -> SourceMipStore | None:
    """The process-wide persistent source cache, or ``None`` when disabled.

    ``HDR_FINISHER_SOURCE_CACHE_DIR`` relocates the store (the test suite
    points it at a temporary directory); ``HDR_FINISHER_SOURCE_CACHE_DISABLE``
    turns persistence off entirely. Budgets are bytes and are read once.
    """
    global _default_source_mip_store, _default_source_mip_store_resolved
    if _default_source_mip_store_resolved:
        return _default_source_mip_store
    with _default_source_mip_store_lock:
        if not _default_source_mip_store_resolved:
            _default_source_mip_store = _open_default_source_mip_store()
            _default_source_mip_store_resolved = True
        return _default_source_mip_store


def _open_default_source_mip_store() -> SourceMipStore | None:
    if os.environ.get("HDR_FINISHER_SOURCE_CACHE_DISABLE"):
        return None
    configured = os.environ.get("HDR_FINISHER_SOURCE_CACHE_DIR")
    root = Path(configured) if configured else APP_DATA_DIR / "source-mips"
    try:
        root.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        _log_source_mip_root_failure(root, exc)
        return None
    return SourceMipStore(
        root,
        memory_budget_bytes=app_memory.limit("working"),
        disk_budget_bytes=_env_int("HDR_FINISHER_SOURCE_MIP_DISK_BYTES", DEFAULT_SOURCE_MIP_DISK_BYTES),
    )


_KEEP_NOISE_FLOOR = object()
INITIAL_SOURCE_EPOCH = 0


@dataclass
class SessionRenderCache:
    image: np.ndarray
    sdr_reference_image: np.ndarray | None
    color_context: RenderColorContext = field(default_factory=RenderColorContext)
    max_frames: int = 6
    max_proxy_levels: int = 2
    source_identity: SourceMipIdentity | None = None
    sdr_identity: SourceMipIdentity | None = None
    mip_store: SourceMipStore | None = field(default=None, repr=False)
    pre_tca_noise_floor: Any = field(default=None, repr=False)
    _lock: RLock = field(default_factory=RLock, init=False, repr=False)
    _source_proxies: OrderedDict[int, np.ndarray] = field(default_factory=OrderedDict, init=False, repr=False)
    # Each channel's range over the source a resampled tile was cut from, so
    # every tile is clipped as the whole frame would be without scanning the
    # source again. Single entry by contract; see apply_geometry_region.
    _source_ranges: dict = field(default_factory=dict, init=False, repr=False)
    _sdr_proxies: OrderedDict[int, np.ndarray | None] = field(default_factory=OrderedDict, init=False, repr=False)
    _frames: OrderedDict[tuple[int, str, int, str], np.ndarray] = field(default_factory=OrderedDict, init=False, repr=False)
    # The exact scope peak of a cached frame, keyed alongside it. Only the
    # bounded strip path measures one, and only while it renders; without this
    # a second request for the same grade is served from `_frames` and answers
    # with no peak at all, which is the one thing an exact presentation has to
    # be able to state about itself.
    _frame_scope_peaks: OrderedDict[tuple[int, str, int, str], float] = field(default_factory=OrderedDict, init=False, repr=False)
    _scopes: OrderedDict[tuple[object, ...], Any] = field(default_factory=OrderedDict, init=False, repr=False)
    _masks: OrderedDict[tuple[int, int, str, str, str], np.ndarray] = field(default_factory=OrderedDict, init=False, repr=False)
    _geometry_maps: OrderedDict[tuple[int, str], tuple[tuple[float, ...], tuple[float, ...], int, int]] = field(default_factory=OrderedDict, init=False, repr=False)
    _inflight: dict[tuple[object, ...], Event] = field(default_factory=dict, init=False, repr=False)
    # Requests currently waiting on each mask flight. An owner whose own
    # client left keeps computing while this is non-zero.
    _flight_waiters: dict[tuple[object, ...], int] = field(default_factory=dict, init=False, repr=False)
    _hits: int = field(default=0, init=False, repr=False)
    _misses: int = field(default=0, init=False, repr=False)
    _evictions: int = field(default=0, init=False, repr=False)
    _singleflight_waits: int = field(default=0, init=False, repr=False)
    _stale_cancellations: int = field(default=0, init=False, repr=False)
    _source_epoch: int = field(default=INITIAL_SOURCE_EPOCH, init=False, repr=False)
    _denoise_source_key: object = field(default_factory=object, init=False, repr=False)
    grain_preparation_lock: Lock = field(default_factory=Lock, init=False, repr=False)
    _grain_preparations: dict[PreviewKind, Any] = field(default_factory=dict, init=False, repr=False)
    # The last answer each source edge received, for the transport headers:
    # ``native`` (the decoded frame itself), ``memory``/``disk`` (warm mip),
    # ``built`` (cold mip build) or ``session`` (no persistent store).
    _source_level_states: dict[int, str] = field(default_factory=dict, init=False, repr=False)
    _peak_candidates: dict[str, np.ndarray] = field(default_factory=dict, init=False, repr=False)

    eager_peak_candidates: InitVar[bool] = True

    def __post_init__(self, eager_peak_candidates: bool) -> None:
        self._micro_prepared = {}
        self._micro_previews = {}
        self._micro_hsl_bases = {}
        self._micro_tiles = None
        self._micro_flights = {}
        self._micro_condition = Condition(self._lock)
        self._micro_render_lock = Lock()
        self._micro_closed = False
        self._micro_source_epoch = 0
        self._hue_stages: OrderedDict = OrderedDict()
        self._hsl_inputs: OrderedDict = OrderedDict()
        self._hsl_maps: OrderedDict = OrderedDict()
        self._hsl_grain_bases: OrderedDict = OrderedDict()
        self._hsl_grain_lock = Lock()
        self._clarity_fields: OrderedDict = OrderedDict()
        self._clarity_field_lock = Lock()
        self._bloom_sources: OrderedDict = OrderedDict()
        self._bloom_source_lock = Lock()
        self._ram_lru = OrderedDict()
        self._ram_key = 'grade-session-' + str(id(self))
        app_memory.register(self._ram_key, 'working', self.trim_memory, trim_moderate=self.trim_moderate_memory)
        self._peak_candidates = {}
        if eager_peak_candidates:
            self._build_peak_candidates()
        self._rebalance_locked()

    def _build_peak_candidates(self) -> None:
        from .peak_candidates import source_candidates
        self._peak_candidates = {"hdr": source_candidates(self.image)}
        if self.sdr_reference_image is not None:
            self._peak_candidates["sdr"] = source_candidates(self.sdr_reference_image)

    def peak_candidates(self, kind: PreviewKind, adjustments: AdjustmentState) -> dict:
        from .peak_candidates import positioned_candidates
        authored = kind == PreviewKind.SDR and self.sdr_reference_image is not None and adjustments.sdr.use_authored_base
        lane = "sdr" if authored else "hdr"
        image = self.sdr_reference_image if authored else self.image
        with self._lock:
            if lane not in self._peak_candidates:
                self._build_peak_candidates()
            candidates = self._peak_candidates[lane]
            self._touch_ram_locked('_peak_candidates', lane)
            self._rebalance_locked()
        result = positioned_candidates(candidates, image.shape, adjustments.shared.geometry)
        result.update(working_space="linear-srgb" if authored else "acescg", source_epoch=self._source_epoch)
        return result

    def grain_preparation_for(self, kind: PreviewKind):
        with self._lock:
            return self._grain_preparations.get(kind)

    def cpu_denoise_model(self, *, epoch, authored, geometry, size, processing_size, measure, usage, log_fields=None,
                          floor=None):
        from .denoise_measurement import VERSION, measured_model, with_noise_floor
        from .library_diagnostics import log

        with self._lock:
            if self._source_epoch != epoch:
                raise StaleRender("The Denoise measurement source changed.")
            identity = self.sdr_identity if authored else self.source_identity
            key = ("cpu-preview", VERSION, self._denoise_source_key, identity, epoch,
                   authored, geometry.model_dump_json(), size, processing_size, floor)

        def observe(reason):
            fields = {"usage": usage, **(log_fields or {})}
            log("denoise_cpu_model_cache", **fields, area="denoise", route="cpu", reason=reason,
                width=size[1], height=size[0])

        # The fit belongs to the source and can outlive the initiating edit.
        model = measured_model(key, lambda: with_noise_floor(Context().run(measure), floor), observe=observe)
        if self.source_epoch != epoch:
            raise StaleRender("The Denoise measurement source changed.")
        return model

    def proxy_denoise_filter(self, adjustments, edge, controls, *, epoch, usage, is_current=None):
        """Resolve Denoise after geometry on an already bounded CPU proxy."""
        from .denoise_adaptive import _BLOCK, AdaptiveControls, estimate_adaptive_model, resolve_adaptive
        from .denoise_measurement import preview_noise_floor

        if controls.method == "high_iso":
            return None
        recipe = AdaptiveControls(**controls.model_dump())
        if recipe.method == "micro_grain":
            # A scene proxy has no Bayer mosaic. Use the same reduced recipe
            # as the quick Grade picture, without starting native RAW work.
            recipe = AdaptiveControls(amount=.75, luminance=.4 * recipe.micro_luminance,
                                      color_noise=.8 * recipe.micro_color, detail_recovery=recipe.micro_detail)
        if recipe.amount <= 0 or not (recipe.luminance or recipe.color_noise):
            return None

        def filter_source(pixels, authored):
            # Without one complete calibration block the proxy carries no
            # reliable noise measurement. Keep the tiny picture as it is.
            if min(pixels.shape[:2]) < _BLOCK:
                return pixels
            model = self.cpu_denoise_model(
                epoch=epoch, authored=authored, geometry=adjustments.shared.geometry,
                size=pixels.shape[:2], processing_size=edge,
                measure=lambda: estimate_adaptive_model(pixels), usage=usage,
                floor=None if authored else preview_noise_floor(self.pre_tca_noise_floor, edge, max(self.image.shape[:2])),
            )
            if is_current is not None and not is_current():
                raise StaleRender("A newer adjustment replaced this render.")
            return resolve_adaptive(pixels, model, recipe)

        return filter_source

    def _micro_preview_key(self, frame, controls, edge, epoch):
        from .denoise_micro_grain import preparation_key

        lens_applied = bool(frame.metadata.get("lens_correction", {}).get("applied"))
        exif = frame.metadata.get("raw_exif", {})
        lens_key = (lens_applied, frame.raw_import_settings.lens.model_dump_json(),
                    *(exif.get(name) for name in ("focal_length_mm", "aperture",
                      "focus_distance_m", "camera_maker", "camera_model", "lens_maker", "lens_model", "lens_name")))
        return (epoch, preparation_key(frame), lens_key, controls, edge)

    @staticmethod
    def _micro_hsl_base_key(preview_key, geometry):
        from .hsl_selection import FRAME_MAP_EDGE

        epoch, source, lens, controls, _edge = preview_key
        return epoch, source, (lens, geometry.model_dump_json()), controls, FRAME_MAP_EDGE

    def _micro_hsl_geometry(self, adjustments, kind):
        from .bloom import bloom_is_active
        from .hsl_selection import frame_map_recipes

        lane = PreviewKind.HDR if kind == PreviewKind.HDR or adjustments.sdr.linked_to_hdr else PreviewKind.SDR
        geometry = adjustments.shared.geometry
        branch = getattr(adjustments, lane.value)
        if bloom_is_active(branch) or frame_map_recipes(branch):
            return geometry

    def cached_micro_preview_source(self, frame, controls, edge):
        from .denoise_micro_grain import MicroGrainControls, MicroSourceUnavailable, unavailable_reason

        with self._lock:
            if self._micro_closed or unavailable_reason(frame, check_source=False):
                raise MicroScopeSourceUnavailable()
            try:
                key = self._micro_preview_key(frame, MicroGrainControls.from_settings(controls), edge, self._micro_source_epoch)
            except MicroSourceUnavailable as exc:
                raise MicroScopeSourceUnavailable() from exc
            matching = [candidate for candidate in self._micro_previews if candidate[:-1] == key[:-1]]
            if not matching:
                raise MicroScopeSourceUnavailable()
            selected = min(matching, key=lambda candidate: (candidate[-1] < edge, abs(candidate[-1] - edge)))
            # Histogram and Navigate can read a different size from the one
            # on screen. Keep foreground use as the eviction priority.
            return self._micro_previews[selected], selected

    def micro_preview_source(self, frame, controls, edge, is_current, *, foreground=True,
                             geometry_for_hsl=None, hsl_only=False):
        from .denoise_micro_grain import MicroSourceUnavailable, unavailable_reason
        from .diagnostics import log
        from .grain_work import current_check
        from .hsl_selection import compact_frame_source

        parent_current = current_check()
        epoch = self._micro_source_epoch

        def caller_current():
            return (not self._micro_closed and self._micro_source_epoch == epoch
                    and (is_current is None or is_current())
                    and (parent_current is None or parent_current()))

        if not caller_current():
            raise StaleRender("The CPU Micro Grain preview was replaced.")
        def ordinary_source():
            if not caller_current():
                raise StaleRender("The CPU Micro Grain preview was replaced.")
            try:
                if hsl_only:
                    return compact_frame_source(frame.image, geometry_for_hsl, is_current=caller_current), None
                return downsample_image(frame.image, edge, is_current=caller_current), None
            except ResizeCancelled as error:
                raise StaleRender("The CPU Micro Grain preview was replaced.") from error

        if unavailable_reason(frame, check_source=False):
            return ordinary_source()

        try:
            key = self._micro_preview_key(frame, controls, edge, epoch)
        except MicroSourceUnavailable:
            return ordinary_source()
        hsl_key = None if geometry_for_hsl is None else self._micro_hsl_base_key(key, geometry_for_hsl)
        collection = "_micro_hsl_bases" if hsl_only else "_micro_previews"
        if hsl_only:
            key = hsl_key
        _, source_key, _, _, _ = key
        path = source_key[0]
        photo = {"id": str(path), "name": path.name}

        while True:
            started = time.perf_counter()
            with self._micro_condition:
                if not caller_current():
                    raise StaleRender("The CPU Micro Grain preview was replaced.")
                cached = getattr(self, collection).get(key)
                if cached is not None:
                    if foreground:
                        if source_key in self._micro_prepared:
                            self._touch_ram_locked("_micro_prepared", source_key)
                        self._touch_ram_locked(collection, key)
                    log("denoise", "micro_cpu_source", photo=photo, route="cpu",
                        reason="micro_source_cache_hit", edge_px=edge,
                        duration_ms=round((time.perf_counter() - started) * 1000, 2))
                    return cached, key

                flight = self._micro_flights.get(key)
                owner = flight is None
                if owner:
                    flight = self._micro_flights[key] = (Future(), set())
                build_hsl = geometry_for_hsl if hsl_only or hsl_key not in self._micro_hsl_bases else None
                future, callers = flight
                callers.add(caller_current)
                self._micro_condition.notify_all()

            cancelled = False

            def needed():
                nonlocal cancelled
                with self._micro_condition:
                    if cancelled:
                        return False
                    # An abort can retire the owner before its replacement
                    # reaches this worker. Allow one bounded handoff window.
                    def resolved():
                        return self._micro_source_epoch != epoch or self._micro_closed or any(
                            check() for check in callers
                        )
                    has_caller_or_invalidated = self._micro_condition.wait_for(resolved, timeout=0.15)
                    cancelled = not has_caller_or_invalidated or self._micro_source_epoch != epoch or self._micro_closed
                    return not cancelled

            reason = "micro_source_cache_miss" if owner else "micro_source_in_flight"
            outcome = "failed"
            cache_details = {}
            try:
                if owner:
                    try:
                        reduced, hsl_base = self._build_micro_preview(
                            frame, controls, edge, epoch, source_key, needed, cache_details,
                            geometry_for_hsl=build_hsl, hsl_only=hsl_only,
                        )
                        # The census can still include the native render and
                        # resize scratch, even with Lens Correction off.
                        readings = app_memory.refresh_after_scratch(reduced.nbytes + (hsl_base.nbytes if hsl_base is not None else 0))
                        if readings is not None:
                            cache_details.update(before_refresh_bytes=readings[0], after_refresh_bytes=readings[1])
                        with self._lock:
                            if self._micro_source_epoch != epoch or self._micro_closed:
                                raise StaleRender("The CPU Micro Grain source changed.")
                            if hsl_only or hsl_base is not None:
                                self._micro_hsl_bases.clear()
                                if hsl_base is not None and self._store_derived_locked(
                                    "_micro_hsl_bases", hsl_key, hsl_base, protect_micro=not foreground,
                                ):
                                    self._touch_ram_locked("_micro_hsl_bases", hsl_key)
                            if reduced.nbytes <= app_memory.limit("working") and self._store_derived_locked(
                                collection, key, reduced, protect_micro=not foreground,
                            ):
                                self._touch_ram_locked(collection, key)
                                if not foreground:
                                    self._ram_lru.move_to_end((collection, key), last=False)
                            self._rebalance_locked()
                            cache_details["preview_kept"] = key in getattr(self, collection)
                            self._micro_flights.pop(key)
                            future.set_result(reduced)
                    except BaseException as error:
                        failure = error
                        if cancelled and isinstance(error, Exception) and not isinstance(error, StaleRender):
                            failure = StaleRender("The CPU Micro Grain preview was replaced.")
                            failure.__cause__ = error
                        with self._lock:
                            self._micro_flights.pop(key)
                            future.set_exception(failure)
                        raise failure
                else:
                    while not wait((future,), timeout=0.05).done:
                        if not caller_current():
                            raise StaleRender("The CPU Micro Grain preview was replaced.")
                result = future.result()
                outcome = "completed"
                if not caller_current():
                    raise StaleRender("The CPU Micro Grain preview was replaced.")
                if foreground and not owner:
                    # A viewer may have joined a comparison that started this work.
                    with self._lock:
                        if getattr(self, collection).get(key) is result:
                            self._touch_ram_locked(collection, key)
                return result, key
            except MicroSourceUnavailable:
                # The owner has removed the flight and woken its waiters.
                # Do not cache the ordinary image under a Micro source key.
                return ordinary_source()
            except StaleRender:
                if outcome != "completed":
                    outcome = "cancelled"
                # A replacement arriving after shared work observed that
                # nobody needed it can take over once the owner exits.
                if owner or not caller_current():
                    raise
            finally:
                with self._lock:
                    callers.discard(caller_current)
                log("denoise", "micro_cpu_source", photo=photo, route="cpu", reason=reason,
                    edge_px=edge, outcome=outcome, duration_ms=round((time.perf_counter() - started) * 1000, 2),
                    **cache_details)

    def _build_micro_preview(self, frame, controls, edge, epoch, source_key, needed, timings, *,
                             geometry_for_hsl=None, hsl_only=False):
        from .denoise_micro_grain import TILE_SCRATCH_BYTES, _TILE_WORK, render_prepared_source
        from .grain_work import render_work
        from .hsl_selection import compact_frame_source

        def cancelled():
            return not needed()

        # Different edges share preparation. Serialize full-size scratch.
        while not self._micro_render_lock.acquire(timeout=0.05):
            if cancelled():
                raise StaleRender("The CPU Micro Grain preview was replaced.")
        try:
            with render_work(needed, shared=True), ExitStack() as scratch:
                started = time.perf_counter()
                source = self._micro_source(frame, epoch, source_key, cancelled)
                timings["micro_prepare_ms"] = round((time.perf_counter() - started) * 1000, 2)
                tiles = self._micro_tiles
                height, width = source.shape
                shape = (height, width, 3)
                rgb_bytes = height * width * 12
                tile_bytes = _TILE_WORK.workers * TILE_SCRATCH_BYTES
                lease = (self._ram_key, "micro-preview-assembly")
                reduced_lens = frame.metadata.get("lens_correction", {}).get("applied") and max(frame.image.shape[:2]) > edge

                def map_scratch(name, shape):
                    # The desktop's per-launch scratch root is swept after a crash.
                    directory = scratch.enter_context(TemporaryDirectory(
                        prefix="micro-lens-", dir=proof_scratch_root(), ignore_cleanup_errors=True,
                    ))
                    return scratch.enter_context(DeliveryFrame(Path(directory) / name, shape).map("w+"))

                grant = app_memory.admit(lease, rgb_bytes + tile_bytes, refresh=True,
                                         minimum=rgb_bytes + TILE_SCRATCH_BYTES, scoped=True)
                # Keep the same native lattice when a private RGB plane would
                # overlap too much live work. The reduced lens route already
                # uses file-backed scratch for the remapped plane.
                mapped = not grant["granted"] and reduced_lens
                if mapped:
                    grant = app_memory.admit(lease, tile_bytes, refresh=True,
                                             minimum=TILE_SCRATCH_BYTES, scoped=True)
                if not grant["granted"]:
                    raise StaleRender("Waiting for memory to assemble the CPU Micro Grain preview.")
                scratch.callback(app_memory.admit, lease, 0, release=True)
                workers = (grant["grantedBytes"] - (0 if mapped else rgb_bytes)) // TILE_SCRATCH_BYTES
                timings.update(micro_workers=workers, micro_assembly_mapped=mapped,
                               micro_admission_bytes=grant["grantedBytes"],
                               micro_admission_app_bytes=grant.get("totalBytes"))
                output = map_scratch("assembled.rgb", shape) if mapped else None
                if tiles is not None and tiles.source() is source and tiles.controls == controls:
                    render = lambda stop: tiles.read(source, (0, 0, width, height), cancelled=stop,
                                                     consume=True, output=output, workers=workers)
                else:
                    render = lambda stop: source.render(controls, cancelled=stop, output=output, workers=workers)
                allocate_lens_output = (lambda shape: map_scratch("remapped.rgb", shape)) if reduced_lens else None
                result = render_prepared_source(
                    frame, source, controls, cancelled=cancelled, render=render,
                    allocate_lens_output=allocate_lens_output, timings=timings,
                )
                started = time.perf_counter()
                hsl_base = (None if geometry_for_hsl is None else
                            compact_frame_source(result, geometry_for_hsl, is_current=needed))
                if isinstance(hsl_base, np.memmap):
                    hsl_base = np.array(hsl_base)
                reduced = hsl_base if hsl_only else downsample_image(
                    result, edge, is_current=needed, bounded=allocate_lens_output is not None,
                )
                timings["micro_resize_ms"] = round((time.perf_counter() - started) * 1000, 2)
                if reduced is result and isinstance(result, np.memmap):
                    # The source and displayed image can have different sizes.
                    # The preview cache must never keep a job's map.
                    reduced = np.array(result)
                del result

            reduced.setflags(write=False)
            if hsl_base is not None:
                hsl_base.setflags(write=False)
            return reduced, None if hsl_only else hsl_base
        finally:
            self._micro_render_lock.release()

    def _micro_source(self, frame, epoch, source_key, cancelled):
        from .denoise_micro_grain import MicroGrainSource, MicroSourceUnavailable, take_recent_preparation

        with self._lock:
            source = self._micro_prepared.get(source_key)
            if source is not None:
                self._touch_ram_locked("_micro_prepared", source_key)
        if source is None:
            if frame.metadata.get("lens_correction", {}).get("applied"):
                source = take_recent_preparation(source_key)
            if source is None:
                try:
                    source = MicroGrainSource(source_key[0], frame.raw_import_settings, cancelled=cancelled)
                except OSError as error:
                    raise MicroSourceUnavailable("The Micro Grain RAW source could not be read.") from error
            if cancelled():
                raise StaleRender("The CPU Micro Grain preview was replaced.")
            with self._lock:
                if self._micro_source_epoch != epoch or self._micro_closed:
                    raise StaleRender("The CPU Micro Grain source changed.")
                if source.prepared_nbytes <= app_memory.limit("working"):
                    self._micro_prepared.clear()
                    self._micro_prepared[source_key] = source
                    self._touch_ram_locked("_micro_prepared", source_key)
                    self._rebalance_locked()
        return source

    def micro_preview_region(self, frame, controls, adjustments, kind, viewport, local_adjustments, is_current):
        from .adjustments import FrameWindow, apply_fixed_source_adjustments
        from .cpu_strips import _grade_halo
        from .detail import TEXTURE_COMPACT_REACH
        from .denoise_micro_grain import (
            MicroPreviewTiles, MicroRegionRefused, MicroSourceUnavailable, _lens_region, _vignette_region,
            preparation_key, unavailable_reason,
        )
        from .diagnostics import log
        from .finishing import _crop_bounds
        from .grain_work import current_check
        from .lens_correction import remap_region
        from .raw_import import _raise_if_cancelled

        geometry = adjustments.shared.geometry
        if unavailable_reason(frame, check_source=False):
            raise MicroRegionRefused("micro_unsupported_source")
        if geometry_resample_stage(geometry) != "index":
            raise MicroRegionRefused("micro_resampled_geometry")
        branch = (adjustments.hdr if kind == PreviewKind.HDR or adjustments.sdr.linked_to_hdr
                  else adjustments.sdr)
        compact_texture = branch.detail_section_enabled and bool(branch.detail.texture_amount)
        if strip_execution_refusals(adjustments, kind, local_adjustments=local_adjustments,
                                    compact_texture_halo=compact_texture):
            raise MicroRegionRefused("micro_spatial_grade")
        if (adjustments.hdr if kind == PreviewKind.HDR else adjustments.sdr).highlight_section_enabled:
            # Global peak measurement and the HDR ceiling's frame-wide branch
            # cannot be reproduced from a visible subset.
            raise MicroRegionRefused("micro_whole_frame_highlight")
        if kind == PreviewKind.SDR and frame.sdr_reference_image is not None and adjustments.sdr.use_authored_base:
            raise MicroRegionRefused("micro_authored_sdr")

        image_height, image_width = frame.image.shape[:2]
        oriented_width, oriented_height = ((image_height, image_width) if geometry.rotation in (90, 270)
                                           else (image_width, image_height))
        left, top, right, bottom = _crop_bounds(oriented_width, oriented_height, geometry)
        width, height = right - left, bottom - top
        # Align to pixel boundaries after mapping from the displayed fraction.
        # Eight pixels of view padding avoid a refresh on tiny scrolls.
        x = max(0, int(np.floor(viewport.x * width)) - 8)
        y = max(0, int(np.floor(viewport.y * height)) - 8)
        end_x = min(width, int(np.ceil((viewport.x + viewport.width) * width)) + 8)
        end_y = min(height, int(np.ceil((viewport.y + viewport.height) * height)) + 8)
        if (end_x - x) * (end_y - y) >= width * height:
            raise MicroRegionRefused("micro_whole_frame_viewport")
        # Pad sequential stages by their combined reach. Texture pools on
        # even coordinates of the cropped, oriented frame, not the viewport.
        # Preserve the requested (possibly odd) origin in the returned patch.
        halo = scan_sharpening_halo(branch, 1.0)
        alignment = 1
        if compact_texture:
            halo += _grade_halo(branch) + TEXTURE_COMPACT_REACH
            alignment = 2
        out_x, out_y, out_end_x, out_end_y = x, y, end_x, end_y
        x, y = max(0, x - halo), max(0, y - halo)
        x, y = x // alignment * alignment, y // alignment * alignment
        end_x, end_y = min(width, end_x + halo), min(height, end_y + halo)

        l, t, r, b = x + left, y + top, end_x + left, end_y + top
        if geometry.flip_horizontal:
            l, r = oriented_width - r, oriented_width - l
        if geometry.flip_vertical:
            t, b = oriented_height - b, oriented_height - t
        rect = {
            0: (l, t, r, b),
            90: (t, image_height - r, b, image_height - l),
            180: (image_width - r, image_height - b, image_width - l, image_height - t),
            270: (image_width - b, l, image_width - t, r),
        }[geometry.rotation]

        try:
            source_key = preparation_key(frame)
        except MicroSourceUnavailable as error:
            raise MicroRegionRefused("micro_source_unavailable") from error
        path = source_key[0]
        epoch = self._micro_source_epoch
        parent = current_check()
        started = time.perf_counter()

        def cancelled():
            return (self._micro_closed or self._micro_source_epoch != epoch
                    or not is_current() or (parent is not None and not parent()))

        while not self._micro_render_lock.acquire(timeout=0.05):
            if cancelled():
                raise StaleRender("The CPU Micro Grain preview was replaced.")
        try:
            if cancelled():
                raise StaleRender("The CPU Micro Grain preview was replaced.")
            source = self._micro_source(frame, epoch, source_key, cancelled)
            if source.shape != (image_height, image_width):
                raise MicroRegionRefused("micro_resized_source")
            bounds, coordinates, vignette, coordinate_bytes = _lens_region(frame, source.shape, rect)
            with self._lock:
                if cancelled():
                    raise StaleRender("The CPU Micro Grain preview was replaced.")
                tiles = self._micro_tiles
                if tiles is None or tiles.source() is not source or tiles.controls != controls:
                    if tiles is not None:
                        tiles.close()
                    tiles = self._micro_tiles = MicroPreviewTiles(source, controls)
            pixels = tiles.read(source, bounds, cancelled=cancelled)
            if vignette is not None:
                _vignette_region(vignette, source.shape, bounds, pixels)
            if coordinates is not None:
                pixels = remap_region(
                    pixels, coordinates, frame_shape=source.shape, origin=bounds[:2],
                    check=lambda: _raise_if_cancelled(cancelled),
                )
            del coordinates
            pixels *= source.gain
        except (InterruptedError, RuntimeError, ValueError) as error:
            if cancelled():
                raise StaleRender("The CPU Micro Grain preview was replaced.") from error
            if isinstance(error, MicroSourceUnavailable):
                raise MicroRegionRefused("micro_source_unavailable") from error
            raise
        finally:
            self._micro_render_lock.release()
        fixed = np.ascontiguousarray(_oriented_view(pixels, geometry))
        hsl_map = self._preview_hsl_map(adjustments, kind, self.source_epoch, is_current, micro_preview=(frame, controls))
        bloom_map = self._preview_bloom_map(
            adjustments, kind, local_adjustments, self.source_epoch, is_current, micro_preview=(frame, controls),
            hsl_map=hsl_map,
        )
        result = apply_fixed_source_adjustments(
            fixed, adjustments, kind, color_context=self.color_context,
            frame_window=FrameWindow(left=x, top=y, width=width, height=height),
            bloom_map=bloom_map, hsl_map=hsl_map,
            clarity_field=self.clarity_field(kind, adjustments, is_current=is_current),
        )
        if halo:
            result = np.ascontiguousarray(result[out_y - y:out_end_y - y, out_x - x:out_end_x - x])
            x, y, end_x, end_y = out_x, out_y, out_end_x, out_end_y
        if cancelled():
            raise StaleRender("The CPU Micro Grain preview was replaced.")
        tiles.start_fill(source)
        log("denoise", "micro_cpu_region", photo={"id": str(path), "name": path.name}, route="cpu",
            reason="micro_visible_region", width_px=end_x - x, height_px=end_y - y,
            coordinate_bytes=coordinate_bytes, vignette_scratch_bytes=image_width * image_height * 12 if vignette else 0,
            duration_ms=round((time.perf_counter() - started) * 1000, 2))
        return result, (x, y, width, height)

    def close_micro_preview(self):
        with self._micro_condition:
            self._micro_closed = True
            self._clear_micro_preview_locked()
            self._rebalance_locked()

    def release_development_cache(self) -> None:
        """Discard work derived from the old RAW while keeping its decoded source."""
        with self._lock:
            self._source_epoch += 1
            self._cancel_inflight_locked()
            self._clear_micro_preview_locked()
            self.discard_grain_preparation()
            self._rebalance_locked(0)
            if self.mip_store is not None:
                for identity in (self.source_identity, self.sdr_identity):
                    if identity is not None:
                        self.mip_store.discard_memory(identity)

    def _clear_micro_preview_locked(self):
        self._micro_source_epoch += 1
        if self._micro_tiles is not None:
            self._micro_tiles.close()
            self._micro_tiles = None
        self._micro_prepared.clear()
        self._micro_previews.clear()
        self._micro_hsl_bases.clear()
        self._micro_condition.notify_all()

    def matching_grain_preparation(self, signature: tuple):
        with self._lock:
            return next((item for item in self._grain_preparations.values() if item.signature == signature), None)

    def retain_grain_preparation(self, kind: PreviewKind, preparation, epoch: int) -> bool:
        with self._lock:
            if self._source_epoch != epoch:
                return False
            previous = self._grain_preparations.get(kind)
            self._grain_preparations[kind] = preparation
            if (previous is not None and previous is not preparation
                    and not any(item is previous for item in self._grain_preparations.values())):
                previous.close()
            return True

    def discard_grain_preparation(self, kind: PreviewKind | None = None, *, expected=None):
        # Do not wait for an unfinished fit. It detects the new source epoch
        # or session before publishing and disposes of its own scratch.
        with self._lock:
            if kind is None:
                removed = {id(item): item for item in self._grain_preparations.values()}
                self._grain_preparations.clear()
            else:
                preparation = self._grain_preparations.get(kind)
                if preparation is None or (expected is not None and preparation is not expected):
                    return
                self._grain_preparations.pop(kind)
                if any(item is preparation for item in self._grain_preparations.values()):
                    return
                removed = {id(preparation): preparation}
            for preparation in removed.values():
                preparation.close()

    def set_color_context(self, context: RenderColorContext) -> None:
        with self._lock:
            if context == self.color_context:
                return
            self.color_context = context
            self._source_epoch += 1
            self.discard_grain_preparation()
            self._frames.clear()
            self._frame_scope_peaks.clear()
            self._scopes.clear()
            self._cancel_inflight_locked()
            self._rebalance_locked()

    def replace_source(
        self,
        image: np.ndarray,
        sdr_reference_image: np.ndarray | None,
        *,
        identity: SourceMipIdentity | None = None,
        sdr_identity: SourceMipIdentity | None = None,
        repair_dirty_rects: tuple[tuple[int, int, int, int], ...] | None = None,
        pre_tca_noise_floor=_KEEP_NOISE_FLOOR,
    ) -> None:
        with self._lock:
            bounded = repair_dirty_rects is not None and image.shape == self.image.shape
            same_sdr = (
                bounded and self.sdr_reference_image is sdr_reference_image and self.sdr_identity == sdr_identity
            )
            if self.mip_store is not None:
                if self.source_identity is not None:
                    if bounded and identity is not None:
                        self.mip_store.refresh_repair_levels(self.source_identity, identity, image, repair_dirty_rects)
                    else:
                        self.mip_store.discard_memory(self.source_identity)
                if self.sdr_identity is not None and not same_sdr:
                    self.mip_store.discard_memory(self.sdr_identity)
            self.image = image
            if pre_tca_noise_floor is not _KEEP_NOISE_FLOOR:
                self.pre_tca_noise_floor = pre_tca_noise_floor
            self._hue_stages.clear()
            self._hsl_inputs.clear()
            self._hsl_maps.clear()
            self._hsl_grain_bases.clear()
            self._clarity_fields.clear()
            self._bloom_sources.clear()
            self.sdr_reference_image = sdr_reference_image
            self.source_identity = identity
            self.sdr_identity = sdr_identity
            self._source_epoch += 1
            self._clear_micro_preview_locked()
            self.discard_grain_preparation()
            self._source_proxies.clear()
            if not same_sdr:
                self._sdr_proxies.clear()
            self._source_ranges.clear()
            self._frames.clear()
            self._frame_scope_peaks.clear()
            self._scopes.clear()
            self._masks.clear()
            self._geometry_maps.clear()
            self._cancel_inflight_locked()
            if bounded:
                from .peak_candidates import source_candidates
                # The original evidence and current source agree outside the
                # changed cells, including cells that supply real peak samples.
                previous = self._peak_candidates.get("hdr")
                if previous is not None:
                    self._peak_candidates["hdr"] = source_candidates(
                        image, previous=previous, dirty_rects=repair_dirty_rects)
                if not same_sdr:
                    self._peak_candidates.pop("sdr", None)
            else:
                self._build_peak_candidates()
            self._rebalance_locked()

    def clear_adjusted(self, *, clear_masks: bool = False) -> None:
        with self._lock:
            self._frames.clear()
            self._frame_scope_peaks.clear()
            self._scopes.clear()
            if clear_masks:
                self._masks.clear()
            self._cancel_inflight_locked(keep_masks=not clear_masks)
            self._rebalance_locked()

    def source_proxy(self, kind: PreviewKind, long_edge: int) -> tuple[np.ndarray, str]:
        with self._lock:
            authored = kind == PreviewKind.SDR and self.sdr_reference_image is not None
            source = self._one_proxy_locked(max(256, int(long_edge)), authored)
        return source, "linear-srgb" if authored else "acescg"

    def _native_geometry_source(self, kind, adjustments):
        authored = kind == PreviewKind.SDR and adjustments.sdr.use_authored_base and self.sdr_reference_image is not None
        return (self.sdr_reference_image, "linear-srgb") if authored else (self.image, "acescg")

    def native_geometry_size(self, kind, adjustments):
        source, _ = self._native_geometry_source(kind, adjustments)
        return geometry_output_dimensions(source.shape[1], source.shape[0], adjustments.shared.geometry)

    def compact_hsl_source(self, kind, adjustments, is_current):
        from .hsl_selection import compact_frame_source
        source, space = self._native_geometry_source(kind, adjustments)
        try:
            pixels = compact_frame_source(source, adjustments.shared.geometry, is_current=is_current)
        except ResizeCancelled as exc:
            raise StaleRender("A newer source replaced this HSL map.") from exc
        return pixels, space, adjustments.shared.geometry.model_dump_json()

    def compact_bloom_source(self, kind, adjustments, is_current, *, frame=None, controls=None):
        """One native, geometry-fixed source for Bloom, independent of viewer zoom."""
        from .bloom import BLOOM_SOURCE_LONG_EDGE, compact_bloom_source
        from .finishing import geometry_is_identity

        geometry = adjustments.shared.geometry
        signature = geometry.model_dump_json()
        authored = kind == PreviewKind.SDR and adjustments.sdr.use_authored_base and self.sdr_reference_image is not None
        space = "linear-srgb" if authored else "acescg"
        epoch = self.source_epoch
        if controls is not None and frame is None:
            raise ValueError("A Denoise Bloom source needs its native photo.")
        if controls is None and geometry_is_identity(geometry):
            # Keep today's uncropped, untreated source (and its warm mip).
            with self._lock:
                return self._one_proxy_locked(BLOOM_SOURCE_LONG_EDGE, authored, is_current=is_current, persist=False), space, signature

        if controls is not None and controls.method == "clean_grain" and controls.amount > 0 and (controls.luminance or controls.color_noise):
            from .denoise_measurement import cpu_delivery_model

            source = self.sdr_reference_image if authored else self.image
            key = (epoch, "bloom", authored, signature, controls.model_dump_json())
            pixels, _ = self._compact_grain_base(source, geometry, controls, authored, key, is_current,
                long_edge=BLOOM_SOURCE_LONG_EDGE,
                model_for=lambda fixed: cpu_delivery_model(frame, authored_image=fixed if authored else None, geometry=geometry))
            return pixels, space, signature

        if controls is not None and controls.method == "micro_grain" and not authored:
            from .denoise_micro_grain import MicroGrainControls

            pixels, _ = self.micro_preview_source(frame, MicroGrainControls.from_settings(controls), BLOOM_SOURCE_LONG_EDGE,
                is_current, geometry_for_hsl=geometry, hsl_only=True)
            return pixels, space, signature

        def current():
            return epoch == self.source_epoch and (is_current is None or is_current())

        key = (epoch, signature, authored, None if controls is None else controls.model_dump_json())
        while not self._bloom_source_lock.acquire(timeout=.05):
            if not current():
                raise StaleRender("A newer source replaced this Bloom guide.")
        try:
            with self._lock:
                result = self._bloom_sources.get(key)
                if result is not None and current():
                    self._bloom_sources.move_to_end(key)
                    self._touch_ram_locked('_bloom_sources', key)
                    return result, space, signature
            source = self.sdr_reference_image if authored else self.image
            result = compact_bloom_source(source, geometry, is_current=current)
            # The bounded resizer can return its input for a small crop.
            result = np.array(result, dtype=np.float32, copy=True, order="C")
            with self._lock:
                if not current():
                    raise StaleRender("A newer source replaced this Bloom guide.")
                result.setflags(write=False)
                self._bloom_sources[key] = result
                while len(self._bloom_sources) > 2:
                    self._bloom_sources.popitem(last=False)
                self._touch_ram_locked('_bloom_sources', key)
                self._rebalance_locked()
            return result, space, signature
        except ResizeCancelled as exc:
            raise StaleRender("A newer source replaced this Bloom guide.") from exc
        finally:
            self._bloom_source_lock.release()

    def clarity_field(self, kind, adjustments, *, radius=None, authored=None, is_current=None):
        from .global_clarity import build_clarity_guide, clarity_structure_from_guide

        lane = PreviewKind.HDR if kind == PreviewKind.HDR or adjustments.sdr.linked_to_hdr else PreviewKind.SDR
        branch = getattr(adjustments, lane.value)
        if radius is None:
            if not branch.detail_section_enabled or not branch.detail.clarity_amount:
                return None
            radius = branch.detail.clarity_radius_percent
        geometry = adjustments.shared.geometry
        with self._lock:
            if authored is None:
                source, space = self._native_geometry_source(lane, adjustments)
            elif authored and self.sdr_reference_image is not None:
                source, space = self.sdr_reference_image, "linear-srgb"
            else:
                source, space = self.image, "acescg"
            epoch = self._source_epoch
        guide_key = (epoch, space, geometry.model_dump_json())
        key = (*guide_key, float(radius))

        def current():
            return self._source_epoch == epoch and (is_current is None or is_current())

        with self._clarity_field_lock:
            with self._lock:
                if not current():
                    raise StaleRender("A newer source replaced this Clarity field.")
                result = self._clarity_fields.get(key)
                if result is not None:
                    self._touch_ram_locked('_clarity_fields', key)
                    return result
                guide = self._clarity_fields.get(guide_key)
            try:
                if guide is None:
                    guide = build_clarity_guide(source, authored=space == "linear-srgb",
                                                geometry=geometry, is_current=current)
                if not current():
                    raise StaleRender("A newer source replaced this Clarity field.")
                result = clarity_structure_from_guide(guide, radius)
            except ResizeCancelled as exc:
                raise StaleRender("A newer source replaced this Clarity field.") from exc
            with self._lock:
                if not current():
                    raise StaleRender("A newer source replaced this Clarity field.")
                self._clarity_fields.clear()
                guide.setflags(write=False)
                result.setflags(write=False)
                self._clarity_fields[guide_key] = guide
                self._touch_ram_locked('_clarity_fields', guide_key)
                self._clarity_fields[key] = result
                self._touch_ram_locked('_clarity_fields', key)
                self._rebalance_locked()
            return result

    def geometry_source_proxy(
        self,
        kind: PreviewKind,
        long_edge: int,
        adjustments: AdjustmentState,
        is_current: Callable[[], bool] | None = None,
        *, persist_mips: bool = True,
    ) -> tuple[np.ndarray, str, str]:
        """Return the authoritative geometry-fixed source for a GPU grade proxy."""
        edge = max(256, int(long_edge))
        geometry = adjustments.shared.geometry
        signature = geometry.model_dump_json()
        proxy, working_space, native, _ = self._geometry_input(
            kind, edge, adjustments, is_current, persist=persist_mips
        )
        fixed = apply_geometry(proxy, geometry, screen=getattr(self, "library_screen", False))
        if edge < max(native.shape[:2]):
            fixed = limit_geometry_overshoot(proxy, geometry, fixed)
        return downsample_image(fixed, edge), working_space, signature

    def _geometry_input(self, kind, edge, adjustments, is_current, *, native=False, persist=True):
        with self._lock:
            authored = (kind == PreviewKind.SDR and self.sdr_reference_image is not None
                        and adjustments.sdr.use_authored_base)
            original = self.sdr_reference_image if authored else self.image
            base = original if native else self._one_proxy_locked(edge, authored, is_current=is_current, persist=persist)
            return base, "linear-srgb" if authored else "acescg", original, self._source_epoch

    def native_source_stream(
        self,
        kind: PreviewKind,
        long_edge: int,
        adjustments: AdjustmentState,
    ) -> tuple[np.ndarray, str, str] | None:
        """Borrow native identity pixels only when no conversion or geometry allocates."""
        geometry = adjustments.shared.geometry
        if geometry != GeometryAdjustments():
            return None
        authored = kind == PreviewKind.SDR and self.sdr_reference_image is not None and adjustments.sdr.use_authored_base
        source = self.sdr_reference_image if authored else self.image
        if source.dtype != np.float32 or int(long_edge) < max(source.shape[:2]):
            return None
        return source, "linear-srgb" if authored else "acescg", geometry.model_dump_json()

    @property
    def source_epoch(self) -> int:
        """Identity of the decoded source and its colour interpretation.

        Reading this integer needs no lock. Resize workers check it while the
        owning thread holds the cache lock and waits for their completion.
        """
        return self._source_epoch

    def advance_source_epoch_after(self, previous: int) -> None:
        """Continue the source identity when a fresh cache takes over a session ID."""
        with self._lock:
            self._source_epoch = max(self._source_epoch, previous + 1)

    def native_denoise_source(
        self,
        kind: PreviewKind,
        long_edge: int,
        adjustments: AdjustmentState,
    ) -> tuple[np.ndarray, int] | None:
        """The full-size source export measures its Denoise noise model on, and
        the source epoch it belongs to.

        ``None`` unless this proxy is that source at its own size: a smaller
        level has its own noise, and the authored SDR base is
        another picture.
        """
        if kind == PreviewKind.SDR and self.sdr_reference_image is not None and adjustments.sdr.use_authored_base:
            return None
        if max(256, int(long_edge)) < max(self.image.shape[:2]):
            return None
        with self._lock:
            return self.image, self._source_epoch

    def geometry_source_windows(
        self,
        kind: PreviewKind,
        long_edge: int,
        adjustments: AdjustmentState,
        is_current: Callable[[], bool] | None = None,
        *, native: bool = False,
    ) -> tuple[int, int, Callable[[int, int, int, int], np.ndarray]] | None:
        """The size of ``geometry_source_proxy``'s frame and a reader of
        rectangles of it, without building the frame.

        ``read(y0, x0, y1, x1)`` returns what that slice of the proxy would
        hold. ``None`` where only the whole-frame path reproduces the proxy:
        a geometry that needs a post-geometry
        downsample.
        """
        edge = max(256, int(long_edge))
        geometry = adjustments.shared.geometry
        base, working_space, original, source_epoch = self._geometry_input(
            kind, edge, adjustments, is_current, native=native
        )
        output_width, output_height = geometry_output_dimensions(base.shape[1], base.shape[0], geometry)
        if not native and max(output_width, output_height) > edge:
            return None

        reduced = not native and edge < max(original.shape[:2])

        def read(y0: int, x0: int, y1: int, x1: int) -> np.ndarray:
            window = apply_geometry_region(
                base,
                geometry,
                (x0, y0, x1, y1),
                range_cache=self._source_ranges,
                range_cache_key=(source_epoch, edge, working_space),
                parallel=True,
            )
            if reduced:
                window = limit_geometry_overshoot(base, geometry, window, (x0, y0))
            return window

        return output_height, output_width, read

    def geometry_source_tile(
        self,
        kind: PreviewKind,
        long_edge: int,
        adjustments: AdjustmentState,
        rect: tuple[int, int, int, int],
        halo: int = 0,
        is_current: Callable[[], bool] | None = None,
        *,
        display_window: bool = False,
    ) -> tuple[np.ndarray, str, str, dict[str, Any]]:
        """Return one bounded post-geometry source tile and its placement.

        The tile contract of PRD 5.4: the caller names a core output rectangle
        and a halo, and receives back the pixels plus the identity they belong
        to -- source epoch, tier, geometry signature, the full output size, and
        the rectangle actually delivered after clamping.

        The tile is produced by ``apply_geometry_region``, which does not build
        the complete transformed frame.
        """
        edge = max(256, int(long_edge))
        geometry = adjustments.shared.geometry
        signature = geometry.model_dump_json()
        halo = max(0, int(halo))

        # Automatic editing zooms can stop at hundreds of distinct scales.
        # For index-only geometry, resize just the source window instead of
        # developing and persisting a new full-photo mip at each stop.
        bounded_resize = False
        if display_window and geometry_resample_stage(geometry) == "index":
            with self._lock:
                native, working_space = self._native_geometry_source(kind, adjustments)
                source_epoch = self._source_epoch
            bounded_resize = edge < max(native.shape[:2])
        if bounded_resize:
            base_width, base_height = downsample_target_dimensions(native.shape[1], native.shape[0], edge)
        else:
            base, working_space, native, source_epoch = self._geometry_input(kind, edge, adjustments, is_current)
            base_height, base_width = base.shape[:2]

        output_width, output_height = geometry_output_dimensions(base_width, base_height, geometry)
        if max(output_width, output_height) > edge:
            # The whole-frame path would downsample here, and a per-tile
            # downsample does not reproduce a whole-frame one at the edges.
            # Refuse rather than deliver a tile that fails parity.
            raise TileUnavailableError(
                "This geometry needs a post-geometry downsample, which the tile path does not reproduce."
            )

        core = _clamp_output_rect(rect, output_width, output_height)
        haloed = (
            max(0, core[0] - halo),
            max(0, core[1] - halo),
            min(output_width, core[2] + halo),
            min(output_height, core[3] + halo),
        )
        if bounded_resize:
            # The oriented coordinate ramps are views. Only the two opposing
            # corners are sampled to map the display rect to the raw mip grid.
            def bounds(axis):
                count = (base_width, base_height)[axis]
                ramp = np.arange(count)
                if axis == 1:
                    ramp = ramp[:, None]
                oriented = _oriented_view(np.broadcast_to(ramp, (base_height, base_width)), geometry)
                x, y, _, _ = _crop_bounds(oriented.shape[1], oriented.shape[0], geometry)
                a = oriented[y + haloed[1], x + haloed[0]]
                b = oriented[y + haloed[3] - 1, x + haloed[2] - 1]
                return min(a, b), max(a, b) + 1

            left, right = bounds(0)
            top, bottom = bounds(1)
            def current():
                return self._source_epoch == source_epoch and (is_current is None or is_current())
            try:
                window = downsample_image_window(native, (base_width, base_height), (left, top, right, bottom),
                                                 is_current=current)
            except ResizeCancelled as exc:
                raise StaleRender("A newer source replaced this display window.") from exc
            if not current():
                raise StaleRender("A newer source replaced this display window.")
            tile = np.ascontiguousarray(_oriented_view(window, geometry))
        else:
            tile = apply_geometry_region(
                base,
                geometry,
                haloed,
                range_cache=self._source_ranges,
                range_cache_key=(source_epoch, edge, working_space),
                parallel=True,
            )
            if edge < max(native.shape[:2]):
                tile = limit_geometry_overshoot(base, geometry, tile, haloed[:2])
        placement = {
            "source_epoch": source_epoch,
            "geometry_signature": signature,
            "resample_stage": geometry_resample_stage(geometry),
            "working_space": working_space,
            "output_width": output_width,
            "output_height": output_height,
            "core": core,
            "delivered": haloed,
            "halo": halo,
            "long_edge": edge,
            "display_window": bounded_resize,
        }
        return tile, working_space, signature, placement

    def oriented_source_luminance(
        self,
        long_edge: int,
        geometry: GeometryAdjustments,
        rect: tuple[int, int, int, int],
        is_current: Callable[[], bool] | None = None,
    ) -> tuple[np.ndarray, tuple[int, int, int, int], tuple[int, int], int]:
        """Scene luminance of one rectangle of the source before any resampling.

        Export qualifies and composes a mask in source space and warps the
        finished mask, so under straighten or perspective a luminance mask
        cannot be made from the warped picture. Only the quarter turn and the
        flips of ``geometry`` apply here. The values are the ones
        ``_luminance_range`` qualifies.
        """
        edge = max(256, int(long_edge))
        source, _sdr_reference = self._proxies(edge, is_current=is_current)
        with self._lock:
            source_epoch = self._source_epoch
        oriented = _oriented_view(source, geometry)
        height, width = oriented.shape[:2]
        delivered = _clamp_output_rect(rect, width, height)
        block = oriented[delivered[1] : delivered[3], delivered[0] : delivered[2], :3]
        luminance = np.einsum("...c,c->...", block, ACESCG_LUMA, optimize=True)
        return luminance, delivered, (width, height), source_epoch

    def source_pair(self, long_edge: int) -> tuple[np.ndarray, np.ndarray | None]:
        """Return the matched source and authored-SDR proxy inputs used by exporters."""
        return self._proxies(long_edge)

    def geometry_map(
        self,
        adjustments: AdjustmentState,
        long_edge: int,
    ) -> tuple[tuple[float, ...], tuple[float, ...], int, int]:
        edge = max(256, int(long_edge))
        geometry = adjustments.shared.geometry
        key = (edge, geometry.model_dump_json())
        with self._lock:
            cached = self._geometry_maps.get(key)
            if cached is not None:
                self._geometry_maps.move_to_end(key)
                self._touch_ram_locked('_geometry_maps', key)
                return cached
        # The map depends on the level's size, not its pixels, so a size that
        # has no level yet does not have one built to answer this.
        with self._lock:
            level_width, level_height = downsample_target_dimensions(self.image.shape[1], self.image.shape[0], edge)
        result = geometry_coordinate_map(level_width, level_height, geometry)
        output_to_source, source_to_output, output_width, output_height = result
        if max(output_width, output_height) > edge:
            scale = edge / max(output_width, output_height)
            output_width = max(1, int(round(output_width * scale)))
            output_height = max(1, int(round(output_height * scale)))
            result = output_to_source, source_to_output, output_width, output_height
        with self._lock:
            self._geometry_maps[key] = result
            self._geometry_maps.move_to_end(key)
            self._touch_ram_locked('_geometry_maps', key)
            while len(self._geometry_maps) > 8:
                self._geometry_maps.popitem(last=False)
            self._rebalance_locked()
        return result

    def hsl_stage_input(self, adjustments: AdjustmentState, edge: int, lane: PreviewKind, *,
                        denoise_controls=None, micro_preview=None, want_shared_hsl=False):
        from .hsl_sampling import capture_stage_input, stage_input_signature
        lane = PreviewKind(lane)
        epoch = self.source_epoch
        micro_key = None
        if micro_preview is not None:
            from .denoise_micro_grain import MicroGrainControls

            frame, controls = micro_preview
            source, micro_key = self.micro_preview_source(
                frame, MicroGrainControls.from_settings(controls), edge, None,
                geometry_for_hsl=self._micro_hsl_geometry(adjustments, lane) if want_shared_hsl else None,
            )
        with self._lock:
            if epoch != self._source_epoch:
                raise StaleRender("The HSL sample source changed.")
            context = self.color_context
            key = (epoch, edge, lane.value, repr(context.cache_key),
                   adjustments.shared.geometry.model_dump_json(),
                   json.dumps(stage_input_signature(adjustments, lane), separators=(",", ":")),
                   denoise_controls.model_dump_json() if denoise_controls is not None else None, micro_key)
            cached = self._hsl_inputs.get(key)
            if cached is not None:
                self._touch_ram_locked('_hsl_inputs', key)
                return cached
            if micro_preview is None:
                source, reference = self._proxies_locked(edge)
            else:
                reference = None  # Authored SDR does not use the Bayer source.
            scale = min(1.0, edge / max(self.image.shape[:2]))
        source_filter = (self.proxy_denoise_filter(adjustments, edge, denoise_controls, epoch=epoch, usage="HSL sampling")
                         if denoise_controls is not None else None)
        pixels = capture_stage_input(source, adjustments, lane, reference=reference,
                                     color_context=context, source_pixel_scale=scale, source_filter=source_filter)
        pixels.setflags(write=False)
        with self._lock:
            if epoch == self._source_epoch:
                for previous in list(self._hsl_inputs):
                    if previous[2] == lane.value:
                        del self._hsl_inputs[previous]
                self._hsl_inputs[key] = pixels
                self._touch_ram_locked('_hsl_inputs', key)
                self._rebalance_locked()
        return pixels

    def _hue_stage(self, adjustments: AdjustmentState, edge: int, lane: PreviewKind):
        """Shared selection prepared from the lane's HSL stage input at ``edge``,
        with the geometry-fixed frame it belongs to. Keyed by every setting."""
        from .hsl_sampling import capture_stage_input
        from .hue_mask import prepare_stage_input
        if lane == PreviewKind.SDR and adjustments.sdr.linked_to_hdr:
            lane = PreviewKind.HDR
        key = (self._source_epoch, edge, PreviewKind(lane).value, adjustment_signature(adjustments),
               repr(self.color_context.cache_key))
        with self._lock:
            cached = self._hue_stages.get(key)
            if cached is not None:
                self._hue_stages.move_to_end(key)
                self._touch_ram_locked('_hue_stages', key)
                return cached
            source, reference = self._proxies_locked(edge)
        scale = min(1.0, edge / max(self.image.shape[:2]))
        pixels = capture_stage_input(source, adjustments, PreviewKind(lane), reference=reference,
                                     color_context=self.color_context, source_pixel_scale=scale)
        fixed = apply_geometry(source, adjustments.shared.geometry)
        result = (prepare_stage_input(pixels, PreviewKind(lane), scale), fixed)
        with self._lock:
            self._hue_stages[key] = result
            self._touch_ram_locked('_hue_stages', key)
            while len(self._hue_stages) > 2:
                self._hue_stages.popitem(last=False)
            self._rebalance_locked()
        return result

    def _hue_mask(self, adjustments, expression, edge, lane, *, spatial_only):
        """A mask with hue leaves, compiled on the geometry-fixed frame."""
        from .hue_mask import stage
        from .local_adjustments import compile_preview_mask, compile_spatial_preview_mask
        prepared, fixed = self._hue_stage(adjustments, edge, lane)
        with stage(prepared):
            compile = compile_spatial_preview_mask if spatial_only else compile_preview_mask
            return downsample_image(compile(fixed, expression, adjustments.shared.geometry), edge)

    def compiled_local_mask(
        self,
        adjustments: AdjustmentState,
        local_adjustment: LocalAdjustment,
        long_edge: int,
        *,
        spatial_only: bool = False,
        lane: PreviewKind = PreviewKind.HDR,
    ) -> np.ndarray:
        edge = max(256, int(long_edge))
        from .local_adjustments import has_hue_mask
        if has_hue_mask(local_adjustment.mask):
            # Selected from the lane's picture just before HSL. Mask requests
            # carry no lane, so they use HDR; renders evaluate their own lane.
            return np.rint(np.clip(self._hue_mask(adjustments, local_adjustment.mask, edge, lane,
                                                  spatial_only=spatial_only), 0, 255)).astype(np.uint8)
        with mask_cache_lock(self._lock):
            source_epoch = self._source_epoch
            with mask_phase("source"):
                source, _sdr_reference = self._proxies_locked(edge)
        # The overlay remains inspectable while the adjustment is bypassed.
        # Rendering filters disabled/zero-opacity locals, so compile an enabled
        # view of this one mask without changing the persisted adjustment.
        mask_source = local_adjustment.model_copy(update={"enabled": True, "opacity": 1.0})
        masks = self._compiled_masks(
            source,
            adjustments,
            [mask_source],
            edge,
            source_epoch=source_epoch,
        )
        assert masks is not None
        mask = masks[local_adjustment.id]
        if spatial_only or mask_influence_opacity(local_adjustment.mask) >= 1.0:
            return downsample_image(mask, edge)
        # The compatibility/influence endpoint remains byte-identical to the
        # authoritative evaluator. Interactive GPU clients request spatial_only
        # and keep the reusable base texture resident instead.
        return downsample_image(
            compile_geometry_fixed_mask(source, local_adjustment.mask, adjustments.shared.geometry), edge)

    def local_mask_region_plan(self, adjustments, expression, long_edge, rect, *, bounded_fallback=False):
        from .local_adjustments import MASK_REGION_CHUNK_PIXELS, has_hue_mask, hue_region_margin, mask_region_margin

        long_edge = max(256, int(long_edge))
        source_height, source_width = self.image.shape[:2]
        width, height = downsample_target_dimensions(source_width, source_height, long_edge)
        size = geometry_output_dimensions(width, height, adjustments.shared.geometry)
        if max(size) > long_edge:
            return None
        left, top, right, bottom = rect
        area = max(0, min(size[0], right) - left) * max(0, min(size[1], bottom) - top)
        if not area:
            return size, "empty", 0, 0, None, None, 0
        leaf = expression.leaf
        if (expression.operator == "leaf" and leaf is not None and leaf.type == "brush"
                and (leaf.mask_feather > 0.0 or leaf.mask_shift_edge != 0.0)
                and geometry_resample_stage(adjustments.shared.geometry) == "index"):
            # This brush needs the whole mask's normalization, not its RGB
            # source. Use the existing strips even when the colour mip is cold.
            return size, "brush-strips", 0, 0, None, None, area * 24 + width * 256 * 64
        scale = min(1.0, long_edge / max(source_width, source_height))
        resident_mip = disk_mip = None
        mip_scratch = 0
        if scale < 1:
            with mask_cache_lock(self._lock):
                if self.mip_store is None or self.source_identity is None:
                    resident_mip = self._source_proxies.get(long_edge)
                else:
                    resident_mip = self.mip_store.peek_level(self.source_identity, long_edge)
                    if resident_mip is None and self.mip_store.has_disk_level(self.source_identity, long_edge):
                        disk_mip = (self.mip_store, self.source_identity)
            if disk_mip is not None:
                mip_scratch = width * height * 12 + _SOURCE_MIP_HEADER.size + 1
            elif resident_mip is None:
                mip_scratch = source_width * source_height * 12 + width * height * 24
        if has_hue_mask(expression):
            method = "hue"
            margin = hue_region_margin(expression, adjustments, scale, max(size))
            if margin is None:
                return None
        else:
            method = "spatial"
            index_geometry = geometry_resample_stage(adjustments.shared.geometry) == "index"
            margin = mask_region_margin(expression, max(width, height)) if index_geometry else None
            if margin is None:
                if not bounded_fallback and not (index_geometry and (scale == 1 or resident_mip is not None or disk_mip is not None)):
                    return None
                return size, "strips", 0, 0, resident_mip, disk_mip, area * 24 + width * 256 * 64 + mip_scratch
        block = max(256, int(MASK_REGION_CHUNK_PIXELS**.5) - 2 * margin)
        working_width = min(max(width, height), min(block, right - left) + 2 * margin + 32)
        working_height = min(max(width, height), min(block, bottom - top) + 2 * margin + 32)
        def node_count(node):
            return 1 + sum(node_count(child) for child in node.children)
        scratch = working_width * working_height * (
            (128 if method == "hue" else 56) + (0 if method == "hue" and expression.operator == "leaf" else 8 * node_count(expression))
        )
        return size, method, margin, block, resident_mip, disk_mip, area + scratch + mip_scratch

    def compiled_local_mask_region(
        self,
        adjustments: AdjustmentState,
        local_adjustment: LocalAdjustment,
        long_edge: int,
        rect: tuple[int, int, int, int],
        *, bounded_fallback: bool = False, plan=None,
    ) -> tuple[np.ndarray, tuple[int, int]] | None:
        """The spatial mask for one output rectangle, or ``None`` when it needs the whole image.

        A mask that depends only on a pixel or a bounded neighbourhood is
        evaluated for the rectangle alone, so a magnified view pays for what is
        on screen. Nothing is cached here: the renderer keeps the tiles it was
        sent, and a whole-image compile of the same mask is never started.
        """
        from .local_adjustments import compile_hue_mask_region

        edge = max(256, int(long_edge))
        expression = local_adjustment.mask
        plan = plan or self.local_mask_region_plan(adjustments, expression, edge, rect, bounded_fallback=bounded_fallback)
        if plan is None:
            return None
        size, method, margin, block, resident_mip, disk_mip, _ = plan
        left, top, right, bottom = rect
        if method == "empty":
            return np.empty((0, 0), dtype=np.uint8), size
        right, bottom = min(right, size[0]), min(bottom, size[1])
        if method == "brush-strips":
            source_height, source_width = self.image.shape[:2]
            width, height = downsample_target_dimensions(source_width, source_height, edge)
            # Brush evaluation only reads the dimensions and coordinates.
            source = np.broadcast_to(np.float32(0), (height, width, 3))
        else:
            with mask_cache_lock(self._lock):
                with mask_phase("source"):
                    if resident_mip is not None:
                        source = resident_mip
                    elif disk_mip is not None:
                        store, identity = disk_mip
                        source, state = store.level(identity, edge, self.image, persist=False, cached_only=True)
                        self._source_level_states[edge] = state
                    else:
                        source = self._source_level_locked(edge, PreviewKind.HDR, persist=False)
                    scale = min(1.0, edge / max(self.image.shape[:2]))
                    context = self.color_context
        with mask_phase("compute"):
            geometry = adjustments.shared.geometry
            if method in {"strips", "brush-strips"}:
                with TemporaryDirectory(prefix="viewport-mask-", dir=proof_scratch_root()) as directory:
                    mask = compile_geometry_fixed_mask_to_frame(
                        source, expression, geometry, Path(directory) / "mask.u8",
                        spatial_only=True, viewport=(left, top, right, bottom),
                    )
                return mask, size
            mask = np.empty((bottom - top, right - left), dtype=np.uint8)
            for row in range(top, bottom, block):
                for column in range(left, right, block):
                    mask_checkpoint()
                    end_x, end_y = min(right, column + block), min(bottom, row + block)
                    window = (column, row, end_x, end_y)
                    if method == "hue":
                        pixels = compile_hue_mask_region(source, expression, adjustments, context, scale, size, window, margin)
                    else:
                        pixels, _ = compile_geometry_fixed_mask_region(source, expression, geometry, window, spatial_only=True)
                    mask[row - top:end_y - top, column - left:end_x - left] = pixels
            return mask, size

    def compiled_mask_draft(
        self,
        adjustments: AdjustmentState,
        expression: MaskExpression,
        long_edge: int,
    ) -> np.ndarray:
        """Compile an uncommitted mask with the exact settled-render pipeline."""
        from .local_adjustments import has_hue_mask
        edge = max(256, int(long_edge))
        if has_hue_mask(expression):
            return self._hue_mask(adjustments, expression, edge, PreviewKind.HDR, spatial_only=False)
        source, _sdr_reference = self._proxies(edge)
        return downsample_image(compile_geometry_fixed_mask(source, expression, adjustments.shared.geometry), edge)

    def sample_hue(self, adjustments, points, long_edge, lane: PreviewKind = PreviewKind.HDR):
        """Pick a hue from the picture the hue mask selects from (before HSL)."""
        from .color import linear_srgb_to_acescg
        from .hsl_sampling import capture_stage_input
        from .local_adjustments import sample_hue_range
        edge = max(256, int(long_edge))
        source, reference = self._proxies(edge)
        pixels = capture_stage_input(source, adjustments, PreviewKind(lane), reference=reference,
                                     color_context=self.color_context,
                                     source_pixel_scale=min(1.0, edge / max(self.image.shape[:2])))
        if PreviewKind(lane) == PreviewKind.SDR:
            pixels = linear_srgb_to_acescg(pixels)
        return sample_hue_range(pixels, points)

    def sample_luminance(
        self,
        adjustments: AdjustmentState,
        points: list[MaskPoint],
        long_edge: int,
    ) -> tuple[float, float, float, int]:
        """Sample the same fixed ACEScg source used by content masks."""
        edge = max(256, int(long_edge))
        source, _sdr_reference = self._proxies(edge)
        fixed_source = downsample_image(apply_geometry(source, adjustments.shared.geometry), edge)
        return sample_luminance_evs(fixed_source, points)

    def _acquire_frame_flight(
        self,
        key: tuple[object, ...],
        flight_key: tuple[object, ...],
        is_current: Callable[[], bool] | None,
        *,
        record_diagnostics: bool = True,
    ) -> tuple[np.ndarray | None, Event | None]:
        """Return a cached frame, or take this key's single flight.

        Both the whole-frame and strip paths acquire through here, so a
        concurrent request on either path waits for the one that is building
        instead of rendering the same key twice. The caller that receives the
        flight owns detaching and setting it.
        """
        waited_flight = None
        while True:
            with self._lock:
                cached = self._frames.get(key)
                if cached is not None:
                    if record_diagnostics:
                        self._hits += 1
                    self._frames.move_to_end(key)
                    self._touch_ram_locked('_frames', key)
                    return cached, None
                if is_current is not None and not is_current():
                    self._stale_cancellations += 1
                    raise StaleRender("A newer adjustment replaced this render.")
                flight = self._inflight.get(flight_key)
                if flight is None:
                    flight = Event()
                    self._inflight[flight_key] = flight
                    if record_diagnostics:
                        self._misses += 1
                    return None, flight
                if flight is not waited_flight:
                    self._singleflight_waits += 1
                    waited_flight = flight
            # Obsolete waiters must not depend on a still-valid owner's
            # completion to notice cancellation. The owner remains shared.
            flight.wait(0.05)

    def _compact_grain_base(self, source, geometry, controls, authored, key, is_current, *, long_edge, model_for=None):
        """Denoise native, post-geometry pixels then reduce for a creative guide."""
        from .denoise_adaptive import AdaptiveControls, estimate_adaptive_model, serial_estimation_scratch_bytes
        from .denoise_grain import resolve_grain_bands, serial_grain_scratch_bytes
        from .grain_work import render_work
        from .hsl_selection import compact_frame_source, native_frame_source

        epoch = key[0]

        def current():
            return self.source_epoch == epoch and (is_current is None or is_current())

        def check():
            if not current():
                raise StaleRender("A newer source replaced this creative guide.")

        while not self._hsl_grain_lock.acquire(timeout=.05):
            check()
        try:
            check()
            with self._lock:
                cached = self._hsl_grain_bases.get(key)
                if cached is not None:
                    self._hsl_grain_bases.move_to_end(key)
                    self._touch_ram_locked('_hsl_grain_bases', key)
                    return cached
            width, height = geometry_output_dimensions(source.shape[1], source.shape[0], geometry)
            channels = source.shape[2]
            recipe = AdaptiveControls(**controls.model_dump())
            calibration_shape = (height, width) if authored else source.shape[:2]
            target_width, target_height = downsample_target_dimensions(width, height, long_edge)
            # Separable resize keeps one horizontal intermediate and one
            # local-range reduction at a time, plus compact output planes.
            resize_bytes = 8 * height * target_width + 8 * max(height, width) * 128 + 32 * target_height * target_width
            geometry_bytes = (0 if geometry_resample_stage(geometry) == "index" else
                              8 * source.shape[0] * source.shape[1] + 4 * channels * 3 * min(64, height) * width)
            scratch_bytes = 8 * 1024**2 + max(
                serial_estimation_scratch_bytes(*calibration_shape),
                serial_grain_scratch_bytes(height, width, channels, recipe), resize_bytes, geometry_bytes,
            )
            lease = (self._ram_key, "hsl-native-grain")
            if not app_memory.admit(lease, scratch_bytes, refresh=True, scoped=True)["granted"]:
                raise StaleRender("Waiting for memory to prepare the full-picture creative guide.")
            try:
                # The app never owns a dirty full-frame output mapping.
                # Only the compact reduction survives this operation or a grade edit.
                with (TemporaryDirectory(prefix="hsl-clean-grain-", dir=proof_scratch_root()) as scratch,
                      render_work(current),
                      native_frame_source(source, geometry, is_current=current) as pixels):
                    measurement = pixels if authored else source
                    model = model_for(pixels) if model_for is not None else self.cpu_denoise_model(
                        epoch=epoch, authored=authored, geometry=geometry if authored else GeometryAdjustments(),
                        size=measurement.shape[:2], processing_size="native", usage="CPU HSL map",
                        measure=lambda: estimate_adaptive_model(measurement, workers=1),
                        floor=None if authored else self.pre_tca_noise_floor,
                    )
                    check()
                    output = DeliveryFrame(Path(scratch) / "grain.rgb", pixels.shape)
                    output.write(resolve_grain_bands(pixels, model, recipe, check=check))
                    with output.map("r") as mapped:
                        reduced = compact_frame_source(mapped, long_edge=long_edge, is_current=current)
                        # A small picture needs no resize, so own its pixels before closing the map.
                        if reduced is mapped:
                            reduced = np.array(mapped, copy=True)
                        scale = max(reduced.shape[:2]) / max(pixels.shape[:2])
            finally:
                app_memory.admit(lease, 0, release=True)
            check()
            result = reduced, scale
            with self._lock:
                if self._source_epoch == epoch:
                    self._hsl_grain_bases[key] = result
                    # Keep one compact source for each rendition, under the
                    # same working-cache admission as other Grade surfaces.
                    if len(self._hsl_grain_bases) > 2:
                        self._hsl_grain_bases.popitem(last=False)
                    self._touch_ram_locked('_hsl_grain_bases', key)
                    self._rebalance_locked()
            return result
        finally:
            self._hsl_grain_lock.release()

    def _preview_hsl_map(self, adjustments, kind, epoch, is_current, *,
                         denoise_controls=None, micro_preview=None, cached_micro=None):
        from .hsl_sampling import stage_input_signature
        from .hsl_selection import FRAME_MAP_EDGE, build_frame_maps, frame_map_recipes

        lane = PreviewKind.HDR if kind == PreviewKind.HDR or adjustments.sdr.linked_to_hdr else PreviewKind.SDR
        recipes = frame_map_recipes(getattr(adjustments, lane.value))
        if not recipes:
            return None
        geometry = adjustments.shared.geometry
        with self._lock:
            source, reference, context = self.image, self.sdr_reference_image, self.color_context
        authored = lane == PreviewKind.SDR and adjustments.sdr.use_authored_base and reference is not None
        base = reference if authored else source
        native_edge = max(geometry_output_dimensions(base.shape[1], base.shape[0], geometry))
        edge = FRAME_MAP_EDGE
        controls_key = None if denoise_controls is None else denoise_controls.model_dump_json()
        clean_grain = (micro_preview is None and cached_micro is None and denoise_controls is not None
                       and denoise_controls.method == "clean_grain" and denoise_controls.amount > 0
                       and (denoise_controls.luminance or denoise_controls.color_noise))
        grain_key = (epoch, authored, geometry.model_dump_json(), controls_key) if clean_grain else None
        guide = None
        micro = (micro_preview is not None or cached_micro is not None) and not authored
        preparation = grain_key if clean_grain else controls_key
        if micro:
            if cached_micro is not None:
                micro_key = self._micro_hsl_base_key(cached_micro[1], geometry)
            else:
                from .denoise_micro_grain import MicroGrainControls

                frame, controls = micro_preview
                if not isinstance(controls, MicroGrainControls):
                    controls = MicroGrainControls.from_settings(controls)
                guide, micro_key = self.micro_preview_source(
                    frame, controls, edge, is_current, geometry_for_hsl=geometry, hsl_only=True,
                )
            preparation = ("micro", micro_key)
        key = (epoch, lane.value, repr(context.cache_key), geometry.model_dump_json(),
               json.dumps(stage_input_signature(adjustments, lane), separators=(",", ":")),
               tuple((tuple(r.model_dump_json() for r in recipe.ranges), recipe.edge_feather) for recipe in recipes),
               preparation)
        with self._lock:
            cached = self._hsl_maps.get(key)
            if cached is not None:
                self._touch_ram_locked('_hsl_maps', key)
                return cached
            if micro and cached_micro is not None:
                guide = self._micro_hsl_bases.get(micro_key)
                if guide is None:
                    # Scopes and Navigate must not start a full Bayer render.
                    # The foreground Preview will publish the matching guide.
                    raise MicroScopeSourceUnavailable()
        try:
            if clean_grain:
                reduced, scale = self._compact_grain_base(base, geometry, denoise_controls, authored,
                                                          grain_key, is_current, long_edge=edge)
                maps = build_frame_maps(reduced, reduced if authored else None, adjustments, lane, context, scale,
                                        is_current=is_current)
            elif micro:
                scale = max(guide.shape[:2]) / native_edge
                maps = build_frame_maps(guide, None, adjustments, lane, context, scale, is_current=is_current)
            else:
                source_filter = (self.proxy_denoise_filter(adjustments, edge, denoise_controls, epoch=epoch,
                    usage="CPU HSL map", is_current=is_current) if denoise_controls is not None else None)
                maps = build_frame_maps(source, reference, adjustments, lane, context, 1.0, geometry_fixed=False,
                                        source_filter=source_filter, is_current=is_current)
        except ResizeCancelled as exc:
            raise StaleRender("A newer adjustment replaced this HSL map.") from exc
        if maps is not None:
            with self._lock:
                if epoch == self._source_epoch and (is_current is None or is_current()):
                    self._hsl_maps.clear()
                    self._hsl_maps[key] = maps
                    self._touch_ram_locked('_hsl_maps', key)
                    self._rebalance_locked()
        return maps

    def _preview_bloom_map(self, adjustments, kind, local_adjustments, epoch, is_current,
                           *, denoise_controls=None, micro_preview=None, cached_micro=None, hsl_map=None, frame=None):
        from .adjustments import _film_diagnostic_map_active, apply_fixed_source_adjustments
        from .bloom import (BLOOM_SOURCE_LONG_EDGE, bloom_is_active, bloom_prefix_adjustments, build_bloom_map,
                            compact_bloom_source, downsample_local_masks)

        lane = PreviewKind.HDR if kind == PreviewKind.HDR or adjustments.sdr.linked_to_hdr else PreviewKind.SDR
        branch = getattr(adjustments, lane.value)
        if not bloom_is_active(branch) or _film_diagnostic_map_active(branch):
            return None
        edge = BLOOM_SOURCE_LONG_EDGE
        geometry = adjustments.shared.geometry
        if micro_preview is not None:
            from .denoise_micro_grain import MicroGrainControls
            from .models import DenoiseLiveControls

            frame, controls = micro_preview
            if not isinstance(controls, MicroGrainControls):
                controls = MicroGrainControls.from_settings(controls)
            denoise_controls = DenoiseLiveControls(method="micro_grain", micro_luminance=controls.luminance,
                                                   micro_color=controls.color, micro_detail=controls.detail)
        if cached_micro is not None and frame is None:
            # Background Navigate only has the held Micro Grain level and
            # must not start a native Bayer reconstruction.
            key = self._micro_hsl_base_key(cached_micro[1], geometry)
            with self._lock:
                source = self._micro_hsl_bases.get(key)
            if source is None:
                source = compact_bloom_source(cached_micro[0], geometry, is_current=is_current)
            space = "acescg"
        else:
            source, space, _ = self.compact_bloom_source(lane, adjustments, is_current, frame=frame,
                                                         controls=denoise_controls)
        if local_adjustments:
            mask_source, _ = self._proxies(edge, is_current=is_current)
            masks = self._compiled_masks(mask_source, adjustments, local_adjustments, edge, source_epoch=epoch)
            masks = downsample_local_masks(masks, source.shape[1], source.shape[0])
        else:
            masks = None
        native = self.native_geometry_size(lane, adjustments)
        pixels = apply_fixed_source_adjustments(
            source, bloom_prefix_adjustments(adjustments, lane), lane,
            fixed_sdr_reference=source if space == "linear-srgb" else None, local_adjustments=local_adjustments,
            compiled_local_masks=masks, color_context=self.color_context,
            source_pixel_scale=min(1.0, max(source.shape[:2]) / max(native)),
            include_grain=False, include_output_highlight_compression=False, apply_output_clamp=False,
            hsl_map=hsl_map,
        )
        return build_bloom_map(pixels, branch.bloom, lane)

    def adjusted_frame(
        self,
        adjustments: AdjustmentState,
        kind: PreviewKind,
        long_edge: int,
        is_current: Callable[[], bool] | None = None,
        local_adjustments: list[LocalAdjustment] | None = None,
        _record_diagnostics: bool = True,
        *, denoise_controls=None, micro_preview=None, scope_source=False, cached_micro=None, prioritize_micro=True,
        bloom_frame=None,
    ) -> np.ndarray:
        edge = max(256, int(long_edge))
        with self._lock:
            source_epoch = self._source_epoch
        signature = adjustment_signature(adjustments) + local_adjustment_signature(local_adjustments) + repr(self.color_context.cache_key)
        if denoise_controls is not None:
            signature += denoise_controls.model_dump_json()
        if micro_preview is not None:
            from .denoise_micro_grain import MicroGrainControls

            frame, controls = micro_preview
            source, micro_key = self.micro_preview_source(
                frame, MicroGrainControls.from_settings(controls), edge, is_current, foreground=prioritize_micro,
                geometry_for_hsl=self._micro_hsl_geometry(adjustments, kind),
            )
            signature += repr(("micro", micro_key))
        elif cached_micro is not None:
            source, micro_key = cached_micro
            signature += repr(("micro", micro_key))
        key = (source_epoch, kind.value, edge, signature)
        flight_key = ("frame", *key)
        cached, flight = self._acquire_frame_flight(
            key, flight_key, is_current, record_diagnostics=_record_diagnostics
        )
        if cached is not None:
            return cached
        assert flight is not None
        try:
            if cached_micro is not None:
                try:
                    source = downsample_image(source, edge, is_current=is_current, bounded=True)
                except ResizeCancelled as exc:
                    raise StaleRender("A newer scope request replaced this one.") from exc
            if scope_source and cached_micro is None:
                source, sdr_reference = self._scope_proxies(edge, source_epoch, is_current)
            else:
                with self._lock:
                    if micro_preview is None and cached_micro is None:
                        source, sdr_reference = self._proxies_locked(edge)
                    elif kind == PreviewKind.SDR and self.sdr_reference_image is not None and adjustments.sdr.use_authored_base:
                        sdr_reference = self._source_level_locked(edge, PreviewKind.SDR)
                    else:
                        sdr_reference = None
            compiled_masks = self._compiled_masks(
                source,
                adjustments,
                local_adjustments,
                edge,
                source_epoch=source_epoch,
                scope_source=scope_source,
            )
            from .grain_work import render_work
            source_filter = (self.proxy_denoise_filter(adjustments, edge, denoise_controls, epoch=source_epoch,
                                                       usage="CPU preview", is_current=is_current)
                             if denoise_controls is not None else None)

            scale = min(1.0, edge / max(self.image.shape[:2]))
            with render_work(is_current):
                clarity_field = self.clarity_field(kind, adjustments, is_current=is_current)
                hsl_map = self._preview_hsl_map(
                    adjustments, kind, source_epoch, is_current, denoise_controls=denoise_controls,
                    micro_preview=micro_preview, cached_micro=cached_micro,
                )
                bloom_map = self._preview_bloom_map(
                    adjustments, kind, local_adjustments, source_epoch, is_current,
                    denoise_controls=denoise_controls, micro_preview=micro_preview, cached_micro=cached_micro,
                    hsl_map=hsl_map, frame=bloom_frame,
                )
                # Reuse the reduced Micro source, but keep SDR finishing
                # intermediates in strips when the grade supports exact strips.
                if ((micro_preview is not None or cached_micro is not None) and kind == PreviewKind.SDR
                        and sdr_reference is None and not adjustments.sdr.linked_to_hdr
                        and (not adjustments.sdr.film_look_section_enabled or adjustments.sdr.film_look == FilmLookAdjustments())
                        and (not adjustments.sdr.vignette_section_enabled or adjustments.sdr.vignette.amount == 0)
                        and not adjustments.sdr.black_and_white_section_enabled
                        and geometry_resample_stage(adjustments.shared.geometry) == "index"
                        and not strip_execution_refusals(
                            adjustments, kind, local_adjustments=local_adjustments,
                            denoise_active=source_filter is not None, source_width=source.shape[1],
                            source_height=source.shape[0], long_edge=edge,
                        )):
                    try:
                        processed, _ = render_in_strips(
                            source, adjustments, kind, sdr_reference_image=sdr_reference,
                            color_context=self.color_context, source_pixel_scale=scale,
                            long_edge=edge, is_current=is_current, bloom_map=bloom_map, hsl_map=hsl_map,
                            clarity_field=clarity_field,
                        )
                    except StripCancelled as exc:
                        with self._lock:
                            self._stale_cancellations += 1
                        raise StaleRender("A newer adjustment replaced this render.") from exc
                else:
                    processed = apply_adjustments(
                        source,
                        adjustments,
                        kind,
                        sdr_reference_image=sdr_reference,
                        local_adjustments=local_adjustments,
                        compiled_local_masks=compiled_masks,
                        color_context=self.color_context,
                        source_pixel_scale=scale,
                        source_filter=source_filter, bloom_map=bloom_map, hsl_map=hsl_map, clarity_field=clarity_field,
                    )
            processed = downsample_image(processed, edge)
            if is_current is not None and not is_current():
                with self._lock:
                    self._stale_cancellations += 1
                raise StaleRender("A newer adjustment replaced this render.")
            processed.setflags(write=False)
            with self._lock:
                if self._source_epoch != source_epoch:
                    raise StaleRender("The preview source changed.")
                if self._store_derived_locked('_frames', key, processed, protect_micro=(
                    scope_source or (micro_preview is not None and micro_key in self._micro_previews)
                )):
                    self._touch_ram_locked('_frames', key)
                    self._evict_locked()
        finally:
            with self._lock:
                # Invalidation may have removed this flight and a newer caller
                # may already own the same key. Only detach our own event.
                if self._inflight.get(flight_key) is flight:
                    self._inflight.pop(flight_key, None)
                flight.set()
        return processed

    def adjusted_frame_in_strips(
        self,
        adjustments: AdjustmentState,
        kind: PreviewKind,
        long_edge: int,
        is_current: Callable[[], bool] | None = None,
        local_adjustments: list[LocalAdjustment] | None = None,
        denoise_active: bool = False,
        budget_bytes: int = DEFAULT_STRIP_BUDGET_BYTES,
    ) -> tuple[np.ndarray, StripReport]:
        """Produce the same frame ``adjusted_frame`` does, through the bounded path.

        Shares the frame cache and single-flight with ``adjusted_frame`` under
        the same key, so the two are interchangeable to every consumer:
        whichever runs first, the other waits for or finds its result. It
        raises ``StripExecutionRefused`` for a graph the strip path cannot
        reproduce exactly, and the caller decides whether to fall back -- this
        method never silently renders whole-frame instead.
        """
        edge = max(256, int(long_edge))
        with self._lock:
            source_epoch = self._source_epoch
        signature = (
            adjustment_signature(adjustments)
            + local_adjustment_signature(local_adjustments)
            + repr(self.color_context.cache_key)
        )
        key = (source_epoch, kind.value, edge, signature)

        source, sdr_reference = self._proxies(edge)
        refusals = strip_execution_refusals(
            adjustments,
            kind,
            local_adjustments=local_adjustments,
            denoise_active=denoise_active,
            source_width=source.shape[1],
            source_height=source.shape[0],
            long_edge=edge,
        )
        if refusals:
            raise StripExecutionRefused(refusals)

        flight_key = ("frame", *key)
        cached, flight = self._acquire_frame_flight(key, flight_key, is_current)
        if cached is not None:
            from .cpu_strips import plan_strips
            from .scopes import scope_peak_value

            plan = plan_strips(cached.shape[1], cached.shape[0], budget_bytes=budget_bytes)
            with self._lock:
                peak = self._frame_scope_peaks.get(key)
            passes = ("cached",)
            if peak is None:
                # `_frames` is shared with `adjusted_frame`, which never
                # measures a peak, so a hit can land on a frame this path did
                # not render. Measure it now, one strip at a time out of the
                # frame already in hand, rather than return a bounded response
                # that cannot say what it presented.
                peak = 0.0
                for top, bottom in plan.strips:
                    peak = max(peak, scope_peak_value(cached[top:bottom], kind, self.color_context))
                passes = ("cached", "scope-peak")
                with self._lock:
                    if key in self._frames:
                        self._frame_scope_peaks[key] = peak
            return cached, StripReport(plan=plan, passes=passes, scope_peak_value=peak)

        assert flight is not None
        try:
            hsl_map = self._preview_hsl_map(adjustments, kind, source_epoch, is_current)
            bloom_map = self._preview_bloom_map(adjustments, kind, local_adjustments, source_epoch, is_current,
                                                hsl_map=hsl_map)
            processed, report = render_in_strips(
                source,
                adjustments,
                kind,
                sdr_reference_image=sdr_reference,
                color_context=self.color_context,
                source_pixel_scale=min(1.0, edge / max(self.image.shape[:2])),
                long_edge=edge,
                local_adjustments=local_adjustments,
                denoise_active=denoise_active,
                budget_bytes=budget_bytes,
                is_current=is_current, bloom_map=bloom_map, hsl_map=hsl_map,
                clarity_field=self.clarity_field(kind, adjustments, is_current=is_current),
            )
            with self._lock:
                self._frames[key] = processed
                self._touch_ram_locked('_frames', key)
                if report.scope_peak_value is not None:
                    self._frame_scope_peaks[key] = float(report.scope_peak_value)
                self._evict_locked()
        except StripCancelled as exc:
            with self._lock:
                self._stale_cancellations += 1
            raise StaleRender("A newer adjustment replaced this render.") from exc
        finally:
            with self._lock:
                # Invalidation may have removed this flight and a newer caller
                # may already own the same key. Only detach our own event.
                if self._inflight.get(flight_key) is flight:
                    self._inflight.pop(flight_key, None)
            flight.set()
        return processed, report

    def scope_result(
        self,
        adjustments: AdjustmentState,
        kind: PreviewKind,
        long_edge: int,
        mode: str,
        bins: int,
        columns: int,
        max_nits: int = 4000,
        is_current: Callable[[], bool] | None = None,
        local_adjustments: list[LocalAdjustment] | None = None,
        channel_names: tuple[str, ...] | None = None,
        scope_region: tuple[float, float, float, float] | None = None,
        *, micro_preview=None, denoise_controls=None, bloom_frame=None, display_peak_nits: float = 1000.0,
    ) -> Any:
        """Return a cached, single-flight scope payload for the adjusted proxy."""
        edge = max(256, int(long_edge))
        with self._lock:
            source_epoch = self._source_epoch
            cached_micro = self.cached_micro_preview_source(*micro_preview, edge) if micro_preview is not None else None
        signature = adjustment_signature(adjustments) + local_adjustment_signature(local_adjustments) + repr(self.color_context.cache_key)
        if denoise_controls is not None:
            signature += denoise_controls.model_dump_json()
        if cached_micro is not None:
            source, micro_key = cached_micro
            edge = min(edge, micro_key[-1])
            signature += repr(("micro", micro_key))
        requested_channels = tuple(channel_names or ("R", "G", "B", "Y"))
        region_key = tuple(round(float(value), 6) for value in scope_region) if scope_region is not None else None
        key = (source_epoch, kind.value, edge, signature, mode, int(bins), int(columns), int(max_nits), requested_channels, region_key)
        if kind == PreviewKind.HDR:
            key += (display_peak_nits,)
        flight_key = ("scope", *key)
        while True:
            with self._lock:
                if self._source_epoch != source_epoch or (cached_micro is not None and self._micro_source_epoch != micro_key[0]):
                    raise StaleRender("The scope source changed.")
                cached = self._scopes.get(key)
                if cached is not None:
                    self._hits += 1
                    self._scopes.move_to_end(key)
                    self._touch_ram_locked('_scopes', key)
                    return cached.model_copy(deep=True)
                if is_current is not None and not is_current():
                    self._stale_cancellations += 1
                    raise StaleRender("A newer scope request replaced this one.")
                flight = self._inflight.get(flight_key)
                if flight is None:
                    flight = Event()
                    self._inflight[flight_key] = flight
                    self._misses += 1
                    break
                self._singleflight_waits += 1
            flight.wait(0.05)

        try:
            from .models import ScopeMode
            from .scopes import build_scope_from_processed

            processed = self.adjusted_frame(
                adjustments,
                kind,
                edge,
                is_current=is_current,
                local_adjustments=local_adjustments,
                _record_diagnostics=False,
                scope_source=True,
                cached_micro=cached_micro,
                denoise_controls=denoise_controls,
                bloom_frame=bloom_frame,
            )
            if is_current is not None and not is_current():
                with self._lock:
                    self._stale_cancellations += 1
                raise StaleRender("A newer scope request replaced this one.")
            processed = scope_region_view(processed, region_key)
            result = build_scope_from_processed(
                processed,
                kind,
                mode=ScopeMode(mode),
                bins=bins,
                waveform_columns=columns,
                max_nits=max_nits,
                color_context=self.color_context,
                channel_names=requested_channels,
                display_peak_nits=display_peak_nits,
            )
            if cached_micro is not None:
                result.micro_source_long_edge = min(edge, max(source.shape[:2]))
            if is_current is not None and not is_current():
                with self._lock:
                    self._stale_cancellations += 1
                raise StaleRender("A newer scope request replaced this one.")
            with self._lock:
                if self._source_epoch != source_epoch or (cached_micro is not None and self._micro_source_epoch != micro_key[0]):
                    raise StaleRender("The scope source changed.")
                if self._store_derived_locked('_scopes', key, result.model_copy(deep=True), protect_micro=True):
                    while len(self._scopes) > 12:
                        self._scopes.popitem(last=False)
                        self._evictions += 1
                    self._touch_ram_locked('_scopes', key)
                    self._rebalance_locked()
        finally:
            with self._lock:
                if self._inflight.get(flight_key) is flight:
                    self._inflight.pop(flight_key, None)
                flight.set()
        return result

    def diagnostics(self) -> dict[str, Any]:
        with self._lock:
            source_bytes = int(self.image.nbytes) + int(self.sdr_reference_image.nbytes if self.sdr_reference_image is not None else 0)
            proxy_bytes = self._proxy_bytes_locked()
            frame_bytes = sum(int(frame.nbytes) for frame in self._frames.values())
            scope_bytes = sum(len(scope.model_dump_json().encode("utf-8")) for scope in self._scopes.values())
            mask_bytes = sum(int(mask.nbytes) for mask in self._masks.values())
            micro_bytes = sum(source.prepared_nbytes for source in self._micro_prepared.values()) + sum(
                image.nbytes for image in self._micro_previews.values()
                if image is not self.image
            )
            source_mip = self.mip_store.diagnostics() if self.mip_store is not None else None
            source_identity = self.source_identity.digest() if self.source_identity is not None else None
            return {
                "source_bytes": source_bytes,
                "proxy_bytes": proxy_bytes,
                "frame_bytes": frame_bytes,
                "scope_bytes": scope_bytes,
                "local_mask_bytes": mask_bytes,
                "local_mask_entries": len(self._masks),
                "local_mask_budget_bytes": self._mask_budget_locked(),
                "micro_source_bytes": micro_bytes,
                "managed_bytes": source_bytes + proxy_bytes + frame_bytes + scope_bytes + mask_bytes + micro_bytes,
                "entries": (len(self._source_proxies) + len(self._frames) + len(self._scopes) + len(self._masks)
                            + len(self._micro_prepared) + len(self._micro_previews)),
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "in_flight": len(self._inflight),
                "singleflight_waits": self._singleflight_waits,
                "stale_cancellations": self._stale_cancellations,
                "source_mip": source_mip,
                "source_mip_identity": source_identity,
            }

    def _proxies(self, long_edge: int, *, is_current: Callable[[], bool] | None = None, persist_mips: bool = True) -> tuple[np.ndarray, np.ndarray | None]:
        edge = max(256, int(long_edge))
        with self._lock:
            return self._proxies_locked(edge, is_current=is_current, persist_mips=persist_mips)

    def _proxies_locked(self, edge: int, *, is_current: Callable[[], bool] | None = None, persist_mips: bool = True) -> tuple[np.ndarray, np.ndarray | None]:
        source = self._source_level_locked(edge, PreviewKind.HDR, is_current=is_current, persist=persist_mips)
        reference = None if self.sdr_reference_image is None else self._source_level_locked(edge, PreviewKind.SDR, is_current=is_current, persist=persist_mips)
        self._remember_proxies_locked(edge, source, reference)
        return source, reference

    def _one_proxy_locked(self, edge, authored, *, is_current=None, persist=True):
        kind = PreviewKind.SDR if authored else PreviewKind.HDR
        level = self._source_level_locked(edge, kind, is_current=is_current, persist=persist)
        if authored:
            self._remember_proxy_locked('_sdr_proxies', self.sdr_identity, edge, level)
        else:
            self._remember_proxy_locked('_source_proxies', self.source_identity, edge, level)
        self._rebalance_locked()
        return level

    def _scope_proxies(
        self, edge: int, epoch: int, is_current: Callable[[], bool] | None,
    ) -> tuple[np.ndarray, np.ndarray | None]:
        def current() -> bool:
            return epoch == self._source_epoch and (is_current is None or is_current())

        with self._lock:
            if not current():
                raise StaleRender("The scope source changed.")
            inputs = (
                (self.image, self.source_identity, self._source_proxies.get(edge)),
                (self.sdr_reference_image, self.sdr_identity, self._sdr_proxies.get(edge)),
            )
        levels = []
        states = []
        for image, identity, cached in inputs:
            if image is None or cached is not None:
                levels.append(cached)
                continue
            # A CPU scope is a background probe, not a reason to block a
            # picture on persistence of a new source mip.
            level, state = self._build_source_level(edge, image, identity, current, False, bounded=True)
            levels.append(level)
            states.append(state)
        source, reference = levels
        with self._lock:
            if not current():
                raise StaleRender("The scope source changed.")
            if states:
                self._source_level_states[edge] = states[-1]
            self._remember_proxies_locked(edge, source, reference, scope_source=True)
        return source, reference

    def _remember_proxies_locked(self, edge: int, source: np.ndarray, reference: np.ndarray | None, *, scope_source=False) -> None:
        for name, identity, value in (('_source_proxies', self.source_identity, source), ('_sdr_proxies', self.sdr_identity, reference)):
            self._remember_proxy_locked(name, identity, edge, value, scope_source=scope_source)
        # A scope store either claimed its bytes or was refused. Rebalancing
        # here could still evict Micro work for bytes the scope did not keep.
        if not scope_source:
            self._rebalance_locked()

    def _remember_proxy_locked(self, name, identity, edge, value, *, scope_source=False):
        # The mip store owns persistent levels. Retaining another reference
        # here would keep an evicted payload alive outside its reported bytes.
        cache = getattr(self, name)
        if self.mip_store is None or identity is None:
            if not self._store_derived_locked(name, edge, value, protect_micro=scope_source):
                return
            cache.move_to_end(edge)
            self._touch_ram_locked(name, edge)
        while len(cache) > self.max_proxy_levels:
            cache.popitem(last=False)
            self._evictions += 1

    def _source_level_locked(self, edge: int, kind: PreviewKind, *, is_current: Callable[[], bool] | None = None, persist: bool = True) -> np.ndarray:
        """Return one source level, through the persistent mip store when present.

        The store holds pre-adjustment scene-linear levels keyed by source
        identity and edge, so a warm request reads a level rather than
        downsampling the decoded frame again. The store is consulted on every
        request so the level state it reports describes the request that was
        just answered; without a store this is the original path, with the
        session's small LRU in front.
        """
        image = self.image if kind == PreviewKind.HDR else self.sdr_reference_image
        identity = self.source_identity if kind == PreviewKind.HDR else self.sdr_identity
        if identity is None or self.mip_store is None:
            session_proxies = self._source_proxies if kind == PreviewKind.HDR else self._sdr_proxies
            cached = session_proxies.get(edge)
            if cached is not None:
                self._source_level_states.setdefault(
                    edge, "native" if edge >= max(image.shape[:2]) else "session"
                )
                return cached
        source, state = self._build_source_level(edge, image, identity, is_current, persist)
        self._source_level_states[edge] = state
        return source

    def _build_source_level(
        self, edge: int, image: np.ndarray, identity: SourceMipIdentity | None,
        is_current: Callable[[], bool] | None, persist: bool, *, bounded: bool = False,
    ) -> tuple[np.ndarray, str]:
        # A cold mip can be requested while the native Grade graph is still
        # resident. Pillow's parallel route packs all strided native planes
        # and their copies at once. Large Grade sources use the same exact
        # separable filter in bounded bands instead.
        bounded = bounded or image.nbytes >= SOURCE_SPILL_BYTES
        if identity is not None and self.mip_store is not None:
            level, state = self.mip_store.level(
                identity, edge, image, is_current=is_current, persist=persist, bounded=bounded,
            )
        else:
            try:
                level = downsample_image(image, edge, is_current=is_current, bounded=bounded)
            except ResizeCancelled as exc:
                raise StaleRender("A newer source replaced this proxy build.") from exc
            state = "native" if edge >= max(image.shape[:2]) else "session"
        source = np.ascontiguousarray(level, dtype=np.float32)
        source.setflags(write=False)
        return source, state

    def source_level_state(self, long_edge: int) -> str | None:
        """How the last request for this edge was answered (telemetry)."""
        edge = max(256, int(long_edge))
        with self._lock:
            return self._source_level_states.get(edge)

    def _proxy_bytes_locked(self) -> int:
        source = sum(int(proxy.nbytes) for proxy in self._source_proxies.values())
        sdr = sum(int(proxy.nbytes) for proxy in self._sdr_proxies.values() if proxy is not None)
        return source + sdr

    def _compiled_masks(
        self,
        source: np.ndarray,
        adjustments: AdjustmentState,
        local_adjustments: list[LocalAdjustment] | None,
        edge: int,
        *,
        source_epoch: int,
        scope_source=False,
    ) -> dict[str, np.ndarray] | None:
        from .local_adjustments import has_hue_mask
        active = [item for item in (local_adjustments or []) if item.enabled and item.opacity > 0.0]
        if not active:
            return None
        hue = [item for item in active if has_hue_mask(item.mask)]
        if hue:
            # Hue masks read this render's HSL stage input; the local stack
            # evaluates them in place. Compiled-only callers ask per mask.
            active = [item for item in active if not has_hue_mask(item.mask)]
            if not active:
                return {}
        geometry = adjustments.shared.geometry
        geometry_signature = geometry.model_dump_json()
        compiled: dict[str, np.ndarray] = {}
        for local in active:
            mask_signature = spatial_mask_signature(local.mask)
            key = (source_epoch, edge, geometry_signature, local.id, mask_signature)
            flight_key = ("mask", *key)
            waited_flight = None
            waiting = False
            try:
                while True:
                    mask_checkpoint()
                    with mask_cache_lock(self._lock):
                        mask = self._masks.get(key)
                        if mask is not None:
                            self._hits += 1
                            self._masks.move_to_end(key)
                            self._touch_ram_locked('_masks', key)
                            break
                        # A request that outlived source replacement may finish for
                        # its original caller, but must not join or populate the
                        # current source's cache.
                        if source_epoch != self._source_epoch:
                            flight = None
                            break
                        flight = self._inflight.get(flight_key)
                        if flight is None:
                            flight = Event()
                            self._inflight[flight_key] = flight
                            break
                        if flight is not waited_flight:
                            self._singleflight_waits += 1
                            waited_flight = flight
                        if not waiting:
                            waiting = True
                            self._flight_waiters[flight_key] = self._flight_waiters.get(flight_key, 0) + 1
                    with mask_phase("singleflight_wait"):
                        flight.wait(0.05)
            finally:
                if waiting:
                    with self._lock:
                        remaining = self._flight_waiters.get(flight_key, 1) - 1
                        if remaining > 0:
                            self._flight_waiters[flight_key] = remaining
                        else:
                            self._flight_waiters.pop(flight_key, None)

            if mask is None:
                owns_flight = flight is not None
                try:
                    mask_checkpoint()
                    with mask_shared_work(lambda: self._flight_waiters.get(flight_key, 0) > 0):
                        with mask_phase("compute"):
                            mask = compile_geometry_fixed_mask(source, local.mask, geometry, spatial_only=True, screen=getattr(self, "library_screen", False))
                    # An obsolete mask is never cached. A finished, still-valid
                    # one is, even when its own requester left meanwhile: the
                    # key names the mask, not the request, and the next request
                    # for it would otherwise pay for the whole compile again.
                    mask_obsolete_checkpoint()
                    mask.setflags(write=False)
                    with self._lock:
                        if source_epoch == self._source_epoch:
                            existing = self._masks.get(key)
                            if existing is None:
                                self._misses += 1
                                if self._store_derived_locked('_masks', key, mask, protect_micro=scope_source):
                                    self._touch_ram_locked('_masks', key)
                                    self._evict_masks_locked(self._mask_budget_locked())
                            else:
                                mask = existing
                    mask_checkpoint()
                finally:
                    if owns_flight:
                        with self._lock:
                            # Invalidation may already have detached this event.
                            if self._inflight.get(flight_key) is flight:
                                self._inflight.pop(flight_key, None)
                            flight.set()
            compiled[local.id] = mask
        return compiled

    def _mask_budget_locked(self) -> int:
        return app_memory.limit('working')

    def _evict_masks_locked(self, budget: int) -> None:
        # An edited local's obsolete shapes lose priority before untouched
        # live masks. The byte allowance still belongs to the shared owner.
        live = {key[:4]: key for key in self._masks}
        superseded = [key for key in self._masks if live[key[:4]] != key]
        for key in superseded:
            if app_memory.claim(self._ram_key, 'working', self._retained_bytes_locked()): break
            self._masks.pop(key, None)
            self._ram_lru.pop(('_masks', key), None)
            self._evictions += 1
        self._rebalance_locked()

    def _touch_ram_locked(self, name, key):
        self._ram_lru[(name, key)] = None
        self._ram_lru.move_to_end((name, key))

    def _store_derived_locked(self, name, key, value, *, protect_micro):
        cache = getattr(self, name)
        if not protect_micro or not (self._micro_prepared or self._micro_previews):
            cache[key] = value
            return True
        had_entry, previous = key in cache, cache.get(key)
        cache[key] = value
        if app_memory.claim(self._ram_key, 'working', self._retained_bytes_locked()):
            return True
        if had_entry:
            cache[key] = previous
        else:
            cache.pop(key)
        return False

    def _retained_bytes_locked(self):
        from dataclasses import fields, is_dataclass
        seen = set()
        def count(value):
            if value is None or id(value) in seen: return 0
            seen.add(id(value))
            if isinstance(value, np.ndarray):
                root = value
                while isinstance(root.base, np.ndarray): root = root.base
                if root is not value:
                    return count(root)
                return int(root.nbytes)
            if isinstance(value, dict): return sum(count(v) for v in list(value.values()))
            if isinstance(value, (tuple, list)): return sum(count(v) for v in value)
            if is_dataclass(value): return sum(count(getattr(value, f.name)) for f in fields(value))
            if hasattr(value, 'model_dump_json'): return len(value.model_dump_json().encode('utf-8'))
            if isinstance(value, (str, bytes)): return len(value.encode('utf-8') if isinstance(value, str) else value)
            return 0
        # The active decoded source belongs to the current document, not a
        # reconstructible cache. Views into it allocate no additional payload.
        count(self.image); count(self.sdr_reference_image)
        return (sum(count(getattr(self, name)) for name in self._ram_collections())
                + sum(source.prepared_nbytes for source in self._micro_prepared.values()))

    @staticmethod
    def _ram_collections():
        return ('_source_proxies', '_sdr_proxies', '_frames', '_scopes',
                '_masks', '_geometry_maps', '_hue_stages', '_hsl_inputs', '_hsl_maps', '_hsl_grain_bases',
                '_peak_candidates', '_source_ranges', '_clarity_fields', '_bloom_sources',
                '_micro_prepared', '_micro_previews', '_micro_hsl_bases')

    def _rebalance_locked(self, target=None, *, preserve_micro=False):
        # Range scans store their entry without this lock, so read snapshots.
        live = {(name, key) for name in self._ram_collections() for key in list(getattr(self, name))}
        for old in list(self._ram_lru):
            if old not in live: del self._ram_lru[old]
        for name in self._ram_collections():
            for key in list(getattr(self, name)):
                if (name, key) not in self._ram_lru: self._touch_ram_locked(name, key)
        micro_caches = ('_micro_prepared', '_micro_previews')
        protected = set()
        if preserve_micro:
            # Keep the most recently used preparation and preview on periodic
            # pressure trims. Reservations and critical pressure may still free them.
            for name in micro_caches:
                entry = next((entry for entry in reversed(self._ram_lru) if entry[0] == name), None)
                if entry is not None:
                    protected.add(entry)
        # Preserve LRU order within each group. A newly built Micro result is
        # last to go, even when masks or adjusted frames were used more recently.
        eviction_order = sorted(self._ram_lru, key=lambda entry: entry[0] in micro_caches)
        size = self._retained_bytes_locked()
        for name, key in eviction_order:
            if (target is None or size <= target) and app_memory.claim(self._ram_key, 'working', size):
                return
            if (name, key) in protected:
                continue
            del self._ram_lru[(name, key)]
            getattr(self, name).pop(key, None)
            if name == '_frames': self._frame_scope_peaks.pop(key, None)
            self._evictions += 1
            size = self._retained_bytes_locked()
        app_memory.claim(self._ram_key, 'working', size)

    def trim_memory(self, target):
        with self._lock: self._rebalance_locked(target)

    def trim_moderate_memory(self, target):
        with self._lock: self._rebalance_locked(target, preserve_micro=True)

    def _evict_locked(self) -> None:
        while len(self._frames) > self.max_frames:
            evicted, _ = self._frames.popitem(last=False)
            self._frame_scope_peaks.pop(evicted, None)
            self._evictions += 1
        self._rebalance_locked()

    def _cancel_inflight_locked(self, *, keep_masks: bool = False) -> None:
        # A grade edit invalidates adjusted frames and scopes, not spatial
        # masks: their key holds everything they depend on. Detaching a mask
        # flight here made its waiters start the same compile a second time.
        kept = {
            key: event for key, event in self._inflight.items()
            if keep_masks and key and key[0] == "mask"
        }
        for key, event in self._inflight.items():
            if key not in kept:
                event.set()
        self._inflight.clear()
        self._inflight.update(kept)


def rgba_proxy_pixel_format(image: np.ndarray, prefer_half: bool = True) -> str:
    """Resolve the wire pixel format once, so rows and whole frames agree."""
    source = image.astype(np.float32, copy=False)
    if source.size:
        # Scalar reductions avoid the two full-frame temporary arrays created
        # by isfinite(source) and abs(source) on every new GPU proxy level.
        minimum = float(np.min(source))
        maximum = float(np.max(source))
        half_limit = float(np.finfo(np.float16).max)
        safe_half = bool(np.isfinite(minimum) and np.isfinite(maximum) and minimum >= -half_limit and maximum <= half_limit)
    else:
        safe_half = True
    if not prefer_half or not safe_half:
        return "rgba32float"
    return "rgba16float"


def _pack_rgba_proxy_rows(
    image: np.ndarray,
    start_row: int = 0,
    end_row: int | None = None,
    prefer_half: bool = True,
    pixel_format: str | None = None,
) -> tuple[memoryview, int]:
    """Pack one row range with the whole-frame pixel format and pitch.

    Slicing the frame at row boundaries and encoding each range on its own
    produces exactly the bytes the whole-frame encoder produces for the same
    rows: the half-float decision is resolved against the whole frame and the
    padded row pitch depends only on the width. That is what lets the streaming
    route reuse the bounded row buffering the stage ring already provides.
    """
    source = image.astype(np.float32, copy=False)
    height, width = source.shape[:2]
    start = max(0, min(height, int(start_row)))
    end = height if end_row is None else max(start, min(height, int(end_row)))
    resolved = pixel_format or rgba_proxy_pixel_format(source, prefer_half=prefer_half)
    dtype = np.dtype("<f2") if resolved == "rgba16float" else np.dtype("<f4")
    itemsize = dtype.itemsize
    row_bytes = width * 4 * itemsize
    padded_row_bytes = ((row_bytes + 255) // 256) * 256
    row_values = padded_row_bytes // itemsize
    strip = source[start:end]
    packed = np.empty((strip.shape[0], row_values), dtype=dtype)
    if row_values > width * 4:
        packed[:, width * 4 :] = 0
    rgba = packed[:, : width * 4].reshape(strip.shape[0], width, 4)
    rgba[..., :3] = strip[..., :3]
    rgba[..., 3] = np.float16(1.0) if resolved == "rgba16float" else 1.0
    return memoryview(packed).cast("B"), padded_row_bytes


def encode_rgba_proxy_rows(
    image: np.ndarray,
    start_row: int = 0,
    end_row: int | None = None,
    prefer_half: bool = True,
    pixel_format: str | None = None,
) -> tuple[bytes, int]:
    body, stride = _pack_rgba_proxy_rows(image, start_row, end_row, prefer_half, pixel_format)
    return bytes(body), stride


def encode_rgba32f_proxy(image: np.ndarray) -> tuple[bytes, int]:
    """Return WebGPU-ready rows whose byte stride is aligned to 256 bytes."""
    height, width = image.shape[:2]
    row_bytes = width * 4 * np.dtype(np.float32).itemsize
    padded_row_bytes = ((row_bytes + 255) // 256) * 256
    row_floats = padded_row_bytes // np.dtype(np.float32).itemsize
    packed = np.empty((height, row_floats), dtype="<f4")
    if row_floats > width * 4:
        packed[:, width * 4 :] = 0
    rgba = packed[:, : width * 4].reshape(height, width, 4)
    rgba[..., :3] = image[..., :3]
    rgba[..., 3] = 1.0
    return packed.tobytes(), padded_row_bytes


def encode_rgba_proxy(image: np.ndarray, prefer_half: bool = True) -> tuple[memoryview, int, str]:
    """Pack aligned proxy pixels for HTTP without copying the packed rows again."""
    pixel_format = rgba_proxy_pixel_format(image, prefer_half=prefer_half)
    body, bytes_per_row = _pack_rgba_proxy_rows(image, pixel_format=pixel_format)
    return body.toreadonly(), bytes_per_row, pixel_format
