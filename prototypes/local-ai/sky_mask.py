"""CPU-only SkyWater-Seg adapter for the standalone research prototype."""

from pathlib import Path

import numpy as np
from PIL import Image


MODEL_FILENAME = "skywater_segformer_b2_fp32.onnx"
MODEL_SIZE = 384
CLASSES = ("background", "sky", "water", "person")
PROVIDER = "CPUExecutionProvider"
INTRA_OP_THREADS = 4
INTER_OP_THREADS = 1
_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def _resize_linear(array: np.ndarray, height: int, width: int) -> np.ndarray:
    """Resize the last two axes with half-pixel centers and edge clamping."""
    for axis, length in ((-1, width), (-2, height)):
        old_length = array.shape[axis]
        if old_length == length:
            continue
        position = (np.arange(length, dtype=np.float64) + 0.5) * old_length / length - 0.5
        np.clip(position, 0, old_length - 1, out=position)
        low = position.astype(np.intp)
        high = np.minimum(low + 1, old_length - 1)
        weight = (position - low).astype(np.float32)
        if axis == -2:
            weight = weight[:, None]
        array = np.take(array, low, axis=axis) * (1 - weight) + np.take(
            array, high, axis=axis
        ) * weight
    return array


def predict(image: Image.Image, model_dir: Path) -> tuple[np.ndarray, dict]:
    """Return a boolean sky-only mask in the oriented RGB proxy's geometry."""
    if image.mode != "RGB" or not 0 < min(image.size) <= max(image.size) <= 1024:
        raise ValueError("SkyWater-Seg expects an oriented RGB proxy up to 1024 pixels")

    model_path = model_dir / MODEL_FILENAME
    if not model_path.is_file():
        raise FileNotFoundError(f"Missing SkyWater-Seg model: {model_path}")

    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = INTRA_OP_THREADS
    options.inter_op_num_threads = INTER_OP_THREADS
    session = ort.InferenceSession(str(model_path), sess_options=options, providers=[PROVIDER])

    # Follow the publisher's 384x384 stretch (no padding or crop), ImageNet
    # normalization and float32 NCHW. Round the resized RGB to the 8-bit grid,
    # as the publisher resizes uint8 RGB before normalization.
    # https://github.com/Vincentqyw/skywater_seg/blob/3c86ec7d97c298d06b6352161fe87582c00a291d/skywater_seg/inference.py
    rgb = np.asarray(image, dtype=np.float32)
    resized = _resize_linear(rgb.transpose(2, 0, 1), MODEL_SIZE, MODEL_SIZE)
    normalized = (np.rint(resized) / 255.0 - _MEAN[:, None, None]) / _STD[:, None, None]
    tensor = np.ascontiguousarray(normalized[None])
    inputs = session.get_inputs()
    outputs = session.get_outputs()
    if len(inputs) != 1 or len(outputs) != 1:
        raise ValueError("Expected one SkyWater-Seg input and one logit output")
    (logits,) = session.run([outputs[0].name], {inputs[0].name: tensor})
    if (
        logits.ndim != 4
        or logits.shape[:2] != (1, len(CLASSES))
        or min(logits.shape[2:]) == 0
        or logits.dtype != np.float32
        or not np.isfinite(logits).all()
    ):
        raise ValueError(f"Invalid SkyWater-Seg logits: {logits.shape}, {logits.dtype}")

    # Resize the four logit planes, not the discrete class map, before argmax.
    classes = _resize_linear(logits[0], image.height, image.width).argmax(axis=0)
    counts = np.bincount(classes.ravel(), minlength=len(CLASSES))
    return classes == 1, {
        "model": "Realcat/skywater_seg",
        "model_file": MODEL_FILENAME,
        "provider": PROVIDER,
        "intra_op_threads": INTRA_OP_THREADS,
        "inter_op_threads": INTER_OP_THREADS,
        "input_shape": list(tensor.shape),
        "logits_shape": list(logits.shape),
        "class_pixel_counts": dict(zip(CLASSES, counts.tolist())),
    }
