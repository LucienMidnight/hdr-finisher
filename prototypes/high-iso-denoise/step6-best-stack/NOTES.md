# Step 6 — Best-stack review

Offline CPU research only. Keep stock signed AHD and compare the four
curated RAWs in neutral SDR. Use padded native crops, one full-frame sensor
fit per RAW, and one CPU lane on the MacBook Neo. Starting scratch 29.8 GB.
Use the overnight brief's image screens and the preceding steps' 5% timing
repeatability band. Timings below that band are not measured speed gains.

The proposed stack is the Step 4 pooled variance guide, Astra's 0.8 L2 gain
bend inside the wavelet, stock splotch/fringe cleanup, then fixed Level 1
from Step 2. Optional Step 1b Safe chroma goes inside the wavelet so both
colour passes see it. Optional Step 3 grain goes last, at its measured 3 px
strength (.17200336 of local sensor sigma, .00036559 fine-Y RMS on the Sony
calibration crop). The main variants use Evenness 0. The screenshot pair
keeps Amount 33, Luminance 66, Colour Noise 100, Evenness 64 and Large
Splotches on both sides. It uses the same stock full-frame Evenness fit and
adds the new grain only on the candidate side.

From the Git root, run `codebase/.venv/bin/python -B
prototypes/high-iso-denoise/step6-best-stack/run_stack.py`. Write PNGs, index and
metrics under `codebase/output/review/high-iso-denoise/step6-best-stack/`.
The curated RAWs, XD3 TIFFs and Astra handoff stay outside Git and read-only.
Run `check.py --output codebase/output/review/high-iso-denoise/step6-best-stack`
with the same Python to check pixel behaviour and verify the published files.

At 305%, the Sony body is less saturated but the dark hook and clusters of
black dashes remain. Added grain makes the surface less blotchy-looking at
native scale and is hard to distinguish at 25%. The blue S is cleaner at
Steve's settings, but the outline and turquoise fringe still lag XD3.

## Measured result

Keep today's default. `best-grain` without Safe is the candidate for the
next visual trial, not a release recommendation. The smoother base takes
out conspicuous colour noise, but doesn't fix dark dashes or meet the two
portrait screens. Safe makes the shadows greyer at the cost of real colour
detail. Keep it as a comparison only.

- Sony body / Canon shadow with `best-grain` versus current: fine colour
  RMS −55% / −42%, broad colour RMS −35% / −19%. The whole-result texture
  wavelength is 5.83 / 4.53 px, down from 10.65 / 8.04 px. XD3 measures
  2.87 / 2.83 px. The isolated neutral grain is 3.00 px on the Sony
  calibration crop and retains 9.8% of its RMS at 25%. Safe removes a
  further 51% / 23% of broad colour from the finished candidate but drops
  the blue S and red T colour-edge scores from 0.91 / 0.41 to 0.78 / 0.23
  relative to stock Evenness 0. These edge scores include residual noise.
- The integrated L2 bend cuts 8–32 px Y power 21% / 25% against the same
  corrected base with L2 off. Downstream colour re-estimation changes fine
  colour RMS −6.3% / −3.7% and broad colour RMS −3.1% / −3.1%. On the
  final `best-grain` variant, four XD3-anchored 1 px Y scores are
  0.993 / 0.962 / 0.986 / 0.957 versus stock Evenness 0. Current
  Evenness 100 is a noisy detail reference, especially on the railing.
- Signed `best-grain` shadow Y is +0.37% / −0.24%. Worst sampled flame
  and booth cores are +0.65% and −1.992% versus current, inside the 2%
  dimming screen. Skin region-mean ΔE is 0.50 Canon / 0.18 Sony, but the
  broader blurred mean/p95 screen is 0.48/1.22 and 0.65/1.67, outside
  limits. Safe raises that to 0.52/1.30 and 1.28/3.11.
- Canon marks over twice surrounding grain are 14 / 18 brightness / colour
  on current, 14 / 14 on `best-smooth`, 13 / 14 on `best-grain`, 12 / 12
  with Safe and grain, and 2 / 2 for XD3. `best-smooth` has lower median
  mark brightness contrast than `best-grain` (4.80 vs 6.36 display-code
  equivalents). The extra grain partly hides marks instead of removing them.
- At Steve's settings, fine/broad colour RMS drops 27%/6% and measured
  luma detail stays at 99.5% of the matching stock crop. The blue chroma
  edge scores 84% of stock and the turquoise halo is still visible.
- MacBook Neo serial estimates at 18 / 42 MP. The guide is within 5% of
  stock timing and the old guide is redundantly computed by the prototype.
  Integrated L2 costs 17–18 / 40–43 ms. Fixed Level 1's isolated Step 2
  estimate is 3.60–3.84 / 8.40–8.95 s. Grain costs 0.49–0.52 / 1.15–1.22 s.
  Safe's padded estimate adds 25–28 / 58–66 s before the Level 1 halo.
  Subtracting the duplicate guided lifts leaves a rough 5–6 / 12–14 s,
  still including extra gain work and padding. This is a savings estimate,
  not a timed fused route or a basis for an app speed promise.
- Peak review RSS 1,800 MiB. Three focused tests passed. Verified 19 PNG
  sheets, 128 labelled panels, exact nearest-neighbour insets and links.
  Node passed 1,911 (one skip). Python passed 5,514 parallel and 52 serial
  (129 skipped, one non-failing unexpected pass). No app changes, GPU,
  Electron or push. Final scratch was 29.9 GB. The Step 6 review folder
  takes 56 MB and can be deleted after review.
