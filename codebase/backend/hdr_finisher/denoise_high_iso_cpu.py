"""Bounded CPU reconstruction of the Deep Clean scene used by Export and Proof."""
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import cv2
import numpy as np

from . import app_memory, denoise_adaptive as wave, denoise_filters
from .cpu_budget import logical_cpus
from .delivery_frames import DeliveryFrame
from .denoise_high_iso import HighIsoBayerSource, current_raw_file
from .denoise_high_iso_bayer import bayer_search, reconcile_greens
from .denoise_high_iso_scene import (
    edge_structure, fix_guarded_fringe, fix_specks, guided_chroma, repair_colour,
    rgb_with_chroma, smooth_tangent, smoothstep, speck_evidence,
)
from .export_timing import stage, timed

LUMA = wave.ACESCG_LUMINANCE
OPPONENT = wave.OPPONENT[1:]
CORE_EDGE = 448
SEARCH_EDGE = CORE_EDGE * 2
TILE_BYTES = 256 * 1024**2


def _develop(packed, source):
    profile = source.profile
    greens = np.flatnonzero(profile.cfa.ravel() == 1)
    packed = reconcile_greens(packed, source.noise, greens)
    h, w = packed.shape[:2]
    mosaic = np.ascontiguousarray(packed.reshape(h,w,2,2).transpose(0,2,1,3).reshape(h*2,w*2))
    rgb = np.empty((*mosaic.shape, 3), np.float32)
    native = denoise_filters.library()
    if native is None or not hasattr(native, "deep_clean_ahd"):
        raise RuntimeError("The installed Deep Clean CPU renderer is missing. Run setup to rebuild the native filters.")
    cfa = np.ascontiguousarray(profile.cfa, dtype=np.int32)
    if native.deep_clean_ahd(mosaic, *mosaic.shape, cfa, profile.lab, rgb, source.noise):
        raise MemoryError("Deep Clean could not develop the signed Bayer tile.")
    rgb *= profile.inverse_range
    rgb *= profile.white_balance
    return rgb @ profile.acescg.T


def _terms(untreated, denoised, source, model, clean_fringes):
    raw_y, clean_y = untreated @ LUMA, denoised @ LUMA
    residual = raw_y - clean_y
    residual -= cv2.GaussianBlur(residual, (7, 7), .75)
    mixed = denoised + .15 * residual[..., None]
    variance = wave._noise_variance(clean_y, model, wave._Edges(True, True, True, True, *clean_y.shape))
    sigma = np.sqrt(variance) * np.float32(np.linalg.norm(np.array(model.band_sigmas)[1:, 0]))
    mixed_y = mixed @ LUMA
    structure = edge_structure(mixed_y, mixed @ OPPONENT.T, sigma)
    fringe = fix_guarded_fringe(mixed, sigma, LUMA, OPPONENT, structure) if clean_fringes else mixed
    repaired, _ = fix_specks(fringe, speck_evidence(mixed, sigma, LUMA, OPPONENT), "high", LUMA, OPPONENT)
    repaired_y, repaired_c = repaired @ LUMA, repaired @ OPPONENT.T
    guided = rgb_with_chroma(repaired, repaired_c, guided_chroma(repaired_y, repaired_c, sigma, 4, 3.5),
                             LUMA, OPPONENT)
    default_y = smooth_tangent(mixed_y, sigma, structure, strength=.65)
    refined_y = smooth_tangent(default_y, sigma, structure, strength=.70)
    cleaned, extra_y, extra_c = repair_colour(guided, denoised, model, LUMA, OPPONENT, extras=True,
                                              tangents=(default_y, refined_y))
    light = (cleaned @ LUMA) / LUMA.sum()
    chroma = cleaned - light[..., None]
    guide = cv2.GaussianBlur(clean_y, (25, 25), 3.) / source.sensor_calibration["readSigmaY"]
    gate = smoothstep((guide - .25) / .75)
    gated = gate[..., None] * chroma
    base = np.where(gate[..., None] == 1, cleaned, light[..., None] + gated)
    original_chroma = untreated - (raw_y / LUMA.sum())[..., None]
    # Three 4-channel layers, exactly like native Grade's terms. Green (for
    # chroma differences) is reconstructed from R/B. Keep luma terms scalar.
    return np.dstack((base, raw_y/LUMA.sum()-light,
                      (original_chroma-gated)[..., 0], (original_chroma-gated)[..., 2], residual, extra_y,
                      (chroma-gated)[..., 0], (chroma-gated)[..., 2],
                      gate*extra_c[..., 0], gate*extra_c[..., 2]))


def _blend(terms, controls):
    c = min(1., controls.high_iso_color)
    l = controls.high_iso_luminance
    base, light, colour, grain, shadow, extra_y, extra_c = terms
    scene = (base + (1-min(l,1.))*light + (1-c)*colour
             + (controls.high_iso_grain-.15)*grain + (c*controls.high_iso_shadow_color)*shadow)
    return scene + (max(0.,l-1)*extra_y + max(0.,controls.high_iso_color-1)*extra_c)


def _unpack(terms):
    def neutral(i):
        r, b = terms[..., i], terms[..., i+1]
        return np.dstack((r, -(LUMA[0]*r+LUMA[2]*b)/LUMA[1], b))
    return (terms[..., :3], terms[..., 3:4], neutral(4), terms[..., 6:7],
            neutral(8), terms[..., 7:8], neutral(10))


def _turned(array, flip):
    if flip == 3:
        return array[::-1, ::-1]
    return np.rot90(array, {5:1,6:-1}.get(flip,0))


def _lens_grid(lens, shape):
    def sample(grid, y, x):
        height, width = shape
        gh, gw = grid.shape[:2]
        gx, gy = x * np.float32((gw-1)/max(width-1,1)), y * np.float32((gh-1)/max(height-1,1))
        ix = np.clip(gx.astype(np.int32), 0, gw-1)
        iy = np.clip(gy.astype(np.int32), 0, gh-1)
        jx, jy = np.minimum(ix+1, gw-1), np.minimum(iy+1, gh-1)
        fx, fy = (gx-ix).astype(np.float32), (gy-iy).astype(np.float32)
        return ((1-fx)*grid[iy,ix]+fx*grid[iy,jx])*(1-fy) + ((1-fx)*grid[jy,ix]+fx*grid[jy,jx])*fy

    desc, data = lens
    gw, gh = desc["gain_width"], desc["gain_height"]
    cw, ch = desc["coordinate_width"], desc["coordinate_height"]
    gain = data[:gw*gh].reshape(gh,gw) if gw else None
    coordinates = data[gw*gh:].reshape(ch,cw,3,2) if cw else None
    return sample, gain, coordinates



def _lens_terms(terms, controls):
    base, light, colour, grain, shadow, extra_y, extra_c = _unpack(terms)
    c = min(1., controls.high_iso_color)
    l = controls.high_iso_luminance
    residual = ((1-min(1., l))*light + (1-c)*colour + (controls.high_iso_grain-.15)*grain
                + (c*controls.high_iso_shadow_color)*shadow)
    extras = max(0., l-1)*extra_y + max(0., controls.high_iso_color-1)*extra_c
    return np.concatenate((base, residual, extras), axis=-1)


def _lens_blend(scratch, lens, output, gain, cancelled):
    """Move the per-tap slider blends out of the cubic sampler."""
    h, w = scratch.shape[:2]
    sample, falloff, coordinates = _lens_grid(lens, (h,w))
    x = np.arange(w, dtype=np.float32)[None]
    if falloff is not None:
        for top in range(0,h,128):
            if cancelled():
                raise InterruptedError("Deep Clean Lensfun remap cancelled.")
            bottom = min(top+128,h)
            y = np.arange(top,bottom,dtype=np.float32)[:,None]
            with scratch.map("r+") as terms:
                terms[top:bottom] *= sample(falloff,y,x)[..., None]

    native = denoise_filters.library()
    if coordinates is not None and (native is None or not hasattr(native,"deep_clean_lens_remap")):
        raise RuntimeError("The installed Deep Clean CPU renderer is missing. Run setup to rebuild the native filters.")
    # Avoid retaining faulted-in pages for every band visited by Lensfun.
    for top in range(0,h,128):
        if cancelled():
            raise InterruptedError("Deep Clean Lensfun remap cancelled.")
        count = min(128,h-top)
        with scratch.map("r") as terms:
            band = output[top:top+count]
            if coordinates is None:
                base, residual, extras = np.split(terms[top:top+count],3,axis=2)
                band[:] = (base+residual+extras)*gain
            elif not native.deep_clean_lens_remap(terms,coordinates,band,w,h,
                    coordinates.shape[1],coordinates.shape[0],top,count,gain):
                raise ValueError("Deep Clean Lensfun returned invalid coordinates.")


@timed("deep_clean_cpu_reconstruction")
def resolve_source(frame, controls, *, allocate_output=None):
    from .import_defaults import RAW_CALIBRATION_EV
    from .library_gpu_raw import _lens_grid

    owner = getattr(frame, "delivery_owner", frame)
    path, _ = current_raw_file(owner)
    cancelled = lambda: bool(getattr(owner,"proof_retired",False) or getattr(frame,"delivery_cancelled",False))
    height,width = owner.image.shape[:2]
    pixels = width*height
    key = ("deep-clean-cpu", uuid4().hex)
    # Keep independent tile work bounded. Full native output and optional
    # Lensfun terms are file-backed by the same job-owned delivery directory.
    preparation = pixels*14 + 64*1024**2
    output_bytes = pixels*12
    desired = min(logical_cpus(), 4)
    reservation = app_memory.admit(key, max(preparation, output_bytes+desired*TILE_BYTES),
        minimum=max(preparation,output_bytes+TILE_BYTES),refresh=True,scoped=True)
    if not reservation["granted"]:
        raise MemoryError("Deep Clean CPU scratch does not fit the app memory ceiling.")
    try:
        source = HighIsoBayerSource(path, owner.raw_import_settings, cancelled=cancelled,
                                    raw_exif=owner.metadata.get("raw_exif"))
        model = source.fit_scene_model(cancelled)
        gain = np.float32(2**(RAW_CALIBRATION_EV + owner.metadata.get("raw_start_brightness",{}).get("recorded_brightness_ev",0)))
        lens = (_lens_grid(owner.metadata.get("raw_exif",{}),width,height,0,owner.raw_import_settings.lens)
                if owner.metadata.get("lens_correction",{}).get("applied") else None)
        sw, sh = (n*2 for n in source.frame)
        if _turned(np.broadcast_to(np.uint8(0),(sh,sw)),source.flip).shape != (height,width):
            raise ValueError("Deep Clean source dimensions changed. Reopen the RAW.")
        output = np.empty((height,width,3),np.float32) if allocate_output is None else allocate_output((height,width,3))
        tiles = [(x,y,min(x+CORE_EDGE,sw),min(y+CORE_EDGE,sh)) for y in range(0,sh,CORE_EDGE)
                 for x in range(0,sw,CORE_EDGE)]
        workers = max(1,min(desired,(reservation["grantedBytes"]-output_bytes)//TILE_BYTES))
        with TemporaryDirectory(prefix="deep-clean-cpu-") as directory, ThreadPoolExecutor(max_workers=workers) as pool:
            # The Bayer estimate has no scene-tile dependency. Save exact cores
            # once and let neighbouring AHD tiles read their overlapping halos,
            # like the GPU's full-sensor filtered texture.
            filtered_file = DeliveryFrame(Path(directory)/"filtered-bayer.f32",(sh//2,sw//2,4))
            def gather(x, y, r, b, margin=0):
                px, py = max(0,x-margin), max(0,y-margin)
                packed, rows = source.packed_region((px,py,min(sw//2,r+margin),min(sh//2,b+margin)))
                if rows is not None:
                    packed -= rows[:,None,:]
                return packed, (x-px,y-py,r-px,b-py)

            def chunks(boxes):
                for first in range(0,len(boxes),workers):
                    yield boxes[first:first+workers]

            def run_batch(operation, boxes):
                futures = [pool.submit(operation, box) for box in boxes]
                try:
                    for future in futures:
                        future.result()
                finally:
                    # Even on a failed tile, finish all readers/writers
                    # before the caller unmaps a shared scratch file.
                    wait(futures)

            def filter_core(target, bounds):
                x,y,r,b = (p//2 for p in bounds)
                packed, region = gather(x,y,r,b,42)
                target[y:b,x:r] = bayer_search(packed,source.noise,source.project,source.neutral,
                    stronger=controls.high_iso_stronger_halo_cleanup,cancelled=cancelled,region=region)

            search_tiles = [(x,y,min(x+SEARCH_EDGE,sw),min(y+SEARCH_EDGE,sh))
                            for y in range(0,sh,SEARCH_EDGE) for x in range(0,sw,SEARCH_EDGE)]
            with stage("deep_clean_cpu_bayer_search"):
                with filtered_file.map("w+"):
                    pass
                for batch in chunks(search_tiles):
                    with filtered_file.map("r+") as target:
                        run_batch(lambda box: filter_core(target,box),batch)

            def render(target, filtered, work, terms=False):
                output_view = _turned(target,{5:6,6:5}.get(source.flip,source.flip))

                def tile(bounds):
                    if cancelled():
                        raise InterruptedError("Deep Clean render cancelled.")
                    x,y,r,b = bounds
                    dx,dy = max(0,x-60)//4*4,max(0,y-60)//4*4
                    dr,db = min(sw,(r+63)//4*4),min(sh,(b+63)//4*4)
                    packed, _ = gather(dx//2,dy//2,dr//2,db//2)
                    denoised = filtered[dy//2:db//2,dx//2:dr//2]
                    # The scene path gets the same 60 px halo and four-pixel
                    # wavelet phase as the Grade tile.
                    for_develop = _develop(packed,source), _develop(denoised,source)
                    prepared = _terms(*for_develop,source,model,controls.clean_fringes)[y-dy:b-dy,x-dx:r-dx]
                    output_view[y:b,x:r] = _lens_terms(prepared,controls) if terms else _blend(_unpack(prepared),controls)*gain

                run_batch(tile,work)

            if lens is None:
                for batch in chunks(tiles):
                    with filtered_file.map("r") as filtered:
                        render(output,filtered,batch)
            else:
                scratch = DeliveryFrame(Path(directory)/"slider-terms.f32",(height,width,9))
                with scratch.map("w+"):
                    pass
                for batch in chunks(tiles):
                    with filtered_file.map("r") as filtered, scratch.map("r+") as terms:
                        render(terms,filtered,batch,True)
                with stage("deep_clean_cpu_lens"):
                    _lens_blend(scratch,lens,output,gain,cancelled)
        current_raw_file(owner)
        for top in range(0,height,128):
            if not np.isfinite(output[top:top+128]).all():
                raise ValueError("Deep Clean CPU returned invalid pixels.")
        return output
    finally:
        app_memory.admit(key,0,release=True)
