# V1 performance scorecard

[Current work](status.md) · [Measurement history](../performance-table.md) · [Memory rules](../../product/modules/memory-and-caches.md) · [Grade drag ledger](../briefs/realtime-drag-ledger-2026-12-04.md)

**Candidate results are pending.** Follow the [release order](../briefs/v1-stabilization.md#v1-work-order).
Record Electron and Chromium versions with the new measurements. Recheck
affected cases on the updated runtime before comparing results.

See the [December 21 development results](#december-21-neo-performance-pass)
for all 18 rows. The starting examples below are historical leads.
Use the release recipe on the named commit. Keep earlier results in the
measurement history. Update this page with the latest comparable result and
link to that row. Use a separate row for each machine and workload.

## MacBook Neo · primary development and acceptance

A18 Pro, 8 GB unified memory, 1408 × 794 points at 2×. Measure action to the
first correct picture and to the exact settled result separately.

**December 23 · Library before Windows handoff.** [Neo results](../performance-table.md#december-23-2026--neo-library-and-delivery-before-handoff)
on `e7ea491f`. Correct native photos in both packaged runs. Reopen
V1-099 and V1-103 after natural warning lows of 1.266 GB through HEIC,
1.413 GB through Sony and 1.906 GB during DNG. App peak 2.955 GB.
V1-119 at normal pressure passed 20/20 Single but missed one AVIF
on the full scroll (49/50). The selected-photo priority and all
limits remain in effect. V1-115 covers a different Grade workflow.

**December 23 · V1-115 follow-up.** [Smaller Clean Grain uploads](../performance-table.md#december-23-2026--smaller-native-clean-grain-uploads-on-the-neo)
from `1b5a3e75` saved 44 MB on zoom and 15 MB on pan in the source
texture. The standard replay passed all 19 steps. Minimum available
3.178 GB, normal pressure. Warm zoom and pan took 126 and 131 ms.
First Texture feedback with Bloom took 150 ms. Eight native pictures
and 20 peak values matched separately. Steve [deferred the warning
check](../briefs/v1-stabilization.md#december-23--v1-115-warning-check-deferred)
to v1.1. Keep all limits and the earlier failure.

**December 23 · V1-115.** [Clean Grain zoom and pan](../performance-table.md#december-23-2026--clean-grain-native-zoom-and-the-neo-reserve)
on the Neo from `25a44985`. Four complete 19-step runs, all exact,
all below reserve at warning. Releasing idle Fit buffers saved 66 MB
of live resources on first zoom. The standard replay reached 1.164 GB
available on first pan, before cache release. No hidden graphs.
Eight native images and 20 peaks matched in separate captures.
Keep the warm revisit variation and all reserve failures visible.

**December 22 development checkpoint.** `5ea9668f`, Electron 45.8.2,
Chromium 156.0.8078.159. [Grade feedback and SDR zoom](../performance-table.md#december-22-2026--grade-feedback-and-sdr-zoom-on-electron-45)
passed the sampled image checks. Heavy 124.1% Amount and a possible
physical flash remain for Steve. The 2 GB reserve failed across the
slider and zoom probes. The [repaired Sony resize](../performance-table.md#december-22-2026--resized-sony-sdr-transfer-on-electron-45)
initially fell back to CPU at the second source upload. With the
[approved wait](../performance-table.md#december-22-2026--resized-sony-sdr-memory-wait)
both caps stayed on GPU with exact Proof. The low of 1.185 GB came
before SDR. The [delivery changes](../performance-table.md#december-22-2026--sony-delivery-memory-on-the-neo)
in `dbf85268` reduced peak GPU process memory by 540 MB in the resize
trace. Native 24 MP upload cleanup reduced the hidden renderer peak
from 571 to 236 MB. Both final checks kept GPU output and Proof exact
with at least 3.092 GB available at normal pressure. V1-118 awaits
natural warning coverage for both. V1-120 remains open.

[V1-119 Library RAW previews](../performance-table.md#december-22-2026--library-raw-preview-memory-on-the-neo)
on `af39f67e`. GPU allocation peaked at
757 MB for the 42 MP Sony and 882 MB for the 50 MP Sony. Grid 50/50,
Single 20/20, longest frame / timer gaps 83 / 114 ms. Final checks
passed at normal pressure. The EXR appeared at 28.07 s before the 30 s
scroll. The first TIFF took 5.03 s to sharpen in Single.
[Selected photo priority](../performance-table.md#december-22-2026--selected-library-photo-priority-on-the-neo)
passed 20/20 and 50/50 at normal pressure. The Sony yielded to the
selected DJI. EXR at 28.32 s. Keep the variable first screen and
earlier warning failures open.

[V1-120 Deep Clean](../performance-table.md#december-23-2026--deep-clean-memory-on-the-neo)
from `9030f72d`. All 12 actions exact and covered. Live Luminance
at Fit and 124.1% with 29 / 24 changes and no loading. Smaller Sony
row workspace and earlier GPU releases. The 2 GB reserve still failed
at first Fit (1.251 GB), native zoom and edit (1.286 GB), and separately
on cold SDR zoom (1.290 GB). No speed comparison during indexing.
[First 50% zoom](../performance-table.md#december-23-2026--deep-clean-first-intermediate-zoom-on-the-neo)
on `bde5c524` took 56 ms with the preview. Omitting it took 3.99 s
and left 1.102 GB available during Luminance. Reject omission.
Neither first Fit reproduced the earlier warning. The separate
12-action geometry replay kept 3.092 GB available at minimum and
matched the native picture. Normal pressure only. Keep earlier failures.

| Workflow | What to establish | Starting evidence and check |
| --- | --- | --- |
| Cold launch and quit | Time to usable window, backend health and clean exit. Include missing backend. | [Electron 45](../performance-table.md#december-22-2026--electron-45-on-the-neo) first launch after install 6.03 s, then 2.09–2.18 s. [Dec 16 lifecycle](../performance-table.md#december-16-2026--library-and-recovery-on-macbook-neo) passed three launches and missing backend. [Dec 21 visibility check](../performance-table.md#december-21-2026--launch-and-quit-on-the-neo) reached an enabled Add in 2.03–2.55 s. |
| RAW open | First usable picture and exact Fit. Separate cold from repeat. | DSC08360, default, `5d704454` Dec 10–11, one exact Fit at 3.97 s. `tests/performance/open-export-baseline.js`. |
| Library scroll and Single | Correct photo and grade, no missing visible rows, frame or main-thread gaps ≤250 ms in the quick check. | [Electron 45](../performance-table.md#december-22-2026--electron-45-on-the-neo) failed reserve on Sony and presentation on a separate TIFF run. [Three committed surveys](../performance-table.md#december-16-2026--first-scroll-verification-on-macbook-neo) at `db141566` passed 50/50 each. EXR 27.535–29.734 s. Worst gap 67 ms, main thread 93 ms. App peak 3.225 GB, minimum available 3.865 GB. Secondary Mach minimum 1.839 GB under normal pressure. [EXR and RAW trials](../performance-table.md#december-16-2026--first-scroll-exr-on-macbook-neo) 42/50 after a transfer failure, then 50/50 twice. [Mac Library integration](../performance-table.md#december-16-2026--mac-library-avif-integration-on-macbook-neo) 49/50 twice. AVIF shown twice, EXR missed twice. Minimum available 2.749 GB. [AVIF trial](../performance-table.md#december-16-2026--isolated-avif-decoder-on-macbook-neo) 50/50 then 49/50, separate EXR miss. [Dec 16 Single](../performance-table.md#december-16-2026--single-display-rows-on-macbook-neo) passed forward and return, 181 ms worst block. Cold DJI 5.90–6.43 s. [Dec 15 cold failures](../performance-table.md#december-15-2026--cold-library-checks-on-macbook-neo) at feabf804. 49/50, reserve and separate TIFF fallback. [Dec 14 mixed v1 folder](../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo), 8 GB Neo at `f3e0e913`. One 50/50 background survey. All five first-screen misses recovered. EXR appeared at 29.623 s, just before scrolling. No GPU fallback. Peak 2.89 GB, minimum available 3.95 GB, main-thread block 61 ms. [JPEG XL source checks](../archive/briefs/v1-stabilization-2026-12-18.md#v1-072--jpeg-xl-source-colour-on-the-neo) passed. Steve retained the untagged EXR warning. [Foreground](../archive/briefs/v1-stabilization-2026-12-18.md#december-14--foreground-library) at 7f7ab165 showed 45/50, then 50/50 with local fixes. The repeat at `06a5e457` reached 49/50. EXR missed the scroll. Reserve held, peak 3.19 GB, no unexpected fallback. Separate accounting for DNG decode, transport and GPU work on `e450d245` plus local changes restored 50/50 in two foreground runs. EXR at 29.039 s. No source fallback or reserve breach. Second run excluded from speed comparisons due to Spotlight. Separate V1-074 Single cancellation check passed all ten steps. |
| Move, zoom and pan | No stale image or lost adjustment. Capture quick and sharp draws, native handoff and return to Library. | [Dec 18 Single](../performance-table.md#december-18-2026--neo-zoomed-library-selection) passed 100% arrow and filmstrip selection to a cold Sony from a prepared HEIC. [Cold Stage C](../performance-table.md#december-18-2026--native-dng-on-the-neo) showed all three. Stored DNG also passed. [Forced Fit eviction](../performance-table.md#december-18-2026--fit-eviction-on-the-neo) kept HEIC detail after V1-102. [V1-103](../performance-table.md#december-18-2026--releasing-sony-detail-on-the-neo) passed ordinary and forced navigation with ≥3.436 GB available after earlier reserve failures. [Navigate](../archive/briefs/v1-stabilization-2026-12-18.md#december-14--v1-064-navigate-after-import) passed both imports and pan. [Untagged Vignette](../archive/briefs/v1-stabilization-2026-12-18.md#december-18--vignette-preview) passed after the centre sampling fix. `tests/performance/grade-heavy-zoom.js`. [Dec 19 HDR zoom-out](../performance-table.md#december-19-2026--deep-clean-zoom-out-in-hdr-on-the-neo) kept the photo through a display reset and peak measurement. Check Dec 13 SDR zoom-out report at `7f352ffd`. A callback gap alone cannot prove flicker. |
| Grade interaction | First visible change, changed frames during drag, worst stall and exact settle. Goal 20–30 fps. | Heavy DSC05622 at `5d704454` reached 90/90 exact cells. [Eight of 72 sliders](../performance-table.md#historical-bloom-warning-in-the-neo-matrix) took over 200 ms to first change on that quiet run. Its matrix flags beyond 15% with a 30 ms settle floor. Keep this rule local to that matrix. |
| Clean Grain | [Six Neo edits](../performance-table.md#december-15-2026--compact-clean-grain-fit-on-macbook-neo) passed with ≥2.835 GB available. Separate first preparation from live controls. Aim for a changed picture within about 100–200 ms and no release jump at Fit, 74%, 95%, 100%, 124.1% and 165%. | `tests/performance/grade-realtime-matrix.js --denoise-sliders`. [Dec 14 hybrid](../performance-table.md#december-14-2026--hybrid-clean-grain-on-the-macbook-neo), Neo, V1-008 changes committed as `2d56994d`. After detail correction, first enable to idle 6.96 s. Fit showed 31 of 31 updates at 28.6–29.5 fps. Held and settled samples matched. First Amount feedback at 100% took 748 ms before detail correction. Confirm feel and remaining zooms in V1-031. [Sony Fit and 110%](../performance-table.md#december-14-2026--submitted-sony-frames-on-macbook-neo) passed all eight picture checks at `c37776c2`. |
| Deep Clean | Enable, change slider and apply geometry. Test ordinary and neighbourhood-heavy looks separately. | [Dec 19 zoomed switch](../performance-table.md#december-19-2026--first-deep-clean-fit-after-a-zoomed-switch-on-the-neo) on DSC00786 took 21.76 s from zoom-out to first Deep Clean Fit, then 68 ms for a repeat draw. `tests/performance/grade-high-iso-matrix.js` and `tests/deep-clean-delivery.js`. Dec 13 geometry replay recorded with `9703b209` reached 7–11.2 fps at 124.1% on DSC05622. |
| Export and Proof | Click to published file and visible Delivered view. Record format, recipe, route, identical-renderer repeats and ceiling. | [Oversized Ultra HDR](../performance-table.md#december-14-2026--oversized-ultra-hdr-on-the-macbook-neo) now refuses before rendering. [V1-062](../archive/briefs/v1-stabilization-2026-12-18.md#december-14--v1-062-early-proof) passed the early click and both settled formats. The held measurement is a correctness test only. [Integrated Neo checks](../performance-table.md#december-14-2026--integrated-sony-delivery-on-macbook-neo) passed all six CPU/GPU ceiling cases and both Proof sizes. Separate full-size Sony Proof took 95.45 s and matched the original file. [V1-011 on the Neo](../performance-table.md#december-14-2026--resized-delivery-on-the-macbook-neo) reached Canon full-size Proof in 24.88 s. The Sony 4000 px export gained reliability but cost about 3–3.5 s extra per GPU export in single checks. V1-033 stays open. Default DSC08360 JPEG at `5d704454` took 7.45 s once. The Dec 11 native Deep Clean target is about 10 s per action, ±5% noise. DSC05622 GPU JPEG at `dab48a93` took 35.81–37.03 s with network recording off. Measure Proof independently. |
| Normal RAW and batch export | About 60 s per photo including 50 MP. Time the full 20-photo queue with one output each, including RAW development and validation. | [V1-081](../performance-table.md#december-14-2026--normal-raw-export-investigation-on-macbook-neo) verified for the measured Neo recipes. [Integrated 50 MP Sony](../performance-table.md#december-14-2026--integrated-sony-delivery-on-macbook-neo) at `a097074d` and `6fbc23f3`, Dec 14. Full-size Clean Grain, guaranteed 16-bit Q100 HDR JPEG XL. In-app requests took 113–115 s, previously 285–288 s. One batch worker job took 87.84 s including RAW development, matching the original file exactly. [Dec 15 default grade](../performance-table.md#december-15-2026--default-sony-batch-and-proof-on-macbook-neo) took 25.06 s for one full-size worker output. V1-083 tracks a 1.622 GB reserve failure despite a passing repeat and exact file-backed Proof. The [Mac allocator control](../performance-table.md#december-15-2026--default-sony-allocator-control-on-macbook-neo) recovered 1.39 GB before encoding and passed in-memory Proof. Sustained reserve remains open. [GPU diagnostic](../performance-table.md#december-15-2026--sony-native-gpu-readback-on-macbook-neo) passed at 10.20 s for Clean Grain after rendering the reference first. The two test files matched each other after one correction. A separate [CPU trial](../performance-table.md#december-15-2026--sony-jpeg-xl-rounding-trial-on-macbook-neo) reproduced the original file in 81.55 s. [Live worker](../performance-table.md#december-15-2026--live-sony-batch-trial-on-macbook-neo) Dec 15 on 1bdbb76f plus instrumentation. Observed 73–76 s assisted, 119.72 s CPU. Background activity excludes timing acceptance. Full-size Proof exact, paired peak 1.937 GB. Deliberate rejection hit 1.274 GB available during CPU fallback. [Unlocked repeat](../performance-table.md#december-15-2026--batch-progress-on-macbook-neo) delivered the CPU reference with 3.865 GB available. Default grade held 3.780 GB available with Electron. Matched CPU and assisted publication at `6a429f09` took 119.00 and 76.18 s with interference. Keep the default queue separate. |
| Integrated Clean Grain delivery | Original Sony, normal queue and independent full-size Proof. Keep the strict ceiling, maps, progress and memory. | [Dec 15 Neo integration](../performance-table.md#december-15-2026--integrated-clean-grain-on-macbook-neo) at 04d4bd34 plus local changes. Cold batch 61.21 s. Fresh full-size Proof artifact 62.59 s. File, frame and both maps exact. Cancellation and Grade priority passed. [Committed controls](../performance-table.md#december-15-2026--production-clean-grain-controls-on-macbook-neo) on `b810dc4e`. 60.50 s batch, 64.48 s Proof artifact, exact file and maps. Forced refusal delivered the CPU control in 121.11 s. |
| Experimental Clean Grain delivery | Same Sony, grade and file settings. Check both maps, full-size Proof identity and simultaneous memory. | [Dec 15 combined trial](../performance-table.md#december-15-2026--combined-clean-grain-trial-on-macbook-neo) on `4d520301` plus instrumentation. CPU 119.17 s, GPU with normal correction 73.78 s, GPU with predicted correction 58.52–60.46 s observed. Minimum available 3.436 GB in the two combined passes. One earlier progress failure fixed. [Default Sony control](../performance-table.md#december-15-2026--sony-without-correction-on-macbook-neo) found 5.22 s of extra calculation without any correction. No quiet comparison or sustained qualification. |
| Bright-pixel experiment | At most 0.5 s sampling. Retain real decode, validation, Proof and all existing limits. | [Dec 15 Neo](../performance-table.md#december-15-2026--sampling-clean-grain-highlights-on-macbook-neo), `61b8b2db` plus instrumentation. Clean Grain Sony 59.74 s, Olympus 19.96 s with correction. [Committed repeat](../performance-table.md#december-15-2026--committed-highlight-sampling-on-macbook-neo) on a50d1b24, Sony 60.90 s, Canon 24.37 s. Canon 24.16 s without correction. GPU files and maps exact against GPU controls. Sampling alone 0.12–0.27 s including the default Sony. Background activity excludes timing qualification. |
| Six Clean Grain exports | Two rounds of the same three originals. Require exact files and maps, all workers counted and truthful progress. | [453b7a3c](../performance-table.md#december-21-2026--extended-production-queue-on-the-neo) 210.01 s. Six charged workers, files, frames and maps exact. Longest tile progress gap 0.734 s. Minimum available 4.209 GB. [Production](../performance-table.md#december-15-2026--six-production-clean-grain-exports-on-macbook-neo) on `bd684d5c`. All six exact in 209.77 s. Sony 60.36 and 60.87 s. Peak 2.246 GB, settled 0.965 GB, minimum available 4.209 GB. Normal system and T3 activity included. [Earlier diagnostic](../performance-table.md#december-15-2026--six-clean-grain-exports-on-macbook-neo) on `a50d1b24` plus test helper. 6/6 in 219.03 s. Sony 61.14 and 64.19 s. Peak 2.239 GB, settled 0.919 GB, minimum available 4.037 GB. No quiet qualification. |
| Production open Grade return | Two original Sony edits and saved Library pictures. | [453b7a3c](../performance-table.md#december-21-2026--sony-and-mixed-editing-endurance-on-the-neo) 58.28 and 56.00 s. Both returns passed at ≥4.381 GB available. [Dec 15 Neo](../performance-table.md#december-15-2026--open-grade-reserve-failure-on-macbook-neo) on 8da7ff9e failed reserve at 1.465 GB. Second edit did not start then. [Standard launcher](../performance-table.md#december-15-2026--verified-grade-returns-on-macbook-neo) on dc91c42a passed both returns in one session after limiting duplicate inspector storage. Exports 55.20 and 54.27 s. Minimum available 3.865 GB. |
| Sustained default RAW delivery | 20 distinct originals, one validated file each, about 20 minutes. Minimum 2 GB available throughout. | [December 23 on 5b928387](../performance-table.md#december-23-2026--default-raw-queue-and-proof-on-the-neo). 20 exact in 434.39 s, app peak 1.826 GB, minimum available 3.522 GB. Independent Sony and Canon Proof matched. Normal pressure only. [Integrated repeat](../performance-table.md#december-15-2026--paired-20-photo-reserve-check-on-macbook-neo) at 8da7ff9e. 20/20 exact in 429.43 s. Peak app 1.933 GB, minimum available 4.381 GB and secondary minimum 2.050 GB. [Dec 15 automatic queue on cb866ea7](../performance-table.md#december-15-2026--automatic-20-raw-queue-on-macbook-neo). 20/20 identical to the [CPU control](../performance-table.md#december-15-2026--twenty-default-raws-on-macbook-neo). First Sony 31.38 s, next 19 averaged 21.21 s, last file 434.33 s. CPU strips selected automatically, no GPU fallback. App peak 1.930 GB, minimum available 4.381 GB. [Matching Sony and Canon Proof](../performance-table.md#december-15-2026--automatic-raw-strips-on-macbook-neo) checked separately. Background work excludes quiet speed acceptance. Steve retained this policy for v1. V1-083 retains the [independent Sony warning](../performance-table.md#december-15-2026--sony-reserve-replay-on-macbook-neo). |
| Default Sony memory | Keep the 2 GB reserve and record both host estimates together. | [Dec 15 desktop](../performance-table.md#december-15-2026--sony-desktop-memory-on-macbook-neo), Neo at `acfc156c` plus observer. 144 normal readings, minimum available 5.240 GB. Earlier warning remains open. [Repeat](../performance-table.md#december-15-2026--production-clean-grain-controls-on-macbook-neo) on `b810dc4e` held 4.810 GB available in 155 normal readings. [Paired traces](../performance-table.md#december-15-2026--paired-pressure-readings-on-macbook-neo) explain the change of reading on warning in Grade. The original trigger remains unknown. [Default pair](../performance-table.md#december-15-2026--default-pair-after-clean-grain-integration-on-macbook-neo) at bd684d5c passed both fresh Proofs. 440 readings, minimum available 4.810 GB. |
| Batch progress | V1-082. At most 2 s between updates while tiles complete. At halfway, estimate within 25% on the stock CPU Sony. No early 100%. | [Dec 15](../performance-table.md#december-15-2026--batch-progress-on-macbook-neo) `6a429f09` verified. 1.04 s longest gap, 86 s estimated with 82.43 s remaining. Cancellation stopped at 13.41% without publishing. |
| Long editing | Repeated Library → heavy edit → save → 50 MP export. Check reserve, settled memory, pending jobs and responsiveness. | [Six edits on 453b7a3c](../performance-table.md#december-21-2026--sony-and-mixed-editing-endurance-on-the-neo) 535.51 s. Both renditions fresh at each return, queues drained. Minimum available 2.921 GB. [Both Sony returns](../performance-table.md#december-14-2026--integrated-sony-delivery-on-macbook-neo) at `6fbc23f3` passed after requiring both fresh preview captures. Peak 2.451 GB, settled 1.794 and 1.813 GB. Minimum available 3.522 GB, normal pressure throughout. Longer use remains unmeasured. |

## Neo grading replay · V1-114

[December 20 measurements](../performance-table.md#december-20-2026--heavy-grade-navigation-on-the-neo)
showed a reserve breach after zoom and an older image during pans
after Texture. The [Navigator replay](../performance-table.md#december-20-2026--post-edit-navigator-handoff-on-the-neo)
passed all 19 steps at normal pressure. The [December 21 run](../performance-table.md#december-21-2026--neo-pressure-relay-and-delivery-checks)
passed 25 steps on `749b2bad`. V1-115 recorded two [live warnings](../performance-table.md#december-21-2026--grade-memory-incidents-on-the-neo).
Both triggered reclamation after the low. Keep both reserve failures.
[Native allocation review](../performance-table.md#december-21-2026--native-grade-allocation-overlap-on-the-neo)
reduced first-pan overlap by 32 MB and repeat-pan time from 280 to
130 ms. Normal pressure passed. The smaller upload trial failed
the reserve and was discarded. The December 23 replay above caught
natural warnings on zoom and pan.
The runner bounds inspector copies to 1 MiB for the two Grade tests. V1-116 needs physical evidence for a
wider frame seen in isolated window capture. For V1-117 use the
[whole-drag results](../performance-table.md#december-21-2026--texture-from-input-to-window-on-the-neo).
[Cold Bloom on DSC05293](../performance-table.md#december-20-2026--shared-clean-grain-image-for-bloom-and-hsl)
has a separate first-use check.

Run [one continuous Grade session](../../../codebase/tests/performance/grade-workflow.js)
alongside the [fixed matrix](../../../codebase/tests/performance/grade-realtime-matrix.js).
The matrix measures individual controls after positioning. The replay keeps
the same heavy DSC05622 edits and caches. From `codebase` on the Neo run

```sh
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 .venv/bin/python tools/gpu-run-lock.py --label grade-workflow -- node tests/run-in-electron.js tests/performance/grade-workflow.js --output output/grade-workflow
```

1. Start with Clean Grain ready, Portra, Local, HSL and Detail active.
   Drag Shadows, HSL Saturation, Edge Feather, Clarity and Print Contrast.
   Report first response, whole-drag cadence and pauses separately. Flag zero
   live draws or a first change beyond the existing 200 ms slider goal.
2. Release Exposure, wheel twice and press 100%. Drag the Navigator into
   new territory, reverse, revisit and return to Fit. Repeat the Exposure
   values with a wait for exact idle before zoom. The second pass also
   has warm caches. It cannot isolate the benefit of waiting.
3. Change Film Grain and return to Fit, then adjust Halation and zoom.
   Pan immediately after Texture, return to Fit, enable Bloom and repeat
   the same Texture change and pan. No photo reopen between steps.

Use `--wide-drags` in its own output directory for V1-117. The 25-step
run adds six linear sweeps at 100%, out and back on Film Grain and
on Texture with Bloom off and on. Check for at least 30 distinct
changes per second, then compare accepted preview draws per second
across the entire drag. Check first response and gaps separately.
From `19a37117`, only linear sweeps can send the next move while
one acknowledgement is pending. Compare actual input rates. Use
the desktop memory samples and cache reclaim events on the same
timeline as the independent host readings. Preserve both readings
when the system reports pressure.
The standard 25→48 Texture gesture can send only about 17 changes/s.
Keep it for ordinary use and navigation. Avoid capture during timing.

For V1-117 add `--texture-stages` to `--wide-drags` in a separate run.
[Local and Film timing](../performance-table.md#december-20-2026--local-and-film-during-texture-drags-on-the-neo)
separates each sweep's first draw from subsequent draws. Compare medians
across both directions with Bloom off and on. The timing probe adds
readbacks. Use an ordinary wide run on the same power source for speed.

Use `--short-pans` with a separate output directory for the 23-step
V1-116 diagnostic. It replaces the two wide Texture pans with short
round trips and adds four Exposure reversals, with and without Bloom.
Measure the photo's first move, not the Navigator outline. Check for
movement over an older base separately from time spent stationary.
Allow the outline to lead while the photo holds the edit. Confirm
brightness and scale in independent captures. Leave capture off for
timing and keep the standard replay for comparisons.

`workflow.json` records trusted input times, animation-frame samples,
source requests, GPU waits and memory. First movement is relative to the
first navigation input. Times to a current grade, sharp coverage, Ready
and idle at the final position are relative to the last input. Older
coverage accumulates across the gesture and follow-up. A layer can
change its grade key at GPU submission. Report the key change and the GPU
completion separately. The coverage check
uses mounted surfaces and grade identities. It cannot detect black pixels
inside a valid surface. Timing flags are diagnostic. Missing coverage,
incomplete exact results, fallback and memory failures remain errors.
For same-state repeats investigate shifts exceeding both 15% and 30 ms
to filter ordinary matrix noise and small absolute changes. No new release
thresholds for navigation.

When the gesture hands off to navigation, end the isolated slider
measurement at the first navigation input. A missing standalone settle is
expected in those rows. The navigation must still finish on the exact edit.
Older receipts may call the entire interval a release timeout. Check the
navigation trace before diagnosing a failure. Compare the gaps between
`inputSamples` with `draws` and `activity`. A stepped slider can send far
fewer changed values than the pointer path has positions. All these
timestamps use renderer milliseconds. Subtract `timeOrigin` from the
independent memory sample's `at` before correlating it with a draw.

The normal replay now requires bounded peak evidence and no closed CPU
or GPU graph dispatch. Old `--peak-only` runs altered the renderer and
still included refinement graphs. Exclude them from app qualification.
Compare, HDR matching, retouching and delivery remain outside this replay.

[December 20 cold Bloom check](../performance-table.md#december-20-2026--shared-clean-grain-image-for-bloom-and-hsl)
on the Neo. With the shared native image, first response was 47–55 ms.
A simulated refusal still took 5.12 s. Both paths gave identical pixels.
These focused checks do not qualify the whole navigation replay.

### Investigation and retest plan

Use the [test chooser](../../../codebase/tests/performance/README.md#choosing-a-grade-test-on-the-neo)
to select a focused check. One coordinator runs it on a quiet Neo, under
the shared lock, with the user's app closed. Keep the first attempt and
record the package revision separately from the driver revision. For a
packaged replay pass `--packaged` after the driver path and point
`HDR_FINISHER_PACKAGED_EXECUTABLE` at the intended executable. Use the
normal run for verification. A shorter background wait is useful only
when reported separately from the time to a correct, sharp picture.

| Issue | What to check on the next relevant change |
| --- | --- |
| V1-115 · Scopes (warning check deferred) | Correlate host pressure with the 960 px settled and 1,200 px refinement requests on first zoom and revisit. Keep both memory readings, 2 GB reserve, app and GPU limits. Separately reopen Scopes, switch lanes and check peak data, overlays and graph freshness. The replay keeps Scopes closed. |
| V1-116 · Pan | Compare the two Texture pans. Measure old-grade coverage while moving and after release, cancelled work and sharp detail. Separate gaps in pointer delivery from gaps in movement. Check for blank pixels separately if reported. |
| V1-117 · Drag | Compare the first Exposure change back at Fit, Halation, Film Grain and Texture. Keep the input count, first change, whole-drag rate and longest gap. Use the wide sweeps to separate input gaps from renderer cost. Record Detail reuse, analysis passes and GPU wait per live frame. |
| V1-113 · Bloom | Keep DSC05293 with Clean Grain ready and HSL Feather unused. Compare first Amount, repeated Amount and Threshold. Check an interrupted first adjustment and watch for restarted work or a delay shifted to photo opening. |

The December 21 pass added separate Local Match, save, switch and reopen,
retouch, Delivered and cancellation checks. See the integrated results below.
Existing release checks still apply.

## Other platforms

| Machine | Evidence still needed |
| --- | --- |
| Windows PC · 2560 × 1440 | [Dec 16 Windows](../archive/briefs/v1-stabilization-2026-12-18.md#december-16--windows-clean-grain-and-media) CPU reference, Detail and picker functional checks passed. V1-092 passed twice after final preview rounding, from 1,540 out-of-limit channels to 0 of 4.5 million. [V1-093](../archive/briefs/v1-stabilization-2026-12-18.md#december-16--windows-delivery-reply) passed 240/240 rejection cases. [Headless PC checks](../archive/briefs/v1-stabilization-2026-12-18.md#december-16--windows-headless-pc-checks) during gaming cover CPU correctness only. [V1-094](../archive/briefs/v1-stabilization-2026-12-18.md#v1-021-and-v1-094--windows-file-protection) passed live AVIF overwrite checks on NTFS and exFAT. At `9f084128`, Dec 5 Sony/Canon exact Fit took 5.5/3.6 s. The earlier Proof path has since changed. An independent Canon AVIF Proof sample at `dd468c9c` reached 6.810 GB. [V1-015 controls](../performance-table.md#december-16-2026--windows-canon-proof-memory) reached 5.947 GB with ordinary uploads and 4.065 GB in the row trial. [Twelve saves and two Proofs](../performance-table.md#december-16-2026--windows-canon-transfer-reliability) reached 5.984 GB and 4.107 GB respectively with exact files, adding 14.11 s overall. Two socket connections subsequently failed. [Direct HTTP candidate](../performance-table.md#december-16-2026--windows-direct-row-candidate) reached 4.014 GB across six actions. [December 17 direct rows](../performance-table.md#december-17-2026--windows-canon-direct-row-qualification) passed sustained delivery and the AVIF worker. Peak 5.109 GB across the three production replays. JPEG decoded colour failed. Preserve the historical 6.810 GB peak and keep V1-014 separate. [Live JPEG XL and ISO AVIF](../archive/briefs/v1-stabilization-2026-12-18.md#december-16--windows-library-colour-and-preview-storage) passed on Windows. |
| Physical Linux · 8 GB minimum | Record hardware, display and driver. Exercise startup, Library, editing, export, warnings and actual hardware WebGPU. Treat Flatpak and Linux package startup as separate evidence. |

At defaults the Neo and Linux budget is 4 GB, Windows 6 GB. Brief peaks
may reach 4.4 and 6.6 GB respectively. Settle below 3.4 and 5.4 GB. Reserve
at least the larger of 2 GB or 10% of physical RAM. Never add GPU allocations
already counted in unified memory a second time. The module PRD owns limits.

## Taking a trustworthy sample

1. Steve, December 15. Include ordinary macOS services and T3 Code in
   real-world Neo qualification. Record activity and screen lock. Exclude
   abnormal interference from speed comparisons, and label controlled
   quiet comparisons separately. Keep every memory or correctness failure.
   Reserve the machine with one test owner. Check for active work,
   including other worktrees. Pause agent-started builds, fast suites,
   profiling and heavy CPU or disk work. Wait for Steve's app use to end.
   Never terminate his app. The GPU lock cannot isolate unrelated workloads.
2. Follow [AGENTS.md](../../../AGENTS.md) for output size, shared lock,
   launchers, fixtures, approval limits and cleanup. Driver names above
   identify scenarios. Read their catalogue entries before launching.
   `open-export-baseline-campaign.cjs` already takes the shared lock per
   launch. Do not nest another lock around it.
3. Match build, machine, power state, image, recipe, zoom, window, route,
   cache state and instrumentation. Where a timing lacks a tolerance, propose
   one and record why before measuring. Keep existing tolerances unchanged.
4. Record machine, date, commit, workload, observed range, sample count,
   first/settled result, memory, fallback and evidence link in the
   [performance table](../performance-table.md). Mark interference and
   missing coverage explicitly. A contaminated sample cannot certify speed.
   Investigate genuine correctness and memory failures independently.
5. Compare like with like on the same machine. Optimise only a measured
   contributor to the whole wait. Follow the manual review rule for an
   unexplained out-of-tolerance result. Keep measurements within tolerance.

## December 21 Neo performance pass

**Memory follow-up through aefe8525.** [Rows 3–9, 14 and 16](../performance-table.md#december-21-2026--shared-memory-checks-on-the-neo).
At e8c16cab all 19 Grade steps and both default RAW Proofs passed.
Deep Clean used 300 MB less at peak than the 453b7a3c replay. The
traced warning still failed reserve. With separate transfer release
the native Sony backend peak fell 574 MB, but 1.396 GB was available
at a warning near the end of upload. Resized exports passed both caps.
Library Single passed. First scroll showed 49/50 and 50/50 unchanged.
Keep V1-083, 115 and 118–120 open. The earlier sustained run stands
only for its tested revision.

**Rows 4–6 · V1-031.** Steve's [manual check on ba2c37d4](../performance-table.md#december-21-2026--cold-and-warm-zoom-during-editing-on-the-neo)
accepted the warm transition. Keep his cold 2.9 s hold separate from
the [controlled replay](../performance-table.md#december-21-2026--cold-zoom-and-film-handoff-on-the-neo).
On the Neo, b3f13b4e and 752e0c15 draw the requested Clean Grain
patch before exposing more of the photo. A missing base no longer
forces a full Fit first. When the pre-enable base was present,
the fix removed stale frames at similar time to exact. A large jump
can still hold the current picture for several seconds.

With f16ec934 the current Deep Clean Fit can survive a downstream
edit. Last scripted stock to exact fell from 7.66 to 5.17 s. The
whole switch through Fit was within the 5% timing tolerance. The run
without Film cost about as much. Keep exact rendering and existing
[memory limits](../../product/modules/memory-and-caches.md). No new
zoom pyramid or mandatory wait on enable. The Neo had normal pressure
throughout. V1-083 and V1-115 still need natural warning evidence.

Grouped development checks through 31e5cb2a. [Node](../../../codebase/output/neo-pass/cold-node.log)
2,025 passed, one skipped. [Python](../../../codebase/output/neo-pass/cold-python.log)
5,734 passed, 117 skipped. Both phases reported the Starlette
TestClient deprecation. Inventory check passed. The keyboard probe
exercised two stock previews, Escape, Enter and source replacement
during cold preparation. A selection just after filtering still
waited 7.96 s. The Tone startup fix passed both live clipping checks.
Candidate qualification and other machines remain separate.

**Accepted for v1.** Steve tried the Neo development build at
`4941b5a7` on December 21 and accepted the current zoom and Film Look
experience. No repeat requested for that decision. Keep the remaining
slider feedback, SDR flicker and Navigator reversal checks separate.
The session did not establish individual frame rates or warning recovery.

One owner from b719442e, development builds only. Carry forward named Neo
controls where the path is unchanged. Preserve the original failures.
For cold and warm actions without another timing rule, investigate changes
over 15% and 30 ms to exclude ordinary variation. Keep the existing 5%
Deep Clean rule. Record first presentation separately from readiness.

- [x] 7 · [Cold method switch and resident Fit](../performance-table.md#december-21-2026--neo-cold-fit-and-sdr-zoom). [Heavy geometry and live controls](../performance-table.md#december-21-2026--one-deep-clean-native-pass-on-the-neo) measured separately.
- [x] 2, 8 · [Sony cold and repeat, visible Proof](../performance-table.md#december-21-2026--native-jpeg-and-visible-proof-on-the-neo). Native 24 MP tested separately from resized 42 MP. Keep the earlier peak and warning.
- [x] 1 · Three launches and missing backend passed.
- [x] 3 · [Single and scrolling](../performance-table.md#december-21-2026--library-single-and-camera-dng-on-the-neo). All 50 appeared. Keep isolated initial gap and V1-119 reserve failures.
- [x] 8 · [Saved Sony transfer and independent deliveries](../performance-table.md#december-21-2026--resized-sony-memory-and-recording-on-the-neo). Keep physical wait and warning open.
- [x] 4–6 · [Heavy replay and Compare](../performance-table.md#december-21-2026--continuous-grade-and-compare-on-the-neo) and [24 Amount gestures](../performance-table.md#december-21-2026--intermediate-clean-grain-on-the-neo). First zoom still slow to sharp. Rate and reserve shortfalls remain. V1-116 panel check pending.
- [x] Scopes, lane changes, overlay, Local Match, retouch and [geometry](../performance-table.md#december-21-2026--deep-clean-geometry-and-live-guides-on-the-neo). V1-120 reserve failed. First live feedback restored by reusing confirmed dimensions.
- [x] 9, 15–16 · [20 distinct sources and external Proof](../performance-table.md#december-21-2026--default-raw-remap-on-the-neo). First queue failed reserve on photo 15. Second passed with exact files. No new warning in that run.
- [x] 17 · [Clean Grain references](../performance-table.md#december-21-2026--stock-cpu-progress-and-clean-grain-references-on-the-neo). Normal CPU and production progress, publication and cancellation passed. Forced extra encode missed ETA.
- [x] 10–14 · Same-machine controls reviewed. Current 3ded8c50 tests supersede the Dec 15 Sony and Olympus colour references. Production 60.97 s, independent full Proof and both maps matched. Canon unchanged. Production b810dc4e
  covered the earlier original, independent full Proof, frame and both maps.
  The 4d520301 trial and a50d1b24 sampling comparison remain historical.
  No revival or candidate claim for either. Production 453b7a3c covers
  six files, all workers and progress. 453b7a3c covers both saved returns.
  None uses the resized GPU workspace. See the named rows above.
- [x] 18 · [Integrated replay](../performance-table.md#december-21-2026--integrated-editing-on-the-neo) on 5268b289. One 50 MP return, continuous Grade, retouch, save and cancel. Extended checks on 453b7a3c include two Sony edits, six mixed edits and 12 zoom cycles. No sustained hours-long session.
- [x] 5–7 · Earlier retirement in compact Grade. [Clean Grain](../performance-table.md#december-21-2026--clean-grain-window-replacement-on-the-neo) peak 3.046 → 2.791 GB. [Deep Clean](../performance-table.md#december-21-2026--deep-clean-input-lifetime-on-the-neo) 3.091 → 2.977 GB. Exact native comparison, variable release times. Preserve the 1.270 GB warning.
- [x] Grouped verification, machine gaps and [single hands-on pass](../briefs/v1-stabilization.md#one-physical-pass-for-steve).

Checks above mark coverage, including explicit gaps. They do not certify
all targets. Baseline b719442e. Local product changes through 453b7a3c. Record
the actual tested code for each group, including diagnostics on top of
the named parent. No broad qualification sweep or package.

On 5268b289 the [zoomed photo switch](../../../codebase/output/neo-pass/switch.log) took 7.39 s to the next exact Fit. Cold Deep Clean Fit 29.00 s, resident 9 ms. See the integrated entry for sampling limits.

Grouped checks on that code passed 7,820 with 118 skips. Node 2,013 passed and one skipped, desktop 73 passed, Python 5,734 passed and 117 skipped across both phases. FastAPI and Starlette emitted a deprecation warning. Updated eight Mac test timings. Windows navigation, physical Linux and the final candidate still require their own runs.

### Approved extended checks on 453b7a3c

The 12-cycle endurance accounting correction is 96610725. Deep Clean
input retirement and bounded inspector storage are cde6b34a. Clean Grain
windows and shared reservation checks are 453b7a3c. Focused replays
used those changes together before commit. The extended queue, two Sony
edits, six mixed edits and grouped checks ran on committed 453b7a3c.
The earlier 20-source queue, independent Proof and navigation replays
retain the separate tested revisions above.

[Focused tests](../../../codebase/output/neo-pass/reclaim-tests.log) passed
92/92. Grouped verification passed 7,825 with 118 skips. [Node](../../../codebase/output/neo-pass/reclaim-node.log)
2,018 passed, one skipped. [Desktop](../../../codebase/output/neo-pass/reclaim-desktop.log)
73 passed. [Python](../../../codebase/output/neo-pass/reclaim-python.log)
5,681 parallel and 53 serial passed, 117 skipped. Same Starlette
test client deprecation warning. All 466 inventory files agree.
Keep the pressure incidents open. Do the [single hands-on pass](../briefs/v1-stabilization.md#one-physical-pass-for-steve)
and separate PC and physical Linux work before drawing hardware conclusions.
