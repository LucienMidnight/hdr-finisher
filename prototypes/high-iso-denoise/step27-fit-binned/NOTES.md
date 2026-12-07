# Step 27 — 2×2-binned Bayer at Grade Fit

Offline CPU screen only, based on `944e8b83`. No app, shader, export or
cache changes. Keep the approved full-gate Step 13 pipeline at native
resolution unless this shortcut clears the Fit gate on both photos.

## Result — no-go

Keep exact native Step 13 for Fit. Four of 20 SDR comparisons pass, all
on the 42 MP photo at normal exposure. All 20 HDR comparisons fail,
including default controls on both photos. No GPU port is recommended.
The PNGs show the exact picture on the left and binned Bayer on the right.
Each side is the full 1285 × 858 Fit image without resizing.

### DSC00786

| Slider setting and view | SDR mean / p99 | HDR mean / p99.9 |
| --- | ---: | ---: |
| [default normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-default-normal.png) | 0.295 / 1.485 pass | 3.440 / 32.738 fail |
| [default lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-default-lifted.png) | 0.786 / 3.745 fail | 4.560 / 54.058 fail |
| [luminance off normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-luminance-off-normal.png) | 0.358 / 1.497 pass | 10.847 / 99.952 fail |
| [luminance off lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-luminance-off-lifted.png) | 0.978 / 3.763 fail | 15.479 / 156.175 fail |
| [colour off normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-colour-off-normal.png) | 1.827 / 5.793 fail | 20.605 / 134.265 fail |
| [colour off lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-colour-off-lifted.png) | 4.260 / 14.037 fail | 27.317 / 190.368 fail |
| [grain max normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-grain-max-normal.png) | 0.300 / 1.485 pass | 4.110 / 43.504 fail |
| [grain max lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-grain-max-lifted.png) | 0.802 / 3.744 fail | 5.514 / 73.526 fail |
| [shadow colour on normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-shadow-colour-on-normal.png) | 0.222 / 1.459 pass | 2.590 / 28.368 fail |
| [shadow colour on lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00786-shadow-colour-on-lifted.png) | 0.508 / 2.576 fail | 3.456 / 45.055 fail |

### DSC00636

| Slider setting and view | SDR mean / p99 | HDR mean / p99.9 |
| --- | ---: | ---: |
| [default normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-default-normal.png) | 0.411 / 3.117 fail | 1.386 / 26.199 fail |
| [default lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-default-lifted.png) | 0.661 / 4.893 fail | 1.581 / 30.419 fail |
| [luminance off normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-luminance-off-normal.png) | 0.412 / 3.117 fail | 1.391 / 26.187 fail |
| [luminance off lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-luminance-off-lifted.png) | 0.662 / 4.893 fail | 1.587 / 30.384 fail |
| [colour off normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-colour-off-normal.png) | 0.566 / 3.900 fail | 1.770 / 29.837 fail |
| [colour off lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-colour-off-lifted.png) | 0.895 / 6.041 fail | 2.014 / 34.442 fail |
| [grain max normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-grain-max-normal.png) | 0.412 / 3.117 fail | 1.387 / 26.204 fail |
| [grain max lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-grain-max-lifted.png) | 0.661 / 4.893 fail | 1.582 / 30.409 fail |
| [shadow colour on normal](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-shadow-colour-on-normal.png) | 0.411 / 3.117 fail | 1.386 / 26.199 fail |
| [shadow colour on lifted](../../../codebase/output/review/high-iso-denoise/step27-fit-binned/DSC00636-shadow-colour-on-lifted.png) | 0.661 / 4.893 fail | 1.581 / 30.419 fail |

### HDR regions at default sliders

The masks stay fixed at both exposures. The full-frame pass/fail is above.
Per-region readings and counts for all controls are in the [receipt](review/metrics.json).

| Photo | Exposure | Highlights, mean / p99.9 | Shadows, mean / p99.9 |
| --- | --- | ---: | ---: |
| DSC00786 | normal | 3.100 / 24.640 | 4.200 / 35.459 |
| DSC00786 | lifted | 3.148 / 25.456 | 5.644 / 58.216 |
| DSC00636 | normal | 0.288 / 14.131 | 2.617 / 42.095 |
| DSC00636 | lifted | 0.298 / 14.370 | 3.109 / 52.051 |

[Machine-readable results](review/metrics.json) include the NLM settings,
projected read noise, CPU runtime and the two exact cache digests.

## What was compared

- Sony DSC00786 (7968 × 5320, 42 MP) and DSC00636 (8660 × 5784, 50 MP),
  Lensfun Off, at Grade's 1285 × 858 Fit for a 1408 × 794 window.
- Start from the application's signed, cleaned Bayer and subtract its
  native Sony row offsets first. Average a 2×2 group of packed cells,
  independently for all four CFA phases. Each new variance is the mean
  native phase variance divided by four. Search reach 15 and pilot σ 1.5
  cover the same sensor distances as native reach 30 and σ 3. Demosaic
  and scene stages use quartered noise variance, including half the
  projected read sigma at the shadow gate. Step 13's other filter settings
  stay unchanged on the working grid.
- Reduce the five signed, scene-linear terms by exact pixel-footprint area
  before the Grade slider blend. Both sides receive the same Sony RAW
  calibration (−0.8 EV), then a simple SDR sRGB transform at 0 and +2 EV.
  The second view lifts dark areas without changing the Denoise decisions.
  These are Fit-sized Denoise pictures, not Grade screenshots or finished
  HDR delivery tests. The HDR analysis keeps unclipped highlights through
  linear BT.2020 → BT.2100 PQ ICtCp, using the app's 203-nit white.
- Score the whole picture before PNG quantization. SDR ΔE 2000 must have
  mean < 0.50 and p99 < 1.50. HDR ΔE ITP must have mean < 1 and
  p99.9 ≤ 3. Separately report the HDR errors in the fixed exact-default
  highlight region (≥203 nits) and shadow region (<20.3 nits), carried
  unchanged into the lifted exposure. Both masks are based on scene
  luminance of the normal exact picture, not on error. Settings are default
  (Luminance 100%, Colour 100%, Grain 15%, Shadow Colour 0%) and one
  change at a time (Luminance 0%, Colour 0%, Grain 50%, Shadow Colour
  100%). Check both exposures separately.

The exact left panels come from two pre-existing Grade GPU caches. The
internal SHA-256 was verified on each 88,202,400-byte payload, against the
Lens Off `coldTerms` digests in the saved Step 20 report, which also
distinguish the photos from each other:

- DSC00786 `3c620aa1b1993c7fa2c4187ae5f86c2fd69f2f2e56e7242fa98b8b8a693203d0`
- DSC00636 `7dac579fc6afbd7fc8ec675a66a9e88e913027efc4342085533e1faa362dc611`

## GPU cost estimate, not a benchmark

Against the idle MacBook Neo's exact 22.4/28.9 s cold Fit
(DSC00786/DSC00636), the binned NLM does 6.45% as much search work
(one-quarter the pixels × 960/3720 non-self offsets). That scales the
measured 11.6/14.4 s NLM to about 0.75/0.93 s. Scaling the remaining
6.2/8.7 s after excluding RAW prep and NLM by pixel count gives roughly
1.55/2.18 s for late processing and reduction, or about **2.3/3.1 s**
combined before RAW source prep and fixed overhead. The same output
planes still occupy 88.2 MB. Upload, tile margins, dispatch, cache
and Grade costs do not all scale with pixel count. With unchanged RAW
prep alone (4.6/5.8 s) the rough cold total is already 6.9/8.9 s before
any additional fixed costs. A ~4 s cold Fit depends on separate source
prep work and was not measured. No expected change at 74% or higher,
and no whole-app memory or live latency measurement of the candidate.
Step 23 on the same base measured 29.06/37.68 s cold Fit with parallel
CPU load. Applying the same scaling to its timed NLM, late processing and
reduction gives **3.2/4.1 s** instead. Its 74% attempts were refused
before GPU filtering because the full reduced planes did not fit.
These are two estimate anchors, not bounds from candidate benchmarks.

## Reproduce

From the Git root after setup. Use the shared curated RAW folder. Optional
`--cache-786` and `--cache-636` point to that photo's existing Lens Off
Grade Fit cache file. Without them, the runner computes the exact native
CPU terms instead. That takes substantially longer than the binned pass.
The review does not need the app or the GPU. The two cache files used here
are retained locally under `codebase/output/step27-fit-binned` as
`DSC00786-gpu-cache.f32` and `DSC00636-gpu-cache.f32`, outside Git.

```sh
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step27-fit-binned/check_trial.py
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step27-fit-binned/fit_trial.py \
    --photos '/path/to/Photos/HDR Test Images'
```

The five synthetic checks cover signed CFA averaging and variance, native
NLM weights, fractional Fit reduction across tiles, the five-term
slider blend and HDR gate on highlight and shadow pixels. With an existing Step 15a CPU capture, `check_trial.py
--step15-reference <directory> --photo <DSC00786.ARW>` additionally
compares the row-on blue S default. All 262,144 float RGB pixels matched
the saved native Step 13 gate exactly.

Fast checks on the MacBook Neo passed. Node ran 1,916 passes with one
skip. Python ran 5,523 parallel passes and 52 serial passes, with 129
skips and the existing non-strict macOS interrupted-scan check passing
as an XPASS. All 20 review PNGs passed format, size and integrity checks.
No GPU or Electron checks were run for this offline CPU-only change.

Review PNGs are disposable and live in `codebase/output/review/high-iso-denoise/step27-fit-binned/` (not tracked). Re-run the prototype to regenerate them.
