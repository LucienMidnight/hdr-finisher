"""Pinned v2 Small FP32 CPU adapter with a source-registered relative field."""
from hashlib import sha256
import json
import os
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np
import onnxruntime as ort
from photos import RECIPE, digest

GRAPH = ('depth_anything_v2_vits_dynamic.onnx',
         '46c4e8eeda3a27f34701831b6a2ec7753d7b38779b215acb5633424703deed8f', 99092268,
         'https://github.com/fabio-sim/Depth-Anything-ONNX/releases/download/v2.0.0/')
WEIGHTS = ('depth_anything_v2_vits.pth',
           '715fade13be8f229f8a70cc02066f656f2423a59effd0579197bbf57860e1378', 99218434,
           'https://huggingface.co/depth-anything/Depth-Anything-V2-Small/resolve/03876f8651c73a60fe4c2c48294e09fcb6838fcf/')
OFFICIAL = 'a561b849ebae10a6f5ef49e26c83cbbcd36c71bf'
FIELD_VERSION = 'lower-bound-518-patch14-q02-q98-source-endpoints-v1'
MEAN = np.array([.485, .456, .406])
STD = np.array([.229, .224, .225])


def verified(root, artifact):
    name, expected, size, _ = artifact
    path = root / name
    if path.stat().st_size != size or digest(path) != expected:
        raise ValueError(f'Fingerprint mismatch: {path}')
    return path


def prepare(root, reference):
    from subprocess import run
    from shutil import copyfileobj
    from urllib.request import urlopen
    root.mkdir(parents=True, exist_ok=True)
    for item in [GRAPH, WEIGHTS] if reference else [GRAPH]:
        name, _, _, base = item
        if not (root / name).exists():
            temp = root / (name + '.part')
            try:
                with urlopen(base + name, timeout=120) as response, temp.open('wb') as output:
                    copyfileobj(response, output)
                if temp.stat().st_size != item[2] or digest(temp) != item[1]:
                    raise ValueError(f'Fingerprint mismatch: {temp}')
                temp.replace(root / name)
            finally:
                temp.unlink(missing_ok=True)
        print(verified(root, item))
    if reference:
        repo = root / 'official'
        if not repo.exists():
            run(['git', 'clone', '--no-checkout', 'https://github.com/DepthAnything/Depth-Anything-V2', str(repo)], check=True)
        command = ['git', '-c', f'safe.directory={repo.resolve().as_posix()}', '-C', str(repo)]
        run([*command, 'checkout', '--detach', OFFICIAL], check=True)


def preprocess(rgb):
    h, w = rgb.shape[:2]
    scale = 518 / min(h, w)
    a, b = (max(518, round(n * scale / 14) * 14) for n in (h, w))
    if a * b > 650_000:
        raise ValueError('Unqualified extreme aspect ratio (attention memory guard)')
    f = cv2.resize(rgb / 255.0, (b, a), interpolation=cv2.INTER_CUBIC)
    return np.ascontiguousarray(((f - MEAN) / STD).transpose(2, 0, 1)[None], dtype=np.float32)


def session(root, threads):
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.add_session_config_entry('session.intra_op.allow_spinning', '0')
    return ort.InferenceSession(verified(root, GRAPH), sess_options=options, providers=['CPUExecutionProvider'])


def predict(ort_session, x):
    d = np.asarray(ort_session.run(None, {ort_session.get_inputs()[0].name: x})[0]).squeeze()
    if d.shape != x.shape[-2:] or not np.isfinite(d).all():
        raise ValueError(f'Invalid graph output: {d.shape}, input {x.shape}')
    return d


def sample_field(grid, native_shape, yy, xx):
    """Bilinear align_corners=True, optionally evaluating only a native crop."""
    h, w = native_shape[:2]
    gh, gw = grid.shape
    y = np.asarray(yy, dtype=np.float32) * ((gh - 1) / max(h - 1, 1))
    x = np.asarray(xx, dtype=np.float32) * ((gw - 1) / max(w - 1, 1))
    iy, ix = y.astype(np.intp), x.astype(np.intp)
    fy, fx = (y - iy).astype(np.float32)[:, None], (x - ix).astype(np.float32)[None, :]
    y1, x1 = np.minimum(iy + 1, gh - 1), np.minimum(ix + 1, gw - 1)
    return ((1 - fy) * ((1 - fx) * grid[iy[:, None], ix] + fx * grid[iy[:, None], x1]) +
            fy * ((1 - fx) * grid[y1[:, None], ix] + fx * grid[y1[:, None], x1]))


def project(grid, shape):
    return sample_field(grid, shape, np.arange(shape[0]), np.arange(shape[1]))


def normalize(raw):
    lo, hi = np.percentile(raw, [2, 98]).tolist()
    if hi - lo < 1e-6:
        raise ValueError('Depth model returned no usable range')
    return np.clip((raw - lo) / (hi - lo), 0, 1).astype(np.float32), [lo, hi]


def cache_field(rgb, source_hash, native_shape, root, output, threads, force=False):
    def identity():
        return dict(source=source_hash, source_shape=list(native_shape[:2]), proxy_shape=list(rgb.shape[:2]),
                    recipe=RECIPE, version=FIELD_VERSION, graph=GRAPH[1], runtime=ort.__version__,
                    preprocessing_sha256=digest(Path(__file__)),
                    proxy_sha256=sha256(rgb.tobytes()).hexdigest())
    spec = identity()
    tag = sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()
    path = output / (tag + '.npz')
    if path.exists() and not force:
        with np.load(path, allow_pickle=False) as z:
            return z['field'], dict(cache_hit=True, inference_s=None, load_s=None, bounds=z['bounds'].tolist(), cache=path.name)
    x = preprocess(rgb)
    t = perf_counter()
    s = session(root, threads)
    setup = perf_counter() - t
    t = perf_counter()
    raw = predict(s, x)
    inference = perf_counter() - t
    field, bounds = normalize(raw)
    temp = path.with_name(f'{path.stem}.{os.getpid()}.npz')
    try:
        np.savez_compressed(temp, field=field, bounds=bounds, identity=json.dumps(spec))
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
    return field, dict(cache_hit=False, inference_s=inference, load_s=setup, bounds=bounds,
                       tensor=list(x.shape), cache=path.name)


if __name__ == '__main__':
    import argparse
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('models', type=Path)
    p.add_argument('--reference', action='store_true')
    a = p.parse_args()
    prepare(a.models, a.reference)
