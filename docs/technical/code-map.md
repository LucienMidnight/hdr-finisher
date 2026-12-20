# Code map

Where things live after the October 8 modularization sprint. Read this before
searching the code. The [sprint PRD](../product/archive/Codebase_Modularization_Sprint_PRD_2026-10-06.md)
records the moves and validation.

**Keep it current.** A commit that moves code between files, or adds or
removes a source file, updates the matching row here in the same commit.

For how the application works (data flow, session lifecycle, preview
scheduling) see [architecture](architecture.md). For testing rules see
`AGENTS.md` at the repository root.

The November 28 cleanup audit deferred splitting `webgpu-preview.js`,
`webgpu-shaders.js`, `adjustments.py`, `render_cache.py` and `exporters.py`.
They still span multiple responsibilities. Assess seams and the targeted
behaviour checks for each in separate work.

## Clean Grain upload ownership (V1-042, December 14, 2026)

`frontend/webgpu-preview.js` owns the prepared textures. The preparation
token identifies the calculation. The renderer also checks the active source,
generation and cancellation before using a result. An expired token (409)
invalidates that preparation. A cancelled draw can leave another valid owner.

- `preparedGrainTile` shares a pending Fit texture by token, frame and region.
  A failed producer drops its own cache entry or destroys its uncached texture.
  For a bounded Fit upload, keep the response and queue copy charged until
  the GPU finishes. The allocation and the upload accounting are separate.
- `loadPreparedGrainCores` takes at most two native cores per group. Both
  reads settle and the queue drains before staging credit is returned.
  The tile caller pins completed cores for assembly. A zoom change can
  keep those native cores even when a partial pair was cancelled.
- A successful uncached texture passes to the encoder. The immediate draw,
  shared tile submission and HSL frame-map paths each own retirement of
  their texture after submission. The cancelled batch also releases unused
  textures. Keep allocator retirement and the memory report in sync.

**Decision at `ba344ed5`.** Keep these responsibilities together for v1.
Moving the fetch alone would still need access to the current selector,
cache ownership, pinned resources and GPU queue. Moving retirement too
would affect all three consumers. No observed fault or measurable benefit
justifies that change. If this boundary changes, check a rejected second
upload and a replacement during a shared read as well as the existing
`denoise-ownership.test.js`, `grain-route.test.js` and
`source-transport.test.js` cases. On the Neo those tests passed expiration,
bounds, mid-pair cancellation, stale readback, scale reuse and pinning.
The real workspace switch and reopen check is in
[V1-022](archive/briefs/v1-stabilization-2026-12-18.md#v1-022--interrupted-raw-workflow-and-desktop-lifecycle).

## Tooltip editing catalogue (November 16, 2026)

`codebase/tools/tooltip-catalogue.cjs` reads frontend and desktop HTML/JavaScript
without running or changing the app. It prints `docs/product/tooltips.md`;
`--check` verifies it without writing. `tests/tooltip-catalogue.test.js` checks
source/catalogue agreement and extraction from disposable fixture windows.
Preserve Steve's pending document edits, apply them to source, then regenerate.

## Shared development tooling (November 13, 2026)

`codebase/tools/v1-status.cjs` validates the [v1 register](v1/issues.jsonl)
and generates the [handoff](v1/status.md). See the
[release brief](briefs/v1-stabilization.md) for commands and status rules.

`codebase/tools/lib/machine-settings.cjs` and `machine_settings.py` read the same
machine JSON beside the main checkout (found through Git's common directory,
including agent worktrees). `platform.cjs` resolves Python and Electron and
provides process cleanup/sampling. `tools/gpu-run-lock.py` owns the shared
`gpu-run.lock`, interoperates with the parent wrapper, and stops descendants
before releasing it. `tests/conftest.py` isolates pytest state before collection.
`tests/test_machine_tooling.py` checks settings agreement, locking and cleanup
without starting Electron. `tools/setup.sh` / `setup.ps1` call
`setup-machine.py` for repeatable venv/npm/native-tool/media setup;
`lib/media-dependencies.cjs` inventories literal private-photo dependencies.
`tools/sample-process-memory.py` supplies POSIX diagnostics in the established
sampler schema; the Windows PowerShell sampler remains unchanged. See [development](development.md) for setup and use.

`codebase/tests/performance/grain-native-readback.js` measures native Clean
Grain strips and readback in a disposable Grade session. After shutdown
`codebase/tests/helpers/grain_native_readback.py` compares the full HDR
result with the CPU reference before encoding. The optional batch modes
use `tests/helpers/grain-batch.cjs` and `tests/helpers/delivery_capture/grain_batch.py`
for the desktop process census, section progress and stage reporting.
The Sony `--batch=gpu-predict` control predicts the first JPEG XL map.
The `gpu-sample` and `default-sample` tests require a rounded overshoot
before prediction. The additional `survey` mode compares CPU and two GPU
workers. `tests/helpers/delivery_capture/grain_sustained.py` runs the
`--batch=six` queue and compares both passes with independent controls.
`tools/mac_host_trace.py` adds both host estimates and partial
outside footprints to the independent observer in these tests. The default-grade
queue in `tests/helpers/delivery_capture/raw_queue.py` uses the live
desktop queue and observes validation and publication in each worker.
Its automatic smoke check also builds independent Sony and Canon Proofs.
For default RAW delivery, `app_memory.py` identifies the 8 GB Neo,
`raw_import.py` normalises auto lens labels for both batch source reuse
and route selection, `exporters.py` checks strip eligibility and
`gpu_delivery.py` separates the selection in the shared delivery cache.

`codebase/tests/high-iso-fringe-review.js` captures the Clean Grain Grade
trial and measures refresh frames. The trial parity helpers
`prototypes/clean-grain-upgrade/phase2-parity.cjs` and `phase2_parity.py`
compare native GPU and unchanged CPU prototype pixels on Phase 1 crop samples.
The `edge-review.cjs` and `edge_metrics.py` helpers in the same directory
check complete Retina captures and measure the edge-only trial without
making screenshots of the colour-strength ablations. `edge-gallery.cjs`
checks the saved pixels and makes the 1:1 comparison page.
`mottle_screen.py` compares colour-mottle endpoints offline. Its `--stronger`
mode checks the AW/CN CPU references in `mottle2_reference.py`.
`mottle-review.cjs` and `mottle_parity.py` check the test-only prepared
Grade endpoints. Their same-input CPU and GPU samples cover both ROG earbud
rim marks, the T* gaps and ink, the blue S's 4–30 px plate ring and ink,
and the shadow hue and patchiness on the chair, seat and camera body.
They check that CN cannot increase per-pixel chroma, including at half
Color Splotches. The 200% Grade chair check measures broad red-over-blue
warmth. The T* plate check scans both axes in native readbacks and the 100%
Grade capture, then compares one continuous crop against four aligned tiles.
The Grade background also checks the p99 of 25-pixel red-over-green averages
outside the letters.
`mottle-gallery.cjs` builds the full-device flip review.

## The three parts

| Part | Folder | Job |
|---|---|---|
| Backend | `codebase/backend/hdr_finisher/` | Python. Opens files, does the exact colour maths, exports, proofs. |
| Frontend | `codebase/frontend/` | The interface and the GPU preview, in plain JavaScript. |
| Desktop shell | `codebase/desktop/` | Electron windows tracked by role in `main.js`, with per-window bounds and display state; starts one shared backend. |

The same image maths exists twice on purpose: once in Python (the CPU fallback) and once in GPU shaders (preview,
Library pictures, export and Proof). A change to how an adjustment looks usually touches both, and the
parity checks compare them.

## Backend

Open the file named for the thing you are changing. Most files are focused.

| Area | Files |
|---|---|
| Web API and startup | `main.py` (74 routes; 34 are under `/api/session`), `launcher.py`, `config.py`, `desktop_security.py`, `folder_picker.py` |
| Data shapes (every adjustment, mask and project field) | `models.py` |
| Opening files | `loader.py`, `raw_import.py`, `linear_dng.py`, `dng_color.py`, `dng_opcodes.py`, `gainmap_decoders.py`, `jpegxl.py`, `avif_info.py`, `metadata.py`, `import_jobs.py`, `media_browser.py`, `resource_preflight.py` |
| Colour | `color.py`, `color_context.py`, `sdr_gamut.py`, `analysis.py`, `source_luminance.py` |
| Global adjustments (the exact reference) | `adjustments.py`, `detail.py`, `detail_size.py` (Texture and Clarity bands), `finishing.py` (geometry and output finishing), `film_grain.py`, `denoise_adaptive.py` (shared wavelet filter), `denoise_clean_split.py` (split-resolution Clean Grain), `denoise_clean_cn.py` (subtractive shadow colour repair), `denoise_defaults.py` (shared mottle default), `denoise_grain.py` (native preparation and shared grain primitives), `denoise_bayer.py` (shared signed Bayer preparation) |
| Film Mist point spread | `lens_filter.py` (CPU), `lens-filters.js` (GPU coefficients and tile reach), and `webgpu-shaders.js` (convolution). Reproduce the eight-lobe RGB fit with [f2-fit-mist.py](research/film-speed-2026-11-28/f2-fit-mist.py). |
| Local adjustments and masks | `local_adjustments.py`, `mask_softness.py`, `mask_work.py` |
| Frame-aligned CPU filter windows | `pixel_rows.py` supplies bounded full-width rows to the existing OpenCV separable filters in Local hue selection and compact Texture, preserving full-frame rounding without a full-frame buffer. |
| Shared float32 box pass | `box_blur.py`; detail, Film Look and local masks retain their own strip scheduling |
| SDR Match | `sdr_match.py`, `sdr_match_inputs.py`, `sdr_match_remote.py` |
| CPU preview, caches | `render_cache.py`, `cpu_strips.py`, `preview.py` |
| Scopes, overlays, peak | `scopes.py`, `overlay.py`, `peak_accuracy.py`, `peak_candidates.py` |
| Session and projects | `sessions.py`, `projects.py` |
| Export and proof | `jpegxl_stream.py` (bundled libjxl chunked input / scanline output), `exporters.py`, `watermark.py` (final-size text / HDR-SDR test on delivery lanes), `proofing.py`, `hosting_probe.py`, `test_pattern.py` |
| Library reduced sources (phase 3c) | `library_reduced.py` (JPEG DCT, sequential PNG/TIFF, direct Pillow orientation/ICC handoff without PNG re-encoding, bounded uncompressed row reads); `library_rgb.py`, `library_dng_linear.py`, `library_live.py` select reduced Library routes; full Grade/Proof/export loaders remain default |
| Grade-to-Library saved-picture hand-off (Batch 4b checkpoint) | `grade-library-pictures.js` captures the current presented full frame after saving, including a bounded Grade scope picture for tiled Fit; `library_grade_pictures.py` publishes thumbnails before deferred screen compression (the original upload slot remains held until completion), and loans the already developed Grade source. `photo-library.js` replaces tiles atomically and keeps completed tiles across Grade navigation. `desktop/library-grade-picture-check.cjs` compares actual Electron grid, filmstrip and stored-screen screenshots in HDR/SDR for two photos; popped-out checks run separately. Capture latency remains open; Windows memory acceptance passed November 5. |
| Finished Library thumbnail redisplay | `library_finished_thumbnails.py` (local indexed identity, exact surface storage and batched transfer); `library-finished-thumbnails.js` (GPU capture/restore), wired through `library_screen_previews.py`, `library-gpu.js`, `photo-library.js` |
| Live app memory setting (phase 3c) | `app_memory.py` (options/configure), `library_api.py` memory-setting endpoints, `library_scheduler.py` live ceiling/giant waits, `application-shell.js` and desktop application preferences |
| Library RAM scheduling (phase 3a) | `library_scheduler.py` (priority, floor, reserve, owner cleanup), `library_estimates.py` (header dimensions and approved rates), `library_grants.py` (WebSocket channel, Grade accounting, backend waits); frontend `library-grants.js` (one channel per window, cancellation, reconnect) |
| Machine and tools | `capabilities.py`, `binaries.py`, `subprocess_utils.py`, `display_probe.py`; `tools/jpegxl-info/` builds the structured libjxl DATA/ORIGINAL metadata helper used by `jpegxl.py` (Windows executable, DLLs and licences in `bin/`) |

The largest are `adjustments.py` and `main.py`. Neither
is in the sprint; see its section 9.

## Frontend today

The v1 appearance layer lives in `visual-tokens.css` (four neutral theme palettes, material faces, geometry and local font faces), `visual-controls.css` (skins on existing structures), and `appearance.js` (accent normalization, derived ramp and theme redraw). `theme-startup.js` applies it before first paint; `application-shell.js`, desktop application preferences and Library window messages persist/synchronize the accent. `range-controls.js` draws fine/snap hover markings without changing the interaction profiles. `tools/v1-visual-review.cjs` takes the focused real-Electron review captures.

Library browsing uses camera pictures for unedited RAWs and develops only visible
photos that need it, zoom detail, or explicit Develop/Build previews selections.
The former `library-read-ahead.js` module and scene idle warmer were removed
in Batch 4a; finished neighbour surfaces may still be retained.

### How the files connect

There is no build step. `index.html` loads scripts in a fixed order with
plain `<script>` tags. Focused modules publish objects on `window` and export
for Node where applicable. The feature files split from `app.js` share the
existing page scope: they still call one another and read the same `state`
and `els` objects. They do not introduce boundaries between features.

Feature functions load before `app-state.js`, whose initialization calls
some of their factories. `app-boot.js` holds startup and event wiring, while
`app.js` contains only the original startup calls. Renderer helpers load
before the renderer class; `gpu-param-layout.js` loads before every consumer
of the global shader positions. A new file needs a `<script>` line after
everything it uses when it loads.

### Focused modules

These already have one job each and can be read whole.

| Area | Files |
|---|---|
| Deciding what to render and when | `preview-scheduler.js`, `render-coordinator.js`, `tile-scheduler.js`, `viewport-request.js`, `latest-work-queue.js`, `preview-latency-controller.js`, `presentation-gate.js`, `whole-image-preview-pipe.js`, `graph-scale.js` |
| GPU memory | `gpu-allocator.js`, `gpu-budget.js` |
| Getting pixels to the GPU | `source-transport.js` |
| Masks | `mask-expression.js`, `mask-loader.js`, `mask-raster.js`, `mask-request-coordinator.js`, `gpu-brush-mask.js`, `gpu-mask-resample.js` |
| Geometry | `geometry-math.js`, `geometry-resample.js` |
| Scopes | `scope-analysis.js`, `scope-readback.js`, `scope-ui.js` |
| Shader source text | `webgpu-shaders.js` (mostly WGSL) |
| Application frame | `application-shell.js`, `desktop-chrome.js`, `app-dialog.js`, `status-manager.js`, `key-hints.js` (status bar tool key hints), `render-failure.js` |
| Floating menus and shortcut presentation | `floating-surfaces.js` / `.css` (top layer, viewport fit and scrolling), `shortcut-labels.js` (Apple modifier order and shared fixed/configurable labels); loaded by both main and Library pages. `tests/menu-shortcuts.js` checks native Electron windows; `shortcut-labels.test.js` covers formatting and bounds. |
| Projects and proofing | `project-io.js`, `proofing-ui.js` |

### Feature files

All files below are in `codebase/frontend/`. Search for a named function in
its feature file. Function bodies and shared state behavior were preserved
by the move. `bindEvents` and `markRefining` remain whole in their files.

| File | Holds | Key declarations |
|---|---|---|
| `app-state.js` | Constants, latitude presets, `state`, `els` | top of file, `const state`, `const els` |
| `app-boot.js` | Start-up and the wiring of page events | `boot`, `initializeGpuPreview`, `initializePreviewScheduler`, `bindEvents` |
| `viewer-status.js` | Preview quality tiers and what the viewer reports | `gpuPreviewEligible`, `deriveViewerState`, `acceptPresentation`, `markRefining` |
| `preview-pipeline.js` | Asking for a preview and showing the result; unseen-lane preparation stays on demand at explicit Full | `debouncePreview`, `queueGpuDraft`, `settlePreview`, `renderPreviewForLane`, `renderGpuDraft`, `applyPreviewUrl`, `invalidatePreview`, `clearPreviewCache` |
| `preview-sizing.js` | Choosing working resolution; region-of-interest follow-ups | `displayedLongEdge`, `interactiveScaleDecision`, `applyRoiPreview` |
| `peak-measurement.js` | Editing peak and highlight anchor | `exactScopePeakKey`, `measureExactScopePeak`, `scheduleExactHighlightAnchor` |
| `scope-requests.js` | Asking for scope data, GPU and CPU | `refreshScopes`, `runGpuScopeRequest`, `runScopeRequest` |
| `scope-drawing.js` | Drawing histogram, waveform, vectorscope; scope region | `drawHistogram`, `drawWaveform`, `activeScopeRegion` |
| `overlay-ui.js` | False colour and zebra | `requestLiveOverlay`, `refreshOverlay`, `renderFalseColorKey` |
| `workspace-layout.js` | Rails, dock, splitters, popovers | `initializeInstrumentShell`, `initSplitter`, `toggleOverlayPopover`, `activateDockTab` |
| `range-controls.js` | Sliders, typed values, snapping, readouts | `enhanceRangeControls`, `bindEditableValue`, `rangeSnapProfile`, `updateControlReadouts` |
| `adjustment-controls.js` | Reading a control, committing a value, reset and match between lanes | `resolveAdjustmentPath`, `commitAdjustmentValue`, `syncControlsFromState`, `resetControlGroup` |
| `highlight-controls.js` | Highlight compression panels | `normalizeHighlightCompressionControls`, `renderHighlightCompressionControls` |
| `group-presets.js` | Saved presets per control group | `groupPresetPaths`, `initializeGroupPresetControls` |
| `curve-editor.js` | Curves | `bindCurveEditor`, `drawCurveEditor`, `normalizeCurvePoints` |
| `gpu-delivery-curves.js` | Shared Grade, Library and delivery curve sampling | `sampleCurvePoints`, `monotoneCurveValues` |
| `tone-equalizer.js` | Tone equalizer | `bindToneEqualizerEditor`, `drawToneEqualizerEditor` |
| `denoise-ui.js` | Denoise panel | `loadDenoiseDocument`, `renderDenoiseControls`, `runLiveDenoise` |
| `high-iso-grade.js`, `high-iso-gpu.js`, `high-iso/grade-*.wgsl`, `high-iso/coarse-chroma.wgsl` | Experimental Deep Clean Grade source | One streamed Bayer upload from `denoise_measurement.py`, an optional filtered-Bayer texture, 896 px Fit filtering and the original 448 px develop/reduction lattice with a guided half- and quarter-size chroma wavelet |
| `denoise_high_iso_cache.py` | Exact High ISO Fit reopen | Checksummed float32 reduction terms, streamed through the existing full-size disk ledger. High ISO starts early on saved Grade open and loads Bayer only on a miss or at native size |
| `color-wheels.js` | Colour wheels and vignette centre | `bindColorWheels`, `bindVignetteCenter` |
| `geometry-tools.js` | Crop, perspective, straighten, rotate | `bindCropEditor`, `bindPerspectiveEditor`, `beginStraightenGesture`, `rotateGeometry` |
| `lanes-compare.js` | Switching HDR/SDR, compare views | `switchLane`, `bindCompareControl`, `renderComparisonPreview` |
| `zoom-navigation.js` | Zoom, pan, navigation thumbnail | `setZoomMode`, `applyZoomGeometry`, `refreshNavigationThumbnail` |
| `session-import.js` | Import, upload, eject, source interpretation, raw settings | `uploadFile`, `ejectCurrentSession`, `syncInterpretationControls`, `renderRawImportControls` |
| `project-documents.js` | Open, save, unsaved-changes prompts, desktop file open | `openDesktopSelection`, `openProjectFromPath`, `saveProjectToPath` |
| `media-browser.js` | The file browser | `openMediaBrowser`, `renderMediaBrowserEntries`, `loadMediaDirectory` |
| `export-ui.js` | Export sheet, presets, format cards | `seedExportFieldsFromSession`, `exportCurrentSession`, `renderCapabilities`, `applyExportPreset` |
| `info-panels.js` | Metadata, technical summary, capability readouts | `renderMetadata`, `technicalSummaryEntries`, `renderPresentationCapability` |
| `desktop-commands.js` | Menu commands, shortcuts, preferences from the shell | `initializeDesktopBridge`, `applicationCommands`, `applyGpuMemoryBudget` |
| `local-adjustments-ui.js` | The list of local adjustments and their grade controls | `defaultLocalGrade`, `bindLocalAdjustmentEvents`, `renderLocalAdjustments` |
| `mask-controls.js` | Mask tree editor and per-mask panels | `renderMaskTreeEditor`, `renderPathControls`, `createLuminanceRangeControl` |
| `mask-gestures.js` | Pointer work on the mask canvas | `bindLocalMaskCanvas`, `updateGradientGesture`, `pathTargetAtPointer`, `handlePathCanvasKeydown` |
| `path-geometry.js` | Path and feather maths (no page access) | `activePathNodes`, `uniformFeatherNodes`, `flattenPathNodes`, `validPathGeometry`, `splitPathSegment` |
| `mask-overlay.js` | Drawing masks and gizmos over the image | `renderLocalMaskOverlay`, `drawMaskExpression`, `drawBrushMaskOverlay`, `drawPathMaskGizmo` |
| `sdr-match-ui.js` | SDR Match | `setSdrMatch`, `serveSdrMatchCandidates`, `presentMatchedSdrPreview` |
| `edit-commands.js` | Sending edits to the backend in order | `queueEditCommand`, `syncGlobalEditState`, `refreshEditState` |

### Renderer and standalone helpers

| File | Holds | Key declarations |
|---|---|---|
| `gpu-render-plan.js` | Deciding direct or tiled rendering, memory estimates, tile halos. No GPU access. | `buildRenderPlan`, `buildTiledPlan`, `directPreviewMemoryModel`, `detailTileHalo` |
| `gpu-params.js` | Turning the project's adjustments into the numbers the shaders read. No GPU access. | `buildParams`, `buildCurves`, `buildLocalParams`, `rgbPrimariesAdjustmentMatrix` |
| `webgpu-preview.js` | The renderer itself | `class HDRWebGPUPreview` |

Inside the class, these groups are candidates for a later split and are worth
knowing when searching: memory budget and cache (`setMemoryBudget` to
`evictGpuCacheEntry`), editing peak and highlight anchor
(`rankEditingPeakCandidates` to `scheduleHighlightMeasurement`), tiled
rendering (`ensureTileGraph` to `encodeTiledGeneration`), GPU masks
(`resamplePlan` to `trimMaskTiles`, and `loadGpuAnalyticLeaf` to
`destroyLocalMaskEntry`), denoise (`selectedDenoiseSource` to
`destroyDenoiseSelector`), source loading (`sourceAbortSignal` to
`loadProxy`), and Detail pyramids and packed bands (`makeDetailPyramid`,
`encodePackedDetail`, `detailBandTile`).

The old radius-based experiments under `codebase/tools/clarity_lab/` and
`codebase/tools/perf_prototypes/detail_multiscale.py` are historical. To
reproduce their results, run them at `3ce94b75` rather than against the fixed
Texture/Clarity implementation.

### Settings sent to the shaders

`codebase/frontend/gpu-param-layout.js` is the single list of all 190
names and positions. `gpu-params.js`, `gpu-render-plan.js`, the renderer and
`graph-scale.js` take their positions from it. `webgpu-shaders.js` inserts
those same positions when constructing WGSL, so the generated shaders keep
their original text. `tests/gpu-param-layout.test.js` checks the original
positions, load order, bare global positions and writer/consumer agreement.
Four reserved entries keep their positions; `DETAIL_ENABLED` is consumed by
host-side graph routing rather than by a shader. Phase 4's validation is
recorded in the sprint PRD.

Local grades retain their separate 23-slot prefix and reuse the global
positions at the tail. `gpu-param-layout.js` now also defines those prefix
slots and every analytic, brush and resampling mask pass record, including
variable-length path/stroke/segment records and regional tails. Their writers
use named entries; WGSL takes numeric positions and strides from the same
frozen definitions. `tests/gpu-pass-layout.test.js` checks the unchanged
positions, actual writer/shader-reader agreement and missing-use controls.
The test source resolvers in `frontend-source.js` and `frontend_source.py`
resolve both global and pass names through the production definitions.

### Native AVIF rendition helper

`codebase/tools/avif-rendition-decode/decode.cpp` preserves libavif's exact
10-bit YUV/16-bit RGB gain-map reconstruction boundary. `parallel_gainmap.py`
patches independent reconstruction rows; `low_memory_decode.py` opts only
the helper process into AOM tile-only threading. It copies decoded base/map
planes before releasing the decoder. Rebuild/copy the matching `avif.dll`
and helper together on Windows. On macOS, `build-macos.sh` in the same
folder builds the separate Library-only tool. `library_rgb.py` and
`library_pictures.py` opt in through `gainmap_decoders.py`.
The tool README pins versions and build flags.

## Which checks cover what

All in `codebase/tests/`. Rules for how much to run are in `AGENTS.md`.

Film/lens parity drivers support `--measure-parity --repeat 3 --parity-report <file>`
for calibration without changing their selected gates. After a full lens baseline,
`--measure-cases-from <baseline.json>` with `--measure-parity` repeats only
the identified misses. Prefer separate invocations/locks for long repeats when
other agents are queued. `tests/helpers/parity-colour.cjs`
streams full finished sRGB captures through `parity_colour.py` and the existing
`delivery_colour.compare_finished_pixels`; both editing lanes here use SDR
presentation and ΔE 2000. Pixel scratch is reused and removed after each case.
`film-parity-limits.cjs` owns the fixed case selection and failure diagnostics.
Desktop checks live in `codebase/desktop/tests/`; their smoke test reads the
scripts loaded by the page so feature moves keep its assertions intact.

| Kind | Files | Speed |
|---|---|---|
| Frontend unit tests | `*.test.js` | Seconds. Run on every change. |
| Backend tests | `test_*.py` | About a minute. Run on every change. |
| GPU checks in the real app | other `*.js`, run one at a time through `run-in-electron.js` | Slow. Run only the one or two that cover the change. |
| Timing and review drivers | `performance/` | Slow. Release points only. |

Finding the right GPU check: they are named for the feature, such as
`curve-editor-interaction.js`, `perspective-interaction.js`,
`brush-mask-interaction.js`, `gpu-scope-parity.js`, `tiled-direct-parity.js`,
`sdr-match-gpu-interaction.js`, `denoise-adaptive-parity.js`.

Two kinds of test read source code as text. Since the sprint's phase 1
(October 7, 2026) neither depends on which frontend file the code is in:

- `test_frontend_*_contract.py` and `test_preview_resolution_contract.py`
  check page structure and styles, and pin numbers, limits and shader maths
  as text. They read frontend scripts through `tests/frontend_source.py`,
  which searches every script `index.html` loads.
- Some `*.test.js` files lift a function out of the frontend and run it,
  because `app.js` cannot be loaded outside the page. They ask for it by name
  through `tests/frontend-source.js`.

A new frontend file is picked up by both once it has its `<script>` line in
`index.html`. The renderer helper files and position list are already in
`PARTS` in
`tests/frontend-source.js`. Existing source pins resolve named global
positions through the production list; the new layout guard audits raw
production sources and compiled shader readers.

### Photo Library foundation (F1)

`desktop/main.js` tracks windows in `windows`, keyed by role (`main`, `library`).
Main owns the document and app lifetime; closing a secondary closes only that
window. Photo/document/menu commands still target main. Window controls and
display IPC resolve the registered sender, and secondary windows cannot invoke
main-only photo commands. Bounds persist separately in `window-state.json`
and `window-state-library.json`. Display notifications use per-window timers.

For development only, set `HDR_FINISHER_DEV_LIBRARY_WINDOW=1` before starting
Electron. The second window loads `frontend/window-foundation.html` and
`window-foundation.js` from the same backend, without any editor scripts.
It has native window controls (including snap); F11 toggles full screen.
`desktop/tests/multi-window.js` checks the second page, IPC isolation, display
selection, window controls, both closing rules, persistence and relaunch, and
normal single-window startup. Moving between physical monitors and Windows
snap still need Steve's manual trial.

### Photo Library foundation (F2): leaving the current photo

`frontend/photo-transition.js` owns `leaveCurrentPhoto`, shared by the editor
and Electron (`desktop/main.js`). The desktop bundle includes this same file
under `shared/`, with no second policy implementation. The existing renderer
adapter `confirmUnsavedTransition` supplies the prompt and save callbacks.

Routes: desktop source picker and drag/drop/Explorer source opens via
`openDesktopSelection`; browser file input and byte drops via `importByteFile`
and `uploadFile` (including its ownership recheck); project picker, menu,
shortcut and Explorer/second-instance project opens via `openProjectFromPath`;
eject via `ejectCurrentSession`; test-pattern replacement via `app-boot.js`;
main-window close and app Quit via `requestClose`; Windows shutdown/restart/
sign-out via the synchronous `systemExit` mode. The existing post-save close
continuation stays in `desktop:set-document-state`. RAW re-development keeps
the photo and grade and continues without a leave-photo prompt. Secondary
window close does not leave a photo. Browser tab close/reload has no custom
prompt today and remains unchanged. Undo, redo and grade reset edit the current
photo instead of leaving it. Prompt wording and Save/Discard/Cancel remain as
before; cancelled or unsuccessful saves do not pass the gate.

### Photo Library foundation (F3): library helper

`backend/hdr_finisher/library_worker.py` owns a spawned, low-priority process
with one thumbnail decoder and a bounded priority queue. `main.py` starts and
stops it with the server lifespan and injects it into `MediaBrowserStore`.
The original cache keys, thumbnail pixels and file-browser API stay intact.
Import previews also use the helper; cancelling an import cancels its helper
job. The child uses the existing thumbnail decoder and cache, while the grading
process only checks the cache and submits jobs. `run_app.py` calls
`multiprocessing.freeze_support()` before app imports for PyInstaller.

`/api/library-worker/status` and `/api/library-worker/pause` are backend
commands. Separate pause reasons do not release one another. Session requests
hold a temporary pause around grading/import/export work without changing any
image processing implementation. Disconnecting a thumbnail request cancels
its job. Paused uncached HTTP requests return 202 and the browser retries;
holding them open would exhaust browser connections and prevent grading.
Cached thumbnails remain available. A running native decode is cooperative:
it may finish, but a cancelled result is discarded and no next decode starts
while paused. Helper failure fails pending jobs; grading does not fall back to
decoding those thumbnails in its own process. The child also watches its parent.

`tests/test_library_worker.py` covers separate-process decode, priorities,
pause ownership, cancellation, failure, shutdown and paused HTTP retries.
`tests/library-background-interaction.js` checks queued thumbnail requests,
grade rendering during a pause and concurrent thumbnail/grade work in Electron.
Packaged-app confirmation waits for the next requested installer build; Steve's
large-folder grading trial is still the perceptual performance check (M5).

### Photo Library foundation (F4): independent browser

`frontend/media-browser.js` exposes `HDRMediaBrowser.create` with a DOM root,
backend address and callbacks. Each instance owns its selection, requests,
sorting and resize state. It queries elements only inside its root and binds
its own events. Closing cancels its preview and invalidates pending listings.
The editor adapter, `media-browser-editor.js`, supplies source/project grants,
open/save callbacks, export destination updates and editor status reporting.
It is loaded after `app-state.js`; `app-boot.js` only calls `bindEvents()`.
The old browser fields and element bindings are removed from editor state.

`media-browser-standalone.html` reuses the existing browser markup/styles and
loads only the browser and its standalone boot script. In development, set
`HDR_FINISHER_DEV_LIBRARY_BROWSER=1` to show it in the F1 secondary window.
The earlier `HDR_FINISHER_DEV_LIBRARY_WINDOW=1` still opens the empty F1 page.
Normal startup still opens only Grade. This is a foundation prototype, not
the library wireframe or a new product layout.

The library's `desktop:open-source-in-main` IPC validates its registered
sender, grants the path through the backend and sends an open request to
Grade. Grade owns the single F2 unsaved-changes gate. The library cannot
change Grade's document state or call its editor-only IPC. The existing
backend commands still own browsing, pinned folders and recent imports.

`desktop/tests/standalone-browser.js` covers the actual standalone thumbnail,
absence of editor scripts/globals, source handoff with Cancel/Discard, main
export/project destination selection and independent secondary close.

### Photo Library slice 3 Stage A: grades beside photos

`backend/hdr_finisher/library_grades.py` owns per-photo baseline comparison,
queued grades, paused conflicts, unsaved recovery and the retained unchosen
grade. `library_grade_api.py` provides attach/save/check/resolve/load/recovery
commands. `photo_grades` is added to the existing Library database without
replacing marks or album rows. Session edit observers retain acknowledged
unsaved work locally. `library_settings_writer.py` merges the grade at the
actual whole-file write and rechecks external changes; marks continue saving
through a grade conflict. Existing writer failure handling and Activity apply.

`library_manage_grades.py` reviews differences already observed in the index
and hands a durable, per-item queue to the same writer. Grade's conflict
choices use that same operation. `frontend/library-manage-grades.js` provides
the review dialog and indexed badge. Its real-Electron driver lives at
`tests/library-manage-grades.js`, with writer race and resume checks in
`tests/test_library_manage_grades.py`.

`projects.open_document` is the shared existing project/session construction
path, also used by sidecar opening; exporters, Proof and shaders are unchanged.
`frontend/grade-saving.js` owns the visible state, idle autosave, conflict and
recovery choices and the existing leave-photo gate. `project-documents.js`
attaches imported source sessions and keeps Save As project creation available.
The desktop close handshake waits for this gate; Windows session ending keeps
acknowledged edits in recovery without blocking shutdown. `application-shell.js`
and desktop preferences persist app-wide autosave. `library-activity.js` names
paused grade conflicts without implying that retries choose a winner.

`tests/test_library_grades.py` checks document round trips, preservation,
conflict choices, queue races, offline/failure recovery and identical project
versus sidecar Export/Proof output. `tests/library-grade-saving.js` is the
focused Electron check for controls, transitions, close cancellation, external
changes and offered restart recovery, using disposable photos only.

`codebase/tools/library-memory-monitor.cjs` records whole-app peak, planning
ceiling excursions, active grants/types, duration and hard reserve violations;
`measure-library-cold-mixed.cjs` consumes it for acceptance runs.

### Photo Library measurements

`tests/performance/photo-library-measurements.py` is a read-only corpus probe
for M1/M4/R1, not an application decoder. It hashes/deduplicates originals,
records size exclusions, extracts embedded JPEG dimensions, compares current
EXIF/LibRaw output with maker-note-enabled ExifRead and optional ExifTool, and
times representative half/full LibRaw camera-RGB decodes in fresh processes.
It writes only outside the source directory and caps file/pixel size and each
child's runtime. ExifTool is a temporary measurement dependency, not bundled.
The PRD records the method, results and limits; raw JSON is ignored local output.
`tests/library-background-interaction.js --corpus <json> --grade-source <raw>`
uses several actual camera formats without copying/writing the originals.

### Library kept-picture production (slice 3 Stage B)

`library_kept.py` validates a saved EditDocument, opens its corrected source in
an independent SessionStore, reduces it and calls the existing export branches
and gain-map writer. `library_worker.py` hosts one low-priority kept lane with
cooperative foreground gates. `LibraryGrades.save` queues production after its
normal durable grade save. `KeptPictures` publishes only the latest matching
grade/source, retaining older identity-keyed files for future history. The
Library API provides settings, unopened-photo requests and pixel transport.
`library-gpu.js` displays finished pixels with the existing composite shader;
Grade's renderer is unchanged. `library_kept.jpeg_renditions` reconstructs only
our writer's scalar gain-map files for fast Library display. Source, export and
Proof readers remain unchanged. Slice 7 adds durable bulk scheduling, not another
picture producer. Tests: `test_library_kept.py`, `library-kept-pictures.js` and
the read-only `performance/library-kept-backend-trial.py`.

Slice 3 Stage C: `library_history.py` owns target availability, all-file preflight,
previous/session retention and one bulk Undo. `library_grade_api.py` exposes
`/grade-reverts`; `grade-saving.js` activates open results, serializes polling and
manual save, and keeps revert controls disabled through activation. Library menus
use the same backend command. Existing settings writer merges `grade_history`.


Slice 3 D saving flow: `library_copies.py` separates physical sources from virtual
item keys. `library_grade_api.py` attaches Grade to the selected item, while
`project-documents.js` uses the same leave gate even for copies of one source.
`library_marks.py` translates copy rows into physical writer transactions;
`library_grades.py` merges each item's grade/history into `virtual_copies`.
`library_api.py` expands physical listings and independently indexes copy albums.
`library_kept.py` keys pictures by item and saved grade but opens the shared source.
`library-query.js` filters copies separately and sorts them beside their original.
`grade-saving.js` offers Keep both and waits for session activation before polling.

Library slice 4 compare: `backend/hdr_finisher/library_review.py` (read-only
commands and viewing preferences), `frontend/library-compare.js` (two Library
surfaces, normalized locked zoom/pan and layouts), `tests/test_library_review.py`
and `tests/library-compare.js` (fast command checks and focused Electron check).

Library slice 4 overlays: `backend/hdr_finisher/library_overlays.py` owns
source-data exposure masks, source-versioned compressed map files and PNG
transport. `library_focus.py` owns the Library-only, noise-subtracted peaking
measurement; its noise and fine-detail stages share identical fine smoothing.
`library_worker.py` uses the main lane for camera Focus and selected Exposure;
native Focus and background Exposure use the existing kept lane;
`library_api.py` owns transient switches and on-demand map/pixels routes.
`library_review.py` stores options with other Library viewing preferences.
`frontend/library-overlays.js` owns option panels, legend and separate canvases,
with no Grade transition or settings-file action. Pending metadata jobs join
with independently cancelled subscribers; results are not retained there.
`photo-library.js` attaches
only visible grid/film/single/compare surfaces and cancels work on exit.
`test_library_overlays.py` checks source regions, focus/noise, freshness,
cancellation, eviction, exact scalar-slice RAW masks and camera-preview registration;
`library-overlays.test.js` checks independent toggles, Focus continuation,
cancellation/errors and grouped slider redraws; `library-exposure.js`
and `library-focus.js` are the focused disposable Electron checks, and
`library-raw-overlays.js` checks overlays on undeveloped RAW camera previews.
RAW maps carry `camera_frame` (where the embedded preview sits, found by ECC
registration in `register_preview`) and every map carries `frame`; the
frontend crops the map to the picture shown. `performance/library-focus-trial.py` is a
bounded read-only half/full/controlled-softness trial, not a folder sweep.

Library slices 5/6 commands:

| Area | Code and scope |
| --- | --- |
| Independent Library folder controls | `codebase/backend/hdr_finisher/library_folder_commands.py`: new empty folder, pin label and Explorer; `frontend/photo-library.js`: menus. Original photo rename/move use `library_file_commands.py`, `library_file_io.py` and `library_file_state.py`: durable intent, forward recovery, verified no-replace publication, index/cache retargeting. `frontend/library-file-commands.js` owns previews and confirmations. |
| Smart albums | `codebase/backend/hdr_finisher/library_smart_albums.py`: durable rules, undo, indexed candidates and restart-persistent matched grids; `frontend/library-smart-albums.js`: editor/navigation/live count and post-paint refresh; `frontend/library-query.js`: shared matching/fields. |

Whole-folder original Rename/Move: `library_file_folders.py`, using the durable `library_file_commands.py` record, `library_file_io.py` exclusive renames and `library_file_state.py` path retargeting. User controls are in `library-file-commands.js`; the focused driver is `library-folder-file-commands.js`.

P1-A cache retargeting uses the rebuildable source-to-file index in
`library_cache.py`, maintained by picture/overlay publication and eviction.
Source generations fence helper-process publication across file commands;
`library_file_commands.py` fences affected marks while cache/hashing work runs
outside the global marks/settings-writer locks. Stale mappings are cache misses
rebuilt in background, never a source of authored marks or grades. Production
original file operations run on Windows and macOS; Linux remains refused.


Original Delete and Delete all rejected: `library_file_delete.py` owns counted
preview, route confirmation, pending settings, restored-photo and interruption
handling. `library_recycle.py` owns explicit native Windows RecycleItem and
checked receipt discovery, with no permanent fallback. On macOS it dispatches to
`library_macos.py`: system Foundation Trash URLs, pre-recorded persistent
bookmarks, volume identity checks and metadata copying, through existing ctypes.
`library_file_delete.py` also records Mac Trash Undo. `library_file_io.py`
checks stable NTFS identities or recorded FAT/exFAT contents, guards verified
source removal and refuses extra Windows named streams on copies/settings rewrites.
Its Mac branch provides exclusive native renames, destination-checked private
source capture and recoverable cleanup; whole folders still stay on one volume.
`library_api.py`, `library_index.py` and `library_folder_checks.py` discard late
helper answers at locked acceptance; `library_file_state.py` restores indexed
album membership/names. Frontend Delete controls and all-rejected scoping live
in `library-file-commands.js` and `photo-library.js`; Activity gives progress and
Needs attention locations. Data checks: `test_library_file_commands.py`,
`test_library_file_folders.py`, `test_library_file_delete.py`,
`test_library_file_exfat.py`, `test_library_file_macos.py`. Focused Electron: `library-photo-file-commands.js`,
`library-folder-file-commands.js`, `library-delete-file-commands.js`.

October 31 scheduler follow-up: `library_scheduler.py` also owns the global
two-development/FIFO admission, hidden-owner class restoration and startup-upkeep
grants. `library_index.py` releases startup grants at safe points and on close.
`library_worker.py` tracks active decoder deadlines and identified crash recovery;
`library_picture_errors.py` separates device-offline errors from broken photos.
`library-grants.js` sends document/native visibility over the existing channel; `desktop/main.js` includes native visibility in the existing window-state event. Header-only JPEG
XL refusal lives in `library_rgb.py`. Header-confirmed X-Trans RAF CPU routing lives in `library_gpu_raw.py`, `library_api.py`, `library_live.py` and `library-scenes.js`; its measured exception is in `library_estimates.py`.

`gpu_delivery.py` distinguishes a reported configured GPU budget from the
startup placeholder. `library_scheduler.py` refuses a waiting Library GPU
source only if its request plus draw reserve cannot fit that confirmed budget
with nothing else running. `library-grants.js` retires the typed refusal, and
`library-scenes.js` requests ordinary CPU admission for eligible demand before
taking a development place. That route stays CPU across lane requeues.

| Library diagnostics | Files |
| --- | --- |
| Library quick check | `codebase/tools/quick-library-check.cjs`: plain Electron child, isolated profile, deadline and external memory census; `--virtual-copy` measures confirmation to selected/pictured RAW copy with sidecar restoration; `desktop/quick-library-test.cjs`: explicit-switch-only startup and file result; `tools/quick-library-scenario.js`: in-page inputs, presentation timing, grid progress and responsiveness probes; `tools/library-quick-metrics.cjs`: page-clock picture totals; `desktop/library-wait-check.cjs`: opt-in `--batch5c` screen-pixel sampling, Compare, rapid Fit arrows and detail-refusal acceptance; `--grade-native-memory --retention` adds paired Grade opening and native-owner/idle telemetry (refused native admission is not a qualified pair) |
| Library uploads | `codebase/frontend/library-upload.js` and `library-upload-worker.js`: transferable upload/download buffers, HTTP status, cancellation, worker/network failure and bounded completion |
| Library fixture comparison | `codebase/tools/capture-library-fixtures-native.cjs`, `desktop/library-pixel-test.cjs` and `tools/library-pixel-scenario.js`: plain-Electron finished SDR/HDR GPU readback at grid/Single sizes; `tools/capture-library-fixtures.cjs`: earlier CDP diagnostic; `tools/compare-library-fixtures.py`: exact hashes, finite-pixel checks, perceptual RAF exception and small difference review images |

Batch 5a focused diagnostic: `codebase/tests/library-edited-sharp.js` runs real
copy ARW/NEF/TIFF load/present, capture and stored/restart checks. Use before /
after / restart via `HDR_BATCH5A_PHASE`, with a disposable `test-` profile for
isolated cache storage. `HDR_BATCH5A_PHOTO` restricts it to one filename. It
restores temporary RAW sidecars in finally; registered as a Library diagnostic.

`tools/v1-control-panel-review.cjs` checks real-Electron menu hover, icon containment, Control Panel ordering, SDR-only Match, neutral Tab focus versus pointer focus, sentence-case headings, zoom geometry, adjacent status actions and Export preview/grid transitions in all three themes; captures go to `output/v1-control-panel-fixes/`.

November 4 thumbnail stall: `library_estimates.embedded_jpeg_header` inspects
rendered TIFF RAW/SubIFD JPEG headers and DCT sizing; preview grants forward
the actual edge. Desktop's existing collect/reclaim and pressure paths include
delivery, whose narrow `delivery-memory-preload.cjs` reports job idle/busy.
`desktop/library-thumbnail-memory-check.cjs` is an opt-in helper through
`quick-library-check.cjs --thumbnail-memory`, exercising Grade on test copies
and browsing original DxO DNGs read-only. It measures pre-job/peak/two-second
private bytes and takes a post-job heap snapshot. November 5: `gpu-delivery.js`
runs every job in a separate async frame before signaling idle; the polling
frame no longer retains photo buffers. `tests/gpu-delivery-lifetime.test.js`
checks reachability across all five routes on success, failure and cancellation.

November 14 minimum-Mac Library: `library-scenes.js` protects transient camera
discovery before source admission and prioritises RAW header probes. Header
qualification in `library_embedded_jpeg.py` covers RAF, CR3 image tracks and
Olympus/Panasonic preview IFDs; `library_estimates.py` retains approved rates.
`library_dng.inspect_source` scopes the already-qualified reduced linear-DNG
reader away from full-native preflight. `library_picture_errors.py` returns a
remembered refusal with an otherwise usable camera/original plan, preventing
another source grant for the same refusal. `quick-library-check.cjs --survey
--all-files` adds ordinary scrolling to the minimum thumbnail size, full-folder
coverage, per-photo routes/grants, exact input-action clocks and host load. The
default check requires the visited viewport and records unvisited rows separately.
The independent census cannot silently exit before the scenario completes.

### Selected native Library GPU owner (November 5)

`library-gpu-raw.js` transfers the selected development's GPU grant and owns
its native planes/background publication. `gpu_delivery.py` counts and
preempts that retained owner. `library-gpu.js` packs visible rectangles with
a transport-only compute shader and reuses Grade finishing; `library-scenes.js`
reserves the remaining GPU room and saves after presentation. `photo-library.js`
reloads released owners and starts background publication after canvas swap.
`tests/library-native-direct.js` covers pixels, crop, reuse, CPU fallback and
Grade/memory hand-over; the broker unit check covers waiting delivery preemption.

November 6: `library_scheduler.py` serializes heavy TIFF/EXR/PFM/HDR decodes
across Library windows using existing grants and safe points. `photo-library.js`
uses the existing embedded-only media-browser thumbnail route for TIFF stand-ins
in grid/filmstrip and Single quick pictures; no full TIFF decode is requested.

`tools/ui-polish-round3-review.cjs` captures small three-theme tab, workflow
bar, Library and Export title crops and checks rendered tab sizes, menu
open/Escape and stable title hover geometry at 2560 and 1440 px widths. Run
through `tests/run-in-electron.js`; output is `output/review/ui-polish/round-3/`.

`tools/ui-polish-round4-review.cjs` checks title/tab fonts, unchanged workflow
number size, Export empty-state geometry, switch/disabled-button materials,
menu casing, Resize fit and Library toolbar containment at 2560 x 1440 and
1100 x 720 in all three themes. Run through `tests/run-in-electron.js`;
registered as a UI diagnostic. Crops: `output/review/ui-polish/round-4/`.

`tools/ui-polish-round5-review.cjs` captures each selected workflow page in
three themes at 2560 and 1100 px, checks badge geometry, title font, containment,
click/keyboard/ARIA navigation and simulated macOS inset spacing. Registered
as a UI diagnostic through `tests/run-in-electron.js`; crops are in
`output/review/ui-polish/round-5/`.

`tools/ui-polish-round6b-review.cjs` captures toolbar fit in three themes at
1100/1200/1201/1300/1500 px with supported panels open/closed. It checks
control containment and overlap, includes an icon tooltip crop, and cleans up
its disposable Electron profile (reporting OS/policy blocks). Registered as a UI diagnostic; run through
`tests/run-in-electron.js`. Output overwrites `output/review/ui-polish/round-6/`.


November 10 deletion/navigation checks: `tests/library-collection-removal.test.js`
executes current album/pin controllers and navigation functions with controlled
request order/failures, empty fallback and neighbour selection.
`tests/library-membership.js` covers real unpin failure recovery and active
manual/smart deletion without pins; `tests/library-delete-file-commands.js`
covers mixed source/copy deletion and Single middle/last/all removal.
File-command source reservations in `library_file_commands.py` and
`sessions.py` serialize activation against destructive work; mixed-copy
recovery waits for normal sidecar writer durability before clearing records.


Focus source-only loading and cache reuse (November 10):
`library_overlays.full_focus_source` uses the default normalized RAW loader
with `loader.load_image(analyze_hdr=False)` to avoid unused Grade setup and
HDR classification; linear DNG retains its established decoder.
`library_api.OverlayRequest.cache_only` probes stored maps without starting
work; `library-overlays.js` prefers valid full maps for Single/Compare and
matching filmstrip sources, preserving half-first on a cold miss.
`tests/test_focus_source_loading.py` checks source equality/defaults,
classification/cancellation and unchanged route boundaries;
`tests/test_focus_cached_map.py` checks no-build lookup, stale source and
graded refusal. `library-overlays.test.js` covers retained validation, optional
lookup failure, priority and subscriber lifetime. Native filter experiments
were rejected; `library_focus.py` is unchanged in this round.


Camera-first cold Focus (November 10): `library_overlays.camera_focus_source`
extracts a bounded oriented camera JPEG without unpacking the RAW sensor;
`OverlayMaps.build(..., quality="camera")` publishes provisional maps with a
direct camera frame. `library_api.OverlayRequest` separates camera Focus
priority/admission from native background work. `library_worker.helper_lane`
uses the existing foreground lane; `library_estimates` uses the existing
bounded quick rate. `library-overlays.js` chooses camera/full refinement,
orders large surfaces first and cancels its dwell timer on navigation/off.
`test_focus_camera_source.py`, `test_focus_camera_api.py` and
`test_focus_camera_quality.py` cover decoding/admission, source identity,
placement, cancellation and synthetic sharpness limitations. The focused
Electron driver `tests/library-focus-camera.js` uses the shared badminton
RAW fixture folder (or `LIBRARY_FOCUS_CAMERA_FOLDER`, at least ten RAWs), no
photo copies, a fresh profile, filmstrip/fullscreen navigation and native
refinement after dwelling. It is registered in the release inventory.


Exposure mask simplification/priority (November 10): raw_exposure_regions
combines channel-dark comparisons directly in CFA cells, marking incomplete
cells false before expanding once; highlights, verification and fallback
retain exact behavior. Selected Single/Compare Exposure requests use 30/main,
filmstrip/grid use 85/kept, native Focus remains 82/85. Tiny/partial-group
cases extend test_library_overlays.py; library-overlays.test.js and
test_focus_camera_source.py check selected/background routing.
The release-registered library-exposure-culling.js reuses shared RAWs in a
fresh profile, optionally --focus, records navigation/request traces and
never writes source photos. tools/exposure-memory-diagnostic.py is a
Windows-only, standalone RSS experiment for one specified RAW per process;
its memory measurements are not shipped scheduler estimates. A pending-job
backend sharing prototype was rejected and is not part of the code.


Exposure admission (November 10): library_exposure_admission.py proves flat
ARW/CR2 eligibility from TIFF/JPEG headers and owns the approved rate 12.
library_estimates.exposure_reservation resolves (kind, bytes, reason), with
conservative CPU fallback; backend_grant uses that resolution for reservation
and scheduling. The API selects this path only for Exposure, preserving
Focus/picture/Grade behavior. test_exposure_admission.py covers header-only
parsing, Canon colour/subsampling rejection, malformed/unknown fallbacks,
rate/minimum, slot classification and memory gating. The culling driver now
samples grants/whole-app memory and offers --paced and --canon modes, with
sampler cleanup on both success and failure.

November 10 component-sheet pass: `tools/component-pass-review.cjs` is the
release-registered UI diagnostic through `tests/run-in-electron.js`. It checks
four-theme segment depth, equal curve tabs, icon-only Crop naming/geometry,
empty and populated Local list geometry and permanent list rails; captures
Default Dark and Default Light in `output/review/component-pass/`. Shared
materials live in `visual-tokens.css`, application rules in `visual-controls.css`,
list wells in `control-panel.css`, and Library sections in `photo-library.css`.
Graph-only paint is in the existing curve/equalizer/highlight/scope drawing files.

## Deep Clean delivery

`denoise_bayer.py` owns shared signed Bayer preparation.
`denoise_high_iso.py` owns the Deep Clean eligibility and signed Bayer wire
format. `gpu_delivery.py` spools it for the hidden worker, which uses
`high-iso-grade.js` to blend native Grade terms for both lanes before the
existing GPU delivery graph. The CPU fallback is in `denoise_high_iso_cpu.py`,
with Bayer and late RGB stages in `denoise_high_iso_bayer.py` and
`denoise_high_iso_scene.py`. `tests/deep-clean-delivery.js` checks saved
files, the decoded HDR ceiling and optional finished CPU/GPU parity.

## Tool hints and delivery

`frontend/key-hints.js` supplies context-sensitive status-bar shortcuts.
`frontend/retouch-ui.js` owns the two-click repair interaction.
`frontend/export-ui.js` keeps the export log under Advanced settings;
progress is reported through the shared status bar. Full-size Proof reuses
the export delivery render; CPU and GPU are compared within perceptual tolerances.

November 11 export repeatability: `tests/gpu-delivery-repeat.js` forces independent
saved-grade exports at different admission caps; `tests/helpers/export_repeat_compare.py`
compares actual finished inputs with `delivery_colour.py` limits, reporting
decoded renditions separately (November 16 split). No render path changed.

November 11 Grade release diagnostic: `codebase/tests/performance/grade-release-sweep.js`
captures the live Grade control inventory, per-control exact-presentation waits,
texture change/reset observations, typed values, native-pointer presentations and
before/active/reset Exposure references. Run one module per shared GPU lock;
method and limits are in `codebase/tests/performance/README.md`. It is diagnostic,
not an export-agreement or automatic release gate.
The companion `codebase/tools/grade_sweep_summary.py` overwrites the compact JSON and CSV observation ledgers; coverage gaps never count as passes.

Grade sweep launch ownership: `codebase/tools/run_grade_batch.py` acquires the shared lock through atomic `os.mkdir`, monitors the owner token, runs one Electron driver and releases only its own folder.

November 14 HDR encoding allowance: `hdr_ceiling.ENCODING_ALLOWANCE` owns the
1% initial-encode allowance used only by enabled Highlight Compression delivery.
`exporters.py` passes it through all three HDR codecs; Proof shares those
backends. Library cache writers omit the ceiling. `tests/hdr-ceiling-delivery.js`
covers all codecs on 1600px real-photo ACEScg EXR pixels derived read-only from
a RAW, CPU/GPU and both Proof sizes (`--native-source` keeps the original);
`tests/performance/hdr-ceiling-cost.py` compares whole exports with/without
post-encode decoding (CPU, or `--gpu` for real Electron request timing on the bounded real-photo fixtures) and
records real-photo correction rounds. Both run
serially under `tools/gpu-run-lock.py` for qualification.

W7 interface shared components (November 15): `frontend/tooltips.js` owns all
renderer tooltip timing/copy conditions/bounds; `library-picker-view.js` and
`library-picker.css` own the shared grid/list chooser, `library-folder-picker.js`
its folder/source selection and temporary previews, and `image-picker.js` the
single-source adapter used by `media-browser.js`.


November 16 native JXL memory: `exporters.py` reuses `cpu_strips.py` only for
exactly supported native grades with identity output finishing; unsupported
spatial/resize/sharpen/frame work keeps its existing graph/admission. The
`gpu_delivery.py` decision cache also owns the deterministic bounded-CPU
fallback. `jpegxl_stream.py` binds public libjxl 0.11+ APIs in the already
bundled codec library, without a new executable. `jpegxl.py` quantizes integer
lossless chunks at effort 3 and verifies exact own-source samples/ceiling by
scanline. Ordinary preparation is banded too; ordinary HDR correction retains
one nits map, filled through the same decoder. `proofing.py` reuses only its
uniquely owned CPU SDR output for banded endpoint conversion. The standalone
`tools/qualify-jxl-native.py` records admitted/refused native CPU work; the
registered `jpegxl-high-fidelity.js --native-photo NAME` measures the complete
Electron tree and full Proof identity. Both use approved originals without
per-run photo copies. Limits and final scoped results live in Memory and
caches, Export/Proof and the performance table.

## Recent changes

### November 27: Film Look dropdown previews

`film-select-preview.js` binds native base-select option focus to a temporary
recipe transaction; `app-boot.js` routes only Film selects through it.
`edit-commands.js` excludes those drafts from document/history sync, while
`adjustment-controls.js` renders committed-only controls and markers.
`film-select-preview.test.js` covers no-op/cancel/commit/save races;
`helpers/film-select-preview-ui.cjs` exercises the actual picker, history,
redo and stale coordinator tokens through the existing Film panel driver.
`helpers/indicator-dots.cjs` checks shared panel headings in three themes.

### November 16: interruptible Grade preview work

`zoom-navigation.js` retires old-scale coordinator work before zoom dispatch;
`render-coordinator.js` gives catch-up background priority, scale identity and
pan cancellation. `webgpu-preview.js` fences its existing tile batches only for
preview catch-up. `app-boot.js` keeps the watchdog out of queued/device-fenced
scheduler work. `scope-requests.js` defers first-picture GPU scopes and cancels
obsolete CPU scopes at GPU handoff. No shader, budget or delivery route changes.

`tests/performance/stacked-raw-latency.js` measures native input, GPU completion,
zoom/pan, tiers, RAW/Film ablations and controlled queued-catch-up races on one
reused RAW/sidecar copy. `--before-zoom` restores former scheduling inside the
disposable renderer; small final crops check exact displayed-pixel regression.
`preview-watchdog.test.js`, `scope-gpu-handoff.test.js` and the coordinator tests
cover real-busy versus orphaned work, cancellation and preserved CPU fallback.

`tests/performance/grade-realtime-matrix.js` freezes an authored Grade recipe,
native pointer paths and a centered viewport across four zooms. Its observer
records accepted visible coverage and samples the desktop memory relay. Its
report helper separates live draw gaps from exact settle and renders optional
same-protocol baseline diffs. The renderer's optional `HDRGradeMatrixSpan`
records existing tiled queue and encode boundaries only for this disposable
test. No workload or timing query is added.

[`tests/performance/grade-workflow.js`](../../codebase/tests/performance/grade-workflow.js)
shares the heavy recipe, pointer gestures and observer. It retains the edits,
wheels toward 100%, drags the Navigator across new and previously seen areas
and measures mounted coverage at animation frames. The [Neo replay](v1/scorecard.md#neo-grading-replay--v1-114)
separates the last input, current grade, sharp frame, Ready and background
completion. The optional peak experiment changes only the disposable renderer.

### November 17: optional RAW Pixel cleanup

`backend/hdr_finisher/raw_pixel_cleanup.py` owns the provisional per-phase noise
fit, unchanged bright-only hot-pixel detection and cleanup ordering.
`raw_speck_cleanup.py` owns the optional signed soft noise-envelope clamp,
fixed absolute floor, component/similarity protection and bounded original-context
strips. `raw_import.py` / `library_cpu_bands.py` run both before highlight
evidence/AHD. `library_gpu_raw.py` runs the same CPU sensor step when speck
cleanup is enabled, marking `pixel_cleanup_applied` to suppress a second hot
filter; the hot-only path still passes its profile to GPU normalization in
`frontend/library-gpu-raw.js`. No new shader, cache or budget.

`session-import.js` owns the cleanup and lens drafts, including the threshold
and the Re-develop source button's applied state. `sessions.py` and
`edit-commands.js` restore the changed recipe sections and source pixels in
one Undo/Redo step. `RawImportSettings.pixel_cleanup` participates in
saved recipes, development identities and selective paste. `test_raw_pixel_cleanup.py`,
`test_raw_speck_cleanup.py`, `test_raw_pixel_cleanup_state.py` and
`raw-pixel-cleanup.test.js` check sensor behavior, exact Off development,
shared GPU sensor transport, state and saving. `raw-pixel-cleanup.js` /
`helpers/raw_pixel_cleanup_fixture.py` cover GPU parity and byte-identical
old/explicit-Off recipes. `raw-pixel-cleanup-delivery.js` reuses the real-RAW
Edge colour/Library/Proof/export check. `raw-development-settings.js` checks
the grouped controls, no development on edit, one development on Apply and
the resulting Undo/Redo in Electron. `tools/measure_raw_specks.py` measures
native added development cost and absolute-floor comparisons read-only under
the shared machine lock. Outcomes are in Import/RAW and the performance table.

### November 17: signed Bayer RAW integration

`backend/hdr_finisher/signed_ahd.c` implements bounded signed AHD;
`signed_raw.py` loads its native library and owns strip/half-size/orientation
handling. `tools/build_signed_ahd.py` builds it for setup and both PyInstaller
specs; Flatpak compiles it in the SDK. No runtime compiler is required.
`raw_import.py`, `library_cpu_bands.py` and the Library quick transport consume
it. `frontend/library-gpu-raw.js` shares the signed Bayer/Lab/linear tail;
`library-rgb-gpu.js` bypasses source projection only for DNG, not ordinary RGB.
`test_signed_ahd.py`, `test_signed_raw_development.py`, `test_library_gpu_raw.py` and the focused
`signed-raw-parity.js` / `helpers/signed_raw_fixture.py` cover signed behavior.
X-Trans and the full GPU/delivery/package qualification remain open.

### November 16: safe linked SDR after Match

`backend/hdr_finisher/sdr_link.py` selects the trial output tail and checks
linked-only target-relative ordering plus unchanged body/white-growth/exposure
gates. `sdr_match.py` falls back to its independent fitter on rejection.
`adjustments.py` and `webgpu-shaders.js` share HDR creative/Film/local semantics
with an SDR-only output tail; `gpu-params.js` selects common scene parameters.
`sessions.py`, `sdr-match-ui.js` and `control-panel.css` own atomic link/unlink,
local/history behaviour and the visible panel. `hsl_sampling.py` / `render_cache.py`
select the HDR hue stage while linked. `library_paste.py` excludes link metadata
and unlinks SDR creative pastes. No new pixel cache or budget.

`tests/test_sdr_link.py`, `sdr-linked-render.js`, `sdr-linked-interaction.js`
cover history, bypass/overlap/hue masks, real app and pre-encode CPU/GPU/Proof.
`tools/qualify_sdr_link.py` reproduces both ordering policies over the original
49 cases. `tests/performance/sdr-linked-slider.js` records whole waits with the
machine window and an isolated former-eager-prefix before condition.


### November 16: actual finished delivery inputs in tests

The unpackaged Electron runner enables `tests/helpers/delivery_capture/` only
for delivery-comparison drivers. Its Python startup hook records the actual
finished export inputs (including locals, finishing, framing and watermark),
not a reconstructed recipe. `tests/helpers/delivery_comparison.py` separates
the unchanged pre-encode renderer gate from report-only own-source encoding
fidelity and decoded-file pair diagnostics. Captures live in the disposable
test profile and are removed with it; no production encoder or default changes.

`codebase/tools/encoding-fidelity-fixes.py` is opt-in CPU research, not a
shipping encoder path. It reuses finished capture arrays or the approved
1024px whole-photo recipes; measures preparation, compression and ceiling
correction separately; and tries decoded-base gain fitting, unfiltered maps,
private libavif range/colour-space options and lossless JXL. Its alternate
12-bit AVIF reconstruction is a measurement diagnostic only. The private
libavif baseline must match shipping bytes; temporary encodes and patches
never replace bundled binaries. `tests/test_encoding_fidelity_options.py`
checks input immutability, restoration on exceptions and source-patch guards.

### November 16: isolated equal-input Film research

`codebase/tools/film_equal_input_trial.py` runs opt-in charts, reduced shared
RAWs, read-only saved-grade comparisons, output-tail ablations and CPU timings
against an optional frozen backend. It never materializes shipping recipes or
changes the processing order. `film_equal_input_trial.cjs` is the isolated GPU
prototype; its first compilation failed and the correction is GPU-unvalidated.
Both are diagnostic-only in the release inventory. Results and limitations:
`reports/film-look-equal-input-trial-2026-11-16.md`.

`codebase/tools/linked_sdr_tail_probe.py` re-renders the 49-case baseline and
searches simple post-Film Exposure/Saturation/HC/gamut alternatives on the two
original charts. It never imports into the app or edits a recipe; the failed
acceptance checkpoint leaves linking unimplemented. Behavioural tool checks:
`codebase/tests/test_linked_sdr_tail_probe.py`. Results are section 9 of the same
report; each JSON fingerprints its code and inputs.

### November 16: JPEG Ultra HDR drift research

`codebase/tools/jpeg_encoding_drift_probe.py` is a non-shipping diagnostic:
it instruments a separately downloaded pinned libultrahdr source tree, dumps
pre-JPEG map stages, and measures codec sensitivity, own-source fidelity and
partial-headroom renditions. It does not replace bundled encoders or touch
production settings. Findings: `reports/encoding-drift-jpeg-ultrahdr-2026-11-16.md`.

### November 15: H1 colour-picking interactions

`frontend/hsl-panel.js` owns per-activation HSL sample acceptance;
`frontend/mask-gestures.js` waits for acknowledged edits before Local Hue/Luma
sampling and binds replies to the current lane/mask/gesture.
`tests/hsl-picking.js` exercises real-RAW clicks, wheel and sampling-gizmo
gestures, cancelled results and an overlapping save in both lanes.
`tests/hsl-picker.test.js`, `mask-sampling.test.js` and
`test_hsl_integration.py` check asynchronous results and clicked-pixel/mask
correctness without depending on source wording.

### November 15: button tier review

`codebase/tools/button-tiers-review.cjs` runs through the Electron harness and
shared GPU lock, measuring 30px panel / 26px compact actions in all three
themes at 2560x1440. Crops and geometry overwrite
`codebase/output/review/button-tiers/`; it uses a generated disposable image
and never saves changes to a real project.


### November 14: native source-stream admission

`render_cache.SessionRenderCache.native_source_stream` proves when a GPU upload
can borrow an existing native float32 lane without resizing or geometry work.
`main.webgpu_proxy_stream` then uses `resource_preflight`'s bounded-strip host
estimate; all other sources retain full host preflight. No new cache is added.
`tests/test_native_source_stream.py` covers exact bytes, source reuse, reserve
refusal and exclusion of allocating paths.

### November 13: compact grant diagnostics

Library jobs emit library_grant_completed on completion, failure or cancellation,
with outcome, monotonic asked/granted/finished times, wait/run milliseconds and
shared grant fields. asked_fields/granted_fields store only earlier values that
differ from the final shared fields. Exceptional grant events remain. The regular
memory census emits library_grant_stalled once per waiting/running phase after
60 seconds (diagnostic only; scheduling unchanged). No existing general grant
stall threshold/report was present. The November 29 Grade gesture work
summarizes fast, uncontended upkeep grants in ordinary runs and preserves
individual events in test mode. See [Desktop diagnostics](logging.md).

### November 16: offline RawNIND Denoise prototypes

`codebase/tools/denoise_eval/candidates/rawnind.py` contains optional CPU ONNX
linear/Bayer adapters, bounded phase-aware tile gathering, one global gain and
strength blends. `measure_rawnind.py` wraps the existing harness and native-frame
measurements with a 2.5 GB RSS guard, disposable disk-backed arrays and isolated
review output. `codebase/tests/test_denoise_rawnind.py` checks results and CFA
packing; model-dependent cases skip without local weights. These modules are
research only and are not imported by the editor. Findings:
[RawNIND prototype](research/denoise-v1-2026-11-16/rawnind-prototype.md).

`ai_highlights.py` and `ai_highlights_measure.py` in the same research directory
test original-sensor Bayer AI with signed AHD Opposed/Edge reconstruction,
sensor/reconstruction-support region blending, native-frame cost, boundary
metrics and small decision crops. `tests/test_ai_highlights_research.py`
checks mask/blend results, Bayer phases and the unchanged original-sensor gain
anchor. These are offline experiments, never production imports; findings:
[AI highlights](research/denoise-v1-2026-11-16/ai-highlights.md).

### November 26: portable Denoise research builds

`codebase/tools/denoise_eval/candidates/native_build.py` builds the offline
signed-AHD and LMMSE research libraries: discovered Visual C++ on Windows,
unchanged Clang commands on macOS/Linux. Temporary compiler files stay outside
the checkout; no production processing or packaged helper changes.

### December 7: offline Bayer NLM sweep

`prototypes/high-iso-denoise/step9-nlm-sweep/run_sweep.py` reuses Step 8
Bayer packing, float confidence AHD and the Step 6 reference stack. The
local `sweep.py` shares patch costs across the weight sets in `settings.py`.
`sweep_page.py` writes the native and enlarged crop sheets and their index.
[Controls and results](../../prototypes/high-iso-denoise/step9-nlm-sweep/NOTES.md).

### December 7: high-ISO Step 15a GPU baseline

`denoise_high_iso.HighIsoBayerSource` shares the cleaned sensor and signed
Bayer calibration with Fine Grain. It fits Sony row offsets once on the
original whole sensor, fits the scene-noise model on stock AHD windows,
and serves bounded packed regions in sensor coordinates.
`frontend/high-iso-gpu.js` takes these regions through the exact staged
Step 14 NLM, green reconciliation, float AHD and scene repairs. Its
retained output carries pre-gate ACEScg plus a luminance guide in alpha.
The full or gentle gate returns scene-linear ACEScg for the existing
orientation, Lensfun and calibration path. Nothing calls it from Grade yet.

From `codebase`, generate references with
`.venv/bin/python ../prototypes/high-iso-denoise/step15-baseline/make_reference.py`
(requires the existing Step 13 metrics and PNGs). Then run under the shared
lock with `.venv/bin/python tools/gpu-run-lock.py --label step15 -- node
tests/run-in-electron.js tests/high-iso-step15.js --verify-source`.
`--timing-only` separately measures the real 42 and 50 MP RAWs and the native
viewport. Only the review crops and JSON stay in
`output/review/high-iso-denoise/step15-app-baseline/`; the CPU reference
scratch can be removed after comparison.

### December 9: High ISO light-halo cleanup

`frontend/high-iso/nlm-halo-pilot.wgsl` uses the median-anchored
edge-stopping guides. The default has σ = 3 and σ = 2 passes. The
saved `high_iso_stronger_halo_cleanup` option uses the shared σ = 2
guide with matching energy and overlap LUT. Both options persist Fit
terms under separate keys. Changing options drops recipe-specific
terms while retaining the Bayer upload and last presented frame.
After either High ISO recipe checkbox changes, `denoise-ui.js` queues
`high-iso-grade.js` to prepare Fit and the middle zoom from the same
native pass at idle. Foreground viewport work can interrupt the
preparation. Exact Fit from disk is published before its optional
middle zoom is rebuilt. `zoom-navigation.js` can temporarily use the
last whole picture of the same photo and geometry to cover the wheel.
The same completeness check excludes partial canvases after a method
change or eviction. An idle refill also follows a switch back to High ISO
at zoom or a displayed allocation that displaced a zoom level. On photo
switch, `project-documents.js` retains the outgoing layout without accepting
it for the new session. The first new picture in `viewer-status.js` releases
the layout. `tests/high-iso-zoom-coverage.js` samples compositor pixels rather
than inferring coverage from a visible canvas.
The reduced feathered-brush route in `render_cache.py` uses the same
normalization strips with frame dimensions alone, avoiding a cold RGB mip
for viewport mask tiles.

The same mounted cover and photo handoff also serve GPU Fine Grain.
`zoom-navigation.js` allows zoom-out above Fit to start from a complete
mounted cover and keeps the original display renderer. A cold Fit
handoff retains the magnified layout until Fit is ready.
`webgpu-preview.js` passes the viewport's
cancellation signal to its Bayer requests. The optional `--fine-grain`
mode of `tests/high-iso-zoom-coverage.js` exercises both changes on
the two Sony RAWs.

`prototypes/high-iso-denoise/step11-gated-pilot/halo_pilot.py` is the
offline CPU reference. Generate both reference sets by passing
`--pilot fix1` or `--pilot fix2` with a separate `--output` to
`step15-baseline/make_reference.py`. Under the GPU lock run
`tests/high-iso-step15.js --pilot=fix1` or `--pilot=fix2` with
`HDR_FINISHER_HIGH_ISO_PARITY_REFERENCE` set to the corresponding
directory. The locked `tests/high-iso-halo-review.js` Grade driver
uses the real checkbox and checks picture coverage and both disk
caches. Its `--zoom-recipe` replay changes both options at 234% on
DSC05293, wheels out and checks Fit and middle reuse. High ISO still
has no Export or Proof route.
