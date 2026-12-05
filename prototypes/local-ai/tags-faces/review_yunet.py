"""Repeat a fixed scale/threshold sensitivity grid on the original frozen face labels."""
import argparse
from io import BytesIO
import os
from pathlib import Path

os.environ.setdefault('OPENCV_FORCE_DNN_ENGINE', '4')
from PIL import Image
from benchmark import face_pack
from labels import digest, verify_case
from models import MODELS, get_pack
from report import face_metrics
from sample import OUTPUT, load_thumbnail, save_json


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--photos', type=Path, required=True)
    args = parser.parse_args()
    import pillow_heif
    pillow_heif.register_heif_opener(thumbnails=False)
    case, records = verify_case(OUTPUT)
    protocol = case['protocol']
    pack = get_pack(MODELS, 'faces')
    thresholds = (.85, .70, .50)
    infer, runtime = face_pack('yunet-new', pack, {**protocol, 'yunet_score': min(thresholds)}, 2)
    results = {}
    for edge in (384, 960):
        rows = {}
        for record in records:
            idx = record['id']
            if edge == 384:
                with Image.open(OUTPUT / 'thumbs' / (idx + '.jpg')) as source:
                    image = source.convert('RGB')
            else:
                source, method = load_thumbnail(args.photos / record['path'], edge)
                assert method == record['recipe']
                with BytesIO() as buffer:
                    source.save(buffer, format='JPEG', quality=90, subsampling=0)
                    buffer.seek(0)
                    with Image.open(buffer) as encoded:
                        image = encoded.convert('RGB')
            sx, sy = record['width']/image.width, record['height']/image.height
            if abs(sx/sy - 1) > .015:
                raise ValueError(f'Frame changed for {idx}')
            boxes = infer(image)
            for b in boxes:
                b['xywh'] = [v*s for v, s in zip(b['xywh'], (sx, sy, sx, sy))]
            rows[idx] = boxes
        for score in thresholds:
            selected = {idx: {'prediction': [b for b in boxes if b['score'] >= score]} for idx, boxes in rows.items()}
            for split in ('calibration', 'held-out'):
                ids = [r['id'] for r in records if r['split'] == split]
                metrics = face_metrics({'rows': selected}, ids, case['labels'], protocol)
                metrics.pop('photos')
                results[f'{edge}/{score}/{split}'] = metrics
    save_json(OUTPUT / 'review-yunet.json', {'case_sha256': digest(OUTPUT / 'case.json'),
              'runtime': runtime, 'graph': 'yunet-2026may.onnx', 'results': results})


if __name__ == '__main__':
    main()
