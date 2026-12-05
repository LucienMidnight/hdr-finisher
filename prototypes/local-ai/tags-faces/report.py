"""Summarize verified results and build a small local review gallery."""

import argparse
from collections import Counter
from pathlib import Path

import numpy as np

from eval_shared import match_faces
from labels import digest, read_json, verify_case
from sample import OUTPUT, save_json, sheets


def fraction(a, b):
    return a/b if b else None


def face_metrics(result, held, labels, p):
    count = Counter()
    details = {}
    for idx in held:
        actual = labels[idx]['faces']
        pred = result['rows'][idx]['prediction']
        match = match_faces(pred, actual, p['face_min_height_px'], p['face_iou'])
        details[idx] = match
        hit = set(match['matches'].values())
        count.update({'tp': match['tp'], 'fp': len(match['fp']), 'fn': len(match['fn']),
                      'small_tp': match['small_tp'], 'small_n': match['small_n']})
        if not actual:
            count.update({'no_label_photos': 1, 'no_label_photos_with_fp': int(bool(match['fp'])),
                          'no_label_fp': len(match['fp'])})
            if 'person' not in labels[idx]['objects']:
                count.update({'strict_negative_photos': 1, 'strict_negative_photos_with_fp': int(bool(match['fp'])),
                              'strict_negative_fp': len(match['fp'])})
        for k in ('profile', 'backlit'):
            js = {j for j, t in enumerate(actual) if t[k] and t['xywh'][3] >= p['face_min_height_px']}
            count.update({k+'_n': len(js), k+'_tp': len(js & hit)})
        js = {j for j, t in enumerate(actual) if p['face_min_height_px'] <= t['xywh'][3] <= 47}
        count.update({'near_floor_n': len(js), 'near_floor_tp': len(js & hit)})
    precision = fraction(count['tp'], count['tp'] + count['fp'])
    recall = fraction(count['tp'], count['tp'] + count['fn'])
    advanced = precision is not None and recall is not None and precision >= p['face_precision_gate'] and recall >= p['face_recall_gate']
    return {**count, 'precision': precision, 'recall': recall, 'pass': advanced, 'photos': details}


def tag_metrics(display, labels, p):
    report = {}
    for category, tags, field in [('scene', list(p['scene_tags'].values()), 'scenes'),
                                  ('object', list(p['object_tags'].values()), 'objects')]:
        per_tag = {}
        for t in tags:
            per_tag[t] = {'correct': sum(t in d and t in labels[idx][field] for idx, d in display.items()),
                          'shown': sum(t in d for d in display.values()),
                          'actual': sum(t in labels[idx][field] for idx in display)}
        metrics = {k: sum(d[k] for d in per_tag.values()) for k in ('correct', 'shown', 'actual')}
        shown_images = sum(bool(set(tags) & d) for d in display.values())
        report[category] = {**metrics, 'photos_with_suggestion': shown_images, 'coverage': fraction(shown_images, len(display)),
                            'precision': fraction(metrics['correct'], metrics['shown']),
                            'recall': fraction(metrics['correct'], metrics['actual']), 'per_tag': per_tag}
    correct = sum(r['correct'] for r in report.values())
    shown = sum(r['shown'] for r in report.values())
    overall = fraction(correct, shown)
    report.update({'photos': len(display), 'photos_with_suggestion': sum(bool(s) for s in display.values()),
                   'precision': overall, 'correct': correct, 'shown': shown,
                   'precision_pass': overall is not None and overall >= p['tag_precision_gate'],
                   'recall_goal': all(report[c]['recall'] is not None and report[c]['recall'] >= p['tag_recall_goal_per_category']
                                      for c in ('scene', 'object'))})
    return report


def selections(result, held):
    return {idx: {t for t, limit in result['thresholds'].items() if limit is not None
                  and result['rows'][idx]['prediction'].get(t, -float('inf')) >= limit} for idx in held}


def speed(r):
    rows = list(r['rows'].values())
    values = np.array([x['ms'] for x in rows[1:]])
    return {'ms_median': float(np.median(values)), 'ms_p95': float(np.percentile(values, 95)),
            'thumbs_per_second': 1000 / float(values.mean()), 'first_ms': rows[0]['ms'],
            'peak_MiB': r['peak_working_set_bytes']/2**20, 'startup_ms': r['startup_ms'],
            'thumbnail_open_median_ms': float(np.median([x['thumbnail_open_ms'] for x in rows]))}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--output', type=Path, default=OUTPUT)
    a = ap.parse_args()
    out = a.output
    case, records = verify_case(out)
    p, labels = case['protocol'], case['labels']
    case_digest = digest(out / 'case.json')
    results = {}
    for name in ['clip', 'pe', 'yunet-new', 'yunet-old', 'haar', 'lite']:
        if (out / f'{name}.json').exists():
            r = read_json(out / f'{name}.json')
            if r['case_sha256'] != case_digest or set(r['rows']) != labels.keys():
                raise ValueError(f'{name} results do not match frozen photos and labels')
            results[name] = r
    held = [r['id'] for r in records if r['split'] == 'held-out']
    summary = {'case_sha256': case_digest, 'counts': dict(Counter(r['split'] for r in records)),
               'timing_note': p['timing'], 'candidates': {}}
    face_names = [n for n in ('yunet-new', 'yunet-old', 'haar') if n in results]
    tag_names = [n for n in ('clip', 'pe', 'lite') if n in results]
    small = {(idx, t) for idx in held for t in labels[idx]['small_objects']}
    suggestions = {n: selections(results[n], held) for n in tag_names}
    for n in face_names:
        summary['candidates'][n] = {**speed(results[n]), **face_metrics(results[n], held, labels, p)}
    for n, d in suggestions.items():
        summary['candidates'][n] = {**speed(results[n]), **tag_metrics(d, labels, p),
                                    'small_correct': sorted([idx, t] for idx, t in small if t in d[idx])}
    summary['small_object_positive_pairs'] = sorted([idx, t] for idx, t in small)
    if {'clip', 'pe'} <= suggestions.keys():
        shared_miss = sorted([idx,t] for idx,t in small if not any(t in suggestions[n][idx] for n in ('clip','pe')))
        summary['small_shared_misses'] = shared_miss
        summary['run_lite'] = len(shared_miss) >= 2
    if 'lite' in suggestions:
        d = suggestions['lite']
        for n in ('clip', 'pe'):
            if n in suggestions:
                joined = {idx: tags | d[idx] for idx, tags in suggestions[n].items()}
                summary['candidates'][f'{n}+lite'] = {**tag_metrics(joined, labels, p),
                    'small_correct': sorted([idx, t] for idx, t in small if t in joined[idx])}
    save_json(out / 'summary.json', summary)

    def paint_face(draw, x, y, r, _):
        idx = r['id']
        truth = labels[idx]['faces']
        for f in truth:
            if f['xywh'][3] >= p['face_min_height_px']:
                l, t, w, h = f['xywh']
                draw.rectangle((x+l, y+t, x+l+w, y+t+h), outline='#74f4a7', width=2)
        for n, color in (('haar', '#f6b44d'), ('yunet-new', '#58d7ff')):
            if n in results:
                for f in results[n]['rows'][idx]['prediction']:
                    l,t,w,h = f['xywh']
                    draw.rectangle((x+l-1, y+t-1, x+l+w+1, y+t+h+1), outline=color, width=1)
        return 'Label green / YuNet cyan / Haar gold'

    if face_names:
        candidates = summary['candidates']
        scoring = Counter({idx: sum(2*len(candidates[n]['photos'][idx]['fn']) + len(candidates[n]['photos'][idx]['fp']) for n in face_names)
                           for idx in held})
        for idx in held:
            if any((labels[idx]['faces'][i]['profile'] or labels[idx]['faces'][i]['backlit'])
                   for n in face_names for i in candidates[n]['photos'][idx]['fn']):
                scoring[idx] += 2
        false_alarms = [idx for idx in held if not labels[idx]['faces']
                        and any(candidates[n]['photos'][idx]['fp'] for n in face_names)]
        priority = list(dict.fromkeys(false_alarms + [idx for idx, _ in scoring.most_common()]))
        worst = set(priority[:12])
        sheets(out, records, labels, prefix='review-face', selected=worst, draw_annotations=paint_face)

    def paint_tags(draw, x, y, r, label):
        idx = r['id']
        # Short codes keep readily comparable annotations below the picture.
        fmt = lambda values: ''.join(k for k,v in (p['scene_tags'] | p['object_tags']).items() if v in values) or '-'
        return '   '.join([f"Label {fmt(label['scenes']+label['objects'])}"] +
                         [f'{n.upper()} {fmt(suggestions[n][idx])}' for n in tag_names])

    if tag_names:
        sorted_errors = sorted(held, key=lambda idx: (sum(len(set(labels[idx]['scenes']+labels[idx]['objects']) ^ suggestions[n][idx])
                                                       for n in tag_names if n != 'lite'), idx), reverse=True)
        priority = list(dict.fromkeys([idx for idx, _ in summary.get('small_shared_misses', [])] + sorted_errors))[:12]
        sheets(out, records, labels, prefix='review-tag', selected=set(priority), draw_annotations=paint_tags)
    if 'lite' in suggestions and small:
        def paint_small(draw, x, y, r, label):
            accepted = suggestions['lite'][r['id']]
            for d in results['lite']['rows'][r['id']]['detections']:
                if d['tag'] not in accepted or d['score'] < results['lite']['thresholds'][d['tag']]:
                    continue
                l, t, w, h = d['xywh']
                draw.rectangle((x+l, y+t, x+l+w, y+t+h), outline='#58d7ff', width=2)
                draw.text((x+l, max(y, y+t-15)), d['tag'], fill='#58d7ff')
            return 'Small: ' + ', '.join(label['small_objects']) + ' | Lite accepted: ' + (', '.join(sorted(accepted)) or '-')

        sheets(out, records, labels, prefix='review-small', selected={idx for idx, _ in small}, draw_annotations=paint_small)
    for n, m in summary['candidates'].items():
        print(n, {k:v for k,v in m.items() if k not in {'photos','scene','object','small_correct'}})
    print('Held-out small positives:', len(small), 'shared misses:', summary.get('small_shared_misses'), flush=True)


if __name__ == '__main__':
    main()
