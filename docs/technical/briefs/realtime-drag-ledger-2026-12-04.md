# Realtime Grade drag ledger

Started December 4, 2026. Branch `research/unified-multiscale-grade`.
This is the single running record for the drag-speed work. **Update it every
time something is tried, measured, kept or dropped** (parent session and every
delegate). Timings that ship also go into `docs/technical/performance-table.md`.

**Target:** 20–30 fps (33–50 ms per picture) while dragging any Grade slider on
the MacBook Neo (A18 Pro, 8 GB), everything on, at Fit / 74% / 100% / 124%.
Preview = Export, no visible drafts. Limits that never move: 4.0 GB whole app,
2 GiB GPU, 1000-nit ceiling, Proof = Export byte identity, Clean Grain gates.

**Reference grade:** Steve's DSC05622.ARW saved grade (recipe kept local at
`codebase/local-test-media/recipes/steve-DSC05622.json`, never committed).
Driver: `tests/performance/grade-peak-fit-speed.js`. Noise rule: a change
counts only if it is more than 15% **and** more than 30 ms per picture.

## Where we are (Exposure drag, Steve's grade)

| Build | Fit | 74% | 100% | 124% |
| --- | ---: | ---: | ---: | ---: |
| Before Peak Fit fix (`09184f2b`) | 12 fps | 1.7 | 2.0 | 3.4 |
| Peak Fit fix (`ac1ab079`, committed) | 12.3 | 4.6 | 7.5 | 8.7 |
| + Film Grain hybrid lookup (`307861a5`) | 20.2 | 5.3 | 8.4 | 10.0 |
| + Texture compact band, rebased on Film Grain | 20.0 | 5.5 | 8.3 | 10.2 |
| Target | 20–30 | 20–30 | 20–30 | 20–30 |

The same-session-protocol baseline on `30783d22` for this Texture comparison
was 20.1 / 5.2 / 8.4 / 9.7 fps. None of the Exposure changes cleared the joint
timing threshold. The Texture drag itself went from 20.0 / 5.7 / 9.0 / 15.7
to 20.0 / 10.0 / 16.5 / 20.0 fps, clearing the threshold at 74% and 100%.
Both Fit replays are the existing reduced route, not export-parity results.

Exposure picture time at 74% is about **180 ms** with compact Texture.
The target is 33–50 ms.

## Estimated cost per module (Steve's grade, current route)

MacBook Neo, current bounded `307861a5`, warm Exposure drag with Steve’s
saved grade. GPU milliseconds per changed picture unless noted otherwise.
Pass timestamps overlap and the table uses estimates of forward GPU time.
The rows are not all additive, especially Texture within Detail. The timing-only
module-off controls change the grade and can change the route.
See `codebase/output/module-costs/report.md` for sample counts, controls,
the joined Chromium trace and confidence.

| Module / step | Fit | 74% | 100% | 124.1% | How we know | Status |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| **Native HSL selection** | 5 | **42** | **26–28** | **17–18** | Split and normal command timestamps, main picture only | Largest at native zoom. 11 MP of tiled selection at 74%. Exact shared native coverage was refused there and at 100%. |
| Halation alone | ~2.6 | ~4.7 | ~2.2 | ~1.4 | Extract and blur timestamps plus same-Finish-shader blend subtraction | Halation-off also disables split Film, so whole-picture ablation does not isolate it. |
| **Other Film / Finish**, without Halation or Grain | ~4 | **~18** | **~9** | **~6** | Same compute shape with Halation blend and Grain math bypassed, plus Scan | Includes print/finish. Combined Finish + Scan with both enabled is ~33 ms at 74%, excluding the separate Halation map passes. |
| Film Grain | ~1 | ~11–12 | ~5–7 | ~2 | Same-Finish-shader subtraction and Grain-off control | Hybrid shipped in this branch. Warm calculation only. |
| **Detail tiles**, including the old wide Texture | 3.5–3.6 | **29–31** | **18–19** | **~12** | Split and normal command timestamps | Reference Detail-family total. Includes applying Clarity, not its shared map build. |
| Old wide Texture share of Detail | ~1 | ~15 | ~10 | ~7 | Texture-off differential | Reference estimate includes the effect of the wider tile footprint. |
| Compact Texture analysis and pack | Not isolated | **1.90** | **2.62** | **0.52** | Nine warm replays of captured tile rectangles, with trivial pack subtracted | Isolated GPU stage at `ac1ab079`, not an exclusive slice of the full drag or a new Detail-family total. |
| Global Clarity map | 0.6 | 6.3 | 6.3 | 6.5 | Fit inline map, native ×8 build including its prefix | Rebuilt on most Exposure updates. |
| Locals / Brush | 0.5 | 2.5 | 1.5 | 1.1 | Local pass timestamps with cached masks | No spatial Detail of its own on this grade. |
| Bloom | ~8 | ~8 | ~8 | ~8 | Prefix and pyramid timestamps | Excludes the blend already timed in Scan. |
| Tone Equalizer | 0 | 0 | 0 | 0 | Flat nodes, packed enable flag off. Neutral toggle as timing control. | An active curve was not timed. |
| Clean Grain tile application (warm) | 0.5 | 1.8 | 1.1 | 1.8 | Cached apply pass timestamps | Excludes source copies and cold solve. |
| Clean Grain own sliders (Amount/Size) | 4–9 s settle, no live picture | — | — | — | Earlier matrix | Accepted for now (“denoise can be slower”). |
| Final composite + canvas copy | ~0.5 + 0 | ~2.5 + 3.6 | ~1.3 + 2.0 | ~0.8 + 1.3 | Composite timestamps and isolated copy-fence minus empty-fence | Fit writes directly to its canvas. |
| Input, encode, preparation, scheduling | — | ~43 renderer CPU / ~131 not running | — | — | 21 steady pictures, three Chromium traces, ~170 ms cadence | CPU overlaps GPU work. Final submit to fence ~132 ms, not a separate CPU charge. Observer is not physical display feedback. |
| Scheduled work, old → compact (MP) | 1.10 → 1.10 | 17.09 → 15.17 | 10.24 → 8.32 | 7.23 → 5.50 | Matched Exposure replay after Film Grain, excludes auxiliary maps | 216 → 148 px composed logical halo. Visible work stayed 1.10 / 4.81 / 2.63 / 1.71 MP. Shared Clarity support remains outside the tile halo. |

## What has been tried

| Date | Idea | Result | Status | Evidence |
| --- | --- | --- | --- | --- |
| Dec 3–4 | Step 1: wide HSL Feather frame map | Faster HSL Feather/Saturation drags | Kept (committed); Steve's crop review still open | `codebase/output/step1-wide-maps/` |
| Dec 4 | Step 2b: display-resolution level at 74% | Faster, but HDR look off (ΔE ITP 22–62 vs limit 3) | Reverted | `codebase/output/step2b-display-level/` |
| Dec 4 | Step 3: 74% collapse (Clean Grain cache planning) | Fixed intermittent 1.4 fps | Kept `09184f2b` | `codebase/output/collapse74-final-b/` |
| Dec 4 | Half-resolution live picture at 74% | 15.8 fps but HDR look off (ΔE 4.3 vs 3) | Reverted | halo-measure notes |
| Dec 4 | Faster Dragging toggle / forced 768–1024 px drafts | No live picture at all on this grade | Dropped | halo-measure notes |
| Dec 4 | 32 px tile halo cap (allocation only) | 5.6→5.9 fps, within noise; risks seams | Dropped | halo-measure notes |
| Dec 4 | Strict per-stage caps (HSL 30, Texture 24, Halation 28) | Halo still 84 px; different picture | Dropped | halo-measure notes |
| Dec 4 | Removing Denoise during drag | No repeatable gain at 100% | Dropped | halo-measure notes |
| Dec 4 | **Peak Fit on bounded tile route** | 74% 1.7→4.6, 100% 2.0→7.5, 124% 3.4→8.7 fps | Kept `ac1ab079` | `codebase/output/peakfit-bounded/` |
| Dec 4 | Texture: compact half-grid band (11 px support vs 76) | Texture cost ≈ Texture off; finer band | Steve accepted the crops | `codebase/output/texture-redesign/` |
| Dec 4 | Texture: combine compact band with Film Grain hybrid | Native Texture drag 5.7 → 10.0 fps at 74%, 9.0 → 16.5 fps at 100%; no significant Exposure cadence change. Saved grade peak 3.340 GB / 1.209 GiB. Native odd-frame parity, both Proof routes and Canon/Sony Clean Grain pass. | Feature branch only; Fit gate below still open | `codebase/output/texture-redesign/production/` |
| Dec 4 | Texture: render native Grade tiles before reducing to Fit | Real Canon RAW: finished HDR Fit 0.131/2.882 mean/p99.9 ΔE ITP vs GPU export and 0.203/2.978 vs CPU. Current reduced Fit was 2.538/38.220 vs GPU. Native-first took 1.29 s vs 88 ms including readback. | Picture gate passes on this RAW; live speed does not. Experiment kept out of live Grade. | `codebase/output/texture-redesign/production/fit-real-raw.log` |
| Dec 4 | Film Grain: exact shader optimizations | No gain | Dropped | film-grain-fast handoff |
| Dec 4 | Film Grain: neutral-dye cache | Fit faster, native slower (7.5→5.8 at 100%) | Dropped (patch kept) | `film-grain-fast/neutral-dye-candidate.patch` |
| Dec 4 | Film Grain: spektrafilm-like rank model | Fast, but moves specks past HDR look limit | Crop-page option only | `film-grain-fast/review/` |
| Dec 4 | Film Grain: 8-level exposure lookup, full atlas (Steve's idea) | Fit 12→19.5; native slower (computing missing atlas pixels during drag) | Superseded (patch kept) | `film-grain-fast/lookup-atlas-candidate.patch` |
| Dec 4 | **Film Grain: hybrid lookup** (atlas where it fits, small on-demand memo for big views) | Validation run 11:07: Exposure 12.3→20.2 / 4.6→5.3 / 7.5→8.4 / 8.7→10.0 fps; Grain Amount 19.9→19.9 / 5.3→6.0 / 9.6→9.7 / 19.9→19.2; peaks 3.56 GB / 1.42 GiB; grain parity, spatial parity, 90-cell matrix pass | Kept `307861a5` (all checks passed) | `film-grain-fast/native/` |
| Dec 4 | Film Grain: fold two Film passes into one | Agent crashed mid-test (timeout) | Unfinished (patch kept) | `film-grain-fast/native/fused-experiment-frontend.patch` |
| Dec 4 | App overhead (~50 ms/picture: input, encode, preparation): read-only investigation | Not 50 ms of CPU work: a mix of real work, waiting and how 'shown' is timed; ~40 ms mixed on the bounded route, unmeasured on current build. Electron 43.4 / Chromium 150, no harmful flags found. Quick wins estimated 0–8 ms each (start next picture sooner, redraw fewer controls during drag, cheaper warm preparation). Cannot reach 20–30 fps alone | Report done; needs a pointer-to-display trace before any change | `codebase/output/app-overhead/report.md` |

### Final hybrid validation, December 4

MacBook Neo, 1408 × 794 points at 2× DPR. The saved-grade replay settled
exactly in 16/16 gestures. Only Fit Exposure cleared the joint timing
threshold on this replay. The matched 90-cell matrix settled exactly in
90/90 cells in 324.3 s versus 376.9 s at `ac1ab079`. At more than 15% and
more than 30 ms, faster/slower counts were 30/1 for cadence, 25/3 for first
draw, 19/14 for longest drag gap, and 22/2 for release to exact. The largest
settle slowdown was Clean Grain Size at 124.1% (1.23→6.18 s, including a
5.12 s Fit solve/cache span). One 100% Exposure drag took 557 ms for its
first update versus 165 ms. The matrix peaked at 3.488 GB whole app and
1.394 GiB GPU allocator, below the unchanged caps.

Fast suites, the test catalogue, Film Grain GPU/CPU parity, exact spatial
parity, both Clean Grain gates, and Proof=Export on GPU and forced CPU
passed. Decoded HDR peaked at 999.909 nits. All 12 tone-band readings and
24 review crop files matched the preceding atlas, so the review was left
in place. Validation changed no app or test code. Receipts are in
`codebase/output/film-grain-fast/hybrid-validation/`.

### Compact Texture qualification, December 4

The 84 isolated Detail cases, CPU odd-origin viewport, Clean Grain marked
sites on Canon and Sony, and the dedicated Direct/Tiled comparison passed.
That comparison reads each submission before the browser can replace it
and is RGB byte-exact on an odd 385 × 257 frame at tile sizes 255, 256 and
512 with both Portra and Velvia. The older screenshot-based driver saw an
automatic Grade redraw on both the base and the feature worktree.

On IMG_0114.CR2 with Global and Local Detail, the finished GPU/CPU
comparison was 0.087/0.217 mean/p99.9 ΔE ITP in HDR and 0.014/0.055 ΔE 2000
in SDR. Pre-encode HDR reached 1000 nits without exceeding it, decoded HDR
reached 983.104 nits, and Proof equalled Export byte for byte independently
on GPU and forced CPU. These are Mac checks.

The matched 90-cell matrix compared by cell key against the latest hybrid
Film Grain run. All 90 reached the intended preview tier, in 332.6 s versus
324.3 s. At more than both 15% and 30 ms, faster/slower counts were 1/0
for steady intervals, 7/9 for first picture, 3/5 for the longest drag gap
and 2/10 for release to Ready. Eight slower releases were at Fit, including
the biggest outlier, Clean Grain Small (3.14 → 7.04 s). These are single
gestures, not confirmed regressions. The matrix peaked at 3.610 GB app
and 1.397 GiB GPU versus 3.488 GB and 1.394 GiB. Evidence:
`codebase/output/texture-redesign/production/matrix-keyed.json`.

## Next, in order (update as we go)

Agreed with Steve, December 4 (after the per-module profile,
`codebase/output/module-costs/report.md`):

1. ~~Film Grain hybrid~~ done `307861a5`.
2. ~~Texture compact band~~ merged (`aa20773e`). Fit-vs-export gap on the
   Canon Detail case (mean 2.53 / p99.9 38.2 ΔE ITP) is identical with the
   old Texture (measured on `30783d22`:
   `codebase/output/texture-redesign/production/fit-baseline-old/run.log`),
   so it is a pre-existing reduced-Fit limitation, not caused by Texture.
   Tracked as its own item below.
3. **HSL** (42 ms at 74%, and 77 px of the 216 px tile border). Cheaper
   selection plus a smaller border; a smaller border speeds every module.
4. **Clarity map** (~6 ms every zoom, rebuilt on most Exposure moves):
   skip rebuilds when the dragged slider cannot change it; then its apply
   share inside Detail.
5. **Film finish** without grain/Halation (~18 ms at 74%).
6. Rough projection at 74%: 174 → ~160 (Texture) → ~110–120 (HSL) →
   ~90–100 ms (Clarity, Finish). 20–30 fps (33–50 ms) at 74% will need a
   bigger change in how much of the photo a drag processes, with preview
   still equal to export (half-res and display-res drafts failed the HDR
   look check). Design that after step 3.
7. App overhead quick wins (0–8 ms each) once GPU items shrink.
8. **Fit preview accuracy** for strong Detail grades (pre-existing): reduced
   Fit grades a smaller source instead of reducing the finished native
   result. Native-first Fit passes the picture gate but took 1.29 s vs
   88 ms. Needs a fast route that keeps Fit = export.
