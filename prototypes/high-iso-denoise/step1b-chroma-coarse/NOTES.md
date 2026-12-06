# Step 1b coarse chroma only

Offline CPU experiment. The brief calls for stock luminance, not the
slightly wider luminance window suggested as an option in the Neon review.
Keep stock `OPPONENT`, luminance coefficients, guides, Evenness handling
and RAW fit. Set the two chroma rows' coarse octave decay to 0.56, with
Wiener radii `(3, 3, 4, 5, 6)` in their native split lattices. The strong
version multiplies only L2–L4 chroma strength by 1.5. The extra RGB
correction is projected to zero ACEScg Y without altering the analysis
basis. Stack Level 1 only after shipping Splotches/Fringes, as in Step 2.

Reproduce from the Git root with
`codebase/.venv/bin/python -B prototypes/high-iso-denoise/step1b-chroma-coarse/run.py`.
The inputs are the four curated RAWs, their registered DxO XD3 TIFFs and
Astra's handoff JSON. Output is in
`codebase/output/review/high-iso-denoise/step1b-chroma-coarse/`.
Use `--no-timing` while other CPU-heavy jobs are running.

Use the same neutral SDR and exposures as Step 2, except Canon shadow
now uses the requested XD3 reference. The Bayer development and noise
fit run once per photo. MacBook Neo with one CPU lane, padded crops only,
peak RSS target under about 2 GB. Treat a time difference within 5% as
run-to-run noise. Timings exclude RAW development and full-frame fitting.
Starting scratch size 29.7 GB. No app changes, GPU, Electron or push.

## Result

- Safe + fixed Level 1 reduced fine / broad scene-linear colour RMS by
  **32% / 52%** on the Sony body, **12% / 23%** on the Canon shadow and
  **26% / 40%** on the dark booth, vs stock Evenness 0 + fixed Level 1.
  On the lifted Sony body, display broad Lab a*/b* RMS fell from 5.58 to
  2.57, still above XD3's 0.68. The coarse blobs are less saturated but
  remain visible. The dark brightness pits are unchanged.
- All four luminance detail projections round to 1.00000 vs stock
  Evenness 0. Max absolute signed Y change was 9.3e-10 in either lifted
  shadow and 4.8e-7 across all crops (float32 rounding at bright cores).
  Against default Ev100 the Sony and Canon shadow mean differences are
  −2.94% and −1.34%, already present at Evenness 0. No sampled core
  dimmed by more than 2%. The largest change was the inherited −1.75%.
- Strong adds under 0.4 percentage points of broad-colour reduction on
  each of the two main lifted shadows. It weakens the blue S chroma-edge
  projection from 92% with Level 1 alone to 61%, vs 80% with Safe + L1.
  The red T projects at 49% with L1 alone and 26% with either stack.
  These colour projections include residual noise, but the increased
  letter hue in the surrounding ring on both letters confirms colour
  spread even though brightness edges survive. At the booth lights,
  worst core ΔE vs stock Evenness 0 is 1.70 with L1, 2.50 with Safe + L1
  and 5.78 with Strong + L1. Canon flame core values stay below 1 ΔE.
- Safe + L1 skin-only region-mean ΔE is 0.62 on the Canon forehead and
  0.38 on the Sony cheek. On the broader original crops, blurred σ3
  mean / p95 are 0.49 / 1.25 and 1.28 / 3.11. Both miss the existing
  blurred screen. That also counts removing spatial colour variation.
  Canon mark counts above twice display grain move from 15 / 15 to
  14 / 14 (brightness / colour). The display readings can shift after
  colour changes even when signed scene luminance does not.
- MacBook Neo, serial 512 px padded cores, six interleaved samples per
  source. Safe adds 27–29 s at 18 MP / 64–67 s at 42 MP without L1.
  Adding Safe to the L1 stack adds 56–58 s / 131–134 s. These are rough
  extrapolations from this offline implementation, not production waits.
  It recomputes overlapping padded pixels, computes a second chroma lift
  and does not reuse intermediate tiles. Peak RSS 1,783 MiB. Scratch
  ended at 29.7 GB. Do not promote either setting without better colour
  edge protection and lower cost. Strong is not worth carrying forward.

## Verification

The focused checks cover signed Y, stronger coarse suppression, stock
identity when colour is off, independent chroma reconstruction and
tile alignment. The initial no-colour test found sub-picounit float
noise in a pass that should have been a no-op. The bypass now reproduces
stock exactly. Both controls match Step 2's numeric receipts exactly.
Verified 11 labelled sheets and 66 panels, including the 305% nearest-
neighbour inset and two highlight sheets. Shared Step 4 repository run
on the unchanged app tree passed Node 1,911 (one skipped) and Python
5,514 parallel plus 52 serial (129 skipped, one non-failing unexpected
pass). No GPU or Electron checks cover this offline prototype.
