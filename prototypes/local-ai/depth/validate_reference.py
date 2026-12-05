"""Compare the pinned graph to the actual official PyTorch forward on the same tensor."""
import argparse
import json
from pathlib import Path
from subprocess import check_output
import sys
from time import perf_counter

import numpy as np

from model import GRAPH, OFFICIAL, WEIGHTS, predict, preprocess, session, verified
from photos import digest, load, proxy


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('models', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('photos', type=Path, nargs='+')
    p.add_argument('--threads', type=int, default=2)
    a = p.parse_args()
    check = json.loads(Path(__file__).with_name('cases.json').read_text(encoding='utf-8'))['thresholds']
    repo = (a.models / 'official').resolve()
    command = ['git', '-c', f'safe.directory={repo.as_posix()}', '-C', str(repo)]
    if check_output([*command, 'rev-parse', 'HEAD'], text=True).strip() != OFFICIAL or check_output([*command,'status','--porcelain','--untracked-files=no'],text=True).strip():
        raise ValueError('Unverified upstream checkout')
    sys.path.insert(0, str(repo))
    import torch
    from depth_anything_v2.dpt import DepthAnythingV2
    torch.set_num_threads(a.threads)
    net = DepthAnythingV2(encoder='vits', features=64, out_channels=[48, 96, 192, 384]).eval()
    net.load_state_dict(torch.load(verified(a.models, WEIGHTS), map_location='cpu', weights_only=True))
    ort_session = session(a.models, a.threads)
    rows = []
    for path in a.photos:
        rgb = proxy(load(path))
        x = preprocess(rgb)
        # The upstream convenience function auto-selects accelerators. Keep
        # the identical published transforms on the CPU even on other hosts.
        from unittest.mock import patch
        with patch.object(torch.cuda, 'is_available', return_value=False), patch.object(torch.backends.mps, 'is_available', return_value=False):
            ref_input, _ = net.image2tensor(np.ascontiguousarray(rgb[..., ::-1]))
        preprocessing_error = np.abs(ref_input.numpy() - x)
        t = perf_counter()
        with torch.inference_mode():
            reference = net(torch.from_numpy(x)).numpy().squeeze()
        torch_seconds = perf_counter() - t
        t = perf_counter()
        d = predict(ort_session, x)
        ort_seconds = perf_counter() - t
        diff = np.abs(reference - d)
        scale = float(np.diff(np.percentile(reference, [2, 98]))[0])
        mean = float(diff.mean())
        maxerr = float(diff.max())
        passed = (preprocessing_error.max() < 2e-6 and maxerr/scale < check['parity_max_as_robust_range_fraction']
                  and mean/scale < check['parity_mean_as_robust_range_fraction'])
        rows.append(dict(photo=path.name, source_sha256=digest(path), tensor=list(x.shape),
                         preprocessing_max_abs=float(preprocessing_error.max()), max_abs=maxerr, mean_abs=mean,
                         robust_reference_range=scale, max_fraction=maxerr/scale, mean_fraction=mean/scale,
                         passed=bool(passed), torch_s=torch_seconds, onnx_s=ort_seconds))
    result = dict(torch=torch.__version__, graph_sha256=GRAPH[1], reference_sha256=WEIGHTS[1], reference_revision=OFFICIAL,
                  parameters=sum(p.numel() for p in net.parameters()), rows=rows,
                  timing_note='Measured under concurrent load, indicative only')
    a.output.parent.mkdir(parents=True, exist_ok=True)
    a.output.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(result, indent=2))
    return 0 if all(x['passed'] for x in rows) else 2


if __name__ == '__main__':
    raise SystemExit(main())
