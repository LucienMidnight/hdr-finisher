# Original Film Grain recipe (kept for reference, November 29, 2026)

The Grain used until November 28, 2026, saved at Steve's request. Full source:
Git commit `aee3d656`. These copies are not used by the app and not tested.

- `film_grain.py`: the CPU renderer.
- `film-grain.wgsl.txt`: the matching part of the WebGPU shader.

| Part | Original | App now |
| --- | --- | --- |
| Grains | Poisson, mean 6 per cell of one pitch, cap 16 | The same density: mean 2.94 per 0.7-pitch cell, cap 9 |
| Grain radius | 0.3 to 0.7 pitch | The same |
| Random numbers | One 24-bit hash per property | One 32-bit hash per grain (9 bits x, 9 y, 6 radius, 8 sensitivity) |
| Development, overlap, clumping, normalisation | Exposure against sensitivity (ramp 0.04), union, mottle over 5 cells, closed-form mean and spread | The same |
| Layers (size, salt) | Colour 0.9/211, 1.0/223, 1.3/227; B&W 1.0/239 | The same |
| Opacity, clumping, hard edge | Colour 0.45, 0.12, 0.25; B&W 0.55, 0.20, 0.45 | The same |
| Samples at reduced size | 4, 9 or 16; one while dragging | 4 at most, with calibrated strength below half size; the same while dragging |
| 100% and export | One sample | One sample |

The current version keeps the original's look with different exact specks. Steve approved
it by eye on November 29 from unshrunken cloud and edge crops at 100%.
