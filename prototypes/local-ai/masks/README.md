# Local mask trial

**Decision.** Keep SAM 2.1 Tiny as the candidate for a *click-to-select* follow-up. It was the only option to clear the object accuracy bar, but it missed the correction speed bar and often missed thin edges. Do not make the border patch the default. EfficientSAM is substantially quicker on follow-up clicks, but it picked up another zebra after correction and repeated B3's reflected-water failure. Neither button is being added to the app here.

## Open these first

All review files are in `codebase/output/local-ai-review/masks/` relative to the Git root. Orange means selected.

- `drone-b3-first-look.jpg` is the quick comparison. `drone-b3-native.jpg` has the exact B3 source crop, overlays and both exposure changes for every method.
- `object-zebra-fit.jpg` shows the wrong zebra joining the selection. `object-zebra-legs-native.jpg` shows what happens to legs in the right zebra.
- `object-glass-clear-straw-native.jpg` shows why a high object score is not enough. The clear straw is almost absent in the best-scoring model overall.
- `sky-branches-native.jpg` and `sky-fog-reflection-native.jpg` stress detached holes, haze and water. The `subject-*-fit.jpg` and `subject-*-native.jpg` sheets include the no-click comparisons.
- `blind-horizon-left.jpg`, `blind-bridge.jpg` and `blind-right-hill.jpg` are unlabelled A/B exposure pairs at 100%. Open `blind-key.json` after choosing. No Steve preference was collected.

## Run on Windows

From the `ai` repository root with Python 3.12. The existing lab stays read-only. The model files are not tracked.

```powershell
py -3.12 -m venv prototypes/local-ai/masks/.venv
$py = '.\prototypes\local-ai\masks\.venv\Scripts\python.exe'
& $py -m pip install -r prototypes/local-ai/masks/requirements.txt
& $py prototypes/local-ai/prepare_models.py codebase/output/local-ai-models
& $py prototypes/local-ai/masks/prepare.py
& $py prototypes/local-ai/masks/test_masks.py -v
foreach ($lane in 'drone','object','subject','sky') { & $py -u prototypes/local-ai/masks/trial.py $lane }
```

The default photo location is `D:\Photos\HDR Test Images`. Override it with `--photos <folder>`. The input is always read-only. Use `--output <folder>` to keep separate receipts and galleries. `sources.py contact drone` recreates the source-only annotation views. Set `MASK_CHECK_GRAPHS=1` for the optional same-photo graph checks. `MASK_CPU_THREADS` defaults to two (the existing SkyWater-Seg and SAM parity adapters retain their four-thread setting). When other jobs are idle, this retimes SAM on all four clicked objects without overwriting the comparison:

```powershell
$env:MASK_CPU_THREADS='2'; & $py -u prototypes/local-ai/masks/trial.py object --method sam-tiny --no-gallery --output codebase/output/local-ai-review/masks/serial
```

Each lane writes its own `*-results.json` with the case SHA, input fingerprints, each measured stage and the sampled peak working set. Full SDR and mask arrays are not kept. The review folder can be deleted after looking at it. The report does not require the generated JPEGs to stay in Git.

Six focused checks passed, including the opt-in graph check. The split and monolithic Ti masks were bitwise identical on the drone replay, and the stateful SAM wrapper matched the existing lab's output pixel-for-pixel. The synthetic overlap test was exact across 63- and 512-pixel tile sizes. The separate full-image formula stayed inside B3's uint16 mean/p99.9 tolerances. No app suites or GPU checks were run. The mask receipts and gallery total 19.1 MB and the added model files 310.4 MB. The shared scratch audit was 37.8 GB before and 41.1 GB after, below the 100 GB limit while other experiments were also writing.

## What counted

The Windows PC is a Ryzen 5 7600 with 63 GiB RAM. All timings are **measured under concurrent load, indicative only**. First final includes the model encoder, proposal and source-sized refinement with preloaded sessions and a prepared SDR image. Later times list both the immediate proxy proposal and the final native result. RAW develop, app transport, on-screen drawing and user time are separate, and this is not a measured editor wait. E.g. RawPy's SDR decode/proxy was 2.97–3.42 s for the four objects in this run; it must be reused at the time of the click to make the bench numbers relevant.

`drone.json` and `cases.json` fix regions, intent, prompts, and thresholds before viewing the new candidates. The drone reference labels the full 8,000 × 600-pixel horizontal band at native sampling, all four 128-pixel border strips, and the original B3 crop. The native skyline uses source-only edge alignment around the drawn trace. The water denominator uses a conservative shoreline and near-foreground trace with a 12-pixel margin from ambiguous land/water transitions. Sky and non-sky are labelled throughout the band, but individual bridge piers, haze and specular water at the shore are not pixel-accurate water annotations. Border labels are sky vs non-sky. They do not imply water labels outside the horizontal band.

The four object choices came from the curated originals, developed with oriented RawPy AHD and camera white balance to sRGB. The nearest zebra is visually distinguishable from the herd, the window against the boy gives hair and lashes a bright surround, the Lakeland tree above a stone roof gives many true holes, and the backlit drink has a clear straw, a dark straw and bright reflections. The object outlines were traced on indexed SDR and rasterized at the native image size, measured as approximate hard silhouettes. The object thin-boundary band covers two proxy pixels on either side of that outline on the native grid. The tree interior adds an independent luma test near the branches. None of these labels is a measured optical-alpha matte. All object methods see the same pre-fixed one-positive/one-negative/one-positive sequence. The classical comparator gets a hand-fixed box **as well**, so its comparison is favorable to it. SAM's existing internal correction seeds are not additional user prompts.

The subject screen is a one-action intent check, not dense IoU. It uses five target and five distractor patches fixed from the originals. To pass a photo, at least four targets must be covered and at most one distractor may be covered; a patch is covered at 50%. The ordinary patch radius is 1.2% of the shorter proxy edge, smaller for the lighthouse and stamen. The person-box route automatically uses the most confident COCO person box at score ≥0.30 or abstains. The other GrabCut route uses a fixed center prior, without manually marked hints. It is not a substitute for a skilled brush user.

For each method a binary proxy proposal (soft alpha for BiRefNet) is sampled globally, then a 512-pixel core with a 16-pixel halo per side gets an 8-pixel grayscale guided filter (epsilon .003). Coverage is stored as uint16, scored at 50%. The overlap covers both box-filter passes. Exposures use sRGB-to-linear conversion, a 2^±(2 × coverage) scale, SDR clipping and conversion back to sRGB. The crop is shown 1:1; fit-size overlays are separate. Visual halo preference is distinct from thresholded overlap.

## Clicked object

Values are final IoU after three user prompts. The median gate is ≥0.85.

| Candidate | Zebra | Backlit boy | Tree | Glass | Median |
| --- | ---: | ---: | ---: | ---: | ---: |
| SAM 2.1 Tiny | 0.825 | 0.974 | 0.859 | 0.936 | **0.898** |
| EfficientSAM-Ti split | 0.492 | 0.653 | 0.570 | 0.936 | 0.612 |
| GrabCut with a box | 0.745 | 0.848 | 0.704 | 0.478 | 0.724 |

| Candidate | First final, target ≤3 s | Next proxy, target ≤200 ms | Next final |
| --- | ---: | ---: | ---: |
| SAM 2.1 Tiny | 2.23–2.94 s | 196–314 ms | 261–707 ms |
| EfficientSAM-Ti split | 1.88–2.56 s | 37–52 ms | 163–702 ms |
| GrabCut with a box | 0.71–4.71 s | 682–3,818 ms | 739–4,334 ms |

Measured under concurrent load, indicative only, Ryzen 5 7600 Windows. SAM clears the quality and first-mask component screens, but **no method cleared all three object gates**. EfficientSAM's fixed correction made the right zebra plus the leading herd zebra light up. Its oracle-picking best of the three steps case by case (not a product workflow) still had median IoU 0.844. On the tree every method filled obvious sky holes in the crown, including the roughly 35% of that 1:1 crop that was outside the label. SAM recovered 83.4% of labelled zebra-leg pixels and only 0.87% of the clear straw crop. EfficientSAM recovered 69.3% of that straw. For the tested portrait hair crop SAM retained ~52% of the labelled hair despite 0.974 whole-object IoU. These are good reasons to keep a brush subtract/restore path.

Lab lossless mask save and two independent PNG reads matched the full uint16 hash for the zebra for all three methods. App reopen, Proof, HDR export, cross-provider parity, cancellation and minimum-Mac timing were not tested. Peak working set in the four-photo object process (all three sessions kept resident) was 3.57 GB.

## Sky and exact historical crop

The curated JPEG and the old `DJI_0071.JPG` hash to `53fa914c…c884`. The source panel in the historical `b3-edge-crop.png` matches all 480 × 240 source pixels exactly at x=3760–4239 and y=1680–1919. The full photograph was inferred at 1024 × 768 and then cropped after refinement at source size, not inferred out of context. Both Ti graphs used the historical clicks (512,45 positive and 512,350 negative), same monolithic weights and sRGB [0,1]. B3 saved 0.8196 predicted overlap. This replay measured 0.8202 with the lab proxy builder. The old proxy resampling and exact pre-quantized B3 alpha are not available, so this is an exact photograph, coordinates and checkpoint replay, not a claim of bitwise parity with the historical mask.

| Candidate | Band IoU bilinear → guided | Labelled band water included | B3 crop water included | B3 crop non-sky/non-water included |
| --- | ---: | ---: | ---: | ---: |
| Original Ti and split Ti (same mask) | 0.482 → 0.482 | 94.45% | **100%** | 80.63% |
| SAM 2.1 Tiny | 0.972 → **0.976** | 0% | 0% | 0.38% |
| SkyWater-Seg | 0.939 → **0.940** | 0% | 0% | 10.97% |
| Horizon/gradient | 0.892 → 0.893 | 0% | 0% | 0% |
| Hue/luma | 0.362 → 0.361 | **99.91%** | **100%** | 100% |
| Box-seeded GrabCut | 0.378 → 0.379 | 88.11% | **100%** | 100% |

The last column includes unlabelled shoreline margin, so it is *not* a separately measured pure land percentage. The native photographs plainly show land affected as well as water with Ti. Guided filtering sharpens or softens an edge, but does not move an entire lake out of the wrong selection. The straight horizon misses a large strip of real sky in the crop, even though its spill number is zero. At ±2 EV SkyWater-Seg produces a visible band at the wooded ridge, headland and bridge. SAM looks tighter, although the left edge and some narrow sections still show a visible seam.

SAM's maximum contiguous missing sky rays from the top/left/right/bottom border were **19/94/13/0 px**, p95 among affected rays 8/8/8/0 px. A color-continuous continuation to the nearest confident selection cut the longest top and right gaps to zero and reduced missed border-strip sky from 72,912 to 1,752 pixels (counting corner strips independently). The worst left-side 94-pixel gap on 13 rays remained, and the patched rows in the lower left look stepped at −2 EV. No new labelled foreground pixels were added in the SAM border strips, but that does not make the patch visually safe. SkyWater-Seg had no missing sky in the four strips and instead selected 3,362 non-sky pixels on the side strips. Do not enable blind border extension for automatic Sky.

Drone timing on Windows Ryzen 5 7600, **measured under concurrent load, indicative only**. Ti split first final 2.11 s/next proposal 46 ms, monolithic 3.55 s/1,836 ms, SAM 2.69 s/230 ms. SkyWater-Seg 782 ms includes the existing lab's fresh session, then native refinement 185 ms. The drone process peak working set was 1.53 GB.

### Sky holdouts

| Automatic candidate | Worst labelled-water spill, all three tested scenes (≤1%) | No-sky coverage, tissue / ornate room (≤1% on each) | Native exposure check |
| --- | ---: | ---: | --- |
| SkyWater-Seg | **0%** | **0% / 0%** | **Fail.** Halo on the drone ridge and missed holes in the Lakeland canopy. |
| Horizon/gradient | 0% | 13.57% / 26.46% | **Fail.** Flat cut ran through shoreline/water and selected the entire labelled branch region. |
| Hue/luma | 99.91% (drone) | 2.09% / 0.48% | **Fail.** Almost the entire labelled drone-water band followed the edit. |

The fog reflection and Lakeland water scores refer to pre-fixed conservative regions, not a full manual water segmentation. All three methods retained all of the clear open-sky patch in the fog frame; a zero in the water column does not capture the horizon baseline's visually obvious spill into shallow water outside those labels. At 100% in the Lakeland branch region, SkyWater-Seg found only **54.57%** of high-luma sky-hole pixels while including **4.75%** of the dark branch proxy pixels. Hue/luma found 63.63% of the holes and 0.11% of the dark branch pixels, but the drone's blue water makes it unusable as an automatic rule. These brightness-defined branch pixels are a visibility diagnostic, not an optical alpha reference. Do not tune the thresholds on this same canopy.

SkyWater-Seg on the holdouts took 654–850 ms including the lab's session start and 11–313 ms for guided refinement, measured on the Ryzen 5 7600 Windows PC under concurrent load, indicative only. Peak working set was 0.96 GB. A larger and more varied, withheld photo set is needed before counting accuracy as established.

## Automatic Subject

BiRefNet Lite found **10/10** intended subjects on the pre-fixed patch screen (gate ≥9/10), with all target patches found. The same screen permits one distractor. **It is not a clean 9/10 Subject-button pass by eye.** Balanced Rock also selected the large dark foreground stump, and the tissue-box mask included loose material and the bright bottle beside it. Both need a manual subtraction. The drink picked up a smaller bright window patch beside the straws. At native size even the visually successful hibiscus shows glow between thin filaments when brightened. The patch labels and cutoff were not changed after seeing these outputs. Open `subject-balanced-rock-fit.jpg`, `subject-tissue-box-fit.jpg` and `subject-hibiscus-native.jpg` to see the difference between finding the subject and isolating it.

On the Ryzen 5 7600, the 1024 px BiRefNet CPU proposals took **8.69–9.91 s per photo, measured under concurrent load, indicative only**, before native refinement or editor overhead. The process peaked at **6.74 GB** with only the experiment running in that process. It is above the Windows *whole-app* budget and offers no evidence it fits the 8 GB Neo or the app's 4 GB Mac budget. Hold for a smaller or more memory-efficient validated export. Do not run it automatically on import.

The person detector plus EfficientSAM correctly proposed the subjects in the two portraits and abstained on the **drink, hibiscus, dog, power supply, tissue box, Balanced Rock, Mini and lighthouse**. That's 2/10 for a general Subject button, 2/2 for the small portrait subset. The two portrait proposals took 2.06–2.39 s before native refinement. The eight abstentions took 14–16 ms. Same PC and concurrent, indicative timing. That narrower People workflow can reuse the clicked encoder, but two portraits don't qualify it.

Center-seeded GrabCut also hit **2/10** on the patch screen (boy and power supply), with visible coverage errors even in those two. It missed the **pink portrait** (lost hair/shirt and included background), **drink** (missed straws and included lit window), **hibiscus** (included background), **dog** (missed body and selected table), **tissue box** (included background light), **Balanced Rock** (included sky and the adjacent boulders), **Mini** (missed much of the hood and included distant building), and **lighthouse** (selected a block of sky). Proposals took 4.91–13.91 s, same PC and concurrent, indicative timing.

## Model sources, rights and distribution

No weights are bundled. Exact URLs, bytes and SHA-256 for newly acquired graphs are in [prepare.py](prepare.py). Existing packs are verified from [the standalone lab's pins](../prepare_models.py). `python audit_graphs.py` counts serialized float32 initializer values, which can include frozen constants or omit unused training-only components. Rights below describe the component, not legal clearance for the whole app.

| Component | Code grant | Model grant and pinned size |
| --- | --- | --- |
| EfficientSAM-Ti | Apache-2.0 [publisher repository at the inference/export revision](https://github.com/yformer/EfficientSAM/blob/d525f622e6f640acf5a0fc37c7ca1f243da5bde0/LICENSE). | Apache-2.0 repository release includes its own graphs at that revision. 10,223,268 FP32 initializers in either layout, 41,365,520 B monolithic or 41,365,489 B split (24,799,761 + 16,565,728 B). |
| SAM 2.1 Hiera Tiny | [Meta Apache-2.0 code](https://github.com/facebookresearch/sam2) and existing darktable-derived lab adapter GPL-3.0-or-later. The new stateful SAM method follows that adapter and inherits its conditions. | [Meta checkpoint Apache-2.0](https://huggingface.co/facebook/sam2.1-hiera-tiny); darktable release-5.6.0 config also marks weights Apache-2.0. 38.9M architecture parameters and 38,638,341 serialized FP32 values, 154,849,762 B graphs (134,245,912 + 20,603,850), 939 B config. |
| SkyWater-Seg | MIT in the [publisher's pinned package metadata](https://github.com/Vincentqyw/skywater_seg/blob/3c86ec7d97c298d06b6352161fe87582c00a291d/pyproject.toml). | [MIT model card](https://huggingface.co/Realcat/skywater_seg/tree/dac255883ec5faf508561a47172096bfd8708db0), 99,310,780 B, 24,722,892 FP32 initializer values. Confirm the upstream encoder/training rights chain before any distribution. |
| BiRefNet Lite | [MIT](https://github.com/ZhengPeng7/BiRefNet/blob/280db5a31b896d72a550c6c92f6d1a21dfa03553/LICENSE). | Official [MIT Lite checkpoint](https://huggingface.co/ZhengPeng7/BiRefNet_lite/tree/aa62cd87eafb9cc43056d08ef3615a14628b831d), 44.4M parameters, 177,634,392 B. Tested [MIT-labelled ONNX Community export](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/tree/de15b22ba131738a16dff04aab8bdf8dc32e3ac1) 224,005,088 B with 44,622,290 FP32 initializers. No downloaded Python model code is executed. |
| YOLOX Nano person box | [Apache-2.0](https://github.com/Megvii-BaseDetection/YOLOX/blob/e1052df71842031413f6030723c3607b839c80ce/LICENSE). | Official 0.1.1rc0 release, 0.91M parameters, 3,659,407 B. Release under Apache-2.0 repository with no separate upstream checkpoint grant found in this trial. Keep offline research-only pending confirmation. |
| GrabCut, horizon, hue/luma | OpenCV 5 Apache-2.0 and local baseline code. | No weights or learned parameters. |

The same cached SAM encoder and decoder can serve point/box selection, the mask for removal, and a person-detection-to-mask workflow. A chosen object's approved raster can seed current Heal/Inpaint or a future removal model; supplying that coverage does not make the two models share an encoder. Sky and automatic Subject can share SDR decoding, the proxy description and source transforms, refinement, edits and lossless coverage. SkyWater-Seg, BiRefNet, YOLOX and the separate clicked segmenters do not share trained embeddings. Don't load them all on import.

## Next decision

| Candidate | Recommendation |
| --- | --- |
| SAM 2.1 Tiny | **Advance for clicked-object research only.** Keep mask confirmation/manual subtraction. Measure the whole warm interaction and see if the second proposal can skip one internal pass without losing edge quality. No button is ready. |
| EfficientSAM-Ti split | **Hold as a speed challenger.** The small pack, fast click response and clear-straw result earn comparison only if the candidate ranking/correction can stop introducing the wrong instance. The monolithic graph can be dropped from forward testing, retaining it for B3 replay. |
| SkyWater-Seg | **Hold automatic Sky.** Low drone water spill is worth another edge-aware and reflection test, but the observed halo already fails the rule. |
| BiRefNet Lite | **Hold automatic Subject.** Try a memory-bounded export tied to the same visual checks before valuing its patch-hit result. |
| YOLOX Nano person box + EfficientSAM | **Hold as a People control only.** Neither an all-subject route nor qualified by two portraits. |
| GrabCut box or center prior | **Drop as a default.** Keep as a no-model reference. The classical route didn't beat clicked SAM and wasn't quicker on hard examples once corrections were included. |
| Horizon/gradient and hue/luma | **Drop as automatic Sky candidates.** A horizon remains a useful manual gradient starting point. Hue/luma classified nearly all labelled drone water as sky. |

## Independent CPU review, 5 December 2026

The 196–314 ms follow-up is a cached-encoder **proxy proposal**. `Sam.predict` includes decoder calls, automatic refinement prompts when applicable, logit restoration and connected-component selection. One of eight original follow-ups was within 200 ms. Adding native coverage refinement gives 261–707 ms, with none within 200 ms, before display.

On the glass the original third click (284,179) lands on the other straw. Replacing it with (346,273), the existing clear-straw crop centre, reproduced the original 0.87% then raised native target coverage to 72.31%. Whole-object IoU rose from 0.935792 to 0.947778. The review image shows the remaining edge and spill at +2 EV. The same two preceding clicks and same three-click limit were used in independent encoder/feedback runs. This exploratory placement change does not replace the registered four-photo median. Replay with `review_straw.py` in this trial's environment. See `review-straw.jpg/json`.
