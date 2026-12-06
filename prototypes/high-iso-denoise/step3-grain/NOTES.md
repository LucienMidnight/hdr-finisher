# Step 3 — optional neutral grain

Offline CPU only. Base is Clean Grain Evenness 0, Step 4's variance guide
(no pit damper) and Step 2's fixed Level 1. The extra column inserts the
Step 1b Safe chroma wavelet before the shipping colour passes, then adds
the same 3 px grain. No app changes, GPU, Electron or push.

Grain uses a source-coordinate hash, zero-DC finite filters and a standard
deviation from the full-frame sensor fit at locally averaged brightness.
Calibrate fine Y on the lifted Sony body only, then reuse the amount on
other crops. Hold the finite RMS of the added high-pass grain equal across
sizes in the calibration crop. Use a 5% repeatability band for offline CPU
timings, and the handoff's quality screens as diagnostics. Benchmark grain
alone, including variance mapping, separately from the denoising base.
Initial scratch 29.7 GB. One CPU lane, target under ~2 GB peak.

## Reproduce

From the Git root run:

```sh
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step3-grain/check.py
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step3-grain/run.py
```

The runner uses the curated RAWs and registered XD3 TIFFs plus Astra's
handoff. Use `--photos`, `--refs`, `--handoff` or `--output` to change
paths and `--no-timing` to omit the grain-only benchmark. Start at
`codebase/output/review/high-iso-denoise/step3-grain/index.html` with
`786-darkbody-305.png` and `786-blueS-305.png`. Fit-like sheets are the same
crops downsampled to 25% in linear light, not full-image app previews. The
app columns share an exposure, and the reference gets a separate lift to
match median brightness. The 305% crops use nearest-neighbour magnification.

## Result

- **3 px is closest in texture, not in cleanup.** It looks much finer than
  default Evenness 100 on the Sony body. The blue S stays readable, but
  its plate still lacks the cleaner, tighter texture of XD3. At 305% the
  long dashes and broad blotches remain. The 2 px grain looks more like
  sharp stipple, and 5 px blends into the residual clumps. At Fit-like
  25%, the 2 / 3 / 5 px versions retain 2.6% / 9.8% / 34.7% of their
  added RMS on the Sony body. The 2 and 3 px versions look very close to
  the base there.
- The added wavelengths on Sony are 2.37 / 3.00 / 5.12 px using the
  shared 0.5 cycles/pixel cap. Sony body fine Y is 0.000515 at Evenness
  100, 0.000363 on the base and 0.000515–0.000517 with grain. The
  synthesis adds 0.000366 fine-Y RMS in all three cases. The fixed
  strengths are ~0.17 of local sensor sigma and are reused on every RAW.
  The full 3 px composite still measures 6.75 px on Sony and 5.14 px on
  Canon, versus 10.65 / 8.04 px at Evenness 100 and 2.87 / 2.83 px for
  XD3. The source-coordinate field has no crop-mean correction. Turning
  it off is exact and splitting real and synthetic crops on either
  axis is bit-identical at all sizes.
- **The extra colour column has a cost.** Compared with 3 px on the
  normal base, Safe drops broad scene colour RMS 51% on the Sony body
  and 23% on the Canon shadow. On the Sony display, broad Lab colour RMS
  drops from 5.54 to 2.61 (XD3 0.68). Brightness is unchanged versus plain
  3 px, and the coloured edges are weaker (86% of base blue-S projection,
  55% on the red T). Keep Safe as a comparison, not the preferred stack.
- Canon's 38 mark counts above twice local grain (brightness / colour)
  are 14 / 18 current, 15 / 13 base, 13 / 13 with 3 px, 12 / 13 with
  Safe plus 3 px, and 2 / 2 for XD3. This is not removal. The 3 px
  candidate increases median absolute marked brightness contrast from
  5.36 to 7.35 display-code equivalents versus the base. The lifted
  Sony dark-tail area also rises from 2.20% to 4.05% (current 4.54%).
- 3 px signed mean shifts are +0.16% Sony / −0.37% Canon against current.
  All four 1 px Y projections are 0.9987–1.0032 relative to current
  Evenness 0 on XD3-supported edges. No 3 px core breaches 2% dimming
  (worst −1.94%), but 5 px dims one booth light by 2.23%. Blurred skin
  ΔE2000 mean/p95 for 3 px versus its base is 0.006/0.017 or less. The
  complete base with 3 px fails the screen against Evenness 100 on both
  portraits (Canon 0.45/1.15, Sony 0.65/1.67). With Safe that becomes
  0.50/1.27 and 1.28/3.11.
- MacBook Neo, one serial lane, grain step only. Nine measured batches
  per size and source, each with four real 512 px cores. At 3 px the
  medians scale to **0.53–0.61 s at 18 MP** and **1.23–1.43 s at 42 MP**.
  All sizes span 0.52–0.62 s / 1.22–1.45 s. This includes the variance
  map, hash, filter and RGB write, not the base, RAW development, I/O or
  fit. Another process ran during capture, so treat these as rough
  ranges, not app latency or a small speed difference between sizes.
  The Step 1b colour-pass timings are not included. Peak review RSS
  was 1,702 MiB. Final scratch was 29.8 GB.
- All five focused tests passed. Verified all 18 PNG sheets, 126
  individually labelled panels, and every index link. No temporary
  profile remains. The review folder is safe to remove after review.
- Shared repository checks on the same unchanged app tree passed:
  Node 1,911 (one skipped), Python 5,514 parallel and 52 serial (129
  skipped and one non-failing unexpected pass). No GPU or Electron
  checks cover this offline prototype.
