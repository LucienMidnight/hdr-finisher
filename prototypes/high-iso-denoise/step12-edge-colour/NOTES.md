# Step 12 · Edge colour and specks

The review uses the seven Step 11 crops, lifts and DxO registrations.
All 1,835,008 base display pixels match the Step 11 render. Both references
also match exactly in every crop.

## Diagnosis

The blue S already has a cyan rim before guided colour cleanup. Confidence
AHD strengthens it over the same denoised Bayer input with bilinear
interpolation. A weaker rim survives the demosaic swap, so the colour edge is
already present in the CFA samples. Bypassing NLM exposes more coloured
variation, and removing the pilot helps one inner bend and hurts the other.
Green reconciliation and grain blend-back make little difference. Guided
colour cleanup reduces the cyan that reaches it.

Peak green excursion in display Lab a* on the left inner bend is 10.03
before guided colour, 4.82 in the base and 3.06 with bilinear reconstruction
in place of AHD. The right inner bend reads 3.34, 1.74 and 0.26 in the same
three columns. DxO reads zero on these two signed profiles. The JSON also
reports total chroma excursion, which includes departures toward blue as
well as green.

## Candidates

- **Fringe median.** At coherent brightness or colour edges, take a
  five-sample chroma median along the edge, using a 2.5 px or 4 px reach.
  This addresses isolated colour errors along the contour. The coherent
  cyan line largely survives.
- **Fringe shoulders.** Sample chroma across the edge at 5 px or 7 px on
  either side. Project the original colour onto the line between those
  samples, with a small allowance for noise, then blend by edge strength
  and coherence. The stronger setting removes much more cyan from the
  left inner turn. The dark contour retains its brightness.
- **Specks.** On the demosaiced image, compare chroma to a median 3–4 px
  away. Normalize by local robust dispersion with a floor at 5% of the
  pre-NLM estimate. A brightness point, a broader brightness edge or
  colour support along a line protects the seed. The low and high
  thresholds are 6 and 4.5 times the local scale. High can also repair the
  one-pixel shoulder of two nearby, same-colour seeds when that shoulder
  has no brightness point. Repair just the chroma before the existing
  guided step, so that step has less impulse colour to spread.

**Top pick** is `edge-best`, the stronger shoulder treatment plus the
stronger speck treatment.

## Crop results

`edge-best` brings the left and right green excursions to 0.17 and 0.86.
A faint rim remains, especially on the right. The blue S widths at the two
Step 11 traces move from 9.04 / 11.94 px to 9.11 / 11.85 px. The red T
widths remain 12.74 / 15.94 px. The railing ridges retain their shape.

The stronger speck treatment removes the purple colour at the Canon
reference spot. The peak blue-minus-green display reading within 7 × 7 px
of (143, 254) goes from 50 to 0 byte levels. A small brightness point remains
beside the face. The red T changes are sparse. Some background flecks lose
colour, and most of the remaining texture looks the same at 100%.
The eye reflection keeps its shape and brightness. The impulse detector
flags zero pixels in its window. The fringe treatment changes its colour
slightly, with a largest channel change of 12 display byte levels there.

The shadow clump area stays the same in both crops at the reported
precision. The 8–40 / 20–64 px colour ratios ease from 2.073 / 1.830 to
2.072 / 1.829 on Sony and from 4.122 / 4.027 to 4.101 / 4.016 on Canon.
Fine chroma falls from 0.945% to 0.944% of median luminance on Sony and
from 1.745% to 1.731% on Canon. The review JSON has the scores for every
variant and the number of pixels flagged for speck repair in each crop.

Two checks changed the speck design. Once the guided colour pass had spread
the Canon impulse, the detector missed it. The pre-guided image provided a
much clearer seed. The first synthetic line test also lost four endpoint
pixels. Checking for colour continuation on one side now protects those
endpoints as well as the interior.

## Reproduce

The renderer uses the curated RAWs, registered DxO TIFFs and Step 11
review. Run both commands from the Git root.

```sh
codebase/.venv/bin/python prototypes/high-iso-denoise/step12-edge-colour/run_edge_colour.py
codebase/.venv/bin/python prototypes/high-iso-denoise/step12-edge-colour/check.py
```

The review has its own `commit.txt` receipt for the revision used to
produce the final sheets.

The MacBook Neo fast suites passed. Node reported 1,911 passes and one
skip. Python reported 5,514 parallel and 52 serial passes, with 129 skips
and one existing non-strict xpass. The refreshed inventory matched all
465 files. The prototype and review use the offline CPU path.
