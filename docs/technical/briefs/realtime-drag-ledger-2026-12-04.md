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
| + Film Grain hybrid lookup (uncommitted, validating; 11:07 run) | 20.2 | 5.3 | 8.4 | 10.0 |
| + Texture compact band (prototype, awaiting Steve's crop review) | — | 4.8–4.9* | 7.5–8.1* | 10.1–10.3* |
| Target | 20–30 | 20–30 | 20–30 | 20–30 |

\* Texture prototype was measured on `ac1ab079` without the grain change;
combined numbers not measured yet.

Picture time at 74% is about **200 ms**; the target is 33–50 ms.

## Estimated cost per module (Steve's grade, current route)

GPU milliseconds per live picture. "Bounded" = the tile route enabled by
`ac1ab079`. Timestamp passes overlap, so rows are estimates and do not add up
exactly. **Bold** = biggest remaining items.

| Module / step | Fit | 74% | 100% | 124% | How we know | Status |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| **Native HSL selection** (wide Feather; Exposure invalidates its input, rebuilds ~13 MP at 74%) | small | **46** | **28** | ? | split-pass timestamps, bounded (halo-measure) | Untouched since Step 1. Next candidate. |
| **Film + finish, without grain** (includes Halation, print/finish) | ? | **~21** | **~11** | ? | grain-disabled control (film-grain-fast/native) | Halation not isolated on bounded route yet |
| Halation alone | ? | ? | ? | ? | only a stale whole-frame ablation: 112/105 ms on the old slow route | **Not measured on current route** |
| Film Grain | ~33 → ~0 (Fit 12→20 fps) | 34 → ~11 | 14 → ~5 | ~0 | old vs hybrid Finish timestamps | Hybrid validating |
| Detail family (Texture + Clarity tiles) | ? | 32 | 19 | ? | split-pass, bounded | |
| Texture alone | ~8 | ~23 → ~0 | ~14 → ~0 | ~21 → ~0 | current vs compact vs off whole-picture gaps | Prototype built; needs Steve's crop OK, then parity work and commit |
| Global Clarity map (×8 multiscale) | ? | ? | ? | ? | — | **Not measured** |
| Clean Grain tile application (warm) | <1 | 2–3 | 1–3 | 1 | split-pass | Cheap during other sliders |
| Clean Grain own sliders (Amount/Size) | 4–9 s settle, no live picture | | | | matrix | Accepted for now ("denoise can be slower") |
| Input, encode, preparation, scheduling (CPU) | | ~49 | ~50 | | trace: input 21, encode 15, prep 13 | Not GPU; revisit after GPU items |
| Tile halo overdraw | n/a | 21 MP processed for 4.8 MP shown | | | halo-measure | 216 px halo = HSL 77 + Detail 76 + Halation 60 |
| Locals / Brush, Tone Equalizer, Bloom | ? | ? | ? | ? | — | Not measured; Tone EQ flat on this grade |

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
| Dec 4 | Texture: compact half-grid band (11 px support vs 76) | Texture cost ≈ Texture off; finer look | Prototype; awaiting Steve's crop review | `codebase/output/texture-redesign/` |
| Dec 4 | Film Grain: exact shader optimizations | No gain | Dropped | film-grain-fast handoff |
| Dec 4 | Film Grain: neutral-dye cache | Fit faster, native slower (7.5→5.8 at 100%) | Dropped (patch kept) | `film-grain-fast/neutral-dye-candidate.patch` |
| Dec 4 | Film Grain: spektrafilm-like rank model | Fast, but moves specks past HDR look limit | Crop-page option only | `film-grain-fast/review/` |
| Dec 4 | Film Grain: 8-level exposure lookup, full atlas (Steve's idea) | Fit 12→19.5; native slower (computing missing atlas pixels during drag) | Superseded (patch kept) | `film-grain-fast/lookup-atlas-candidate.patch` |
| Dec 4 | **Film Grain: hybrid lookup** (atlas where it fits, small on-demand memo for big views) | Validation run 11:07: Exposure 12.3→20.2 / 4.6→5.3 / 7.5→8.4 / 8.7→10.0 fps; Grain Amount 19.9→19.9 / 5.3→6.0 / 9.6→9.7 / 19.9→19.2; peaks 3.56 GB / 1.42 GiB; grain parity, spatial parity, 90-cell matrix pass | Validating (crops, Python left) | `film-grain-fast/native/` |
| Dec 4 | Film Grain: fold two Film passes into one | Agent crashed mid-test (timeout) | Unfinished (patch kept) | `film-grain-fast/native/fused-experiment-frontend.patch` |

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

## Next, in order (update as we go)

1. Finish validating and commit the Film Grain hybrid.
2. Texture compact band: Steve's crop review → parity work → commit.
3. Measure the **unknowns** on the current route in one profiling pass:
   Halation alone, Clarity map, Locals, Bloom, and the Fit breakdown.
4. Native HSL selection (46 ms at 74%): the biggest known item.
5. Re-measure the combined build and refill the tables above.
