# Mask round two · CPU click-to-select

**Keep this out of the app for now.** The quick preview is worth keeping as an engineering prototype. It does not fix the mask that gets saved. Fix the selection behavior first, starting with keeping both positively clicked parts of the hair, then give the photographer an explicit add/erase brush before repeating the edge and minimum-Mac checks. The clear straw is now selectable on its own, but it drags a strip of background into the edit, and the tree darkens the sky between leaves.

| Rule | Windows Ryzen 5 7600 CPU result | Verdict |
| --- | --- | --- |
| Median committed IoU ≥.85 within 3 clicks | **.813** on six locked subjects. Hair was worst at .401. | **Fail** |
| Warm first final ≤3.00 s | **1.26–1.75 s** in the final serial re-time. In the earlier serial run under competing load, the tree took **3.15 s** and **3.01 s** on two of its three loops, both misses. [Tree viewport](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/tree-crown-holes-100pct.jpg) | **Passed in re-time only.** Not robust under the observed heavier load. |
| Next visible correction ≤200 ms | All **36/36** quick native-crop buffers in **49–123 ms** in the re-time. The refined crop took **188–365 ms** (3/36 within 200 ms) and didn't always correct the right thing. No event-to-screen or actual editor check. | **Quick buffer only.** The full visible-correction gate isn't proven. |
| No visible spill/halo at ±2 EV | Visible spill on independent details, especially the tree holes, plus the missed front of the hair. See recorded crops below. | **Fail** |
| Exact coverage hash on reload | **6/6** source-size uint16 masks matched in a fresh process. 18/18 final masks in each serial run also matched gallery hashes. | **Pass in lab** |
| Windows 6 GB whole-app budget | **2.05 GB peak working set** for the prototype process across these replays. The app was not running as part of the test and its total peak is unknown. | **Lab under budget.** Whole-app untested. |

## Accuracy and crop findings

3 clicks, all six registered selections, on this Ryzen 5 7600 Windows PC. Coverage is the percentage of the labelled target at ≥50% mask alpha, **not** how much of the mask is correct. The last column is the selected trial cut, not an approved edit. Results use the unchanged full semantic path with progressive display.

| Target | Proxy IoU | Proxy target covered | Committed IoU | Committed target covered | 100% SDR inspection |
| --- | ---: | ---: | ---: | ---: | --- |
| Chosen zebra | .822 | 91.55% | .825 | 91.73% | The +2 EV edit lights the thin gap and dirt around the ankles/muzzle. The leg trace itself is coarse and includes some genuine background. Other-zebra patches stayed at 0%. [Legs](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/zebra-legs-100pct.jpg) · [Muzzle](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/zebra-muzzle-100pct.jpg) · [Neighbor check](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/zebra-other-zebras-100pct.jpg) |
| Clear straw | .744 | 99.00% | .745 | 98.77% | Only 75.2% of selected source pixels belong to the straw label. The tip has a bright/dark halo, and a fringe between the two straws follows the edit near the rim. 0.53% of the dark straw was selected. [Tip](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/clear-straw-tip-100pct.jpg) · [Rim](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/clear-straw-both-at-rim-100pct.jpg) |
| Dark straw | .960 | 98.54% | .959 | 98.46% | Mostly clean and 0% clear-straw veto coverage. A faint bright halo remains above the cap at +2 EV, despite the high score. [Cap](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/dark-straw-top-edge-100pct.jpg) · [Rim](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/dark-straw-both-at-rim-100pct.jpg) |
| Hair | .401 | 41.81% | **.401** | **41.82%** | **Worst shape.** The add click on the nape replaces the forelock rather than adding to it. The front is unedited at ±2 EV, and there's a pale rim at +2 EV on the nape. The committed mask hits 3.19% of the fixed window samples and 0% of the fixed skin samples. [Fit and clicks](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/hair-fit.jpg) · [Fringe](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/hair-fringe-window-100pct.jpg) · [Nape](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/hair-backlit-nape-100pct.jpg) |
| Tree crown | .869 | 98.11% | .859 | 98.11% | **Worst spill.** Open sky and the fixed roof patch had 0% coverage, but 76.16% of bright sky-hole pixels were selected (74.65% on proxy). At −2 EV the white holes go gray, and at +2 EV the outer twigs have a visible bright fringe. [Crown](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/tree-crown-holes-100pct.jpg) · [Twigs](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/tree-thin-twigs-100pct.jpg) · [Roof boundary](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/tree-roof-100pct.jpg) |
| Fence-post holdout | .799 | 80.20% | .800 | 80.27% | No clear broad spill into the sky, next post or grass. The graded strip is too narrow through the softer side and base, leaving a visible edge strip. [Tip and wire](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/fence-post-tip-and-wire-100pct.jpg) · [Base](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/fence-post-base-and-grass-100pct.jpg) |

Median committed IoU was **.813** after three clicks (.811 proxy). Even picking each target's best click prefix with hindsight only reaches .817 on the committed grid. The one-pass correction variant ended at .812 and did not rescue the hair (.392). Progressive and Full produced identical final source bytes on all six. The original .898 round-one median used a different task (whole boy and whole glass), so .813 is not a measured regression on that set. Similarly, the new 98.77% clear-straw target coverage is from an individual straw selection and is not the old glass-mask crop denominator.

Quick previews were .944–.988 IoU against their own eventual proxy mask on all 12 corrections. That agreement doesn't make the output right. Hair click two produces no selected pixels at all in the measured 100% nape viewport, and click three visibly swaps one part of the hair for the other. None of the quick previews are used to verify the saved mask. [Labelled gallery and per-click receipts](../../../codebase/output/local-ai-review/masks-round2/gallery/results.json)

## Timing evidence

Windows 11, Ryzen 5 7600 CPU, 12 logical threads, 63 GiB RAM, CPU-only ONNX Runtime 1.32.0. Final preset ran one job at a time, six threads for each ONNX session, spinning off, memory arena/pattern on, OpenCV at two threads. Both serial runs were after the gallery and the sweep. Other processes were active and we did not throttle them. The background-load estimate peaked at 84% of logical CPU capacity in the first serial pass and 56% in the re-time. It includes other desktop activity, not a per-agent trace. Use the serial command below with other heavy jobs idle for a clean re-time.

The current timing table is the last three-loop re-time. First is one new encoding per photo per loop (15 contiguous first masks), with a first mask for the second straw also measured on cached features. Where the table uses the first-click decode-through-commit stages, there are 18 samples. Corrections are 36 samples. Durations are median (range) in ms. Display-ready milestones are cumulative from the click path, not extra stages to add.

| Stage on the Ryzen 5 7600 Windows PC | First click | Follow-up clicks |
| --- | ---: | ---: |
| Encode incl. input and cache setup (ONNX alone) | 1,119 (996–1,324) / 1,068 (954–1,259) | **0 calls**, cached |
| First decoder pass alone on a correction | — | 24 (21–62) |
| All ONNX decoder passes | 47 (43–122) | 50 (41–84) |
| Quick proxy restore and component pick | — | 4 (3–19) |
| Quick Fit overlay composition → buffer ready | — | 22 (17–31) → **51 (42–111)** |
| Quick crop upsample / compose → buffer ready | — | 1 (1–3) / 6 (4–9) → **58 (49–123)** |
| Guided proxy restore / smart prompts / final component | 78 / 40 / 2 | 82 / 38 / 2 |
| Guided priority-tile refinement / crop composition | 27 / 5 | 28 / 6 |
| Refined crop buffer ready, before rest of source | 198 (158–302) after encode | 238 (188–365) |
| Remaining source tiles / whole-source refinement | 66 / 91 (54–315) | 62 / 89 (47–590) |
| Committed Fit buffer composition | 54 (37–109) | 53 (37–67) |
| Full-source final and composed Fit buffer ready | **1,524 (1,262–1,746)** with encode | **338 (277–908)** from click |

Prioritizing the viewport produced its refined buffer **118 ms sooner at the median** than the full commit (50–619 ms saved), without changing the finalized mask hash. The slowest refined correction in the re-time was the zebra at 365 ms, and the slowest quick native buffer was the zebra's second click at 123 ms. The hair had the slowest first mask in the re-time. Earlier serial run worsts were 3.15 s first (tree), 123 ms quick crop (tree), 506 ms refined crop and 1.21 s full correction. Session initialization was 0.25–1.01 s across the two runs and SDR develop plus proxy preparation ranged 1.71–4.88 s. Those costs must already be out of the way when the photographer clicks. [Zebra viewport](../../../codebase/output/local-ai-review/masks-round2/gallery/gallery/zebra-legs-100pct.jpg) · [Serial re-time](../../../codebase/output/local-ai-review/masks-round2/serial-recheck/results.json) · [Earlier concurrent-load run](../../../codebase/output/local-ai-review/masks-round2/serial/results.json)

**Separate strategy comparison, indicative under concurrent load.** At the same six-thread setting, with all six objects and one replay per strategy, the Full path's guided Fit correction buffer took 185–216 ms (198 median). The single-decoder path took 80–98 ms (88 median) with guided Fit, but its source commit still took 176–425 ms and sometimes differed from Full. Progressive retained Full's committed mask. Its refined native crop took 217–293 ms on this replay while the remaining source work ran afterward. [Strategy stages and masks](../../../codebase/output/local-ai-review/masks-round2/gallery/results.json)

The preliminary ONNX settings sweep used three fixed photos (zebra, clear straw, tree) and the early direct-crop version of the viewport code, before switching to exact canonical tile scheduling. These are diagnostic, not final timings or proof that thread count alone caused the difference. Background CPU varied materially across arms. Values below are worst first final and worst quick crop, respectively, on that same Windows Ryzen 5 7600.

| Encoder / decoder threads and setting | First final | Next quick crop |
| --- | ---: | ---: |
| 2 / 2 (round-one session settings) | 4,226 ms | 177 ms |
| 4 / 2 | 3,354 ms | 165 ms |
| 4 / 4 | 2,500 ms | 104 ms |
| 6 / 6 | 1,675 ms | 63 ms |
| 6 / 4 | 1,704 ms | 69 ms |
| 4 / 4 with spinning | 2,024 ms | 66 ms |
| 4 / 4 without arena or memory pattern | 2,502 ms | 232 ms |

Six/six without spinning was the setting chosen for the independent re-time. Don't assume it is best on other machines. Arena memory savings were not measured separately in this shared-process sweep. [Settings and load samples](../../../codebase/output/local-ai-review/masks-round2/sweep/results.json)

## What was fixed before inference

Six selections across five curated RAWs. Zebra and tree reuse round one's annotated shapes at native size. Tree holes use its original native luminance rule under a hand trace. Hair is **scalp hair only**, not the boy. Clear and dark straws are two separate selections above the rim, not the glass or their submerged parts. The clear straw was traced on the native crop. The dark straw, hair and new leaning fence post were traced on indexed source views and rasterized on the native grid. The post in `DSC08360.ARW` was chosen from source thumbnails without seeing any candidate output. Exclude the wire and other fence posts. These are approximate hard silhouettes, especially for transparent plastic, soft hair, dark grass and fine branches. They are not true optical alpha mattes.

`annotations.json` defines all three click positions, the adjacent-background samples, other-zebra patches, reciprocal straw vetoes and the inspection crops. Every positive click was checked against its source label and every negative was outside it. No truth, veto or test score goes into inference. `freeze.json` binds the RAW and SDR/proxy hashes, source transforms, labels, timing gates and crop coordinates. SHA-256 `999993dc89c59220ebce1f42ad471b24ffc2c8184e67cf55b395154c75338960` was recorded before the first candidate run. The six frozen targets contain 232,008 (zebra), 132,996 (clear straw), 563,648 (dark straw), 3,139,130 (hair), 6,452,519 (tree) and 176,189 (post) native pixels.

The score is intersection-over-union (IoU) at 50% mask alpha or higher. The source-grid median across the six individual selections is the gate, not the median across photos. The receipts separate coverage of the intended subject, mask precision and spill into each veto. Proxy labels use majority coverage after area downsampling. On the full source grid the receipts record both coverage at the 50% cutoff and mean soft coverage. The visual checks show masked −2 and +2 EV in linear sRGB before SDR clipping. Each panel is one source pixel per image pixel. View at actual size instead of fitting the sheet to the window. The hard-trace comparison is a locator for suspected edge errors, not a literal desired edit or a substitute for judging the source and both exposure panels.

## What the prototype measures

It keeps darktable's CPU SAM 2.1 Tiny encoder features for the current oriented proxy and resets click feedback when starting another object on that photo. The glass photo's two objects share one encoding. The lab counts actual session calls and checks **zero encoder calls per click update**. It tries three paths using the same graph, frozen prompts and image preparation.

- **Full comparison.** Round-one guided logit restoration, auto-generated internal prompts and a second decoder pass when applicable. It produces a Fit overlay, then refines all source tiles and makes the committed Fit buffer. Internal prompts are not additional user clicks.
- **One decoder pass on corrections.** Starts the same way, then uses the cached features, click history and mask feedback with no second pass on corrections. Still does guided proxy restoration and full source refinement. This can change which mask is saved.
- **Progressive.** On a correction, the first decoder output makes a cheap bilinearly restored Fit overlay and a quick magnified crop (no guided filtering). The original guided proxy and smart-prompt path then runs. On the source grid, it refines only the canonical 512-pixel tiles intersecting the fixed viewport first, publishes that guided crop buffer, then fills the remaining tiles. It doesn't reprocess the priority tiles. The final image uses the same processing and tile grid as **Full**. This is a sequential harness with successive compositor-ready buffers, not a running editor or demonstrated background scheduling.

`run.py` separates ONNX execution, proxy restoration, smart prompts, crop upsampling/refinement, rest-of-source refinement and actual buffer composition. First-warm timing starts with a pre-opened SDR/proxy and pre-warmed model sessions, requires a new encoding for a new photo, and ends with the committed full-source coverage and its composed Fit buffer. Session creation, file/RAW preparation, persistence, measurement, input/UI transport and monitor presentation are separate. “Display-ready” below means the RGB overlay buffer exists in RAM. It is **not** an input-to-screen measurement. The final mask is the full 16-bit source grid, never the quick preview.

## Run the focused trial

From the `ai` Git root on Windows. The lean CPU-only Python 3.12 environment was created on C: (`C:\Users\Steve\.venvs\hdr-local-ai`), since the existing environments split RawPy/OpenCV and ONNX/SciPy and D: has 4 MiB allocation units. No PyTorch, GPU checks or full app suites were needed. The trial reads the existing pinned pack under `codebase/output/local-ai-models/sam/` and never writes into the photo folder. `--photos` and `--models` can override the read locations.

```powershell
$py = 'C:\Users\Steve\.venvs\hdr-local-ai\Scripts\python.exe'
$lab = 'prototypes/local-ai/masks-round2'
# Only for initial setup on another PC. Keep the venv off D:.
py -3.12 -m venv 'C:\Users\Steve\.venvs\hdr-local-ai'
& $py -m pip install -r "$lab/requirements.txt"
& $py -B "$lab/test_round2.py" -v
# Freeze only if the review output does not already have its locked labels.
& $py -B -u "$lab/freeze.py"
& $py -B -u "$lab/run.py" sweep --tag sweep-recheck
& $py -B -u "$lab/run.py" gallery --config physical-6t
& $py -B "$lab/verify_saved.py"
# Run this by itself after the gallery and other compute-heavy work are done.
& $py -B -u "$lab/run.py" serial --config physical-6t --repeat 3 --tag serial-recheck
```

Outputs are under `codebase/output/local-ai-review/masks-round2/`. `gallery/accepted` has six lossless 16-bit coverage PNGs plus JSON containing the source identity, oriented-to-proxy transform, model file IDs, clicks and PNG/pixel hashes. The reload check verifies the little-endian uint16 bytes after opening the PNG again, including soft edge values. These are lab persistence trials even where the edit was judged unsuitable. They do not claim HDR Finisher project reopen, export or Proof. The compact output is disposable after review. Keep the label freeze alongside its result receipts if returning to this comparison.

Three focused CPU tests passed, including exact native tile scheduling and save/reload checks with soft values and a mismatched source. All 21 JPGs decoded. The round-two output represents 21.0 MB of file contents before exFAT rounding. Shared scratch measured 39.6 GB at the start and 40.7 GB at the end during other work, below the 100 GB cap. No photos, round-one code or application code were changed.

## Minimum Mac to-do, not run here

Use an 8 GB MacBook Neo (A18 Pro class), native arm64 CPU runtime, the same five read-only RAWs and pinned pack. Record exact macOS/ORT versions, physical memory and configuration. Verify source, transform and label hashes before comparing accuracy. If the RAW library changes SDR bytes, record that drift and check geometry instead of claiming the same pixel replay.

1. With the editor already showing the photo, measure first new-photo click to the presented full-mask result (≤3 s). Capture session load and RAW/proxy preparation separately. Break the warm interaction into encoder preparation/ORT, each decoder pass, proxy postprocess, visible tile refinement, remaining source tiles, display-buffer composition, transport and presentation.
2. Time clicks two and three on all six targets at Fit and 100% zoom, including the first useful presented correction (≤200 ms), the next refined viewport and the final source commit. Repeat in serial, record worst and median, and count stale, absent or visibly wrong previews. Confirm one encoder invocation per matching photo/proxy and no cache reuse after geometry/source change.
3. Measure **whole-app** peak during the heaviest open Grade photo and both click/display passes, including Electron, backend, model session, image/proxy and retained caches, not just Python RSS. Record OS physical footprint, pressure and swap against the existing 4 GB Mac app budget (8 GB physical RAM). Repeat while switching photo and while a normal lower-priority library job is active. Confirm cancel/replacement drops stale results and retires model memory.
4. Inspect all named 100% edge crops after ±2 EV, then save/reopen a project and verify the exact source mask coverage hash through reopen, Proof and export without inference. Test stale/missing mask handling and a rapid click or photo switch while refinement is pending.
