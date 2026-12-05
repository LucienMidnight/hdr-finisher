"""Fetch exact graphs for the offline mask trial. No model code is executed."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
from pathlib import Path
import shutil
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[3]
MODELS = ROOT / "codebase/output/local-ai-models/masks"
EFF = "https://raw.githubusercontent.com/yformer/EfficientSAM/d525f622e6f640acf5a0fc37c7ca1f243da5bde0/weights/"
FILES = {
    "efficient_sam_vitt.onnx": (EFF + "efficient_sam_vitt.onnx", 41365520, "143c3198a7b2a15f23c21cdb723432fb3fbcdbabbdad3483cf3babd8b95c1397"),
    "efficient_sam_vitt_encoder.onnx": (EFF + "efficient_sam_vitt_encoder.onnx", 24799761, "84ed466ffcc5c1f8d08409bc34a23bb364ab2c15e402cb12d4335a42be0e0951"),
    "efficient_sam_vitt_decoder.onnx": (EFF + "efficient_sam_vitt_decoder.onnx", 16565728, "a62f8fa5ea080447c0689418d69e58f1e83e0b7adf9c142e2bd9bcc8045c0b11"),
    "birefnet_lite.onnx": ("https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model.onnx", 224005088, "5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333"),
    "yolox_nano.onnx": ("https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.onnx", 3659407, "c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d"),
}


def checked(name, path=None):
    path = path or MODELS / name
    _, size, sha = FILES[name]
    with path.open("rb") as f:
        actual = hashlib.file_digest(f, "sha256").hexdigest()
    if (path.stat().st_size, actual) != (size, sha):
        raise ValueError(f"Size/hash mismatch: {path}")
    return path


def fetch(name):
    dest = MODELS / name
    if not dest.is_file():
        tmp = dest.with_suffix(".partial")
        try:
            with urlopen(FILES[name][0], timeout=60) as response, tmp.open("wb") as out:
                shutil.copyfileobj(response, out)
            checked(name, tmp).replace(dest)
        finally:
            tmp.unlink(missing_ok=True)
    print(f"Verified {checked(name)}", flush=True)


if __name__ == "__main__":
    import sys
    MODELS.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(3) as executor:
        list(executor.map(fetch, sys.argv[1:] or FILES))
