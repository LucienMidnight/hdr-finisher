# Step 9 — Bayer NLM control sweep

December 7, 2026 · Offline CPU research on the MacBook Neo (A18 Pro).

Open the [review index](../../../codebase/output/review/high-iso-denoise/step9-nlm-sweep/index.html).
It groups seven crops by control, then shows the combinations at 100%.
The [local commit record](../../../codebase/output/review/high-iso-denoise/step9-nlm-sweep/commit.txt)
has the implementing commit hash.

## Controls

| Control | Implementation |
| --- | --- |
| Strength | Multiply Step 8's `h=1.05` by 0.50, 0.75, 1 or 1.25. In each case the squared noise-normalized match cost loses its expected noise contribution of 2 before the exponential weight. |
| Brightness and colour | Use one four-phase match cost with two weight sets. Compute packed luminance from camera-to-ACEScg Y, sharing green's coefficient across both greens. The colour estimate uses its own weights. Replace its Y with the independently averaged luminance by adding along the camera neutral direction. The remaining components and the difference between greens follow the colour estimate. `lum100-col100` is the base. |
| Patch size | Radius 1, 2 or 3 on the packed image, corresponding to 6, 10 or 14 native pixels across. |
| Search distance | Radius 10, 20 or 30 on the packed image, corresponding to 42, 82 or 122 native pixels across. |
| Strength by brightness | Estimate the local shot/read variance ratio `r` in packed Y from the same two-packed-pixel Gaussian pilot used for Step 8 variance. The gentle multiplier is `0.72 + 0.43/(1+r)` and strong is `0.55 + 0.80/(1+r^1.5)`. The range is 1.15 to 0.72 and 1.35 to 0.55 respectively, from read-dominated darkness to brighter areas. |
| Detail protection | Measure the pilot Y gradient over two packed samples in units of local raw Y noise. Ramp protection from zero at 1.5σ to its maximum at 5σ. Low can reduce `h` by up to 28%, high by up to 57%. Both scale the brightness and colour weights. |
| Real grain blend-back | Develop the cleaned, unfiltered input and the filtered image with the same green reconciliation and floating confidence AHD. Restore 15% or 30% of their signed scene-linear RGB difference, or restore 15%, 30% or 50% of its Y high-pass as neutral RGB. The fine pass subtracts a Gaussian with σ = 0.75 native pixel, favouring the 1–3 px range. Using the native grid makes these frequencies available after resolving the mosaic. The residual includes some real structure and demosaic differences. |
| Balanced | Brightness 75%, colour 125%, low protection and 15% fine brightness blend. This recipe was chosen before viewing the results. |

The baseline calls Step 8's original NLM on its original padded crop. All
new Bayer settings use RAW cleanup, patch matching, green reconciliation
and float confidence AHD. The sweep's 128 px halo covers its largest
60 px search and 6 px patch radius with room for variance and AHD.
Matching work is shared by settings at the same radius. The Step 6
`best-grain` column carries its original Clean Grain and synthetic grain
as a reference. The Bayer settings add no wide colour stage, Clean Grain
or synthetic grain. DxO is the existing registered, read-only XD3 render.

## What changes in the sheets

- **Strength.** At 50%, the Blue S and the neighbouring ridges have more
  texture and green/blue flecks along the edges. Sony's dark body also
  shows more small blotches. At 75%, both effects recede. At 125%, the
  shadow grain is nearly gone and the ridges are still soft.
- **Brightness and colour.** At 25% or 50% brightness, specks and serrated
  edges return even with colour at 100%. Turning colour up to 150% at 50%
  brightness barely changes the speckled Blue S perimeter. The pre-AHD
  split controls the colour estimate on the packed grid. The demosaic can
  still turn phase differences in the retained brightness into colour.
  At 75% brightness, the Blue S looks close to the base.
- **Patch size.** The 6 px patch gives the lifted Red T more mottled texture.
  The 14 px patch smooths that patch further. The Blue S contour changes
  little compared with halving strength.
- **Search distance.** At 10 packed pixels, both shadows show strong
  coloured clouds with horizontal and vertical bands. At 30, the patches
  of colour are much less obvious. Canon's overall orange cast remains.
  The differences in the Blue S contour are small.
- **Strength by brightness.** The darkest Sony inset barely changes.
  The stronger curve exposes more grain and colour flecks around the
  brighter Blue S, with the gentle curve partway between it and flat.
- **Detail protection.** Low and high look nearly identical to the base
  in Red T and close on Blue S. This pilot responds to strong luminance
  gradients and has little leverage on weak texture or mostly colour edges.
- **Real grain.** Fine 15% puts a small, tight texture back into the two
  shadows. Fine 30% and 50% look progressively harsher, with dark pinpricks
  in the lifted Sony. Full-band 15% already brings obvious red, green and
  blue speckling back. It is the clearest control to rule out by eye.

### The most promising settings

`nlm-balanced` is the most restrained combination I would put next to
the base at 100%. The Blue S has a cleaner perimeter than the 50%
brightness combinations, and the eyelash roots and skin have a little
more texture than the base. There are still broad shadow tints. The
50%-brightness + 15%-fine combination shows clearer lashes and
under-eye texture with some coloured edge pixels. Extra low protection
is hard to see in that pair. The strong shadow curve combination draws
out the lashes further, with coloured fringes on the eye and Blue S.
The small-patch, low-strength combination is specklier around the
lettering. All remain visibly softer than XD3 on the Canon railing.

Among the single controls, compare `nlm-search-30` for the shadow mottling
and `nlm-blend-fine-15` for texture. The longer search has the strongest
visible effect on the broad colour clouds of either shadow. That was
larger than the effect of raising colour strength on its own, and it
slightly softens the Blue S. Fine 15% improves the look of the smooth
surface without the obvious coloured spots of the full-band blend.

## How to read the scores

Shadow CDF measures dark and bright connected clump area separately with
the Step 8 Neon threshold and fixed quiet XD3 tiles. CSR ratios compare
scene-linear chroma in the 8–40 and 20–64 px bands after the same median-Y
match. The gradient score correlates mean-centred signed Y gradients
using two fine scales (Gaussian σ 0.6 and 1.2 px, with the σ 2.4 px
component removed). It rewards coincident edge directions. Slight
registration shifts, different rendering or sharpening, and removal of
real texture can all change the score. The 2 px grid check measures
phase-locked Y and opponent-colour amplitude relative to fine RMS.
With little fine texture left, even a weak grid can give a high
percentage. The raw Y amplitude relative to median Y is also recorded.

The [JSON receipt](../../../codebase/output/review/high-iso-denoise/step9-nlm-sweep/metrics.json)
has per-crop, per-setting scores and elapsed times. The base includes
Step 8's larger padded region. Variant times charge each recipe for its
use of the shared match-cost pass, its weight sets, green reconcile and
crop AHD. Blend times include a shareable untreated AHD render. Common
full-frame preparation, scoring and PNG writes are excluded. DxO render
time is unavailable. The timing is informational.

### Selected shadow scores

Each pair in the CDF columns is dark / bright area percent. Each CSR pair
is 8–40 / 20–64 px chroma relative to XD3.

| Setting | Sony CDF % | Canon CDF % | Sony CSR × | Canon CSR × |
| --- | ---: | ---: | ---: | ---: |
| `best-grain` | 0.98 / 0.54 | 3.23 / 3.11 | 6.73 / 7.37 | 11.36 / 12.46 |
| `bayer-nlm` | 0.00 / 0.00 | 0.00 / 0.00 | 2.73 / 3.49 | 5.29 / 7.09 |
| `nlm-search-10` | 0.00 / 0.00 | 0.00 / 0.00 | 7.98 / 9.23 | 14.12 / 17.08 |
| `nlm-search-30` | 0.00 / 0.00 | 0.00 / 0.00 | 1.50 / 1.71 | 3.16 / 4.15 |
| `nlm-blend-full-15` | 0.01 / 0.00 | 1.41 / 1.38 | 8.45 / 4.73 | 16.20 / 9.33 |
| `nlm-blend-fine-15` | 0.00 / 0.00 | 0.00 / 0.00 | 2.73 / 3.48 | 5.29 / 7.09 |
| `nlm-blend-fine-50` | 0.00 / 0.00 | 0.07 / 0.09 | 2.74 / 3.50 | 5.26 / 7.05 |
| `nlm-balanced` | 0.00 / 0.00 | 0.00 / 0.00 | 2.72 / 3.47 | 5.24 / 7.07 |
| `dxo-xd3` | 0.00 / 0.07 | 0.02 / 0.02 | 1.00 / 1.00 | 1.00 / 1.00 |

At the finer gradient scale, the base → balanced correlations are
0.51 → 0.58 for Red T, 0.81 → 0.84 for Blue S, 0.57 → 0.77 for the
Canon face and 0.46 → 0.57 for the railing. On Blue S, Step 6 scores
0.86 and has stronger visible texture, with broad tint and colour noise
around the letter. On the railing, DxO's bars are much more distinct even
where the gradient score improves.

Fine 15% keeps clump area at zero in both shadow masks. The nominal 2 px
Y fraction falls from 31.6% / 32.2% (Sony / Canon) to 2.3% / 3.0% because
the new texture raises fine RMS. The actual phase-locked Y amplitude
relative to median Y rises slightly, from 0.50% / 0.99% to 0.51% / 1.07%.
The opponent-colour fractions stay at 58.7% / 65.5%. Fine blend therefore
makes the brightness grid less prominent relative to the texture, while
the phase signal remains. At 50% faint dark and bright Canon clumps reappear.

## Reproduce

From the Git root, run
`codebase/.venv/bin/python prototypes/high-iso-denoise/step9-nlm-sweep/run_sweep.py`.
This uses the curated originals, the existing DxO TIFFs and the Step 6
handoff registration. It uses nearest-neighbour enlargement for the
305% insets, and preserves the Step 8 inset positions where available.

All seven rects, registrations and lifts match Step 6. Its 14 reference
panels and the four available Step 8 base panels match pixel for pixel.
Running base weights with the tighter context also matched the full
Step 8 baseline in scene-linear RGB on all seven crops. The verification
checked 70 index links and all 210 recurring reference panels. Synthetic
checks covered shared patch costs, separate Y weights, neutral projection
and high-pass flat rejection within float32 rounding.

Node passed 1,911 tests with one skip. Python passed 5,514 parallel and
52 serial tests, with 129 skips and one existing non-strict macOS
expected failure that passed (the interrupted Library scan).
The refreshed test inventory matched all 465 tracked test files and
their case counts. Validation ran on CPU. Peak render RSS was 1,709 MiB,
the review occupied 87 MiB, and total scratch was 30.1 GB.
[Node log](../../../codebase/output/step9-fast/node.log) ·
[Python log](../../../codebase/output/step9-fast/python.log) ·
[Sheet verification](../../../codebase/output/step9-fast/verify.log)
