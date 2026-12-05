"""Source-only orientation survey. Never runs a repair candidate."""
from __future__ import annotations

import argparse
from pathlib import Path

from lab import (DEFAULT_OUTPUT, DEFAULT_PHOTOS, PHOTOS, cv2, np, read_raw,
                 raw_import, render, save_sheet)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--photos', type=Path, default=DEFAULT_PHOTOS)
    parser.add_argument('--output', type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for name in PHOTOS:
        sensor, metadata, _, flip = read_raw(args.photos / name)
        norm = raw_import._normalize_raw_mosaic_float32(sensor, metadata)
        phase_order = [(r, c, metadata.raw_channel_to_rgb[metadata.raw_pattern[r, c]])
                       for r in range(2) for c in range(2)]
        h, w = sensor.shape
        hs, ws = h // 2, w // 2
        camera = np.zeros((hs, ws, 3), np.float32)
        clips = np.zeros_like(camera, dtype=np.uint8)
        for r, c, k in phase_order:
            plane = norm[r:r + hs*2:2, c:c + ws*2:2]
            camera[..., k] += plane * (.5 if k == 1 else 1.)
            clips[..., k] += plane >= 1
        all_clip = ((clips[..., 0] != 0) & (clips[..., 1] == 2) & (clips[..., 2] != 0))
        any_clip = clips.max(axis=-1) != 0
        size = (1000, round(h / w * 1000))
        thumbnail = cv2.resize(camera, size, interpolation=cv2.INTER_AREA)
        scene = raw_import._camera_rgb_to_acescg_float32(thumbnail, metadata)
        rgb = render(scene, -1)
        for label, mask in [('any', any_clip), ('all', all_clip)]:
            n, _, stats, centers = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
            order = sorted(range(1, n), key=lambda i: stats[i, 4], reverse=True)[:12]
            print(name, (w, h), 'flip', flip, label, n-1, int(mask.sum()),
                  [(int(stats[i, 4]), tuple(np.rint(2*centers[i]).astype(int))) for i in order], flush=True)
        # Max-style sampling keeps single-cell spots visible for selecting cases.
        sparse = cv2.resize(any_clip.astype(np.float32), size, interpolation=cv2.INTER_AREA) > 0
        core = cv2.resize(all_clip.astype(np.float32), size, interpolation=cv2.INTER_AREA) > 0
        rgb[sparse] = (248, 50, 180)
        rgb[core] = (255, 110, 0)
        for x in range(500, w, 500):
            xx = int(x / w * size[0]); cv2.line(rgb, (xx, 0), (xx, size[1]), (125, 125, 125), 1)
            cv2.putText(rgb, str(x), (xx + 2, 24), cv2.FONT_HERSHEY_SIMPLEX, .46, (255, 255, 255), 1)
        for y in range(500, h, 500):
            yy = int(y / h * size[1]); cv2.line(rgb, (0, yy), (size[0], yy), (125, 125, 125), 1)
            cv2.putText(rgb, str(y), (2, yy - 4), cv2.FONT_HERSHEY_SIMPLEX, .46, (255, 255, 255), 1)
        save_sheet(args.output / f'survey-{Path(name).stem}.jpg', [(name + ' / source sensor grid (x,y)', rgb)])


if __name__ == '__main__':
    main()
