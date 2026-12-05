"""Post-hoc placement control with the same three-click allowance and locked crop."""
import json
import numpy as np
from other_trials import native_crop, native_label
from sources import PHOTO_ROOT, OUTPUT, proxy, read
from trial import HERE, clicked, crop, ev, fraction, full_refine, iou, load_method, overlay, panel
from lab_core import verified_file, write_receipt


def main():
    case = next(row for row in json.loads((HERE/'cases.json').read_text())['objects'] if row['id'] == 'glass')
    path = PHOTO_ROOT / case['source']
    original = json.loads((OUTPUT / 'object-results.json').read_text())['results']['glass']
    source_hash = original['source']['source_sha256']
    verified_file(path, source_hash)
    full = read(path)
    thumb = proxy(full)
    rgb = np.asarray(full)
    gt = native_label(rgb, case, thumb, full)
    rect = native_crop(case['crops']['clear-straw'], thumb.size, full.size)
    source = crop(rgb, rect)
    rows = [[('Source | 100%', source), ('Frozen silhouette', overlay(source, crop(gt, rect).astype(np.uint16)*65535))]]
    results = {}
    engine, _ = load_method('sam-tiny')
    for name, last in [('Original third click', case['clicks'][2]),
                       ('Third click on clear straw', [*case['crops']['clear-straw'], 1])]:
        points = [*case['clicks'][:2], last]
        for mask, step in clicked(engine, thumb, points, case['box']):
            pass
        alpha = full_refine(rgb, mask)
        local = crop(alpha, rect)
        results[name] = dict(points=points, whole_iou=iou(gt, alpha>=32768),
                             straw_recall_percent=fraction(local>=32768, crop(gt, rect)))
        rows.append([(name, overlay(source, local)), ('+2 EV', ev(source, local, 2))])
    panel(OUTPUT, 'review-straw', rows, 'Clear straw | same photo and three clicks')
    write_receipt(OUTPUT / 'review-straw.json', {'source_sha256': source_hash, 'results': results})


if __name__ == '__main__':
    main()
