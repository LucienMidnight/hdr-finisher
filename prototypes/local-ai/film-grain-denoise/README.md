# Clean Grain or clean first, then add Film Grain?

Offline CPU photograph trial. No app files or deployment changed. The five finishes use the actual RAW, Clean Grain and Film Look code. Only the old RawNIND **failure control** needs any model.

## What Steve should open

Open the numbered examples in `codebase/output/local-ai-review/film-grain-denoise/blind/` **before** the labelled sheets. Each file has a left and a right version of the same picture and its same-exposure native crops. View the crops at 100%. Use the SDR sheets first. The HDR sheets are the HDR grade shown through the app's SDR display fallback.

For each of the Canon fire, Sony side portrait and Olympus sky, choose A, B or tie for each of the three pairs. Flag any loss of readable detail, change in lit skin, removed scene colour or join in the flame regardless of preference. The same finish must beat current Clean Grain on at least two of the three primary photos, with no veto. Only then open `blind-key.json`. An assessor or a metric cannot supply Steve's preference.

- `01-canon-flame-bands.jpg` is the seam check, with the reconstructed flame, old RawNIND failure, four non-neural options and the shared protection outline.
- `00-neutrals.jpg` is the known-neutral target, including a labelled +2 EV diagnostic. The neutral target is not the uncalibrated gray Sony backdrop.
- The five-column labelled sheets show each full picture at Fit and named native crops at 100%. The red lettering, lashes, lit skin, real orange light and wall are safeguards, not training targets.
- `05b-lettering-whole-mark.jpg` is a supplemental visual check. The original locked 100% rectangle shows only part of the red mark, so a wider crop was chosen from the development-only Fit after noticing this in review. It does not replace the original crop or change scoring, thresholds or blind order.

## Method and limits

`cases.json` pins the regions, trial controls, settings, seed rule, blind order and gates. Arms A–E are development only, current Clean Grain, current Clean Grain plus colour cleanup, current Clean Grain plus Film Grain, and targeted cleanup plus Film Grain. Current means the shipping enabled Clean Grain defaults. Targeted means the unmodified December Color Specks and Background Mottling endpoints at full strength on the prepared Clean Grain result. No bright/dark-speck pass, luminance smoothing or frame-wide colour correction was added. The target uses the same 768-pixel fit grid and the December halo. Every filtered core checked finite RGB, no new negative channels and no change of scene brightness beyond float round-off.

Grain uses the source-derived seed and 25% developed 35 mm colour negative with zero added chroma. The staged crops come out of a full-frame grade. The bounded renders also use full-picture grain coordinates with no crop-local reseeding. The trace checks one call for each D or E view and none in A–C. A separate check renders a native patch whole and as four tiles in the same full-picture coordinates. Where the staged route uses a saved stock, the check compares the developed density delta ahead of stock rendering. It does not compare independent GPU tiles or claim delivery parity.

When the metadata-only sidecar is present, the saved HDR and SDR grades are reused while the offline harness substitutes the same shared Denoise comparison settings. The Canon gallery uses a fixed 0 EV research grade and lens off so the November native mask stays registered. Olympus has no matching saved grade on this PC. It and the extra real-light/wall controls use an unedited research grade. No source or sidecar is written. Each rendered HDR lane uses the actual float HDR grade, then the app's SDR fallback for JPG review. This is not true-HDR monitor, export, Proof or GPU sign-off.

The first original-size Sony HDR render spent 185.15 s in current-plus-Grain and 167.02 s in targeted-plus-Grain, including the stock work consuming the developed density, on the Windows PC, Ryzen 5 7600 CPU, **measured under concurrent load, indicative only**. To keep the photographic comparison practical, the Canon flame gate remains original-size staged HDR, and `--bounded-review` uses the app's CPU Grade at Fit and in guarded native windows. The early Denoise and targeted cleanup still run at native resolution for the complete frame. The Fit pictures grade a reduced cleaned source, and their highlight anchors are reused for each rendition's native crop. These are preview comparisons, not proofs of identity with a full delivery render. The new route did not change a region, blind order, seed, setting or threshold.

The known neutral is a synthetic dark gray patch with registered clean truth. Its noisy equivalents use the existing Sony Bayer shot/read fit and signed AHD at two simulated ISOs. These are held-out noise draws, **not** held-out photographs with matching real low-ISO brackets. No approved registered photographic noise/low-ISO pair or physical gray card was available on this PC. The two Sony backdrops are only photographic noise screens, not known neutrals. There is no cast correction to judge on a real calibrated target. An orange lighthouse point light and a second photo's wall are real-colour controls. The residual chart cast is recorded without an automatic WB change.

The historical flame test uses a 32 px feather and the original Opposed blend as the failure control. The original comparison uses the outside half of an eight-pixel boundary strip. The metric is mean/p99 ΔE2000 against normal Opposed and an inside/outside high-pass ratio normalized to the matching normal. Report both 0 and −3 EV, on the historical worst join and the clipped-core crop. Clean arms are compared against contemporary unfiltered Opposed on the same registered mask. RawNIND is compared against its matching November-style Opposed reconstruction. The numbers screen for a texture mismatch, not the correctness of the unknowable clipped core.

## Results

| Gate | Current Clean Grain (B) | Targeted cleanup (C) |
| --- | --- | --- |
| Known-neutral residual ≤30% of noisy, ISO 6400 / 25,600 | **Pass**, 7.44% / 8.70% | **Pass**, 5.16% / 7.73% |
| Neutral colour mean/p99 no worse than current, ISO 6400 / 25,600 | Reference, 0.98/2.16 and 2.59/7.77 | **Pass**, 0.74/1.73 and 2.34/7.09 |

On the synthetic ISO 25,600 patch, both cleaners still leave a small green blotch visible when the crop is lifted two stops. Targeted cleanup helps most in the ISO 6400 case. Both already pass the original colour-noise gate. Values are from the fixed patch and do not imply the same score on every surface.

In the full-size Sony side-portrait HDR comparison, the change from noisy to current Clean Grain was obvious in the gray backdrop and around the eye. Targeted cleanup was a much smaller change. I did not see lost lashes or a new skin hue from the extra colour pass. The Sony close portrait still shows some red-green patchiness in the dark SDR backdrop even after the extra pass. The red T* mark was still readable in every cleaned finish, with no obvious loss from C or E relative to B in the supplemental 100% crop.

The Olympus dusk sky retained its blue-violet colour. The extra pass left about 62% of the broad chroma remaining after current Clean Grain in the fixed sky-mottle crop. It softened some patchiness at 100%, but did not make as large a difference as switching on current Clean Grain. The lighthouse kept its orange point light and blue dusk. The warm concrete wall stayed warm and the red-green leaf edges retained their colour. These are visual checks, not Steve's blind votes.

The original RawNIND failure replay matched the November numbers. The historical join at native origin (392, 1248) measured **3.81 / 14.98 / 2.14× at 0 EV** and **1.07 / 3.45 / 1.95× at −3 EV** (mean / p99 ΔE2000 / high-pass ratio). The separate clipped-core origin (2938, 1538) failed too, at 2.98 / 8.28 / 2.08× and 1.47 / 3.55 / 1.96×. Drop this combination. A smoothly feathered blend still changes texture too much. Control replay on the Windows PC, Ryzen 5 7600 CPU and ONNX Runtime 1.32.0, took 51.73 s and peaked at 1.05 GB process working set, **measured under concurrent load, indicative only**.

### Canon flame

Every non-neural arm passed the texture-jump screen (0.8–1.25×) and failed the absolute colour screen (mean <1, p99 <3) against unfiltered Opposed. The failure begins with current Clean Grain and is almost unchanged with the extra pass or with Grain. I did not see RawNIND's join in any non-neural arm at either exposure. The red-orange fire light stayed on the skin, and the extra colour pass did not visibly merge more skirt strands than the current cleaner. That does not override the colour failure or establish accuracy inside the clipped core.

| Arm | Historical join, 0 EV | Historical join, −3 EV | Clipped core, 0 EV | Clipped core, −3 EV |
| --- | --- | --- | --- | --- |
| B · Current | 4.43 / 18.38 / 1.11× | 1.26 / 4.07 / 1.13× | 2.18 / 8.49 / 1.02× | 1.06 / 3.79 / 1.03× |
| C · Targeted | 4.43 / 18.34 / 1.11× | 1.26 / 4.06 / 1.13× | 2.18 / 8.49 / 1.02× | 1.06 / 3.79 / 1.03× |
| D · Current + Grain | 4.43 / 18.42 / 1.11× | 1.26 / 4.08 / 1.13× | 2.19 / 8.51 / 1.02× | 1.07 / 3.83 / 1.03× |
| E · Targeted + Grain | 4.43 / 18.39 / 1.11× | 1.26 / 4.08 / 1.14× | 2.19 / 8.51 / 1.02× | 1.07 / 3.82 / 1.03× |

Cells are mean / p99 ΔE2000 / relative high-pass step. The worst absolute colour result was D at the historical join at 0 EV. B was already 4.43 mean and 18.38 p99 there. This failure does not tell us how much of the colour difference is simply intended denoising in dark near-flame pixels. The catches that explicitly test a spatial texture jump tell a different story. See the existing high-pass and adjacent-jump diagnostics in the receipt. The gate was not changed to pass.

On this 18 MP Canon at original size, the extra cleanup took **93.04 s** and E's developed Grain took **47.93 s**, for **140.97 s** added on the same fixed grade. This is the sum of the two added steps, not a click-to-screen time. Process peak working set was 2.02 GB. Machine was Windows PC, Ryzen 5 7600 CPU, **measured under concurrent load, indicative only**. D and E had the same seed, one pass each, and exactly zero native split-test difference.

### Recommendation

| Arm | Decision | Reason |
| --- | --- | --- |
| A · Noisy | Keep as control only | The starting picture repeatedly shows real colour noise. |
| B · Current | Keep as the reference | Clears the neutral-target gate and does most of the visible work. Fails the strict Canon colour-band gate, so keeping it is not approval of an untested new finish. |
| C · Targeted | Hold | Further neutral and sky improvement, but mostly subtle in the grade, costly on CPU and did not clear the Canon colour gate. |
| D · Current + Grain | Hold | No repeated tile or texture join found on the Canon check. The colour gate still fails and blind preference is not yet known. |
| E · Targeted + Grain | Hold | Same seed and continuity as D. Neither the extra stage cost nor a preferred appearance is justified yet. |
| RawNIND blend | Drop | Reproduces the rejected texture seam at both exposures. |

The working non-neural cleanup is strong enough on the neutral target to stop before adding a neural dependency to this finish. No option gets promoted while the flame colour gate and Steve's preference remain open. Four small offline tests passed. No Node, full Python, Electron or GPU suite was run.

Verified output for all seven photos in both renditions, with 36 JPG sheets including 18 blind comparisons. Every native grain split probe came back exactly equal in its tested patch. No render scratch remains. The retained review is about 30 MB and can be removed after sign-off. Total shared scratch at the end was 39.6 GB against the 100 GB limit.

## Run on Windows from the repository root

```powershell
# A–E need only the Python 3.12 app environment.
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-denoise/test_experiment.py -v
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-denoise/chart.py

# Optional control-only replay. This is a separate model pack, not an app dependency.
$pack = 'codebase/output/local-ai-models/film-grain-denoise'
New-Item -ItemType Directory -Force -Path $pack | Out-Null
curl.exe -fLsS 'https://github.com/darktable-org/darktable-ai/releases/download/release-5.6.0/rawdenoise-nind.dtmodel' -o "$pack/rawdenoise-nind.dtmodel"
.\codebase\.venv\Scripts\python.exe -m venv prototypes/local-ai/film-grain-denoise/.venv
.\prototypes\local-ai\film-grain-denoise\.venv\Scripts\python.exe -m pip install -r prototypes/local-ai/film-grain-denoise/requirements.txt
.\prototypes\local-ai\film-grain-denoise\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-denoise/control.py

# Run after the control so Canon records the same frozen flame mask.
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-denoise/run_experiment.py --photo IMG_0790.CR2 --lane hdr

# Review all photos at Fit and 100% with the bounded CPU renderer.
# For Canon SDR alone use --photo IMG_0790.CR2 --lane sdr --bounded-review.
# To keep the staged Canon HDR evidence, select the other names explicitly.
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-denoise/run_experiment.py --bounded-review --cleanup-workers 2 --photo P7310446.ORF --photo P7310465.ORF --photo PA310516.ORF --photo DSC00786.ARW --photo DSC05622.ARW --photo _DSC7970.ARW
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-denoise/lettering_detail.py

# Re-time one candidate serially later, after the other agent runs have stopped.
# The per-photo JSON lists added cleanup + actual grain seconds in incremental_seconds.
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-denoise/run_experiment.py --photo IMG_0790.CR2 --lane hdr --output codebase/output/local-ai-review/film-grain-denoise/serial-timing
```

Control download release is darktable-ai `release-5.6.0`. Archive SHA-256 `d71b5f1e727c85a359e6f74dca9e2016c9d8fc3e2f7ac3e9b347d80ceca969af`. The Bayer member has 31,056,425 bytes and 7,760,748 FP32 parameters counted as graph initializer scalars. Its SHA-256 is `da27509dab6a2915da67e988acd86cf71f9d5bbc8d1aa0ed32933578a887b901`. The accompanying Linear graph was checked in the archive only, not extracted or run. It has 31,053,823 bytes and 7,760,163 FP32 initializer scalars, SHA-256 `df957efadcc152c007d5d3b0917bdff9e41c0d4a0efe56584ef30b36393cd181`. The driver verifies the archive and validates the Bayer member on every replay. The author licenses the **code** as [GPL-3.0](https://github.com/trougnouf/rawnind_jddc/blob/e80fb7b14dc440bba38c01f312fd3cc02deb566c/LICENSE), and separately offers the **weights** under [GPL-3.0 or CC BY 4.0](https://github.com/trougnouf/rawnind_jddc/blob/e80fb7b14dc440bba38c01f312fd3cc02deb566c/README.md#pre-trained-models). The [conversion card](https://github.com/darktable-org/darktable-ai/blob/76513a1e379b4265007bae768825b9a581944ff8/models/rawdenoise-nind/README.md) identifies the graph and inputs. No training data, model, runtime, or full-size derivative is committed.

Keep the review JPGs and numeric receipts until Steve is done. The output folder and the optional failure-control pack can then be deleted. The app needs neither.

## Independent CPU review, 5 December 2026

The neutral chart originally called the low-level wavelet default (`standard`) while its table labelled that arm as current Clean Grain. The corrected `chart.py` reads the app's authored Clean Grain controls and records them. The table above and `00-neutrals.jpg/json` now use the corrected run. Both methods still pass on both synthetic noise draws.

The frozen 4.43 mean / 18.42 p99 comparison with unfiltered Opposed is reproducible as a colour-change screen. It cannot identify a seam caused by a finish applied on both sides of the historical RawNIND boundary. Run `review_flame.py` with the app Python for the additional paired diagnostic. It switches sensor repair on/off, holds the noise estimate and finish constant, and measures both sides on the original two crops at 0 and −3 EV. All four finishes have outside-band mean ≤0.009 and p99 ≤0.034 at the historical boundary. On the actual repair footprint, outside p99 stays below 0.37, but the clipped-core texture ratio at 0 EV is 0.716–0.727, including 0.723 without a finish. The historical test gives no reason to blame these four finishes for a new join. The actual core still needs inspection. This bounded diagnostic uses signed AHD development, a common noise fit, global grain coordinates and no RAW pixel-cleanup stage. It is additional evidence with the original gates intact. See `review-flame.json`.

The 140.97 s is a sum of two offline CPU stage timers, 93.04 s for trial cleanup with overlapping tiles and invariant scans and 47.93 s for one 18 MP grain call. The timer excludes the split probe, galleries and the other arms. The mixed HDR/SDR receipt now identifies the route per rendition. Editor wait remains unmeasured. Keep current Clean Grain and hold the one-click finish for blind preference and whole-action timing.

## Steve's blind verdict, 5 December 2026

Steve judged the third SDR pair for each primary photo before the key was opened. All three pairs compare current Clean Grain (B) with targeted cleanup plus Film Grain (E). Canon fire: no visible difference, tie. Olympus sky: no visible difference, tie. Sony side portrait: E looked much cleaner in the noise. That is one preference out of three against the required two, with no detail or colour veto, so the one-click finish stays on hold. The Sony result suggests the extra colour cleanup is visible on portrait backdrops; a next round should test more noisy portraits before dropping it. Pairs 1 and 2 were not judged.
