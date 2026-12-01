# Second review findings

**Status, Mac, November 29.** Applied: C1-C5, I1, I2, I3 (scopes and zoom
cancel), I5-I8, M1-M5 and the Peak Fit crop (152,441 pixels byte-identical on
Metal, same anchors, nothing above 1,000 nits). M1's cleanup was already there;
it now has a test. Not applied: I3's SDR idle peak (it is neither cached nor
recorded; borrowing another anchor would change the adopted Fit); I4's
metadata-only source (the level steps down instead, see memory-and-caches);
I9 (the frame phase matched cores and old tiles byte for byte, but packed cores
still differ from Direct in 2 to 4 words through half-float rounding, so it was
stopped; see the performance table). I7's chained Detail halo adds 7.6%
processed pixels for Global plus Local Detail and nothing for one stage.

Read-only review of `740846f5..9901173b`. Start with C5, then C1 to C4. The Denoise design at the end describes what `6b55e54c` and `0c734dd7` already do, plus the two parts still open: the frame-anchored 16-pixel phase (I9, removes the 14 changed edge samples) and evicting unused middle levels (C5).

Reviewed `git diff 740846f5..HEAD` on `fix/pc-round-2026-11-29` (read-only). Note that commits `6b55e54c`, `0c734dd7`, and `9901173b` landed on the branch during the review; all line numbers below are verified against current `HEAD` (`9901173b`), with differences from `6831e7dc` noted explicitly.

---

# Ranked Findings

## Critical

### C1. WebGPU device loss leaves the dead/stale canvas accepted and skips re-render (both GPU rebuild and CPU fallback)
- **Where:** `app-boot.js:102-129`, `app-boot.js:1239-1257`, `preview-pipeline.js:339-351`, `preview-pipeline.js:1187-1205`, `webgpu-preview.js:873-936`
- **Concrete scenario:** While viewing a photo in Grade (Fit or custom zoom), a GPU reset fires `hdrfinisher:webgpulost`. `rebuildGpuPreview` rebuilds the device (`resetSession` increments `resourceGeneration` and clears `gradeCanvasSwaps` and parked `grain-preview-layer` entries, but leaves `els.previewCanvas.hdrWholeFrame`, `hdrFrameRegion`, active unparked `hdrSharpDetail`, and `state.acceptedPresentation` untouched) and calls `settlePreview(state.currentView)` without invalidating. `settlePreviewFrame` returns early at `preview-pipeline.js:339-351` because `acceptedPresentation` still matches `generation`, `geometrySignature`, and `refinementProxyLongEdge()`. On permanent device loss (`app-boot.js:1256`), the same early return prevents the CPU fallback from drawing. Worse, `hasValidWholeBase` still returns `true` because `resourceGeneration` is not in `currentWholeFrameKey` and `hdrWholeFrame` was not cleared. Result: a blank/dead canvas accepted as current.
- **Confidence:** High
- **Smallest fix:** On `hdrfinisher:webgpulost` (and inside `rebuildGpuPreview` before `settlePreview`), clear `els.previewCanvas.hdrWholeFrame = null`, call `clearDenoiseDetail()`, clear `state.acceptedPresentation = null`, and pass `{ force: true }` (or bump `previewGeneration[lane]`) into `settlePreview`.

### C2. `holdZoomForWholePicture` Step 3 CPU fallback sends `execution: "strips"` at 100% zoom, failing with HTTP 409 on graphs with locals or spatial film
- **Where:** `zoom-navigation.js:110-114`, `preview-pipeline.js:581-582`, `preview-sizing.js:110-115`, `main.py:1050`
- **Concrete scenario:** Photo has a local adjustment or spatial Film Look (Halation/Mist/Softness). User edits at 100% and hits Fit or wheels out while GPU whole-frame refresh fails (e.g., `app_memory_ceiling` or GPU refusal). `holdZoomForWholePicture` (and `memoryFallback` at `preview-pipeline.js:463-474`) calls `renderPreviewForLane(lane, true, edge, { wholePicture: true, denoiseFallback: true })` at Fit `edge` (~1610 px), while `state.zoomMode` is still `"custom"` at 100%. `renderPreviewForLaneInner` sets `execution: previewExecutionForTier()`, which checks `requiredProcessingLongEdge() >= full` and sends `"strips"` even though `long_edge` is 1610 px. Backend `main.py:1050` enters `adjusted_frame_in_strips` whenever `request.execution == "strips"` (with no denoise/micro) and rejects locals/spatial film with HTTP 409 `strip_execution_refused`. The held zoom aborts and stays stranded at 100%.
- **Confidence:** High
- **Smallest fix:** In `renderPreviewForLaneInner` (`preview-pipeline.js:582`), pass `execution: options.wholePicture || longEdge < fullEdge ? "whole" : previewExecutionForTier()` (or pass `longEdge` into `previewExecutionForTier`).

### C3. `holdZoomForWholePicture` Step 2 (`renderGpuDraft(..., { viewport: false })`) destroys active sharp layers before replay, breaking uncovered pan and discarding parked Clean Grain canvases
- **Where:** `zoom-navigation.js:107-128`, `preview-pipeline.js:1612-1648`, `render-coordinator.js:563-578`
- **Concrete scenario:** Any photo with a GPU luma/compound local mask (where `drawResidentGradeUnderlayer` always refuses at `webgpu-preview.js:6386-6387`) or an uncached Peak Fit anchor: user edits at 100%, then pans past the 18% pad before idle refresh runs. `holdUncoveredGradePan` calls `holdZoomForWholePicture({ mode: "pan", ... })`. Step 1 refuses; Step 2 calls `renderGpuDraft(lane, { tier: "refinement", longEdge: edge, viewport: false, preservePicture: true })` WITHOUT `underlayerOnly: true` while `state.zoomMode` is still `"custom"`. Inside `onFrameSubmitted` (`preview-pipeline.js:1629-1631`), `clearDenoiseDetail()` destroys `hdrSharpLayers` (stretching the 1610 px Fit canvas to 100% before replay) and `acceptPresentation` records `execution: "direct", processedLongEdge: 1610`. When line 127 replays `noteViewerPan()`, `renderCoordinator.panCandidate(lane)` (`render-coordinator.js:568`) requires `accepted.execution === "tiled"`, so `notePan` returns `false`. The viewer is stuck on a blurry 1610 px stretched canvas at 100% until the watchdog fires (~1 s+ later).
- **Confidence:** High
- **Smallest fix:** Pass `underlayerOnly: true` (or a `preserveSharpDetail` flag) from `holdZoomForWholePicture` Step 2 so `onFrameSubmitted` populates `hdrWholeFrame` without calling `clearDenoiseDetail()` or overwriting `state.acceptedPresentation.execution` before the replay step runs.

### C4. Uncovered pan after lane switch/redevelop and window resize/panel collapse can expose a lone sharp patch over an older-grade base or 1×1 blank canvas
- **Where:** `zoom-navigation.js:49-58`, `preview-pipeline.js:1247-1266`, `app-boot.js:576-591`
- **Concrete scenario:**
  1. At 100% zoom, switch lanes (`HDR ↔ SDR`) or redevelop RAW settings (neither calls `rememberZoomScroll()`), make an edit, then immediately pan past the 18% pad before idle refresh runs. `holdUncoveredGradePan` (`zoom-navigation.js:49-52`) returns `false` because `safeZoomScroll?.lane !== state.currentView` (or stale `sessionId`), so the scroll proceeds unheld. `syncSharpPatchVisibility` sets `show = !validBase || ... = true`, leaving the sharp patch as a lone box over the older-grade `hdrWholeFrame` (or 1×1 blank after `retireGeometryUnderlayer`).
  2. At 100% zoom after an edit (with stale `hdrWholeFrame` or retired geometry underlayer), maximize the window or collapse a side panel. `observeViewerSize` (`app-boot.js:576-591`) only calls `applyZoomGeometry()` + `scheduleNavigationThumbnail()`, never checking `sharpPatchCoversViewport` or requesting refinement/underlayer refresh, exposing the stale base or blank margin around the lone sharp patch.
- **Confidence:** High
- **Smallest fix:** Call `rememberZoomScroll()` whenever a covering sharp patch is accepted (`onFrameSubmitted` / `adoptCachedCleanGrainPatch`), and in `observeViewerSize` call `noteViewerPan()` (or `scheduleZoomRefinement()`) when `state.zoomMode === "custom"` and the mounted sharp patch no longer covers the enlarged viewport (and `scheduleZoomRefinement()` when Fit's `gradeFitProcessingEdge()` changes).

### C5. Unused middle-zoom Clean Grain reductions stay in `fineGrainReduced` (601 MB) and Tier 2, starving native 100% Denoise tile admission and causing repeated transient re-resolves (and forcing N1 core-mode fallback on 8 GB Mac / 16 GB PC)
- **Where:** `webgpu-preview.js:3406-3437`, `webgpu-preview.js:4812`, `webgpu-preview.js:5262-5270`, `webgpu-preview.js:8080-8084`, `webgpu-preview.js:8451-8465`
- **Concrete scenario:** Open 50 MP Clean Grain photo at Fit (28 MB `rgba32uint`), then zoom through 30% → 45% (200 MB) → 60% (401 MB) → 100%. `fineGrainReduced` retains Fit + 45% + 60% = **629 MB**, and `reclaimGrainResources` (`webgpu-preview.js:8081-8083`) pins *every* level matching `reducedGrainKey(frame, selector)` in **Tier 2** (never evicted on non-critical pressure). At 100%, `canRetainDenoiseTile` (`webgpu-preview.js:3417-3419`) — and N1's core admission check (`webgpu-preview.js:5262`) — subtract the entire `fineGrainReducedBytes()` (629 MB) from `denoiseTileBudget()`. On `6831e7dc` (12 GB PC), that shrank the 100% tile allowance from ~1,150 MB to ~500 MB: only 21 of 40 overlapping tiles entered `denoiseTiles`, and the remaining 19 failed `canRetainDenoiseTile` (blocked from evicting by `pendingBytes && this.resourceRenderCount` at `webgpu-preview.js:3426`), became `transient: true`, were destroyed at `flushTiles()`, and re-resolved on every single drag frame (~550 ms/picture, 1.3 pictures/s). Even with `6b55e54c`/`0c734dd7` (227 MB native cores), on a 16 GB PC or 8 GB Mac where `denoiseTileBudget()` is 400–600 MB, 629 MB of unused middle levels drives `budget` to 0, setting `fits = false` and silently kicking the renderer off native cores back onto the slow legacy thrash path.
- **Confidence:** High
- **Smallest fix:** (1) In `reclaimGrainResources` (`webgpu-preview.js:8080-8084`), put only the Fit reduction (`fitKey`), currently displayed `reducedKey`, `parkedKey`, and `alternateKey` in Tier 2 — demote all other middle-zoom `fine-grain-reduced` levels to **Tier 0**. (2) Before admitting native tiled Denoise tiles/cores (when `!options.fineGrainReduced`), if needed native tile/core bytes exceed `denoiseTileBudget() - fineGrainReducedBytes()`, evict non-Fit `fineGrainReduced` entries first so Fit (28 MB) stays warm and the full tile budget is available for 100%.

---

## Important

### I1. `grade-gesture-diagnostics.js` double-counts `denoise_resolves` (`resolveCalls + tileResolves`)
- **Where:** `grade-gesture-diagnostics.js:20`, `webgpu-preview.js:6190`
- **Concrete scenario:** In `final-DSC00636.ARW-clean_grain-hdr-drag-runs.json` (`drag-100`), 3 interactive renders (2 completed, 1 cancelled) performed `19 + 20 + 19 = 58` tiled `resolveDenoiseProxy` calls (`denoiseCounters.resolveCalls += 58`, `denoise_misses = 58`). The 2 completed renders also added `19 + 20 = 39` to `gestureCounters.tileResolves` (`webgpu-preview.js:6190`). Line 20 sums both (`58 + 39 = 97`), reporting **97 resolves** when only **58** actually occurred (and inflating every non-zero tiled resolve count by up to 2×).
- **Confidence:** High
- **Smallest fix:** Remove `+ (renderer?.gestureCounters?.tileResolves || 0)` from `grade-gesture-diagnostics.js:20` (and increment `denoiseCounters.resolveCalls` on the Micro tile path if Micro resolves should be counted there, instead of summing overlapping counters).

### I2. `currentWholeFrameKey` misses Standard Denoise live updates & Recalculate, exposing older Denoise on zoom-out
- **Where:** `preview-pipeline.js:1187-1197`, `denoise-ui.js:479-626`, `denoise-ui.js:955-980`
- **Concrete scenario:** At 100% zoom with Standard Denoise on, adjust a Denoise slider via keyboard/wheel/double-click reset (`runLiveDenoise` with `interacting === false` at `denoise-ui.js:959-980`) or click Recalculate (`recalculateDenoise`). The 100% sharp patch redraws with the new Denoise parameters without calling `invalidatePreview(lane)`. Because `currentWholeFrameKey` omits `denoise[lane].controls` and relies on `state.previewGeneration[lane]` bumping, `hasValidWholeBase` returns `true` on zoom-out/Fit, immediately exposing the pre-change Denoise Fit picture and adopting it as exact.
- **Confidence:** High
- **Smallest fix:** Include `state.denoise[lane]?.controls` (or a monotonic Denoise control revision counter) in `currentWholeFrameKey`, OR call `invalidatePreview(lane, { markDirty: false })` on non-interacting `runLiveDenoise` and `recalculateDenoise`.

### I3. Idle `backgroundUnderlayer` deletes `scopeSources` (forcing CPU scope fallback on adopted Fit) and still runs SDR Peak Fit reduction
- **Where:** `webgpu-preview.js:6637-6646`, `webgpu-preview.js:7150-7163`, `webgpu-preview.js:7296`, `scope-requests.js:363-415`, `preview-pipeline.js:1207-1220`
- **Concrete scenario:**
  1. User edits at 100%, waits for idle Fit refresh (`backgroundUnderlayer: true`), then hits Fit. `webgpu-preview.js:7296` deleted `this.scopeSources.delete(canvas)` during the idle draw. `adoptGradeWholePicture` accepts the Direct Fit without redrawing. When `scheduleZoomScopeRefresh` fires 200 ms later, `runGpuScopeRequest` skips `renderScopeProxy` (only runs for `"tiled"`), `analyzeScope(canvas)` gets `null` from `scopeSources`, and scopes fall back to the slow CPU backend endpoint (same breaks `copyComparisonPicture` on lane switch).
  2. On SDR with Highlight Compression on, `finishedSdrAnchor` (`webgpu-preview.js:6637`) does not check `!backgroundUnderlayer`, so an idle Fit refresh submits and awaits `runPeakReduction` (`webgpu-preview.js:7150`) and caches into `peakReductionCache` — violating the invariant that idle refresh never affects peak/scopes.
  3. Also, `queueContinuousZoom` (`zoom-navigation.js:19-38`) defers `cancelGeometryUnderlayer()` until rAF, and `scheduleGradeUnderlayer`'s `isCurrent` omits `!gradeZoomMoving() && !pendingCustomZoom()`, leaving a 1-frame window where idle refresh can start right as wheel zoom begins.
- **Confidence:** High
- **Smallest fix:** Gate `finishedSdrAnchor` with `&& !backgroundUnderlayer` (let `backgroundUnderlayer` borrow the cached/carried anchor at line 6640); record `scopeSources` on `backgroundUnderlayer` once its intermediate is valid (or let `runGpuScopeRequest` render a scope proxy when `scopeSources.get(canvas)` is absent); call `cancelGeometryUnderlayer()` synchronously at the top of `queueContinuousZoom`.

### I4. Reduced Clean Grain middle zoom fetches an unused full-resolution source proxy and thrashes on 8 GB Mac / small budgets
- **Where:** `webgpu-preview.js:6354`, `webgpu-preview.js:6598-6599`, `webgpu-preview.js:8451-8478`, `preview-pipeline.js:1872-1877`
- **Concrete scenario:**
  1. At 60% Clean Grain on 50 MP (`6124×4090`), `webgpu-preview.js:6354` forces `region = null` whenever `reduceCleanZoom` is true, so `loadProxy` fetches, uploads, and charges an entire **6124×4090 whole-frame source proxy** (~200 MB texture / ~465 MB `gradeSourceGrowth` preflight) even though `resizeNativeFineGrain` reads native strips and `encodeTiledGeneration` reads `options.fineGrainReduced.texture` — never reading `proxy.texture`. That extra 200–465 MB charge is a direct contributor to the 45% `app_memory_ceiling` refusal in `tight-4gb-recheck.log`.
  2. When a reduced level exceeds `denoiseTileBudget()` (e.g., 60% = 401 MB on an 8 GB Mac where `denoiseTileBudget()` is ~200–350 MB), `webgpu-preview.js:8471-8478` allocates it as `fine-grain-reduced-transient` and destroys it immediately after render. Because `webgpu-preview.js:6599` passes `interactive = sourceOptions?.tier === "interactive" && !reduceCleanZoom` (`false`), **every interactive slider tick at 60% misses cache and re-runs the full 50 MP strip reduction** (1.5–4 s/frame).
  3. On `app_memory_ceiling` at 45% (`preview-pipeline.js:1872-1877`), Fit safely stays mounted, but `schedulePreviewCapacityRecovery` retries the exact same un-fittable 45% level 4 s later instead of stepping down to a fitting level (e.g., 30% or Fit).
- **Confidence:** High
- **Smallest fix:** Skip loading a whole-frame `proxy.texture` when `reduceCleanZoom` will render exclusively from `fineGrainReduced` (metadata-only proxy, like `0c734dd7`'s `coreOnly`); refuse `reduceCleanZoom` (or step down one zoom level) when `reducedBytes > denoiseTileBudget()` instead of creating a per-frame transient 400 MB strip rebuild during interactive drags.

### I5. Canonical Fit edge latches half-width in side-by-side layout and never re-renders on display moves or window resize
- **Where:** `preview-sizing.js:23-38`, `app-boot.js:576-591`, `app-boot.js:1258-1273`
- **Concrete scenario:**
  1. `gradeFitProcessingEdge()` keys `state.gradeFitSize` on `[sessionId, geometry, width, height, Math.round(innerWidth/128), Math.round(innerHeight/128), dpr]`, omitting `state.compareLayout`. Because `displayedLongEdge("fit")` halves `paneWidth` in `side-horizontal` / `side-vertical`, opening a photo or moving windows while side-by-side permanently latches half-resolution (e.g., 805 px instead of 1610 px) when returning to Single view.
  2. Moving the window between displays of different DPR (e.g., 1× external ↔ 2× Retina laptop) has no `matchMedia("(resolution: ...)")` listener, and `observeViewerSize` (`app-boot.js:576-591`) only calls `applyZoomGeometry()` — never `scheduleZoomRefinement()`. Fit stays at the old display's edge (soft 1× on Retina, or oversized 2× on 1×) until the user edits or zooms.
- **Confidence:** High
- **Smallest fix:** Add `state.compareLayout` to `gradeFitProcessingEdge`'s key; watch DPR changes via `matchMedia` and trigger `scheduleZoomRefinement()` from `observeViewerSize` / DPR change whenever `state.zoomMode === "fit"` and `requiredProcessingLongEdge()` differs from `state.acceptedPresentation?.processedLongEdge`.

### I6. `reclaimGrainResources` underestimates `appTarget` on unified memory when `reservedBytes + gpuGrowth` causes the deficit, and drops 4K/5K Fit proxies out of Tier 2
- **Where:** `webgpu-preview.js:7920-7928`, `webgpu-preview.js:8018`, `webgpu-preview.js:8046-8058`, `webgpu-preview.js:8093-8111`
- **Concrete scenario:**
  1. On an 8 GB Mac (4 GB unified cap), suppose `ceilingBytes = 4.0 GB`, `totalBytes = 3.9 GB`, `reservedBytes = 300 MB`, `requested = 150 MB`. `grainMemorySnapshot` clamps `app_headroom_bytes = Math.max(0, 4.0 - 3.9 - 0.3) = 0`. In `reclaimGrainResources`, `overAppBytes = Math.max(0, 3.9 - 4.0) = 0`, so `appTarget = 0 + (150 - 0) = 150 MB` — missing the entire 200 MB `reservedBytes + gpuGrowth` deficit! Reclaim stops early after freeing 150 MB, and admission still refuses with `app_memory_ceiling` even though more reclaimable caches remained.
  2. `fitKey` (`webgpu-preview.js:8051`) caps Fit proxy protection at `proxy.byteSize <= 32 * 1024 * 1024`. On a 4K/5K Retina display (Fit edge ~2560 px, `2560×1707×8 = 34.9 MB`), the canonical Fit proxy exceeds 32 MB and falls from Tier 2 to Tier 1, getting evicted under moderate pressure.
- **Confidence:** High
- **Smallest fix:** Carry signed `app_deficit_bytes` (or un-clamped `raw_app_headroom_bytes`) in `grainMemorySnapshot` so `appTarget = Math.max(0, (requested || 0) - rawHeadroom)`; replace the fixed 32 MB `fitKey` guard with `proxy.longEdge <= Math.max(fitEdge, 2560)` (or compare `proxy.longEdge === fitEdge`).

### I7. P2 `mayCrossZero` does not protect Local Detail bands, and `detailReach` takes `Math.max` instead of summing chained Detail stages (interacting with `7e554487` and M1)
- **Where:** `webgpu-preview.js:5163-5170`, `gpu-render-plan.js:362-378`, `graph-scale.js:268-277`, `webgpu-shaders.js:2915-2940`
- **Concrete scenario:**
  1. Dragging a Local Texture/Sharpen slider from `+30` across `0` to `-30` drops `localPrefixes[index]` on the `0` frame because `mayCrossZero` only covers `globalPrefix` (and `buildTiledLocalState` skips locals with zero Detail). `retainPresentedDetailBands` evicts every cached band for that local mid-drag, forcing full recomputation on the next tick.
  2. When Global Detail AND Local Detail (or two Local Details) are both active, `detailReach` (`graph-scale.js:268-277`) takes `Math.max(...reaches) + 2` instead of summing chained reaches. Local Detail therefore reads Global Detail output inside `[0, 3*radius)` of an interior tile's halo boundary — where `7e554487` switched clamping from 3-pass per-box clamp to single edge extension (`clamp(..., bound)`). For single-stage Detail (Global only or one Local only), `7e554487` is bit-identical on kept pixels; for chained Global + Local Detail on interior tiles, pixels within `3*radius` of the tile's inner halo edge change (and remain short of the true whole-frame reach).
- **Confidence:** High
- **Smallest fix:** Extend `mayCrossZero` to preserve `local:` prefixes in `presentedDetailPrefixes` during interactive drags when their upstream input identity still matches; sum active chained Detail reaches in `detailReach` (separate from `7e554487`, which is sound once `halo >= downstreamReach + 3*radius`).

### I8. `holdZoomForWholePicture` / `underlayerOnly` edge cases: Before peek race, mismatched HDR/SDR overlay on refused lane switch, and unreset zoom state across RAW redevelop
- **Where:** `zoom-navigation.js:92-93`, `preview-pipeline.js:1468`, `preview-pipeline.js:1638-1648`, `session-import.js:735-755`
- **Concrete scenario:**
  1. User hits Fit after an edit (enters `holdZoomForWholePicture`), then presses and holds `\` (Before peek) while Fit is still rendering (`state.beforePeekWanted = true` before `comparePeekActive` flips). `inSession()` only checks `!state.comparePeekActive`, allowing the held zoom to finish and mutate layout while viewing Before.
  2. Switching lanes (`HDR → SDR`) at 100%: `underlayerOnly` succeeds and overwrites `canvas.hdrWholeFrame` with SDR, then the subsequent SDR sharp patch is refused (capacity/superseded). Because `onFrameSubmitted` skips `syncSharpPatchVisibility` on `underlayerOnly`, HDR's `hdrSharpDetail` remains visible on top of SDR's `hdrWholeFrame`.
  3. `retireActiveSession` / `clearPreviewCache` never clears `heldZoom`, `queuedContinuousZoom`, `zoomMotionTimer`, `zoomMotionAnchor`, or `safeZoomScroll`, which can leak across same-`session_id` RAW redevelopment.
- **Confidence:** High
- **Smallest fix:** Add `&& !state.beforePeekWanted` to `inSession()`; hide/clear old-lane `hdrSharpDetail` when an `underlayerOnly` draw replaces `hdrWholeFrame` for a different `lane`; reset zoom-navigation module state in `clearPreviewCache` / `retireActiveSession`.

### I9. Native Denoise core de-duplication (`6b55e54c` / `0c734dd7`) is not byte-identical at physical top/left edges because `cleanBoxMain` rebases on scratch origin instead of frame origin
- **Where:** `webgpu-shaders.js:587-602`, `webgpu-preview.js:9074-9083`, `N1.md:19-22`
- **Concrete scenario:** `cleanBoxMain` starts its 16-pixel rolling-sum rebase at `start = vec2i(id.xy) * (vec2i(1) + axis * 15)` in **scratch-local coordinates** (`0, 16, 32, ...`). For interior cores, `region.y = 512*k - margin`, so `region.y % 16 = (-margin) % 16` (e.g., 14 for `margin = 130`), whereas at the physical top/left edge `region.y = max(0, 0 - margin) = 0` (`phase = 0`). Legacy overlapping tile halos also started at non-16-aligned `haloRect` origins. That phase mismatch changes floating-point summation order and caused the 14 changed samples (max `0.00342`) in `N1.md:19`.
- **Confidence:** High
- **Smallest fix:** Anchor `cleanBoxMain`'s 16-pixel rebase phase to frame coordinates (`regionOrigin % 16`, passed via existing `ap.region.xy`), starting each 16-pixel run at `(frameCoord & ~15) - regionOrigin` clamped to `[0, scratchSize)`. Every pixel then accumulates in the exact same order across Direct, legacy Tiled, and 512×512 cores (including physical edges).

---

## Minor

### M1. Unready `lensGlowTiles` entry leaks and permanently disables Mist caching for that tile after cancellation
- **Where:** `webgpu-preview.js:5790`, `webgpu-preview.js:6012-6013`, `webgpu-preview.js:10367-10390`
- **Concrete scenario:** A tiled generation allocates a `lens-glow-tile` (`ready: false`) and is cancelled before line 6012 sets `entry.ready = true`. On subsequent renders whose `extent` fits inside `cached.region`, line 10377 returns `cached.ready ? cached : null` without evicting the dead entry, leaking its GPU texture and bypassing the cache until `clearLensGlowTiles()`.
- **Confidence:** High
- **Smallest fix:** Evict `newLensGlowTiles` keys on cancellation/error in `encodeTiledGeneration`'s `finally` block (or evict `!cached.ready` in `lensGlowTileFor`).

### M2. `observeZoom` triggers redundant `currentWholeFrameKey()` serialization and layout reads (`getBoundingClientRect`) every rAF during zoom
- **Where:** `grade-gesture-diagnostics.js:80-103`
- **Concrete scenario:** During a zoom gesture (up to 15 s / 900 rAFs), `observeZoom` calls `sharpPatchCoversViewport` (which calls `getBoundingClientRect()`), `hasValidWholeBase` → `currentWholeFrameKey` at line 94, and `hasValidWholeBase` / `currentWholeFrameKey` a second and third time at lines 97 and 99 in the same frame.
- **Confidence:** High
- **Smallest fix:** Compute `const wholeKey = currentWholeFrameKey(entry.lane)` once per rAF in `observeZoom` and compare against `base?.key` and `canvas.hdrFrameRegion?.gradeKey` directly.

### M3. `library_scheduler.py` and `library_worker.py` drop the trailing `<10 s` summary bucket and omit `acquired=True` on long nested tile holds
- **Where:** `library_scheduler.py:694-715`, `library_worker.py:287-313`
- **Concrete scenario:** Fast upkeep grants (`<10 ms` wait, `<100 ms` run) and fast nested source-tile holds (`<100 ms`) only flush when a *subsequent* call arrives `>= 10 s` later. The final window before idle/shutdown is silently lost, `_tile_hold_starts` is not cleared on helper close/restart, and a slow nested tile hold (`>= 100 ms`) logs `helper_hold(acquired=False, hold_ms=...)` with no preceding `acquired=True`.
- **Confidence:** High
- **Smallest fix:** Flush `upkeep_log_sample` / `_tile_hold_sample` on shutdown/close (and clear `_tile_hold_starts` on helper reset), and note in `logging.md` that slow nested `helper_hold` entries are release-only with `hold_ms`.

### M4. Dead code across the diff range
- **Where:**
  - `this.geometryUnderlayerRender.intermediate`: `webgpu-preview.js:1332`, `webgpu-preview.js:7364-7368`, `webgpu-preview.js:10930` — `ensureIntermediate` is only called once (`webgpu-preview.js:6856-6864`), always with `retain = true` since `fcb14422`.
  - `this.exactScopePeak`: `webgpu-preview.js:6088-6097` — written on every non-`measureOnly` tiled render, read **nowhere** in the entire repository.
- **Confidence:** High
- **Smallest fix:** Remove the dead `retain = false` / `underlayer.intermediate` branches and the unread `this.exactScopePeak` assignment (leaving `metrics.exactPeak` intact for measurement callers).

### M5. `nativeDenoiseSourceRect` slightly over-fetches by one core column/row when `alignedMargin > margin` crosses a 512 px boundary
- **Where:** `webgpu-preview.js:47-54`, `webgpu-preview.js:2827`
- **Concrete scenario:** `roiRegionFor` pads by `alignedMargin = ceil(margin / alignment) * alignment` (up to 15 px wider than `margin`), then `nativeDenoiseSourceRect` adds/subtracts raw `margin`. When a consumer sits right on a 512 boundary, that extra 1–15 px pulls in an adjacent 512 px core strip unnecessarily. Never under-fetches (conservatively safe), just wastes source bandwidth.
- **Confidence:** High
- **Smallest fix:** Snap to `512` from the un-padded consumer union before adding `margin` once.

---

# Verdicts by Area

### Area 1 — Presentation and zoom: **Needs Fixes (4 Critical, 4 Important)**
- **Stale / lone patch / blank / stuck held views:** The common wheel/Fit/drag path is vastly improved (0 stale/blank/lone frames in Z1's runs), **but** four concrete broken paths remain: device loss (`C1`), CPU fallback `execution: "strips"` 409 (`C2`), `holdZoomForWholePicture` Step 2 destroying sharp layers & stalling `pan` replay (`C3`), and uncovered pan after lane switch/redevelop + window resize (`C4`), plus Before peek / `underlayerOnly` lane-switch / RAW redevelop state leaks (`I8`).
- **`currentWholeFrameKey`:** Covers session, lane, generation, geometry, repair, gradeSource, denoise enabled/method/showOriginal, and RAW settings — **misses** `resourceGeneration` (device loss, `C1`) and Standard Denoise control changes that bypass `invalidatePreview` (`I2`). Cost per frame is trivial during normal renders, but `observeZoom` calls it 3× per rAF (`M2`).
- **Idle refresh:** Preempted cleanly by foreground renders and scopes, **but** deletes `scopeSources` forcing CPU scope fallback on adopted Fit (`I3`), still runs SDR `runPeakReduction` when Highlight Compression is on (`I3`), and has a 1-frame cancellation gap in `queueContinuousZoom` (`I3`).
- **Reduced Clean Grain level cache under pressure (8 GB Mac 4 GB cap & 16 GB PC):** Seriously flawed — all middle levels sit in Tier 2 (`C5`), 60% fetches an unused 25 MP whole-frame proxy (`I4`), levels larger than `denoiseTileBudget()` thrash as per-frame transients during interactive drags (`I4`), and 45% refusal retries the same un-fittable level 4 s later (`I4`).
- **70% cutoff crossing while dragging:** Compositor motion holds cleanly across 70% during continuous zoom slider drags, and settles after 200 ms quiet. However, crossing 60% → 80% leaves 601 MB of 45%/60% reductions pinned in `fineGrainReduced` (starving native tile/core admission, `C5`), and bouncing 69% ↔ 71% double-holds both the 401 MB 60% reduction and the native 100% tile/core set simultaneously.
- **Canonical Fit edge across displays:** Latches half-width in side-by-side layout (`I5`) and never re-renders when moving between 1× and 2× DPR displays or maximizing the window (`I5`, `C4`).

### Area 2 — Pixel identity claims: **Conditionally Sound (1 Important, 1 Minor)**
- **M1 backward scissors (`graph-scale.js`, `webgpu-preview.js`, `webgpu-shaders.js`):** Every single-stage neighborhood consumer was verified line-by-line against WGSL (`filmTilePassRects`, `filmPassSupport`, `bilinearSpatialRect` including `grid = 1/2/4` UV rounding, `scatterComputeMain`/`structureComputeMain` workgroup alignment & `filmDetailBlur` shared-memory reads, `lensExtractFragmentMain`/`spatialExtractFragmentMain` 4-tap mapping, `detailPassSupport`/`detailTilePassRects` `+0.0001` f32/f64 guards, `localClarityTilePassRects` B-spline/separable/base-block/right-edge clamping, `clarityBasePassRect` global Clarity pre-pass, and `lensGlowTileFor` cached Mist region containment). Half-open rectangles, frame edges, and f32/f64 rounding hold cleanly (with only the cancelled-entry Mist cache leak in `M1`). Linked SDR remapping is safe because `renderToFrame` (`webgpu-preview.js:6296-6298`) copies `hdr_grade` onto `sdr_grade` before tiling.
- **`7e554487` (`detailBoxBlur`):** `PARAM_COUNT = 2025` is allocated and `TILE_ORIGIN_X/Y`, `TILE_VALID_WIDTH/HEIGHT`, `FRAME_WIDTH/HEIGHT` are populated in Global Direct, Local Direct (`localParamBuffer`), Global Tiled, and Local Tiled. Identical on Direct (full and reduced proxies), real frame edges, and single-stage Detail tiles. Only breaks pixel identity when Global + Local Detail (or multiple Local Details) chain across interior tiles because pre-existing `detailReach` uses `Math.max` instead of sum (`I7`).
- **P2 band retirement & reclaim tiers:** Global band cohort retirement and `mayCrossZero` work cleanly, **but** `mayCrossZero` omits local Detail bands (`I7`), `reclaimGrainResources` pins all middle `fine-grain-reduced` levels in Tier 2 (`C5`), underestimates `appTarget` under unified memory when `reservedBytes + gpuGrowth` creates the shortfall (`I6`), and drops >32 MB 4K/5K Fit proxies out of Tier 2 (`I6`).

### Area 3 — First drag at 100% slow + Peak Fit crop: **Root Cause Verified; Peak Fit Crop Safe**
- **Why the first drag at 100% had "97 Denoise resolves in 3 pictures (~550 ms each)":**
  1. **Actual resolve count was 58, not 97** — `grade-gesture-diagnostics.js:20` double-counted `resolveCalls (58) + completed tileResolves (19 + 20 = 39) = 97` (`I1`).
  2. **Why 19–20 of 40 regions missed and re-resolved on every single drag frame (~550 ms × 3):** Zooming through 30% → 45% → 60% left **629 MB** in `fineGrainReduced` (Fit 28 MB + 45% 200 MB + 60% 401 MB, all pinned in Tier 2). On `6831e7dc`, Clean Grain already bypassed the second-use rule (`cacheGrainEndpoints === true` at `webgpu-preview.js:4869`), so the blocker was **budget admission**, not the second-use rule: `canRetainDenoiseTile` subtracted 629 MB from `denoiseTileBudget()`, leaving ~500 MB for a 964 MB overlapping 40-tile set (`C5`). Tiles 1–21 cached; tiles 22–40 became `transient: true` (`trimDenoiseTiles` also refuses eviction while `resourceRenderCount > 0`), were destroyed at `flushTiles()`, and re-resolved every frame. By contrast, jumping straight from Fit (28 MB) left ~1,150 MB free, fitting all 40 tiles on settle → 0 resolves → 14 pictures/s immediately. (Note: for **Standard Denoise**, dragging before settle *does* hit the second-use rule because `primeDenoiseTiles` requires `tier !== "interactive"` and `cacheGrainEndpoints` is `false`, causing Picture 1 to resolve without caching and Picture 2 to resolve again to cache.)
  3. **Smallest exact fix & relation to Denoise de-duplication:** Evict non-Fit `fineGrainReduced` levels when entering native Denoise (and demote them to Tier 0 in `reclaimGrainResources`), and also drop mismatched `endpoints` tiles on `denoiseTileIdentity` change instead of holding them via `!entry.endpoints`. This is **still required even after `6b55e54c`/`0c734dd7`**, because `useNativeCores` (`webgpu-preview.js:5262`) checks `coreTotal <= denoiseTileBudget() - fineGrainReducedBytes()`: on 8 GB Mac / 16 GB PC after visiting 45% + 60%, `fineGrainReducedBytes()` still exceeds `denoiseTileBudget()`, disabling native cores unless middle levels are evicted first.
- **Can M1's crop be extended to Peak Fit / Highlight Compression on without changing the peak?**
  - **Yes — safely and with zero effect on the peak or HDR 1000-nit ceiling.** Verified across the entire codebase: no code reads `this.exactScopePeak` (`M4`); Highlight Compression's shoulder anchor (`HIGHLIGHT_ANCHOR`) is resolved *before* `renderTiled` via `resolveHighlightAnchor` (canonical measurement runs in separate `measureOnly: true, highlightAnchorOnly: true` passes); exact scope peak (`measureExactScopePeak`) runs in its own `measureOnly: true` pass; live scopes render their own `liveScopeProxy`; and `applyOutputHighlights` (shoulder + hard 1000-nit ceiling) is purely pointwise in `compositeFragmentMain`. Removing `&& params[GPU_PARAMS.HIGHLIGHT_MODE] === 0` from `skipInteractiveTilePeak` (`gpu-render-plan.js:85`) — replacing it with `params[GPU_PARAMS.HIGHLIGHT_MODE] >= 0` so `highlightAnchorOnly` (`-1`) stays excluded — enables both skipping `scopePeakTile` and M1's backward scissor crop when Peak Fit or Soft Clip is active, with bit-identical pixels inside `pictureRegion` and zero peak drift.

### Area 4 — Logs (`145b634b`, `41bba2a4`, `8b7c6572`): **Needs Fixes (1 Important, 2 Minor)**
- **Cost per gesture:** `slider_gesture` and `pan_gesture` are lightweight (2 `resourceMemorySnapshot` calls per slider drag). `zoom_gesture` runs a rAF loop (`observeZoom`) calling `getBoundingClientRect()` and `currentWholeFrameKey()` 3× per frame (`M2`).
- **Correctness:** `denoise_resolves` double-counts (`I1`). `sharp_ms` negative-null bug (`null - entry.at = -40458.8`) was fixed in `6831e7dc` for `zoom_gesture`, while `endSlider`/`endPan` rely on `undefined - entry.at === NaN`. Backend trailing `<10 s` summary windows are never flushed on shutdown/idle (`M3`), and slow nested `helper_hold` lacks `acquired=True` (`M3`).
- **Privacy:** Clean. `grade-gesture-diagnostics.js` logs only static control paths/IDs (capped at 120 chars), numeric timings/counts/bytes, and lane — no file paths, photo names, EXIF, or user data. `library_upkeep_summary` and `helper_tile_hold_summary` are pure numeric aggregates.
- **Release & audit tools:** Checked `quick-library-check.cjs`, `library-quick-metrics.cjs`, `summarize_library_log.py`, `hsl_library_log_window.py`, `run-in-electron.js`, `run-native-electron.js`, `check-startup-lifecycle.cjs`, and pytest suites. All automated runners set `HDR_FINISHER_TEST_MODE=1` (retaining full grant/hold logs); production log readers (`summarize_library_log.py`, `hsl_library_log_window.py`) only parse `startup_upkeep_*`, `page_picture_*`, `folder_open_*`, and `denoise_measurement`, so none break.

### Area 5 — Simplification, dead code, and tests passing for the wrong reason: **Needs Cleanup**
- **Dead code:** `geometryUnderlayerRender.intermediate` (`M4`), `this.exactScopePeak` (`M4`), and `gestureCounters.tileResolves` once `I1` is fixed.
- **Tests passing for the wrong reason:**
  1. `geometry-preview-recovery.test.js:457-492` mocks `renderGpuDraft` and `renderPreviewForLane` as stubs returning `false`, completely bypassing `C2` (`execution: "strips"` 409) and `C3` (`clearDenoiseDetail()` inside `onFrameSubmitted`).
  2. `geometry-preview-recovery.test.js:530-548` mocks `acceptPresentation` in isolation without running `runGpuScopeRequest`, missing `I3`'s deleted `scopeSources` CPU-scope fallback.
  3. `display-driven-scale.test.js:349-360` shrinks `view.height` to 600, grows `innerHeight` to 1600, and asserts the edge *drops* from 1198 to 899 while never testing `compareLayout: "side-horizontal"` (`I5`) or DPR display moves.
  4. `grain-route.test.js:197-235` leaves `grainMemorySample = null` (non-unified `app_headroom_bytes = null`) and tests no `fine-grain-reduced` levels, missing both `I6`'s unified-memory `appTarget` underestimate and `C5`'s Tier 2 pinning of 45%/60% reductions.
  5. `test_log_noise.py:43-87` only flushes by advancing `clock[0] = 11` and issuing a second event, never testing trailing-bucket loss on idle/close (`M3`).

---

# Denoise De-Duplication Design (Actionable Implementation Blueprint)

Partition the native frame into a fixed, non-overlapping **512 × 512 frame-anchored core lattice** (`x = 512·i`, `y = 512·j`, clamped to `[frame.width, frame.height]`) shared by both tiled picture halos (`tile.haloRect`) and Clarity pre-pass chunks (`clarityFrame.chunks`). **For strict byte-identity everywhere including physical edges**, first anchor `cleanBoxMain` (`webgpu-shaders.js:587-602`) to **frame-aligned 16-pixel rebase blocks** (compute `phase = regionOrigin & 15` from `ap.region.xy`, start each thread at `(id * 16) - phase` clamped to `[0, scratchSize)`) so floating-point accumulation order depends solely on frame coordinates, making Direct, legacy Tiled, and 512 × 512 cores bit-identical at every pixel. Plan the source ROI by snapping the un-padded consumer union (picture halos ∪ Clarity chunks) outward to whole 512 × 512 cores *first*, then adding `margin = ADAPTIVE_DENOISE_MARGIN + colourMargin` once (avoiding `M5`'s aligned-margin over-fetch) and clamping to frame bounds. Key each core in `this.denoiseTiles` by `(sessionId, lane, geometrySignature, sourceIdentity, sourceEpoch, width, height, pixelFormat, workingSpace, algorithmVersion, fitKey/model, endpoint-invariant pixelControls, endpoints, packed, core.x, core.y)` — excluding downstream Grade/halo/zoom state and live `grainEvenness`/`colorSplotches` endpoint-blend sliders. Before admitting a native core cohort, evict non-Fit `fineGrainReduced` middle levels (`C5`) and any unpinned stale `denoise-tile`s so the full `denoiseTileBudget() - fitReducedBytes` is available, then pin every hit and newly created core (`ready: false` until its command buffer submits, dropped on cancel/validation failure) through encoding and touch LRU on hits. Each missing core runs `encodeAdaptiveDenoise` once directly into its core texture (`rgba32uint` 16 B/px for Clean Grain colour-delta endpoints, `rgba16float` 8 B/px for plain Standard or evenness-only); every picture tile and Clarity chunk then copies only intersecting core sub-rects into a single persistent `tileGraph.denoiseCoreAssembly` texture (for endpoint unpack/mix into `graph.denoiseResolvedTexture` → `graph.sourceTexture`) or directly into `graph.sourceTexture` (for plain Standard). When all cores covering the conservative footprint are already `ready: true` and nothing else needs the raw source (no noise view, no source-dependent mask), bypass `loadProxyRegion` entirely with a metadata-only `coreOnly` proxy (`0c734dd7`), falling back cleanly to a source fetch if any core misses or is evicted before encoding; in `reclaimGrainResources`, keep currently presented cores in Tier 2, off-view warm cores in Tier 1, and unused middle `fineGrainReduced` levels in Tier 0.