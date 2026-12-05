"""Offline, single-candidate CPU worker. Requires frozen human-viewed labels."""

import argparse
import gc
import os
import sys
from pathlib import Path
from time import perf_counter

from labels import digest, read_json, verify_case
from models import MODELS, get_pack
from sample import OUTPUT, save_json
from eval_shared import fit_threshold


def peak_bytes():
    if sys.platform == 'win32':
        import ctypes as c
        from ctypes import wintypes as w
        class Counters(c.Structure):
            _fields_ = [('size', w.DWORD), ('faults', w.DWORD)] + [
                (k, c.c_size_t) for k in ('peak_ws', 'ws', 'peak_paged', 'paged',
                                        'peak_nonpaged', 'nonpaged', 'pagefile', 'peak_pagefile')]
        row = Counters()
        row.size = c.sizeof(row)
        proc = c.windll.kernel32.GetCurrentProcess
        proc.restype = w.HANDLE
        get = c.windll.psapi.GetProcessMemoryInfo
        get.argtypes = (w.HANDLE, c.POINTER(Counters), w.DWORD)
        if not get(proc(), c.byref(row), row.size):
            raise c.WinError()
        return row.peak_ws
    import resource
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * (1 if sys.platform == 'darwin' else 1024)


def norm(v):
    import numpy as np
    v = np.asarray(v, dtype=np.float32)
    lengths = np.linalg.norm(v, axis=-1, keepdims=True)
    if np.any(lengths <= 0) or not np.isfinite(lengths).all():
        raise ValueError('invalid embedding')
    return v / lengths


def tokenize(path, prompts, length, pad):
    import numpy as np
    from tokenizers import Tokenizer
    tok = Tokenizer.from_file(path)
    tok.enable_padding(length=length, pad_id=pad, pad_token='[PAD]')
    # Reject overruns instead of silently dropping a tag noun.
    ids, mask = zip(*[(e.ids, e.attention_mask) for e in tok.encode_batch(prompts)])
    if any(len(row) != length or row[0] != 49406 or 49407 not in row for row in ids):
        raise ValueError('unexpected CLIP token sequence')
    return np.asarray(ids, np.int64), np.asarray(mask, np.int64)


def clip_pack(pack, prompts, threads):
    import numpy as np
    from PIL import Image, ImageOps
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL

    def session(key):
        return ort.InferenceSession(pack[key], sess_options=options, providers=['CPUExecutionProvider'])

    text_start = perf_counter()
    text = session('clip-text.onnx')
    ids, mask = tokenize(pack['clip-tokenizer.json'], prompts, 77, 49407)
    vals = {'input_ids': ids, 'attention_mask': mask}
    vector = norm(text.run(['text_embeds'], {x.name: vals[x.name] for x in text.get_inputs()})[0])
    del text
    gc.collect()
    text_ms = (perf_counter() - text_start)*1000
    vision = session('clip-vision.onnx')
    mean = np.array([.48145466, .4578275, .40821073], np.float32)
    std = np.array([.26862954, .26130258, .27577711], np.float32)

    def infer(im):
        crop = ImageOps.fit(im, (224, 224), Image.Resampling.BICUBIC)
        tensor = ((np.asarray(crop, dtype=np.float32)/255 - mean)/std).transpose(2, 0, 1)[None]
        image = norm(vision.run(['image_embeds'], {'pixel_values': np.ascontiguousarray(tensor)})[0])[0]
        return image @ vector.T

    return infer, vector, {'runtime': f'ORT CPU {ort.__version__}', 'text_load_and_encode_ms': text_ms}


def pe_pack(pack, prompts, threads):
    import numpy as np
    from PIL import Image
    import torch
    import timm
    import open_clip
    from open_clip.model import CustomTextCLIP
    from safetensors.torch import load_file
    torch.set_num_threads(threads)
    torch.set_num_interop_threads(1)
    conf = read_json(Path(pack['pe-config.json']))['model_cfg']
    conf.pop('custom_text')
    model = CustomTextCLIP(**conf).eval()
    weights = load_file(pack['pe.safetensors'], device='cpu')
    model.load_state_dict(weights, strict=True)
    del weights
    count = sum(p.numel() for p in model.parameters())
    vision_count = sum(p.numel() for p in model.visual.parameters())
    text_start = perf_counter()
    ids, _ = tokenize(pack['pe-tokenizer.json'], prompts, 32, 0)
    with torch.inference_mode():
        vector = norm(model.encode_text(torch.from_numpy(ids)).numpy())
    del model.text
    text_ms = (perf_counter()-text_start)*1000

    def infer(im):
        x = np.asarray(im.resize((384, 384), Image.Resampling.BILINEAR), dtype=np.float32)
        x = np.ascontiguousarray((x/127.5 - 1).transpose(2, 0, 1)[None])
        with torch.inference_mode():
            image = norm(model.encode_image(torch.from_numpy(x)).numpy())[0]
        return image @ vector.T

    return infer, vector, {'runtime': f'PyTorch CPU {torch.__version__}, timm {timm.__version__}, OpenCLIP {open_clip.__version__}',
                           'parameters': count, 'vision_parameters': vision_count, 'text_encode_ms': text_ms}


def face_pack(name, pack, p, threads):
    import cv2
    import numpy as np
    cv2.setNumThreads(threads)
    cv2.ocl.setUseOpenCL(False)
    if name == 'haar':
        detector = cv2.CascadeClassifier(pack['haar-frontal.xml'])
        if detector.empty():
            raise ValueError('could not read Haar cascade')

        def infer(im):
            gray = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2GRAY)
            min_size = p['haar_min_size']
            boxes = detector.detectMultiScale(gray, scaleFactor=p['haar_scale_factor'],
                                              minNeighbors=p['haar_min_neighbors'], minSize=(min_size, min_size))
            return [{'xywh': list(map(int, r))} for r in boxes]
    else:
        graph = pack['yunet-2026may.onnx' if name == 'yunet-new' else 'yunet-2023mar.onnx']
        detector = cv2.FaceDetectorYN.create(graph, '', (384, 384), p['yunet_score'], p['yunet_nms'], 5000,
                                             cv2.dnn.DNN_BACKEND_DEFAULT, cv2.dnn.DNN_TARGET_CPU)

        def infer(im):
            bgr = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)
            detector.setInputSize(im.size)
            _, res = detector.detect(bgr)
            if res is None:
                return []
            boxes = []
            for x, y, w, h, *rest in res.tolist():
                x0, y0 = max(0, x), max(0, y)
                x1, y1 = min(im.width, x+w), min(im.height, y+h)
                if x1 > x0 and y1 > y0:
                    boxes.append({'xywh': [x0, y0, x1-x0, y1-y0], 'score': rest[-1]})
            return boxes
    return infer, {'runtime': f'OpenCV CPU {cv2.__version__}', 'dnn_engine': os.environ.get('OPENCV_FORCE_DNN_ENGINE')}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('name', choices=['clip', 'pe', 'haar', 'yunet-new', 'yunet-old', 'lite'])
    ap.add_argument('--output', type=Path, default=OUTPUT)
    ap.add_argument('--models', type=Path, default=MODELS)
    ap.add_argument('--threads', type=int, default=2)
    ap.add_argument('--result-suffix', default='', help='e.g. -serial to keep the initial results')
    ap.add_argument('--serial-timing', action='store_true', help='label as a serial re-time, with other jobs stopped by the caller')
    a = ap.parse_args()
    if any(c not in '-_0123456789abcdefghijklmnopqrstuvwxyz' for c in a.result_suffix):
        ap.error('unsafe result suffix')
    for n in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):
        os.environ[n] = str(a.threads)
    os.environ['TOKENIZERS_PARALLELISM'] = 'false'
    from PIL import Image
    import numpy as np
    out = a.output
    dst = out / f'{a.name}{a.result_suffix}.json'
    if dst.exists():
        ap.error(f'{dst.name} exists; provide a new --result-suffix')
    t = perf_counter()
    case, records = verify_case(out)
    p, labels = case['protocol'], case['labels']
    family = a.name if a.name in ('clip', 'pe', 'lite') else 'faces'
    if family == 'lite':
        prior = read_json(out / 'summary.json') if (out / 'summary.json').exists() else {}
        if not prior.get('run_lite') or prior.get('case_sha256') != digest(out / 'case.json'):
            ap.error('summarize CLIP and PE first; Lite requires the shared small-object miss gate')
    pack = get_pack(a.models, family)
    verify_ms = (perf_counter()-t)*1000
    tag_model = family != 'faces'
    tags = [*p['scene_tags'].values(), *p['object_tags'].values()]
    t = perf_counter()
    if family == 'lite':
        from efficientdet import lite_pack
        tags, infer, meta = lite_pack(pack, a.threads)
    elif tag_model:
        prompts = [p['prompt'].format(tag=tag) for tag in tags]
        infer, vectors, meta = (clip_pack if family == 'clip' else pe_pack)(pack, prompts, a.threads)
        np.save(out / f'{a.name}-text-vectors{a.result_suffix}.npy', vectors, allow_pickle=False)
    else:
        infer, meta = face_pack(a.name, pack, p, a.threads)
    startup_ms = (perf_counter()-t)*1000
    rows = {}
    peaks = [peak_bytes()]
    threshold = {}
    for split in ('calibration', 'held-out'):
        for record in records:
            if record['split'] != split:
                continue
            idx = record['id']
            t = perf_counter()
            with Image.open(out / 'thumbs' / f'{idx}.jpg') as f:
                image = f.convert('RGB')
            decode_ms = (perf_counter()-t)*1000
            t = perf_counter()
            pred = infer(image)
            ms = (perf_counter()-t)*1000
            peaks.append(peak_bytes())
            if peaks[-1] > p['memory_guard_gib'] * 1024**3:
                raise MemoryError('isolated worker exceeded guard')
            if tag_model and family != 'lite':
                pred = dict(zip(tags, map(float, pred), strict=True))
            rows[idx] = {'prediction': pred, 'ms': ms, 'thumbnail_open_ms': decode_ms}
            if family == 'lite':
                rows[idx]['detections'] = infer.boxes
        if tag_model and split == 'calibration':
            for tag in tags:
                examples = [(rows[idx]['prediction'].get(tag, -float('inf')), tag in labels[idx]['scenes'] + labels[idx]['objects'])
                            for idx in rows]
                threshold[tag] = fit_threshold(examples, p['tag_precision_gate'], p['calibration_min_true_positives'])
            save_json(out / f'{a.name}{a.result_suffix}-thresholds.json',
                      {'case_sha256': digest(out / 'case.json'), 'minimum_cosine_or_confidence': threshold})
    timing_note = p['timing'].replace('Measured under concurrent load', 'Serial re-time') if a.serial_timing else p['timing']
    save_json(dst, {'case_sha256': digest(out / 'case.json'), 'candidate': a.name, **meta, 'threads': a.threads,
                    'timing_note': timing_note, 'verify_ms': verify_ms, 'startup_ms': startup_ms,
                    'peak_working_set_bytes': max(peaks), 'thresholds': threshold, 'rows': rows})
    ms = [r['ms'] for r in rows.values()][1:]
    run_type = 'Serial re-time' if a.serial_timing else 'Measured under concurrent load'
    print(f'{a.name}: {len(rows)} thumbnails; {np.median(ms):.2f} ms median, {np.percentile(ms,95):.2f} ms p95; '
          f'{max(peaks)/2**20:.1f} MiB peak. {run_type}, indicative only.', flush=True)


if __name__ == '__main__':
    main()
