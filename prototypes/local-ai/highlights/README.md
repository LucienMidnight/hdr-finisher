# Highlight reconstruction from surviving sensor data

December 5, 2026 · offline CPU trial · `feat/experimental-local-ai` at `d84e5ac1`

**Keep signed bypass for sensor-valid highlights and keep app Opposed as the default when one or two colours are clipped.** Don't enable a new automatic method for blown cores. A lower viewing exposure can show values the camera actually recorded. Neither a smoother edge nor a more convincing colour can recover an all-channel centre that the sensor never recorded.

## Run or review it

From the `ai` Git root in PowerShell, use the existing app Python 3.12 environment. No new packages, models, weights, or GPU work are needed.

```powershell
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/highlights/test_highlights.py
.\codebase\.venv\Scripts\python.exe -B -u prototypes/local-ai/highlights/run.py
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/highlights/summarize.py
```

The run reads only the four approved RAWs in `D:\Photos\HDR Test Images`. `--photos` overrides that location. Reports and review JPGs go under `codebase/output/local-ai-review/highlights/`. Use `--photo IMG_0790.CR2` to select just the flame. An isolated **serial re-time** skips all scoring and galleries and does not overwrite the review:

```powershell
.\codebase\.venv\Scripts\python.exe -B -u prototypes/local-ai/highlights/run.py --retime-only --output codebase/output/local-ai-review/highlights/serial-retime
```

Open `flame-native.jpg` and `ferry-sun-native.jpg` first, then compare `ferry-wall-native.jpg` with `neon-native.jpg`. `*-fit.jpg` shows the outcome in the whole scene, `*-mask.jpg` shows the class map and the old seam band, and `*-native.jpg` uses one output pixel per sensor-site position. Select actual size in the viewer. `*-blind-*.jpg` shows unlabelled method pairs, with assignments in `blind-key.json`. No Steve preference was collected. `*-hdr-proxy.jpg` and `*-fit-hdr-proxy.jpg` are PQ headroom previews in SDR JPGs, not proof on an HDR monitor. The numeric file includes HDR ΔE ITP with the same reference and a 1000-nit view. The offline folder can be deleted after review.

## What was fixed first

`cases.json` fixes the source coordinates, evidence rules, exposures, held-back levels, and decision thresholds. `survey.py` provides source-only coordinate maps. No repaired output was used to choose the six photographic boxes or thresholds. The sun and the warm wall reflection are separate in `IMG_3129.CR2`. The other fixed cases are the large flame in `IMG_0790.CR2`, neon and a small pipe lamp in `2025_0730_1331_3.arw`, and a mostly unclipped control in `IMG_0114.CR2`. No dedicated chrome reflection, bright cloud with branches, or bracketed saturated LED was identified in the curated set. The ferry rail reflection is not a substitute for a stationary chrome reference and the neon is not bracketed. No extra photos were acquired.

The classifier starts with the app's four Bayer phases, their individual black and white levels, and signed AHD input. True sensor saturation is at the phase white level. The existing app Opposed safety threshold is lower (98.7% of black-to-white range). Its Bayer clipping support and changed-pixel support drive the existing research mask. A display-white cell can overlap a nearby repair margin even when none of its own sites clips. Colour labels group 8-connected same-class Bayer cells, with four sensor sites per cell. Counts are not counts of semantic objects. An all-channel cell needs both greens clipped. The C overlay includes mixed cells with any surviving phase and separately reports which are near fully measured cells. D requires a compact all-channel component plus nearby, bright and mutually consistent fully measured donors. E is the fallback if any of those tests fails, including small cores with no trustworthy perimeter.

The B challenger estimates only the missing CFA phase, borrowing a ratio from the direction where its measured companion varies least. It abstains when the donor samples disagree and otherwise uses the current Opposed result. C and E call the app's actual Edge CPU routine at the historical 1% Expand and cap its output to the selected class plus a 16-pixel envelope, feathered inside that envelope. D compares a neutral bright core with bounded inward continuation from accepted donors. E compares Edge with a neutral soft roll-off. No guided Laplacian or upstream segmentation was ported. Colour is developed once through the normal camera-to-ACEScg chain. Skipped app stages include lens corrections and other geometric warps, grading, denoise, delivery, and Proof. Gallery orientation is applied after measurement.

For B and C, the same photographed neighbourhood is replayed with a synthetic ceiling at 76% and 88% of each phase's usable span. Scores use only deliberately hidden sites that were measured below the original 98.7% threshold and are within 16 native pixels of a genuinely partially clipped cell. Donors and candidates see the capped data, not the original values. B scores raw phase error, including neighbouring same-phase gradients. C also compares the two methods in the same developed camera channels at the held-back CFA locations. Edge has no CFA output and was not scored as a sensor sample. The held-back run uses fixed crops with 64 px of extra context, so Edge's image-scale operation and Opposed's whole-picture donor statistics are crop-local there. No bracket ground truth or accuracy score was used for D/E.

## What counts as a pass

The November report records RawNIND plus Opposed at 2.14× and 1.95× in the 0/−3 EV high-pass screen, with outside-band ΔE2000 of 3.81 / 14.98 and 1.07 / 3.45 mean/p99. Those are checked against the written report, not freshly re-run with the model. This trial repeats the 32 px protection feather, half-weight crossover, eight-pixel side bands, SDR ΔE2000, and 1 px Gaussian-residual texture calculation on the frozen flame crop, against normal Opposed. The November crop was chosen to stress the AI join and is not claimed to be the same box. The old crossover lies outside most of these localized classical edits. It must be paired with the same calculation around each method's actual footprint, using the two-sided band so exact preservation outside cannot make the screen pass on its own. Opposed's own band is compared with repair off, and challengers are compared with Opposed. Its identity result on the historical band is a control, not independent quality evidence.

Both 0 and −3 EV require ΔE2000 mean **<1**, p99 **<3**, and relative high-pass step **0.8–1.25×**, with bit-for-bit signed scene RGB outside each declared footprint. Empty bands do not count as passes. The held-back scores use normalized camera units and require an improvement over normal Opposed to qualify a replacement. Hue plausibility for lost cores is a visual veto, never an accuracy score.

## Result and decision by class

| Class and candidate | Result against the screen | Decision |
| --- | --- | --- |
| A · Signed bypass, lower view exposure | **Pass.** Across the four frames, 184,140 sensor-valid-class output pixels reached the SDR channel ceiling at 0 EV and zero at −3 EV. The signed data, including negative values, survive the exact −3 EV and inverse check. The rock control shows no visible benefit from repairing the rest of the photo. | **Advance** bypass. Treat display clipping downstream. |
| B · Current CFA Opposed | **Keep as control.** Its actual flame band passed at both exposures. It leaves many red samples on the artificial clip plateau. It helped the tiny Sony lamp, but did worse than leaving the lower cap at the 88% neon holdout, so this is not a clean accuracy result for all partial highlights. | **Keep** as existing default. Do not infer that lost-channel colour is measured. |
| B · Gated channel ratio | **Band pass, holdout mixed.** 6 of 10 measured splits improved over Opposed, 4 regressed. The ratio was admitted on 4,475 of 27,520 naturally clipped B sites across full photos and changed no measured CFA sites relative to Opposed. At −3 EV the largest actual-band p99 was 0.74 in the lamp crop. | **Hold.** A task-specific improvement is worth checking with a real darker frame, not wider automatic use. |
| C · Opposed vs confined app Edge | **Edge fails.** Edge lost all 9 qualified held-back comparisons and failed the real boundary screen on flame, ferry sun, ferry wall, and neon. Opposed is the better baseline, not a universal pass. Its support-band p99 against repair off was 28.51 / 18.38 on the neon at 0 / −3 EV, which includes deliberate colour correction. | **Keep** Opposed as the default comparator. **Drop** automatic confined Edge in this form. Existing manual Edge is unchanged. |
| D · Neutral control | **Near miss.** Seven small D components across the whole corpus, all in the Sony frame. The fixed neon crop covers 500 of their 636 sensor-position pixels. ΔE2000 p99 was 3.13 at −3 EV, just above the 3 limit. It looks cleaner than gradient continuation and does not pretend to reconstruct centre detail. | **Hold** neutral as the control until another compact real fixture qualifies it. |
| D · Bounded gradient | **Fail.** In the same neon crop, the texture step was 4.26× / 3.66×. It creates a cyan patch inside the blue letter. | **Drop** this continuation rule. |
| E · Confined app Edge | **Fail.** It passes on the small unreliable pipe lamp but not on the large flame, sun, and neon. It paints the flame flat orange, rings the sun, and bleeds into the lettering. The worst mean was 6.38 ΔE2000 on the neon at 0 EV. | **Drop** as automatic handling. |
| E · Neutral soft roll-off | **Fail.** It leaves dark grey islands in the sun and flame. Its flame texture step was 2.05× / 2.04×. | **Drop** this roll-off. Leave the existing bright core or allow no additional repair when donors disagree. |

### Flame carry-forward check

Each cell below is ΔE2000 mean / p99, then relative high-pass ratio. The 32 px November-style outer band passed at both exposures for the classical methods on the fixed flame crop (mean/p99 printed as 0.000, high-pass 0.983–1.000). That band was too far outside the confined edits to test their internal seams. These are the results around the **actual** repair footprint.

| Flame repair | 0 EV | −3 EV | Exact outside |
| --- | --- | --- | --- |
| Current Opposed vs repair off | 0.041 / 0.920, 0.942× · **pass** | 0.032 / 0.914, 0.937× · **pass** | Yes |
| B ratio vs Opposed | 0.007 / 0.038, 1.001× · **pass** | 0.008 / 0.050, 1.001× · **pass** | Yes |
| C Edge vs Opposed | 4.617 / 25.943, 1.019× · **fail** | 3.527 / 18.738, 0.983× · **fail** | Yes, confined |
| E Edge vs Opposed | 2.290 / 19.423, 0.954× · **fail** | 1.724 / 13.669, 1.079× · **fail** | Yes, confined |
| E roll-off vs Opposed | 4.430 / 15.081, 2.045× · **fail** | 3.912 / 14.954, 2.036× · **fail** | Yes |

D had no accepted components in this flame, so it was not tested there. **Worst overall was neon.** C Edge reached p99 38.11 / 27.73 at 0 / −3 EV. In the paired 88% holdout its camera-channel RMS error was 0.2992 vs 0.0815 for Opposed. This is a loss in deliberately hidden measured signal, independent of how the unmeasured centre looks. I preferred the Opposed side in the blind neon and flame C comparisons. On the ferry, neither E candidate passed visual review at fit or native size. The rock-control fit and native frames showed no useful broad repair change. The lab did not claim colour or detail accuracy for any lost centre.

Every confined output and the existing Opposed output were bit-exact outside their declared footprints across all native pixels. The *unconfined* app Edge result was not bit-exact outside the combined C/E envelope. For example, 13.81 million flame pixels and 30.22 million Sony pixels differed at the bit level before confinement, including small matrix round-trip differences. These are not counts of visually changed pixels. The result is a reason to enforce a footprint if Edge is tested as a region-specific method. The observed block edges reflect the combination of this method and this class mask. They are not a general verdict on the manual Edge control.

### Held-back lamp, lettering, wall, and flame detail

Numbers are RMS error as fractions of the usable range, lower is better. The two values in a cell are Opposed → challenger. B is compared in original four-phase sensor units, while C compares both methods in the same developed camera units. Those columns should not be compared across classes. The compact-lamp C result at 88% had only 19 sites and is excluded from the count of qualified comparisons. The detailed JSONs retain per-phase and matched neighbouring gradient errors, actual gate counts, and the artificially capped no-repair controls.

| Region | B 76% · ratio | B 88% · ratio | C 76% · Edge | C 88% · Edge |
| --- | ---: | ---: | ---: | ---: |
| Ferry sun | .11649 → .11576 | .06045 → .05970 | .12896 → .18009 | .06326 → .13971 |
| Ferry wall | .12185 → .11354 | .06103 → .06490 | .12476 → .22997 | .06124 → .20499 |
| Flame | .11661 → .11167 | .06092 → .06299 | .12947 → .23358 | .06061 → .19435 |
| Neon | .12429 → .12078 | .08528 → .07482 | .12972 → .30436 | .08153 → .29917 |
| Compact lamp | .04881 → .04943 | .03804 → .04130 | .12828 → .19983 | Too few sites |

### What the classifier found

Each cell is **region count / sensor-position pixel area** at native resolution. Large blown cores dominate the flame, while almost all of the rock photo is ordinary or sensor-valid headroom. With the fixed settings, 7,478 ferry C cells, 43,210 flame C cells, and 14,596 Sony C cells had fully measured donor cells within eight Bayer cells. See the crop and fit overlays for location. Pixels counted as A can exceed the signed scene/WB ceiling without exceeding the calibrated SDR display ceiling. Pixels not in A–E have no selected highlight evidence.

| RAW | A display/WB only | B one colour | C mixed | D supported core | E large or unsupported |
| --- | ---: | ---: | ---: | ---: | ---: |
| `IMG_3129.CR2` | 367 / 188,632 | 530 / 23,276 | 127 / 42,864 | 0 / 0 | 24 / 5,008 |
| `IMG_0790.CR2` | 226 / 122,488 | 1,134 / 37,132 | 120 / 260,532 | 0 / 0 | 84 / 249,232 |
| `2025_0730_1331_3.arw` | 741 / 24,152 | 532 / 31,060 | 318 / 78,432 | 7 / 636 | 122 / 72,988 |
| `IMG_0114.CR2` | 541 / 70,520 | 8 / 108 | 0 / 0 | 0 / 0 | 0 / 0 |

### CPU timings

Ryzen 5 7600 Windows PC, one lab worker and one OpenCV thread, **measured under concurrent load, indicative only**. Total includes tool scoring and gallery output, not editor wait. The classifier column excludes normalization and fetching the existing support. Opposed CFA excludes the roughly 3–7 additional seconds of signed development. The Edge stage is full-frame before the local cap. The process peak for all photos was 3.72 GiB. No minimum-Mac or whole-app memory claim.

| RAW | Classifier | Opposed CFA | Full Edge stage | Total lab |
| --- | ---: | ---: | ---: | ---: |
| Ferry | 2.34 s | 0.57 s | 9.47 s | 67.90 s |
| Flame | 2.54 s | 0.53 s | 5.42 s | 42.23 s |
| Sony neon | 5.37 s | 0.67 s | 11.13 s | 83.78 s |
| Rock control | 2.05 s | 0.29 s | Not applicable | 24.81 s |

## Open risks, verification, and licences

- Next photographic evidence should be a registered darker saturated LED and a separate, compact specular on a consistent perimeter. The small neutral-core control is a visual choice, not evidence of correct radiance. The lower-ceiling simulation covers the existing cameras and local signal, not real lower-exposure noise or other CFA layouts. Connected mask labels and rules were not changed after results.
- Guided Laplacian and RawTherapee/segmentation controls were not run. The same-source classical tests already show enough reason to stop a wide automatic Edge or gradient trial. No true HDR-monitor, GPU, geometry, app integration, end-to-end delivery, or Steve preference check was performed. November RawNIND results were checked in the report, not replayed. Its model was not loaded or downloaded.
- Five standalone tests passed, including both green phases, independent per-phase white/black levels, actual donor gating, no outside pixel drift, empty-band handling, and a held-back error check. The app source, RAW originals, and repo history were not changed. No Node, full Python, Electron, or GPU suite was run. Shared documentation/performance tables remain for the parent to update if useful.
- This prototype stays under the project's GPL-3.0. App Opposed calls the existing attributed darktable adaptation, whose upstream grant is GPL-3.0-or-later. `THIRD_PARTY_NOTICES.md` already records that. No upstream implementation was added or copied and there are no new dependencies or model/weight licences to clear.
