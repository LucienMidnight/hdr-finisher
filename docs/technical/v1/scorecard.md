# V1 performance scorecard

[Current work](status.md) · [Measurement history](../performance-table.md) · [Memory rules](../../product/modules/memory-and-caches.md) · [Grade drag ledger](../briefs/realtime-drag-ledger-2026-12-04.md)

**Candidate results are pending.** The examples below are historical leads.
Use the release recipe on the named commit. Keep earlier results in the
measurement history. Update this page with the latest comparable result and
link to that row. Use a separate row for each machine and workload.

## MacBook Neo · primary development and acceptance

A18 Pro, 8 GB unified memory, 1408 × 794 points at 2×. Measure action to the
first correct picture and to the exact settled result separately.

| Workflow | What to establish | Starting evidence and check |
| --- | --- | --- |
| Cold launch and quit | Time to usable window, backend health and clean exit. Include missing backend. | `tools/check-startup-lifecycle.cjs` covers lifecycle. Add the usable-window observation separately. |
| RAW open | First usable picture and exact Fit. Separate cold from repeat. | DSC08360, default, `5d704454` Dec 10–11, one exact Fit at 3.97 s. `tests/performance/open-export-baseline.js`. |
| Library scroll and Single | Correct photo and grade, no missing visible rows, frame or main-thread gaps ≤250 ms in the quick check. | [Dec 14 mixed v1 folder](../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo), 8 GB Neo at `f3e0e913`. One 50/50 background survey. All five first-screen misses recovered. EXR appeared at 29.623 s, just before scrolling. No GPU fallback. Peak 2.89 GB, minimum available 3.95 GB, main-thread block 61 ms. [JPEG XL source checks](../briefs/v1-stabilization.md#v1-072--jpeg-xl-source-colour-on-the-neo) passed. Steve retained the untagged EXR warning. [Foreground](../briefs/v1-stabilization.md#december-14--foreground-library) at 7f7ab165 showed 45/50, then 50/50 with local fixes. The repeat at `06a5e457` reached 49/50. EXR missed the scroll. Reserve held, peak 3.19 GB, no unexpected fallback. Separate accounting for DNG decode, transport and GPU work on `e450d245` plus local changes restored 50/50 in two foreground runs. EXR at 29.039 s. No source fallback or reserve breach. Second run excluded from speed comparisons due to Spotlight. Separate V1-074 Single cancellation check passed all ten steps. |
| Move, zoom and pan | No stale image or lost adjustment. Capture quick and sharp draws, native handoff and return to Library. | [Navigate](../briefs/v1-stabilization.md#december-14--v1-064-navigate-after-import) passed both imports and pan. Untagged Vignette remains red. `tests/performance/grade-heavy-zoom.js`. Check Dec 13 SDR zoom-out report at `7f352ffd`. A callback gap alone cannot prove flicker. |
| Grade interaction | First visible change, changed frames during drag, worst stall and exact settle. Goal 20–30 fps. | Heavy DSC05622 at `5d704454` reached 90/90 exact cells on a quiet run. Its matrix flags beyond 15% with a 30 ms settle floor. Keep this rule local to that matrix. |
| Clean Grain | Separate first preparation from live controls. Aim for a changed picture within about 100–200 ms and no release jump at Fit, 74%, 95%, 100%, 124.1% and 165%. | `tests/performance/grade-realtime-matrix.js --denoise-sliders`. [Dec 14 hybrid](../performance-table.md#december-14-2026--hybrid-clean-grain-on-the-macbook-neo), Neo, V1-008 changes committed as `2d56994d`. After detail correction, first enable to idle 6.96 s. Fit showed 31 of 31 updates at 28.6–29.5 fps. Held and settled samples matched. First Amount feedback at 100% took 748 ms before detail correction. Confirm feel and remaining zooms in V1-031. [Sony Fit and 110%](../performance-table.md#december-14-2026--submitted-sony-frames-on-macbook-neo) passed all eight picture checks at `c37776c2`. |
| Deep Clean | Enable, change slider and apply geometry. Test ordinary and neighbourhood-heavy looks separately. | `tests/performance/grade-high-iso-matrix.js` and `tests/deep-clean-delivery.js`. Dec 13 geometry replay recorded with `9703b209` reached 7–11.2 fps at 124.1% on DSC05622. |
| Export and Proof | Click to published file and visible Delivered view. Record format, recipe, route, identical-renderer repeats and ceiling. | [Oversized Ultra HDR](../performance-table.md#december-14-2026--oversized-ultra-hdr-on-the-macbook-neo) now refuses before rendering. [V1-062](../briefs/v1-stabilization.md#december-14--v1-062-early-proof) passed the early click and both settled formats. The held measurement is a correctness test only. [V1-011 on the Neo](../performance-table.md#december-14-2026--resized-delivery-on-the-macbook-neo) reached Canon full-size Proof in 24.88 s. The Sony 4000 px export gained reliability but cost about 3–3.5 s extra per GPU export in single checks. V1-033 stays open. Default DSC08360 JPEG at `5d704454` took 7.45 s once. The Dec 11 native Deep Clean target is about 10 s per action, ±5% noise. DSC05622 GPU JPEG at `dab48a93` took 35.81–37.03 s with network recording off. Measure Proof independently. |
| Normal RAW and batch export | About 60 s per photo including 50 MP. Time the full 20-photo queue with one output each, including RAW development and validation. | [V1-081](../performance-table.md#december-14-2026--normal-raw-export-investigation-on-macbook-neo) open. Already-open Sony with Clean Grain and guaranteed Q100 16-bit JPEG XL HDR took 285–288 s at `b20e83b0`. [One photo through the batch worker](../performance-table.md#december-14-2026--sony-batch-worker-comparison-on-macbook-neo) took 231.74 s current and 98.77 s experimental with identical output. No 20-file measurement. V1-082 tracks the progress gap. |
| Long editing | Repeated Library → heavy edit → save → 50 MP export. Check reserve, settled memory, pending jobs and responsiveness. | [Three tiles](../performance-table.md#december-14-2026--three-clean-grain-delivery-tiles-on-macbook-neo) at `b20e83b0` passed both 50 MP JPEG XL returns. App peak 2.551 GB, settled 1.797 and 1.858 GB. Minimum available 3.694 GB. No warning in 2,718 samples. Full-size CPU exports took 285–288 s. Timing observations only. Endurance remains separate. |

## Other platforms

| Machine | Evidence still needed |
| --- | --- |
| Windows PC · 2560 × 1440 | Re-establish each relevant row on the agreed build. At `9f084128`, Dec 5 Sony/Canon exact Fit took 5.5/3.6 s. The earlier Proof path has since changed. An independent Canon AVIF Proof sample at `dd468c9c` reached 6.810 GB. See V1-014/015 for good-card and memory checks. |
| Physical Linux · 8 GB minimum | Record hardware, display and driver. Exercise startup, Library, editing, export, warnings and actual hardware WebGPU. Treat Flatpak and Linux package startup as separate evidence. |

At defaults the Neo and Linux budget is 4 GB, Windows 6 GB. Brief peaks
may reach 4.4 and 6.6 GB respectively. Settle below 3.4 and 5.4 GB. Reserve
at least the larger of 2 GB or 10% of physical RAM. Never add GPU allocations
already counted in unified memory a second time. The module PRD owns limits.

## Taking a trustworthy sample

1. Reserve one quiet machine with one test owner. Check for active work,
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
