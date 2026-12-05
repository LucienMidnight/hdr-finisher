"""Small, dependency-free helpers for offline trial receipts and pinned inputs."""
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from prepare_models import digest


def verified_file(path, expected_sha256, expected_bytes=None):
    path = Path(path)
    if expected_bytes is not None and path.stat().st_size != expected_bytes:
        raise ValueError(f'Unexpected byte count for {path}')
    if digest(path) != expected_sha256:
        raise ValueError(f'Unexpected SHA-256 for {path}')
    return path


def write_receipt(destination, data):
    """Publish a complete UTF-8 JSON file even when serializing a later run fails."""
    path = Path(destination)
    content = json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + '\n'
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        temp = Path(tmp.name)
    try:
        temp.write_text(content, encoding='utf-8', newline='\n')
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
