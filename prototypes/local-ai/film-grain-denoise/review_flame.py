"""Paired Canon repair on/off screen with a common noise estimate and identical finishes."""
import json

from run_experiment import (CASE, HERE, OUTPUT, PreviewKind, adj, ca, crop, cv2, local, np,
                            padded, photo_root, seam, sha256, state_for, write_json)
from hdr_finisher.denoise_adaptive import AdaptiveControls, estimate_adaptive_model, resolve_adaptive
from hdr_finisher.models import AdjustmentState, DenoiseLiveControls
from tools.denoise_eval.candidates import ai_highlights as ah
import rawpy


def main():
    cv2.setNumThreads(1)
    cv2.ocl.setUseOpenCL(False)
    receipt = json.loads((OUTPUT/'canon-control.json').read_text())
    path = photo_root() / CASE['flame']['source']
    assert sha256(path) == receipt['source_sha256']
    with rawpy.imread(str(path)) as raw:
        info = ah.raw_import._camera_linear_metadata_from_libraw(raw)
        matrix = ah.raw_import._ahd_lab_matrix(raw)
        sensor = raw.raw_image_visible.copy()
    shape = sensor.shape
    rects = {}
    for tag,row in receipt['regions'].items():
        x,y = row['xy']
        rects[tag] = (x,y,x+512,y+512)
    settings = AdjustmentState().with_source_grain(receipt['source_sha256'])
    settings.hdr.highlight_section_enabled = False
    controls = AdaptiveControls(**DenoiseLiveControls().model_dump())
    pairs = {}
    for repaired in (False, True):
        if repaired:
            ah.raw_import._apply_raw_highlight_reconstruction(
                ah.SimpleNamespace(raw_image_visible=sensor), info, ah.settings('opposed_color_v1',0.))
        rgb = ah.to_scene(ah.camera_develop(sensor, info, matrix), info) * seam.VIEW_CALIBRATION
        if not repaired:
            noise = estimate_adaptive_model(rgb)
        clean = resolve_adaptive(rgb, noise, controls)
        for tag, rect in rects.items():
            outer = padded(rect, shape, ca.HALO + 96)
            win = adj.FrameWindow(left=outer[0], top=outer[1], width=shape[1], height=shape[0])
            base = crop(clean, outer)
            target = ca.resolve(base, ca.Settings(**CASE['cleanup']), origin=(outer[1],outer[0]))
            for arm, pixels in [('a',crop(rgb,outer)),('b',base),('c',target),('d',base),('e',target)]:
                state = state_for(settings, arm in 'de')
                view = adj.apply_fixed_source_adjustments(pixels, state, PreviewKind.HDR, frame_window=win)
                pairs[tag,arm,repaired] = crop(view,local(rect,outer)).copy()/seam.VIEW_CALIBRATION
            pairs[tag,'sensor',repaired] = crop(rgb,rect).copy()/seam.VIEW_CALIBRATION
        del rgb, clean
    result = {}
    with np.load(OUTPUT/'canon-control-crops.npz') as control:
        for tag in rects:
            active = ah.reconstruction_support(pairs[tag,'sensor',True], pairs[tag,'sensor',False])
            check = {}
            for band, weight in [('historical', control[tag+'_weight']), ('repair_support',active.astype('float32'))]:
                by_arm = {}
                for arm in 'abcde':
                    on, off = pairs[tag,arm,True], pairs[tag,arm,False]
                    by_arm[arm] = seam.seam_measure(on,off,on,weight,control[tag+'_clip'])['views']
                check[band] = by_arm
            result[tag] = check
    write_json(OUTPUT/'review-flame.json',dict(source_sha256=receipt['source_sha256'],
               seed=settings.shared.film_grain_seed, common_noise_fit='repair off', controls=DenoiseLiveControls().model_dump(),
               views=result))


if __name__ == '__main__':
    main()
