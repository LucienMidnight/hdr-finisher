"""Freeze agent-made thumbnail labels before inference, or rebuild the label sheets."""

import argparse
import hashlib
import json
from pathlib import Path

from sample import HERE, OUTPUT, save_json, sheets


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def parse_labels(text, records, protocol):
    labels = {}
    by_id = {r['id']: r for r in records}
    scenes, objects = protocol['scene_tags'], protocol['object_tags']
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        idx, sc, ob, small, faces = [x.strip() for x in line.split('|')]
        assert idx in by_id and idx not in labels, line
        assert set(sc) <= scenes.keys() and set(ob) <= objects.keys(), line
        assert set(small) <= set(ob) & set('pbcdk'), line
        assert len(set(sc)) == len(sc) and len(set(ob)) == len(ob), line
        label = {'scenes': [scenes[k] for k in sc], 'objects': [objects[k] for k in ob],
                 'small_objects': [objects[k] for k in small], 'faces': []}
        for coords in filter(None, faces.split(';')):
            values = coords.strip().split(',')
            x, y, w, h = map(int, values[:4])
            flags = values[4].strip() if len(values) == 5 else ''
            assert len(values) in (4, 5) and set(flags) <= {'p', 'b'}, (line, flags)
            assert 0 <= x < x+w <= by_id[idx]['width'] and 0 <= y < y+h <= by_id[idx]['height'], line
            assert h >= protocol['face_small_min_height_px'], line
            label['faces'].append({'xywh': [x, y, w, h], 'profile': 'p' in flags, 'backlit': 'b' in flags})
        labels[idx] = label
    assert set(labels) == by_id.keys(), f'Missing labels: {sorted(by_id.keys()-labels.keys())}'
    return labels


def verify_case(output):
    case = read_json(output / 'case.json')
    sample = output / 'sample.json'
    if digest(sample) != case['sample_sha256']:
        raise ValueError('sample changed since labels were frozen')
    records = read_json(sample)['records']
    events = {}
    for record in records:
        group = record['event'].casefold()
        if events.setdefault(group, record['split']) != record['split']:
            raise ValueError('event crosses the split')
        if digest(output / 'thumbs' / (record['id'] + '.jpg')) != record['sha256']:
            raise ValueError(f"thumbnail changed: {record['id']}")
    return case, records


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--output', type=Path, default=OUTPUT)
    ap.add_argument('--input', type=Path, required=True, help='private plain-text label table')
    args = ap.parse_args()
    out = args.output
    if any((out / n).exists() for n in ('case.json', 'clip.json', 'pe.json', 'yunet-new.json', 'haar.json')):
        ap.error('case already frozen or predictions present; preserve this experiment')
    sample_path = out / 'sample.json'
    protocol = read_json(HERE / 'protocol.json')
    records = read_json(sample_path)['records']
    if len(records) < 100:
        ap.error('need at least 100 distinct photos')
    table = parse_labels(args.input.read_text(encoding='utf-8'), records, protocol)
    case = {'sample_sha256': digest(sample_path), 'protocol_sha256': digest(HERE / 'protocol.json'),
            'table_sha256': digest(args.input), 'protocol': protocol, 'labels': table}
    save_json(out / 'case.json', case)
    sheets(out, records, table, prefix='labels')
    print(f'Frozen {len(records)} photo labels: {digest(out / "case.json")}')


if __name__ == '__main__':
    main()
