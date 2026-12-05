# Stronger colour cleanup for noisy portraits

This is an offline CPU trial, not an app change. Compare the six numbered ladder PNGs in
`codebase/output/local-ai-review/colour-cleanup-strength/`, then open `08-detail-check.png`.
At Fit, look for distracting colour clouds across the whole backdrop. At 100%, check the
unchanged native crop pixels. Pick the strongest rung that looks better to you without
losing detail or scene colour. If the old result is better, say **Round 2** or **Current**.
Please report one choice per photo, plus anything that looks wrong, for example
“Photo 2: rung 3. Photo 5: Round 2. Photo 3: blue reflection looks different.”

## How the ladder works

- **Current** is the shipping CPU Clean Grain with its authored defaults. **Round 2**
  adds the previous full-strength Color Specks and Background Mottling. Color Specks
  stays at that same setting throughout. There is no extra brightness cleaning
  or added Film Grain.
- **Rungs 1–3** move one-third, two-thirds and all the way from the Round 2 correction
  to a reshaped mottle correction. The new band picks up shorter clouds on quarter-size
  guides and wider clouds on eighth-size guides. Its gain is 1.28 in brighter regions
  and rises smoothly to 1.62 in dark ones. It raises the soft brightness-slope
  thresholds by 30% without lifting the hard colour or brightness boundary barrier. The usual
  luminance projection and per-channel guard still apply. This changes which wavelengths
  are cleaned, not just the maximum amount of the existing effect.
- The five Round 2 source locks, saved coordinates and SDR research grade come from
  `film-grain-portraits`. The first trial supplies the Sony side portrait's saved SDR
  grade and native backdrop, mottle and lashes crops. The text check is supplemental
  and uses the first trial's locked lettering crop and its whole red T* view. Each rung
  is calculated at native size across the entire photo. Only the Fit row uses a proxy.
  Native crops are pasted unscaled into tagged sRGB PNGs.
- Fine and broad numbers are Lab a/b RMS on the locked backdrop's interior before
  sRGB byte rounding. Fine subtracts a 1.2 px blur. Broad uses the difference of 6 and
  27 px blurs. A flat colour is not noise by this measure, and real gradients can contribute.
  These are checks for noise and detail, not predictions of Steve's preference.

## What limited the old setting

The three backdrop ablations repeat the same physical crops and move one knob at a time.
On dark green, increasing the old gain by 38% made the broad reading **worse** (0.365 → 0.456).
The same move hurt the pale wall (0.324 → 0.507) and rose booth (0.203 → 0.402).
So brute strength is not the answer. It can subtract too much of one scale and leave or
invert variation while doing too little at adjacent scales.

The old dark-green filter improved a little with the wider extension alone (0.358) and more
with the softer slope protection alone (0.345). Relaxing soft edge-confidence gating alone
hardly moved it (0.362), and barely affected the other two patches. The new response still
measured 0.331 with the original slope thresholds, 0.319 with no wider extension, and 0.309
with both changes. On the rose booth the new response without the wider extension actually
measured slightly lower (0.132 vs 0.140), so wider is not always better. The ladder changes
the mix of scales, keeps sharp edge stops, and uses the stronger shape relief only in the
new component. The dark-green and rose-booth crops were used to tune this response, not
held out as independent validation.

## Backdrop readings

Fine / broad Lab chroma RMS. Lower means less local colour variation, not necessarily a better picture.

| Portrait | Current | Round 2 | Rung 1 | Rung 2 | Rung 3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 01 Pale wall | 0.239 / 0.693 | 0.236 / 0.324 | 0.236 / 0.285 | 0.236 / 0.256 | 0.236 / 0.239 |
| 02 Dark green | 0.515 / 0.880 | 0.489 / 0.365 | 0.489 / 0.342 | 0.489 / 0.323 | 0.489 / 0.309 |
| 03 Blue light | 0.176 / 0.327 | 0.168 / 0.102 | 0.168 / 0.102 | 0.168 / 0.105 | 0.168 / 0.113 |
| 04 Rose booth | 0.204 / 0.399 | 0.196 / 0.203 | 0.196 / 0.182 | 0.196 / 0.161 | 0.196 / 0.140 |
| 05 Warm window | 0.069 / 0.165 | 0.067 / 0.044 | 0.068 / 0.041 | 0.068 / 0.041 | 0.068 / 0.045 |
| 06 Sony side | 0.265 / 0.499 | 0.261 / 0.134 | 0.262 / 0.112 | 0.263 / 0.101 | 0.264 / 0.106 |

Rung 3 reduced the broad variation remaining after Round 2 by 26% on the pale wall,
15% on dark green and 31% on the rose booth. Fine variation was essentially unchanged
from Round 2. On the two lower-noise holdouts, stronger was not uniformly better.
Round 2 and Rung 1 measured best in blue light, and the warm-window differences were
small in absolute terms. The Sony side portrait measured best at Rung 2, about 25%
below Round 2 on its locked mottle crop. The saved SDR Look on that photo is opened
through the current app's same grade conversion for every arm, as recorded in its receipt.

## Detail review and recommendation

I checked the marked native crops at 100% at every rung. I did not see lost lashes, lost
hair, new colour bleeding, or a new skin hue or blotchy skin patch. The blue-violet
light and eye reflections in 03, rose upholstery in 04, and amber skin light and blue
window in 05 remained. The individual loose strands crossing the blue window are still
visible. The red T* lettering was dark in the original saved grade but its two shapes
were equally legible at the strongest rung.

The strongest baseline brightness edges in the protected crops retained about 99.94%
or more in the gradient check across all arms. The new rungs retained about 97.46% or
more of Round 2's chroma-edge reading, with the low end on lit skin in 02. Noise also
affects that reading. On the rose-booth lashes it was about 86% of Current for **both** Round 2 and Rung 3, while
the brightness edges and visible lashes held. The red-mark crop changed under 0.02% on
that chroma-edge reading between Round 2 and Rung 3. These are limited scene and edge
checks, not proof that every tiny coloured feature stays unchanged.

For review, try Rung 3 on 01, 02 and 04, and start at Rung 2 on 06. On 03 and 05, only
take a stronger rung if you see something worth keeping. Hold a universal one-click
setting until Steve has picked his preferred rungs and the whole editor action has been timed.

## What changed on the CPU

The old pass repeatedly evaluates every continuation ring on overlapping native tiles.
It also stacks six interleaved full-resolution guide planes and lifts the two coarse
corrections across the whole padded tile, including pixels that it then throws away.
The new path searches the speck rings only at candidates that pass the original
contrast gates, then shares the result across the broader mottle tiles. It builds
the same aligned coarse guides directly and applies the
edge-aware lift only to the published core. The native kernels reuse the four weights
at each core pixel, including across rungs when building a ladder. Six workers cover
the six physical cores. The colour filter and the channel/brightness guards are retained.
Full-frame parity scans and review grading are outside the component clock, but tile
guards and the output write/flush are inside it for both paths. No GPU or editor test.

In the original rose-booth run, the two workers spent 70.6 summed seconds in Color Specks
and 75.2 in Background Mottling. Those overlapping worker times do not add up to the
84.3-second elapsed time. The coarse-band builder and lift accounted for 64.0 of the
75.2 summed seconds, with only 3.8 in the B3 filter itself. Tile invariant scans took
0.85 summed seconds. That profile pointed to repeated native-pixel work rather than
removing safety checks or replacing the reduced-grid smoothing kernel.

## Full-resolution CPU timings

Same prepared source for each extra-pass comparison. Clean Grain is the current
CPU preparation stage, including its own source write, measured separately after loading
the RAW. The original harness used two workers for the extra pass, and the fast version
uses six physical cores. Stages ran one after another. These are **offline component
times, not the time from clicking to a finished view in the editor**. The existing
10% repeat tolerance applies.

| Machine and photo | Current Clean Grain | Original Round 2 extra | Fast Round 2 extra | Rung 3 slow reference extra | Fast Rung 3 extra |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ryzen 5 7600 PC · 18.0 MP Canon fire | 14.81 s | 32.62 s | 5.44 s | 35.77 s | 5.63 s |
| Ryzen 5 7600 PC · 42.4 MP rose booth | 33.29 s | 84.28 s | 13.58 s | 103.10 s | 14.34 s |

Rung 3 was 6.4× and 7.2× faster than the reference for those same settings. Its extra
CPU time was 38% and 43% of the separate current Clean Grain time. The original 42 MP
pass measured 80.09 s on the profiling repeat, within 5% of the time above.

### Fast versus slow output

Full native scene-linear comparisons gave a worst absolute channel difference of
1.19 × 10⁻⁷ for Rung 3 (18 MP) and 5.96 × 10⁻⁸ on the 42 MP photo. The fast Rung 3
matched all marked SDR review samples on the 18 MP photo. On the 42 MP photo exactly one
channel sample differed by one 8-bit level, in the lit-skin crop. Round 2's maximum over the
two full native photos was 2.53 × 10⁻⁷, and three marked review samples in total differed
by one 8-bit level. This passed the planned ≤1 SDR code screen and the full-frame
2 × 10⁻⁶ scene-linear comparison. Small float rounding differences are not an exact
bit-for-bit scene match.

No newly negative channels, non-finite pixels or brightness changes outside float roundoff
were found. Peak working set was 4.27 GB for the gallery and 2.48 GB for the timings, both
below 8 GB. All four focused tests passed on both the native path and NumPy/OpenCV fallback.
No app suite, GPU check, app change or commit was made.

## Reproduce

From the `ai` repository root, with the original media in place and the app's existing venv:

```powershell
./codebase/.venv/Scripts/python.exe -B prototypes/local-ai/colour-cleanup-strength/test_cleanup.py --native -v
./codebase/.venv/Scripts/python.exe -B prototypes/local-ai/colour-cleanup-strength/review.py
./codebase/.venv/Scripts/python.exe -B prototypes/local-ai/colour-cleanup-strength/review.py --timing 18mp --timing 42mp
```

The default runner builds a temporary CPU library with the already-installed
research compiler and unloads it at the end. `--no-native` uses only NumPy/OpenCV.
`--photo 02-dark-green` repeats one ladder, `--bundle` assembles the native detail check,
and `--inspect` also writes native crops split horizontally for review. The optional
`explore.py` repeats the protected backdrop-only parameter screen. Tests cover fast/slow
agreement, corner sampling, a brightness-matched synthetic colour edge, new-negative/
brightness guards and whole-frame versus tiled agreement.

The seven retained review PNGs total 19.4 MB. The numbered sheets and receipts can be
deleted after the review. Native frame and compilation scratch are removed after every run.

## Steve's decision, 5 December 2026

Rung 3 is where the effect starts to make a visible difference when zoomed in, and also where real colour starts to be removed from skin tones. Start the feature at Rung 3 and let users go stronger for particularly challenging photos. If a live slider is too slow, offer fixed levels instead: Off, Level 1 (Rung 3), and stronger levels continuing the ladder (roughly "Rung 5" and "Rung 7"), named Level 1, Level 2, Level 3 in the app. Because skin colour loss already begins at Rung 3, the stronger levels need protection for real skin and scene colour before they are usable.
