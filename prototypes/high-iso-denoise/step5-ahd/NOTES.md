# Step 5 — Confidence-weighted signed AHD

Offline CPU research only. The `base` is current Clean Grain at Evenness 0
plus Step 4's `var-guide-fix` and Step 2's `l1-gate-fix`. The app's stock
Clean Grain column stays unchanged. Read one RAW at a time and use full-frame
models, padded Denoise crops and one CPU lane on the MacBook Neo.

The vote measures horizontal and vertical green curvature at two-pixel
spacing on each green phase. A shot/read fit from nine Bayer windows is
propagated through the curvature coefficients. Confidence eases from Astra's
always-average tie at one noise standard deviation to stock AHD at three.
Strong structure in either direction can preserve the stock vote. Ties,
Bayer phase, borders, RAW cleanup, highlight preparation and white balance
are shared. The two plotted candidates each have a fresh scene-noise fit.
The frozen rows use stock AHD's scene-noise fit to isolate the difference.

From the Git root run `codebase/.venv/bin/python -B
prototypes/high-iso-denoise/step5-ahd/check.py` and `codebase/.venv/bin/python -B
prototypes/high-iso-denoise/step5-ahd/review.py`. The second command writes
`codebase/output/review/high-iso-denoise/step5-ahd/index.html`, the PNG sheets
and `metrics.json`. It needs the curated RAWs, DxO TIFFs, and Astra's handoff.
The disposable C sources and libraries are built from the backend source
under the review folder, then removed. Time differences within 5% of stock
are treated as repeatability noise. Starting scratch was 29.7 GB.

## Results

Keep stock AHD. The confidence vote removes real directional noise before
denoise, but the improvement does not survive strongly enough into the
finished picture. At 305% the Sony dark body still has black pits and broad
colour clouds with either vote. The blue S outline looks much like the
base, and neither vote restores the red T or the Canon railing to current
Clean Grain's measured detail.

- **Elongated shadow excursions, Sony / Canon.** Before Denoise, stock is
  20.06% / 19.44%, confidence 11.22% / 11.20%, and no-vote 10.58% / 10.59%.
  After Denoise, base is 28.61% / 30.17%. Confidence reaches 29.87% / 28.87%
  refitted and 28.76% / 29.43% frozen. No-vote reaches 30.17% / 28.38%
  refitted and 27.11% / 29.87% frozen. `elong` changes with scale. The actual
  high-pass used for component scoring shifts 6.80 → 7.02 px on Sony and
  6.34 → 6.89 px on Canon with confidence, so small score changes alone
  are not a clean same-grain comparison.
- **What the refit hides.** Confidence cuts finished fine colour 23% / 13%
  with a frozen fit, but only 10% / 5% when refitted. The frozen model makes
  severe dark departures look rarer (Sony 2.20% → 1.29%, Canon 2.67% → 1.82%).
  The fresh fit leaves about 2.26% / 2.67%. Canon's 38 marks over twice local
  grain move from 15 / 13 brightness / colour on base to 16 / 13 with
  refitted confidence and 15 / 13 with refitted no-vote. Both frozen variants
  have 16 / 14. Signed mean Y is within 2% of current in both shadows.
- **Detail and colour.** Refit versions retain the base's DxO-anchored
  gradients, but refitted confidence reaches only 81% on red T, 93% on the
  Canon face and 45% on the railing versus current Clean Grain. In the
  ISO 200 real-text crop, unfiltered confidence retains 99.7% of the stock
  gradient and no-vote 99.1%. After the smooth base and refit they retain
  98.5% and 97.9% of base, respectively. Lettering looks close to base.
  Refitted confidence skin mean/p95 ΔE2000 versus current is 0.49/1.32
  Canon and 0.90/2.08 Sony, outside the 0.5/1.0 screen. Base already misses
  at least the p95 screen on both portraits.
- **Light and time.** No sampled flame or booth core dims by more than 2%
  against current Clean Grain. One frozen no-vote booth core falls 3.93%
  against the smooth base. The confidence vote's paired native timings are
  inside 5% repeatability at 18/42 MP, with no speed gain or cost established.
  No-vote is roughly 0.08–0.09 s faster at 18 MP and 0.19–0.22 s at 42 MP
  (diagnostic, not an app recommendation). Peak process RSS was 1,707 MiB.

The focused checks passed. The first check caught that fused multiply-add
could change the temporary stock Lab vote. The final binaries use the app's
`-ffp-contract=off` and the unmodified temporary stock is bit-identical to
the shipping library in the phase tests. All five photos were rerun with
those flags. Verified all 11 sheet links, 55 panels and exact nearest-neighbour
305% insets. Node passed 1,911 with one skip. Python passed 5,514 parallel
and 52 serial, with 129 skips and one non-failing unexpected pass. Final
scratch was 29.8 GB. No app code, GPU, Electron or push.
