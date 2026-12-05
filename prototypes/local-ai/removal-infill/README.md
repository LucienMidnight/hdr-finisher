# Object removal and infill brush

Offline CPU experiment. No integration and no changes to photos, sidecars or app code. All candidates use the same input defect and shared feathered footprint.

## Decision

**Hold Big LaMa. Keep native Retouch as the first choice.** LaMa made a convincing difference on the selected zebra. It did not deliver the same win on the other medium objects. On one it left an insect-like fleck, on another it softened the ripples and left a vertical mark, and it correctly refused the temple photo. My preference is **1 of 4** in the locked medium group, short of the **3 of 4** needed. This was my unblinded inspection. Steve's blind score is still open, and the visible defects remain vetoes regardless of preference.

The worst result was the swimmer. LaMa replaced the person with plausible-looking water, but the head-like dark shape and wake are still visible at 100%. Inpaint left an even more obvious flat cutout. A more precise selection and more clean water for context would be the next test. The narrower, higher-value follow-up is a **reviewable object mask with native fallback**, not a wider brush mode or automatic acceptance.

## Photo verdicts

I checked the fit views and native-pixel details at 0, −2 and +2 EV. The bold rows are the locked medium group. No paired clean photo was used to score those rows.

| Case | Best existing tool in this run | What I saw | LaMa wall time |
| --- | --- | --- | ---: |
| **Retouch RAW, insect on petal** | Heal | LaMa continues the diagonal texture better than Inpaint, but there is a new or surviving dark insect-like fleck. Heal has a faint original line remnant but is less distracting. Neither is a clean pass. | 2.73 s |
| Saved spot on the same RAW | Inpaint | A small saved stroke above the insect, not an attempt to remove the insect. Differences were minor at Fit, with no clear model benefit. | 2.55 s |
| **Temple child, grass to paving** | Clone | Correct LaMa headroom refusal. Clone retains real texture but makes a step in the stone curb. Standard Inpaint leaves a flat person-shaped smear. | Refused |
| **Grazing zebra, SAM click mask** | Inpaint | Clear LaMa win. Grass and horizon continue without a sharp patch outline at the reviewed settings. Native Inpaint leaves a flat silhouette. Adjacent zebras were retained, though the infill is softer than the original foreground. | 3.04 s |
| **Buoy and reflection** | Heal | Both remove the marker. Heal retains the ripples better. At +2 EV LaMa shows a cool vertical strip and the lower dark reflection is still visible. No pass. | 2.99 s |
| Two mooring ropes across a cabin hull | Inpaint | LaMa disturbs the straight white stripe less than the native variants, but neither removes both ropes. The off-centre brush leaves parts of each rope outside coverage, so this is also a mask-accuracy failure. | 2.58 s |
| Swimmer in tight crop | Inpaint | Worst case. LaMa looks more like water but leaves a dark head-like shape and wake. Inpaint leaves an obvious flat cutout. Neither passes. | 5.25 s |
| Repeating bark with injected mark | Heal | Slight LaMa preference over Heal. LaMa and OpenCV NS are close to each other by clean-crop error, but neither reconstructs the actual individual texture. | 4.98 s |
| Injected sensor-spot proxy | Inpaint | Close to LaMa at Fit. NS had the lowest measured error against the clean crop. Keep the cheap small-spot path. | 4.69 s |
| Wide buoy with bright sunset | Heal | Correct model refusal. Heal retains water detail but leaves a small interruption at the horizon. | Refused |
| Realigned ropes, non-scoring follow-up | Inpaint | LaMa largely clears the selected spans and continues both edges of the white stripe. At +2 EV a diagonal trace and new rusty fleck in the rope opening are visible. Inpaint retains the opening but leaves broad diagonal smears. | 2.90 s |

The tripod pair was unavailable. Bark stands in for patterned fabric. The cabin hull is the straight-structure wiring case, not a building facade. The small sensor spot and bark blemish are synthetic controls on real source pixels and have a clean reference. Real occluded detail is unknown. None of these tests covers a true HDR display or app integration.

The paint outlines were prepared on the source only. The petal outline gained two short antenna strokes after inspecting the mask overlay, before any repair output. No locked case, veto or score threshold changed after repairs began. When the first Clone/Heal attempt refused a donor overlap, one source-only search found a clean offset for the petal and the ropes. No valid offset was found in the frozen windows for the zebra or swimmer. Those four initial refusals and replacements are preserved in the timing record. The chosen offsets do not change a single mask pixel. After seeing the rope output, I ran the separate, non-scoring wire-aligned follow-up with a corrected brush. The original rope comparison remains in the review.

## Pass rules and next step

| Required check | Outcome |
| --- | --- |
| Outside RGB and alpha exact | Pass for all 54 completed candidates in the initial set and all 6 in the separate realigned-rope run. Every completed patch also replayed exactly on the 127-pixel tile grid. Five focused tests passed. |
| No outline at Fit and 100% at all three exposure checks, no broken lines or leftovers | Fail as a general rule. The zebra was the strongest success. The petal had a dark fleck, the buoy had a band/reflection, two ropes remained, and the swimmer had a recognizable trace. |
| Refuse highlights beyond SDR headroom | Pass. The temple window reached 1.007 and the wider sunset reached 2.168 in the same fixed linear mapping. Both were refused before inference. The tight buoy window fitted and ran. |
| Blind preference on at least 3 of 4 medium objects | Not met in my inspection, 1 of 4. Blinded JPGs and a separate key are available for Steve. There is no A/B pair for the refused temple crop. |
| Cancel, undo, reopen and cross-rendition export | Not tested in the app. The lossless local read-back is not a project or export test. |

| Candidate | Recommendation |
| --- | --- |
| Native Inpaint | **Advance as the first automatic fallback** for bounded spots and simpler surroundings. It produced a silhouette on the zebra and swimmer, so it still needs a preview and a route back to manual work. |
| Native Heal | **Advance as a source-assisted option.** Useful on water, petal and repeated texture if a clean nearby donor exists. |
| Native Clone | **Keep as a manual option.** Faithful pixels when geometry matches. It duplicates structures when the donor does not match, so do not lead with it for automatic removal. |
| OpenCV Telea | **Drop as an added product path.** Useful comparison and small-spot baseline. It smears large shapes and edges. |
| OpenCV Navier–Stokes | **Drop as an added general-purpose path.** Keep as a protocol control. It did well on the controlled small spot but did not restore the large-object backgrounds. |
| Big LaMa | **Hold.** The zebra shows a real capability gain. Image quality, HDR admission, accepted-mask correction and the Mac's whole-app budget are not qualified. |
| Text-directed diffusion | **Deferred**, not downloaded or run. |

## CPU cost and review files

Windows Ryzen 5 7600, 12 logical threads, 63 GB RAM, using two ONNX Runtime inference threads. All timings are **measured under concurrent load, indicative only**. Source windows were 512², 768², 1024² or 1920² pixels. LaMa tested one fixed **512²** inference size. Successful LaMa work took **2.55–5.25 s elapsed, 4.75–6.39 CPU s**. Its largest sampled working set on a successful patch was **1,098 MiB** and the largest process-lifetime peak in this lab run was **1,205 MiB**, including the large refused patch and retained allocations. Initial model verification and load took **1.04 s**. Measured native Inpaint was **0.15–0.53 s elapsed** in the locked set and **1.04 s** on the separate rope retry. These figures exclude RAW decoding, writing JPGs and editor rendering. None certifies Mac responsiveness or whole-app admission.

The review folder is **codebase/output/local-ai-review/removal-infill**. Start with the images under **AB** before opening **AB-key.txt**. **labelled** has all candidates plus before and fit copies. **native** has native-pixel detail and **exposure** has the three inspection exposures. **masks** contains the actual brush PNGs, SAM output and coverage overlays. **timings.json** has per-patch elapsed time, CPU time, indicative sampled working-set peak and exactness checks. The retry files keep the changed donor choices explicit. The review and model folders are disposable. There are no copied RAWs.

## Re-run it

Use Python 3.12. From the Git root in PowerShell, use the existing app and mask-lab environments. Model preparation needs internet once. Everything after that is local. On the Mac use the equivalent app Python path and photo folder.

    $py = ".\codebase\.venv\Scripts\python.exe"
    $lab = "prototypes/local-ai/removal-infill"
    $models = "codebase/output/local-ai-models"
    $photos = "D:/Photos/HDR Test Images"
    & $py "$lab/fetch_model.py" "$models/removal-infill"
    & $py "$lab/source.py" "$lab/cases.json" --photos $photos
    & $py "$lab/masks.py"
    & $py -m unittest discover -s $lab -p test_lab.py -v
    & $py "$lab/run.py"
    & $py "$lab/donor_retry.py"
    & $py "$lab/follow_up.py"
    & $py "$lab/gallery.py" --verdicts "$lab/verdicts.json"

If the SAM graphs are missing, use the existing lab's [pinned preparation](../README.md) for SAM. The read-only environments provide NumPy 2.5.3, Pillow 11.3.0, RawPy 0.27.1, OpenCV headless package 5.0.0.93, ONNX Runtime 1.32.0 and the app's other pinned dependencies. No new packages were installed.

After source and mask preparation, re-time LaMa alone on an idle machine with one inference thread. This writes a separate timing file and no images.

    & $py "$lab/run.py" --method lama --threads 1 --no-images --results-name serial-timings.json

## What the test preserves

- The app's source decoder supplies float32 ACEScg. The curated Retouch photo uses the saved RAW settings. Other photos use the default decode. The study does not run Grade or use its output.
- Standard Inpaint calls the app's real CPU solver, including its native large-window route. Heal and Clone call the app's normal sampling and solve code. Only the brush raster is substituted so each tool gets the same frozen coverage. The saved spot approximates the original mask at 8-bit feather precision and gives Standard Inpaint its original 96-pixel search window. OpenCV Telea and Navier–Stokes use radius 3 and reversible per-channel float normalization for numerical comparability.
- SAM 2.1 Tiny uses the existing lab's click adapter, with an explicitly bounded acceptance region, dilation and a hand-drawn shadow extension. The other cases use hand-drawn outlines or control masks rasterized to grayscale PNGs. Case geometry, target and veto labels and test thresholds are in [cases.json](cases.json). Mask hashes and coverage counts are saved beside the review.
- LaMa gets a 512 × 512 display-like RGB patch and binary mask. The forward conversion uses the app's display matrix coefficients executed in NumPy on the CPU, maps the signed range from −0.04 through 1 to 0 through 1, then applies the sRGB transfer function. It checks the whole padded region first and refuses excessive highlights or unsupported signed/shadow values. Downsampling does not leak covered foreground into known pixels. The inverse uses the exact inverse of the forward colour matrix and undoes the signed range and transfer. The finish uses a nearest-clean boundary luminance correction limited to ±0.2 EV and restores a small amount of nearby clean scene-linear donor detail where available. This is a plausibility edit, not a recovery of hidden detail.
- The accepted patch changes RGB only at nonzero feather coverage. Exact outside RGB, lossless patch read-back, tiled replay and unchanged alpha are checked. Photographic inputs are opaque. The unit test uses varying alpha, a signed zero and a highlight outside coverage. No actual app cancel, undo, reopen, Proof or alternate-source HDR/SDR export is claimed.
- Review has 0, −2 and +2 EV with identical settings within a comparison, plus a fit view. The shoulder view compresses bright values into an SDR JPG for inspection. It is not a measured HDR display check.

## Model provenance

| Component | Pin and size | Licence evidence |
| --- | --- | --- |
| Big LaMa generator | About 51 million parameters in the [authors' paper, §3.4](https://arxiv.org/html/2109.07161). The [research code at 786f5936](https://github.com/advimman/lama/tree/786f5936b27fb3dacd2b1ad799e4de968ea697e7) links the original checkpoint below. | [Author's code grant](https://github.com/advimman/lama/blob/786f5936b27fb3dacd2b1ad799e4de968ea697e7/LICENSE), Apache-2.0. |
| Source of weights | [Author-linked big-lama.zip at 05cb2be7](https://huggingface.co/smartywu/big-lama/tree/05cb2be7f8dbe6ca7c6e78f4fc827a4b2baaa4a9), 381,428,720 bytes and SHA-256 f1b358ca24093b93a106183b98a3dea6e8ed09f3b43ea7251eb2c81e7b4575f6. The converter checks this exact file in its build script. The archive was traced through metadata, not downloaded or re-exported here. | The author-linked host labels the weights Apache-2.0, and the exporter separately states Apache-2.0 for the weights. Keep notices and check Places training-data terms separately before distribution. |
| Exact graph used | [Smile Forge export at 4211d2c7, with pinned build recipe](https://huggingface.co/smile-forge/big-lama-onnx/tree/4211d2c742f0e3c1076f7e53fcea6cc374addbe8). FP32 ONNX, locally verified 208,851,664 bytes and SHA-256 ef85edd865769c03c753b5faa066be713a46a9c80c8f77954c67c0bb3a4ba2ff. The exporter replaced the FFT representation and reports checking parity. This lab did not repeat the export or parity check. | [Pinned export card and licence](https://huggingface.co/smile-forge/big-lama-onnx/blob/4211d2c742f0e3c1076f7e53fcea6cc374addbe8/README.md), Apache-2.0. |
| Existing SAM click mask | [darktable release 5.6.0](https://github.com/darktable-org/darktable-ai/releases/tag/release-5.6.0). [Meta Tiny model has 38.9M parameters](https://github.com/facebookresearch/sam2#sam-21-checkpoints). Reused 134,245,912-byte encoder and 20,603,850-byte decoder with the existing lab's pins. | Meta code and weights Apache-2.0. See the [project notices](../../../THIRD_PARTY_NOTICES.md) for the adaptation. |
| Classical | No weights. | HDR Finisher GPL-3.0 and the Krita adaptation GPL-2.0-or-later. OpenCV Apache-2.0 with the BSD-style Intel inpaint notice. [Project notices](../../../THIRD_PARTY_NOTICES.md). |

Text-directed diffusion was intentionally out of scope.

## Independent CPU review, 5 December 2026

The assessor's 1/4 remains an unblinded preference. A/B files for Steve use the same source window, exposure and footprint, with the native comparator chosen after labelled inspection. The 60 successes are distinct case/method results, including six from the separate wire rerun. The combined receipt already includes those six. All 60 verify exact outside RGB, unchanged carried alpha and exact tiled replay.

The swimmer overlay excludes some hair and a dark wake below the shirt. In a post-inspection CPU replay, `review_swimmer.py` kept the 768×768 context, 512×512 model input and donor offset fixed and expanded coverage from 243,515 to 321,456 pixels. With the larger mask the dark crescent and lower wake mostly disappear, leaving an unusually smooth patch. Native Inpaint refuses the expanded footprint because its search region lacks a complete clean source patch. The source and both LaMa results are in `review-swimmer.jpg` and the counts in `review-swimmer.json`. The swimmer is outside the four scored medium cases.
