(function () {
  function control(path) {
    const match = /^(?:(hdr|sdr)\.)?(blacks|whites|shadows|midtones|highlights)(?:_(center|width))?$/.exec(path || "");
    return match ? { lane: match[1], zone: match[2], dimension: match[3] || "amount" } : null;
  }

  function influence(branch, hdr, zone, luminance, tone = globalThis.HDRTone) {
    const grey = 0.18 * (hdr ? 0.18 : 100 / 203);
    const limiter = tone.parameters(branch, hdr)[3];
    const stops = Math.log2(Math.max(luminance, 1e-30) / grey);
    const weight = tone.weight(branch, hdr, zone, stops);
    const enabled = branch.enabled !== false && branch.tone_section_enabled !== false;
    return { weight: enabled ? weight * limiter : 0, limiter: enabled ? limiter : 0 };
  }

  function endpointTolerance(peak, black) {
    return black ? 1e-6 : Math.max(peak * 0.001, 1e-6);
  }

  function endpoint(post, { black = false, peak = 1 } = {}) {
    const epsilon = endpointTolerance(peak, black);
    return Number.isFinite(post) && (black ? post <= epsilon : post >= peak - epsilon);
  }

  function displayPeak(display, referenceWhite = 203) {
    const nits = Number.isFinite(display?.max_luminance_nits) ? display.max_luminance_nits
      : Number.isFinite(display?.nominal_headroom) && Number.isFinite(display?.sdr_white_nits)
        ? display.sdr_white_nits * 2 ** display.nominal_headroom : 0;
    return Math.max(0, nits * 0.18 / referenceWhite);
  }

  const api = Object.freeze({ control, influence, endpoint, endpointTolerance, displayPeak });
  if (typeof window !== "undefined") window.HDRTonePreviewModel = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
