"""Optional EfficientDet-Lite0 CPU pass using the published MediaPipe task."""

from importlib.metadata import version
from pathlib import Path


def lite_pack(pack, threads):
    import numpy as np
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions
    from mediapipe.tasks.python.vision import ObjectDetector, ObjectDetectorOptions, RunningMode
    from PIL import Image, ImageOps

    model = pack['efficientdet-lite0-int8.tflite']
    tags = ['person', 'bird', 'car', 'dog', 'cat']
    detector = ObjectDetector.create_from_options(ObjectDetectorOptions(
        base_options=BaseOptions(model_asset_path=model, delegate=BaseOptions.Delegate.CPU),
        running_mode=RunningMode.IMAGE, score_threshold=0., max_results=100, category_allowlist=tags))

    def infer(im):
        proxy = ImageOps.contain(im, (320, 320), Image.Resampling.BILINEAR)
        l, t = (320-proxy.width)//2, (320-proxy.height)//2
        canvas = Image.new('RGB', (320, 320))
        canvas.paste(proxy, (l, t))
        frame = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(canvas))
        detections = detector.detect(frame).detections
        selected, evidence = {}, []
        for row in detections:
            box = row.bounding_box
            a, b = box.origin_y, box.origin_x
            c, d = a+box.height, b+box.width
            if not (l <= (b+d)/2 < l+proxy.width and t <= (a+c)/2 < t+proxy.height):
                continue
            x0 = max(0, b-l) * im.width/proxy.width
            y0 = max(0, a-t) * im.height/proxy.height
            x1 = min(proxy.width, d-l) * im.width/proxy.width
            y1 = min(proxy.height, c-t) * im.height/proxy.height
            if x1 <= x0 or y1 <= y0:
                continue
            for cat in row.categories:
                tag, score = cat.category_name, float(cat.score)
                if tag in tags and score > 0:
                    selected[tag] = max(score, selected.get(tag, 0))
                    evidence.append({'tag': tag, 'score': score, 'xywh': [x0, y0, x1-x0, y1-y0]})
        infer.boxes = evidence
        return selected

    return tags, infer, {'runtime': f"MediaPipe Tasks CPU {version('mediapipe')}", 'model': Path(model).name,
                         'thread_note': 'MediaPipe task controls CPU delegate threads internally'}
