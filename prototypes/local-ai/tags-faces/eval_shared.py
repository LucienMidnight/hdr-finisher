import math


def fit_threshold(examples, precision=.90, min_tp=2):
    """Choose a cutoff only from the fixed calibration examples."""
    positives = 0
    count = 0
    best = None
    ordered = sorted(((float(s), bool(actual)) for s, actual in examples if math.isfinite(s)), reverse=True)
    for i, (score, actual) in enumerate(ordered):
        positives += actual
        count += 1
        if i+1 < len(ordered) and score == ordered[i+1][0]:
            continue
        if positives >= min_tp and positives / count >= precision:
            match = (positives, positives / count, score)
            if best is None or match > best:
                best = match
    return None if best is None else best[-1]


def iou(a, b):
    x, y, w, h = a
    u, v, s, t = b
    inter = max(0, min(x+w, u+s)-max(x, u))*max(0, min(y+h, v+t)-max(y, v))
    union = w*h+s*t-inter
    return inter / union if union > 0 else 0


def match_faces(pred, truth, min_height, overlap):
    """Maximize one-to-one matches for eligible boxes, then small/ignored boxes."""
    large = {j for j, t in enumerate(truth) if t['xywh'][3] >= min_height}
    small = set(range(len(truth))) - large
    selected = {}
    for subset in (large, small):
        by_detection = {}
        taken = set(selected)
        matches = {j: sorted((i for i, p in enumerate(pred) if i not in taken and iou(p['xywh'], truth[j]['xywh']) >= overlap),
                             key=lambda i: (-iou(pred[i]['xywh'], truth[j]['xywh']), i)) for j in subset}

        def assign(label, visited):
            for i in matches[label]:
                if i not in visited:
                    visited.add(i)
                    if i not in by_detection or assign(by_detection[i], visited):
                        by_detection[i] = label
                        return True
            return False

        for j in sorted(subset):
            assign(j, set())
        selected.update(by_detection)
    actual = set(selected.values())
    return {'matches': selected, 'tp': len(large & actual), 'fn': sorted(large - actual),
            'small_tp': len(small & actual), 'small_n': len(small),
            'fp': sorted(set(range(len(pred))) - selected.keys()), 'large_n': len(large)}
