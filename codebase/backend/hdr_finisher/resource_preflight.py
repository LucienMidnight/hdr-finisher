from __future__ import annotations

import ctypes
from dataclasses import dataclass
from enum import Enum
import os
from pathlib import Path
import sys


GIB = 1024**3
UNKNOWN_RESOURCE_LARGE_THRESHOLD = 1 * GIB
DEFAULT_GPU_MAX_TEXTURE_DIMENSION = 16_384
DEFAULT_PROXY_LONG_EDGE = 4_096
FULL_PREVIEW_BASELINE_DIMENSION = 4_096
FULL_PREVIEW_MAX_DIMENSION = 16_384
FULL_PREVIEW_MAX_PIXELS = 26_000_000
FULL_PREVIEW_BYTES_PER_PIXEL = 80
FULL_PREVIEW_FIXED_OVERHEAD_BYTES = 256 * 1024**2


class ResourceDecision(str, Enum):
    PASS = "pass"
    REJECT = "reject"
    UNKNOWN = "unknown_resources"


@dataclass(frozen=True)
class ResourceSnapshot:
    total_ram_bytes: int | None
    available_ram_bytes: int | None
    source: str
    # Record the macOS reading that selected the source, without polling again.
    mac_pressure_level: int | None = None


@dataclass(frozen=True)
class ResourceEstimate:
    decoded_source_bytes: int
    acescg_source_bytes: int
    conversion_scratch_bytes: int
    fixed_overhead_bytes: int
    retained_session_bytes: int
    conservative_import_peak_bytes: int
    conservative_export_peak_bytes: int
    safety_reserve_bytes: int | None
    safely_available_bytes: int | None
    import_decision: ResourceDecision
    export_decision: ResourceDecision
    gpu_max_texture_dimension: int
    full_frame_gpu_compatible: bool
    proxy_width: int
    proxy_height: int

    def import_error(self, width: int, height: int) -> str | None:
        if self.import_decision is ResourceDecision.PASS:
            return None
        if self.import_decision is ResourceDecision.UNKNOWN:
            return (
                "System memory could not be measured. Large-file safety cannot be confirmed for "
                f"this {width:,} × {height:,} Experimental DNG."
            )
        return (
            f"Opening this {width:,} × {height:,} Experimental DNG is estimated to require "
            f"{self.conservative_import_peak_bytes / GIB:.2f} GiB of additional memory; only "
            f"{(self.safely_available_bytes or 0) / GIB:.2f} GiB is safely available."
        )

    def export_error(self, width: int, height: int) -> str | None:
        if self.export_decision is ResourceDecision.PASS:
            return None
        if self.export_decision is ResourceDecision.UNKNOWN:
            return (
                "System memory could not be measured. Full-resolution export safety cannot be "
                f"confirmed for this {width:,} × {height:,} Experimental DNG session."
            )
        return (
            f"Exporting this {width:,} × {height:,} Experimental DNG session is estimated to "
            f"require {self.conservative_export_peak_bytes / GIB:.2f} GiB of additional memory; "
            f"only {(self.safely_available_bytes or 0) / GIB:.2f} GiB is safely available. "
            "The document remains open; choose a smaller export size or free memory."
        )


@dataclass(frozen=True)
class PreviewResourceEstimate:
    """Host-resource report for a preview request.

    Sprint contract (PRD 5.1): the backend cannot observe WebGPU device limits,
    frontend allocation state, or driver heap usage, so it does not decide
    whether a GPU render is viable. ``allowed`` therefore reflects only
    constraints the backend genuinely owns and can measure -- its own working
    memory, and the hard dimension bound of its request models. Everything the
    old monolithic-GPU heuristic used to reject on is reported in
    ``advisories`` so the frontend planner can weigh it, and never gates here.
    """

    requested_max_dimension: int
    width: int
    height: int
    pixel_count: int
    estimated_peak_bytes: int
    safely_available_bytes: int | None
    allowed: bool
    reason: str
    advisories: tuple[str, ...] = ()
    # A frontend planner owns GPU admission. This flag is part of the response
    # so the boundary is explicit to every reader of the payload.
    decides_gpu_viability: bool = False


def system_reserve_bytes(total_ram_bytes: int | None) -> int:
    """Minimum free room for other apps. Import/codec gates may require more."""
    return max(2_000_000_000, (total_ram_bytes or 0) // 10)


def mac_vm_pressure_level(libc=None) -> int | None:
    """Current kernel pressure for both admission and the desktop memory relay."""
    if libc is None:
        libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
    pressure = ctypes.c_int()
    size = ctypes.c_size_t(ctypes.sizeof(pressure))
    if libc.sysctlbyname(
        b"kern.memorystatus_vm_pressure_level",
        ctypes.byref(pressure), ctypes.byref(size), None, 0,
    ) or size.value != ctypes.sizeof(pressure):
        return None
    return pressure.value


def _native_memory_resources() -> ResourceSnapshot:
    if sys.platform == "darwin":
        libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
        total = ctypes.c_uint64()
        size = ctypes.c_size_t(ctypes.sizeof(total))
        if libc.sysctlbyname(b"hw.memsize", ctypes.byref(total), ctypes.byref(size), None, 0):
            raise OSError("hw.memsize failed")
        level = ctypes.c_int()
        level_size = ctypes.c_size_t(ctypes.sizeof(level))
        valid_level = (
            libc.sysctlbyname(
                b"kern.memorystatus_level", ctypes.byref(level), ctypes.byref(level_size), None, 0
            ) == 0
            and level_size.value == ctypes.sizeof(level)
            and 0 <= level.value <= 100
        )
        pressure_level = mac_vm_pressure_level(libc) if valid_level else None
        if pressure_level == 1:
            return ResourceSnapshot(
                total.value, total.value * level.value // 100, "sysctl/memorystatus", pressure_level
            )
        # HOST_VM_INFO's fixed ABI is fifteen natural_t (uint32) fields.
        # Only current page counts are used, not its truncated lifetime counters.
        pages = (ctypes.c_uint32 * 15)()
        count = ctypes.c_uint32(len(pages))
        page_size = ctypes.c_uint32()
        host = libc.mach_host_self()
        try:
            if libc.host_page_size(host, ctypes.byref(page_size)) or libc.host_statistics(
                host, 2, pages, ctypes.byref(count)
            ) or count.value < len(pages):
                raise OSError("host VM statistics failed")
        finally:
            libc.mach_port_deallocate(ctypes.c_uint32.in_dll(libc, "mach_task_self_").value, host)
        # Match the conservative free + inactive definition used by psutil on
        # macOS. Speculative pages are already in free_count; exclude them.
        # Do not count compressed, swap or purgeable pages a second time.
        available = (pages[0] + pages[2] - pages[14]) * page_size.value
        return ResourceSnapshot(total.value, min(total.value, max(0, available)), "mach/sysctl", pressure_level)
    if sys.platform.startswith("linux"):
        memory = {}
        for line in Path("/proc/meminfo").read_text().splitlines():
            key, value = line.split(":", 1)
            memory[key] = int(value.split()[0]) * 1024
        # The kernel's reclaim-aware value, rather than only unused pages.
        return ResourceSnapshot(memory["MemTotal"], memory["MemAvailable"], "proc/meminfo")
    raise OSError("No native memory reader for this platform")


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_uint32),
        ("dwMemoryLoad", ctypes.c_uint32),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]

    @property
    def available_bytes(self) -> int:
        return min(self.ullAvailPhys, self.ullAvailPageFile)


def windows_memory_status() -> _MemoryStatusEx:
    status = _MemoryStatusEx()
    status.dwLength = ctypes.sizeof(status)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        raise ctypes.WinError()
    return status


def detect_memory_resources() -> ResourceSnapshot:
    if sys.platform == "darwin" or sys.platform.startswith("linux"):
        try:
            return _native_memory_resources()
        except (AttributeError, OSError, KeyError, TypeError, ValueError):
            pass
    if os.name == "nt":
        try:
            status = windows_memory_status()
        except (AttributeError, OSError):
            # Physical RAM alone cannot certify Windows headroom.
            return ResourceSnapshot(None, None, "unavailable")
        return ResourceSnapshot(status.ullTotalPhys, status.available_bytes, "GlobalMemoryStatusEx")
    try:
        import psutil

        memory = psutil.virtual_memory()
        return ResourceSnapshot(int(memory.total), int(memory.available), "psutil")
    except (ImportError, OSError, RuntimeError):
        pass

    try:
        page_size = int(os.sysconf("SC_PAGE_SIZE"))
        return ResourceSnapshot(
            page_size * int(os.sysconf("SC_PHYS_PAGES")),
            page_size * int(os.sysconf("SC_AVPHYS_PAGES")),
            "sysconf",
        )
    except (AttributeError, OSError, TypeError, ValueError):
        return ResourceSnapshot(None, None, "unavailable")


def estimate_preview_resources(
    *,
    width: int,
    height: int,
    max_dimension: int,
    resources: ResourceSnapshot,
) -> PreviewResourceEstimate:
    return _estimate_preview_resources(
        width=width, height=height, max_dimension=max_dimension, resources=resources,
        bytes_per_pixel=FULL_PREVIEW_BYTES_PER_PIXEL, transport_bytes=0,
    )


def estimate_native_source_stream_resources(
    *,
    width: int,
    height: int,
    max_dimension: int,
    resources: ResourceSnapshot,
    chunk_bytes: int,
) -> PreviewResourceEstimate:
    """Charge packed rows and their bytes copy, not an already-resident source."""
    if chunk_bytes <= 0:
        raise ValueError("Source stream chunk size must be positive.")
    return _estimate_preview_resources(
        width=width, height=height, max_dimension=max_dimension, resources=resources,
        bytes_per_pixel=0, transport_bytes=2 * chunk_bytes,
    )


def estimate_native_raw_strip_preview_resources(
    *, width: int, height: int, max_dimension: int, resources: ResourceSnapshot,
    strip_budget: int, band_rows: int, mapped_input_bytes: int,
) -> PreviewResourceEstimate:
    """Charge mapped input reads, float output, both RGBA8 buffers and scratch."""
    return _estimate_preview_resources(
        width=width, height=height, max_dimension=max_dimension, resources=resources,
        bytes_per_pixel=12 + 2 * 4,
        transport_bytes=(mapped_input_bytes + strip_budget
                         + width * min(height, band_rows) * FULL_PREVIEW_BYTES_PER_PIXEL),
    )


def _estimate_preview_resources(
    *,
    width: int,
    height: int,
    max_dimension: int,
    resources: ResourceSnapshot,
    bytes_per_pixel: int,
    transport_bytes: int,
) -> PreviewResourceEstimate:
    if min(width, height, max_dimension) <= 0:
        raise ValueError("Preview dimensions must be positive.")
    requested = int(max_dimension)
    scale = min(1.0, requested / max(width, height))
    preview_width = max(1, int(round(width * scale)))
    preview_height = max(1, int(round(height * scale)))
    pixels = preview_width * preview_height
    estimated = FULL_PREVIEW_FIXED_OVERHEAD_BYTES + pixels * bytes_per_pixel + transport_bytes

    reserve = None
    safely_available = None
    if resources.total_ram_bytes is not None and resources.available_ram_bytes is not None:
        reserve = max(2 * GIB, int(resources.total_ram_bytes * 0.15))
        safely_available = max(0, resources.available_ram_bytes - reserve)

    reason = ""
    allowed = True
    advisories: list[str] = []
    above_baseline = max(preview_width, preview_height) > FULL_PREVIEW_BASELINE_DIMENSION

    if max(preview_width, preview_height) > FULL_PREVIEW_MAX_DIMENSION:
        # A hard bound of the current request models, not a resource heuristic.
        # Phase 3's bounded tile transport removes the need for it.
        allowed = False
        reason = (
            f"Full preview would be {preview_width:,} × {preview_height:,}, above the "
            f"{FULL_PREVIEW_MAX_DIMENSION:,}-pixel request limit in either dimension."
        )
    elif above_baseline and safely_available is not None and estimated > safely_available:
        # Measured host memory is the one preview constraint the backend owns.
        allowed = False
        reason = (
            f"Full preview is estimated to need {estimated / GIB:.2f} GiB of host working "
            f"memory; only {safely_available / GIB:.2f} GiB is safely available."
        )

    if pixels > FULL_PREVIEW_MAX_PIXELS:
        advisories.append(
            f"Preview would contain {pixels / 1_000_000:.1f} megapixels, above the "
            f"{FULL_PREVIEW_MAX_PIXELS / 1_000_000:.0f}-megapixel monolithic-graph guideline. "
            "The frontend planner decides Direct versus Tiled execution."
        )
    if above_baseline and safely_available is None:
        advisories.append(
            "System memory could not be measured, so host working-memory headroom is unknown."
        )

    return PreviewResourceEstimate(
        requested_max_dimension=requested,
        width=preview_width,
        height=preview_height,
        pixel_count=pixels,
        estimated_peak_bytes=estimated,
        safely_available_bytes=safely_available,
        allowed=allowed,
        reason=reason,
        advisories=tuple(advisories),
    )


def estimate_resources(
    *,
    width: int,
    height: int,
    samples: int,
    bytes_per_sample: int,
    resources: ResourceSnapshot,
    retained_session_bytes: int = 0,
    strip_rows: int = 128,
    gpu_max_texture_dimension: int = DEFAULT_GPU_MAX_TEXTURE_DIMENSION,
    proxy_long_edge: int = DEFAULT_PROXY_LONG_EDGE,
    full_float_intermediates: int = 1,
) -> ResourceEstimate:
    if min(width, height, samples, bytes_per_sample) <= 0:
        raise ValueError("Resource dimensions and sample sizes must be positive.")
    pixels = width * height
    decoded = pixels * samples * bytes_per_sample
    acescg = pixels * 3 * 4
    scratch = min(width * max(samples, 3) * 4 * strip_rows * 3, 768 * 1024**2)
    fixed = 256 * 1024**2
    if full_float_intermediates < 1:
        raise ValueError("At least one full float32 working image is required.")
    import_peak = retained_session_bytes + decoded + acescg * full_float_intermediates + scratch + fixed
    export_codec_staging = max(decoded, acescg // 2)
    export_peak = retained_session_bytes + decoded + acescg * 2 + export_codec_staging + scratch + fixed

    reserve = None
    safely_available = None
    import_decision = ResourceDecision.UNKNOWN
    export_decision = ResourceDecision.UNKNOWN
    if resources.total_ram_bytes is not None and resources.available_ram_bytes is not None:
        reserve = max(2 * GIB, int(resources.total_ram_bytes * 0.15))
        safely_available = max(0, resources.available_ram_bytes - reserve)
        import_decision = (
            ResourceDecision.PASS if import_peak <= safely_available else ResourceDecision.REJECT
        )
        export_decision = (
            ResourceDecision.PASS if export_peak <= safely_available else ResourceDecision.REJECT
        )
    elif import_peak <= UNKNOWN_RESOURCE_LARGE_THRESHOLD:
        # Unknown resources are tolerated only inside the existing ordinary-size envelope.
        import_decision = ResourceDecision.PASS

    longest = max(width, height)
    scale = min(1.0, proxy_long_edge / longest)
    proxy_width = max(1, int(round(width * scale)))
    proxy_height = max(1, int(round(height * scale)))
    return ResourceEstimate(
        decoded_source_bytes=decoded,
        acescg_source_bytes=acescg,
        conversion_scratch_bytes=scratch,
        fixed_overhead_bytes=fixed,
        retained_session_bytes=max(0, retained_session_bytes),
        conservative_import_peak_bytes=import_peak,
        conservative_export_peak_bytes=export_peak,
        safety_reserve_bytes=reserve,
        safely_available_bytes=safely_available,
        import_decision=import_decision,
        export_decision=export_decision,
        gpu_max_texture_dimension=gpu_max_texture_dimension,
        full_frame_gpu_compatible=(
            width <= gpu_max_texture_dimension and height <= gpu_max_texture_dimension
        ),
        proxy_width=proxy_width,
        proxy_height=proxy_height,
    )
