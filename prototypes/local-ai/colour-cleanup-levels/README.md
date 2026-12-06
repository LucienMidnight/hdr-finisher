# Can one colour cleanup control match the Affinity example?

Offline CPU prototype. The Affinity-20% look is a **capability benchmark**,
not a proposal to change HDR Finisher's default Denoise settings. The control
should be able to remove visible fine coloured specks *and* broad blotching
from DSC05622 without changing its natural colour, grain or detail.
No editor or source photos changed.

## How to review

Open `00-primary-dsc05622.png` first. Look at Fit, then set the viewer to 100%
for the native crops. Scroll to the last section for the same approximate
framing as the Affinity screenshot. In `00-primary-dsc05622-luminance-off.png`
the app's original luminance Denoise and grain evenness are both disabled in
all four columns. This is the closer comparison with the supplied screenshot.
Next, open `01` through `06` in order. `08-lettering-check.png` is a small
real-colour detail control. `09-round3-primary-comparison.png` shows where
the first, less ambitious approach stopped improving.

## Locked checks before rendering

The same five skin windows, backdrops and detail crops as rounds 2 and 3.
Sony side adds a cheek square picked from the already-published **Current**
Fit image (not from a candidate). The primary case is Steve's ISO 10,000
DSC05622 portrait. It keeps round one's saved SDR grade and adds skin, backdrop,
lash and silhouette windows picked from the already-published Current Fit image.
Coordinates are in `study.py`. Off means the current Clean Grain with no
additional pass. No extra Film Grain.

Screen for any visible loss of real skin colour, coloured light, lashes, hair
or lettering, and for new edge bleed. Any is a veto. As a quantitative
screen, aim for skin mean ΔE2000 < 0.5 and p95 < 1.0 (under a roughly
noticeable SDR colour step). The numbers don't overrule a visible veto.
Natural skin is the priority at Level 1. Report any loss at stronger levels
explicitly, without turning down the top end to pass the screen.
Aim to keep at least 75% of round 3's measured broad variation reduction
on each of the three noisy backdrop patches, so protection cannot pass by
doing nothing. Use the existing 10% repeat timing tolerance and 200 ms
preview target. Peak working set must stay below ~8 GB.

## Why Rung 3 took some colour out of skin, but left specks

Rung 3 subtracts the difference between narrower and wider colour guides.
A soft transition on a face can occupy exactly that range of sizes. The
old filter stopped at steep boundaries, but it could still subtract from
cheeks and from the lit side of the nose without crossing an edge. Rung 3
also relaxed the soft brightness-slope gate. A visible skin change does not
require a leak from the backdrop. We left the sharp-edge stop and the
fine Color Specks pass unchanged, and changed only when the broad colour
correction is allowed. Rung 3 also subtracts only a *band* of colour
variation, so it cannot make the remaining fine chroma follow a clean colour
estimate. Its separate speck detector targets isolated spikes, not the
ordinary fine colour noise between them.

The new test looks for colour changes that point in a consistent direction
across several neighbouring cells, compared with the local residual colour
noise measured after the fine-speck pass. A same-region brightness slope is
supporting evidence, not a requirement. A flat coloured surface isn't a skin
mask and keeps its underlying cast. The pale-wall/dark-green probes showed
that even a backdrop's broad swings can be bigger than the fine residual.
Using amplitude alone would preserve the very mottle we're trying to remove.
The protection eases in gradually and can't tell real colour from every
large, coherent noise cloud. It does not use face detection, a hue range, an
ISO cutoff or the review coordinates.

In the **first trial only**, the strengths extend the round-three ladder's response, not its old gain
knob. If `B2` and `B3` are the protected Round 2 and Rung 3 **corrections**,
the three levels apply `B3`, `B3 + 2/3 (B3 − B2)` and
`B3 + 4/3 (B3 − B2)`. That continues the earlier one-third spacing per rung
to rungs 3, 5 and 7. The output still preserves scene brightness to float
roundoff and doesn't create negative channels from nonnegative input.
Stronger is a different balance across scales. It need not remove more
variation in every photo or always look better.

## The separate chroma-only trial

The second trial doesn't reuse the Rung 3 correction. It estimates the two
colour-difference channels on an eighth-size guide, with barriers at
consistent colour or brightness steps. It smooths each channel over a broad
radius, then uses the more local colour estimate where the evidence for a
substantial, coherent transition is stronger. When bringing the estimate
back to native size, nearby guide cells on the same side of an edge get
more weight. The correction replaces almost all of the leftover fine
chroma variation in eligible areas. It preserves the source's luminance
sample at every pixel, so it doesn't smooth the brightness grain. That
property is for the extra scene-linear pass and doesn't establish that
Affinity and our SDR grade have the same tone curve, exposure or grain.

Levels 1–3 use progressively wider guides and interpolate less toward the
local estimate on ambiguous transitions. The hard edge stops don't change.
The levels are intended as modest, stronger and strongest settings,
inspired by Affinity 20/35/50%, not numerical matches to its controls.
Nothing here assumes how Affinity implemented its slider.

## Primary photo, DSC05622

The dedicated filter changed the part Rung 3 had largely missed. With
Current Clean Grain held fixed, marked backdrop fine Lab chroma RMS fell
from **0.598** to **0.065** at Level 1, down **89%**. The protected Rung 3
trial had only reached **0.565**. Broad RMS went **1.138 → 0.300** at Level 1
and **0.287 / 0.289** at Levels 2 / 3. There was no further broad cleanup worth
the loss of local warmth at Level 3 on that patch.

The first trial did protect real colour at the *same* Rung 3 setting. On
the locked cheek, it moved unblurred SDR ΔE2000 mean / p95 from **1.24 / 2.86**
to **0.66 / 1.99** and broad-only ΔE2000 from **0.99 / 2.08** to
**0.51 / 1.29**. Compare the native skin crops in `07-skin-protection.png`.
Absolute ΔC dropped from **0.76 / 2.17** to **0.39 / 1.33**. On the pale-wall
skin lock the corresponding old-to-protected differences were
**0.73 / 1.75 → 0.57 / 1.52** for ΔE2000 and **0.54 / 1.48 → 0.40 / 1.17**
for absolute ΔC.
The dedicated Level 1 keeps broadly similar protection (**0.57 / 1.31**
broad-only) while doing far more at fine scales. Its unfiltered pixel
ΔE2000 is higher because it also removes the fine chroma. Neither number
alone identifies which colour was real or whether the result matches Affinity.

### Affinity-20% capability check, by eye

Reference settings were Luminance 0%, Luminance Details 50%, Colors 20% and
Colors Contribution 100%, with wavelet NR and noise addition off. The
screenshot uses a darker grade and is a reduced raster of Affinity's 76%
view. The matching sections keep the existing HDR Finisher grade and match
framing and apparent scale, not tone or camera profile. There are **no**
pixel-difference claims against the screenshot.

| Setting | Backdrop versus Affinity 20% | Skin versus Affinity 20% |
| --- | --- | --- |
| Level 1 | **Similar in the matched view.** The conspicuous pink/green clouds and coloured specks no longer stand out in the inspected backdrop. With luminance off, the texture left behind looks mostly neutral. | **Similar naturalness.** The cheek, nose and lip still have distinct colour, and lashes hold. Raw grain is more conspicuous in our brighter rendering. |
| Level 2 | **Similar.** A little more averaged in places, with no convincing visible win over Level 1. | **Slightly worse.** Subtle cheek and nose warmth starts to flatten, especially with luminance off. |
| Level 3 | **Similar, not better.** No useful further gain on the marked patch. | **Worse.** The cheek is flatter and less warm. Do not use this level for this photo to chase the benchmark. |

**Level 1 is the closest visual match on DSC05622.** It is the only level
I would ask Steve to check against his Affinity result. I didn't see a
continuing coloured-speck pattern in the marked primary Level 1 views, but
this is a view-by-eye judgment, not proof that every colour speck is gone.
It misses the planned numerical skin screen, so don't treat it as a
general skin safety pass or a change to Denoise defaults.

In the luminance-off comparison, the large-scale Lab backdrop reading fell
from **1.230** to **0.178** at Level 1. The fine Lab reading only fell from
**2.265** to **1.767**. That statistic can include brightness grain rendered
through a coloured, nonlinear grade. The native crops show a strong grain
pattern still present, with far less pink/green variation. The extra pass
checks that original scene luminance is unchanged at all three settings.

## Backdrop and skin measurements

Backdrop cells are **fine / broad** Lab chroma RMS from the same locked
interior of each source, before PNG rounding. Lower means less colour
variation, which isn't always better if the original patch includes real
colour structure. For 01–06, the Rung 3 values are from the matching
round-three receipts. For 00, Rung 3 was rerendered with the same saved
grade as the dedicated trial.

| Photo | Current | Old Rung 3, unprotected | Level 1 | Level 2 | Level 3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 00 DSC05622 | .598 / 1.138 | .564 / .340 | .065 / .300 | .061 / .287 | .060 / .289 |
| 01 Pale wall | .239 / .693 | .236 / .239 | .019 / .076 | .018 / .066 | .018 / .063 |
| 02 Dark green | .515 / .880 | .489 / .309 | .074 / .256 | .076 / .244 | .076 / .248 |
| 03 Blue light | .176 / .327 | .168 / .113 | .018 / .079 | .019 / .071 | .019 / .062 |
| 04 Rose booth | .204 / .399 | .196 / .140 | .029 / .039 | .030 / .037 | .031 / .039 |
| 05 Warm window | .069 / .165 | .068 / .045 | .003 / .043 | .002 / .039 | .001 / .033 |
| 06 Sony side | .265 / .499 | .264 / .106 | .083 / .141 | .082 / .134 | .083 / .129 |

Level 1 surpassed the old broad reduction on all three of the earlier
noisy backdrops (01, 02, 04) and cut their fine readings by 86–92%. On
06, old Rung 3 still won on the broad reading, but the dedicated control
removed much more fine colour. Level 3 isn't guaranteed to improve both
readings. For example, the marked background on 00, 02 and 04 had a
slightly lower broad reading at Level 2 than at Level 3.

Skin cells are **ΔE2000 mean / p95 · absolute ΔC mean / p95**, measured
against Current on the native, prelocked SDR crops. ΔC here is change in
CIELAB chroma magnitude, without sign. The receipts also include signed
ΔC, hue-only ΔH, and a separate 12 px low-pass screen that discounts the
fine colour noise being removed. These are comparisons with a *noisy*
Current image, not calibrated colour truth.

| Photo | Level 1 | Level 2 | Level 3 |
| --- | --- | --- | --- |
| 00 DSC05622 | 1.36 / 3.74 · .74 / 2.24 | 1.50 / 3.94 · .87 / 2.56 | 1.67 / 4.19 · 1.07 / 3.05 |
| 01 Pale wall | .76 / 1.72 · .58 / 1.48 | .82 / 1.84 · .65 / 1.65 | .89 / 1.99 · .69 / 1.79 |
| 02 Dark green | .89 / 2.56 · .49 / 1.30 | .95 / 2.67 · .56 / 1.46 | 1.03 / 2.77 · .69 / 1.68 |
| 03 Blue light | .48 / 1.32 · .45 / 1.33 | .58 / 1.53 · .59 / 1.73 | .79 / 1.94 · .89 / 2.59 |
| 04 Rose booth | .92 / 2.22 · .77 / 2.00 | 1.01 / 2.39 · .85 / 2.18 | 1.14 / 2.59 · .96 / 2.41 |
| 05 Warm window | .21 / .45 · .31 / .78 | .24 / .52 · .35 / .91 | .29 / .61 · .43 / 1.16 |
| 06 Sony side | .28 / .57 · .39 / .97 | .30 / .61 · .41 / 1.02 | .32 / .65 · .44 / 1.07 |
| 00 DSC05622, luma off | 1.72 / 4.29 · 1.11 / 3.34 | 1.91 / 4.60 · 1.31 / 3.95 | 2.11 / 4.95 · 1.56 / 4.71 |

## Detail check and level choices

| Photo | What I saw at 100% | First setting worth reviewing |
| --- | --- | --- |
| 00 DSC05622 | The face edge and lashes hold. **Level 3 fails the skin-colour check**. Level 2 also starts to flatten warmth, with little added backdrop help. | Level 1 |
| 01 Pale wall | Obvious colour specks and clouds on the wall fall away. The eye and fringe hold. Stronger levels look slightly flatter on skin without a useful wall gain. | Level 1 |
| 02 Dark green | Green backdrop stays green. Loose hair and lashes are still visible. Level 2 is a small extra backdrop cleanup at the cost of slightly more skin flattening. | Level 1, compare Level 2 only if the backdrop still distracts |
| 03 Blue light | The blue-violet light and eye reflections remain. Level 3 flattens the transition on lit skin more than Level 1. The backdrop was already fairly clean. | Off or Level 1 |
| 04 Rose booth | Rose upholstery, face texture, lashes and headband edge remain. Small coloured flecks near the hairline are muted but strands stay visible. Level 3 offers no practical backdrop improvement over Level 1. | Level 1 |
| 05 Warm window | Amber illumination, the blue window and individual strands crossing it remain. Little colour noise to gain from stronger settings. | Off |
| 06 Sony side | Fine backdrop colour settles even where the older version measured better on the broad band. The warm cheek and lash contours remain. | Level 1 |

I did not see a new colour halo on the checked face or hair edges. These
are bounded views, not a claim that no extreme scene could produce a halo.
Both parts of the dark red T* mark remained visible at all settings.
The very dark area around that mark still has colour texture. This is
another reason not to treat the primary-photo result as universal.
Treat the higher settings as test options for harder images, not
demonstrated improvements on every portrait.

In the graded output, the strongest brightness-edge reading stayed above
99.8% of Current on the checked crops except Sony side. On that saved
grade it was about 98% in the lashes, 97% on the cheek, and 93% in the
backdrop check. That's a real difference in the graded proxy, not a
change in the verified scene luminance. I saw no missing lash there at
100%. The red letter's whole-mark chroma-edge reading was about 76% of
Current even though both shapes still read as red. These readings can
count removed colour noise and are not proof that fine real colour is
always untouched.

## Can a slider keep up?

**Use fixed settings for this CPU prototype.** With all four processed
scene-linear image endpoints cached, changing strength and producing the
exact newly graded preview still took **0.79 s at Fit** and **0.53 s at
100%** on this PC, before editor transport and drawing. Interpolating the
cached pixels was cheap. Regrading and packing the preview was the
bottleneck, not the strength math.

All rows are Ryzen 5 7600 Windows CPU measurements on the 42.4 MP rose
booth, 15 warm changes after one warm-up. Numbers are median / p95 in ms.

| View | Blend cached scene pixels only | Exact blend, grade and pack | Crossfade finished preview pixels |
| --- | ---: | ---: | ---: |
| Fit 2560 × 1709 | 7.6 / 9.7 | 785 / 848 | 2.36 / 3.02 |
| Native 2560 × 1440 visible window | 8.0 / 9.9 | 535 / 543 | 1.98 / 2.38 |

Crossfading four already graded images would give a fast **approximate**
drag once ready. On the tested intermediates, sampled ΔE2000 mean / p95
against the exact preview was **0.10 / 0.60** at Fit and **0.11 / 0.64**
at 100%. A native channel sample differed by as much as **20 of 255**.
The pregraded cache took 3.14 s at Fit and 2.18 s at native to build from
the already processed scene endpoints, and needed about 53 / 44 MB of
RGB8 cache, respectively. Those numbers exclude editor caches, transfer
or paint, and the time needed to make the native cleaned endpoints in
the first place. This is a possible preview-only route to investigate,
not evidence for an exact live slider today.

### Full-size CPU processing

Each extra-pass cell is an independent cold cleanup of the same prepared
source, with five CPU workers, tile validity checks, output writes and
flush. The separate Clean Grain column starts after RAW development.
These clocks don't include grading, browsing, drawing or export.

| Windows Ryzen 5 7600 photo | Existing Clean Grain | Extra Level 1 | Extra Level 2 | Extra Level 3 |
| --- | ---: | ---: | ---: | ---: |
| Canon fire, 18.0 MP | 12.66 s | 4.76 s | 4.82 s | 4.74 s |
| Rose booth, 42.4 MP | 30.39 s | 13.75 s | 12.26 s | 11.75 s |

These are individual runs on this PC, not evidence that Level 3 is
inherently faster. The dedicated run peaked at 4.04 GB and the older
protection trial at 4.40 GB. Both stayed below the ~8 GB limit.

## Reproduce or clean up

From the `ai` repository root, use the existing environment.

```powershell
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/colour-cleanup-levels/test_levels.py --native -v
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/colour-cleanup-levels/test_dedicated.py --native -v
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/colour-cleanup-levels/run_dedicated.py --timing
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/colour-cleanup-levels/summarize.py
```

The two test files passed with both native and NumPy/OpenCV paths. The
tests cover a known noise field, an equal-brightness colour edge, constant
chroma with luminance grain, native-window alignment, exact slider
endpoints, and the round-three baseline. The run also checked every native
output tile for finite values, no new negatives and luminance preserved
to float roundoff. All 11 PNGs are colour tagged and verified. No app
suites or GPU tests were run.

Use `run_dedicated.py --photo 00-primary-dsc05622` to repeat only the
primary photo and its luminance-off comparison. The earlier protected
ladder can be reproduced separately with `run_levels.py --photo
00-primary-dsc05622 --photo 01-pale-wall`. It writes to `round3-trial/`
inside the same review directory. The two approaches use round-three CPU
helpers by import. The originals, sidecars, app and earlier prototype
folders remain read-only. Only sheets and numeric receipts are retained
(about 61 MB), and the review directory is disposable after Steve has
judged it. Total project output was 39.7 GB before and 39.8 GB after.

## Steve's decision, 6 December 2026

Level 1 "looks great" on DSC05622 and matches the Affinity reference by eye.
Keep four settings in the app: **Off, Level 1, Level 2 and Level 3**. Level 1
is the default for RAW photos **when Denoise is turned on**; it does not run
while Denoise is off. Levels 2 and 3 stay available for harder photos. This
prototype's dedicated chroma-only pass is the method to build. Recorded in the
[Denoise module PRD](../../../docs/product/modules/denoise.md).
