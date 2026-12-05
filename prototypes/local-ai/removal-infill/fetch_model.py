"""One-time model preparation. Inference never makes a network request."""
import argparse
import hashlib
from pathlib import Path
import shutil
from urllib.request import urlopen

URL = ("https://huggingface.co/smile-forge/big-lama-onnx/resolve/"
       "4211d2c742f0e3c1076f7e53fcea6cc374addbe8/inpainter/inpainter.onnx?download=true")
FILENAME = "inpainter.onnx"
LAMA_SIZE = 208851664
LAMA_HASH = "ef85edd865769c03c753b5faa066be713a46a9c80c8f77954c67c0bb3a4ba2ff"


def digest_file(path):
    with Path(path).open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def verified(path):
    return path.is_file() and path.stat().st_size == LAMA_SIZE and digest_file(path) == LAMA_HASH


def fetch(folder):
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / FILENAME
    if not verified(path):
        tmp = folder / (FILENAME + ".tmp")
        try:
            with urlopen(URL, timeout=45) as remote, tmp.open("wb") as file:
                shutil.copyfileobj(remote, file, length=1024*1024)
            if not verified(tmp):
                raise ValueError("download did not match the expected model bytes")
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    print(path, LAMA_SIZE, LAMA_HASH)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("model_folder", type=Path)
    fetch(cli.parse_args().model_folder)
