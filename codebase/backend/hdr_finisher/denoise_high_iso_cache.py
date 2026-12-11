"""Exact reduced High ISO terms in the existing disposable full-size cache."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from platform import platform
import json
import os

from fastapi import Query, Request
from fastapi.responses import Response, StreamingResponse
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from .config import APP_VERSION, FRONTEND_DIR
from .denoise_high_iso import current_raw_file
from .denoise_bayer import bayer_unavailable_reason
from .denoise_quality import raw_cache_suffix
from .finishing import geometry_is_identity
from .import_defaults import RAW_CALIBRATION_EV
from .library_gpu_raw import NotEligible, _lens_grid

TERMS_BYTES = 5 * 16  # five vec4<f32> reduction sums per pixel, including padding
MAX_BYTES = 96 * 1024**2  # optional old Fit levels never need a full-frame allocation
BLOCK = 1024**2
DIGEST_BYTES = sha256().digest_size
KEY = "X-High-Iso-Cache-Key"
GAIN = "X-High-Iso-Gain"


def recipe():
    return _recipe(raw_cache_suffix())


@lru_cache(maxsize=2)
def _recipe(raw_levels):
    # Hash the actual high-ISO sources to invalidate exact terms when the
    # recipe changes, including untagged experimental builds.
    backend = Path(__file__).parent
    files = [backend / name for name in ("denoise_high_iso.py", "denoise_bayer.py",
                                         "denoise_adaptive.py", "denoise_clean_split.py", "library_gpu_raw.py", "raw_pixel_cleanup.py",
                                         "raw_speck_cleanup.py", "raw_import.py")]
    files += [FRONTEND_DIR / name for name in ("high-iso-gpu.js", "high-iso-grade.js",
                                              "library-gpu-raw.js", "bayer-lens-grid.js")]
    files += sorted((FRONTEND_DIR / "high-iso").glob("*.wgsl"))
    identity = sha256(("high-iso-fit-v4:" + APP_VERSION + raw_levels).encode())
    for file in files:
        # Packagers may omit the Python source files. Their version is part
        # of the source decoder identity in that case.
        if file.is_file():
            identity.update(sha256(file.read_bytes()).digest())
    return identity.hexdigest()


def cache_identity(session, width, height, adapter):
    if (bayer_unavailable_reason(session, method="Deep Clean", check_source=False)
            or not geometry_is_identity(session.adjustments.shared.geometry)):
        raise ValueError("Deep Clean is unavailable for this session.")
    source, stamp = current_raw_file(session)
    identity = session.render_cache.source_identity
    if identity is None or not identity.content_key or stamp[2] != identity.byte_size:
        raise ValueError("Deep Clean has no stable RAW identity.")
    native_height, native_width = session.image.shape[:2]
    if width > native_width or height > native_height or width * height * TERMS_BYTES > MAX_BYTES:
        raise ValueError("Deep Clean cache dimensions are out of range.")
    settings = session.raw_import_settings
    lens = None
    if session.metadata.get("lens_correction", {}).get("applied"):
        grid = _lens_grid(session.metadata.get("raw_exif", {}), native_width, native_height, 0, settings.lens)
        if grid is not None:
            lens = [grid[0], sha256(grid[1]).hexdigest()]
    recorded_ev = session.metadata.get("raw_start_brightness", {}).get("recorded_brightness_ev", 0.)
    gain = float(2 ** (RAW_CALIBRATION_EV + recorded_ev))
    # The RAW content and normalized source identity include the camera
    # calibration and orientation. Lens terms additionally key the exact
    # grid bytes so a calibration database change cannot reuse an old fit.
    document = [recipe(), platform(), adapter, identity.payload(), stamp,
                settings.model_dump(mode="json"), lens, gain, width, height]
    key = sha256(json.dumps(document, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return key, source, gain


def _blocks(handle):
    while data := handle.read(BLOCK):
        yield data


def read_fit(file, size):
    if file.is_symlink():
        return None
    try:
        handle = file.open("rb")
    except OSError:
        return None
    try:
        if os.fstat(handle.fileno()).st_size == size + DIGEST_BYTES:
            expected = handle.read(DIGEST_BYTES)
            digest = sha256()
            for block in _blocks(handle):
                digest.update(block)
            if expected == digest.digest():
                handle.seek(DIGEST_BYTES)
                return handle
    except OSError:
        pass
    handle.close()
    return None


def _stream(handle):
    with handle:
        yield from _blocks(handle)


def mount(router, store, cache_factory):
    route = "/api/session/{session_id}/denoise-high-iso/fit-cache"

    def target(session_id, width, height, adapter):
        session = store.get(session_id)
        key, source, gain = cache_identity(session,width,height,adapter)
        cache = cache_factory()
        if not cache.preferences()["enabled"]:
            raise ValueError("The cache is disabled.")
        directory = cache.directory("library-full-pictures")
        return cache, directory / f"high-iso-fit-{key}.f32", source, {KEY:key, GAIN:repr(gain),
                                                                    "Cache-Control":"no-store"}

    @router.get(route)
    @router.head(route)
    def get_fit(request: Request, session_id: str, width: int = Query(ge=1), height: int = Query(ge=1),
                adapter: str = Query(min_length=1, max_length=512)):
        try:
            _, file, _, headers = target(session_id, width, height, adapter)
        except (KeyError, ValueError, OSError, NotEligible):
            return Response(status_code=204, headers={"Cache-Control":"no-store"})
        size = width * height * TERMS_BYTES
        if request.method == "HEAD":
            try:
                if not file.is_symlink() and file.stat().st_size == size + DIGEST_BYTES:
                    return Response(headers=headers)
            except OSError:
                pass
        else:
            handle = read_fit(file, size)
            if handle is not None:
                return StreamingResponse(_stream(handle), media_type="application/octet-stream",
                                         headers={**headers, "Content-Length":str(size)})
        return Response(status_code=204, headers=headers)

    @router.put(route)
    async def put_fit(request: Request, session_id: str, width: int = Query(ge=1), height: int = Query(ge=1),
                      adapter: str = Query(min_length=1, max_length=512)):
        try:
            cache, file, source, headers = await run_in_threadpool(target, session_id, width, height, adapter)
            if request.headers.get(KEY) != headers[KEY]:
                return Response(status_code=409)
            size = width * height * TERMS_BYTES
            if request.headers.get("content-length") != str(size):
                return Response(status_code=400)
            epoch = await run_in_threadpool(cache.publication_epoch, source)
            handle, close = await run_in_threadpool(cache.open_grade_scratch, size + DIGEST_BYTES, preallocate=False)
        except (KeyError, ValueError, OSError, NotEligible):
            return Response(status_code=404)
        try:
            await run_in_threadpool(handle.seek, DIGEST_BYTES)
            digest = sha256()
            count = 0
            async for chunk in request.stream():
                count += len(chunk)
                if count > size:
                    return Response(status_code=400)
                if chunk:
                    if await run_in_threadpool(handle.write, chunk) != len(chunk):
                        raise OSError("Short High ISO cache write")
                    digest.update(chunk)
            if count != size:
                return Response(status_code=400)
            await run_in_threadpool(handle.seek, 0)
            if await run_in_threadpool(handle.write, digest.digest()) != DIGEST_BYTES:
                raise OSError("Short High ISO cache digest write")
            handle.close()
            latest = await run_in_threadpool(target, session_id, width, height, adapter)
            if latest[1] != file or latest[3][KEY] != headers[KEY]:
                return Response(status_code=409)
            await run_in_threadpool(cache.publish, Path(handle.name), file, source, epoch, grade_scratch=True)
            return Response(status_code=204)
        except ClientDisconnect:
            return Response(status_code=409)
        except (KeyError, ValueError, OSError, NotEligible):
            return Response(status_code=404)
        finally:
            await run_in_threadpool(close)
