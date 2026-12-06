# Step 4 — dark-pit experiment

- Working only in this prototype on the current research branch (matches
  GitHub v0.9.4, not behind upstream or main). Starting scratch 29.6 GB.
- Reuse the Step 1 stock path and mild window, RAW develop, tile alignment,
  crop registration, display, and diagnostics. Neutral SDR, not saved Grade.
- Hold the full-frame noise fit fixed across ablations. First test only the
  coarse variance guide. Separately test a neutral dark-tail correction
  after wavelet and before the shipping Small Splotches / fringe stages.
- Use the brief's ±5% shadow mean, 2% highlight, 0.94 detail and skin screens.
  Use a 5% repeatability band for CPU timings, as in Step 1. Numbers inside
  the run-to-run spread are estimates, not evidence of a speed difference.

## Reproduce

From the Git root, run:

```sh
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step4-pits/check.py
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step4-pits/review.py
```

Review `codebase/output/review/high-iso-denoise/step4-pits/index.html`.
The ten labelled PNGs, individual panels and `metrics.json` are in the
same folder. Open `786-darkbody-305.png` first. The script accepts
`--photos`, `--refs`, `--handoff`, `--output` and `--no-timing`.
The outputs are disposable after review. No original images are copied.

The coarse variance guide is 4×4 area pooling, a 3×3 box on the quarter
grid and centred interpolation back to native. The damper subtracts the
same split-lattice low pass that follows wavelet band 2, soft-trims 65%
of the negative excess beyond 1.9 local residual σ and ramps out at
surround SNR 3→8. Four line directions test for bilateral support over
five native samples. This is a conservative local test, not a semantic
edge detector. The signed correction is added equally to RGB before
colour passes. The `wwm+` trials use Step 1's original mild radii and no
separate Step 2 colour cleanup.

## Results on the MacBook Neo

- **Guide bias reproduced.** Median fitted variance at the bright versus
  dark cleaned-RAW tails was 1.175× on Sony and 1.052× on Canon. It fell to
  1.016× and 1.006× with the coarser guide. Neon's particular Sony
  0.0043-versus-zero example is 1.903× on our fit, not the typical ratio.
  The Sony linear tail ratio was 0.95 from cleaned AHD, 1.31 after current
  smooth, 1.03 with the guide and 0.88 with guide plus damper. Canon was
  1.02 → 1.15 → 1.07 → 0.93. At matched display lift, severe dark departures
  fell from 3.01% to 2.13% to 1.69% on Sony, and from 2.69% to 2.57% to
  2.31% on Canon. The combined mild-window column was 0.88% / 1.73%.
- **Tone held.** Current smooth is 2.94% / 1.34% darker than current
  default on Sony / Canon. Guide alone brings that to +0.16% / −0.36%,
  and the stock-window combination to +0.72% / +0.42%. The damper alone
  leaves the sampled flame and booth-light maxima unchanged versus
  its own smooth base. No candidate dimmed a sampled core by more than
  2% versus current default.
- **Canon mark counts, brightness / colour above 2× local grain:** current
  default 14 / 18, stock smooth 16 / 15, guide only 15 / 13, damper only
  16 / 14, stock combination 14 / 12. The stock combination clears two
  high-prominence dark brightness marks and leaves both light marks.
  The mild base goes from 17 / 9 to 14 / 6 with both.
- **Visual/detail limit.** At 305%, some isolated pits soften, but long
  black dashes and large colour clouds remain. The stock combination
  keeps the red T, Canon rail gaps and lashes visually close to stock
  smooth and exceeds 0.99 across the XD3-anchored detail probes. The mild
  window gives smoother shadow tiles but also softens the red T and rail
  contrast (0.89 / 0.88 with both). The mild base already misses the skin
  screen, while stock-window variants pass. The stock combination grows
  shadow grain from 11.2 px to 12.6 px on Sony and 11.1 px to 12.4 px on
  Canon. XD3 is about 2.8–2.9 px. Treat gradient and grain scores as
  diagnostics, not substitutes for visible detail.
- **CPU.** Added stock-window guide time is inside 5% repeatability on both
  shadow tiles. Including padding and colour, the two combinations add
  roughly 5.6–8.9 s at 18 MP and 13.1–20.8 s at 42 MP in serial
  extrapolation. The damper increases the wavelet halo, and the guide
  prototype computes and discards the original guide. Peak process RSS
  was 1,498 MiB including RAW develop. The other offline prototype was
  running during part of the capture. These are estimates, not app latency. Prefer the guide alone as the next comparison with Step 2,
  and hold the damper for targeted review.

Stock and Step 1 identity, padded-tile alignment, neutral signed correction,
isolated bright points, synthetic lines and a dark lash all pass
`check.py`. The initial synthetic fixture was too quiet to trigger the
damper after wavelet cleanup. It now includes a deliberate signed pit.
The four-photo review, all 10 sheet links and all 90 individual panels
verified. Node passed 1,911 with one skip. Python passed 5,514 parallel
and 52 serial, with 129 parallel skips and one non-failing unexpected
serial pass. Final scratch was 29.7 GB. No app code, GPU, Electron or push.
