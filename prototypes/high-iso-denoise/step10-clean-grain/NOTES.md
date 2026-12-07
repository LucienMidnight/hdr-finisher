# Step 10 — Clean Grain

December 7, 2026 · Offline CPU crop research on the MacBook Neo (A18 Pro).

[Review index](../../../codebase/output/review/high-iso-denoise/step10-clean-grain/index.html) ·
[Per-crop scores](../../../codebase/output/review/high-iso-denoise/step10-clean-grain/metrics.json) ·
[Implementing commit](../../../codebase/output/review/high-iso-denoise/step10-clean-grain/commit.txt)

## Controls

| Setting | What it does |
| --- | --- |
| `grain-base` | Replays Steve’s Step 9 pick with strength 75%, brightness 50%, colour 100%, patch radius 1 and search 20 on the packed Bayer grid. The stages are the existing RAW cleanup and highlight preparation, Bayer NLM, green reconciliation and floating confidence AHD. |
| `grain-mix-luma-15/25/40` | Develops the cleaned input without NLM on the same lattice, subtracts the base develop, and adds 15%, 25% or 40% of the residual’s ACEScg Y as equal RGB. The fine 15% row first subtracts a Gaussian with σ = 0.75 native pixel from the residual Y. |
| `grain-mix-base-rgb-15` and `grain-mix-rgb-15` | The former restores 15% of the full RGB residual on Steve’s pick, for a controlled comparison. The latter exactly repeats the original Step 9 blend on the Step 8 NLM base, with its higher brightness smoothing. |
| `grain-colour-median3/median5` | Takes a median of each opponent colour component in a 3×3 or 5×5 window, at 65% and 100% respectively. |
| `grain-colour-guided-low/high` | Takes a joint bilateral mean over a radius of two or four native pixels. The range guide uses Y pooled with σ = 0.7 px and 3×3 median colour. The Y range is 2.2 or 3.5 times the estimated colour noise and the two chroma ranges are four times that noise. The spatial Gaussian has σ = 0.67 times the radius. |
| `grain-colour-edge-low/high` | Shrinks the 3×3-median colour residual by up to 55% or 90%. A coherent edge ramps the shrink down to 40% of its flat-area strength. Its evidence is the slope of the median pilot smoothed at 0.625σ, multiplied by σ/2 and divided by the estimated colour noise. The ramp starts at 0.45 and ends at 1.6. It adds 55% or 200% of the pilot high-pass at σ = 2 or 5 native pixels, clamped to the pilot’s local 9×9 or 21×21 colour range. |
| `grain-match-low/high` | Accumulates `n = (Σw)² / Σw²` from the colour NLM weights, including the unit-weight centre. Set `t = clip((n − 24)/232, 0, 1)` and return `k × (1 − t²(3 − 2t))` of each cleaned input CFA sample before green reconciliation. `k` is 0 for off, 0.12 for low and 0.25 for high. Counts of 24 or fewer get the maximum, counts of 256 or more get zero, and the mapping is smooth in between. |
| `grain-search-30` | Grows the matching radius from 20 to 30 packed pixels (82 to 122 native pixels across the possible patch centres). The match recipe and all following stages are the same. |
| `grain-speck` | Runs the existing guarded `speck_cleanup.cleanup` from `test_denoise_speck_cleanup.py` directly on the developed pick and applies its impulse and chroma corrections. That helper protects positive points and supported lines. The shipping `raw_speck_cleanup.apply` for “Even out harsh specks” operates on the Bayer mosaic and already runs during base preparation. |

The three new colour methods operate in scene-linear RGB after demosaic. They
project the correction onto the constant-ACEScg-Y plane, so the base’s brightness
and fine grain are preserved to float32 rounding. Their colour noise scale comes
from the full-image adaptive noise fit’s finest-band sigmas in the two
opponent-colour channels and the per-pixel predicted variance. Combinations add
the selected grain first, then run colour cleanup. The smoother combination uses the Step 9
`nlm-lum50-col100+blend-fine-15` Bayer and fine-blend settings.

## What shows up at 100%

- **Grain.** Fine 15% returns a tighter texture and keeps the blue S surface.
  The full-band brightness mix already makes the heavily lifted shadows look
  coarse at 15%. At 25% and 40% dark and bright clumps become conspicuous.
  Both full RGB references restore a dense green and magenta pattern. The
  brightness mix leaves underlying broad colour clouds in place.
- **Colour.** The 5×5 median removes many small flecks. The strong guided pass
  cleans the blue S perimeter and leaves the brightness texture. It rounds
  the blue edge a little. Strong edge sharpening alone exaggerates some of
  the remaining colour flecks on the S. It also produced a cyan outline
  around the Canon face when tried after the guided pass. The final stack
  uses the gentle edge setting after the guided pass.
- **Few matches.** The original 2–12 match ramp barely engaged, so it was
  widened after checking the count maps. The red T and lifted shadows still
  have many apparent matches at this patch size, even where their form is
  weak. The control restores more colour flecks at the blue S rim and has
  little effect on the T or the shadow blob.
- **Search.** Search 30 reduces the broad green and magenta patches in both
  shadows. It shifts the colour transition across the right side of the red
  T stem. The all-round pick keeps search 20.
- **Speck.** The bright magenta spot left of the Canon face is unchanged by
  the guarded speck stage at crop coordinate (143, 254). The stronger median
  and guided colour passes mute the spot. Both preserve the local luminance,
  so a less colourful point can remain visible.

## Top two settings

1. **`grain-best`** uses fine neutral grain at 15%, strong guided colour
   cleanup and gentle colour-edge recovery on Steve’s pick. It keeps the
   blue S surface and the fine texture at the lash roots while removing much
   of the visible green and magenta speckling. The red T still has a broad
   colour transition, and a thin colour line remains at the eye corner.
2. **`grain-smooth-fine-15+colour-guided-high`** is the smoother face option.
   It calms the Canon skin and leaves the brows legible. The magenta spot
   reads much less strongly. The blue S surface and skin below the eye have
   less texture than in `grain-best`.

The Canon railing remains soft. The wider posts were set aside for the separate diagnosis.

## Reading the scores

CDF is the percent of the fixed quiet shadow tiles occupied by dark or bright
connected clumps, using the same DxO-derived thresholds as Step 9. CSR is the
ratio of broad scene-linear chroma to DxO at 8–40 and 20–64 px, after matching
median brightness. Fine chroma reports the RMS magnitude of the opponent colour
left after subtracting a σ = 1.25 px Gaussian, as a percentage of median Y in the
same quiet DxO tiles. Pre-existing structure can contribute to this measurement.

Edge widths are local 10–90% display Lab chroma transitions across short, fixed
T and S outline segments, measured along the DxO colour direction and relative
to the local plateaus. The JSON includes width, midpoint, plateau contrast and
peak excursion. A midpoint offset beyond four native pixels flags a suspect
pairing since it can be a substantial fraction of the transition itself. The
Canon speck reading is the peak blue-minus-green display byte difference in a
7×7 square centred on crop coordinates (143, 254).

| Setting | Sony CDF % dark / bright | Canon CDF % dark / bright | Sony CSR × 8–40 / 20–64 | Canon CSR × 8–40 / 20–64 | Fine chroma % Sony / Canon |
| --- | ---: | ---: | ---: | ---: | ---: |
| `grain-base` | 0.00 / 0.00 | 0.25 / 0.27 | 3.14 / 3.56 | 6.24 / 7.05 | 15.07 / 26.60 |
| `grain-mix-fine-15` | 0.00 / 0.00 | 0.42 / 0.43 | 3.14 / 3.56 | 6.22 / 7.03 | 15.06 / 26.52 |
| `grain-mix-luma-15` | 0.24 / 0.17 | 5.08 / 4.96 | 3.16 / 3.59 | 6.19 / 6.99 | 15.16 / 26.40 |
| `grain-mix-luma-40` | 7.35 / 7.38 | 21.34 / 21.52 | 3.20 / 3.64 | 6.19 / 6.99 | 15.38 / 26.40 |
| `grain-mix-rgb-15` | 0.00 / 0.00 | 1.41 / 1.38 | 8.45 / 4.73 | 16.20 / 9.33 | 54.98 / 87.60 |
| `grain-colour-guided-high` | 0.00 / 0.00 | 0.25 / 0.27 | 2.86 / 3.52 | 5.61 / 6.97 | 0.99 / 1.80 |
| Fine grain + guided colour + search 30 | 0.00 / 0.00 | 0.41 / 0.42 | 1.96 / 1.79 | 3.97 / 4.02 | 0.94 / 1.74 |
| `grain-best` | 0.00 / 0.00 | 0.42 / 0.43 | 2.85 / 3.52 | 5.57 / 6.95 | 0.95 / 1.73 |
| Smoother face option | 0.00 / 0.00 | 0.01 / 0.00 | 2.59 / 3.44 | 4.98 / 6.98 | 0.38 / 0.67 |
| `dxo-xd3` | 0.00 / 0.07 | 0.02 / 0.02 | 1.00 / 1.00 | 1.00 / 1.00 | 7.90 / 7.50 |

At the Canon spot the base and guarded cleanup both measured 137 display
levels. The 5×5 median measured 41, the strong guided pass 43, `grain-best`
38, and the smoother face combination 0 in the fixed square.

| Outline | `grain-base` width | Median 5×5 width | `grain-best` width | DxO width |
| --- | ---: | ---: | ---: | ---: |
| Blue S left bend | 7.4 px | 7.3 px | 8.9 px | 5.8 px |
| Blue S top bend | 9.3 px | 9.4 px | 10.8 px | 7.4 px |
| Red T left stem | 30.0 px | 30.3 px | 30.1 px | 9.1 px |
| Red T right stem | 22.1 px | 22.2 px | 21.9 px | 19.0 px |

The strong guided cleanup trades about 1.6 px of width for fewer blue-edge
flecks. The 5×5 median stays close to the base widths at both bends. The
red T widths are directional evidence because the colour rendering differs
and DxO’s left-stem trace has a large excursion outside its plateau range.
Across the right stem, the search-30 combination’s midpoint is about 12 px
from DxO’s and its profile overshoots. Its nominal width is unreliable.

## Reproduce

From the Git root, run
`codebase/.venv/bin/python prototypes/high-iso-denoise/step10-clean-grain/run_clean_grain.py`.
The runner reads the curated RAWs, the registered DxO TIFFs, the Step 6 handoff
coordinates and the existing Step 9 review. It checks the pick, both recurring
references and the original RGB blend against the prior PNG pixels before
writing the new sheets. AHD compilation uses a disposable profile.

`grain-base` matches the earlier 100% Step 9 render on all seven crops, pixel
for pixel. Both recurring image references and the Step 9 RGB blend match
their earlier stored views too. The final check covered 60 sheets and all
180 recurring reference panels. Synthetic checks covered effective counts,
the neutral mixes, luma preservation and edge-width interpolation. Peak
render RSS was 1,694 MiB on the MacBook Neo. The review occupies 144 MiB
and total scratch is 30.2 GB. [Sheet and synthetic checks](../../../codebase/output/step10-fast/verify.log)

Node passed 1,911 tests with one skip. Python passed 5,514 parallel and 52
serial tests, with 129 skips and one existing macOS expected failure that
passed. The targeted RAW and developed speck checks passed all 37 tests.
The refreshed inventory matched all 465 tracked test files and case counts.
[Node](../../../codebase/output/step10-fast/node.log) ·
[Python](../../../codebase/output/step10-fast/python.log) ·
[Speck](../../../codebase/output/step10-fast/speck-tests.log) ·
[Inventory](../../../codebase/output/step10-fast/inventory.log)
