# Step 8 — Bayer patches and wide colour

Offline CPU crop experiment, December 7, 2026. Rank the shadow noise floor
first. Edge softness and crop time are observations, not rejection criteria.
This trial does not change the editor, export, GPU routes or projects.

## Columns

| Column | What it does |
| --- | --- |
| `best-grain` | Step 6 on stock AHD. Clean Grain at Evenness 0, pooled variance guide, adjusted L2, fixed Level 1 colour and the original 3 px grain amount. |
| `best-grain+ahd-frozen` | Step 6b applied to all five crops. Replace AHD's vote with the confidence vote and keep the stock adaptive fit and the same Step 6 settings. |
| `bayer-nlm` | Joint float NLM on four packed, black-subtracted Bayer phases, after RAW cleanup/highlight prep and before confidence AHD. 5×5 packed patches, 41×41 search, `h=1.05` in noise units. |
| `bayer-nlbayes` | Two-pass NL-Bayes-style joint covariance shrinkage in the same place. Search the same area, match up to 24 joint patches, exclude matches overlapping the query, and aggregate overlapping estimates. Re-match on the first-pass pilot and filter the original samples in the second pass. |
| `bayer-best+wide-chroma` | Select the base on the three shadow crops after the same wide chroma treatment on each alternative. Use guided colour estimates on quarter/eighth grids at 24/112 native-pixel radii. Select between them using smoothed luma structure only, not the blob's own colour. Project the change to zero scene Y. |
| `bayer-best+wide-chroma+grain` | Add the Step 3 neutral 3 px field. Match XD3's fine-Y RMS on the fixed flats of each shadow crop and transfer the Sony body and booth amounts to the letter and cheek respectively. |
| `dxo-xd3` | Read-only registered TIFF reference, lifted separately as in Step 6. |

Patch matching uses a smoothed local exposure pilot and the measured per-phase
shot/read variance in signed sensor counts. Direct variance weighting avoids
the hard transform floor and inverse-bias problem described by Mäkitalo and
Foi, and no integer NLM encoding is needed. The patch NLM and covariance
estimators follow the local Buades and Lebrun papers conceptually. The Bayes
experiment uses a local, noise-preconditioned Gram matrix, not the reference
code. The first-pass covariance suppresses modes below the noise-only
sample-eigenvalue ceiling, since a 100-dimensional patch has only 24
observations. Patch columns reconcile slowly varying offsets between the
two green phases while keeping their mean and compensating for the expected
diagonal scene slope. A strong local gradient protects the green samples.
Both columns share the confidence rule and original CFA but remove
integer-DN rounding in AHD interpolation. Lab voting remains quantized.
Neither patch column runs Clean Grain after AHD. The separate light variant
was not run. NLM at `h=1.05` already eliminates the measured shadow
clumps, so there is no stronger-h column. Steve's screenshot settings
do not map onto the replacement
Bayer stage, so there is no equivalent `786-blueS-steve` pair.

## Measurements

The 100% and 305% panels use Step 6 lifts and registration, preserving its
two existing insets. The Canon and booth insets are centred, and the cheek
inset is centred on the Step 6 skin region. Compare the display panels at
their fixed lifts, not at the extra scale used for the linear scores.

- Neon CSR uses signed linear ACEScg opponent colour after a median-Y match
  to XD3 on its quietest half of 32×32 tiles. Gaussian pairs are 3/18, 8/32
  and 16/64 px. CDF tests connected groups of four pixels or more against
  each sign of the same XD3 threshold. CFS compares coarse Y to fine Y.
  DAI compares axial and diagonal FFT power in Hann-windowed flat tiles.
- Blue S uses a local affine residual for CSR and CDF, with 32×32 fits on
  the low-gradient XD3 pixels and a 6 px erosion of the scoring mask.
  Ratios still use XD3's actual band RMS. This removes some real shading
  and can also remove very broad noise. Read it alongside the raw broad
  band and the 305% image, not as a direct skin/edge fidelity grade.
- Astra independently scores the lifted native 8-bit Lab view. Its fixed
  tile selection starts 24 px from the edge, uses a 1.5/7 px broad chroma
  band and reports dark and bright clump area at its own 2.5σ thresholds.
  The receipt also records median fine-L* tile RMS and its p90/p10 spread.
- The direct 2 px check reports the phase-locked amplitude at the row,
  column and checkerboard Nyquist frequencies as a fraction of fine RMS.
  Its square is the measured power fraction, also in the receipt.
  A relative result can look high in an almost texture-free output.
  Shadow mean is signed, unscaled scene Y against `best-grain`.
- Comparison targets are Neon's CSR ≤1.3× XD3, CDF <0.15% dark / <0.25%
  bright, CFS ≤0.25 and DAI 0.95–1.05. These are research targets, not
  app tolerances. Real structure, registration and tone differences can
  dominate them outside the flattest regions. Near-black and saturation
  clipping are recorded independently.

## Result at 305%

**Keep NLM + wide chroma as the noise-floor base.** It had no connected
dark or bright CDF clumps in any of the three flat shadow masks, with or
without added grain. Frozen confidence AHD improves the controls, but
black and white marks remain. Even after fixing the overly permissive
first covariance pass, NL-Bayes leaves false colour islands and Canon
luma clumps. The same wide stage on both patch bases gave mean combined
floor penalties of 0.19 (NLM) and 10.84 (NL-Bayes), lower is better. The
penalty sums excess dark/bright area, colour-band RMS and coarse Y over
XD3, without scoring detail, time or added grain.

- **786-darkbody.** NLM turns the black/white clumps into an even field,
  but blue/green/mauve clouds are still apparent before the wide colour
  pass. Wide colour removes the clouds. The finished patch has no
  obvious checker at 305%, but the added grain looks blacker and more
  contrasty than XD3.
- **0790-shadow.** The purple/green spots and luma clumps are gone in the
  final view. The weak orange/brown variations are now mostly a
  continuous field, but the strong orange cast is still there. XD3
  is much more neutral. The widest band still exceeds the 1.3× target.
- **5293-booth.** The magenta/green islands vanish. The smooth base looks
  almost uniform brown, while XD3 actually has a blue/orange pattern
  in this inset. The regrained version looks coarse and more clipped.
- **786-blueS.** The false teal/green cloud left of the S recedes. The S
  stays blue, but the cleanup softens its contour and turns part of the
  adjoining dark diagonal yellow-brown. Blue edge projection is 0.99
  after NLM and 0.61 after wide colour, versus 0.82 for XD3 and 1.00
  for best-grain. The affine-matched 8–40 px residual rises from
  0.24× after NLM to 0.35× after wide colour, so the visible green
  improvement is not a reduction in all local colour errors.
- **5622-cheek.** There is no obvious wholesale loss of the average
  cheek tint. The wide pass alone moves the region mean by 0.73 ΔE00
  versus NLM, but the blurred inner-crop p95 is 3.66 ΔE00. Real local colour
  is being flattened. NLM also softens the skin texture before the
  colour pass. The added grain does not bring the structure back.

Float alone was not enough. In the first NLM render, independent green
phase offsets still produced an obvious checker after confidence AHD.
Green reconciliation reduced the finished 2 px luma amplitude (in units
of fine RMS) from 7.63% to 1.62% on Sony body, 17.60% to 1.23% on Canon,
and 2.40% to 0.41% on the booth. XD3 measures 1.85%, 1.21% and 0.52%.
The ungrained Bayer base still has a measurable phase term relative to
its very small fine RMS. This is not proof that the source of every
phase-shaped residual has gone away.

### Are the broad tints real?

On the Sony body and booth, most of **our** clouds behave like noise,
not stable scene colour. At the 40–160 px band, best-grain has 5.54× and
1.35× XD3's own RMS, but registered colour correlations of only 0.23 and
0.02. Wide colour reduces the ratios to 0.32× and 0.10×. The booth is
not pixel-exact registered and removing that much contrast could also
remove real colour. On Canon, 7.48× drops to 1.52× and correlation rises
from 0.36 to 0.70. The residual follows XD3 much more closely in space,
so do not simply smooth it again without checking the surface.

Those band comparisons remove the crop-wide tint. The Canon mean
red-minus-blue opponent coefficient after exposure matching is 1.29
times median Y after wide colour, versus 0.15 for XD3. That mismatch
does not look like a collection of clouds and is not addressed by the
wide filter. The two pipelines have different shadow rendering and
clipping, so the data does not identify which rendition's global cast
is correct. At the Blue S, the very high raw broad-band agreement
(0.99 after wide colour) is mostly real letter colour and shading.
The affine-residual result and the local inset isolate the smaller
unshared green tint better.

### Crop scores

CSR ratios are relative to XD3. CDF is dark / bright area percent.
Grid is phase-locked Y / opponent colour amplitude as percent of fine
RMS. The final column is signed scene mean shift versus best-grain.
BG is best-grain, frozen is best-grain+ahd-frozen, wide is the selected
NLM with wide chroma and grain is wide plus 3 px grain.

| Crop | Recipe | CSR 8–40 / 20–64 / 40–160 | CDF % | CFS | DAI | Grid % | Mean Δ% |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 786-darkbody | BG | 6.73 / 7.37 / 5.54 | 0.98 / 0.54 | 0.63 | 1.18 | 1.14 / 1.37 | +0.00 |
|  | frozen | 5.79 / 6.46 / 5.02 | 0.51 / 0.30 | 0.60 | 1.11 | 1.14 / 1.35 | -1.33 |
|  | NLM | 2.73 / 3.49 / 3.67 | 0.00 / 0.00 | 1.32 | 2.58 | 31.56 / 58.67 | +3.00 |
|  | NL-Bayes | 15.72 / 7.56 / 4.71 | 0.00 / 0.03 | 1.48 | 1.28 | 6.41 / 12.78 | +1.87 |
|  | wide | 0.04 / 0.12 / 0.32 | 0.00 / 0.00 | 1.32 | 2.58 | 31.56 / 0.22 | +3.00 |
|  | grain | 0.04 / 0.12 / 0.32 | 0.00 / 0.00 | 0.06 | 0.95 | 1.62 / 0.22 | +2.96 |
|  | XD3 | 1.00 / 1.00 / 1.00 | 0.00 / 0.07 | 0.15 | 1.01 | 1.85 / 1.68 | — |
| 786-blueS | BG | 0.22 / 0.08 / 0.03 | 0.00 / 0.00 | 3.58 | 0.38 | 0.50 / 0.29 | +0.00 |
|  | frozen | 0.20 / 0.07 / 0.03 | 0.00 / 0.00 | 3.76 | 0.36 | 0.31 / 0.82 | -0.25 |
|  | NLM | 0.24 / 0.11 / 0.04 | 0.00 / 0.00 | 4.13 | 0.27 | 0.88 / 2.15 | -0.27 |
|  | NL-Bayes | 0.26 / 0.09 / 0.04 | 0.00 / 0.00 | 2.56 | 0.33 | 0.42 / 0.79 | -0.01 |
|  | wide | 0.35 / 0.13 / 0.04 | 0.00 / 0.00 | 4.13 | 0.27 | 0.88 / 0.04 | -0.27 |
|  | grain | 0.35 / 0.13 / 0.04 | 0.00 / 0.00 | 2.25 | 0.33 | 0.40 / 0.04 | -0.27 |
|  | XD3 | 1.00 / 1.00 / 1.00 | 1.20 / 3.77 | 2.71 | 0.38 | 1.04 / 1.25 | — |
| 0790-shadow | BG | 11.36 / 12.46 / 7.48 | 3.23 / 3.11 | 0.49 | 1.17 | 0.82 / 0.88 | +0.00 |
|  | frozen | 10.07 / 11.07 / 6.79 | 2.41 / 2.14 | 0.49 | 1.14 | 0.35 / 0.73 | -1.44 |
|  | NLM | 5.29 / 7.09 / 5.73 | 0.00 / 0.00 | 1.05 | 2.21 | 32.19 / 65.52 | +2.27 |
|  | NL-Bayes | 29.72 / 14.91 / 6.47 | 2.89 / 2.70 | 1.48 | 1.28 | 7.99 / 18.54 | +3.37 |
|  | wide | 0.27 / 0.77 / 1.52 | 0.00 / 0.00 | 1.05 | 2.21 | 32.19 / 0.24 | +2.27 |
|  | grain | 0.27 / 0.77 / 1.52 | 0.00 / 0.00 | 0.07 | 1.05 | 1.23 / 0.24 | +2.25 |
|  | XD3 | 1.00 / 1.00 / 1.00 | 0.02 / 0.02 | 0.14 | 1.04 | 1.21 / 1.56 | — |
| 5293-booth | BG | 1.16 / 1.99 / 1.35 | 1.27 / 0.46 | 0.68 | 1.19 | 0.64 / 0.81 | +0.00 |
|  | frozen | 1.08 / 1.88 / 1.26 | 0.62 / 0.27 | 0.68 | 1.13 | 0.64 / 0.76 | +0.96 |
|  | NLM | 0.53 / 1.09 / 1.04 | 0.00 / 0.00 | 0.98 | 1.93 | 35.40 / 68.62 | +3.69 |
|  | NL-Bayes | 2.89 / 2.42 / 1.27 | 0.15 / 0.17 | 1.59 | 1.38 | 10.29 / 23.63 | +3.12 |
|  | wide | 0.01 / 0.04 / 0.10 | 0.00 / 0.00 | 0.98 | 1.93 | 35.40 / 0.07 | +3.69 |
|  | grain | 0.01 / 0.04 / 0.10 | 0.00 / 0.00 | 0.06 | 1.05 | 0.41 / 0.08 | +3.66 |
|  | XD3 | 1.00 / 1.00 / 1.00 | 0.37 / 0.98 | 0.21 | 1.05 | 0.52 / 0.96 | — |
| 5622-cheek | BG | 0.46 / 0.72 / 0.73 | 5.44 / 6.22 | 2.19 | 1.13 | 0.50 / 0.66 | +0.00 |
|  | frozen | 0.41 / 0.68 / 0.70 | 5.35 / 6.13 | 2.30 | 1.12 | 0.38 / 0.61 | +0.31 |
|  | NLM | 0.44 / 0.62 / 0.66 | 1.97 / 0.96 | 4.29 | 0.84 | 1.13 / 4.07 | +0.83 |
|  | NL-Bayes | 0.99 / 0.86 / 0.80 | 6.91 / 8.25 | 2.12 | 1.16 | 0.25 / 0.88 | +0.33 |
|  | wide | 0.19 / 0.30 / 0.34 | 1.97 / 0.96 | 4.29 | 0.84 | 1.13 / 0.08 | +0.83 |
|  | grain | 0.19 / 0.30 / 0.34 | 2.02 / 1.05 | 1.48 | 0.90 | 0.64 / 0.08 | +0.83 |
|  | XD3 | 1.00 / 1.00 / 1.00 | 7.83 / 9.38 | 1.77 | 0.94 | 0.60 / 0.42 | — |

Astra's 8-bit display score is a separate check. Each cell is broad Lab
RMS, then dark / bright clump area %. It does not always agree with the
linear score. In particular the calibrated grain reintroduces some
display clumps on the Sony body and booth.

| Crop | BG | wide | grain | XD3 |
| --- | ---: | ---: | ---: | ---: |
| 786-darkbody | 4.32, 3.54/0.59 | 0.07, 0.00/0.00 | 0.48, 0.76/0.09 | 0.82, 0.04/0.18 |
| 786-blueS | 1.35, 1.91/1.34 | 1.35, 1.77/1.46 | 1.32, 1.81/1.71 | 1.11, 3.13/2.27 |
| 0790-shadow | 5.46, 2.68/1.15 | 0.78, 0.00/0.00 | 1.90, 0.00/0.00 | 0.94, 0.36/0.04 |
| 5293-booth | 2.62, 2.72/1.03 | 0.22, 0.00/0.00 | 1.40, 1.61/0.68 | 3.62, 0.05/0.53 |
| 5622-cheek | 0.37, 2.68/1.50 | 0.24, 0.99/0.39 | 0.23, 1.59/0.86 | 1.02, 1.98/1.23 |

### Grain calibration and timing

The 3 px amounts below multiply the Step 3 local stock-sigma field.
The calibration solves for the residual RMS plus the synthetic grain RMS,
including their cross term, rather than adding a full target RMS on top.
The last column compares fine Y as percent of the local median after
median-Y matching. The selected grain finishes much lower than XD3 in
CFS on the flat crops, so a linear RMS match does not make the texture
identical. The lifted Sony and booth grain clips at least one display
channel to black in 16.67% and 20.81% of flat pixels, versus 0% and
4.47% in XD3. Canon is already at 55.57% in best-grain, at 55.91% with
the new grain, vs 18.29% in XD3. These are channel clips, not counts of
fully black pixels.

| Crop | Grain amount | Fine Y RMS % of median, wide / grain / XD3 |
| --- | ---: | ---: |
| 786-darkbody | 0.587 | 2.07 / 92.77 / 93.09 |
| 786-blueS | 0.587 | 6.14 / 11.29 / 13.76 |
| 0790-shadow | 0.303 | 3.97 / 75.77 / 75.64 |
| 5293-booth | 0.579 | 1.77 / 49.55 / 48.50 |
| 5622-cheek | 0.579 | 0.97 / 2.84 / 3.90 |

Single crop observations on the MacBook Neo (A18 Pro, 8 GB), one CPU
worker, seconds. Controls time the crop stack after full-frame RAW/AHD
and fitting. Bayer rows include patch matching, green reconciliation
and crop AHD over the padded region. Wide and grain include the NLM time.
No whole-photo speed, tile-seam or delivery claim.

| Machine / crop | BG | frozen | NLM | NL-Bayes | wide | grain |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Neo / 786-darkbody | 1.43 | 1.35 | 7.94 | 13.05 | 8.05 | 8.05 |
| Neo / 786-blueS | 1.56 | 1.53 | 9.66 | 15.57 | 9.79 | 9.79 |
| Neo / 0790-shadow | 1.22 | 1.23 | 7.03 | 11.26 | 7.12 | 7.12 |
| Neo / 5293-booth | 1.70 | 1.64 | 9.81 | 15.95 | 9.95 | 9.95 |
| Neo / 5622-cheek | 1.68 | 1.66 | 9.91 | 15.94 | 10.04 | 10.04 |

Peak render process RSS was 1779 MiB.

## Next test

Keep this noise-floor result fixed as the reference. Try a shadow-only
colour correction that retains the wide pass in near-black flats, but
turns it down across the actual light and colour transitions on the
letter and cheek. Use the same CDF and CSR checks so an apparent edge
gain cannot silently put the clumps back. Diagnose Canon's mean cast
separately on signed sensor flats at more than one exposure before
adding any neutralizer. For grain, test matching display-L* spread and
clipping in addition to fine scene-Y RMS, with a separate native
texture band check to avoid mistaking an overly smooth base for XD3.

## Review files and checks

Open `codebase/output/review/high-iso-denoise/step8-bayer-patch/index.html`.
It links the `786-darkbody`, `0790-shadow`, `786-blueS`, `5293-booth`
and `5622-cheek` sheets, each ending in `-100.png` and `-305.png`.
`metrics.json` holds the full receipt, including the individual clump
densities, Lab texture spread, clipping and mask sizes, and `commit.txt`
records the local commit after validation.

To reproduce from the repository root, run
`codebase/.venv/bin/python prototypes/high-iso-denoise/step8-bayer-patch/run.py`.
It uses the same curated RAWs, local DxO TIFFs and Step 6 handoff
registration as the earlier reviews. `check.py` tests synthetic output
for signed Bayer phase packing, clump suppression, preservation of the
green mean, exact-period detection and zero-Y chroma. All five Step 6
rects, registrations, display lifts, and ten control/XD3 PNGs matched
exactly. The frozen Blue S 305% PNG also matched Step 6b exactly.

The fast suites passed on the MacBook Neo. Node passed 1,911 with one
skip. Python passed 5,514 in the parallel phase and 52 in the serial
phase, with 129 skips and one existing non-strict macOS expected failure
(the interrupted Library scan) that passed. No GPU check covers this
offline path, and no GPU or Electron run was done. Suite logs are under
`codebase/output/step8-fast/`. The review is 38 MiB, and workspace scratch
remained at 30.0 GB against the 100 GB limit.
