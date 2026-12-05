"""Fetch the pinned research graphs. Inference only reads an already prepared directory."""

import argparse
import hashlib
from pathlib import Path
import shutil
import tempfile
import urllib.request
import zipfile

SKY_FILE = "skywater_segformer_b2_fp32.onnx"
SKY_HASH = "e4e9a6927c2d910c3243f86e392b18da715b41c03e6e6f41672f8f6b8eaa71b5"
FILES = {
    "sam": {
        "encoder.onnx": "c541ec5408cbc2cb1650d6182b73d2d162037a509af802e4e11ccc07fd4d50ba",
        "decoder.onnx": "45392398ec975c8d6cc4528ef9e89d859bd489b2511901cd25d2667cfa2ea56d",
        "config.json": "4230e9e04942233c918769856f7102cc5ad4f9ea873f7a00799d43d57d46266b",
    },
    "sky": {SKY_FILE: SKY_HASH},
}
URLS = {
    "sam": "https://github.com/darktable-org/darktable-ai/releases/download/release-5.6.0/mask-object-sam21-tiny.dtmodel",
    "sky": "https://huggingface.co/Realcat/skywater_seg/resolve/dac255883ec5faf508561a47172096bfd8708db0/" + SKY_FILE,
}
SAM_PACK_HASH = "1e0887434f2c5a452ae5c37c543656d5ad3c478f35d0497baeb7f3e039e42c91"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify(directory, model):
    for name, expected in FILES[model].items():
        if digest(directory / name) != expected:
            raise ValueError(f"Unexpected SHA-256 for {directory / name}")


def prepare(root, model):
    directory = root / model
    if directory.exists():
        verify(directory, model)
        return
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as scratch:
        staging = Path(scratch) / model
        staging.mkdir()
        download = staging / SKY_FILE if model == "sky" else Path(scratch) / "release.dtmodel"
        with urllib.request.urlopen(URLS[model], timeout=120) as response, download.open("xb") as dest:
            shutil.copyfileobj(response, dest)
        if model == "sam":
            if digest(download) != SAM_PACK_HASH:
                raise ValueError("Unexpected SHA-256 for the darktable release archive")
            with zipfile.ZipFile(download) as archive:
                for name in FILES[model]:
                    with archive.open(f"mask-object-sam21-tiny/{name}") as src, (staging / name).open("xb") as dest:
                        shutil.copyfileobj(src, dest)
        verify(staging, model)
        # A competing successful setup may have published the same model.
        try:
            staging.rename(directory)
        except OSError:
            if not directory.exists():
                raise
            verify(directory, model)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--only", choices=FILES)
    args = parser.parse_args()
    for name in ([args.only] if args.only else FILES):
        prepare(args.directory, name)
        print(f"Verified {args.directory / name}")
