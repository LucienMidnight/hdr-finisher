"""Print the compact evidence behind the decisions in the README (no reprocessing)."""

import argparse
import json
from pathlib import Path


def fmt(value):
    return f'{value:.3f}' if value is not None else 'n/a'


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('output', type=Path, nargs='?', default=Path('codebase/output/local-ai-review/highlights'))
    args = p.parse_args()
    for f in sorted(args.output.glob('*-results.json')):
        data = json.loads(f.read_text(encoding='utf-8'))
        classes = ' '.join(f'{k} {d["regions"]}/{d["area_px"]}' for k, d in data['class_counts'].items())
        timing = {k: round(v, 2) for k, v in data['timing_seconds'].items()}
        print(f'\n{data["photo"]}: classes regions/area {classes}; {data["timing_label"]}')
        print('  times:', timing, 'total:', fmt(data['total_seconds']), 'GiB:', fmt(data['peak_working_set_bytes']/2**30))
        print('  A:', data['bypass'])
        print('  per-phase clipped:', [(s['rgb'], s['row'], s['col'], s['sites']) for s in data['actual_cfa_phases']])
        print('  exact outside own/combined:', {k: (v['changed_outside_own_footprint_pixels'], v['changed_outside_combined_footprint_pixels'])
              for k,v in data['photo_method'].items()})
        print('  raw edge outside C/E:', data['photo_method'].get('edge_c', data['photo_method'].get('edge_e', {})).get('uncapped_outside_C_E_footprint_pixels'))
        print('  ratio accepted:', {k:v for k,v in data['photo_method'].get('ratio', {}).items() if 'sites' in k})
        print('  fixed case seam columns mean/p99/texture at 0, -3 EV (P = meets all three limits)')
        for key, roi in data['regions'].items():
            print(' ', key, 'class areas:', {k:v['area_px'] for k,v in roi['population'].items()})
            for name, method in roi['methods'].items():
                rows = []
                for band, selector, gate in [('historical_band', 'outside_delta_e', 'historical_screen_pass'),
                                              ('footprint_band', 'entire_band_delta_e', 'two_sided_screen_pass')]:
                    values = method[band]
                    if values is None:
                        rows.append('n/a')
                        continue
                    rows.append(' | '.join(f'{fmt(v[selector]["mean"])}/{fmt(v[selector]["p99"])}/{fmt(v["highpass_ratio"])}'
                                           f' {"P" if v[gate] else "F"}' for v in (values['0'], values['-3'])))
                print(f'    {name:>8s} historical {rows[0]:<47}  own {rows[1]}')
            for fraction, experiment in roi.get('heldback', {}).items():
                print(f'    holdout {fraction}', end=' ')
                for label, d in experiment['classes'].items():
                    selected = d['native'] if label == 'B' else d['developed_camera']
                    print(f'{label} n={d["n"]}:', {k: fmt(v['rmse']) if v else None for k,v in selected.items()}, end='  ')
                print('valid-site exact:', experiment['opposed_untouched_at_all_valid_sites'], experiment['ratio_untouched_at_all_valid_sites'])


if __name__ == '__main__':
    main()
