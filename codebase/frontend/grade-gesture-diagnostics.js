/* Bounded aggregates at gesture boundaries, independent of frame tracing. */
(() => {
  let slider, zoom, pan;
  const library = new Set();
  let libraryStarted = 0;
  let libraryFinished = 0;
  const ms = value => Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
  const mp = (width, height) => ms((Number(width) || 0) * (Number(height) || 0) / 1e6);
  const emit = (name, fields) => globalThis.HDRDiagnostics?.event("grade", name, fields);
  const lane = () => state.currentView;
  const enabled = () => state.session && state.activeWorkflow === "grade";
  const snapshot = () => {
    const renderer = state.gpuPreview;
    const ledger = renderer?.gpuAllocator;
    return {
      resident: renderer?.resourceMemorySnapshot?.().resident?.totalBytes ?? null,
      allocator: ledger?.usedBytes?.() ?? null,
      denoise_hits: (renderer?.denoiseTileCounters?.hits || 0) + (renderer?.gestureCounters?.reducedHits || 0),
      denoise_misses: (renderer?.denoiseTileCounters?.misses || 0) + (renderer?.gestureCounters?.reducedMisses || 0),
      denoise_resolves: renderer?.denoiseCounters?.resolveCalls || 0,
      detail_hits: renderer?.detailCacheCounters?.hits || 0,
      source_hits: renderer?.gestureCounters?.sourceHits || 0,
      hsl_route_switches: renderer?.gestureCounters?.hslRouteSwitches || 0,
      evictions: (ledger?.evictions || 0) + (renderer?.gestureCounters?.pressureEvictions || 0),
      trims: renderer?.gestureCounters?.trims || 0,
    };
  };
  const start = () => ({ lane: lane(), session: state.session?.session_id, at: performance.now() });
  const current = entry => entry?.lane === lane() && entry?.session === state.session?.session_id;
  const pictureFields = frame => {
    const renderer = state.gpuPreview;
    const region = els.previewCanvas.hdrFrameRegion;
    const tiles = frame.transport === "WebGPU" && frame.execution === "tiled" ? renderer?.tiledExecutionMetrics : null;
    const canvas = els.previewCanvas;
    const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
    const width = region?.width ?? frame.width, height = region?.height ?? frame.height;
    return { processed_edge_px: frame.processedLongEdge, execution: frame.execution, transport: frame.transport,
      processed_mp: tiles ? ms(tiles.processedPixels / 1e6) : mp(width, height),
      region_mp: mp(width, height), presentation_mp: region ? mp(detail.width, detail.height) : mp(frame.width, frame.height),
      tiles: tiles?.foregroundTiles ?? null, hsl_view_hit: tiles?.hslViewHit ?? null,
      hsl_view_refusal: tiles?.hslViewRefusal ?? null };
  };
  function endSlider(outcome = "released") {
    const entry = slider;
    if (!entry) return;
    slider = null;
    const end = snapshot();
    const intervals = entry.intervals.sort((a, b) => a - b);
    const middle = intervals.length >> 1;
    const median = intervals.length % 2 ? intervals[middle] : (intervals[middle - 1] + intervals[middle]) / 2;
    const deltas = {};
    for (const key of Object.keys(end)) {
      if (key !== "resident" && key !== "allocator") deltas[key] = Math.max(0, end[key] - entry.before[key]);
    }
    emit("slider_gesture", { lane: entry.lane, control: entry.control, zoom_percent: entry.percent, outcome,
      duration_ms: ms(performance.now() - entry.at), ...entry.picture, ...deltas,
      accepted: entry.accepted, shown: entry.shown, scopes: entry.scopes,
      first_picture_ms: ms(entry.first - entry.at), median_interval_ms: ms(median), worst_interval_ms: ms(entry.worst),
      gpu_resident_start_bytes: entry.before.resident, gpu_resident_end_bytes: end.resident,
      gpu_allocator_start_bytes: entry.before.allocator, gpu_allocator_end_bytes: end.allocator,
      library_active_at_start: entry.libraryActive, library_started: libraryStarted - entry.libraryStarted,
      library_finished: libraryFinished - entry.libraryFinished, library_active_at_end: library.size });
  }
  function endZoom(entry, outcome) {
    if (!entry || zoom !== entry) return;
    clearTimeout(entry.timer);
    zoom = null;
    emit("zoom_gesture", { lane: entry.lane, outcome, start_percent: entry.initial, end_percent: entry.percent,
      steps: entry.steps, renders_started: entry.started, renders_cancelled: entry.cancelled,
      renders_completed: entry.completed, first_frame_ms: ms(entry.first - entry.at), sharp_ms: entry.sharp == null ? null : ms(entry.sharp - entry.at),
      hold_ms: ms(entry.hold), worst_frame_gap_ms: ms(entry.worst), shown_level_px: entry.edge,
      stale_frames: entry.stale, duration_ms: ms(performance.now() - entry.at) });
  }
  function endPan(entry, outcome) {
    if (!entry || pan !== entry) return;
    clearTimeout(entry.timer);
    pan = null;
    emit("pan_gesture", { lane: entry.lane, outcome, covered: entry.covered, uncovered: entry.uncovered,
      sharp_ms: entry.sharp == null ? null : ms(entry.sharp - entry.at), duration_ms: ms(performance.now() - entry.at) });
  }
  function measurePan(entry) {
    if (pan !== entry || !current(entry) || state.zoomMode !== "custom") return;
    const canvas = els.previewCanvas, region = canvas.hdrFrameRegion;
    const detail = canvas.hdrSharpDetail;
    const element = detail?.element || els.previewDenoiseDetail;
    const frame = detail ? detail.presentation : state.acceptedPresentation;
    if (region && (element.hidden || !sharpPatchCoversViewport(region))) return;
    if (frame?.exact && frame.lane === entry.lane && frame.processedLongEdge === requiredProcessingLongEdge()
      && frame.generation === state.previewGeneration[entry.lane] && frame.geometrySignature === geometrySignature()) {
      entry.sharp ??= performance.now();
    }
  }
  function observeZoomPicture(entry, now, countFrame = false) {
    const canvas = els.previewCanvas;
    const held = holdingNativeDenoisePictureForFit() || Boolean(pendingCustomZoom());
    if (held && entry.holdAt == null) entry.holdAt = now;
    entry.pictureIsSharp = false;
    if (held) return false;
    if (entry.holdAt != null) { entry.hold += now - entry.holdAt; entry.holdAt = null; }
    const base = canvas.hdrWholeFrame;
    const frame = state.acceptedPresentation;
    const region = canvas.hdrFrameRegion;
    const detail = canvas.hdrSharpDetail?.element || els.previewDenoiseDetail;
    const covered = region && !detail.hidden && sharpPatchCoversViewport(region);
    const baseVisible = !covered && base && canvas.style.display !== "none" && canvas.width > 1 && canvas.height > 1;
    const validBase = baseVisible && hasValidWholeBase(canvas, entry.lane);
    if (countFrame && baseVisible && !validBase) entry.stale++;
    if (previewIsVisible()) entry.first ??= now;
    entry.edge = covered ? region.processingEdge ?? frame?.processedLongEdge
      : baseVisible ? base.edge : frame?.processedLongEdge;
    const target = requiredProcessingLongEdge();
    const exact = frame?.exact && frame.lane === entry.lane && frame.processedLongEdge === target
      && frame.generation === state.previewGeneration[entry.lane] && frame.geometrySignature === geometrySignature();
    const patchCurrent = covered && !canvas.hdrCpuMicroRegion
      ? region.lane === entry.lane && region.gradeKey === currentWholeFrameKey(entry.lane)
      : !baseVisible && exact && presentationCoversView(entry.lane, frame);
    entry.pictureIsSharp = entry.edge === target && Boolean(validBase || (exact && patchCurrent));
    if (entry.pictureIsSharp) entry.sharp ??= now;
    return true;
  }
  function observeZoom(entry, at) {
    if (zoom !== entry) return;
    if (!current(entry) || !enabled()) { endZoom(entry, "cancelled"); return; }
    if (entry.last != null) entry.worst = Math.max(entry.worst || 0, at - entry.last);
    entry.last = at;
    const now = performance.now();
    if (observeZoomPicture(entry, now, true) && !state.zoomRefinementTimer && !state.zoomRefinementInFlight
      && now - entry.stepAt >= 230) {
      endZoom(entry, entry.pictureIsSharp ? "settled" : "no_sharp_picture");
    } else requestAnimationFrame(next => observeZoom(entry, next));
  }
  window.HDRGradeGesture = {
    beginSlider(control) {
      if (!enabled()) return;
      endSlider("replaced");
      slider = { ...start(), control: String(control || "grade_control").slice(0, 120), percent: ms(state.zoomPercent),
        before: snapshot(), accepted: 0, shown: 0, scopes: 0, intervals: [],
        libraryActive: library.size, libraryStarted, libraryFinished };
    },
    endSlider,
    picture(frame) {
      const entry = slider;
      const sliderCurrent = current(entry);
      if (sliderCurrent) { entry.accepted++; entry.picture = pictureFields(frame); }
      if (!sliderCurrent && !pan) return;
      requestAnimationFrame(() => {
        if (state.acceptedPresentation !== frame || lane() !== frame.lane) return;
        const now = performance.now();
        if (entry && slider === entry) {
          entry.shown++;
          entry.first ??= now;
          if (entry.last != null) {
            const interval = now - entry.last;
            entry.worst = Math.max(entry.worst || 0, interval);
            entry.intervals[(entry.shown - 2) % 240] = interval;
          }
          entry.last = now;
        }
        if (pan) measurePan(pan);
      });
    },
    zoomStep(initial, percent, continuous, steps = 1) {
      if (!enabled()) return;
      if (!continuous || !current(zoom) || performance.now() - zoom.stepAt > 230) endZoom(zoom, "superseded");
      if (!zoom) {
        const entry = zoom = { ...start(), initial: ms(initial), steps: 0, started: 0, completed: 0, cancelled: 0, stale: 0, hold: 0 };
        requestAnimationFrame(now => observeZoom(entry, now));
      }
      zoom.steps += steps;
      zoom.sharp = null;
      zoom.percent = ms(percent);
      zoom.stepAt = performance.now();
      const entry = zoom;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        if (!current(entry) || !enabled()) { endZoom(entry, "cancelled"); return; }
        // rAF can be throttled. Before calling a gesture timed out, sample
        // the actual mounted picture once more, not the last sampled edge.
        observeZoomPicture(entry, performance.now());
        endZoom(entry, entry.pictureIsSharp ? "settled" : "timeout");
      }, 15000);
    },
    zoomHold() {
      if (current(zoom)) zoom.holdAt ??= performance.now();
    },
    zoomRender() {
      const entry = zoom;
      if (!current(entry)) return () => {};
      entry.started++;
      return (outcome) => {
        if (outcome === "cancelled") entry.cancelled++;
        else if (outcome === "success") entry.completed++;
      };
    },
    zoomSharp() {
      const entry = zoom;
      if (current(entry)) requestAnimationFrame(() => {
        if (zoom === entry && !state.zoomRefinementTimer && current(entry)) observeZoomPicture(entry, performance.now());
      });
    },
    pan(covered) {
      if (!enabled() || state.zoomMode !== "custom") return;
      if (!current(pan)) {
        endPan(pan, "cancelled");
        pan = { ...start(), covered: 0, uncovered: 0 };
      }
      const entry = pan;
      entry[covered ? "covered" : "uncovered"]++;
      // A parked patch can become visible with no new accepted frame.
      // Conversely a prior sharp reading is not the end of a still-moving pan.
      entry.sharp = null;
      measurePan(entry);
      requestAnimationFrame(() => measurePan(entry));
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => endPan(entry, entry.sharp == null ? "no_sharp_picture" : "settled"), covered ? 250 : 2500);
    },
    libraryWork(job, phase) {
      if (phase === "running" && !job.resourceWaiting) {
        if (!library.has(job)) { library.add(job); libraryStarted++; }
      } else if (phase !== "stopping" && library.delete(job)) libraryFinished++;
    },
  };
  window.addEventListener("hdrfinisher:scope-presented", ({ detail }) => {
    if (current(slider) && detail.lane === slider.lane) slider.scopes++;
  });
})();
