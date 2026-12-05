"""Download named, pinned public artifacts. Inference verifies local files and never downloads."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from pathlib import Path
import shutil
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
MODELS = HERE.parents[2] / 'codebase/output/local-ai-models/tags-faces'
HF = 'https://huggingface.co'
CLIP = HF + '/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523'
PE = HF + '/timm/PE-Core-T-16-384/resolve/7fe539ed578ac49a1c2b4f946e4b0747704c825a'
ZOO = 'https://media.githubusercontent.com/media/opencv/opencv_zoo/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet'
LITE = HF + '/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0/resolve/2c3b3e2fc45b9fddf8ef8ad03a63ca874458add6'

ARTIFACTS = {
    # family, URL, expected byte length, SHA-256
    'clip-vision.onnx': ('clip', CLIP + '/onnx/vision_model.onnx', 351685709, 'fd6e1402a588279d1723c7534d4bcba5bc0b14b47dfab0e46f8c47b8270d7d40'),
    'clip-text.onnx': ('clip', CLIP + '/onnx/text_model.onnx', 254058553, '3f6571f5bad13a97c469c1622e1cfc4d9aef78b79fdbfcff804ca357bfada8cc'),
    'clip-tokenizer.json': ('clip', CLIP + '/tokenizer.json', 2224119, 'f7f3b7af117d467b58374797691a6438d3e6b9e9cef800dfd5dced7f697a90cd'),
    'pe.safetensors': ('pe', PE + '/open_clip_model.safetensors', 278219132, '477b7507c79e3484195f4e389af6d044b5d56f42ce503d6b0eb7e99439b545e5'),
    'pe-config.json': ('pe', PE + '/open_clip_config.json', 597, '8aa06bda822feacb48f3984213d7615dd6c7d255133945cb2fe5378865fe359f'),
    'pe-tokenizer.json': ('pe', PE + '/tokenizer.json', 3642035, '43d4281659ce30b6aca2c7485944b3d73925bb7f87c7234daf3b6b094a6d618c'),
    'yunet-2026may.onnx': ('faces', ZOO + '/face_detection_yunet_2026may.onnx', 229738, 'ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0'),
    'yunet-2023mar.onnx': ('faces', ZOO + '/face_detection_yunet_2023mar.onnx', 232589, '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4'),
    'haar-frontal.xml': ('faces', 'https://raw.githubusercontent.com/opencv/opencv/4.12.0/data/haarcascades/haarcascade_frontalface_default.xml', 930127, '0f7d4527844eb514d4a4948e822da90fbb16a34a0bbbbc6adc6498747a5aafb0'),
    'efficientdet-lite0-int8.tflite': ('lite', LITE + '/efficientdet_lite0_int8.tflite', 4602795, '0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb'),
}


def verify(path, key):
    _, _, size, digest = ARTIFACTS[key]
    if path.stat().st_size != size:
        raise ValueError(f'wrong byte count for {key}')
    with path.open('rb') as data:
        if hashlib.file_digest(data, 'sha256').hexdigest() != digest:
            raise ValueError(f'wrong SHA-256 for {key}')
    return str(path)


def get_pack(root, family):
    return {k: verify(root / k, k) for k, v in ARTIFACTS.items() if v[0] == family}


def prepare(root, key):
    dest = root / key
    if not dest.exists():
        _, url, _, _ = ARTIFACTS[key]
        temp = dest.with_suffix(dest.suffix + '.part')
        try:
            with urlopen(Request(url, headers={'User-Agent': 'HDR-Finisher-offline-prototype'}), timeout=45) as src, temp.open('wb') as dst:
                shutil.copyfileobj(src, dst, length=1 << 20)
            verify(temp, key)
            temp.replace(dest)
        finally:
            temp.unlink(missing_ok=True)
    verify(dest, key)
    print(f'{key}: verified', flush=True)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('families', choices=['clip', 'pe', 'faces', 'lite'], nargs='+')
    ap.add_argument('--models', type=Path, default=MODELS)
    args = ap.parse_args()
    args.models.mkdir(parents=True, exist_ok=True)
    keys = [k for k, v in ARTIFACTS.items() if v[0] in args.families]
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(lambda k: prepare(args.models, k), keys))
