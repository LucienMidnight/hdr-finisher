  const HSL = globalThis.HDRHSL || require("./hsl-engine.js");
  const PASS_LAYOUTS = ((typeof window !== "undefined" && window.HDRGpuPassLayouts)
    || (typeof module !== "undefined" && module.exports && require("./gpu-param-layout.js").HDRGpuPassLayouts));
  const MASK_PARAMS = PASS_LAYOUTS.indices;
  function halfToFloat(value) {
    const sign = (value & 0x8000) ? -1 : 1;
    const exponent = (value >> 10) & 0x1f;
    const fraction = value & 0x03ff;
    if (exponent === 0) return sign * fraction * 5.960464477539063e-8;
    if (exponent === 31) return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
    return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
  }

  function floatArraysEqual(left, right) {
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) return false;
    }
    return true;
  }

  const IDENTITY_3X3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const ACESCG_PRIMARIES = [[0.713, 0.293], [0.165, 0.830], [0.128, 0.044]];
  const ACESCG_WHITE = [0.32168, 0.33767];

  function multiply3x3(left, right) {
    const output = new Array(9).fill(0);
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        for (let inner = 0; inner < 3; inner += 1) output[row * 3 + column] += left[row * 3 + inner] * right[inner * 3 + column];
      }
    }
    return output;
  }

  function invert3x3(matrix) {
    const [a, b, c, d, e, f, g, h, i] = matrix;
    const determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if (Math.abs(determinant) < 1e-12) return null;
    return [
      e * i - f * h, c * h - b * i, b * f - c * e,
      f * g - d * i, a * i - c * g, c * d - a * f,
      d * h - e * g, b * g - a * h, a * e - b * d,
    ].map((value) => value / determinant);
  }

  function rgbToXyzMatrix(primaries, white) {
    const unscaled = [
      primaries[0][0] / primaries[0][1], primaries[1][0] / primaries[1][1], primaries[2][0] / primaries[2][1],
      1, 1, 1,
      (1 - primaries[0][0] - primaries[0][1]) / primaries[0][1],
      (1 - primaries[1][0] - primaries[1][1]) / primaries[1][1],
      (1 - primaries[2][0] - primaries[2][1]) / primaries[2][1],
    ];
    const inverse = invert3x3(unscaled);
    if (!inverse) return null;
    const whiteXyz = [white[0] / white[1], 1, (1 - white[0] - white[1]) / white[1]];
    const scales = [0, 1, 2].map((row) => inverse[row * 3] * whiteXyz[0] + inverse[row * 3 + 1] * whiteXyz[1] + inverse[row * 3 + 2] * whiteXyz[2]);
    return unscaled.map((value, index) => value * scales[index % 3]);
  }

  function rayTriangleDistance(origin, direction, triangle) {
    let nearest = Infinity;
    for (let index = 0; index < 3; index += 1) {
      const start = triangle[index];
      const end = triangle[(index + 1) % 3];
      const edge = [end[0] - start[0], end[1] - start[1]];
      const determinant = direction[1] * edge[0] - direction[0] * edge[1];
      if (Math.abs(determinant) < 1e-12) continue;
      const delta = [start[0] - origin[0], start[1] - origin[1]];
      const distance = (edge[0] * delta[1] - edge[1] * delta[0]) / determinant;
      const edgePosition = (direction[0] * delta[1] - direction[1] * delta[0]) / determinant;
      if (distance >= -1e-9 && edgePosition >= -1e-9 && edgePosition <= 1 + 1e-9) nearest = Math.min(nearest, Math.max(0, distance));
    }
    return Number.isFinite(nearest) ? nearest : Math.hypot(triangle[0][0] - origin[0], triangle[0][1] - origin[1]);
  }

  function rotateScalePrimary(reference, hueDegrees, purityScale) {
    const baseAngle = Math.atan2(reference[1] - ACESCG_WHITE[1], reference[0] - ACESCG_WHITE[0]);
    const angle = baseAngle + hueDegrees * Math.PI / 180;
    const direction = [Math.cos(angle), Math.sin(angle)];
    const distance = rayTriangleDistance(ACESCG_WHITE, direction, ACESCG_PRIMARIES);
    return [ACESCG_WHITE[0] + direction[0] * distance * purityScale, ACESCG_WHITE[1] + direction[1] * distance * purityScale];
  }

  const PRIMARY_MATRIX_INPUTS = ["red_hue", "red_purity", "green_hue", "green_purity",
    "blue_hue", "blue_purity", "tint_hue", "tint_purity"];
  let lastPrimariesMatrix;

  function rgbPrimariesAdjustmentMatrix(branch) {
    const inputs = PRIMARY_MATRIX_INPUTS.map(key => Number(branch?.[key]) || 0);
    if (lastPrimariesMatrix && floatArraysEqual(inputs, lastPrimariesMatrix.inputs)) {
      return lastPrimariesMatrix.matrix;
    }
    const matrix = computePrimariesAdjustmentMatrix(inputs);
    lastPrimariesMatrix = { inputs, matrix };
    return matrix;
  }

  function computePrimariesAdjustmentMatrix(inputs) {
    const customPrimaries = ACESCG_PRIMARIES.map((primary, index) => {
      const hue = inputs[index * 2];
      const purity = Math.max(0.01, 1 + inputs[index * 2 + 1] / 100);
      return rotateScalePrimary(primary, hue, purity);
    });
    const tintHue = inputs[6];
    const tintPurity = Math.min(0.99, Math.max(0, inputs[7] / 100));
    const customWhite = rotateScalePrimary(ACESCG_PRIMARIES[0], tintHue, tintPurity);
    const base = rgbToXyzMatrix(ACESCG_PRIMARIES, ACESCG_WHITE);
    const custom = rgbToXyzMatrix(customPrimaries, customWhite);
    const inverseBase = base && invert3x3(base);
    if (!custom || !inverseBase) return IDENTITY_3X3;
    const adjustment = multiply3x3(inverseBase, custom);
    return adjustment.every((value) => Number.isFinite(value) && Math.abs(value) <= 64) ? adjustment : IDENTITY_3X3;
  }

  function colorSettingsNeutral(branch) {
    if ((Number(branch?.white_balance_kelvin) || 6500) !== 6500) return false;
    return [
      "tint", "saturation", "vibrance", "highlight_desaturation", "shadow_desaturation",
      "red_hue", "red_purity", "green_hue", "green_purity",
      "blue_hue", "blue_purity", "tint_hue", "tint_purity",
    ].every((name) => Math.abs(Number(branch?.[name]) || 0) < 0.000001);
  }

  function curveSetNeutral(branch) {
    return curveChannelFlags(branch) === 0;
  }

  function curveChannelFlags(branch) {
    return ["luma_curve", "red_curve", "green_curve", "blue_curve"].reduce((flags, name, index) =>
      curvePointsNeutral(branch?.[name]) ? flags : flags | (1 << index), 0);
  }

  function curvePointsNeutral(points) {
    return points == null || (Array.isArray(points) && points.length >= 2
      && points.every(point=>Array.isArray(point) && Math.abs(Number(point[0]) - Number(point[1])) <= 1e-7));
  }

  function toneEqualizerNeutral(branch) {
    const nodes = branch?.tone_equalizer_nodes;
    return !Array.isArray(nodes) || nodes.every((node) => Math.abs(Number(node?.adjustment_ev) || 0) < 0.000001);
  }

  // The tone stages the highlight reduction applies before it takes the peak
  // (peakTone in the reduction shader), for one neutral value. Carrying a
  // measurement across a drag runs it back through the settings it was taken
  // with and forward through the current ones.
  function highlightToneSettings(params) {
    return { exposure: params[GPU_PARAMS.EXPOSURE] || 0, contrast: params[GPU_PARAMS.CONTRAST] || 0, pivot: params[GPU_PARAMS.CONTRAST_PIVOT] || 0.1845 };
  }

  function applyHighlightTone(value, tone) {
    let rgb = value * Math.pow(2, tone.exposure);
    if (tone.contrast !== 0 && rgb > 0.00000001) {
      const pivot = Math.max(tone.pivot, 0.000001);
      const stops = Math.log2(rgb / pivot);
      rgb = pivot * Math.pow(2, Math.min(32, Math.max(-32, stops * Math.pow(2, tone.contrast))));
    }
    return rgb;
  }

  function invertHighlightTone(value, tone) {
    // Monotonic for every legal setting, so bisect in log space.
    let low = -40;
    let high = 40;
    for (let step = 0; step < 80; step += 1) {
      const middle = (low + high) / 2;
      if (applyHighlightTone(2 ** middle, tone) < value) low = middle; else high = middle;
    }
    return 2 ** ((low + high) / 2);
  }

  function toneAdjustedHighlightPeakLinear(branch, toneEnabled, referenceWhiteNits) {
    const authoredPeak = branch.highlight_compression_peak_measurement === "manual"
      ? branch.highlight_compression_manual_peak_nits
      : branch.highlight_compression_source_peak_nits;
    let peak = Math.max(1, Number(authoredPeak) || 1000) * 0.18 / referenceWhiteNits;
    if (!toneEnabled) return peak;
    peak *= Math.pow(2, Number(branch.exposure) || 0);
    const contrast = Number(branch.contrast) || 0;
    if (contrast !== 0 && peak > 0.00000001) {
      const pivot = Math.max(Number(branch.contrast_pivot) || 0.1845, 0.000001);
      const stops = Math.log2(Math.max(peak, 0.00000001) / pivot);
      peak = pivot * Math.pow(2, Math.min(32, Math.max(-32, stops * Math.pow(2, contrast))));
    }
    return Math.max(0.0018, peak);
  }

  // Mirrored by variance_gain in film_grain.py. One gain per full
  // frame/layer, from pair separations on a discrete native grid.
  function grainVarianceGain(pitch, scale, edge, silver) {
    if (scale >= 0.5) return 1;
    const width = 1 / pitch;
    const n = 1 / scale;
    const lower = Math.floor(n);
    const fraction = n - lower;
    const axis = (count, sigma) => {
      const step = width / (count * sigma);
      let total = count;
      for (let d = 1; d < count; d++) total += 2 * (count - d) * Math.exp(-0.5 * (d * step) ** 2);
      return total / (count * count);
    };
    const grid = sigma => [
      (axis(lower, sigma) * (1 - fraction) + axis(lower + 1, sigma) * fraction) ** 2,
      axis(2, sigma) ** 2,
    ];
    const [native, sampled] = grid(0.278 + 0.055 * edge);
    const [nativeMottle, sampledMottle] = grid(2.5);
    const mottle = silver ? 0.032 : 0.012;
    return Math.fround(Math.sqrt(((1 - mottle) * native + mottle * nativeMottle)
      / ((1 - mottle) * sampled + mottle * sampledMottle)));
  }

  function writeGrainVarianceGains(params, width, height) {
    const scale = params[GPU_PARAMS.SOURCE_PIXEL_SCALE];
    if (scale >= 0.5 || !params[GPU_PARAMS.GRAIN_ENABLED] || !params[GPU_PARAMS.GRAIN_AMOUNT]) return;
    const f = Math.fround;
    const x = f(width / params[GPU_PARAMS.FILM_GATE_WIDTH_MM]);
    const y = f(height / params[GPU_PARAMS.FILM_GATE_HEIGHT_MM]);
    const axis = params[GPU_PARAMS.FILM_GATE_AXIS];
    const pixelsPerMm = axis === 1 ? y : axis === 2 ? x : Math.max(x, y);
    const pitch = f(f(pixelsPerMm * f(6 + f(24 * params[GPU_PARAMS.GRAIN_SIZE]))) / 1000);
    const silver = params[GPU_PARAMS.GRAIN_FILM_TYPE] > 0.5;
    const edge = f(f(silver ? 0.45 : 0.25) * f(1 - params[GPU_PARAMS.GRAIN_SOFTNESS]));
    const gain = size => grainVarianceGain(Math.max(scale, f(pitch * f(size))), scale, edge, silver);
    params[GPU_PARAMS.GRAIN_GAMMA_G] = gain(1);
    if (!silver) {
      params[GPU_PARAMS.GRAIN_GAMMA_R] = gain(0.9);
      params[GPU_PARAMS.GRAIN_GAMMA_B] = gain(1.3);
    }
  }

  function buildParams(lane, adjustments, workingSpace, hdrSurface, referenceWhiteNits = 203, sourcePixelScale = 1) {
    if (lane === "sdr" && adjustments.sdr.linked_to_hdr) {
      const params = buildParams("hdr", adjustments, workingSpace, hdrSurface, referenceWhiteNits, sourcePixelScale);
      const tail = buildParams("sdr", { ...adjustments, sdr: { ...adjustments.sdr, linked_to_hdr: false, output_exposure: 0 } },
        workingSpace, hdrSurface, referenceWhiteNits, sourcePixelScale);
      for (const name of ["HIGHLIGHT_SOFTNESS", "HIGHLIGHT_START", "HIGHLIGHT_TARGET", "HIGHLIGHT_TARGET_NITS",
        "HIGHLIGHT_MODE", "HIGHLIGHT_ANCHOR", "HIGHLIGHT_PEAK_DETAIL", "HIGHLIGHT_BIAS",
        "HIGHLIGHT_COLOR_HANDLING", "HIGHLIGHT_ATTENUATION", "SDR_PEAK_LANE"]) params[GPU_PARAMS[name]] = tail[GPU_PARAMS[name]];
      params[GPU_PARAMS.LINKED_SDR] = 1;
      params[GPU_PARAMS.OUTPUT_EXPOSURE_GAIN] = Math.pow(2, adjustments.sdr.output_exposure || 0);
      return params;
    }
    const params = new Float32Array(PARAM_COUNT);
    const projectReferenceWhite = Number(referenceWhiteNits) === 100 ? 100 : 203;
    const branch = adjustments[lane];
    params[GPU_PARAMS.HSL_CHANNEL_COUNT] = HSL.pack(params, branch.hsl, branch.hsl_section_enabled !== false);
    // Global HSL reads the shared selection when the renderer can build it.
    // Setting HDRHslSharedSelection to false switches the route off.
    params[GPU_PARAMS.HSL_SHARED_SELECTION] = params[GPU_PARAMS.HSL_CHANNEL_COUNT] > 0
      && globalThis.HDRHslSelectionGpu && globalThis.HDRHslSharedSelection !== false ? 1 : 0;
    const colorSource = branch;
    params[GPU_PARAMS.HDR_LANE] = lane === "hdr" ? 1 : 0;
    params[GPU_PARAMS.OUTPUT_EXPOSURE_GAIN] = lane === "sdr" ? Math.pow(2, branch.output_exposure || 0) : 1;
    params[GPU_PARAMS.SOURCE_LINEAR_SRGB] = workingSpace === "linear-srgb" ? 1 : 0;
    const toneEnabled = branch.tone_section_enabled !== false;
    const highlightEnabled = branch.highlight_section_enabled !== false;
    const colorEnabled = branch.color_section_enabled !== false;
    const colorActive = colorEnabled && !colorSettingsNeutral(colorSource);
    params[GPU_PARAMS.EXPOSURE] = toneEnabled ? branch.exposure || 0 : 0;
    params[GPU_PARAMS.HIGHLIGHT_SOFTNESS] = highlightEnabled ? branch.highlight_compression_softness || 0 : 0;
    params[GPU_PARAMS.BLACKS] = toneEnabled ? (branch.blacks || 0) / 100 : 0;
    params[GPU_PARAMS.WHITES] = toneEnabled ? (branch.whites || 0) / 100 : 0;
    const tone = (globalThis.HDRTone || require("./tone-engine.js")).parameters(branch, lane === "hdr", projectReferenceWhite);
    params[GPU_PARAMS.TONE_LIMITER] = tone[3];
    params[GPU_PARAMS.TONE_KNEE] = tone[4];
    params[GPU_PARAMS.TONE_GREY] = 0.18 * (lane === "hdr" ? 0.18 : 100 / 203);
    params[GPU_PARAMS.TONE_PEAK] = lane === "hdr" ? (branch.highlight_compression_target_nits ?? 1000) * 0.18 / projectReferenceWhite : 1;
    const zoneAmounts = toneEnabled ? tone.slice(0, 3) : [0, 0, 0];
    params[GPU_PARAMS.SHADOWS] = zoneAmounts[0];
    params[GPU_PARAMS.MIDTONES] = zoneAmounts[1];
    params[GPU_PARAMS.HIGHLIGHTS] = zoneAmounts[2];
    params[GPU_PARAMS.CONTRAST] = toneEnabled ? branch.contrast || 0 : 0;
    params[GPU_PARAMS.CONTRAST_PIVOT] = branch.contrast_pivot || (lane === "hdr" ? 0.1845 : 0.5);
    params[GPU_PARAMS.WHITE_BALANCE_KELVIN] = colorActive ? colorSource.white_balance_kelvin || 6500 : 6500;
    params[GPU_PARAMS.TINT] = colorActive ? colorSource.tint || 0 : 0;
    // Same Luma/R/G/B bit order as the local pass. Zero bypasses the stage.
    params[GPU_PARAMS.CURVES_ENABLED] = branch.curves_section_enabled !== false ? curveChannelFlags(branch) : 0;
    params[GPU_PARAMS.HDR_SURFACE] = hdrSurface ? 1 : 0;
    // The transport limit is absolute; scene-linear scale follows the project.
    params[GPU_PARAMS.HDR_DISPLAY_HEADROOM] = 10000 * 0.18 / projectReferenceWhite;
    params[GPU_PARAMS.TONE_EQUALIZER_ENABLED] = branch.tone_equalizer_section_enabled !== false && !toneEqualizerNeutral(branch) ? 1 : 0;
    params[GPU_PARAMS.TONE_EQUALIZER_SMOOTHING] = Math.min(1, Math.max(0, branch.tone_equalizer_smoothing ?? 0.5));
    const toneNodes = normalizedToneEqualizerNodes(branch.tone_equalizer_nodes);
    params[GPU_PARAMS.TONE_EQUALIZER_NODE_COUNT] = toneNodes.length;
    toneNodes.forEach((node, index) => {
      params[GPU_PARAMS.TONE_EQUALIZER_INPUT_EV_0 + index] = node.input_ev;
      params[GPU_PARAMS.TONE_EQUALIZER_ADJUSTMENT_EV_0 + index] = node.adjustment_ev;
    });
    params[GPU_PARAMS.HIGHLIGHT_START] = lane === "hdr"
      ? ((branch.highlight_compression_start_nits ?? 400) * 0.18 / projectReferenceWhite)
      : (branch.highlight_compression_start_percent ?? 50) / 100;
    params[GPU_PARAMS.SHADOWS_CENTER] = branch.shadows_center ?? -1.5;
    params[GPU_PARAMS.SHADOWS_WIDTH] = branch.shadows_width ?? 5;
    params[GPU_PARAMS.MIDTONES_CENTER] = branch.midtones_center ?? 0;
    params[GPU_PARAMS.MIDTONES_WIDTH] = branch.midtones_width ?? 4;
    params[GPU_PARAMS.HIGHLIGHTS_CENTER] = branch.highlights_center ?? (lane === "hdr" ? 2.25 : 1.75);
    params[GPU_PARAMS.HIGHLIGHTS_WIDTH] = branch.highlights_width ?? (lane === "hdr" ? 4.5 : 3.5);
    const colorMatrix = colorActive ? rgbPrimariesAdjustmentMatrix(colorSource) : IDENTITY_3X3;
    colorMatrix.forEach((value, index) => { params[GPU_PARAMS.PRIMARIES_MATRIX_00 + index] = value; });
    params[GPU_PARAMS.SATURATION] = colorActive ? colorSource.saturation || 0 : 0;
    params[GPU_PARAMS.VIBRANCE] = colorActive ? colorSource.vibrance || 0 : 0;
    params[GPU_PARAMS.COLOR_ENABLED] = colorActive ? 1 : 0;
    params[GPU_PARAMS.HIGHLIGHT_DESATURATION] = colorActive ? (colorSource.highlight_desaturation || 0) / 100 : 0;
    params[GPU_PARAMS.SHADOW_DESATURATION] = colorActive ? (colorSource.shadow_desaturation || 0) / 100 : 0;
    params[GPU_PARAMS.HIGHLIGHT_DESATURATION_START] = colorSource.highlight_desaturation_start ?? (lane === "hdr" ? 1 : .5);
    params[GPU_PARAMS.SHADOW_DESATURATION_START] = colorSource.shadow_desaturation_start ?? .125;
    // BW-01 Black & White: on/off and Reds..Magentas / 100 (blackAndWhiteWgsl).
    const blackAndWhiteOn = branch.black_and_white_section_enabled === true;
    const blackAndWhite = branch.black_and_white || {};
    params[BLACK_AND_WHITE_PARAM] = blackAndWhiteOn ? 1 : 0;
    ["reds", "oranges", "yellows", "greens", "aquas", "blues", "purples", "magentas"].forEach((name, index) => {
      params[BLACK_AND_WHITE_PARAM + 1 + index] = blackAndWhiteOn ? (Number(blackAndWhite[name]) || 0) / 100 : 0;
    });
    params[GPU_PARAMS.HIGHLIGHT_TARGET] = lane === "hdr" ? ((branch.highlight_compression_target_nits ?? 1000) * 0.18 / projectReferenceWhite) : 1;
    // Keep curve parameters unchanged. The separate final check uses authored
    // nits, rounded down only if float32 cannot represent the exact target.
    const targetNits = lane === "hdr" ? (branch.highlight_compression_target_nits ?? 1000) : 203;
    const targetBits = new Uint32Array(new Float32Array([targetNits]).buffer);
    if (new Float32Array(targetBits.buffer)[0] > targetNits) targetBits[0] -= 1;
    params[GPU_PARAMS.HIGHLIGHT_TARGET_NITS] = new Float32Array(targetBits.buffer)[0];
    params[GPU_PARAMS.HIGHLIGHT_MODE] = highlightEnabled ? (branch.highlight_compression_mode === "peak_fit" ? 1 : branch.highlight_compression_mode === "soft_ceiling" ? 2 : branch.highlight_compression_mode === "clip" ? 3 : branch.highlight_compression_mode === "fixed_cap" ? 4 : 0) : 0;
    params[GPU_PARAMS.HIGHLIGHT_ANCHOR] = lane === "hdr"
      ? toneAdjustedHighlightPeakLinear(branch, toneEnabled, projectReferenceWhite)
      : Math.max(0.01, (branch.highlight_compression_peak_measurement === "manual"
        ? branch.highlight_compression_manual_peak_percent ?? 100
        : branch.highlight_compression_source_peak_percent ?? 100) / 100 * (toneEnabled ? Math.pow(2, branch.exposure || 0) : 1))
        * params[GPU_PARAMS.OUTPUT_EXPOSURE_GAIN];
    params[GPU_PARAMS.PROJECT_REFERENCE_WHITE_NITS] = projectReferenceWhite;
    params[GPU_PARAMS.FILM_REFERENCE_WHITE_NITS] = 203;
    params[GPU_PARAMS.HIGHLIGHT_PEAK_DETAIL] = Math.min(1, Math.max(0, (branch.highlight_compression_peak_detail ?? 35) / 100));
    params[GPU_PARAMS.HIGHLIGHT_BIAS] = Math.min(1, Math.max(-1, (branch.highlight_compression_bias ?? 0) / 100)) * 0.6;
    const film = branch.film_look || {};
    const filmEnabled = branch.film_look_section_enabled !== false;
    params[GPU_PARAMS.FILM_RESPONSE_ENABLED] = filmEnabled ? 1 : 0;
    params[GPU_PARAMS.FILM_LOOK_STRENGTH] = filmEnabled ? (film.look_strength ?? 100) / 100 : 0;
    // With Black & White on, Film Look adds no colour back: no per-channel
    // print response, no halation tint, no grain colour
    // (adjustments.py black_and_white_neutral_film_look).
    // Film stock (film_stock.py stock_parameters, adjustments.py
    // _apply_film_stock). The slot stays 0, and the stage off, until the
    // stock's data has reached the GPU; its arrival re-renders the preview.
    // Black & White keeps the stock's tone but none of its colour.
    const stockColor = blackAndWhiteOn ? 0 : Math.min(1, Math.max(0, (Number(film.stock_color ?? 100) || 0) / 100));
    const stockTone = Math.min(1, Math.max(0, (Number(film.stock_tone ?? 100) || 0) / 100));
    const stockId = film.film_stock || "none";
    const neutralActive = ["stock_exposure", "stock_separation", "stock_print_warmth", "stock_print_tint", "stock_preflash",
      "push_pull", "print_exposure", "print_contrast", "shadow_contrast", "highlight_contrast", "lab_levels"].some(key => Number(film[key]))
      || (film.print_paper && film.print_paper !== "default");
    const stockActive = filmEnabled && (stockId !== "none" || neutralActive) && (stockColor > 0 || stockTone > 0);
    params[GPU_PARAMS.FILM_STOCK_SLOT] = stockActive ? (globalThis.HDRFilmStocks?.slot(stockId, film) || 0) : 0;
    params[GPU_PARAMS.FILM_STOCK_COLOR] = stockColor;
    params[GPU_PARAMS.FILM_STOCK_TONE] = stockTone;
    params[GPU_PARAMS.FILM_PRINT_EXPOSURE_GAIN] = 2 ** (Number(film.print_exposure) || 0);
    const push = Number(film.push_pull) || 0;
    params[GPU_PARAMS.FILM_DEVELOPMENT_GAMMA] = stockId === "kodak_portra_800" && (push === 1 || push === 2) ? 1 : 2 ** (0.2 * push);
    params[GPU_PARAMS.SCAN_SHARPENING] = (film.scan_sharpening ?? 0) / 100;
    params[GPU_PARAMS.FILM_STOCK_EXPOSURE_GAIN] = 2 ** (Number(film.stock_exposure) || 0);
    params[GPU_PARAMS.FILM_STOCK_SEPARATION_GAIN] = 2 ** ((Number(film.stock_separation) || 0) / 100);
    // Warmth and Tint scale the stock's own 20 CC log shift vectors.
    params[GPU_PARAMS.FILM_STOCK_WARMTH] = (Number(film.stock_print_warmth) || 0) / 100;
    params[GPU_PARAMS.FILM_STOCK_TINT] = (Number(film.stock_print_tint) || 0) / 100;
    params[GPU_PARAMS.FILM_STOCK_PREFLASH] = (Number(film.stock_preflash) || 0) / 100 * 0.1;
    params[GPU_PARAMS.HALATION_ENABLED] = film.halation_enabled !== false && ((((film.halation_amount || 0) > 0) && (film.halation_radius || 0) > 0) || film.halation_view_map) ? 1 : 0;
    params[GPU_PARAMS.HALATION_AMOUNT] = (film.halation_amount || 0) / 100;
    params[GPU_PARAMS.HALATION_RADIUS] = film.halation_radius ?? 0.2;
    params[GPU_PARAMS.HALATION_HUE] = (film.halation_hue_offset || 0) / 100;
    params[GPU_PARAMS.HALATION_SATURATION] = blackAndWhiteOn ? 0 : (film.halation_saturation ?? 75) / 100;
    params[GPU_PARAMS.HALATION_VIEW_MAP] = film.halation_view_map ? 1 : 0;
    const bloom = branch.bloom || {};
    const bloomEnabled = branch.bloom_section_enabled !== false;
    const bloomAmount = Math.max(0, Math.min(100, Number(bloom.amount) || 0));
    const bloomT = Math.max(0, Math.min(100, Number(bloom.threshold ?? 50))) / 100;
    const bloomWhite = lane === "hdr" ? 0.18 : 1;
    params[GPU_PARAMS.BLOOM_AMOUNT] = bloomEnabled && bloomAmount > 0 ? 0.75 * bloomAmount / 100 : 0;
    params[GPU_PARAMS.BLOOM_THRESHOLD] = bloomT <= 0 ? 0 : bloomWhite * (0.85 * bloomT + 5.15 * bloomT * bloomT * bloomT);
    params[GPU_PARAMS.BLOOM_RADIUS] = Math.max(0, Math.min(100, Number(bloom.radius ?? 40))) / 100;
    // 97-99: Detail's Softness and Microcontrast, run in the film stage where
    // Film Look's Image Structure ran (NEXT-01 #2). Detail's switch gates
    // them; Look Strength and the Film Look switch do not.
    const structureDetail = branch.detail || {};
    params[GPU_PARAMS.STRUCTURE_ENABLED] = branch.detail_section_enabled !== false ? 1 : 0;
    params[GPU_PARAMS.STRUCTURE_SOFTNESS] = (Number(structureDetail.softness) || 0) / 100;
    params[GPU_PARAMS.STRUCTURE_MICROCONTRAST] = (Number(structureDetail.microcontrast) || 0) / 100;
    params[GPU_PARAMS.GRAIN_ENABLED] = film.grain_enabled !== false ? 1 : 0;
    params[GPU_PARAMS.GRAIN_AMOUNT] = (film.grain_amount || 0) / 100;
    params[GPU_PARAMS.GRAIN_SIZE] = (film.grain_size ?? 50) / 100;
    params[GPU_PARAMS.GRAIN_SOFTNESS] = (film.grain_softness ?? 25) / 100;
    params[GPU_PARAMS.GRAIN_CHROMA] = blackAndWhiteOn ? 0 : (film.grain_chroma || 0) / 100;
    params[GPU_PARAMS.GRAIN_SHADOW_RESPONSE] = (film.grain_shadow_response ?? 100) / 100;
    params[GPU_PARAMS.GRAIN_MIDTONE_RESPONSE] = (film.grain_midtone_response ?? 100) / 100;
    params[GPU_PARAMS.GRAIN_HIGHLIGHT_RESPONSE] = (film.grain_highlight_response ?? 100) / 100;
    params[GPU_PARAMS.FILM_RESOLUTION] = (film.film_resolution ?? 100) / 100;
    // f32 holds integers exactly only to 2^24, so the seed travels in two
    // 16-bit halves (109 low, 176 high) and the shader reassembles it.
    const grainSeed = (adjustments.shared?.film_grain_seed ?? 271828) >>> 0;
    params[GPU_PARAMS.GRAIN_SEED_LOW] = grainSeed & 0xffff;
    params[GRAIN_SEED_HIGH_INDEX] = grainSeed >>> 16;
    params[GRAIN_FILM_TYPE_INDEX] = film.grain_film_type === "black_and_white" ? 1 : 0;
    const filmGates = {
      "65mm": [52.63, 23.01],
      "35mm": [36, 24],
      super35: [24.89, 18.66],
      super16: [12.52, 7.41],
      "16mm": [10.26, 7.49],
      super8: [5.79, 4.01],
    };
    const gate = film.grain_film_format === "custom"
      ? [Math.min(500, Math.max(1, Number(film.grain_custom_width_mm) || 36)), Math.min(500, Math.max(1, Number(film.grain_custom_height_mm) || 24))]
      : (filmGates[film.grain_film_format] || filmGates["35mm"]);
    params[GPU_PARAMS.FILM_GATE_WIDTH_MM] = gate[0];
    params[GPU_PARAMS.FILM_GATE_HEIGHT_MM] = gate[1];
    params[GPU_PARAMS.FILM_GATE_AXIS] = film.grain_capture_geometry === "horizontal_strip" ? 1
      : film.grain_capture_geometry === "vertical_strip" ? 2 : 0;
    params[GPU_PARAMS.FILM_LOOK_ENABLED] = filmEnabled ? 1 : 0;
    params[GPU_PARAMS.FILM_FINISH_STRENGTH] = filmEnabled ? (film.look_strength ?? 100) / 100 : 0;
    // Viewer-only diagnostic.
    params[GPU_PARAMS.GRAIN_VIEW_MAP] = film.grain_view_map ? 1 : 0;
    params[GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING] = branch.highlight_compression_color_handling === "agx_attenuate" ? 3
      : branch.highlight_compression_color_handling === "smooth_rolloff" ? 2
      : branch.highlight_compression_color_handling === "path_to_white" ? 1 : 0;
    // Attenuate's inset fraction, clamped like the CPU (0..0.9).
    params[GPU_PARAMS.HIGHLIGHT_ATTENUATION] = Math.min(Math.max((branch.highlight_compression_attenuation ?? 20) / 100, 0), 0.9);
    const grading = branch.color_grading || {};
    params[GPU_PARAMS.COLOR_GRADING_ENABLED] = branch.color_grading_section_enabled !== false ? 1 : 0;
    params[GPU_PARAMS.COLOR_GRADING_BLENDING] = 0.55 + 3.45 * (grading.blending ?? 50) / 100;
    params[GPU_PARAMS.COLOR_GRADING_BALANCE] = -(grading.balance || 0) / 50;
    [grading.shadows || {}, grading.midtones || {}, grading.highlights || {}].forEach((wheel, index) => {
      params[GPU_PARAMS.COLOR_GRADING_SHADOW_HUE + index * 3] = wheel.hue || 0;
      params[GPU_PARAMS.COLOR_GRADING_SHADOW_SATURATION + index * 3] = (wheel.saturation || 0) / 400;
      params[GPU_PARAMS.COLOR_GRADING_SHADOW_LUMINANCE_EV + index * 3] = wheel.luminance_ev || 0;
    });
    const vignette = branch.vignette || {};
    params[GPU_PARAMS.VIGNETTE_ENABLED] = branch.vignette_section_enabled !== false ? 1 : 0;
    params[GPU_PARAMS.VIGNETTE_AMOUNT] = 2 * (vignette.amount || 0) / 100;
    params[GPU_PARAMS.VIGNETTE_MIDPOINT] = 0.15 + 1.40 * (vignette.midpoint ?? 25) / 100;
    const roundness = (vignette.roundness || 0) / 100;
    params[GPU_PARAMS.VIGNETTE_ROUNDNESS] = roundness >= 0 ? 2 + 6 * roundness : 2 + roundness;
    params[GPU_PARAMS.VIGNETTE_FEATHER] = 0.02 + 0.98 * (vignette.feather ?? 75) / 100;
    params[GPU_PARAMS.VIGNETTE_HIGHLIGHT_PROTECTION] = (vignette.highlight_protection || 0) / 100;
    params[GPU_PARAMS.VIGNETTE_CENTER_X] = vignette.center_x ?? 0.5;
    params[GPU_PARAMS.VIGNETTE_CENTER_Y] = vignette.center_y ?? 0.5;
    params[GPU_PARAMS.VIGNETTE_SCALE_X] = (vignette.scale_x ?? 100) / 100;
    params[GPU_PARAMS.VIGNETTE_SCALE_Y] = (vignette.scale_y ?? 100) / 100;
    const detail = branch.detail || {};
    params[GPU_PARAMS.DETAIL_ENABLED] = branch.detail_section_enabled !== false ? 1 : 0;
    params[GPU_PARAMS.TEXTURE_AMOUNT] = (Number(detail.texture_amount) || 0) / 100;
    params[GPU_PARAMS.CLARITY_AMOUNT] = (Number(detail.clarity_amount) || 0) / 125;
    params[GPU_PARAMS.CLARITY_RADIUS] = Math.min(3, Math.max(0.2, Number(detail.clarity_radius_percent) || 1.2));
    params[GPU_PARAMS.SHARPEN_AMOUNT] = Math.max(0, Number(detail.sharpen_amount) || 0) / 100;
    params[GPU_PARAMS.SHARPEN_RADIUS] = Math.min(3, Math.max(0.3, Number(detail.sharpen_radius_px) || 0.8));
    params[GPU_PARAMS.SHARPEN_THRESHOLD] = Math.min(1, Math.max(0, Number(detail.sharpen_threshold) || 0) / 100) * 0.50;
    params[GPU_PARAMS.SOURCE_PIXEL_SCALE] = Math.min(1, Math.max(0.05, Number(sourcePixelScale) || 1));
    // Read only by the pinned peak-measurement shader, to tell the SDR lane.
    params[GPU_PARAMS.SDR_PEAK_LANE] = lane === "sdr" ? 1 : 0;
    // Direct renders the whole output, so its tile origin is the origin.
    params[TILE_ORIGIN_X_INDEX] = 0;
    params[TILE_ORIGIN_Y_INDEX] = 0;
    return params;
  }

  function normalizedToneEqualizerNodes(values) {
    const source = Array.isArray(values) && values.length >= 2
      ? values.slice(0, 16)
      : [-6, -3, 0, 3, 6].map((inputEv) => ({ input_ev: inputEv, adjustment_ev: 0 }));
    const nodes = source.map((node) => ({
      input_ev: Math.min(6, Math.max(-6, Number(node?.input_ev) || 0)),
      adjustment_ev: Math.min(2, Math.max(-2, Number(node?.adjustment_ev) || 0)),
    })).sort((left, right) => left.input_ev - right.input_ev);
    nodes[0].input_ev = -6;
    nodes[nodes.length - 1].input_ev = 6;
    const targets = nodes.map((node) => node.input_ev + node.adjustment_ev);
    for (let index = 1; index < targets.length; index += 1) {
      targets[index] = Math.max(targets[index], targets[index - 1] + 0.001);
    }
    nodes.forEach((node, index) => { node.adjustment_ev = Math.min(2, Math.max(-2, targets[index] - node.input_ev)); });
    return nodes;
  }

  function buildCurves(lane, adjustments, curveSampler, sampleCache, cacheNamespace = lane) {
    const branch = lane === "sdr" && adjustments.sdr?.linked_to_hdr ? adjustments.hdr : adjustments[lane];
    const names = ["luma_curve", "red_curve", "green_curve", "blue_curve"];
    const signatures = names.map((name) => JSON.stringify(branch[name]));
    const packedKey = `${cacheNamespace}:packed`;
    const packedSignature = signatures.join("|");
    const packedCached = sampleCache.get(packedKey);
    if (packedCached?.signature === packedSignature) return packedCached.samples;
    const packed = new Float32Array(CURVE_SAMPLES * 4);
    names.forEach((name, channel) => {
      const signature = signatures[channel];
      const cacheKey = `${cacheNamespace}:${name}`;
      let cached = sampleCache.get(cacheKey);
      if (!cached || cached.signature !== signature) {
        cached = { signature, samples: curveSampler(branch[name], CURVE_SAMPLES) };
        sampleCache.set(cacheKey, cached);
      }
      const samples = cached.samples;
      for (let index = 0; index < CURVE_SAMPLES; index += 1) {
        const sample = samples[index];
        packed[channel * CURVE_SAMPLES + index] = Array.isArray(sample) ? sample[1] : sample;
      }
    });
    sampleCache.set(packedKey, { signature: packedSignature, samples: packed });
    return packed;
  }

  function gpuLocalSupported(grade) {
    return Boolean(grade);
  }

  function activeGpuLocals(lane, localAdjustments) {
    return (Array.isArray(localAdjustments) ? localAdjustments : []).filter((local) =>
      local?.enabled !== false
      && Number(local?.opacity) > 0
      && local?.[`${lane}_grade`]?.enabled !== false);
  }

  function gpuLocalDetailActive(grade) {
    return graphScaleContract().localDetailActive(grade);
  }

  function buildLocalParams(local, lane, sourcePixelScale = 1, curveOffset = 0, globalParams = null) {
    const linked = globalParams?.[GPU_PARAMS.LINKED_SDR] > 0.5;
    if (linked) lane = "hdr";
    const grade = local[`${lane}_grade`];
    const detail = grade.detail || {};
    const values = new Float32Array(PARAM_COUNT);
    HSL.pack(values, grade.hsl, grade.hsl_section_enabled !== false, true);
    values[MASK_PARAMS.LOCAL.HDR_LANE] = lane === "hdr" ? 1 : 0;
    values[MASK_PARAMS.LOCAL.OPACITY] = Number(local.opacity) || 0;
    values[MASK_PARAMS.LOCAL.EXPOSURE] = Number(grade.exposure) || 0;
    const hdr = lane === "hdr";
    const peak = globalParams?.[GPU_PARAMS.TONE_PEAK] || (hdr ? 1000 * 0.18 / 203 : 1);
    const toneGrade = { ...grade, highlight_compression_target_nits: peak * 203 / 0.18 };
    const tone = (globalThis.HDRTone || require("./tone-engine.js")).parameters(toneGrade, hdr);
    values[MASK_PARAMS.LOCAL.BLACKS] = (grade.blacks || 0) / 100;
    values[MASK_PARAMS.LOCAL.WHITES] = (grade.whites || 0) / 100;
    values[MASK_PARAMS.LOCAL.SHADOWS] = tone[0];
    values[MASK_PARAMS.LOCAL.MIDTONES] = tone[1];
    values[MASK_PARAMS.LOCAL.HIGHLIGHTS] = tone[2];
    values[MASK_PARAMS.LOCAL.TONE_LIMITER] = tone[3];
    values[MASK_PARAMS.LOCAL.TONE_KNEE] = tone[4];
    values[MASK_PARAMS.LOCAL.TONE_GREY] = 0.18 * (hdr ? 0.18 : 100 / 203);
    values[MASK_PARAMS.LOCAL.TONE_PEAK] = peak;
    values[MASK_PARAMS.LOCAL.SHADOWS_CENTER] = grade.shadows_center ?? -1.5;
    values[MASK_PARAMS.LOCAL.SHADOWS_WIDTH] = grade.shadows_width ?? 5;
    values[MASK_PARAMS.LOCAL.MIDTONES_CENTER] = grade.midtones_center ?? 0;
    values[MASK_PARAMS.LOCAL.MIDTONES_WIDTH] = grade.midtones_width ?? 4;
    values[MASK_PARAMS.LOCAL.HIGHLIGHTS_CENTER] = grade.highlights_center ?? (hdr ? 2.25 : 1.75);
    values[MASK_PARAMS.LOCAL.HIGHLIGHTS_WIDTH] = grade.highlights_width ?? (hdr ? 4.5 : 3.5);
    values[MASK_PARAMS.LOCAL.CONTRAST] = Number(grade.contrast) || 0;
    values[MASK_PARAMS.LOCAL.CONTRAST_PIVOT] = Math.max(0.001, Number(grade.contrast_pivot) || 0.18);
    values[MASK_PARAMS.LOCAL.WHITE_BALANCE_KELVIN] = Number(grade.white_balance_kelvin) || 6500;
    values[MASK_PARAMS.LOCAL.TINT] = Number(grade.tint) || 0;
    values[MASK_PARAMS.LOCAL.SATURATION] = Number(grade.saturation) || 0;
    values[MASK_PARAMS.LOCAL.VIBRANCE] = Number(grade.vibrance) || 0;
    values[MASK_PARAMS.LOCAL.MASK_OPACITY] = gpuMaskInfluenceOpacity(local.mask);
    values[MASK_PARAMS.LOCAL.TEXTURE_AMOUNT] = (Number(detail.texture_amount) || 0) / 100;
    values[MASK_PARAMS.LOCAL.CLARITY_AMOUNT] = (Number(detail.clarity_amount) || 0) / 125;
    values[MASK_PARAMS.LOCAL.CLARITY_RADIUS] = Math.min(3, Math.max(0.2, Number(detail.clarity_radius_percent) || 1.2));
    values[MASK_PARAMS.LOCAL.SHARPEN_AMOUNT] = Math.min(2, Math.max(0, (Number(detail.sharpen_amount) || 0) / 100));
    values[MASK_PARAMS.LOCAL.SHARPEN_RADIUS] = Math.min(3, Math.max(0.3, Number(detail.sharpen_radius_px) || 0.8));
    values[MASK_PARAMS.LOCAL.SHARPEN_THRESHOLD] = Math.min(1, Math.max(0, (Number(detail.sharpen_threshold) || 0) / 100)) * 0.5;
    values[MASK_PARAMS.LOCAL.SOURCE_PIXEL_SCALE] = Math.min(1, Math.max(0.05, Number(sourcePixelScale) || 1));
    values[MASK_PARAMS.LOCAL.CURVE_FLAGS] = curveChannelFlags(grade);
    values[MASK_PARAMS.LOCAL.CURVE_OFFSET] = curveOffset;
    const grading = grade.color_grading || {};
    values[GPU_PARAMS.COLOR_GRADING_ENABLED] = 1;
    values[GPU_PARAMS.COLOR_GRADING_BLENDING] = 0.55 + 3.45 * (grading.blending ?? 50) / 100;
    values[GPU_PARAMS.COLOR_GRADING_BALANCE] = -(grading.balance || 0) / 50;
    [grading.shadows || {},grading.midtones || {},grading.highlights || {}].forEach((wheel,index)=>{
      values[GPU_PARAMS.COLOR_GRADING_SHADOW_HUE+index*3] = wheel.hue || 0;
      values[GPU_PARAMS.COLOR_GRADING_SHADOW_SATURATION+index*3] = (wheel.saturation || 0)/400;
      values[GPU_PARAMS.COLOR_GRADING_SHADOW_LUMINANCE_EV+index*3] = wheel.luminance_ev || 0;
    });
    return values;
  }

  function softMaskIdentity(sessionId, geometrySignature, maskSignature) {
    return `${sessionId}:${geometrySignature}:${maskSignature}`;
  }

  /**
   * State where a pass's mask texture sits in the frame. A soft mask's small
   * bitmap and a whole-frame mask need it; a tile's own mask texture has one
   * texel per pixel of the pass, which the zero rectangle means.
   */
  function writeMaskRect(values, offset, entry, frameWidth, frameHeight) {
    // A whole-frame mask bound to a tile's pass is placed the same way, at
    // one texel per pixel.
    const stretched = Boolean(entry?.wholeFrame)
      || (Boolean(entry?.soft) && (entry.width !== frameWidth || entry.height !== frameHeight));
    const rect = stretched && Array.isArray(entry.frameRect) && entry.frameRect.length === 4
      && entry.frameRect.every(Number.isFinite) && entry.frameRect[2] > 0 && entry.frameRect[3] > 0
      ? entry.frameRect : [0, 0, 1, 1];
    values[offset + MASK_RECT_INDEX] = stretched ? rect[0] * frameWidth : 0;
    values[offset + GPU_PARAMS.MASK_RECT_Y] = stretched ? rect[1] * frameHeight : 0;
    values[offset + GPU_PARAMS.MASK_RECT_WIDTH] = stretched ? rect[2] * frameWidth : 0;
    values[offset + GPU_PARAMS.MASK_RECT_HEIGHT] = stretched ? rect[3] * frameHeight : 0;
    return stretched;
  }

  function gpuMaskInfluenceOpacity(expression) {
    if (expression?.operator !== "leaf" || !expression.leaf) return 1;
    return Math.min(1, Math.max(0, Number(expression.leaf.mask_opacity ?? 1)));
  }

  function gpuMaskIdentity(expression) {
    if (expression?.operator !== "leaf" || !expression.leaf) return JSON.stringify(gpuMaskRenderPayload(expression));
    return JSON.stringify({
      ...gpuMaskRenderPayload(expression),
      leaf: { ...expression.leaf, mask_opacity: 1 },
    });
  }

  function spatialLeafExpression(expression) {
    if (expression?.operator !== "leaf" || !expression.leaf) return expression;
    return { ...expression, leaf: { ...expression.leaf, mask_opacity: 1 } };
  }

  /** Key-order independent spatial identity, comparable with a backend document. */
  function spatialMaskSignature(expression) {
    return JSON.stringify(gpuMaskRenderPayload(spatialLeafExpression(expression)) ?? null, (key, entry) => (
      entry && typeof entry === "object" && !Array.isArray(entry)
        ? Object.fromEntries(Object.keys(entry).sort().map((name) => [name, entry[name]]))
        : entry
    ));
  }

  function gpuMaskRenderPayload(expression) {
    if (!expression) return expression;
    const { id, children, ...payload } = expression;
    return {
      ...payload,
      children: (children || []).map(gpuMaskRenderPayload),
    };
  }

  function maskUsesLuminance(expression) {
    if (!expression) return false;
    if (expression.operator === "leaf") return ["luminance_range", "hue_range"].includes(expression.leaf?.type);
    return (expression.children || []).some(maskUsesLuminance);
  }

  function gpuLumaLeaves(expression) {
    if (!expression || expression.enabled === false) return [];
    if (isGpuLumaMask(expression)) return [expression.leaf];
    return (expression.children || []).flatMap(gpuLumaLeaves);
  }

  function gpuRegionalGraphEligible(expression, geometrySignature, { allowHue = false } = {}) {
    if (!expression || expression.enabled === false || expression.operator === "leaf") return false;
    if (allowHue && gpuLumaLeaves(expression).some(leaf => Number(leaf.mask_feather) > 0)) return false;
    // Index crops change placement, not leaf raster eligibility. The region
    // loader separately verifies the rounded uncropped frame and crop bounds.
    let geometry;
    try { geometry = JSON.parse(geometrySignature); } catch { return false; }
    const leafGeometry = JSON.stringify({...geometry, crop:{x:0,y:0,width:1,height:1}});
    const sceneHue = allowHue && [0, 90, 180, 270].includes(Number(geometry.rotation || 0))
      && !Number(geometry.straighten_angle || 0) && !Number(geometry.perspective_rotate || 0)
      && !Number(geometry.perspective_horizontal || 0) && !Number(geometry.perspective_vertical || 0);
    const children = (expression.children || []).filter(child => child.enabled !== false);
    // A proper combination has at least two operands. Degenerate/disabled
    // graphs retain the established path and its opacity/inversion contract.
    return children.length >= 2 && children.every(child => child.operator === "leaf"
      ? (sceneHue && child.leaf?.type === "hue_range")
        || isGpuLumaMask(child) || window.HDRMaskRaster?.eligible(child, leafGeometry)
        || isGpuLinearGradientMask(child, leafGeometry)
      : gpuRegionalGraphEligible(child, geometrySignature, { allowHue }));
  }

  /**
   * Whether a lane's source is the scene picture a luma mask qualifies.
   *
   * Export always reads ACEScg scene luminance. The HDR lane's source is that
   * picture; so is the SDR lane's unless Match or an authored SDR base
   * replaces it, which the backend states as a different working space.
   */
  function lumaSceneSource(lane, sourceIdentity, workingSpace) {
    return (sourceIdentity || "source") === "source"
      && (lane === "hdr" || (lane === "sdr" && workingSpace === "acescg"));
  }

  function isGpuLumaMask(expression) {
    return expression?.operator === "leaf"
      && expression.leaf?.type === "luminance_range"
      && (!expression.children || expression.children.length === 0);
  }

  function buildGpuLinearGradientParams(expression, rect, width, height, geometrySignature) {
    const geometry = JSON.parse(geometrySignature), rotation = Number(geometry.rotation || 0) / 90;
    const leaf = expression.leaf;
    return new Float32Array(PASS_LAYOUTS.record("GRADIENT", { START_X: Number(leaf.start.x), START_Y: Number(leaf.start.y), END_X: Number(leaf.end.x), END_Y: Number(leaf.end.y), MIDPOINT_1: Number(leaf.gradient_midpoint_1), MIDPOINT_2: Number(leaf.gradient_midpoint_2), ORIGIN_X: rect.x, ORIGIN_Y: rect.y, SOURCE_WIDTH: rotation % 2 ? height : width, SOURCE_HEIGHT: rotation % 2 ? width : height, INVERT: expression.inverted ? 1 : 0, ENABLED: expression.enabled === false ? 0 : 1, TRANSFORM: rotation + (geometry.flip_horizontal ? 4 : 0) + (geometry.flip_vertical ? 8 : 0), FAN: Number(leaf.gradient_fan || 0) }));
  }

  function isGpuLinearGradientMask(expression, geometrySignature) {
    if (expression?.operator !== "leaf" || expression.leaf?.type !== "linear_gradient"
      || expression.children?.length || expression.leaf.gradient_luma_enabled
      || !(Number(expression.leaf.gradient_midpoint_1) > 0)
      || !(Number(expression.leaf.gradient_midpoint_2) > Number(expression.leaf.gradient_midpoint_1))
      || !(Number(expression.leaf.gradient_midpoint_2) < 1)) return false;
    let geometry;
    try { geometry = JSON.parse(geometrySignature); } catch (_) { return false; }
    const crop = geometry?.crop || {};
    return [0, 90, 180, 270].includes(Number(geometry.rotation || 0))
      && Number(geometry.straighten_angle || 0) === 0
      && Number(geometry.perspective_horizontal || 0) === 0
      && Number(geometry.perspective_vertical || 0) === 0
      && Number(geometry.perspective_rotate || 0) === 0
      && Number(crop.x ?? 0) === 0 && Number(crop.y ?? 0) === 0
      && Number(crop.width ?? 1) === 1 && Number(crop.height ?? 1) === 1;
  }

  function gpuLumaBaseIdentity(expression) {
    if (!isGpuLumaMask(expression)) return JSON.stringify(gpuMaskRenderPayload(expression));
    return JSON.stringify({
      ...gpuMaskRenderPayload(expression),
      inverted: false,
      leaf: {
        ...expression.leaf,
        mask_feather: 0,
        mask_opacity: 1,
      },
    });
  }

  /**
   * The luma feather's Gaussian, in pixels of a mask `width` x `height`.
   *
   * Feather is a distance: 0.09 of the uncropped source's long edge at 100%,
   * the same in both directions. `referenceScale` is that long edge over the
   * mask's own (cropped, straightened) long edge, so cropping never changes
   * how soft a mask is, and the preview matches the export. It used to be
   * 0.09 of each side of the cropped frame, which on a 3:2 image spread the
   * feather 1.5 times further sideways than up and down, and halved it under
   * a 50% crop. Above 8 px the
   * blur runs on a copy area-averaged by `factor`, with `reducedSigma` chosen so
   * the averaging and the bilinear upsample (together about a quarter of a
   * reduced texel squared) add up to the requested spread.
   */
  function lumaFeatherPlan(feather, width, height, referenceScale = 1) {
    const amount = Math.min(1, Math.max(0, Number(feather) || 0) / 0.05);
    const sigma = 0.09 * amount * Math.max(width, height) * referenceScale;
    if (sigma < 8) return { sigma, factor: 1, reducedSigma: sigma };
    const factor = Math.floor(sigma / 4);
    return { sigma, factor, reducedSigma: Math.sqrt(Math.max(0.0625, (sigma * sigma) / (factor * factor) - 0.25)) };
  }

  // The feather plan of a mask a measurement patch can make from its own
  // pixels: a plain luminance leaf whose feather is filtered at full size. A
  // wider feather is blurred on a grid anchored to the frame and keeps the
  // reduced bitmap, which such a blur leaves close to the truth anyway.
  function analysisLumaPlan(expression, width, height, referenceScale = 1) {
    if (!isGpuLumaMask(expression) || expression.enabled === false) return null;
    const feather = Math.min(0.05, Math.max(0, Number(expression.leaf.mask_feather) || 0));
    const plan = lumaFeatherPlan(feather, width, height, referenceScale);
    return plan.factor === 1 ? plan : null;
  }

  function lumaFeatherReach(plan) {
    // Six boxes have finite support wider than the former three-sigma
    // Gaussian truncation. Include the reduced-grid interpolation footprint.
    return lumaBoxRadii(plan.sigma).reduce((sum,radius)=>sum+radius,0) + 2 * plan.factor;
  }

  function lumaBoxRadii(sigma) {
    let lower=Math.max(1,Math.floor(Math.sqrt(2*sigma*sigma+1)));
    if(!(lower%2))lower=Math.max(1,lower-1);
    const count=Math.max(0,Math.min(6,lumaEvenRound((12*sigma*sigma-6*lower*lower-24*lower-18)/(-4*lower-4))));
    return Array.from({length:6},(_,i)=>(lower+(i<count?0:2)-1)/2);
  }

  function lumaEvenRound(value) {
    const lower=Math.floor(value),fraction=value-lower;
    return fraction===.5 ? lower+(lower%2) : Math.round(value);
  }

  // Export uses six discrete boxes rather than an ideal Gaussian. Build its
  // exact one-dimensional impulse response in linear time, then sample that
  // response on the existing reduced grid with the grid's variance removed.
  // This preserves the same bounded textures and halo/grid contract.
  function lumaBlurParams(plan,axis,inverted) {
    const sigma=Math.min(2048,plan.sigma),round=lumaEvenRound;
    let lower=Math.max(1,Math.floor(Math.sqrt(2*sigma*sigma+1)));
    if(!(lower%2))lower=Math.max(1,lower-1);
    const count=Math.max(0,Math.min(6,round((12*sigma*sigma-6*lower*lower-24*lower-18)/(-4*lower-4))));
    let kernel=new Float64Array([1]),variance=0;
    for(let pass=0;pass<6;pass++){
      const width=lower+(pass<count?0:2),radius=(width-1)/2;
      variance+=(width*width-1)/12;
      const next=new Float64Array(kernel.length+2*radius);
      let sum=0;
      for(let i=0;i<next.length;i++){
        if(i<kernel.length)sum+=kernel[i];
        if(i>=width&&i-width<kernel.length)sum-=kernel[i-width];
        next[i]=sum/width;
      }
      kernel=next;
    }
    const factor=plan.factor,center=(kernel.length-1)/2;
    const spread=factor===1?1:Math.sqrt(Math.max(.01,variance-factor*factor*.25)/Math.max(variance,1e-9));
    const pitch=factor/spread,reach=Math.min(255,Math.ceil(center/pitch)),weights=[];
    for(let i=0;i<=reach;i++){
      const at=center+i*pitch,left=Math.floor(at),fraction=at-left;
      weights.push((kernel[left]||0)*(1-fraction)+(kernel[left+1]||0)*fraction);
    }
    const total=weights[0]+2*weights.slice(1).reduce((sum,w)=>sum+w,0);
    return new Float32Array([...PASS_LAYOUTS.record("FEATHER", { SIGMA: sigma, TAP_COUNT: reach+1, AXIS: axis, INVERT: inverted?1:0 }),...weights.flatMap(w=>PASS_LAYOUTS.record("FEATHER_WEIGHT", { WEIGHT: w/total }))]);
  }

  function buildGpuLumaQualificationParams(expression) {
    const leaf = expression.leaf;
    return new Float32Array(PASS_LAYOUTS.record("LUMA", { FADE_IN_START: Number(leaf.fade_in_start_ev), FULL_START: Number(leaf.full_start_ev), FULL_END: Number(leaf.full_end_ev), FADE_OUT_END: Number(leaf.fade_out_end_ev) }));
  }

  function gpuMaskGraphLayoutIdentity(expression) {
    if (expression?.operator === "leaf") return `leaf:${expression.leaf?.type || "unknown"}`;
    if (expression?.enabled === false) return gpuMaskGraphLayoutIdentity(expression?.children?.[0]);
    const children = (expression?.children || []).filter((child) => child.enabled !== false);
    return children.length === 1
      ? gpuMaskGraphLayoutIdentity(children[0])
      : `node(${children.map(gpuMaskGraphLayoutIdentity).join(",")})`;
  }

  function gpuMaskGraphPassCount(expression) {
    if (expression?.operator === "leaf") return 0;
    if (expression?.enabled === false) return gpuMaskGraphPassCount(expression?.children?.[0]);
    const children = (expression?.children || []).filter((child) => child.enabled !== false);
    return Math.max(0, children.length - 1)
      + children.reduce((total, child) => total + gpuMaskGraphPassCount(child), 0);
  }

  function firstResolvedMaskLeaf(node) {
    if (node.leafEntry) return node.leafEntry;
    for (const child of node.children || []) {
      const leaf = firstResolvedMaskLeaf(child);
      if (leaf) return leaf;
    }
    return null;
  }

  function gpuMaskOperatorCode(operator) {
    if (operator === "intersect") return 1;
    if (operator === "subtract") return 2;
    return 0;
  }

