"""Replay only the November Opposed/32px RawNIND failure, at native resolution."""
import hashlib
import math
import sys
from pathlib import Path
from time import perf_counter
import zipfile

HERE = Path(__file__).resolve().parent
CODE = HERE.parents[2] / "codebase"
sys.path[:0] = [str(CODE), str(CODE / "backend")]
sys.path.extend(str(x) for x in (CODE / ".venv").glob("*/site-packages"))
sys.path.extend(str(x) for x in (CODE / ".venv").glob("lib/python*/site-packages"))

from tools.denoise_eval.candidates import ai_highlights_measure as am
from tools.denoise_eval.candidates import ai_highlights as ah
from tools.denoise_eval.candidates.rawnind import HASHES, RawNIND
from tools.lib.test_photos import manifest_files, photo_root, sha256
import cv2
import numpy as np
import rawpy

PACK = "d71b5f1e727c85a359e6f74dca9e2016c9d8fc3e2f7ac3e9b347d80ceca969af"
URL = "https://github.com/darktable-org/darktable-ai/releases/download/release-5.6.0/rawdenoise-nind.dtmodel"
OUTPUT = CODE / "output/local-ai-review/film-grain-denoise"
MODELS = CODE / "output/local-ai-models/film-grain-denoise"


def varint(view, index):
    shift = value = 0
    while shift < 70:
        byte = view[index]
        index += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, index
        shift += 7
    raise ValueError("Invalid protobuf varint")


def protobuf_fields(view):
    """Read the few standard wire types used by the hash-pinned ONNX model."""
    index = 0
    while index < len(view):
        tag, index = varint(view, index)
        field, typ = tag >> 3, tag & 7
        if typ == 0:
            value, index = varint(view, index)
        elif typ == 2:
            size, index = varint(view, index)
            value = view[index:index+size]
            index += size
        elif typ in (1, 5):
            size = 8 if typ == 1 else 4
            value = view[index:index+size]
            index += size
        else:
            raise ValueError(f"Unexpected protobuf wire type {typ}")
        if index > len(view):
            raise ValueError("Truncated protobuf field")
        yield field, value


def tensor_elements(data):
    """Count FP32 initializer scalars, not ONNX activation/optimizer memory."""
    # ONNX ModelProto.graph=7, GraphProto.initializer=5, TensorProto.dims=1
    # and data_type=2. TensorProto.DataType.FLOAT is 1.
    graphs = [v for n, v in protobuf_fields(memoryview(data)) if n == 7]
    if len(graphs) != 1:
        raise ValueError("Expected a single ONNX graph")
    result = 0
    for n, initializer in protobuf_fields(graphs[0]):
        if n != 5:
            continue
        dims = []
        dtype = None
        for name, value in protobuf_fields(initializer):
            if name == 1:
                if isinstance(value, int):
                    dims.append(value)
                else:
                    i = 0
                    while i < len(value):
                        dim, i = varint(value, i)
                        dims.append(dim)
            elif name == 2:
                dtype = value
        if dtype == 1:
            result += math.prod(dims)
    if result == 0:
        raise ValueError("No FP32 ONNX initializers")
    return result



def get_model():
    model = MODELS / "model_bayer.onnx"
    if not model.exists():
        archive = MODELS / "rawdenoise-nind.dtmodel"
        if sha256(archive) != PACK:
            raise ValueError("RawNIND release archive hash mismatch")
        with zipfile.ZipFile(archive) as release:
            data = release.read("rawdenoise-nind/model_bayer.onnx")
        if len(data) != 31_056_425 or hashlib.sha256(data).hexdigest() != HASHES["bayer"]:
            raise ValueError("RawNIND Bayer member hash/size mismatch")
        model.write_bytes(data)
        archive.unlink()
    if model.stat().st_size != 31_056_425 or sha256(model) != HASHES["bayer"]:
        raise ValueError("RawNIND Bayer model hash/size mismatch")
    return model


def bundled_linear():
    """Inventory the other archived graph, without extracting or executing it."""
    archive = MODELS / "rawdenoise-nind.dtmodel"
    if not archive.exists():
        return None
    if sha256(archive) != PACK:
        raise ValueError("RawNIND release archive hash mismatch")
    with zipfile.ZipFile(archive) as release:
        data = release.read("rawdenoise-nind/model_linear.onnx")
    if len(data) != 31_053_823 or hashlib.sha256(data).hexdigest() != HASHES["linear"]:
        raise ValueError("Unexpected archived sibling")
    return dict(fp32_initializer_elements=tensor_elements(data), bytes=len(data), sha256=HASHES["linear"])


def replay():
    import onnxruntime
    cv2.setNumThreads(1)
    start = perf_counter()
    path = photo_root() / "IMG_0790.CR2"
    expected = next(x["sha256"] for x in manifest_files() if x["name"] == path.name)
    if sha256(path) != expected:
        raise ValueError("Unexpected Canon source")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    sibling = bundled_linear()
    model = get_model()
    (MODELS / "rawdenoise-nind.dtmodel").unlink(missing_ok=True)
    parameter_count = tensor_elements(model.read_bytes())
    with rawpy.imread(str(path)) as raw:
        info = ah.raw_import._camera_linear_metadata_from_libraw(raw)
        matrix = ah.raw_import._ahd_lab_matrix(raw)
        sensor = raw.raw_image_visible.copy()
        global_white = raw.white_level
        flip = int(raw.sizes.flip)
    camera = ah.camera_develop(sensor, info, matrix)
    anchor = float(camera.mean(dtype=np.float64))
    off = ah.to_scene(camera, info)
    del camera
    ratio = ah.sensor_clip_ratio(sensor, info)
    original_shape = sensor.shape
    md = dict(cfa=info.raw_channel_to_rgb[info.raw_pattern].tolist(),
              white_balance=info.as_shot_wb.tolist(), camera_to_acescg=info.camera_to_acescg.tolist(),
              exposure_stops=0.)
    adapter = RawNIND("bayer", model_root=MODELS)
    neural_input = ah.model_sensor(sensor, info, global_white)
    state = adapter.prepare(neural_input, md, camera_anchor_mean=anchor)
    del neural_input, adapter
    ah.raw_import._apply_raw_highlight_reconstruction(
        ah.SimpleNamespace(raw_image_visible=sensor), info, ah.settings("opposed_color_v1", 0.))
    normal = ah.to_scene(ah.camera_develop(sensor, info, matrix), info)
    del sensor
    changed = np.empty(original_shape, bool)
    for top in range(0, len(normal), 128):
        rows = slice(top, top + 128)
        changed[rows] = ah.reconstruction_support(normal[rows], off[rows])
    del off
    weight = ah.protect_weight(ratio, changed=changed, feather=32)
    del changed
    transition = (weight[::8, ::8] > .35) & (weight[::8, ::8] < .65)
    difference = np.max(np.abs(state.denoised[::8, ::8] - normal[::8, ::8]), axis=-1)
    highlight = am.strongest_center(ratio[::8, ::8] >= 1) * 8
    worst = np.array(np.unravel_index(np.argmax(np.where(transition, difference, -1)), transition.shape)) * 8
    assert transition.any()
    details = {}
    extras = {}
    for tag, center in (("seam", worst), ("core", highlight)):
        coords = am.window(center, original_shape)
        rgb, w, n, clip = normal[coords], weight[coords], state.denoised[coords], ratio[coords]
        residual = ah.region_blend(n, rgb, w)
        details[tag] = {"xy": [coords[1].start, coords[0].start],
                        "scores": am.seam_measure(residual, rgb, n, w, clip)["views"]}
        extras.update({tag + "_" + name: value for name, value in
                       dict(normal=rgb, raw_nind=residual, weight=w, clip=clip).items()})
    np.savez_compressed(OUTPUT / "canon-control-crops.npz", **extras)
    am.write_json(OUTPUT / "canon-control.json", dict(
        model_url=URL, archive_sha256=PACK, model_sha256=HASHES["bayer"], model_bytes=model.stat().st_size,
        fp32_initializer_elements=parameter_count, archived_linear_not_run=sibling,
        source_sha256=expected, source_shape=original_shape,
        flip=flip, ort=onnxruntime.__version__, gain=state.gain, inference=state.timing,
        regions=details, total_seconds=perf_counter()-start, peak_rss_bytes=am.peak_rss(),
        timing_label="measured under concurrent load, indicative only"))
    for tag, row in details.items():
        print(tag, row["xy"], [(ev, v["outside_band_delta_e"], v["highpass_step_ratio"])
                               for ev, v in row["scores"].items()], flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--inventory"]:
        sibling = bundled_linear()
        model = get_model()
        (MODELS / "rawdenoise-nind.dtmodel").unlink(missing_ok=True)
        count = tensor_elements(model.read_bytes())
        path = OUTPUT / "canon-control.json"
        if path.exists():
            import json
            record = json.loads(path.read_text(encoding="utf-8"))
            record["fp32_initializer_elements"] = count
            if sibling is not None:
                record["archived_linear_not_run"] = sibling
            am.write_json(path, record)
        print(model.name, model.stat().st_size, count, flush=True)
        if sibling is not None:
            print("archive sibling (not run)", sibling, flush=True)
    else:
        replay()
