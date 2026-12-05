"""Test one in-memory change to the pinned export against the official CPU forward."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
import onnxruntime as ort
from onnx.onnx_ml_pb2 import AttributeProto, ModelProto, NodeProto, TensorProto
from model import GRAPH, OFFICIAL, WEIGHTS, predict, preprocess, verified
from photos import digest, load, proxy


def score_cases(session, root):
    from compare import mask_setup, masks, point_sample, polygon, score_mask
    from model import normalize, project
    spec = json.loads(Path(__file__).with_name('cases.json').read_text())
    limits = spec['thresholds']
    results = {}
    for case in spec['cases']:
        if 'pairs' not in case and 'mask' not in case:
            continue
        path = root / case['photo']
        if digest(path) != case['sha256']:
            raise ValueError(f"Source identity changed for {case['id']}")
        rgb = proxy(load(path))
        field, _ = normalize(predict(session, preprocess(rgb)))
        margins = [point_sample(field, near) - point_sample(field, far) for _, near, far in case.get('pairs', [])]
        row = dict(scope=case.get('order_scope', 'clear'), correct=sum(v >= limits['order_delta'] for v in margins),
                   pairs=len(margins))
        if 'mask' in case:
            m = case['mask']
            d = project(field, rgb.shape)
            setup = mask_setup(rgb, d, m, limits)
            coverage = masks(rgb, d, rgb.shape, np.arange(rgb.shape[0]), np.arange(rgb.shape[1]), setup, m, limits)['depth']
            target = polygon(rgb.shape, m['positive'])
            protected = np.logical_or.reduce([polygon(rgb.shape, r) for r in m['protected']]) & ~target
            row['mask'] = score_mask(coverage, ~(target | protected), target, protected)
        results[case['id']] = row
    return results


def corrected_bytes(content):
    graph = ModelProto.FromString(content)
    resize = next(n for n in graph.graph.node if n.name == '/Resize')
    source, _, _, sizes = resize.input
    prefix = 'review_position_'
    operations = []
    def node(op, inputs, output):
        added = NodeProto(op_type=op, input=inputs, output=[prefix+output])
        operations.append(added)
        return added

    graph.graph.initializer.add(name=prefix+'offset', data_type=TensorProto.FLOAT,
                                dims=[4], float_data=[0., 0., .1, .1])
    node('Shape', [source], 'shape')
    for src, out in [(sizes, 'requested'), (prefix+'shape', 'original')]:
        node('Cast', [src], out).attribute.add(name='to', type=AttributeProto.INT, i=TensorProto.FLOAT)
    node('Add', [prefix+'requested', prefix+'offset'], 'adjusted')
    node('Div', [prefix+'adjusted', prefix+'original'], 'scales')
    del resize.input[:]
    resize.input.extend([source, '', prefix+'scales'])
    index = next(i for i, n in enumerate(graph.graph.node) if n.name == resize.name)
    for added in reversed(operations):
        graph.graph.node.insert(index, added)
    return graph.SerializeToString()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('models', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('photos', type=Path, nargs='+')
    p.add_argument('--cases-root', type=Path)
    a = p.parse_args()
    official = (a.models/'official').resolve()
    git = ['git','-c',f'safe.directory={official.as_posix()}','-C',str(official)]
    if (subprocess.check_output([*git,'rev-parse','HEAD'],text=True).strip()!=OFFICIAL or
            subprocess.check_output([*git,'status','--porcelain','--untracked-files=no'],text=True).strip()):
        raise ValueError('Reference checkout changed')
    sys.path.insert(0, str(official))
    import torch
    from depth_anything_v2.dpt import DepthAnythingV2
    torch.set_num_threads(2)
    net = DepthAnythingV2(encoder='vits', features=64, out_channels=[48,96,192,384]).eval()
    net.load_state_dict(torch.load(verified(a.models, WEIGHTS), map_location='cpu', weights_only=True))
    assert net.pretrained.interpolate_offset == .1
    baseline = verified(a.models, GRAPH)
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    sessions = {k: ort.InferenceSession(v, opts, providers=['CPUExecutionProvider'])
                for k,v in [('original',str(baseline)), ('offset',corrected_bytes(baseline.read_bytes()))]}
    rows = []
    with torch.inference_mode():
        for path in a.photos:
            x = preprocess(proxy(load(path)))
            ref = net(torch.from_numpy(x)).numpy().squeeze()
            span = float(np.diff(np.percentile(ref,[2,98]))[0])
            for name, session in sessions.items():
                diff = abs(predict(session,x)-ref)
                worst, mean = float(diff.max()), float(diff.mean())
                rows.append(dict(photo=path.name, sha256=digest(path), shape=list(x.shape), graph=name,
                                 max_abs=worst, mean_abs=mean, max_fraction=worst/span,
                                 mean_fraction=mean/span, passed=worst/span < .005 and mean/span < .0005))
    cases = score_cases(sessions['offset'], a.cases_root) if a.cases_root else {}
    a.output.write_text(json.dumps(dict(torch=torch.__version__, runtime=ort.__version__,
                        graph_sha256=GRAPH[1], weights_sha256=WEIGHTS[1], rows=rows, cases=cases), indent=2), encoding='utf8')


if __name__ == '__main__':
    main()
