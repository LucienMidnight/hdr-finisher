"""Job-owned float delivery frames with bounded disk writes and reads."""
from __future__ import annotations

from .export_timing import timed as _timed_stage
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field, replace
from pathlib import Path
import math
import os
import sys
import time
import mmap
import shutil
import tempfile
from weakref import finalize

import numpy as np

SOURCE_SPILL_BYTES = 256 * 1024 * 1024
_batch_source_buffers = ContextVar("batch_source_buffers", default=False)


@contextmanager
def batch_source_buffers():
    token = _batch_source_buffers.set(True)
    try:
        yield
    finally:
        _batch_source_buffers.reset(token)


def mapped_source_array(shape, dtype=np.float32, *, order="C"):
    """Keep giant decode buffers out of malloc until the source is spilled."""
    if not _batch_source_buffers.get():
        return None
    size = math.prod(shape) * np.dtype(dtype).itemsize
    if size < SOURCE_SPILL_BYTES:
        return None
    return np.ndarray(shape, dtype=dtype, buffer=mmap.mmap(-1, size), order=order)


def empty_source_array(shape, dtype=np.float32):
    output = mapped_source_array(shape, dtype)
    return np.empty(shape, dtype=dtype) if output is None else output


def source_float32(source, *, copy=True):
    if not copy and source.dtype == np.float32:
        return source
    order = "F" if source.flags.f_contiguous else "C"
    output = mapped_source_array(source.shape, order=order)
    if output is None:
        return source.astype(np.float32, copy=copy)
    np.copyto(output, source, casting="unsafe")
    return output


@dataclass(frozen=True)
class DeliveryFrame:
    path: Path
    shape: tuple[int, ...]
    dtype: np.dtype = np.dtype(np.float32)
    _owner: np.ndarray | None = field(default=None, repr=False, compare=False)

    def check_space(self) -> None:
        size = math.prod(self.shape) * self.dtype.itemsize
        try:
            reusable = self.path.stat().st_size
        except FileNotFoundError:
            reusable = 0
        if shutil.disk_usage(self.path.parent).free + reusable < size:
            raise OSError(f"Delivery needs {size:,} bytes of free scratch disk space.")

    def write(self, bands) -> None:
        self.check_space()
        try:
            with self.path.open("wb") as file:
                for band in bands:
                    file.write(memoryview(np.ascontiguousarray(band, dtype=self.dtype)).cast("B"))
                if file.tell() != math.prod(self.shape) * self.dtype.itemsize:
                    raise OSError("Incomplete delivery frame.")
        except BaseException:
            self.path.unlink(missing_ok=True)
            raise

    @classmethod
    @_timed_stage("frame_spill")
    def spill(cls, path: Path, pixels: np.ndarray) -> DeliveryFrame:
        frame = cls(path, pixels.shape, pixels.dtype)
        frame.write(row_bands(pixels, 128))
        return frame

    @classmethod
    def spill_grade_source(cls, pixels):
        if pixels is None:
            return None
        pixels.setflags(write=False)
        if pixels.nbytes < SOURCE_SPILL_BYTES or cls.grade_source_frame(pixels) is not None:
            return pixels
        _sweep_stale_grade_sources()
        try:
            directory = tempfile.TemporaryDirectory(prefix=f"grade-source-{os.getpid()}-")
            try:
                frame = cls.spill(Path(directory.name) / "source.rgb", pixels)
                mapped = frame._open_map("r")
            except BaseException:
                directory.cleanup()
                raise
        except OSError:
            return pixels
        mapped._grade_source_frame = frame
        finalize(mapped, _close_grade_source, mapped._mmap, directory)
        return mapped

    @staticmethod
    def grade_source_frame(pixels):
        return getattr(pixels, "_grade_source_frame", None)

    @classmethod
    def borrow_grade_source(cls, pixels):
        """Keep the Grade file alive while a delivery consumer reopens it by path."""
        frame = cls.grade_source_frame(pixels)
        return None if frame is None else replace(frame, _owner=pixels)

    @classmethod
    def borrow_finished(cls, pixels):
        """Let an encoder read the GPU's finished file without spilling it again."""
        frame = getattr(pixels, "_delivery_frame", None)
        return None if frame is None else replace(frame, _owner=pixels)

    def _open_map(self, mode):
        return np.memmap(self.path, mode=mode, shape=self.shape, dtype=self.dtype)

    @contextmanager
    def map(self, mode: str):
        if mode == "w+":
            self.check_space()
        try:
            pixels = self._open_map(mode)
            try:
                yield pixels
                if mode != "r":
                    pixels.flush()
            finally:
                pixels._mmap.close()
        except BaseException:
            if mode == "w+":
                self.path.unlink(missing_ok=True)
            raise

    def bands(self, rows: int):
        height, *row_shape = self.shape
        buffer = np.empty((min(height, rows), *row_shape), dtype=self.dtype)
        with self.path.open("rb") as file:
            for top in range(0, height, rows):
                band = buffer[:min(rows, height - top)]
                if file.readinto(memoryview(band).cast("B")) != band.nbytes:
                    raise OSError("Incomplete delivery frame.")
                yield band


def _close_grade_source(mapping, directory):
    mapping.close()
    directory.cleanup()


_STALE_GRADE_SOURCE_SECONDS = 12 * 3600
_grade_sources_swept = False


def _grade_source_owner_alive(pid: int) -> bool:
    if sys.platform == "win32":
        return True  # Windows cannot remove a mapped file; fall back to age below.
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _sweep_stale_grade_sources(root: str | None = None) -> None:
    """Remove Grade source spills left by backends that exited without finalizers.

    Each spill is a few hundred MB. A killed backend (crash, test teardown,
    forced quit) never runs its weakref finalizer, so leftovers accumulate in
    the system temp folder. Runs once per process before the first spill.
    """
    global _grade_sources_swept
    if root is None:
        if _grade_sources_swept:
            return
        _grade_sources_swept = True
    now = time.time()
    for path in Path(root or tempfile.gettempdir()).glob("grade-source-*"):
        try:
            owner = path.name.split("-")[2]
            pid = int(owner) if owner.isdigit() else None
            if pid == os.getpid():
                continue
            stale_by_age = now - path.stat().st_mtime > _STALE_GRADE_SOURCE_SECONDS
            if (pid is not None and not _grade_source_owner_alive(pid)) or (
                    (pid is None or sys.platform == "win32") and stale_by_age):
                shutil.rmtree(path, ignore_errors=True)
        except (OSError, IndexError):
            continue


def row_bands(image: np.ndarray | DeliveryFrame, rows: int):
    if isinstance(image, DeliveryFrame):
        yield from image.bands(rows)
    else:
        for top in range(0, image.shape[0], rows):
            yield image[top:top + rows]


def transform_lines(source, destination, axis, transform, *, work_bytes=8 * 1024**2, progress=None):
    from .export_timing import tick

    report = tick if progress is None else progress
    height, width = source.shape[:2]
    length, count = (height, width) if axis == 0 else (width, height)
    lines = max(1, work_bytes // (length * source.dtype.itemsize))
    with source.map("r") as pixels, destination.map("w+") as output:
        for start in range(0, count, lines):
            stop = min(start + lines, count)
            region = np.s_[:, start:stop] if axis == 0 else np.s_[start:stop, :]
            output[region] = transform(pixels[region])
            report(stop, count)
    return destination


def transform_bands(source, destination, transform, *, rows=128, halo=0, progress=None):
    from .export_timing import tick

    report = tick if progress is None else progress
    height = source.shape[0]
    with source.map("r") as pixels:
        def bands():
            for top in range(0, height, rows):
                bottom = min(height, top + rows)
                first = max(0, top - halo)
                last = min(height, bottom + halo)
                yield transform(pixels[first:last], first)[top - first:bottom - first]
                report(bottom, height)

        destination.write(bands())
    return destination
