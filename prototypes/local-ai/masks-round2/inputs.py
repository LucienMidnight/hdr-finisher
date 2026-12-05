"""Shared paths and the unchanged round-one oriented SDR source recipe."""
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
LAB = HERE.parent
ROOT = HERE.parents[2]
OUTPUT = ROOT / 'codebase/output/local-ai-review/masks-round2'
MODELS = ROOT / 'codebase/output/local-ai-models/sam'
sys.path[:0] = [str(LAB / 'masks'), str(LAB)]
os.environ.setdefault('OMP_NUM_THREADS', '2')

from sources import PHOTO_ROOT, proxy, read  # noqa: E402


def source_path(folder, name):
    return folder / name
