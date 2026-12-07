# Step 11 · Gated pilot for Clean Grain

## What changed

This is an offline CPU experiment. It streams the original Bayer patch
distances from Step 8 through the Step 9 split brightness/colour fit. The
pilot only changes the match weights. The fit still averages the original
cleaned Bayer samples, not the blurred pilot. The centre match has weight 1.
For match-low, effective counts come from the new colour weights before
applying the unchanged Step 10 protection ramp. Green reconciliation, float
confidence AHD, fine brightness grain and post-demosaic colour cleanup stay
where Step 10 put them.

For each candidate offset, blur the packed Bayer phases once with a Gaussian
of σ = 3 packed pixels. Normalize each squared pilot difference by the
two sites' average noise variance times the energy of that discrete Gaussian.
Subtract an offset-dependent floor from the mean of the four phase costs.
Write `u = 1 − exp(−(dx² + dy²)/(4σ²))`. In `+pilot`, add
`max(mean_cost − 6u, 0)/2.5²` to the exponent's distance for each fit.
In `+pilot-strong`, change only the divisor to `2.0²` to make the
above-floor penalty 56% stronger without promoting weaker noise differences
above the floor. The colour variant adds a separate, half-strength gated
max-phase distance, `0.5 × max(max_phase_cost − 24u, 0)/2.5²`, to the colour
exponent only. At `16u`, the wider search pushed the Canon shadow’s 8–40 px
colour score up 9.39% from its own unchanged Step 10 result. At `24u`, that
rose just 4.31%, and the 20–64 px score rose 0.39%. Both pass the 5% limit for
all three picks. The shared brightness/colour mean gate remains at `6u`.

## Reproduction before the review

| Bare Bayer recipe | Gap FWHM | Gap depth | Post width |
| --- | ---: | ---: | ---: |
| `grain-base` | 55.424 px | 27.803% | 33.076 px |
| `grain-base+pilot` | 66.630 px | 44.046% | 27.870 px |

All six numbers match Neon's reported precision. We use his scene-linear
luminance, tilt correction of +0.05 px per row over rows 150–289, and
four fixed post-to-post windows. Each gap width is interpolated at
half depth. Post width is peak-to-peak pitch minus gap width.
The guard is ±0.2 px or percentage points to allow rounding at one
decimal place. All three Step 10 picks and both references were also
compared against their original 100% display PNGs. No changes across
35 panels and 9,175,040 RGB pixels.

## What to review first

**Top pick** is `grain-mix-fine-15+colour-guided-high+search-30+pilot`.
Start with the red T and the upper-right eye inset. The T separates from its
background and less warmth spills across the eyelid into the blue-grey eye.
This was the Step 10 pick with the calmest Sony shadow, and the ordinary
pilot keeps most of that advantage. Its Sony shadow colour scores move from
1.96/1.79 to 2.07/1.83 and the measured clump area remains zero. The blue S
still has a thin cyan fringe at the inner bend. It's a little more pronounced
with the stronger settings.

- **`grain-best`** pairs best with `+pilot`. The dark gaps read as gaps
  again, the T outline is much clearer, and the eye moves cooler without
  much change in the lifted Canon shadow. The strong gate darkens the gaps
  further, at the cost of a more obvious coloured rim on the S.
- **`search-30`** gains the most from gating. With the ordinary pilot the
  railing goes from 28.3 to 70.9 px at half depth, and the warm eye-edge
  reading swings from +2.9 to −6.9. The strong gate deepens the gaps another
  3.5 points with negligible change to their width. The shadow is still
  calmer than either 20-reach pick, but the stronger penalty pushes its
  shorter-band Sony colour score higher.
- **`match-low`** ends up close to `grain-best` on fine detail, with a little
  more fine chroma. Its best pilot option is `+pilot+colour`. The eye band
  regains a little more blue without taking the stronger gate’s rise in
  shadow colour. The difference from `+pilot` is subtle.

The surprise was how much the wide search changed the unprotected railing.
It was barely visible in Step 10 even though that same reach helped both
shadows. With the ordinary gate the posts return and the wide-search shadow
advantage stays. The stronger and the colour-only additions make smaller
gains than the first gate. The pilot is not a speck remover. The small
magenta mark beside the Canon face remains visible.

## Scores

Railing columns are gap FWHM / depth % / post width. Eye scores are display
R−B at rows 36–47 / 48–63 / lid minus inner eye, in byte levels. Red T widths
are 10–90% colour transitions at the left and right sides of the stem, in
native pixels. A `†` means the midpoint sits more than 4 px from DxO's, so
the width is not a like-for-like edge match. The right stem on `search-30`
moves from 11.9 px off the reference to within 4 px once gated.

CDF is dark/bright clump area % on the Canon shadow. CSR is broad colour RMS
relative to DxO in the 8–40/20–64 px bands on the same patch. Fine colour is
RMS above the 1.25 px Gaussian as a percentage of median Y. The JSON includes
both shadows, all eye bands, sample windows, both references, and the exact
registration and before/after pixel checks.

| Pick | Railing px/%/px | Eye R−B | Red T L/R px | Canon CDF % | Canon CSR | Canon fine colour % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| grain-best | 54.6/28.9/33.9 | −0.7/−6.1/+20.3 | 30.1/21.9 | 0.42/0.43 | 5.57/6.95 | 1.73 |
| +pilot | 66.6/45.0/26.9 | −8.0/−12.5/+28.7 | 10.3†/17.5 | 0.42/0.44 | 5.68/6.98 | 1.73 |
| +pilot-strong | 67.2/47.4/26.3 | −9.0/−13.3/+29.7 | 9.7†/16.7 | 0.43/0.44 | 5.74/7.00 | 1.74 |
| +pilot+colour | 66.6/45.0/26.9 | −9.0/−13.2/+29.5 | 10.1†/16.9 | 0.42/0.44 | 5.70/6.99 | 1.73 |
| search-30 | 28.3/19.0/61.7 | +2.9/−1.1/+14.8 | 30.3/8.3† | 0.41/0.42 | 3.97/4.02 | 1.74 |
| +pilot | 70.9/42.1/22.6 | −6.9/−12.3/+28.4 | 12.7†/15.9 | 0.41/0.42 | 4.12/4.03 | 1.74 |
| +pilot-strong | 70.7/45.6/22.8 | −8.3/−13.3/+29.6 | 11.8†/14.8 | 0.42/0.43 | 4.20/4.04 | 1.75 |
| +pilot+colour | 70.8/42.1/22.7 | −8.4/−13.3/+29.6 | 12.1†/15.0 | 0.42/0.42 | 4.15/4.03 | 1.75 |
| match-low | 54.6/28.9/33.9 | −0.7/−6.1/+20.3 | 30.1/21.9 | 0.42/0.43 | 5.60/6.95 | 1.79 |
| +pilot | 66.6/45.0/26.9 | −8.0/−12.6/+28.8 | 10.3†/17.6 | 0.42/0.44 | 5.70/6.98 | 1.80 |
| +pilot-strong | 67.2/47.4/26.3 | −9.0/−13.4/+29.8 | 9.7†/16.7 | 0.43/0.44 | 5.76/7.00 | 1.80 |
| +pilot+colour | 66.6/45.0/26.9 | −9.0/−13.3/+29.6 | 10.1†/16.9 | 0.42/0.44 | 5.72/6.99 | 1.80 |

## Re-run

From the Git root, run these two commands. The second builds the side-by-side
section from the rendered 100% panels.

```sh
codebase/.venv/bin/python prototypes/high-iso-denoise/step11-gated-pilot/run_pilot.py
codebase/.venv/bin/python prototypes/high-iso-denoise/step11-gated-pilot/run_pilot.py --compare pilot pilot pilot+colour
```

The renderer reads the curated RAWs, the registered TIFFs, the Step 6 registration
receipt and the Step 10 output. It does not import Neon's scripts and
does not change the source images. Profile and native compilation files
are temporary. The matching Step 11 Git revision is in the review's
`commit.txt`.

On the MacBook Neo, Node passed 1,911 tests with one skip. Python passed
5,514 parallel and 52 serial tests, with 129 skips and the existing
non-strict xpass. The refreshed inventory matched counts for all 465 files.
The offline check covered split weights, effective counts, profile math,
search reach and 44 sheets with 253 panels. No GPU or Electron runs.
[Node](../../../codebase/output/step11-fast/node.log) ·
[Python](../../../codebase/output/step11-fast/python.log) ·
[Inventory](../../../codebase/output/step11-fast/inventory.log) ·
[Railing and render](../../../codebase/output/step11-fast/render.log) ·
[First colour gate](../../../codebase/output/step11-fast/colour-zone-16.log) ·
[Colour calibration](../../../codebase/output/step11-fast/calibration.log) ·
[Panel checks](../../../codebase/output/step11-fast/verify.log)
