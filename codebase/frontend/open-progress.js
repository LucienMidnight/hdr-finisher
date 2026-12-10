(function openProgressModule(global) {
  "use strict";

  const HISTORY_KEY = "hdr-finisher.open-stage-times.v1";
  const SAMPLE_LIMIT = 5;
  // The December 2 MacBook Neo RAWs took about seven seconds to first
  // picture. Use broad stages because formats and RAW recipes skip steps.
  const defaults = {
    raw: { start: 350, decode: 4300, finish: 1800, draw: 900 },
    image: { start: 250, decode: 1400, finish: 500, draw: 700 },
    project: { start: 250, decode: 4800, finish: 500, draw: 950 },
  };
  const finishing = new Set([
    "color_conversion", "highlight_edge_colour", "raw_lens_checkpoint_store",
    "lens_correction", "lens_profile", "lens_vignette", "lens_coordinates",
    "lens_remap", "lens_complete", "lens_setup", "dng_opcodes", "dng_colour",
    "session_indexing", "source_analysis",
  ]);

  function phaseGroup(phase) {
    if (["queued", "waiting_for_library"].includes(phase)) return "start";
    if (phase === "ready") return "draw";
    return finishing.has(phase) ? "finish" : "decode";
  }

  function readHistory(storage) {
    try {
      const history = JSON.parse(storage?.getItem(HISTORY_KEY));
      return history && typeof history === "object" && !Array.isArray(history) ? history : {};
    }
    catch { return {}; }
  }

  function validDuration(ms) {
    return Number.isFinite(ms) && ms >= 100 && ms <= 120000;
  }

  function samples(history, kind, stage) {
    const values = history[kind]?.[stage];
    return Array.isArray(values) ? values.filter(validDuration).slice(-SAMPLE_LIMIT) : [];
  }

  function create(kind, { now = () => performance.now(), storage, startedAt = now() } = {}) {
    const stages = Object.keys(defaults[kind]);
    const history = readHistory(storage);
    const expected = Object.fromEntries(stages.map((stage) => {
      const values = samples(history, kind, stage).sort((a, b) => a - b);
      return [stage, values.length ? values[Math.floor(values.length / 2)] : defaults[kind][stage]];
    }));
    const observed = {};
    let phase = "start", phaseAt = startedAt, anchor = 0, complete = false, backendTimed = false;

    function value(at = now()) {
      if (complete) return 100;
      const duration = expected[phase];
      const downstream = stages.slice(stages.indexOf(phase) + 1).reduce((sum, stage) => sum + expected[stage], 500);
      const elapsed = Math.max(0, at - phaseAt);
      // Reach the stage's relative share at its expected time. Keep moving
      // with a slowing tail if it takes longer. A phase change only changes
      // the rate from here on, never the amount already shown.
      const time = Math.log1p(elapsed / duration) / Math.LN2;
      const rate = Math.log1p(duration / downstream);
      return anchor + (99.5 - anchor) * -Math.expm1(-rate * time);
    }

    function advance(next, at = now()) {
      if (complete || phase === next || !stages.includes(next)) return;
      anchor = value(at);
      observed[phase] = (observed[phase] || 0) + Math.max(0, at - phaseAt);
      phase = next;
      phaseAt = at;
    }

    function backendHistory(entries) {
      const totals = {};
      for (const item of entries || []) {
        if (item.ended_ms == null || !Number.isFinite(item.duration_ms)) continue;
        const stage = phaseGroup(item.phase);
        if (stage !== "draw") totals[stage] = (totals[stage] || 0) + item.duration_ms;
      }
      if (!totals.decode && !totals.finish) return;
      backendTimed = true;
      for (const stage of ["decode", "finish"]) observed[stage] = totals[stage] || 0;
    }

    function finish({ learn = true } = {}) {
      if (complete) return;
      if (learn) {
        const at = now();
        if (!backendTimed || phase === "draw") {
          observed[phase] = (observed[phase] || 0) + Math.max(0, at - phaseAt);
        }
        const current = readHistory(storage);
        current[kind] = Object.fromEntries(stages.map((stage) => [stage,
          [...samples(current, kind, stage), observed[stage]].filter(validDuration).slice(-SAMPLE_LIMIT)]));
        try { storage?.setItem(HISTORY_KEY, JSON.stringify(current)); }
        catch { /* Progress still works with defaults when storage is unavailable. */ }
      }
      complete = true;
    }

    return { value, advance, backendHistory, finish };
  }

  const api = { create, phaseGroup };
  if (typeof module === "object" && module.exports) module.exports = api;
  else global.HDROpenProgress = api;
})(typeof window === "object" ? window : globalThis);
