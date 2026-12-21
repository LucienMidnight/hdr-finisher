# Preview performance harness

## Choosing a Grade test on the Neo

For a slowdown that appears as edits accumulate, start with the
[continuous Grade replay and investigation plan](../../../docs/technical/v1/scorecard.md#neo-grading-replay--v1-114).
It owns the command, photo, gesture order, timing definitions and limits.
The Mac diagnostic is registered in [the catalogue](../../../docs/technical/test-catalogue.md).
It runs separately from the everyday tests and the focused release selection.

| Question | Use |
| --- | --- |
| What happens if I change Exposure and zoom immediately, pan after Texture, or go back to Fit? | [grade-workflow.js](grade-workflow.js) keeps one 19-step edit history including each first attempt. |
| Which control is slow at a fixed zoom? | [grade-realtime-matrix.js](grade-realtime-matrix.js) isolates controls. Its positioning and recipe resets change the starting conditions. |
| Do the graphs keep up while visible? | [Live-scope replay](#grade-live-scope-replay). Collapsed graph work after navigation needs the continuous replay too. |
| Does the first Bloom adjustment stall before the compact image exists? | [DSC05293 cold case](../../../docs/technical/performance-table.md#december-20-2026--first-bloom-with-clean-grain-on-the-neo). The heavy replay has already used HSL Feather. |

For the cold Grade handoff use `grade-heavy-zoom.js --cold-film` with
`--input output/test-photos/gpu-raw/DSC05293.ARW` after verifying the shared
copy. Use the shared GPU lock, the Electron runner and a separate output
per pass. The initial method is Clean Grain at 886%. Check the first and
repeated 869% → 582% moves, then 43.7%. Deep Clean goes to 49% and Fit.
Programmatic stock changes at 0.5, 1.5 and 3 s after the filter stage
exercise a running reduction. A foreground cancellation after input,
a stale or uncovered zoom, or a changed centre crop on returning to Fit fails.
The test records time from the final zoom input and includes all work from
the Deep Clean switch to the selected stock at Fit. Use `--no-cover` to
invalidate only the old base metadata behind a verified current patch.
Use `--no-film` to keep the same timing without stock edits. A separate
`--idle-enable` checks the first visible view, status, background build and
return to Fit after a zoomed Deep Clean enable. These are diagnostic options.

For a flash on a small pan after an edit, run the same driver separately
with `--short-pans`. It keeps the first two wide pans, replaces the two
Texture pans with two short round trips each, and repeats those gestures
after lowering and restoring Exposure with Bloom off and on. Check for
movement on an old whole image, all reversals and the centred finish.
First movement times the photo. The Navigator outline can move earlier.
Use independent window capture to verify actual pixels. Keep this 23-step
diagnostic separate from the standard 19-step comparison.

For V1-117 run separately with `--wide-drags`. This adds six straight
1.5 second sweeps at 100%, out and back on Film Grain (28 to 98)
and Texture (25 to 95) without and with Bloom. Verify at least 30
distinct values/s in each direction before interpreting throughput.
All six wait for exact completion. The original gestures still run,
now with warm caches. Use the standard run to assess first use.

Add `--texture-stages` to `--wide-drags` for a separate GPU timing run.
The adapter must support timestamp queries. Each Texture row saves its
raw passes and reports `stageMs` for accepted interactive draws in order.
Separate `first` from subsequent draws. Compare medians in both directions.
Local includes spatial analysis between candidate and mask mix. Film
includes Halation, the combined finish and grain pass, and Scan.
Do not add Film to its components. Each pass receives only the advance
of the latest completion time in queue order. These are estimates on
overlapping hardware. Keep uninstrumented runs for user-visible waits.

Use a fresh output directory per run. Keep `workflow.json` and the launcher
log together, including failures. Preserve the first run when repeating.
The replay requires bounded peak evidence and rejects hidden graph
dispatch. The older `--peak-only` experiment is retired.

## High ISO Grade matrix

From `codebase`, on the 1408 × 794 MacBook Neo test window:

```sh
.venv/bin/python tools/gpu-run-lock.py --label high-iso-matrix -- \
  node tests/run-in-electron.js tests/performance/grade-high-iso-matrix.js
```

The driver uses both curated Sony RAWs or one with `--photo DSC05622.ARW`.
It starts from an ungraded RAW, measures the first High ISO Fit picture,
then replays the four Denoise sliders, Exposure and Clarity at Fit and 100%.
Native pan, return to Fit and both halo checkbox directions are separate
actions. `--output` overrides `output/performance/high-iso-matrix.json`.
Settle is release to the exact visible picture, while `readyMs` also waits
for the viewer and edit queue to settle. Live cadence counts changed GPU
pictures observed at refresh, not display scanout. This does not test
pixel parity or High ISO delivery.

Add `--geometry --neighbourhood --guide-samples --settled-hash` to compare
Deep Clean with the HSL, Detail and Bloom recipe. Use `--zooms Fit,124.1`
and `--filter "Luminance|Clarity"` for the focused replay. The Apply clip
can change as the panel settles. Compare both the initial capture and
the one before first input at the same bounds. Keep the actual first
change and release timestamps separate from the diagnostic screenshots.
The 124.1% digest covers the full visible tiled texture.

## Saved Peak Fit drag replay

Save the local DSC05622 edit document, without a surrounding `desired` wrapper,
as `codebase/local-test-media/recipes/steve-DSC05622.json`. That directory is
git-ignored. The driver skips if the recipe is absent and uses the curated
DSC05622 RAW from the machine photo folder, verified by hash. It never opens a
personal sidecar or writes the local recipe. From `codebase` on the Mac:

```sh
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 TMPDIR=/tmp .venv/bin/python tools/gpu-run-lock.py --label peakfit-speed -- node tests/run-in-electron.js tests/performance/grade-peak-fit-speed.js --output output/peakfit-speed.json
```

Use `--unbounded` for a separate run of the previous Peak Fit route. Use
`--matrix` to replay the standard Grade recipe with Peak Fit on, without a
local document. Add `--grain` to replay Film Grain Amount or `--texture` to
replay Texture as well, and `--clarity` to replay Clarity across zero.
Use `--clarity-probe` in separate GPU-timestamp runs with and without
`--clarity-off` to estimate the Clarity build and apply shares during Exposure.
The probe adds work and is not used for cadence comparisons. Add `--hsl` for Global HSL Saturation and Hue, or
`--hsl-feather` for Global HSL Feather.

Use `--film-finish` for Exposure, Print Contrast, Film Grain Amount, Halation
Amount, Bloom Amount and Scan Sharpening. Bloom Amount and Scan Sharpening
move across a substantial part of their range. Add
`--filter '^74/(print|bloom)/'` for a subset by zoom/control/repetition.
With `--matrix`, use `--matrix-photo IMG_0114.CR2` to apply the matrix grade
to a different curated RAW and `--matrix-mask composed` to replace its Local
mask. `--no-film-checkpoint` disables pre-Film and Finish reuse without
disabling the Grain cache.
For diagnosis, `--film-probe` adds Print Contrast and records named passes,
render/compute extents, copy extents and queue fences. Optional
`--film-ablation grain`, `--film-ablation grain-halation` and
`--film-ablation bloom-blend` bypass just that shader work while retaining
the launch shape. These runs intentionally change pixels. Do not use them
for picture approval or cadence comparisons.
The driver restores the saved grade after each drag.
The JSON records visible drag cadence and release to
exact Ready. Compare on the same machine and viewport. The 90-cell matrix
also authors the reference’s Film Grain pattern seed when using `--baseline`. Pixel parity is checked
separately by `tests/grade-peak-fit-parity.js` (optional `--steve` for the local
recipe).

## Grade live-scope replay

On the MacBook Neo, `grade-realtime-matrix.js --scope-study` replays Exposure
and Halation at Fit, 74%, and 124.1% with scopes collapsed and with each scope
mode open. Run it through the shared lock and the Electron runner shown above.
Use separate `--output` directories and point the second take's `--baseline`
at the first take's `matrix.json`. Do not run CPU suites during the measurement.
The report separates scope cadence, input-to-scope paint opportunity, matched
picture-to-scope lag, and release-to-settled scope. The JSON also carries
sample/readback, binning and canvas times and both memory peaks.

## Controlled grain revision comparison and stage profiling

From `codebase`, use the shared lock and the reusable DSC01287 test copy:

```sh
.venv/bin/python tools/gpu-run-lock.py --label grain-parent --minutes 4 -- node tests/run-in-electron.js tests/performance/stacked-raw-latency.js --part comparison --revision e61a3a88 --output output/performance/grain-ab/A1.json
.venv/bin/python tools/gpu-run-lock.py --label grain-draft --minutes 4 -- node tests/run-in-electron.js tests/performance/stacked-raw-latency.js --part comparison --revision 4e84549e --output output/performance/grain-ab/B1.json
.venv/bin/python tools/gpu-run-lock.py --label grain-stages --minutes 4 -- node tests/run-in-electron.js tests/performance/stacked-raw-latency.js --part stages --scope-benchmark --output output/performance/grain-ab/stages-after.json
```

`--revision` serves the exact Git blobs of the three production files changed
by `4e84549e`; the report records their hashes and requires every interception
to occur. It does not change the checkout. This isolates that commit against
its parent, not arbitrary revisions with other changed production files.
Interleave A/B order, keep photo, grade, harness and preferences equal, and
retain all repeats, including failures. `comparison` does six native Fit drags
and zooms 50%, 100%, 50%, Fit, 100%, Fit. Each launch has a disposable profile;
the source and sidecar are hashed before and after and never saved.

Reports include one-second available-RAM/load/process samples and start/end
process CPU/RSS snapshots. Correlate `system[].at` with each action's
`wallStartedAt`. Frame timing uses `completedAt` only when
`currentAtCompletion` is true; final frames must also have `accepted.exact`.
Subtract `startedAt` and, for release-to-settled, `releaseMs`. Submission alone
is not completion or a measured physical display scanout.

`stages` records one Fit drag, 100%, 50%, Fit, a renderer CPU profile, CPU
histogram build/draw durations, source requests, and named GPU-pass timestamps.
The probe is diagnostic-only and replaces the ordinary overall GPU timestamps
in that disposable page. On tile GPUs, pass timestamp intervals can overlap:
do not sum their raw durations. Attribute the GPU completion path using each
ordered pass's positive end-time increment over the largest previous end,
starting at the first pass's start. These increments are not exclusive engine
times. Readback mapping includes queued GPU work, not just transfer; concurrent
source requests and CPU/GPU stages must not be added into a fictitious total.

Use `--scope-revision 4e84549e` for old-scope application timing. With
`--scope-benchmark`, the same actual analysis buffer is evaluated by old and
current scope implementations after warmup, alternating order for nine pairs
of two calls. It requires identical complete payload JSON before timing.
`--part cadence` separately drives three 1.5-second Fit edits at display cadence
with native pointer-down/up, avoiding Playwright's per-move round-trip pacing.
It is synthetic capacity evidence, not a replacement for the native drag.

Run the app, install the browser-test dependency with `npm install`, then run:

```powershell
npm run test:performance -- --url http://127.0.0.1:8000
```

The default matrix covers deterministic EXR and TIFF fixtures in fast, high-quality, and forced no-WebGPU modes with 30 timed adjustment repetitions followed by 100 settled changes for memory/cache stability. Add a local Apple HDR HEIC without committing it:

```powershell
npm run test:performance -- --inputs tests/fixtures/blender_linear_rec2020.exr,tests/fixtures/hdr_headroom.tiff,"<photosRoot>/HDR Test Images/IMG_6705.HEIC"
```

Reports are written to `output/performance/preview-performance.json`. Use `--enforce` only on the named benchmark workstation; other machines should retain the report for relative comparison.

## GPU local-adjustment sprint

The Luma opacity/feather and live-scope benchmark records isolated changes,
30-event rapid drags (including opacity direction reversals), presentation-order
guards, mask request counts, CPU mask time, transport, scheduler
queue delay, GPU submission/presentation, optional GPU timestamp queries, scope
freshness/content fingerprints, draft-local scope payloads, stale cancellation,
browser, adapter, fixture, and active resolutions:

```powershell
npm run test:gpu-local-adjustments -- --url http://127.0.0.1:8000 --phase phase0
npm run test:gpu-local-adjustments -- --url http://127.0.0.1:8000 --phase phase1
npm run test:gpu-local-adjustments -- --url http://127.0.0.1:8000 --phase phase2-final
node tools/playwright_gpu_parity.js test-pattern output/performance/gpu-local-phase2-parity --local-luma-only
```

Generated JSON is written below `output/performance/`. Durable conclusions and
the exact percentile method belong in local maintainer QA notes.

## Viewport-Bounded GPU Preview

Plan and limits: `docs/product/archive/Viewport_Bounded_GPU_Preview_PRD_2026-10-01.md`.
Every driver opens projects in a disposable session and never saves them. Run
Electron drivers one at a time with `HDR_FINISHER_ELECTRON_WINDOW_SIZE=2560x1440`.

Preview versus export (PRD 4.6). Captures the preview at 100% for three regions
per lane, renders the same edit document through the export pipeline before
encoding, and reports the section 4.1-4.3 statistics. `--enforce` exits
non-zero when an approved limit is exceeded; `--set path=value,...` applies
in-session edits to isolate a module:

`--match` runs GPU Match before `--set` edits. `--sdr-darkening-check` with
`--match --lanes sdr` disables the existing locals' SDR grades and adds a
neutral full-coverage -1 EV local in the disposable session. The reference
records above-white Detail/local stage counts in the captured regions, and
the driver requires actual highlight recovery. This is a controlled clipping
regression case, not the project's saved local configuration. See
[native matched-SDR evidence](../../../docs/technical/archive/viewport-phase3-matched-sdr-native-evidence-2026-10-02.md).

```powershell
node tests/run-in-electron.js tests/performance/preview-export-compare.js `
  --project <file.hdrfinisher> --output output/performance/review/<run>/compare.json
```

Limitations to keep in mind when reading its report:

- The fixtures choose the tiled route at native zoom and are captured on that
  route. If another project chooses Direct, picture readback requires a tiled
  capture; the app's choice and the capture route are both recorded.
- The preview side of a mask is a readback from the renderer
  (`readLocalMaskRegion`): the value each local pass sampled for the frame on
  screen, before opacity, drawn through the same shader function the local
  passes use. It covers masks from the backend and masks made on the GPU, and
  is taken on the route the app chose (`chosenRouteMasks`) as well as on the
  tiled route. The value is unrounded and the export's mask is 8-bit, so the
  reported difference can include up to half a level of the export's rounding.
  A mask that could not be read back fails the mask verdict.
- An 8-bit presentation target cannot represent less than one level, which
  near black is several percent of luminance. On such a target (the format
  names itself `8unorm`) a pixel whose largest channel difference from the
  export is at most one level of the preview's display encoding does not count
  against the tone limits (PRD 4.1). It stays in the population as a pixel
  inside the limits. `median`, `p99` and `max` remain what was measured;
  `judged` and the verdicts are what counts, and `eightBitRule` says how many
  pixels the rule covered. A float target is judged as written.

Full-size Proof versus export on a real project (PRD section 3), by file hash:

```powershell
.venv\Scripts\python.exe tests\performance\proof_export_identity.py `
  --project <file.hdrfinisher> --out output/performance/review/<run>/proof-identity.json
```

Zoom worst cases. `zoom-cycle-profile.js` times Fit, magnified zooms and pans,
split into source requests, masks and scopes; a `wheel:<percent>` entry in
`--zooms` rolls the wheel there. Point `HDR_FINISHER_SOURCE_CACHE_DIR` at an
empty folder to time a photo whose reduced levels have never been built.
`source-tile-transfer-probe.js` splits one 100% view's source fetch into
backend time and byte transfer. `--idle 2500` pauses after each zoom in so the
whole-source store for panning is resident before the pans, as it is in use;
without it the pans measure the fetch route.

Section 6 baseline. `zoom-after-edit-review.js` covers zoom after a mask edit,
`heavy-project-long-session.js --fresh-work --minutes 5 --idle-minutes 0`
covers strokes, feather release, slider drags, pan and Match,
`raw-import-baseline.js` covers the wait after import, and
`summarize-viewport-baseline.js --out <summary.json> <reports...>` reduces them
to counts, medians, p95 and maxima.

Soft masks (PRD 5.1). `soft_mask_fuzz.py` compiles random brush, gradient and
path masks exactly and as the small bitmap the renderer stretches, and records
the true difference beside the backend's verdict; the rule in
`backend/hdr_finisher/mask_softness.py` was calibrated on it and
`tests/test_mask_softness.py` runs a small version. `soft_mask_survey.py` does
the same for the masks of a real project:

```powershell
.venv\Scripts\python.exe tests\performance\soft_mask_fuzz.py `
  --out output/performance/review/<run>/soft-mask-fuzz.json --count 60 --seed 11
```

Fixtures. `make_four_mask_fixture.py` builds the owner's four-mask case from a
RAW (and `--locals 50` the scaling case) under the git-ignored
`local-test-media/viewport/`. `peak-readout-review.js` records what the scope
panel reports as Peak at Fit and 100% with the peak option off and on.

Phase 2 keeps the owner's 1% peak limit. The panel reports a bounded estimate
in both checkbox states; the historical driver/API names remain for baseline
comparison. `tests/editing-peak-bounded.js` checks maximum peaks and robust
anchors for both lanes: no whole source above a 1,600 edge, no source-patch
budget above four million pixels, and no mask bitmap above that pixel budget.
It also checks that measurement leaves the accepted picture and its resources
alone. An optional `--reference-nits` enforces the 1% HDR peak limit against an
independently measured CPU reference:

```powershell
node tests/run-in-electron.js tests/editing-peak-bounded.js `
  --project <file.hdrfinisher> --reference-nits <exact-peak> --output <report.json>
```

Export/Proof warnings are checked by `tests/test_peak_accuracy.py` and
`tests/test_proof_export_identity.py`, including cached Proof requests with
different estimates. Full-size Proof keeps encoded export identity; reduced
Proof does not compare its smaller rendition against a native editing estimate.

Phase 3's Sharpen filter regression compares the actual GPU kernel against
export's CPU three-box blur, including small-image boundaries and radius
transitions, in both lanes:

```powershell
node tests/run-in-electron.js tests/sharpen-blur-reference.js `
  --output <report.json>
```

This synthetic filter check does not replace `preview-export-compare.js` or
its unchanged picture tolerances. The primary as-saved repair, remaining
four-mask outliers and three alternating timing pairs are recorded in
[phase 3 Detail evidence](../../../docs/technical/archive/viewport-phase3-detail-evidence-2026-10-02.md).

`tests/neutral-color-grading-reference.js`, through the same Electron wrapper,
is a tiny CPU/GPU regression for signed near-black colours, neutral wheel
identity and active grading. It opens no project. The follow-up evidence
records a single HDR-centre fixture comparison resolving the two outliers.

`tests/mask-raster-reference.js`, through the Electron wrapper, checks GPU
path/brush tiles against CPU masks, including a native-coordinate hard-edge
regression and exact Bezier vertices. It opens no project. The first tile
implementation and one enforced fixture capture are recorded in
[phase 3 mask evidence](../../../docs/technical/archive/viewport-phase3-mask-evidence-2026-10-02.md).

`tests/luma-region-reference.js` checks aligned source regions against the
existing whole-source GPU luminance mask for narrow/reduced feather and
inversion. It opens no project. Follow it with a chosen-route picture capture
and the bounded-peak check when changing the source/measurement contracts.
`tests/luma-region-routing.test.js` (Node) checks which lane/working-space
regions may supply that mask: HDR, and SDR only when its source is the ACEScg
scene picture.

`tests/local-grade-reference.js` checks production local parameters and the
actual local shader against CPU export for curves, wheels and opacity in both
lanes. `tests/performance/phase3-local-route-smoke.js` makes one local curves/
wheels edit and one native zoom in a disposable fixture session; it is a route
and timing observation, not an export comparison or long-session test.
`--lane sdr` runs it in the SDR lane; each action records analytic region/tile
texture counts and bytes, alongside how many backend
mask-tile requests it made. The `tiled-render` stage in its report carries
`encodeMs` beside `durationMs`; the difference is the wait for the GPU. See
[zoom transfer evidence](../../../docs/technical/archive/viewport-phase3-zoom-transfer-evidence-2026-10-02.md).

`tests/performance/match-candidate-review.js` presses Match once in a
disposable session and records the backend's stage timing, the recipe and
the CPU-measured quality. `--renderer gpu` (the app's default), `cpu`, or
`verify`, which renders every GPU candidate on the CPU as well and reports
the largest luminance difference; verify timings are not Match timings.
`tests/test_sdr_match_remote.py` covers the bridge and its CPU fallback with
a stand-in page. See [Match evidence](../../../docs/technical/archive/viewport-phase3-match-evidence-2026-10-02.md).

The local-route smoke also waits for an actual new settled GPU scope, checks
the loaded 512-edge GPU navigation overview, rejects a stale auxiliary render,
and asserts no CPU scope/navigation-preview requests during the two actions.
See [auxiliary-view evidence](../../../docs/technical/archive/viewport-phase3-auxiliary-evidence-2026-10-02.md)
for one-operation timings and their limits; these are not session medians.

`tests/mask-raster-reference.js --shared` checks one brush/path texture shared
across tiles through the local sampling shader against CPU masks, including
a native hard edge. `tests/luma-graph-region-reference.js` checks regional
union/intersect/subtract/nested masks against both CPU export and whole-source
GPU results with unequal leaf opacity and feathering. Both use the Electron
wrapper and compact synthetic sources, without opening a project.
`preview-export-compare.js --luma-graph` makes a disposable union of an existing
luminance local and path mask so native picture/mask comparison exercises the
regional graph route. It requires those two leaf types in the source project.
See [regional mask evidence](../../../docs/technical/archive/viewport-phase3-regional-mask-evidence-2026-10-02.md).

Adding `--orthogonal` to the shared shape reference expands it to 300 cases,
including all quarter-turn/flip combinations and their native hard-boundary
permutations, against CPU masks rasterized in source space then transformed.
`tests/sharpen-blur-reference.js --texture` compares the shared three-box
Texture kernel against CPU export using float32 intermediates; its default
mode checks Sharpen's half-float high/remainder packing. Native picture
comparisons separately cover Texture's production half-float channels.

`tests/performance/editing-peak-diagnostic.js --project <fixture> --set
hdr.detail.clarity_amount=100 --output
<report>` forces the bounded Peak measurement on a disposable edit state and
records candidate patches, source halo, processing bound and refusal. It also
accepts `--without-locals` to isolate a global grade; `--set` paths must name
the actual document fields, such as `hdr.detail.sharpen_amount=200`. It does
not render a CPU export or save the fixture. See
[Texture/peak evidence](../../../docs/technical/archive/viewport-phase3-texture-peak-evidence-2026-10-02.md).

`tests/detail-control-reference.js` checks 72 compact global/local Detail
control cases in HDR/SDR with production half-float intermediates against CPU
`apply_detail`, before output colour conversion. `preview-export-compare.js
--local-set detail.texture_amount=100,opacity=0.35` modifies the existing path
local in the disposable session, in all requested lanes; `--local-type`
selects a different leaf type. Neither tool saves the fixture.

`phase3-local-route-smoke.js --zoom-sequence 100,150,50,200,100` records each
zoom after its queued pan/refinement work settles. Optional `--roi-parity`
at a 50% step captures whole-GPU and region-GPU outputs and evaluates the
approved picture metrics through the existing Python reference helper.
This same-scale A/B is not a CPU-export or cross-scale continuity sign-off.
See [Detail/zoom evidence](../../../docs/technical/archive/viewport-phase3-detail-zoom-evidence-2026-10-02.md).

`tests/gradient-transform-reference.js` checks shared GPU linear-gradient masks
under all quarter-turn/flip permutations, both source aspects, inversion and
two midpoint pairs against export's geometry-fixed masks. It opens no project.

`tests/luma-graph-region-reference.js --sdr-base` exercises the independent
HDR scene-region loader with deliberately different SDR picture pixels, then
compares its graph masks to CPU and whole-source GPU results. In the native
comparison, `--require-scene-region` asserts that a bounded native HDR region
and GPU scene-qualified masks were actually used, and `--match` fits SDR to
the HDR grade first. See
[SDR scene-mask evidence](../../../docs/technical/archive/viewport-phase3-sdr-scene-mask-evidence-2026-10-02.md).

`tests/neutral-color-grading-reference.js` includes signed HDR input through
the actual base pipeline as well as isolated grading. Run with the Electron
wrapper. `detail-precision-diagnostic.py --project <disposable capture> --x
<native x> --y <native y> --output <report>` stops the reference pipeline
before full-frame Detail and compares full precision, half rounding and early
clipping on a 129x129 native patch; it requires isolated Sharpen. It never
saves its input. `detail-band-probe.js` reads an already cached GPU Detail
texel at `--x/--y` after native zoom in a disposable session. These diagnostic
tools explain the signed HDR repair recorded in the Detail/zoom evidence.

`zoom-block-continuity.js --project <fixture> --output <report>` selects the
app's 100% and 50% tiled routes, reads bounded visible rectangles and compares
aligned blocks in display-linear light: 16x16 native pixels against 8x8
screen pixels at 50%. It requires DPR 1, one presentation pixel per screen
pixel and exact 2:1 dimensions, and waits for queued zoom/pan work, scopes and
highlight anchors. `--lanes hdr,sdr`, `--set <path=value,...>` and
`--without-locals` support unsaved isolation. The unchanged typical limits
apply to averaged blocks, without a pixel-wise eight-bit exemption. Raw
float readbacks and frame metadata stay beside the report; fixture hashes
are persisted even on failure. Run through the serialized Electron wrapper.
This is GPU cross-scale continuity, not CPU-export sign-off. See
[cross-scale evidence](../../../docs/technical/archive/viewport-phase3-zoom-continuity-evidence-2026-10-02.md).

`gradient-transform-reference.js` now covers 640 cases including Fan extremes,
rotations/flips, inversion and both source aspects. It compares CPU export's
masks to the shared regional GPU route and asserts identical Fit GPU coverage.
The native driver supports `--local-type linear_gradient --local-set
mask.gradient_fan=1 --require-gpu-gradient` for an unsaved picture/mask export
comparison that refuses CPU fallback. The nested regional graph fixture also
uses maximum negative Fan. See
[gradient Fan evidence](../../../docs/technical/archive/viewport-phase3-gradient-fan-evidence-2026-10-02.md).

`tests/brush-feather-reference.js` checks GPU painted-peak feathering against
CPU masks in 804 cases, including Shift Edge, random pressure/erase, orthogonal geometry,
index crops and large 1,024/1,600/3,200-pixel bitmaps. Run through the Electron
wrapper with `--output <report>`, then run
`.venv/Scripts/python.exe tests/performance/brush_feather_qualification.py <report>`
to add native three-times-scale qualification results. The fixtures are retained
for repeated inspection; `--qualification` runs this step automatically. The
actual GPU R16 texture is sampled where captured, rather than an ideal R8
bitmap. The six large cases have direct reference coverage
and are excluded from the native-scale fuzz. The production classifier's GPU
rounding allowance is used, with the existing three-level trial unchanged.

`gradient-transform-reference.js` now includes 320 index-crop gradient/hard
brush/path cases, for 960 total. `phase3-local-route-smoke.js --brush-stroke
--brush-feather --zoom-sequence 100,200` records picture/scope latency, CPU mask
requests, GPU bitmap admission and navigation/latest-scope guards. The stroke
is an unsaved scripted edit; it is not a trusted-pointer drag benchmark.
Final settlement now waits for pending/exact automatic-anchor work and the
render coordinator to drain. Each row also retains `firstSettlement` and
first-feedback events so a provisional current-generation picture cannot
silently stand in for the later replacement. This is observation only;
automatic-anchor routing and the accepted owner deferral remain unchanged.
`preview-export-compare.js --require-gpu-brush` additionally refuses a capture
whose first brush uses CPU fallback; unsupported/narrow masks can legitimately
fail that route assertion. Use the ordinary comparison to judge their pixels.

The October 3 [brush/crop evidence](../../../docs/technical/archive/viewport-phase3-brush-crop-evidence-2026-10-03.md)
and [exit audit](../../../docs/technical/archive/viewport-phase3-exit-audit-2026-10-03.md)
distinguish passing reference/native checks from unmet performance and GPU
coverage. Phase 3 remains open.

The [continuation evidence](../../../docs/technical/archive/viewport-phase3-continuation-evidence-2026-10-03.md)
records the six-box luminance repair, actual authored-SDR fixture, outer-path
forms, live Fan feedback and repeated costs. `preview-export-compare.js
--local-type path --local-set 'mask.feather_mode="outer_boundary",mask.feather=0.05'
--require-gpu-path --enforce` checks native GPU outer-path use and the existing
picture/mask/Peak limits. `brush-pack-benchmark.js --output <report>` isolates
byte packing in alternated repeated A/B runs. `heavy-project-long-session.js
--fresh-work --skip-match --minutes 0.5 --idle-minutes 0.5 --pan-lane hdr`
replays unique inputs with trusted native navigation clicks in a fresh session;
the default pan lane is SDR. It never saves the fixture. `--skip-match` only
omits the owner's accepted Match from that ordinary-edit replay; it changes
neither the product nor the driver's default Match coverage.

`heavy-project-long-session.js --budget-gb 0.75` applies a reduced GPU budget
only to that disposable session, after opening the fixture. It exercises
cache eviction and recovery without changing the owner's saved settings.
The driver now requires its final idle checkpoint to have a current ready
picture, no pending GPU/scope/anchor work, no page errors and no allocator
over-budget debt. Use a positive idle interval when testing eventual drain.

`heavy-project-drag-review.js --only mask_shift_edge --samples 3` covers Shift
Edge in both lanes; add `--native` for 100% rather than Fit. Zoom preparation
is excluded. These are trusted slider drags with current picture/scope
settlement, not a pixel-agreement or GPU-route assertion.

## Grade 0.9.2 diagnostic

`grade-release-sweep.js` runs through `tests/run-in-electron.js`, with
`HDR_FINISHER_ELECTRON_WINDOW_SIZE=2560x1440`, under the sprint's shared
`D:/AI/AI Projects/HDR Finisher Tool/gpu-run.lock` directory. Acquire that
folder atomically, write branch/time to owner.txt, and release after **one**
batch. Never overlap another worker's run.

Use `--batch hdr-tone --samples 3`, substituting any `data-group` from
index.html; `--only <regex>` restricts reruns to changed controls.
`--list --batch inventory` captures runtime controls in five Local mask and
three Retouch modes (and stock variants in the current driver). Output overwrites
`output/performance/grade-0-9-2/`; completed rows survive later failures.
The driver stops a batch after 14 minutes. It never saves a project.

Supply `--input <disposable photo>`; the default is the reusable
`output/test-photos/grade-24mp.tiff` (6000x4000, resized from DSC00264's
existing test-photo copy). TIFF timings do not qualify RAW reconstruction.
Each ordinary control is exercised at Fit and 100%, with three changed/reset
pairs and three Exposure-reference trials before, during and after reset.
Tiled texture signatures cover nine 32px patches; Direct Fit uses compositor screenshots. They detect changes and reset
identity but do not establish visual correctness or preview/export agreement.
A no-change signature needs prerequisite/content investigation, not an
automatic product-bug verdict. Unsupported/disabled controls remain explicit
coverage gaps. Drag presentation counts are observations, not scanout FPS.
The JSON keeps raw timings, prerequisites, typed entries, reset values,
errors and adapter/source/viewport metadata; this diagnostic has no automatic
release-pass exit status. Review coverage and the sprint limits separately.

Current timings separate on-screen exact settlement (`ms`) from completion of
deferred background catch-up (`drainedMs`). Earlier reports without
`latencyContract` include that catch-up in `ms`, so they are conservative upper
bounds, not a comparable before/after baseline. Typed failures recorded before
the percentage-readout fix stay visible; a passing unit regression does not
silently replace the missing app rerun. `summary.json` distinguishes responding
controls from controls that satisfied every measured condition.

Special `--batch curves` and `--batch match` cases exercise authored curve
points and the real SDR Match/revert action. They were implemented but were not
run before the sprint's measurement allowance expired. Retouch settings require
a visible defect and independent repairs before no-change results can be judged.

Run `.venv/Scripts/python.exe tools/grade_sweep_summary.py` to rebuild summary.json and timings.csv from the completed/partial batch reports.

The capped November 11 handback retains the named raw files in
`output/performance/grade-0-9-2/raw-results.zip`, with hashes in
`evidence-manifest.json`. Summary, CSV, complete inventory, conditions,
qualification and checks are also retained separately. The archive keeps the
exact original reports (including invalidated runs) when a worktree is retired;
extract its members beside summary.json to follow the source filenames.

For a serialized plan, use `.venv/Scripts/python.exe tools/run_grade_batch.py <plan.json>`.
The plan is an array of argument arrays, for example
`[["--batch","hdr-tone","--samples","3"]]`. The controller uses atomic
`os.mkdir`, checks its owner token during the driver, and yields the lock
between batches. Do not substitute PowerShell `New-Item` for atomic acquisition:
three simultaneous W1 launches passed that existence check on November 11;
those reports were invalidated. The os.mkdir contention check had exactly one
winner among eight processes on the shared drive. Use only one plan controller.

`--profile` retains request/GPU-stage and anchor-dispatch records for each
Exposure reference. It also repeats Exposure three times without another tool
edit, and measures it with Denoise disabled or all repairs disabled, before
restoring the fixture. The ordinary reset restores Amount/Opacity to its
starting value; it does not mean the tool is disabled. Compare these conditions
separately. Profiling adds observations, without changing the settlement clock.

### W10 completion review

`--followup` gives W10 a separate 90-minute actual lock-held graphics ledger,
including startup and shutdown. Earlier reports used an 85-minute measurement
ledger plus a five-minute launch reserve; the final controller uses actual
held time instead, so launch overhead cannot exceed that reserve unnoticed. Keep a `--label w10-...` on every batch. Continue using the
atomic controller and the same main-checkout output folder. The controller
yields the GPU for 15 seconds after every batch; waiting for another worker
does not consume GPU time. Never run two controllers for the same worker.

Follow-up coverage adds timed Crop/Rotate Apply gestures, Exposure Bands
add/remove/keyboard/drag, wheel-pad/reset gestures and RAW lens re-development.
Hidden wheel fields select their range tab first. Invisible controls remain
Untested until their prerequisites are supplied. A rotation draft cannot be
judged with the ordinary settled-picture wait; measure through Apply instead.
RAW imports use one disposable photo copy with autosave off, and wait for the
import generation to complete (re-development preserves the session ID).

Content-sensitive colour/sharpening reruns use the repeated 6000x4000
`grade-colour-chart.tiff`; photo timings remain separately labelled.
Superseded source-tile/Denoise 409s are retained in the raw reports and
classified as expected cancellation; unknown errors stay open. Slowing
another action requires both a rise over 25% and a rise over 20 ms.
`grade_sweep_summary.py --update-docs` rebuilds the table without calling a
missing measurement a product failure. Response signatures do not establish
visual quality or export/Proof agreement.

The default W10 Film continuation checks the four targeted Fit controls first
(including the actual Push/Pull segments and a percentage readout), then all
visible native Film values. Use `--respect-only` on a focused Film rerun to
honour `--only` and `--zooms` without that expansion. `--batch commands` times
Undo/Redo and Tone reset/bypass; `--batch hsl-authoring` checks Custom channel
creation/deletion and picker modes. These are state/picture-response checks,
not visual-quality sign-off. The marked-photo Retouch rerun separates Inpaint,
Heal and Clone at three visible defects and uses Standard Inpaint for Hardness.

`w10-fixtures.json` records hashes and generation recipes. W1's exact original
TIFF was not retained; W10's freshly resized TIFF is not an identical timing
baseline. `w10-triage.json` preserves a decision for every retained no-change
row. Keep the W1 archive and failed driver attempts; use the latest qualified
row for the measured value, and keep failed later reruns visible as gaps.

The W10 result folder also retains `w10-normalized-percentage-evidence.json`:
a hashed excerpt of W9's existing Denoise run confirming 70% -> 0.7. This is
reused evidence, not additional W10 GPU time; W10 separately confirmed Film's
44% entry and real Push/Pull segments. Normal grade edits intentionally hide
the Local mask preview, so reset diagnostics compare photograph to photograph.
The 24 MP HDR pattern/low-knee probe makes SDR Start observable. A native
Sharpen Radius probe must cross the quantized kernel boundary (2.2 rather than
0.8 -> 1.34, which both choose 3x3 boxes). These are fixture corrections, with
no change to app processing or acceptance tolerances.

### W11 HSL / Match investigation (November 11)

`--batch hsl-selection --followup` measures Show selection with the built-in
Red channel (nonempty selection), without running the picker-authoring cases.
It waits for a decoded overlay and records hide/restore time and request times
separately. The existing `hsl-authoring` case restores an empty Custom recipe
before Show selection; do not treat its state-only check as visible-selection
qualification. Neither case establishes overlay pixel/export agreement.

Match accepts `--match-exposure .15 --match-saturation 0` to reproduce W10's
successful modest recipe; defaults stay unchanged. Each observation now retains
the backend's `X-SDR-Match-Timing` breakdown. The default stronger recipe may
correctly fail the existing colour-safety gate on the W10 photo.

W11 reports/profiles are retained in the main checkout's
`output/performance/grade-0-9-2/w11/`. Sampling and Match remain above one second
in SDR; see performance-table section 5 for the breakdown and proposed work.

## Saved-grade RAW latency diagnostic

### Grain sample-count experiment

`grain-sample-reference.py prepare --output output/performance/grain-samples
output/test-photos/DSC01287.ARW output/test-photos/DSC00264.ARW`, with the venv
Python and `PYTHONPATH=backend`, prepares bounded linear real-photo planes.
DSC01287 is Steve's specifically requested reusable investigation copy; the
other photo is from the curated test set. Neither input nor its saved grade
is written. Run `grain-sample-sweep.js` through `run-in-electron.js` and the
shared GPU lock, then the Python helper's `analyze` action on that same folder.
The sweep resumes completed groups from `measurements.json` after interruption.

The experiment isolates the production physical grain field on an explicitly
tone-mapped real-photo base, **not the saved grade's complete Film/export
chain**. Its GPU timestamps cover the whole 1024/4096 Fit plane or the bounded
1024-pixel zoom viewport; colour/texture use the central 256×256 pixels without
rescaling. One warm-up and two timed draws are recorded. Requested counts above
the existing scale-dependent reference count do not add samples. Both lanes,
two photos, saved Ektar amount/size, strong amount, fine and coarse size are
included. The HDR metric uses the application's authoring-white conversion.

Analysis records Gaussian σ=.75 display-pixel blurred ΔE ITP / ΔE00, per-channel
grain RMS and 32-bin radially averaged power spectra (unblurred grain-on minus
grain-off). The high-frequency ratio is diagnostic, not proof of no moiré.
An extra CPU-only single-sample variance-matching prototype is calibrated on
the first photo and checked on the second; it has no measured GPU time and
does not change production. Review PNGs preserve display-pixel size: separate
SDR comparison sheets and 16-bit Rec.2020/PQ HDR PNGs with cICP tags. The HDR
lane's SDR sheets are normalized viewing aids, not HDR files. When `avifenc`
is available, matching 12-bit 4:4:4 PQ AVIFs are also written; these add
12-bit rounding. “Default” means the saved Ektar baseline, not factory
grain-off defaults. Analysis removes
its input planes and intermediate half-float captures; keep the small JSON,
logs and review crops until Steve's decision. `grain-sampling.js` separately
pins settled and existing draft grain against the frozen numerical reference.

`stacked-raw-latency.js --input output/test-photos/DSC01287.ARW` opens the
reusable RAW/sidecar without saving either. Run through `run-in-electron.js`
and the shared GPU lock at the machine window. `--part baseline` measures
native Exposure/Whites drags, 50/100% zoom and pan, and HDR/SDR switches;
`zoom`, `ablate`, `raw`, `probe`, `tiers` and `profile` isolate navigation,
Film/tier controls, RAW settings, same-grade pixel-count scaling and a renderer
CPU profile. `race` interrupts already-submitted catch-up; `--before-zoom`
restores only former scheduling methods from `ad829254` inside the disposable
renderer for a same-source/shader/budget comparison, retaining small final crops. `--output` overwrites one report.

Presentation events mean submission, not completed display. The report also
records a GPU completion fence plus animation frame and whether that frame
was still current; use these for visible-wait estimates, alongside the final
settled observation. This is not a physical display scanout measurement.
Panning moves the held picture through the compositor before new tiles arrive.
Do not treat no-new-render pans as failures or event-only times as screen times.

The optional same-photo scaling comparison uses a half-dimension EXR in the
same test-photo folder. Develop the reusable RAW with `loader.load_image`,
its sidecar's `RawImportSettings`, and `analyze_hdr=False`; area-resize the
ACEScg RGB with `cv2.INTER_AREA`, then write `OpenEXR.File` with
`colorInteropID: lin_ap1_scene`. Copy the sidecar's creative grade, updating
source filename/path/fingerprint/size and omitting RAW import settings for the
EXR. Reuse that derivative for the comparison and remove it afterwards; this
comparison measures interactive pixel-count/grain sampling, not decoding speed.
