(function () {
  "use strict";
  const PASS_LAYOUTS = ((typeof window !== "undefined" && window.HDRGpuPassLayouts)
    || (typeof module !== "undefined" && module.exports && require("./gpu-param-layout.js").HDRGpuPassLayouts));
  const MASK_PARAMS = PASS_LAYOUTS.indices;

  const GLOBAL_LAYOUT = ((typeof window !== "undefined" && window.HDRGpuParamLayout)
    || (typeof module !== "undefined" && module.exports && require("./gpu-param-layout.js").HDRGpuParamLayout));
  const GPU_PARAMS = GLOBAL_LAYOUT.indices;

  // Film stock slots (film-stocks.js packs them; see gpu-param-layout.js).
  const FILM_STOCK = ((typeof window !== "undefined" && window.HDRFilmStockLayout)
    || (typeof module !== "undefined" && module.exports && require("./gpu-param-layout.js").HDRFilmStockLayout));
  const STOCK = FILM_STOCK.offsets;

  const HSL_WGSL = globalThis.HDRHslShader || require("./hsl-shader.js");
  const PEAK_HISTOGRAM_BINS = 4096;
  const ACESCG_TO_BT2020 = [
    [1.0260187082, -0.0221655448, -0.0038531634],
    [-0.0017230808, 1.0023190716, -0.0005959908],
    [-0.0051099278, -0.0216355504, 1.0267454781],
  ];
  const ACESCG_LUMA = [0.2722287, 0.6740818, 0.0536895];
  const SRGB_LUMA = [0.2126, 0.7152, 0.0722];

  // Rank the upstream atlas by the native patch's anchor signal when fitting
  // a shoulder, but keep luma ordering for ordinary scope estimates.
  function editingPeakCandidateSignal(r, g, b, anchorOnly, hdr, handling) {
    const dot = ([x, y, z]) => x * r + y * g + z * b;
    if (anchorOnly && hdr && handling > 1.5) {
      return Math.max(dot(ACESCG_TO_BT2020[0]), dot(ACESCG_TO_BT2020[1]), dot(ACESCG_TO_BT2020[2]), 0);
    }
    if (anchorOnly && handling > 0.5) return Math.max(r, g, b, 0);
    const luma = dot(anchorOnly && !hdr ? SRGB_LUMA : ACESCG_LUMA);
    return anchorOnly ? Math.max(luma, 0) : luma;
  }

  const acescgToBt2020Wgsl = ACESCG_TO_BT2020.map(row => row.map((value, i) =>
    `${i ? (value < 0 ? "- " : "+ ") : ""}${(i ? Math.abs(value) : value).toFixed(10)} * rgb.${"rgb"[i]}`).join(" ")).join(",\n        ");
  const FILM_DETAIL_BLOCK = Object.freeze({ width: 8, height: 32 });
  // A tiled compute pass can append two xywh rectangles in its aligned
  // parameter slot. Direct and other tiled passes bind only the main layout.
  const FILM_DETAIL_REGION_START = GLOBAL_LAYOUT.count;
  const FILM_DETAIL_REGION_FLOATS = 8;
  function toneZonesWgsl(indices, name) {
    return `    fn ${name}(input: vec3f, y: f32) -> vec3f {
      if (p[${indices.BLACKS}] == 0.0 && p[${indices.WHITES}] == 0.0 && p[${indices.SHADOWS}] == 0.0 && p[${indices.MIDTONES}] == 0.0 && p[${indices.HIGHLIGHTS}] == 0.0) { return input; }
      let delivery = select(input, acescgToBt2020(input), p[${indices.HDR_LANE}] > 0.5);
      let brightest = max(max(delivery.r, max(delivery.g, delivery.b)), 0.0);
      let stops = log2(max(y, 1e-30) / p[${indices.TONE_GREY}]);
      let whitePosition = clamp(log2(max(brightest, 1e-30) / (p[${indices.TONE_PEAK}] * 0.5)), 0.0, 1.0);
      let gate = smoothstep(0.0, 1.0, log2(max(y, 1e-30) / (p[${indices.TONE_KNEE}] * 0.5))) * (1.0 - smoothstep(0.0, 1.0, 2.0 * whitePosition));
      let whiteAmount = p[${indices.WHITES}] * select(log2(1.0 / 0.775), 1.0, p[${indices.WHITES}] >= 0.0);
      let delta = gate * (p[${indices.SHADOWS}] * toneZoneWeight(stops, p[${indices.SHADOWS_CENTER}], p[${indices.SHADOWS_WIDTH}])
        + p[${indices.MIDTONES}] * toneZoneWeight(stops, p[${indices.MIDTONES_CENTER}], p[${indices.MIDTONES_WIDTH}])
        + p[${indices.HIGHLIGHTS}] * toneZoneWeight(stops, p[${indices.HIGHLIGHTS_CENTER}], p[${indices.HIGHLIGHTS_WIDTH}])) + whiteAmount * whitePosition * whitePosition;
      let blackWeight = max(1.0 - y / p[${indices.TONE_KNEE}], 0.0);
      let floor = 0.45 * p[${indices.BLACKS}] * p[${indices.TONE_KNEE}] * blackWeight * blackWeight;
      let candidate = input * exp2(delta) + vec3f(floor);
      let result = input + p[${indices.TONE_LIMITER}] * (candidate - input);
      return select(result, max(result, vec3f(0.0)), floor < 0.0);
    }
`;
  }
  function colorDesaturationWgsl(params, name, luma) {
    return `fn ${name}(rgb: vec3f) -> vec3f {
      let high = ${params}[${GPU_PARAMS.HIGHLIGHT_DESATURATION}];
      let low = ${params}[${GPU_PARAMS.SHADOW_DESATURATION}];
      if (high == 0.0 && low == 0.0) { return rgb; }
      let y = ${luma}(rgb);
      let white = select(1.0, 0.18, ${params}[${GPU_PARAMS.HDR_LANE}] > 0.5);
      var start = ${params}[${GPU_PARAMS.HIGHLIGHT_DESATURATION_START}] * white;
      var end = start * 4.0;
      if (${params}[${GPU_PARAMS.HDR_LANE}] < 0.5) { start = min(start, 0.99); end = 1.0; }
      let shadow = ${params}[${GPU_PARAMS.SHADOW_DESATURATION_START}] * white;
      let amount = clamp(high * smoothstep(start, end, y) + low * (1.0 - smoothstep(shadow / 4.0, shadow, y)), 0.0, 1.0);
      return rgb + (vec3f(y) - rgb) * amount;
    }`;
  }

  // BW-01 Black & White, in WGSL for both the render and the peak shaders
  // (each names its parameter array differently). Mirrors
  // `_apply_black_and_white` in adjustments.py: ACEScg luminance, scaled per
  // pixel by up to two stops by the sliders either side of its Oklab hue, in
  // proportion to its relative chroma. p[${GPU_PARAMS.BLACK_AND_WHITE_ENABLED}] switches it on; p[${GPU_PARAMS.BLACK_AND_WHITE_REDS}..185] are
  // Reds..Magentas / 100. Hue, chroma and lightness come from \`guide\`: the
  // mean of a 5x5 lattice of source pixels two apart around the pixel, taken
  // through the same pointwise stages (adjustments.py BW_GUIDE_STEP), so
  // colour noise is not turned into brightness noise.
  const BLACK_AND_WHITE_PARAM = GPU_PARAMS.BLACK_AND_WHITE_ENABLED;
  const BLACK_AND_WHITE_GUIDE_STEP = 2;
  const BLACK_AND_WHITE_GUIDE_TAPS = 2;
  function blackAndWhiteWgsl(params, name) {
    return `
fn ${name}NeedsGuide() -> bool {
  if (${params}[${BLACK_AND_WHITE_PARAM}] < 0.5) { return false; }
  for (var index = 1u; index <= 8u; index = index + 1u) {
    if (${params}[${BLACK_AND_WHITE_PARAM}u + index] != 0.0) { return true; }
  }
  return false;
}
fn ${name}Cbrt(value: f32) -> f32 {
  return select(0.0, sign(value) * pow(abs(value), 1.0 / 3.0), abs(value) > 0.0);
}
fn ${name}(input: vec3f, guide: vec3f) -> vec3f {
  if (${params}[${BLACK_AND_WHITE_PARAM}] < 0.5) { return input; }
  let y = dot(input, vec3f(0.2722287, 0.6740818, 0.0536895));
  var sliders = array<f32, 9>(
    ${params}[${GPU_PARAMS.BLACK_AND_WHITE_REDS}], ${params}[${GPU_PARAMS.BLACK_AND_WHITE_ORANGES}], ${params}[${GPU_PARAMS.BLACK_AND_WHITE_YELLOWS}], ${params}[${GPU_PARAMS.BLACK_AND_WHITE_GREENS}],
    ${params}[${GPU_PARAMS.BLACK_AND_WHITE_AQUAS}], ${params}[${GPU_PARAMS.BLACK_AND_WHITE_BLUES}], ${params}[${GPU_PARAMS.BLACK_AND_WHITE_PURPLES}], ${params}[${GPU_PARAMS.BLACK_AND_WHITE_MAGENTAS}], ${params}[${GPU_PARAMS.BLACK_AND_WHITE_REDS}]
  );
  var anySlider = false;
  for (var index = 0u; index < 8u; index = index + 1u) {
    if (sliders[index] != 0.0) { anySlider = true; }
  }
  if (!anySlider) { return vec3f(y); }
  let lms = vec3f(
    ${name}Cbrt(0.6317629967 * guide.r + 0.3488996982 * guide.g + 0.0193373050 * guide.b),
    ${name}Cbrt(0.2700628984 * guide.r + 0.6309344642 * guide.g + 0.0990026374 * guide.b),
    ${name}Cbrt(0.0987429103 * guide.r + 0.1852327013 * guide.g + 0.7160243884 * guide.b)
  );
  let lightness = 0.2104542553 * lms.x + 0.7936177850 * lms.y - 0.0040720468 * lms.z;
  let a = 1.9779984951 * lms.x - 2.4285922050 * lms.y + 0.4505937099 * lms.z;
  let b = 0.0259040371 * lms.x + 0.7827717662 * lms.y - 0.8086757660 * lms.z;
  var hue = degrees(atan2(b, a));
  hue = hue - 360.0 * floor(hue / 360.0);
  var centres = array<f32, 9>(29.0, 53.0, 110.0, 143.0, 195.0, 264.0, 294.0, 328.0, 389.0);
  if (hue < centres[0]) { hue = hue + 360.0; }
  var segment = 7u;
  for (var index = 0u; index < 8u; index = index + 1u) {
    if (hue >= centres[index] && hue < centres[index + 1u]) { segment = index; }
  }
  var t = clamp((hue - centres[segment]) / (centres[segment + 1u] - centres[segment]), 0.0, 1.0);
  t = t * t * (3.0 - 2.0 * t);
  let response = sliders[segment] * (1.0 - t) + sliders[segment + 1u] * t;
  let relativeChroma = length(vec2f(a, b)) / (max(lightness, 0.0) + 0.05);
  let chromaT = clamp(relativeChroma / 0.12, 0.0, 1.0);
  let shadowT = clamp((lightness - 0.12) / (0.25 - 0.12), 0.0, 1.0);
  let weight = chromaT * chromaT * (3.0 - 2.0 * chromaT) * shadowT * shadowT * (3.0 - 2.0 * shadowT);
  return vec3f(y * exp2(2.0 * weight * response));
}
// The lattice mean the guide is built from, edges clamped to \`limit\`.
fn ${name}LatticeMean(texture: texture_2d<f32>, coordinate: vec2i, limit: vec2i) -> vec3f {
  var total = vec3f(0.0);
  for (var y = -${BLACK_AND_WHITE_GUIDE_TAPS}; y <= ${BLACK_AND_WHITE_GUIDE_TAPS}; y = y + 1) {
    for (var x = -${BLACK_AND_WHITE_GUIDE_TAPS}; x <= ${BLACK_AND_WHITE_GUIDE_TAPS}; x = x + 1) {
      let at = clamp(coordinate + vec2i(x, y) * ${BLACK_AND_WHITE_GUIDE_STEP}, vec2i(0), limit - vec2i(1));
      total += textureLoad(texture, at, 0).rgb;
    }
  }
  return total / ${(2 * BLACK_AND_WHITE_GUIDE_TAPS + 1) ** 2}.0;
}`;
  }

  const PEAK_REDUCTION_SHADER_SOURCE = `
@group(0) @binding(0) var peakSource: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> peakParams: array<f32>;
@group(0) @binding(2) var<storage, read_write> peakResult: array<atomic<u32>>;

fn peakLuma(rgb: vec3f) -> f32 {
  return dot(rgb, vec3f(0.2722287, 0.6740818, 0.0536895));
}
fn peakSrgbLuma(rgb: vec3f) -> f32 {
  return dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
}
fn peakAcescgToSrgb(rgb: vec3f) -> vec3f {
  return vec3f(
     1.7050509927 * rgb.r - 0.6217921207 * rgb.g - 0.0832588720 * rgb.b,
    -0.1302564175 * rgb.r + 1.1408047366 * rgb.g - 0.0105483191 * rgb.b,
    -0.0240033568 * rgb.r - 0.1289689761 * rgb.g + 1.1529723329 * rgb.b
  );
}
fn peakSrgbToAcescg(rgb: vec3f) -> vec3f {
  return vec3f(
    0.6130974024 * rgb.r + 0.3395231366 * rgb.g + 0.0473794610 * rgb.b,
    0.0701937225 * rgb.r + 0.9163538791 * rgb.g + 0.0134523985 * rgb.b,
    0.0206155922 * rgb.r + 0.1095697729 * rgb.g + 0.8698146349 * rgb.b
  );
}
${blackAndWhiteWgsl("peakParams", "peakBlackAndWhite")}
fn peakAcescgToBt2020(rgb: vec3f) -> vec3f {
  return vec3f(
    1.0260187082 * rgb.r - 0.0221655448 * rgb.g - 0.0038531634 * rgb.b,
   -0.0017230808 * rgb.r + 1.0023190716 * rgb.g - 0.0005959908 * rgb.b,
   -0.0051099278 * rgb.r - 0.0216355504 * rgb.g + 1.0267454781 * rgb.b
  );
}
fn peakTone(input: vec3f) -> vec3f {
  var rgb = input * exp2(peakParams[${GPU_PARAMS.EXPOSURE}]);
  if (peakParams[${GPU_PARAMS.CONTRAST}] != 0.0) {
    let y = max(peakLuma(rgb), 0.0);
    if (y > 0.00000001) {
      let pivot = max(peakParams[${GPU_PARAMS.CONTRAST_PIVOT}], 0.000001);
      let stops = log2(max(y, 0.00000001) / pivot);
      rgb *= pivot * exp2(clamp(stops * exp2(peakParams[${GPU_PARAMS.CONTRAST}]), -32.0, 32.0)) / y;
    }
  }
  return rgb;
}
${colorDesaturationWgsl("peakParams", "peakColorDesaturation", "peakLuma")}
fn peakSceneColor(input: vec3f) -> vec3f {
  if (peakParams[${GPU_PARAMS.COLOR_ENABLED}] < 0.5) { return input; }
  let offset = (peakParams[${GPU_PARAMS.WHITE_BALANCE_KELVIN}] - 6500.0) / 6500.0;
  let balanced = input * vec3f(1.0 + offset * 0.15, 1.0 + peakParams[${GPU_PARAMS.TINT}] * 0.08, 1.0 - offset * 0.15);
  let rgb = vec3f(
    peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_00}] * balanced.r + peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_01}] * balanced.g + peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_02}] * balanced.b,
    peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_10}] * balanced.r + peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_11}] * balanced.g + peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_12}] * balanced.b,
    peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_20}] * balanced.r + peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_21}] * balanced.g + peakParams[${GPU_PARAMS.PRIMARIES_MATRIX_22}] * balanced.b
  );
  let y = peakLuma(rgb);
  let neutral = vec3f(y);
  let chroma = rgb - neutral;
  let maximum = max(rgb.r, max(rgb.g, rgb.b));
  let minimum = min(rgb.r, min(rgb.g, rgb.b));
  let denominator = max(max(abs(maximum), abs(minimum)), max(abs(y), 0.000001));
  let relativeChroma = clamp((maximum - minimum) / denominator, 0.0, 1.0);
  let vibranceWeight = pow(1.0 - relativeChroma, 2.0);
  return peakColorDesaturation(neutral + chroma * max(0.0, 1.0 + peakParams[${GPU_PARAMS.VIBRANCE}] * vibranceWeight) * max(0.0, 1.0 + peakParams[${GPU_PARAMS.SATURATION}]));
}
fn peakSdrReferencePrefix(input: vec3f) -> vec3f {
  var rgb = max(input * exp2(peakParams[${GPU_PARAMS.EXPOSURE}]), vec3f(0.0));
  return rgb;
}
fn peakSdrScenePrefix(input: vec3f) -> vec3f {
  let rgb = input * exp2(peakParams[${GPU_PARAMS.EXPOSURE}]);
  return peakSceneColor(rgb);
}
fn peakSdrInput(input: vec3f, guideSource: vec3f) -> vec3f {
  let needsGuide = peakBlackAndWhiteNeedsGuide();
  if (peakParams[${GPU_PARAMS.SOURCE_LINEAR_SRGB}] > 0.5) {
    var rgb = peakSdrReferencePrefix(input);
    if (peakParams[${BLACK_AND_WHITE_PARAM}] > 0.5) {
      var guide = rgb;
      if (needsGuide) { guide = peakSdrReferencePrefix(guideSource); }
      rgb = peakAcescgToSrgb(peakBlackAndWhite(peakSrgbToAcescg(rgb), peakSrgbToAcescg(guide)));
    }
    return rgb;
  }
  let scene = peakSdrScenePrefix(input);
  var guide = scene;
  if (needsGuide) { guide = peakSdrScenePrefix(guideSource); }
  return peakAcescgToSrgb(peakBlackAndWhite(scene, guide)) * ((100.0 / 203.0) / 0.18);
}

// The measurement domain follows the selected colour handling: BT.2020 channel
// peak for Smooth Rolloff, RGB channel peak for Path to White, luminance
// otherwise. Both entry points must agree on it.
fn peakSignalOf(rgb: vec3f, sdrV2: bool) -> f32 {
  let channelPeak = max(max(rgb.r, rgb.g), rgb.b);
  let transport = peakAcescgToBt2020(rgb);
  let transportPeak = max(max(transport.r, transport.g), transport.b);
  var signal = select(peakLuma(rgb), peakSrgbLuma(rgb), sdrV2);
  if (sdrV2 && peakParams[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 0.5) {
    signal = channelPeak;
  } else if (peakParams[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 1.5) {
    signal = transportPeak;
  } else if (peakParams[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 0.5) {
    signal = channelPeak;
  }
  return max(signal, 0.0);
}

fn recordPeak(signal: f32) {
  atomicMax(&peakResult[0], bitcast<u32>(signal));
  let stop = clamp(log2(max(signal, exp2(-32.0))), -32.0, 32.0);
  let bin = min(${PEAK_HISTOGRAM_BINS - 1}u, u32(floor((stop + 32.0) * ${PEAK_HISTOGRAM_BINS}.0 / 64.0)));
  atomicAdd(&peakResult[1u + bin], 1u);
}

@compute @workgroup_size(8, 8)
fn peakReductionMain(@builtin(global_invocation_id) id: vec3u) {
  let dimensions = textureDimensions(peakSource);
  if (id.x >= dimensions.x || id.y >= dimensions.y) { return; }
  let source = textureLoad(peakSource, vec2i(id.xy), 0).rgb;
  let sdrV2 = (peakParams[${GPU_PARAMS.HDR_LANE}] < 0.5 || peakParams[${GPU_PARAMS.LINKED_SDR}] > 0.5) && peakParams[${GPU_PARAMS.SDR_PEAK_LANE}] > 0.5;
  var guideSource = source;
  if (sdrV2 && peakBlackAndWhiteNeedsGuide()) {
    guideSource = peakBlackAndWhiteLatticeMean(peakSource, vec2i(id.xy), vec2i(dimensions));
  }
  let rgb = select(peakTone(source), peakSdrInput(source, guideSource), sdrV2);
  recordPeak(peakSignalOf(rgb, sdrV2));
}

// Reads an already-finished render target, so no stage of the grade has to be
// re-derived analytically. This is the domain the CPU limiter measures in.
@compute @workgroup_size(8, 8)
fn finishedPeakReductionMain(@builtin(global_invocation_id) id: vec3u) {
  let dimensions = textureDimensions(peakSource);
  if (id.x >= dimensions.x || id.y >= dimensions.y) { return; }
  let rgb = textureLoad(peakSource, vec2i(id.xy), 0).rgb;
  let sdrV2 = (peakParams[${GPU_PARAMS.HDR_LANE}] < 0.5 || peakParams[${GPU_PARAMS.LINKED_SDR}] > 0.5) && peakParams[${GPU_PARAMS.SDR_PEAK_LANE}] > 0.5;
  recordPeak(peakSignalOf(rgb, sdrV2));
}`;
  // Separate final-film entry point. The audited source-prefix and original
  // finished reduction remain byte-identical and retain their own pipeline.
  const SCALED_FILM_PEAK_REDUCTION_SHADER_SOURCE = PEAK_REDUCTION_SHADER_SOURCE + `
@compute @workgroup_size(8, 8)
fn scaledFilmPeakReductionMain(@builtin(global_invocation_id) id: vec3u) {
  var dimensions = textureDimensions(peakSource);
  if (arrayLength(&peakParams) > ${GPU_PARAMS.TILE_VALID_HEIGHT}u && peakParams[${GPU_PARAMS.TILE_VALID_WIDTH}] > 0.0 && peakParams[${GPU_PARAMS.TILE_VALID_HEIGHT}] > 0.0) {
    dimensions = min(dimensions, vec2u(u32(peakParams[${GPU_PARAMS.TILE_VALID_WIDTH}]), u32(peakParams[${GPU_PARAMS.TILE_VALID_HEIGHT}])));
  }
  if (any(id.xy >= dimensions)) { return; }
  let stored = textureLoad(peakSource, vec2i(id.xy), 0);
  recordPeak(peakSignalOf(stored.rgb * stored.a, (peakParams[${GPU_PARAMS.HDR_LANE}] < 0.5 || peakParams[${GPU_PARAMS.LINKED_SDR}] > 0.5)));
}`;
  const ADAPTIVE_COLOUR_CONSTANTS_WGSL = `const ACES_LUMA = vec3f(0.2722287, 0.6740818, 0.0536895);
const INV_SQRT3 = 0.5773502691896258;
const INV_SQRT2 = 0.7071067811865476;
const INV_SQRT6 = 0.4082482904638631;
`;

  const ADAPTIVE_COLOUR_TRANSFORMS_WGSL = `fn toOpponent(rgb: vec3f) -> vec3f {
  return vec3f(
    (rgb.r + rgb.g + rgb.b) * INV_SQRT3,
    (rgb.r - rgb.b) * INV_SQRT2,
    (rgb.r - 2.0 * rgb.g + rgb.b) * INV_SQRT6,
  );
}
fn fromOpponent(o: vec3f) -> vec3f {
  return vec3f(
    o.x * INV_SQRT3 + o.y * INV_SQRT2 + o.z * INV_SQRT6,
    o.x * INV_SQRT3 - 2.0 * o.z * INV_SQRT6,
    o.x * INV_SQRT3 - o.y * INV_SQRT2 + o.z * INV_SQRT6,
  );
}
`;

  const ADAPTIVE_DENOISE_SHADER_SOURCE = `
// scratch: (originX, originY, width, height) in frame pixels
// frame:   (frameWidth, frameHeight, level, axis)   axis 0 = horizontal
// tile:    (x, y, width, height) of the output, in frame pixels
// dest:    (originX, originY, sourceX, sourceY): where the destination's (0, 0)
//          sits, and where the source texture's (0, 0) sits (a region source)
// model:   (a, b, c, 0)
// strength:(luma, chroma, fineMultiplier, fineFloor)
// sigma:   (Y, C1, C2, 0) band noise factors at this level
struct AdaptiveParams {
  scratch: vec4f, frame: vec4f, tile: vec4f, dest: vec4f,
  model: vec4f, strength: vec4f, sigma: vec4f,
};
@group(0) @binding(0) var srcTex: texture_2d<f32>;
@group(0) @binding(1) var auxTex: texture_2d<f32>;
@group(0) @binding(2) var aux2Tex: texture_2d<f32>;
@group(0) @binding(3) var aux3Tex: texture_2d<f32>;
@group(0) @binding(4) var dstTex: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var outTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(6) var<uniform> ap: AdaptiveParams;

${ADAPTIVE_COLOUR_CONSTANTS_WGSL}const B3 = array<f32, 5>(0.0625, 0.25, 0.375, 0.25, 0.0625);

${ADAPTIVE_COLOUR_TRANSFORMS_WGSL}fn scratchSize() -> vec2i { return vec2i(i32(ap.scratch.z), i32(ap.scratch.w)); }
fn scratchOrigin() -> vec2i { return vec2i(i32(ap.scratch.x), i32(ap.scratch.y)); }
fn inScratch(id: vec3u) -> bool { return i32(id.x) < scratchSize().x && i32(id.y) < scratchSize().y; }
fn clampLocal(local: vec2i) -> vec2i { return clamp(local, vec2i(0), scratchSize() - vec2i(1)); }

// numpy "reflect" at a frame edge when the frame is wider than the reach, else
// "edge"; then clamped into the scratch, which only disturbs the margin.
fn reflectFrame(f: i32, extent: i32, reach: i32) -> i32 {
  if (extent <= reach) { return clamp(f, 0, extent - 1); }
  var g = f;
  if (g < 0) { g = -g; }
  if (g > extent - 1) { g = 2 * (extent - 1) - g; }
  return g;
}

@compute @workgroup_size(8, 8)
fn adaptiveLoadMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let sourceOrigin = vec2i(i32(ap.dest.z), i32(ap.dest.w));
  let rgb = textureLoad(srcTex, scratchOrigin() - sourceOrigin + vec2i(id.xy), 0).rgb;
  textureStore(dstTex, vec2i(id.xy), vec4f(toOpponent(rgb), dot(rgb, ACES_LUMA)));
}

@compute @workgroup_size(8, 8)
fn adaptiveBlurMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let level = i32(ap.frame.z);
  let horizontal = ap.frame.w < 0.5;
  let step = 1 << u32(level);
  let reach = 2 * step;
  let origin = scratchOrigin();
  let p = vec2i(id.xy);
  var total = vec4f(0.0);
  for (var tap = 0; tap < 5; tap = tap + 1) {
    let offset = (tap - 2) * step;
    var f = origin + p;
    if (horizontal) {
      f.x = reflectFrame(f.x + offset, i32(ap.frame.x), reach);
    } else {
      f.y = reflectFrame(f.y + offset, i32(ap.frame.y), reach);
    }
    total += B3[tap] * textureLoad(srcTex, clampLocal(f - origin), 0);
  }
  textureStore(dstTex, p, total);
}

@compute @workgroup_size(8, 8)
fn adaptiveNoiseMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let y = max(textureLoad(srcTex, vec2i(id.xy), 0).w, 0.0);
  let variance = max(ap.model.z * y * y + ap.model.x * y + ap.model.y, 1e-20);
  textureStore(dstTex, vec2i(id.xy), vec4f(variance, 0.0, 0.0, 0.0));
}

// Box sums are edge-replicated at every scratch boundary, as numpy's "edge"
// pad is; at the frame's own edges that is the frame edge.
@compute @workgroup_size(8, 8)
fn adaptiveEnergyHorizontalMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var total = vec3f(0.0);
  for (var tap = -3; tap <= 3; tap = tap + 1) {
    let q = clampLocal(p + vec2i(tap, 0));
    let band = textureLoad(srcTex, q, 0).xyz - textureLoad(auxTex, q, 0).xyz;
    total += band * band;
  }
  textureStore(dstTex, p, vec4f(total / 7.0, 0.0));
}

@compute @workgroup_size(8, 8)
fn adaptiveEnergyVerticalMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var total = vec3f(0.0);
  for (var tap = -3; tap <= 3; tap = tap + 1) {
    total += textureLoad(srcTex, clampLocal(p + vec2i(0, tap)), 0).xyz;
  }
  textureStore(dstTex, p, vec4f(total / 7.0, 0.0));
}

// src = this level's input, aux = its smooth, aux2 = band energy, aux3 = noise
// variance, sumTex = the band sum so far (read from level 1 on; the sum
// ping-pongs between two textures because rgba32float cannot be read and
// written in one pass).
@group(0) @binding(7) var sumTex: texture_2d<f32>;
@compute @workgroup_size(8, 8)
fn adaptiveAccumulateMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let level = i32(ap.frame.z);
  let band = textureLoad(srcTex, p, 0).xyz - textureLoad(auxTex, p, 0).xyz;
  let energy = textureLoad(aux2Tex, p, 0).xyz;
  let variance = textureLoad(aux3Tex, p, 0).x;
  let fine = level < 2;
  var strength = vec3f(ap.strength.x, ap.strength.y, ap.strength.y);
  if (fine) { strength *= ap.strength.z; }
  let noise = (strength * ap.sigma.xyz) * (strength * ap.sigma.xyz) * variance;
  var gain = max(energy - noise, vec3f(0.0)) / max(energy, vec3f(1e-20));
  if (fine && ap.strength.w > 0.0) { gain = max(gain, vec3f(ap.strength.w)); }
  var sum = vec4f(0.0);
  if (level > 0) { sum = textureLoad(sumTex, p, 0); }
  textureStore(dstTex, p, sum + vec4f(band * gain, 0.0));
}

// src = the band sum, aux = the coarsest smooth. Writes only the tile.
@compute @workgroup_size(8, 8)
fn adaptiveFinalMain(@builtin(global_invocation_id) id: vec3u) {
  let local = vec2i(id.xy);
  let frameAt = scratchOrigin() + local;
  let tile = vec4i(ap.tile);
  if (frameAt.x < tile.x || frameAt.y < tile.y || frameAt.x >= tile.x + tile.z || frameAt.y >= tile.y + tile.w) { return; }
  let opponent = textureLoad(srcTex, local, 0).xyz + textureLoad(auxTex, local, 0).xyz;
  let storeAt = frameAt - vec2i(i32(ap.dest.x), i32(ap.dest.y));
  textureStore(outTex, storeAt, vec4f(fromOpponent(opponent), 1.0));
}`;

  const GRAIN_DENOISE_BANDS = [1, 2];
  const GRAIN_DENOISE_RADIUS = 18;
  const GRAIN_FIT_BLOCK = 32;
  // Two separable axes in one dispatch. The intermediate is still float32,
  // with the same order of taps. Only independent rows are shared between
  // lanes, and every group computes its own halo. vec4f has a 16-byte stride:
  // (26 * 26 + 8 * 26) * 16 = 14,144 bytes of workgroup storage.
  const GRAIN_SEPARABLE_TILE = (name, b3, calibration = false) => `
var<workgroup> separableInput: array<vec4f, 676>;
var<workgroup> separableRows: array<vec4f, 208>;

fn separableInputAt(q: vec2i, dims: vec2i, reach: i32) -> vec4f {
  ${calibration ? `
  let origin = scratchOrigin();
  let f = q + origin;
  let p = clampLocal(vec2i(reflectFrame(f.x, i32(ap.frame.x), reach),
                          reflectFrame(f.y, i32(ap.frame.y), reach)) - origin);
  ` : b3 ? `
  let p = vec2i(cleanReflect(q.x, dims.x), cleanReflect(q.y, dims.y));
  ` : `
  let p = clamp(q, vec2i(0), dims - 1);
  `}
  return textureLoad(srcTex, p, 0);
}

@compute @workgroup_size(8, 8)
fn ${name}(@builtin(global_invocation_id) id: vec3u,
           @builtin(local_invocation_id) local: vec3u,
           @builtin(local_invocation_index) index: u32) {
  let radius = ${b3 ? '2' : 'i32(ap.frame.z)'};
  let step = ${calibration ? '1 << u32(ap.frame.z)' : b3 ? 'i32(ap.frame.z)' : '1'};
  let reach = radius * step;
  let n = u32(8 + 2 * reach);
  let p = ${b3 ? 'vec2i(id.xy)' : 'splitShifted(id)'};
  let base = p - vec2i(local.xy) - vec2i(reach);
  let dims = ${b3 ? 'scratchSize()' : 'splitCoarseSize()'};
  for (var i = index; i < n * n; i += 64u) {
    separableInput[i] = separableInputAt(base + vec2i(i32(i % n), i32(i / n)), dims, reach);
  }
  workgroupBarrier();
  for (var i = index; i < 8u * n; i += 64u) {
    let first = i / 8u * n + i % 8u;
    var sum = vec4f(0.);
    for (var tap = -radius; tap <= radius; tap++) {
      sum += ${b3 ? 'B3[tap+2] * ' : ''}separableInput[first + u32((tap+radius) * step)];
    }
    separableRows[i] = ${b3 ? 'sum' : 'sum / f32(2 * radius + 1)'};
  }
  workgroupBarrier();
  if (!inScratch(id)) { return; }
  var sum = vec4f(0.);
  let first = local.y * 8u + local.x;
  for (var tap = -radius; tap <= radius; tap++) {
    sum += ${b3 ? 'B3[tap+2] * ' : ''}separableRows[first + u32((tap+radius) * step) * 8u];
  }
  textureStore(dstTex, p, ${b3 ? 'sum' : 'sum / f32(2 * radius + 1)'});
}`;

  // Prepared grain keeps the existing 16 bytes per pixel.
  // Store the full reference as half floats. Share a scale across the
  // nine signed corrections. Square-root encoding protects subtle texture.
  const PREPARED_GRAIN_FIELDS = `
struct GrainLayers {
  source: vec4f, // original RGB and Evenness shift
  bands: vec4f,  // four brightness corrections
  colour: vec4f, // wavelet + fringe UV, spot UV
};
fn grainPeak(v: vec4f) -> f32 {
  let pair = max(abs(v.xy),abs(v.zw));
  return max(pair.x,pair.y);
}
fn grainCompress(v: vec4f, scale: f32) -> u32 {
  return pack4x8snorm(sign(v) * sqrt(abs(v) / scale));
}
// Anchor at full brightness and colour cleanup with the spot slider
// centred to share rounding error across its range. Subtracting noise
// can leave a signal smaller than the rounding error of individual bands.
fn grainReference(y: vec4f, uv: vec2f) -> vec3f {
  return cleanGrainRgbDelta(uv) + dot(y,vec4f(1.));
}
fn packGrainLayers(layers: GrainLayers) -> vec4u {
  let reference = layers.source.rgb + grainReference(layers.bands,layers.colour.xy + .5*layers.colour.zw);
  let peak = max(abs(layers.source.w),max(grainPeak(layers.bands),grainPeak(layers.colour)));
  let first = clamp(ceil(6.*log2(max(peak,exp2(-26.))))+156.,0.,255.);
  // Try five nearby shared scales once at preparation time. Minimise the
  // combined brightness error and the independent colour and Evenness
  // errors. No search or extra storage is needed on a live slider draw.
  var best = vec4u(0);
  var error = 1e30;
  for (var i=0.; i<5.; i+=1.) {
    let exponent = min(255.,first+i);
    let scale = exp2((exponent-156.)/6.);
    let shift = grainCompress(vec4f(layers.source.w),scale) & 255u;
    // Carry rounding of the first three bands into the coarse band.
    let rough = unpack4x8snorm(grainCompress(layers.bands,scale));
    let residual = dot(layers.bands.xyz - rough.xyz*abs(rough.xyz)*scale,vec3f(1.));
    let bands = vec4f(layers.bands.xyz, layers.bands.w + residual);
    let packed = vec4u(pack2x16float(reference.rg),
      pack2x16float(vec2f(reference.b,0.)) | (u32(exponent)<<16u) | (shift<<24u),
      grainCompress(bands,scale),grainCompress(layers.colour,scale));
    let y = unpack4x8snorm(packed.z);
    let c = unpack4x8snorm(packed.w);
    let e = unpack4x8snorm(packed.y).w;
    let yError = dot(layers.bands-y*abs(y)*scale,vec4f(1.));
    let uvError = layers.colour-c*abs(c)*scale;
    let evenError = layers.source.w-e*abs(e)*scale;
    let score = yError*yError + dot(uvError,uvError) + evenError*evenError;
    if (score < error) { error = score; best = packed; }
  }
  return best;
}
fn unpackGrainLayers(fields: vec4u) -> GrainLayers {
  let scale = exp2((f32((fields.y>>16u)&255u)-156.)/6.);
  let shift = unpack4x8snorm(fields.y).w;
  let y = unpack4x8snorm(fields.z);
  let uv = unpack4x8snorm(fields.w);
  let reference = vec3f(unpack2x16float(fields.x),unpack2x16float(fields.y & 65535u).x);
  let bands = y*abs(y)*scale;
  let colour = uv*abs(uv)*scale;
  return GrainLayers(vec4f(reference-grainReference(bands,colour.xy + .5*colour.zw),shift*abs(shift)*scale),bands,colour);
}
`;

  const CLEAN_GRAIN_BOUND_WGSL = `
fn cleanGrainRgbDelta(chroma: vec2f) -> vec3f {
  let delta = fromOpponent(vec3f(0.,chroma));
  return delta - vec3f(dot(delta,ACES_LUMA));
}

fn cleanGrainBoundScale(base: vec3f, correction: vec3f) -> f32 {
  let limits = select(vec3f(1e30),base/max(-correction,vec3f(1e-30)),
      (base >= vec3f(0.)) & (correction < vec3f(0.)));
  return .999999*min(limits.x,min(limits.y,limits.z));
}

fn cleanGrainBound(base: vec3f, chroma: vec2f) -> vec3f {
  let delta = fromOpponent(vec3f(0.,chroma));
  let correction = delta - vec3f(dot(delta,ACES_LUMA));
  let limits = select(vec3f(1e30),base/max(-correction,vec3f(1e-30)),
      (base >= vec3f(0.)) & (correction < vec3f(0.)));
  return base + correction * min(1.,.999999*min(limits.x,min(limits.y,limits.z)));
}

`;

  const CLEAN_GRAIN_RECORD_WGSL = PREPARED_GRAIN_FIELDS + CLEAN_GRAIN_BOUND_WGSL + `
// Match mix_prepared. Bound decreases per channel to keep signed shadows
// continuous when a cached layer rounds to the other side of zero.
fn mixPreparedColour(rgb: vec3f, uv: vec2f) -> vec3f {
  let delta = cleanGrainRgbDelta(uv);
  let decrease = min(max(rgb,vec3f(0.)),max(-delta,vec3f(0.)));
  let increase = max(delta,vec3f(0.));
  let scale = dot(decrease,ACES_LUMA) / max(dot(increase,ACES_LUMA),1e-30);
  return (rgb-decrease) + increase*scale;
}
fn mixGrainLayers(layers: GrainLayers) -> vec4f {
  // Project both corrections onto constant ACEScg luminance. The live
  // brightness and colour weights can change the channel floor independently.
  let light = layers.source.rgb + dot(layers.bands,ap.model);
  let base = mixPreparedColour(light,layers.colour.xy*ap.strength.w);
  let rgb = mixPreparedColour(base,layers.colour.zw*ap.strength.w*ap.strength.x);
  return vec4f(rgb,layers.source.w*.5*(ap.model.y+ap.model.z));
}

// A Clean Grain record is 16 bytes, like the legacy prepared record.
// Base RGB (after fringes), the Evenness Y shift and the bounded spot
// endpoint are independently rounded once before entering the live composite.
fn cleanGrainRecord(base: vec3f, yShift: f32, spot: vec2f) -> vec4u {
  return vec4u(pack2x16float(base.rg),pack2x16float(vec2f(base.b,yShift)),pack2x16float(spot),0u);
}

fn cleanGrainStockWord(stock: vec2f) -> u32 {
  let word = pack2x16float(stock);
  // Reserve 0 for stock and 1/2 for trials. A negative zero in the
  // second component preserves the exact vector without another field.
  return select(word,word | 0x80000000u,word <= 2u);
}

fn cleanGrainMixWithStock(fields: vec4u, spots: f32, boundedStock: bool) -> vec4f {
  let by = unpack2x16float(fields.y);
  let base = vec3f(unpack2x16float(fields.x),by.x);
  let uv = unpack2x16float(fields.z)*spots;
  // Stronger test endpoints already constrained chroma during preparation.
  // Their signed shadows need a direct blend, not a second per-channel clamp.
  var mixed: vec3f;
  if (fields.w == 2u) {
    // CPU fallback has mixed the wavelet and fringe at the live weights.
    mixed = mixPreparedColour(base,uv);
  } else if (fields.w == 1u) {
    let delta = fromOpponent(vec3f(0.,uv));
    mixed = base + (delta-vec3f(dot(delta,ACES_LUMA)));
  } else if (fields.w == 0u) {
    mixed = cleanGrainBound(base,uv);
  } else if (boundedStock) {
    // The exact native endpoint already knows the stock RGB at 100%.
    // Use its independently rounded correction, as on the stock route.
    let stockUV = unpack2x16float(fields.w);
    let stock = cleanGrainBound(base,stockUV);
    mixed = stock;
    if (any(uv!=stockUV)) {
      mixed = base + cleanGrainRgbDelta(uv);
      let scale = min(1.,length(toOpponent(stock).yz)/max(length(toOpponent(mixed).yz),1e-20));
      mixed += (1.-scale)*(vec3f(dot(mixed,ACES_LUMA))-mixed);
    }
  } else {
    // A per-channel stock floor can engage before 100%. The raw vector
    // lets both routes cap against the smaller of the real native blend
    // and the bounded endpoint interpolation used by stock Grade.
    let raw = unpack2x16float(fields.w);
    let floor = cleanGrainBoundScale(base,cleanGrainRgbDelta(raw));
    let baseUV = toOpponent(base).yz;
    let nativeUV = baseUV + raw*min(spots,floor);
    let preparedUV = baseUV + raw*(spots*min(1.,floor));
    let limit = min(length(nativeUV),length(preparedUV));
    mixed = base + cleanGrainRgbDelta(uv);
    let scale = min(1.,limit/max(length(baseUV+uv),1e-20));
    mixed += (1.-scale)*(vec3f(dot(mixed,ACES_LUMA))-mixed);
  }
  // Match the compact rgba16float native cores even when the packed cores
  // fit. Only the last pointwise operation depends on Evenness.
  return vec4f(quantizeToF16(mixed.r),quantizeToF16(mixed.g),quantizeToF16(mixed.b),by.y);
}
fn cleanGrainMix(fields: vec4u, spots: f32) -> vec4f {
  return cleanGrainMixWithStock(fields,spots,false);
}


`;

  const GRAIN_DENOISE_SHADER_SOURCE = ADAPTIVE_DENOISE_SHADER_SOURCE + CLEAN_GRAIN_RECORD_WGSL + GRAIN_SEPARABLE_TILE("adaptiveFitBlurMain", true, true) + `
// Eight adjacent outputs share the 14 band samples for their seven taps.
var<workgroup> grainBandSamples: array<vec3f, 112>;
@compute @workgroup_size(8, 8)
fn adaptiveGrainEnergyHorizontalMain(@builtin(global_invocation_id) id: vec3u,
                                     @builtin(local_invocation_id) local: vec3u) {
  let origin = vec2i(id.xy - local.xy) - vec2i(3, 0);
  for (var col = local.x; col < 14u; col += 8u) {
    let q = clampLocal(origin + vec2i(vec2u(col, local.y)));
    grainBandSamples[local.y * 14u + col] = textureLoad(srcTex, q, 0).xyz - textureLoad(auxTex, q, 0).xyz;
  }
  workgroupBarrier();
  if (!inScratch(id)) { return; }
  var total = vec3f(0.0);
  let first = local.y * 14u + local.x;
  for (var tap = 0u; tap < 7u; tap++) {
    let band = grainBandSamples[first + tap];
    total += band * band;
  }
  textureStore(dstTex, vec2i(id.xy), vec4f(total / 7.0, 0.0));
}

fn adaptiveGrainGain(energy: vec3f, variance: f32) -> vec3f {
  let fine = ap.frame.z < 2.0;
  var strength = vec3f(ap.strength.x, ap.strength.y, ap.strength.y);
  if (fine) { strength *= ap.strength.z; }
  let noise = (strength * ap.sigma.xyz) * (strength * ap.sigma.xyz) * variance;
  var gain = max(energy - noise, vec3f(0.0)) / max(energy, vec3f(1e-20));
  if (fine && ap.strength.w > 0.0) { gain = max(gain, vec3f(ap.strength.w)); }
  return gain;
}

@compute @workgroup_size(8, 8)
fn adaptiveGrainGainMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let energy = textureLoad(aux2Tex,p,0).xyz;
  let variance = textureLoad(aux3Tex,p,0).x;
  textureStore(dstTex,p,vec4f(adaptiveGrainGain(energy,variance),0.));
}

// The fit votes from every pixel but only uses the brightness component.
@compute @workgroup_size(8, 8)
fn adaptiveGrainFitGainMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var sum = 0.;
  for (var tap = -3; tap <= 3; tap++) {
    sum += textureLoad(srcTex,clampLocal(p + vec2i(0,tap)),0).x;
  }
  let variance = textureLoad(aux3Tex,p,0).x;
  textureStore(dstTex,p,vec4f(adaptiveGrainGain(vec3f(sum / 7.,0.,0.),variance).x,0.,0.,0.));
}

var<workgroup> fitBandSamples: array<f32, 196>;
var<workgroup> fitEnergyRows: array<f32, 112>;
@compute @workgroup_size(8, 8)
fn adaptiveFitEnergyGainMain(@builtin(global_invocation_id) id: vec3u,
                            @builtin(local_invocation_id) local: vec3u,
                            @builtin(local_invocation_index) index: u32) {
  let base = vec2i(id.xy - local.xy) - 3;
  for (var i = index; i < 196u; i += 64u) {
    let q = clampLocal(base + vec2i(i32(i % 14u), i32(i / 14u)));
    fitBandSamples[i] = textureLoad(srcTex,q,0).x - textureLoad(auxTex,q,0).x;
  }
  workgroupBarrier();
  for (var i = index; i < 112u; i += 64u) {
    let first = i/8u*14u + i%8u;
    var sum = 0.;
    for (var tap = 0u; tap < 7u; tap++) {
      let b = fitBandSamples[first + tap];
      sum += b * b;
    }
    fitEnergyRows[i] = sum / 7.;
  }
  workgroupBarrier();
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var sum = 0.;
  for (var tap = 0u; tap < 7u; tap++) {
    sum += fitEnergyRows[(local.y + tap)*8u + local.x];
  }
  let variance = textureLoad(aux3Tex,p,0).x;
  textureStore(dstTex,p,vec4f(adaptiveGrainGain(vec3f(sum / 7.,0.,0.),variance).x,0.,0.,0.));
}

const grainBoxSpan = ${8 + 2 * GRAIN_DENOISE_RADIUS}u;
var<workgroup> grainBoxSamples: array<f32, ${8 * (8 + 2 * GRAIN_DENOISE_RADIUS)}>;

@compute @workgroup_size(8, 8)
fn adaptiveGrainBoxMain(@builtin(global_invocation_id) id: vec3u,
                        @builtin(local_invocation_id) local: vec3u,
                        @builtin(local_invocation_index) index: u32) {
  let horizontal = ap.frame.w < 0.5;
  let axis = select(vec2i(0, 1), vec2i(1, 0), horizontal);
  let pitch = select(8u, grainBoxSpan, horizontal);
  let origin = vec2i(id.xy - local.xy) - axis * ${GRAIN_DENOISE_RADIUS};
  // Neighbours share the same tap values, but still add their own taps
  // left-to-right (top-to-bottom vertically) for identical float rounding.
  for (var i = index; i < grainBoxSpan * 8u; i += 64u) {
    let sampleAt = origin + vec2i(vec2u(i % pitch, i / pitch));
    grainBoxSamples[i] = textureLoad(srcTex, clampLocal(sampleAt), 0).x;
  }
  workgroupBarrier();
  if (!inScratch(id)) { return; }
  let first = local.y * pitch + local.x;
  let step = select(pitch, 1u, horizontal);
  var total = 0.0;
  for (var tap = 0u; tap < ${GRAIN_DENOISE_RADIUS * 2 + 1}u; tap++) {
    total += grainBoxSamples[first + tap * step];
  }
  textureStore(dstTex, vec2i(id.xy), vec4f(total / ${GRAIN_DENOISE_RADIUS * 2 + 1}.0, 0.0, 0.0, 0.0));
}

@group(0) @binding(9) var<storage, read_write> grainPartials: array<vec4f>;
var<workgroup> grainBlock: array<vec4f, 64>;
const fitRows = ${GRAIN_FIT_BLOCK + GRAIN_DENOISE_RADIUS * 2}u;
var<workgroup> fitHorizontalMean: array<f32, ${GRAIN_FIT_BLOCK * (GRAIN_FIT_BLOCK + GRAIN_DENOISE_RADIUS * 2)}>;

@compute @workgroup_size(8, 8)
fn adaptiveGrainFitMain(@builtin(local_invocation_id) local: vec3u,
                        @builtin(local_invocation_index) index: u32,
                        @builtin(workgroup_id) group: vec3u) {
  let block = group.xy * ${GRAIN_FIT_BLOCK}u;
  let tileSize = vec2u(ap.tile.zw);
  let tileOrigin = vec2i(ap.tile.xy) - scratchOrigin();
  let firstRow = tileOrigin + vec2i(block) - vec2i(0,${GRAIN_DENOISE_RADIUS});
  for (var i = index; i < fitRows * ${GRAIN_FIT_BLOCK}u; i += 64u) {
    let p = firstRow + vec2i(i32(i % ${GRAIN_FIT_BLOCK}u),i32(i / ${GRAIN_FIT_BLOCK}u));
    fitHorizontalMean[i] = textureLoad(aux3Tex,clampLocal(p),0).x;
  }
  workgroupBarrier();
  var terms = vec4f(0.0);
  for (var row = local.y; row < ${GRAIN_FIT_BLOCK}u; row += 8u) {
    for (var col = local.x; col < ${GRAIN_FIT_BLOCK}u; col += 8u) {
      let relative = block + vec2u(col, row);
      if (all(relative < tileSize)) {
        let p = tileOrigin + vec2i(relative);
        let band = textureLoad(srcTex, p, 0).x - textureLoad(auxTex, p, 0).x;
        let original = textureLoad(aux2Tex, p, 0).x;
        // Same edge replication, top-to-bottom adds and divide as the
        // standalone vertical box. The 32×32 partial and tree are unchanged.
        var total = 0.;
        for (var tap = 0u; tap <= ${GRAIN_DENOISE_RADIUS * 2}u; tap++) {
          total += fitHorizontalMean[(row + tap) * ${GRAIN_FIT_BLOCK}u + col];
        }
        let mean = total / ${GRAIN_DENOISE_RADIUS * 2 + 1}.0;
        let power = band * band;
        let complement = 1.0 - mean;
        terms += power * vec4f(original * original, mean * mean, mean * complement, complement * complement);
      }
    }
  }
  grainBlock[index] = terms;
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride /= 2u) {
    if (index < stride) { grainBlock[index] += grainBlock[index + stride]; }
    workgroupBarrier();
  }
  if (index == 0u) {
    let pitch = (tileSize.x + ${GRAIN_FIT_BLOCK - 1}u) / ${GRAIN_FIT_BLOCK}u;
    grainPartials[u32(ap.dest.x) + group.y * pitch + group.x] = grainBlock[0];
  }
}

@compute @workgroup_size(8, 8)
fn adaptiveGrainAccumulateMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let band = textureLoad(srcTex, p, 0).xyz - textureLoad(auxTex, p, 0).xyz;
  var gain = textureLoad(aux2Tex, p, 0).xyz;
  let fitted = clamp(textureLoad(aux3Tex, p, 0).x * ap.model.w + ap.sigma.w, 0.0, 1.0);
  let difference = select(0.0, band.x * (fitted - gain.x) * INV_SQRT3, ap.dest.x < 0.0);
  gain.x = mix(gain.x, fitted, max(0.0, ap.dest.x));
  let sum = textureLoad(sumTex, p, 0);
  textureStore(dstTex, p, sum + vec4f(band * gain, difference));
}

@compute @workgroup_size(8, 8)
fn adaptiveGrainEndpointsMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let local = vec2i(ap.tile.xy) + vec2i(id.xy) - scratchOrigin();
  let sum = textureLoad(srcTex, local, 0);
  let rgb = fromOpponent(sum.xyz + textureLoad(auxTex, local, 0).xyz);
  textureStore(outTex, vec2i(ap.tile.xy - ap.dest.xy) + vec2i(id.xy), vec4f(rgb, sum.a));
}

@compute @workgroup_size(8, 8)
fn adaptiveGrainMixMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let packed = textureLoad(srcTex, vec2i(id.xy), 0);
  textureStore(outTex, vec2i(id.xy), vec4f(packed.rgb + vec3f(ap.dest.x * packed.a), 1.0));
}

@group(0) @binding(8) var preparedTex: texture_2d<u32>;

// Some rgba16float stores truncate after the colour mix has already
// rounded once. Snap the final CPU-prepared preview to the nearest half
// (ties to even). Half has ten fraction bits and a minimum step of 2^-24.
fn nearestPreviewHalf(rgb: vec3f) -> vec3f {
  let exponent = bitcast<vec3u>(max(abs(rgb), vec3f(0x1p-14))) & vec3u(0x7f800000u);
  let step = bitcast<vec3f>(exponent - vec3u(10u << 23u));
  return select(rgb, round(rgb / step) * step, abs(rgb) <= vec3f(65504.));
}

@compute @workgroup_size(8, 8)
fn adaptivePreparedMain(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(ap.tile.z) || id.y >= u32(ap.tile.w)) { return; }
  let p = vec2i(id.xy);
  let fields = textureLoad(preparedTex, p + vec2i(ap.scratch.xy), 0);
  let storeAt = vec2i(ap.tile.xy) + p - vec2i(ap.dest.xy);
  if (ap.strength.z > .5) {
    var mix: vec4f;
    if (ap.strength.z > 1.5) { mix = mixGrainLayers(unpackGrainLayers(fields)); }
    else { mix = cleanGrainMix(fields,ap.strength.x); }
    var rgb = mix.rgb + vec3f(ap.strength.y * mix.a);
    // Only the CPU-prepared record uses word 2. GPU layers reuse the word for data.
    if (ap.strength.z <= 1.5 && fields.w == 2u) { rgb = nearestPreviewHalf(rgb); }
    textureStore(outTex,storeAt,vec4f(rgb,1.));
    return;
  }
  let base = bitcast<vec3f>(fields.xyz);
  let delta = fromOpponent(vec3f(0.0, unpack2x16float(fields.w) * ap.strength.x));
  let c = delta - vec3f(dot(delta,ACES_LUMA));
  let limits = select(vec3f(1e30),base/max(-c,vec3f(1e-30)),(base >= vec3f(0.)) & (c < vec3f(0.)));
  textureStore(outTex, storeAt, vec4f(base + c * min(1.,.999999*min(limits.x,min(limits.y,limits.z))),1.));
}`;

  const CLEAN_GRAIN_SHADER_SOURCE = ADAPTIVE_DENOISE_SHADER_SOURCE + `
// Clean Grain runs on the resolved Fine values, including a colour-only
// border. Once it starts, the wavelet textures can be reused for its guides.
fn cleanRead(p: vec2i) -> vec4f { return textureLoad(srcTex, clampLocal(p), 0); }
fn cleanRamp(value: f32, low: f32, high: f32) -> f32 {
  return clamp((value - low) / (high - low), 0.0, 1.0);
}

@compute @workgroup_size(8, 8)
fn cleanBaseMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let p = vec2i(id.xy) + vec2i(ap.tile.xy) - scratchOrigin();
  let rgb = fromOpponent(textureLoad(srcTex, p, 0).xyz + textureLoad(auxTex, p, 0).xyz);
  textureStore(dstTex, vec2i(id.xy), vec4f(rgb, dot(rgb, ACES_LUMA)));
}

@compute @workgroup_size(8, 8)
fn cleanLumaMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var local = 0.0;
  var fine = 0.0;
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let v = cleanRead(p + vec2i(x, y)).w;
      fine += v;
      if (abs(x) <= 1 && abs(y) <= 1) { local += v; }
    }
  }
  textureStore(dstTex, p, vec4f(local / 9.0, abs(cleanRead(p).w - fine / 25.0), 0.0, 0.0));
}

// One invocation averages sixteen consecutive pixels along a line. The
// running sum is rebased in each invocation to limit accumulated error.
@compute @workgroup_size(8, 8)
fn cleanBoxMain(@builtin(global_invocation_id) id: vec3u) {
  let vertical = ap.frame.w > 0.5;
  let axis = select(vec2i(1, 0), vec2i(0, 1), vertical);
  let start = vec2i(id.xy) * (vec2i(1) + axis * 15);
  if (any(start >= scratchSize())) { return; }
  let radius = i32(ap.frame.z);
  let scale = 1.0 / f32(radius * 2 + 1);
  var sum = vec4f(0.0);
  for (var k = -radius; k <= radius; k++) { sum += cleanRead(start + axis * k); }
  for (var k = 0; k < 16; k++) {
    let p = start + k * axis;
    if (any(p >= scratchSize())) { break; }
    textureStore(dstTex, p, sum * scale);
    sum += cleanRead(p + axis * (radius + 1)) - cleanRead(p - axis * radius);
  }
}

@compute @workgroup_size(8, 8)
fn cleanNormalizeMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let local = max(textureLoad(auxTex, p, 0).x, 0.0);
  let noise = max(1.25 * textureLoad(aux2Tex, p, 0).y, 1e-7);
  let light = local + 2.0 * noise;
  textureStore(dstTex, p, vec4f(toOpponent(cleanRead(p).rgb).yz / light, light, noise));
}

@compute @workgroup_size(8, 8)
fn cleanChromaResidualMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let mean = textureLoad(auxTex, p, 0).xy;
  textureStore(dstTex, p, vec4f(length(cleanRead(p).xy - mean), 0.0, 0.0, 0.0));
}

// Three replicated boxes for the luminance guides, computed together.
@compute @workgroup_size(8, 8)
fn cleanContextMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let row = ap.frame.w < 0.5;
  let axis = select(vec2i(0, 1), vec2i(1, 0), row);
  var sum = vec3f(0.0);
  for (var k = -12; k <= 12; k++) {
    let input = cleanRead(p + axis * k);
    let values = select(input.xyz, input.xxx, row);
    sum += values * vec3f(select(0.0, 1.0, abs(k) <= 3), select(0.0, 1.0, abs(k) <= 5), 1.0);
  }
  textureStore(dstTex, p, vec4f(sum / vec3f(7.0, 11.0, 25.0), 0.0));
}

@compute @workgroup_size(8, 8)
fn cleanTextureMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let local = cleanRead(p).x;
  let means = textureLoad(auxTex, p, 0).xyz;
  textureStore(dstTex, p, vec4f(abs(local - means.y), max(means.z, 0.0), abs(local - means.x), 0.0));
}

@compute @workgroup_size(8, 8)
fn cleanMaxMain(@builtin(global_invocation_id) id: vec3u) {
  let vertical = ap.frame.w > 0.5;
  let axis = select(vec2i(1, 0), vec2i(0, 1), vertical);
  let start = vec2i(id.xy) * (vec2i(1) + axis * 15);
  if (any(start >= scratchSize())) { return; }
  let radius = i32(ap.frame.z);
  var sharedPeak = 0.0;
  for (var k = 15 - radius; k <= radius; k++) { sharedPeak = max(sharedPeak, cleanRead(start + k * axis).x); }
  var left: array<f32, 16>;
  left[15] = sharedPeak;
  for (var k = 14; k >= 0; k--) { left[k] = max(left[k + 1], cleanRead(start + (k - radius) * axis).x); }
  var right = sharedPeak;
  for (var k = 0; k < 16; k++) {
    let p = start + k * axis;
    if (any(p >= scratchSize())) { break; }
    if (k > 0) { right = max(right, cleanRead(p + radius * axis).x); }
    textureStore(dstTex, p, vec4f(max(left[k], right), 0.0, 0.0, 0.0));
  }
}

@compute @workgroup_size(8, 8)
fn cleanGuidesMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let local = max(cleanRead(p).x, 0.0);
  let noise = textureLoad(auxTex, p, 0).w;
  let context = textureLoad(aux2Tex, p, 0);
  let texture = textureLoad(aux3Tex, p, 0).x / max(context.y + 3.0 * noise, 1e-6);
  let peak = textureLoad(sumTex, p, 0).x;
  var guide = vec3f(peak, context.y, local);
  if (ap.strength.y > 0.0) { guide *= ap.strength.y / noise; }
  let highlight = cleanRamp(guide.x, .065, .125);
  let limit = (1.0 - .97 * highlight) * (1.0 - cleanRamp(texture, .045, .15) * cleanRamp(guide.y, .004, .015));
  let dark = 1.0 - cleanRamp(guide.z, .006, .014);
  let sharpness = cleanRamp(context.z / max(local + 4.0 * noise, 1e-6), .06, .24);
  textureStore(dstTex, p, vec4f(limit, dark, .45 * highlight * sharpness, 0.0));
}

@compute @workgroup_size(8, 8)
fn cleanTapsMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.model.zw))) { return; }
  let p = vec2i(ap.model.xy) + vec2i(id.xy);
  let row = ap.frame.w < 0.5;
  let axis = select(vec2i(0, 1), vec2i(1, 0), row);
  let radius = i32(ap.frame.z);
  var outer = vec2f(0.0);
  var inner = vec2f(0.0);
  for (var k = -radius; k <= radius; k++) {
    let v = cleanRead(p + k * axis);
    outer += v.xy;
    if (abs(k) < radius) { inner += select(v.zw, v.xy, row); }
  }
  textureStore(dstTex, p, vec4f(outer / f32(2 * radius + 1), inner / f32(2 * radius - 1)));
}

fn cleanReflect(at: i32, extent: i32) -> i32 {
  if (at >= 0 && at < extent) { return at; }
  if (extent < 2) { return 0; }
  let period = 2 * (extent - 1);
  let t = abs(at) % period;
  return min(t, period - t);
}

fn cleanTap(p: vec2i) -> vec2f {
  let at = p + scratchOrigin();
  let reflected = vec2i(cleanReflect(at.x, i32(ap.frame.x)), cleanReflect(at.y, i32(ap.frame.y)));
  return textureLoad(auxTex, clampLocal(reflected - scratchOrigin()), 0).xy;
}

@compute @workgroup_size(8, 8)
fn cleanPairsMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.model.zw))) { return; }
  let p = vec2i(ap.model.xy) + vec2i(id.xy);
  let reach = i32(ap.frame.z);
  let d = select(8, 20, reach == 28);
  let offsets = array<vec2i, 4>(vec2i(reach, 0), vec2i(0, reach), vec2i(d), vec2i(-d, d));
  let core = textureLoad(auxTex, p, 0).zw;
  var closest = 1e30;
  var total = vec2f(0.0);
  var low = vec2f(1e30);
  var high = vec2f(-1e30);
  for (var k = 0; k < 4; k++) {
    let first = cleanTap(p + offsets[k]);
    let second = cleanTap(p - offsets[k]);
    closest = min(closest, min(length(core - first), length(core - second)));
    let pair = .5 * (first + second);
    total += pair;
    low = min(low, pair);
    high = max(high, pair);
  }
  let surrounding = .5 * (total - low - high);
  let delta = core - surrounding;
  let grain = max(1.25 * textureLoad(aux2Tex, p, 0).x, 1e-7);
  let signal = length(delta);
  let relative = signal / grain;
  let pixel = cleanRead(p).xy;
  let pixelRelative = length(pixel - surrounding) / grain;
  let isolated = cleanRamp(closest / max(signal, 1e-7), .1, .65);
  let protection = 1.0 - (1.0 - isolated) * cleanRamp(relative, 5.0, 12.0);
  let strength = max(cleanRamp(relative, 1.5, 5.0), cleanRamp(pixelRelative, 2.5, 5.0) * cleanRamp(relative, .65, 2.5));
  let fine = .8 * cleanRamp(pixelRelative, 1.0, 4.0);
  let limit = textureLoad(aux3Tex, p, 0).x;
  let moderate = (delta + fine * (pixel - core)) * (strength * protection * limit);
  textureStore(dstTex, p, vec4f(moderate, surrounding));
}

@compute @workgroup_size(8, 8)
fn cleanRelativeMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.model.zw))) { return; }
  let p = vec2i(ap.model.xy) + vec2i(id.xy);
  let surrounding = textureLoad(auxTex, p, 0).zw;
  let noise = max(1.25 * textureLoad(aux2Tex, p, 0).x, 1e-7);
  textureStore(dstTex, p, vec4f(length(cleanRead(p).xy - surrounding) / noise, 0.0, 0.0, 0.0));
}

fn cleanMedian(p: vec2i) -> vec2f {
  // Keep the lowest thirteen values independently for both channels.
  var lower: array<vec2f, 13>;
  for (var k = 0; k < 13; k++) { lower[k] = vec2f(1e30); }
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      var value = cleanRead(p + vec2i(x, y)).xy;
      for (var k = 0; k < 13; k++) {
        let next = max(value, lower[k]);
        lower[k] = min(value, lower[k]);
        value = next;
      }
    }
  }
  return lower[12];
}

fn cleanCross(p: vec2i, axis: vec2i, reach: i32) -> vec2f {
  return cleanRead(p + reach * axis).xy - cleanRead(p - reach * axis).xy;
}

// Matches _protect_splotch_edges: a colour edge must continue 5, 10 and 15
// pixels both ways, and only the correction along its colour step is held.
fn cleanProtectEdge(p: vec2i, grain: f32, correction: vec2f) -> vec2f {
  let axes = array<vec2i, 4>(vec2i(1,0), vec2i(0,1), vec2i(1,1), vec2i(-1,1));
  var strongest = 0.0;
  var step = vec2f(0.0);
  for (var i = 0; i < 4; i++) {
    let axis = axes[i];
    let direction = cleanCross(p, axis, 6);
    let contrast = max(length(direction), 1e-7);
    if (contrast <= 4.0 * grain) { continue; }
    var sides = contrast;
    for (var j = 1; j <= 3; j++) {
      let tangent = 5 * j * vec2i(-axis.y, axis.x);
      sides = min(sides, min(dot(direction, cleanCross(p + tangent, axis, 6)),
                             dot(direction, cleanCross(p - tangent, axis, 6))) / contrast);
    }
    let sharpness = contrast / max(length(cleanCross(p, axis, 12)), contrast);
    let weight = cleanRamp(sides / grain, 4.0, 9.0) * cleanRamp(sharpness, .4, .7);
    if (weight > strongest) { strongest = weight; step = direction / contrast; }
  }
  return correction - strongest * dot(correction, step) * step;
}

fn cleanFringe(p: vec2i, weight: f32, grain: f32) -> vec2f {
  if (weight <= 0.0) { return vec2f(0.0); }
  let delta = cleanRead(p).xy - cleanMedian(p);
  return delta * (weight * cleanRamp(length(delta) / grain, 3.0, 8.0));
}

@compute @workgroup_size(8, 8)
fn cleanFringeMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.model.zw))) { return; }
  let p = vec2i(ap.model.xy) + vec2i(id.xy);
  let grain = max(1.25 * textureLoad(sumTex, p, 0).x, 1e-7);
  let weight = textureLoad(aux3Tex, p, 0).z;
  textureStore(dstTex, p, vec4f(-cleanFringe(p, weight, grain) * cleanRead(p).z, 0.0, 0.0));
}

@compute @workgroup_size(8, 8)
fn cleanRepairMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.model.zw))) { return; }
  let p = vec2i(ap.model.xy) + vec2i(id.xy);
  let relative = textureLoad(aux2Tex, p, 0).x;
  let guides = textureLoad(aux3Tex, p, 0).xyz;
  let pair = textureLoad(auxTex, p, 0);
  let input = cleanRead(p).xy;
  var correction = pair.xy;
  if (guides.y > 0.0 && relative > 1.8) {
    var peak = 0.0;
    for (var y = -3; y <= 3; y++) {
      for (var x = -3; x <= 3; x++) {
        peak = max(peak, textureLoad(aux2Tex, clampLocal(p + vec2i(x, y)), 0).x);
      }
    }
    let darkPeak = guides.y * cleanRamp(relative / max(peak, 1e-6), .55, .95) * cleanRamp(relative, 1.8, 4.0);
    correction = mix(correction, (input - pair.zw) * guides.x, darkPeak);
  }
  let grain = max(1.25 * textureLoad(sumTex, p, 0).x, 1e-7);
  if (ap.strength.z > 0.5 && ap.sigma.x > 0.5 && any(correction != vec2f(0.0))) {
    correction = cleanProtectEdge(p, grain, correction);
  }
  if (ap.frame.z == 12.0 && ap.strength.w > 0.5) {
    correction += cleanFringe(p, guides.z, grain);
  }
  textureStore(dstTex, p, vec4f(input - correction, 0.0, 0.0));
}

fn cleanCorrection(p: vec2i, base: vec3f) -> vec2f {
  let fixed = textureLoad(auxTex, p, 0).xy;
  let light = textureLoad(aux2Tex, p, 0).z;
  return fixed * light - toOpponent(base).yz;
}

fn cleanAddColour(rgb: vec3f, correction: vec2f) -> vec3f {
  let delta = fromOpponent(vec3f(0.0, correction));
  return rgb + delta - vec3f(dot(delta, ACES_LUMA));
}

@compute @workgroup_size(8, 8)
fn cleanOutputMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let at = vec2i(ap.tile.xy) + vec2i(id.xy);
  let p = at - scratchOrigin();
  let base = cleanRead(p).rgb;
  let fringe = textureLoad(aux3Tex, p, 0).xy;
  let splotch = select(vec2f(0.0), cleanCorrection(p, base) - fringe, ap.strength.z > 0.5);
  let corrected = cleanAddColour(cleanAddColour(base, fringe), splotch * ap.strength.x);
  textureStore(outTex, at - vec2i(ap.dest.xy), vec4f(corrected, 1.0));
}

@group(0) @binding(8) var cleanPacked: texture_storage_2d<rgba32uint, write>;

@compute @workgroup_size(8, 8)
fn cleanPackMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let at = vec2i(ap.tile.xy) + vec2i(id.xy);
  let p = at - scratchOrigin();
  let base = cleanRead(p).rgb;
  let fringe = textureLoad(aux3Tex, p, 0).xy;
  let splotch = select(vec2f(0.0), cleanCorrection(p, base) - fringe, ap.strength.z > 0.5);
  textureStore(cleanPacked, at - vec2i(ap.dest.xy),
    vec4u(bitcast<vec3u>(cleanAddColour(base, fringe)), pack2x16float(splotch)));
}`;

  // Variant A uses float32 work planes and one scene-anchored 2x/4x lattice.
  // ap.frame.xy is the input extent for passes that change resolution.
  const SPLIT_CLEAN_GRAIN_SHADER_SOURCE = CLEAN_GRAIN_SHADER_SOURCE + CLEAN_GRAIN_RECORD_WGSL + `
@group(0) @binding(10) var waveQuarter: texture_2d<f32>;
@group(0) @binding(11) var waveQuarterGuide: texture_2d<f32>;
fn splitRead(tex: texture_2d<f32>, p: vec2i, dims: vec2i) -> vec4f {
  return textureLoad(tex, clamp(p, vec2i(0), dims - 1), 0);
}

fn splitHere(tex: texture_2d<f32>, p: vec2i) -> vec4f {
  return splitRead(tex, p, scratchSize());
}

fn splitSample(tex: texture_2d<f32>, p: vec2i, dims: vec2i, scale: f32) -> vec4f {
  let f = (vec2f(p) + .5) / scale - .5;
  let q = vec2i(floor(f));
  let t = fract(f);
  return mix(mix(splitRead(tex, q, dims), splitRead(tex, q + vec2i(1,0), dims), t.x),
             mix(splitRead(tex, q + vec2i(0,1), dims), splitRead(tex, q + 1, dims), t.x), t.y);
}

fn splitAxis() -> vec2i { return select(vec2i(1,0), vec2i(0,1), ap.frame.w > .5); }
fn splitCoarseSize() -> vec2i { return vec2i(ap.frame.xy); }
fn splitShifted(id: vec3u) -> vec2i { return vec2i(id.xy) + vec2i(ap.dest.zw); }

${GRAIN_SEPARABLE_TILE("splitBoxXYMain", false).replaceAll("separable", "boxSeparable")}

@compute @workgroup_size(8, 8)
fn splitB3Main(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let dims = scratchSize();
  var sum = vec4f(0);
  for (var tap = -2; tap <= 2; tap++) {
    let q = p + splitAxis() * tap * i32(ap.frame.z);
    let at = vec2i(cleanReflect(q.x, dims.x), cleanReflect(q.y, dims.y));
    sum += B3[tap+2] * textureLoad(srcTex, at, 0);
  }
  if (ap.frame.w > 1.5) {
    let y = max(sum.w, 0.);
    sum.w = max(ap.model.z * y * y + ap.model.x * y + ap.model.y, 1e-20);
  }
  textureStore(dstTex, p, sum);
}

@compute @workgroup_size(8, 8)
fn splitBoxMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = splitShifted(id);
  let r = i32(ap.frame.z);
  var sum = vec4f(0);
  for (var tap = -r; tap <= r; tap++) {
    sum += splitRead(srcTex, p + splitAxis() * tap, splitCoarseSize());
  }
  textureStore(dstTex, p, sum / f32(2*r+1));
}

// Rebase the rolling sum on global 16-pixel boundaries. Two differently
// padded windows now execute the same adds and subtracts at an overlap.
@compute @workgroup_size(8, 8)
fn splitRollingBoxMain(@builtin(global_invocation_id) id: vec3u) {
  let axis = splitAxis();
  let phase = (scratchOrigin() % 16) * axis;
  let start = vec2i(id.xy) * (vec2i(1) + axis * 15) - phase;
  if (any(start >= scratchSize())) { return; }
  let radius = i32(ap.frame.z);
  let inv = 1. / f32(radius * 2 + 1);
  var sum = vec4f(0);
  for (var k = -radius; k <= radius; k++) { sum += splitHere(srcTex, start + k * axis); }
  for (var k = 0; k < 16; k++) {
    let p = start + k * axis;
    if (any(p >= scratchSize())) { break; }
    if (all(p >= vec2i(0))) { textureStore(dstTex,p,sum * inv); }
    sum += splitHere(srcTex,p + axis * (radius + 1)) - splitHere(srcTex,p - axis * radius);
  }
}

var<workgroup> splitBandSamples: array<vec3f, 112>;
@compute @workgroup_size(8, 8)
fn splitEnergyMain(@builtin(global_invocation_id) id: vec3u,
                   @builtin(local_invocation_id) local: vec3u) {
  let p = splitShifted(id);
  let r = i32(ap.frame.z);
  let start = p - vec2i(i32(local.x) + r, 0);
  for (var col = local.x; col < 8u + 2u*u32(r); col += 8u) {
    let q = start + vec2i(i32(col),0);
    splitBandSamples[local.y * 14u + col] =
      splitRead(srcTex,q,splitCoarseSize()).xyz - splitRead(auxTex,q,splitCoarseSize()).xyz;
  }
  workgroupBarrier();
  if (!inScratch(id)) { return; }
  var sum = vec3f(0);
  for (var tap = 0u; tap <= 2u*u32(r); tap++) {
    let v = splitBandSamples[local.y * 14u + local.x + tap];
    sum += v * v;
  }
  textureStore(dstTex,p,vec4f(sum / f32(2*r+1),0));
}

// Pool replication is applied to each input tap, not to a partial output
// cell. That keeps physical odd edges and a clipped final strip identical.
@compute @workgroup_size(8, 8)
fn splitPoolMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = splitShifted(id);
  let step = i32(ap.frame.z);
  var sum = vec4f(0);
  var peak = -3.402823e38;
  for (var y = 0; y < step; y++) {
    for (var x = 0; x < step; x++) {
      let v = splitRead(srcTex, p * step + vec2i(x,y), splitCoarseSize());
      sum += v;
      peak = max(peak, v.w);
    }
  }
  let mean = sum / f32(step*step);
  if (ap.frame.w > 1.5) {
    // The variance plane retains x. WaveGuide and SpotGuides also read
    // the same pooled variance's standard deviation in z.
    let variance = select(mean.x, mean.w, ap.frame.w > 2.5);
    textureStore(dstTex, p, vec4f(variance,0.,sqrt(variance),0.));
  } else {
    textureStore(dstTex, p, vec4f(mean.xyz, select(mean.w, peak, ap.frame.w > .5)));
  }
}

// Variant A pools corrected chroma in two stages, but pools brightness
// directly. At a partial final cell these have different replication weights.
@compute @workgroup_size(8, 8)
fn splitQuarterColourMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let halfSize = (splitCoarseSize() + 1) / 2;
  var c = vec2f(0);
  var y = 0.;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      y += splitRead(srcTex,p * 4 + vec2i(i,j),splitCoarseSize()).z;
      if (i < 2 && j < 2) { c += splitRead(auxTex,p * 2 + vec2i(i,j),halfSize).xy; }
    }
  }
  textureStore(dstTex,p,vec4f(c*.25,y*.0625,0.));
}

@compute @workgroup_size(8, 8)
fn splitBandMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = splitShifted(id);
  let r = i32(ap.frame.z);
  var total = vec3f(0);
  for (var tap = -r; tap <= r; tap++) {
    total += splitRead(aux2Tex,p + vec2i(0,tap),splitCoarseSize()).xyz;
  }
  splitStoreBand(p, total / f32(2*r+1));
}

fn splitStoreBand(p: vec2i, power: vec3f) {
  let sample = textureLoad(aux3Tex, p, 0);
  let variance = select(sample.x, sample.w, ap.sigma.w > .5);
  let s = vec3f(ap.strength.x, ap.strength.y, ap.strength.y) * ap.sigma.xyz;
  let noise = s * s * variance;
  let gain = max(max(power - noise, vec3f(0)) / max(power, vec3f(1e-20)), vec3f(ap.strength.w));
  if (ap.frame.w == 0.) {
    textureStore(dstTex, p, vec4f(gain, 0));
  } else {
    let band = textureLoad(srcTex,p,0).xyz - textureLoad(auxTex,p,0).xyz;
    var previous = vec4f(0);
    if (ap.frame.w > 1.5) { previous = textureLoad(sumTex,p,0); }
    textureStore(dstTex,p,previous + vec4f(band * (gain - 1.), 0.));
  }
}

// Fused horizontal energy, vertical energy and Wiener gain/delta.
var<workgroup> splitEnergySamples: array<vec3f, 196>;
var<workgroup> splitEnergyRows: array<vec3f, 112>;
@compute @workgroup_size(8, 8)
fn splitBandXYMain(@builtin(global_invocation_id) id: vec3u,
                   @builtin(local_invocation_id) local: vec3u,
                   @builtin(local_invocation_index) index: u32) {
  let p = splitShifted(id);
  let r = i32(ap.frame.z);
  let n = u32(8 + 2*r);
  let base = p - vec2i(local.xy) - vec2i(r);
  let dims = splitCoarseSize();
  for (var i = index; i < n*n; i += 64u) {
    let q = base + vec2i(i32(i % n), i32(i / n));
    splitEnergySamples[i] = splitRead(srcTex,q,dims).xyz - splitRead(auxTex,q,dims).xyz;
  }
  workgroupBarrier();
  for (var i = index; i < 8u*n; i += 64u) {
    let first = i/8u*n + i%8u;
    var sum = vec3f(0.);
    for (var tap = 0u; tap <= 2u*u32(r); tap++) {
      let v = splitEnergySamples[first + tap];
      sum += v * v;
    }
    splitEnergyRows[i] = sum / f32(2*r+1);
  }
  workgroupBarrier();
  if (!inScratch(id)) { return; }
  var total = vec3f(0.);
  for (var tap = 0u; tap <= 2u*u32(r); tap++) {
    total += splitEnergyRows[(local.y + tap)*8u + local.x];
  }
  splitStoreBand(p, total / f32(2*r+1));
}

@compute @workgroup_size(8, 8)
fn splitDeltaMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = splitShifted(id);
  let band = textureLoad(srcTex,p,0).xyz - textureLoad(auxTex,p,0).xyz;
  var gain = textureLoad(aux2Tex,p,0).xyz;
  var endpoint = 0.;
  if (ap.frame.z > 0.) {
    let mean = splitSample(aux3Tex, p, splitCoarseSize(), ap.frame.z).x;
    let shift = clamp(mean * ap.model.w + ap.sigma.w, 0., 1.) - gain.x;
    gain.x += max(ap.strength.x, 0.) * shift;
    if (ap.strength.x < 0.) { endpoint = band.x * shift; }
  }
  var previous = vec4f(0);
  if (ap.frame.w > .5) { previous = textureLoad(sumTex,p,0); }
  textureStore(dstTex,p,previous + vec4f(band * (gain - 1.), endpoint));
}

var<workgroup> guideLight: array<f32, 100>;
var<workgroup> guideRows: array<f32, 80>;
@compute @workgroup_size(8, 8)
fn splitWaveGuideMain(@builtin(global_invocation_id) id: vec3u,
                      @builtin(local_invocation_id) local: vec3u,
                      @builtin(local_invocation_index) index: u32) {
  let p = vec2i(id.xy);
  if (ap.frame.w > .5) {
    // Only the Y channel of the 3x3 box feeds the wavelet guide.
    let origin = p - vec2i(local.xy) - 1;
    for (var i = index; i < 100u; i += 64u) {
      guideLight[i] = splitHere(srcTex,origin + vec2i(i32(i % 10u),i32(i / 10u))).w;
    }
    workgroupBarrier();
    for (var i = index; i < 80u; i += 64u) {
      let k = i / 8u * 10u + i % 8u;
      guideRows[i] = (guideLight[k] + guideLight[k+1u] + guideLight[k+2u]) / 3.;
    }
    workgroupBarrier();
    guideLight[index] = (guideRows[index] + guideRows[index+8u] + guideRows[index+16u]) / 3.;
    workgroupBarrier();
  }
  if (!inScratch(id)) { return; }
  let v = textureLoad(srcTex,p,0);
  var localY = guideLight[index];
  if (ap.frame.w < .5) { localY = textureLoad(auxTex,p,0).w; }
  // Interpolate standard deviation, not variance.
  let sigma = splitSample(aux2Tex,p,splitCoarseSize(),4.).z;
  let light = max(localY,0.) + 2. * sigma + 1e-7;
  textureStore(dstTex,p,vec4f(v.yz / light, v.w, v.w));
}

@compute @workgroup_size(8, 8)
fn splitResidualMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let d = textureLoad(srcTex,p,0) - textureLoad(auxTex,p,0);
  let value = select(length(d.xy), abs(d.x), ap.frame.z > .5);
  textureStore(dstTex,p,vec4f(value,0.,0.,0.));
}

// A guide carries relative chroma, scene Y, and local chroma noise.
// Wavelet deltas have opponent luma in x and chroma in yz. The colour
// repair has relative chroma in xy instead and never modifies scene Y.
fn splitLift(tex: texture_2d<f32>, guide: texture_2d<f32>, p: vec2i,
             fine: vec3f, dims: vec2i, scale: f32, colour: bool) -> vec4f {
  let f = (vec2f(p) + .5) / scale - .5;
  let q = vec2i(floor(f));
  let t = fract(f);
  var c = vec2f(0);
  var l = vec2f(0);
  var normal = 0.;
  for (var y = 0; y < 2; y++) {
    for (var x = 0; x < 2; x++) {
      let s = q + vec2i(x,y);
      let d = splitRead(tex,s,dims);
      let g = splitRead(guide,s,dims);
      let w = mix(1.-t.x,t.x,f32(x)) * mix(1.-t.y,t.y,f32(y));
      let dy = (fine.z - g.z) / max(.005 + .16 * max(g.z,0.),1e-6);
      let dc = (fine.xy - g.xy) / (.13 + 2.*g.w);
      let edge = w / ((1.+dy*dy) * (1.+dot(dc,dc)));
      l += d.xw * w;
      c += select(d.yz,d.xy,colour) * edge;
      normal += edge;
    }
  }
  return vec4f(l.x, c / max(normal,1e-12), l.y);
}

@compute @workgroup_size(8, 8)
fn splitLiftWaveMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = splitShifted(id);
  let fine = textureLoad(auxTex,p,0).xyz;
  let v = textureLoad(srcTex,p,0);
  let half = splitLift(aux2Tex,aux3Tex,p,fine,splitCoarseSize(),2.,false);
  let quarter = splitLift(waveQuarter,waveQuarterGuide,p,fine,vec2i(ap.model.zw),4.,false);
  // Retain the original two float32 additions and their order.
  let result = (v + half) + quarter;
  let rgb = textureLoad(sumTex,scratchOrigin() + vec2i(id.xy) - vec2i(ap.model.xy),0).rgb;
  textureStore(dstTex,vec2i(id.xy),vec4f(rgb + fromOpponent(result.xyz),result.w*INV_SQRT3));
}

// Attach a quarter noise estimate to each guide. The half guide reads the
// same quarter estimate at its half-grid centre.
@compute @workgroup_size(8, 8)
fn splitGuideNoiseMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let tap = splitSample(auxTex,p,splitCoarseSize(),ap.frame.z);
  let noise = select(1.25 * tap.x, tap.w, ap.frame.w > .5);
  let g = textureLoad(srcTex,p,0).xyz;
  textureStore(dstTex,p,vec4f(g,max(noise,ap.model.w)));
}

// Luma needs a 3x3 guide and a 5x5 residual. Chroma uses a 5x5
// residual on each channel, then pools its length on the quarter grid.
// One workgroup owns 8x8 native samples plus the two-pixel box support.
var<workgroup> colourSamples: array<vec2f, 144>;
var<workgroup> colourRows: array<vec2f, 96>;
var<workgroup> colourMeans: array<vec2f, 64>;
var<workgroup> colourError: array<f32, 64>;
@compute @workgroup_size(8, 8)
fn splitColourBoxesMain(@builtin(global_invocation_id) id: vec3u,
                        @builtin(local_invocation_id) local: vec3u,
                        @builtin(local_invocation_index) index: u32) {
  let chroma = ap.frame.w > .5;
  let divisor = vec2f(select(3., 5., chroma), 5.);
  let origin = vec2i(id.xy) - vec2i(local.xy);
  for (var i = index; i < 144u; i += 64u) {
    let v = splitHere(srcTex, origin + vec2i(i32(i % 12u), i32(i / 12u)) - 2);
    colourSamples[i] = select(vec2f(dot(v.rgb,ACES_LUMA)), v.xy, chroma);
  }
  workgroupBarrier();
  for (var i = index; i < 96u; i += 64u) {
    let first = i / 8u * 12u + i % 8u;
    var sum = vec2f(0.);
    for (var k = 0u; k < 5u; k++) {
      let v = colourSamples[first + k];
      if (chroma || (k > 0u && k < 4u)) { sum.x += v.x; }
      sum.y += v.y;
    }
    colourRows[i] = sum / divisor;
  }
  workgroupBarrier();
  var sum = vec2f(0.);
  for (var k = 0u; k < 5u; k++) {
    let v = colourRows[index + k * 8u];
    if (chroma || (k > 0u && k < 4u)) { sum.x += v.x; }
    sum.y += v.y;
  }
  // Round both means before subtracting, as in the separate passes.
  colourMeans[index] = sum / divisor;
  workgroupBarrier();
  let pixel = colourSamples[(local.y + 2u) * 12u + local.x + 2u];
  let mean = colourMeans[index];
  if (chroma) {
    colourError[index] = length(pixel - mean);
    workgroupBarrier();
    if (!inScratch(id) || (local.x % 4u + local.y % 4u) != 0u) { return; }
    let last = scratchSize() - 1 - origin;
    var total = 0.;
    for (var y = 0; y < 4; y++) {
      for (var x = 0; x < 4; x++) {
        let p = min(vec2i(local.xy) + vec2i(x,y), last);
        total += colourError[p.y * 8 + p.x];
      }
    }
    textureStore(dstTex,vec2i(id.xy / 4u),vec4f(total * .0625,0.,0.,0.));
  } else if (inScratch(id)) {
    textureStore(dstTex,vec2i(id.xy),vec4f(mean.x, abs(pixel.y - mean.y), 0., 0.));
  }
}

@compute @workgroup_size(8, 8)
fn splitLumaMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  textureStore(dstTex,p,vec4f(dot(textureLoad(srcTex,p,0).rgb,ACES_LUMA),0.,0.,0.));
}

@compute @workgroup_size(8, 8)
fn splitNormaliseMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let rgb = textureLoad(srcTex,p,0).rgb;
  let localY = textureLoad(auxTex,p,0).x;
  let residual = textureLoad(aux2Tex,p,0);
  let light = max(localY,0.) + 2.*max(1.25 * select(residual.x, residual.y, ap.frame.w > .5),1e-7);
  textureStore(dstTex,p,vec4f(toOpponent(rgb).yz/light,dot(rgb,ACES_LUMA),light));
}

@compute @workgroup_size(8, 8)
fn splitRawTextureMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let v = textureLoad(srcTex,p,0).z;
  let local = textureLoad(auxTex,p,0).z;
  textureStore(dstTex,p,vec4f(abs(v-local),0.,0.,0.));
}

@compute @workgroup_size(8, 8)
fn splitRawPeakMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var peak = -3.402823e38;
  for (var tap = -5; tap <= 5; tap++) {
    peak = max(peak,splitHere(srcTex,p+splitAxis()*tap).w);
  }
  textureStore(dstTex,p,vec4f(0.,0.,0.,peak));
}

@compute @workgroup_size(8, 8)
fn splitSpotGuidesMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let raw = p + vec2i(ap.dest.zw);
  let sigma = textureLoad(sumTex,raw,0).z;
  let localY = max(textureLoad(srcTex,raw,0).z,0.);
  let texture = textureLoad(auxTex,raw,0).x;
  let structure = cleanRamp(texture / max(localY + 3.*sigma,1e-6),.045,.15);
  let hi = cleanRamp(textureLoad(aux2Tex,raw,0).w,.065,.125);
  let dark = 1. - cleanRamp(textureLoad(aux3Tex,p,0).z,.006,.014);
  let limit = (1. - select(.97,.50,ap.strength.x > 0.)*hi) * (1. - structure*cleanRamp(localY,.004,.015));
  textureStore(dstTex,p,vec4f(limit,dark,hi,sigma));
}

@compute @workgroup_size(8, 8)
fn splitSampleMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  textureStore(dstTex,p,splitSample(srcTex,p,splitCoarseSize(),ap.frame.z));
}

// The same opposed-pair and dark-peak rule as Clean Grain's CPU colour
// function, on the appropriate half- or quarter-resolution guide.
@compute @workgroup_size(8, 8)
fn splitPairsMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let reach = i32(ap.frame.z);
  let d = select(4,5,reach == 7);
  let offsets = array<vec2i,4>(vec2i(reach,0),vec2i(0,reach),vec2i(d),vec2i(-d,d));
  let core = textureLoad(auxTex,p,0).xy;
  var closest = 1e30;
  var total = vec2f(0);
  var low = vec2f(1e30);
  var high = vec2f(-1e30);
  for (var k = 0; k < 4; k++) {
    let first = cleanTap(p + offsets[k]);
    let second = cleanTap(p - offsets[k]);
    let pair = .5*(first+second);
    closest = min(closest,min(length(core-first),length(core-second)));
    total += pair;
    low = min(low,pair);
    high = max(high,pair);
  }
  let surrounding = .5*(total-low-high);
  let delta = core - surrounding;
  let grain = textureLoad(aux2Tex,p,0).w;
  let signal = length(delta);
  let relative = signal/grain;
  let pixel = textureLoad(srcTex,p,0).xy;
  let pixelRelative = length(pixel-surrounding)/grain;
  let isolated = cleanRamp(closest/max(signal,1e-7),.1,.65);
  let protection = 1. - (1.-isolated)*cleanRamp(relative,5.,12.);
  let strength = max(cleanRamp(relative,1.5,5.),cleanRamp(pixelRelative,2.5,5.)*cleanRamp(relative,.65,2.5));
  let fine = .8*cleanRamp(pixelRelative,1.,4.);
  let limit = textureLoad(aux3Tex,p,0).x;
  textureStore(dstTex,p,vec4f((delta + fine*(pixel-core))*(strength*protection*limit),surrounding));
}

@compute @workgroup_size(8, 8)
fn splitRelativeMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let residual = textureLoad(srcTex,p,0).xy - textureLoad(auxTex,p,0).zw;
  textureStore(dstTex,p,vec4f(length(residual)/textureLoad(aux2Tex,p,0).w,0.,0.,0.));
}

@compute @workgroup_size(8, 8)
fn splitRepairMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let relative = textureLoad(aux2Tex,p,0).x;
  let guides = textureLoad(aux3Tex,p,0).xy;
  let pair = textureLoad(auxTex,p,0);
  let input = textureLoad(srcTex,p,0).xy;
  var correction = pair.xy;
  if (guides.y > 0. && relative > 1.8) {
    var peak = 0.;
    for (var y = -3; y <= 3; y++) {
      for (var x = -3; x <= 3; x++) { peak = max(peak,splitHere(aux2Tex,p+vec2i(x,y)).x); }
    }
    let darkPeak = guides.y * cleanRamp(relative/max(peak,1e-6),.55,.95)*cleanRamp(relative,1.8,4.);
    correction = mix(correction,(input-pair.zw)*guides.x,darkPeak);
  }
  if (ap.frame.w > .5 && any(correction != vec2f(0))) {
    correction = cleanProtectEdge(p,textureLoad(sumTex,p,0).w,correction);
  }
  textureStore(dstTex,p,vec4f(correction,0.,0.));
}

@compute @workgroup_size(8, 8)
fn splitAfterSmallMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let v = textureLoad(srcTex,p,0);
  textureStore(dstTex,p,vec4f(v.xy-textureLoad(auxTex,p,0).xy,v.zw));
}

@compute @workgroup_size(8, 8)
fn splitFringeMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let p = vec2i(ap.tile.xy) - scratchOrigin() + vec2i(id.xy);
  let q = splitSample(auxTex,p,splitCoarseSize(),4.);
  var correction = vec2f(0);
  if (q.z > 0.) {
    let light = textureLoad(srcTex,p,0).w;
    let sharp = abs(textureLoad(aux2Tex,p,0).x - textureLoad(aux3Tex,p,0).x);
    let w = .45*q.z*cleanRamp(sharp/max(light+2.*q.w,1e-6),.06,.24);
    let noise = splitSample(sumTex,p,splitCoarseSize(),4.).w;
    correction = -cleanFringe(p,w,max(noise,1e-7))*light;
  }
  textureStore(dstTex,vec2i(id.xy),vec4f(correction,0.,0.));
}

@compute @workgroup_size(8, 8)
fn splitSpotLiftMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let p = vec2i(ap.tile.xy) - scratchOrigin() + vec2i(id.xy);
  let v = textureLoad(srcTex,p,0);
  let correction = -splitLift(auxTex,aux2Tex,p,v.xyz,splitCoarseSize(),ap.frame.z,true).yz*v.w;
  var previous = vec2f(0);
  if (ap.frame.w > .5) { previous = textureLoad(aux3Tex,vec2i(id.xy),0).xy; }
  textureStore(dstTex,vec2i(id.xy),vec4f(previous+correction,0.,0.));
}

// Keep the fine contributions before the wave guide reuses their plane.
@compute @workgroup_size(8,8)
fn splitSaveFineMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = splitShifted(id);
  let first = dot(fromOpponent(textureLoad(srcTex,p,0).xyz),ACES_LUMA);
  let both = dot(fromOpponent(textureLoad(auxTex,p,0).xyz),ACES_LUMA);
  textureStore(dstTex,vec2i(id.xy),vec4f(first,both-first,0.,0.));
}
@compute @workgroup_size(8,8)
fn splitSaveBandsMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = splitShifted(id);
  let fine = textureLoad(srcTex,vec2i(id.xy),0).xy;
  let guide = textureLoad(auxTex,p,0).xyz;
  let medium = splitLift(aux2Tex,aux3Tex,p,guide,splitCoarseSize(),2.,false);
  let broad = splitLift(waveQuarter,waveQuarterGuide,p,guide,vec2i(ap.model.zw),4.,false);
  textureStore(dstTex,vec2i(id.xy),vec4f(fine,
    dot(fromOpponent(medium.xyz),ACES_LUMA),dot(fromOpponent(broad.xyz),ACES_LUMA)));
}
fn splitGrainLayers(id: vec3u) -> GrainLayers {
  let at = vec2i(ap.tile.xy) + vec2i(id.xy);
  let p = at - scratchOrigin();
  let rgb = textureLoad(sumTex,at - vec2i(ap.dest.zw),0).rgb;
  let wave = textureLoad(srcTex,p,0);
  var base = wave.rgb;
  var spot = vec2f(0.);
  if (ap.frame.z > 1.5) {
    let repaired = textureLoad(auxTex,vec2i(id.xy),0);
    base = cleanGrainBound(wave.rgb,repaired.xy);
    spot = repaired.zw;
  } else if (ap.frame.z > .5) {
    let fringe = textureLoad(auxTex,vec2i(id.xy),0).xy;
    base = cleanGrainBound(wave.rgb,fringe);
    let end = cleanGrainBound(wave.rgb,fringe+textureLoad(aux2Tex,vec2i(id.xy),0).xy);
    spot = toOpponent(end-base).yz;
  }
  return GrainLayers(vec4f(rgb,wave.w),textureLoad(aux3Tex,p,0),
    vec4f(toOpponent(base-rgb).yz,spot));
}

fn splitCleanRecord(id: vec3u) -> vec4u {
  if (ap.strength.z > 1.5) { return packGrainLayers(splitGrainLayers(id)); }
  let at = vec2i(ap.tile.xy) + vec2i(id.xy);
  let wave = textureLoad(srcTex,at-scratchOrigin(),0);
  if (ap.frame.z < .5) { return cleanGrainRecord(wave.rgb,wave.w,vec2f(0.)); }
  let fringe = textureLoad(auxTex,vec2i(id.xy),0).xy;
  let base = cleanGrainBound(wave.rgb,fringe);
  let end = cleanGrainBound(wave.rgb,fringe+textureLoad(aux2Tex,vec2i(id.xy),0).xy);
  return cleanGrainRecord(base,wave.w,toOpponent(end-base).yz);
}

@compute @workgroup_size(8, 8)
fn splitOutputMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let at = vec2i(ap.tile.xy) + vec2i(id.xy) - vec2i(ap.dest.xy);
  var mix: vec4f;
  if (ap.strength.z > 1.5) { mix = mixGrainLayers(splitGrainLayers(id)); }
  else { mix = cleanGrainMix(splitCleanRecord(id),ap.strength.x); }
  if (ap.frame.w > .5) { textureStore(outTex,at,mix); }
  else { textureStore(outTex,at,vec4f(mix.rgb+vec3f(ap.strength.y*mix.a),1.)); }
}

@compute @workgroup_size(8, 8)
fn splitPackMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let at = vec2i(ap.tile.xy) + vec2i(id.xy) - vec2i(ap.dest.xy);
  textureStore(cleanPacked,at,splitCleanRecord(id));
}
`;

  // The saved CN recipe shares the coarse colour passes with the diagnostic variants.
  const CLEAN_GRAIN_MOTTLE_SHADER_SOURCE = SPLIT_CLEAN_GRAIN_SHADER_SOURCE + `
@compute @workgroup_size(8, 8)
fn splitMottleEndpointMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let wave = textureLoad(srcTex,p+vec2i(ap.dest.zw),0);
  let fringe = textureLoad(auxTex,p,0).xy;
  let spots = textureLoad(aux2Tex,p,0).xy;
  let rgb = cleanGrainBound(wave.rgb,fringe+spots);
  let y = dot(rgb,ACES_LUMA);
  let mask = select(vec3u(0u),vec3u(1u,2u,4u),rgb>=vec3f(0.));
  let flags = bitcast<f32>((bitcast<u32>(y) & ~7u) | mask.x | mask.y | mask.z);
  textureStore(dstTex,p,vec4f(toOpponent(rgb).yz,y+wave.w,flags));
}

@compute @workgroup_size(8, 8)
fn splitMottleBrightMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var peak = -3.402823e38;
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) { peak = max(peak,splitHere(srcTex,p+vec2i(x,y)).z); }
  }
  textureStore(dstTex,p,vec4f(peak,0.,0.,0.));
}

@compute @workgroup_size(8, 8)
fn splitMottleDeltaMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let p = vec2i(id.xy) + vec2i(ap.dest.zw);
  let pilot = splitSample(auxTex,p,splitCoarseSize(),4.);
  let targetColour = splitSample(aux2Tex,p,splitCoarseSize(),4.).xy;
  let peak = splitSample(aux3Tex,p,splitCoarseSize(),4.).x;
  let sigma = max(splitSample(sumTex,p+vec2i(ap.model.xy),vec2i(ap.model.zw),4.).z,1e-10);
  let darkness = (1.-smoothstep(5.,16.,pilot.z/sigma)) * (1.-smoothstep(8.,16.,peak/sigma));
  let localColour = textureLoad(srcTex,p,0).xy;
  let trustStroke = smoothstep(1.,3.,length(localColour-targetColour)/sigma);
  let direction = localColour/max(length(localColour),1e-9);
  let agreed = max(dot(direction,pilot.xy),0.);
  let fraction = dot(pilot.xy-targetColour,direction)/max(length(pilot.xy),sigma);
  let trustHue = smoothstep(.8,1.65,agreed/sigma) * smoothstep(.025,.18,fraction);
  let rgbColour = textureLoad(waveQuarter,p,0).xy;
  let delta = targetColour-rgbColour;
  let correction = .96*darkness*(1.-trustStroke)*(delta-trustHue*direction*dot(delta,direction));
  textureStore(dstTex,vec2i(id.xy),vec4f(correction,0.,0.));
}

fn m2CNSubtractive(before: vec2f, base: vec2f, wanted: vec2f) -> vec2f {
  // Cap the prepared endpoint at the stock chroma magnitude. Also keep
  // the change inward from the zero-Splotches base: at any blend t,
  // the squared-length difference is t*(1-t)*2*dot(base, delta)
  // plus t*t times the squared-length difference at the full endpoint.
  let limited = wanted*min(1.,length(before)/max(length(wanted),1e-20));
  var delta = limited-before;
  let outward = dot(base,delta);
  if (outward>0.) {
    delta -= base*(outward/max(dot(base,base),1e-30));
  }
  return delta*clamp(-2.*dot(before,delta)/max(dot(delta,delta),1e-30),0.,1.);
}

// xy is the repaired spot endpoint relative to the fringe base.
// z selects repair (+1), unchanged (0), or clipped fringe (-1). The
// historical split record must use its bounded stock bytes when clipped.
fn splitCnCorrection(id: vec3u, wave: vec4f, fringe: vec2f, spots: vec2f,
                     base: vec3f, stock: vec3f) -> vec3f {
  if (any(fringe!=vec2f(0.))) {
    let rawBase = wave.rgb+cleanGrainRgbDelta(fringe);
    let rawEnd = wave.rgb+cleanGrainRgbDelta(fringe+spots);
    if (any((wave.rgb>=vec3f(0.)) & ((rawBase<vec3f(0.)) | (rawEnd<vec3f(0.))))
      || any((base>=vec3f(0.)) & (stock<vec3f(0.)))) {
      return vec3f(0.,0.,-1.);
    }
  }
  let fix = textureLoad(aux3Tex,vec2i(id.xy),0);
  if (any(fix.xy!=vec2f(0.))) {
    let before = toOpponent(stock).yz;
    let delta = m2CNSubtractive(before,toOpponent(base).yz,before+fix.xy);
    if (any(delta!=vec2f(0.))) {
      var end = stock + m2ChromaRgb(delta);
      if (all(stock>=vec3f(0.))) { end = cleanGrainBound(stock,delta); }
      return vec3f(toOpponent(end-base).yz,1.);
    }
  }
  return vec3f(0.);
}

@compute @workgroup_size(8, 8)
fn splitMottleLayersMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let p = vec2i(id.xy) + vec2i(ap.dest.zw);
  let at = vec2i(ap.tile.xy) + vec2i(id.xy);
  let wave = textureLoad(srcTex,at-scratchOrigin(),0);
  let fringe = textureLoad(auxTex,p,0).xy;
  let base = cleanGrainBound(wave.rgb,fringe);
  let spots = textureLoad(aux2Tex,p,0).xy;
  let stock = cleanGrainBound(wave.rgb,fringe+spots);
  let stockUV = toOpponent(stock-base).yz;
  let correction = splitCnCorrection(id,wave,fringe,spots,base,stock);
  textureStore(dstTex,vec2i(id.xy),vec4f(fringe,select(stockUV,correction.xy,correction.z>0.)));
}

fn splitCnRecord(id: vec3u, boundedStock: bool) -> vec4u {
  let p = vec2i(id.xy) + vec2i(ap.dest.zw);
  let at = vec2i(ap.tile.xy) + vec2i(id.xy);
  let wave = textureLoad(srcTex,at-scratchOrigin(),0);
  let fringe = textureLoad(auxTex,p,0).xy;
  let base = cleanGrainBound(wave.rgb,fringe);
  let spots = textureLoad(aux2Tex,p,0).xy;
  let stock = cleanGrainBound(wave.rgb,fringe+spots);
  let stockUV = toOpponent(stock-base).yz;
  let correction = splitCnCorrection(id,wave,fringe,spots,base,stock);
  if (correction.z<0.) { return cleanGrainRecord(base,wave.w,stockUV); }
  if (correction.z>0.) {
    return vec4u(cleanGrainRecord(base,wave.w,correction.xy).xyz,
      cleanGrainStockWord(select(spots,stockUV,boundedStock)));
  }
  // An unchanged full-strength endpoint must keep the stock bytes. A raw
  // vector is still needed at partial strength if its floor engages early.
  if (boundedStock || cleanGrainBoundScale(base,cleanGrainRgbDelta(spots))>=1.) {
    return cleanGrainRecord(base,wave.w,stockUV);
  }
  return vec4u(cleanGrainRecord(base,wave.w,stockUV).xyz,cleanGrainStockWord(spots));
}

fn splitMottleRecord(id: vec3u, boundedStock: bool) -> vec4u {
  if (ap.frame.z == 3.) { return splitCnRecord(id,boundedStock); }
  let p = vec2i(id.xy) + vec2i(ap.dest.zw);
  let at = vec2i(ap.tile.xy) + vec2i(id.xy);
  let wave = textureLoad(srcTex,at-scratchOrigin(),0);
  let fringe = textureLoad(auxTex,p,0).xy;
  let base = cleanGrainBound(wave.rgb,fringe);
  let stock = cleanGrainBound(wave.rgb,fringe+textureLoad(aux2Tex,p,0).xy);
  let mode = i32(ap.frame.z);
  if (mode == 2) {
    let colour = textureLoad(aux3Tex,p,0).xy;
    if (any(colour != toOpponent(stock).yz)) {
      return vec4u(cleanGrainRecord(base,wave.w,colour-toOpponent(base).yz).xyz,1u);
    }
    return cleanGrainRecord(base,wave.w,toOpponent(stock-base).yz);
  }
  let fix = textureLoad(aux3Tex,vec2i(id.xy),0);
  if (mode == 1 && any(fix.xy!=vec2f(0.))) {
    let before = toOpponent(stock).yz;
    let delta = m2CNSubtractive(before,toOpponent(base).yz,before+fix.xy);
    if (any(delta!=vec2f(0.))) {
      var end = stock + m2ChromaRgb(delta);
      if (all(stock>=vec3f(0.))) { end = cleanGrainBound(stock,delta); }
      return vec4u(cleanGrainRecord(base,wave.w,toOpponent(end-base).yz).xyz,1u);
    }
    return cleanGrainRecord(base,wave.w,toOpponent(stock-base).yz);
  }
  let end = cleanGrainBound(stock,fix.xy);
  return cleanGrainRecord(base,wave.w,toOpponent(end-base).yz);
}

@compute @workgroup_size(8, 8)
fn splitMottleOutputMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let at = vec2i(ap.tile.xy) + vec2i(id.xy) - vec2i(ap.dest.xy);
  let boundedStock = ap.frame.z == 3. && ap.strength.x == 1.;
  let mix = cleanGrainMixWithStock(splitMottleRecord(id,boundedStock),ap.strength.x,boundedStock);
  if (ap.frame.w > .5) { textureStore(outTex,at,mix); }
  else { textureStore(outTex,at,vec4f(mix.rgb+vec3f(ap.strength.y*mix.a),1.)); }
}

@compute @workgroup_size(8, 8)
fn splitMottlePackMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let at = vec2i(ap.tile.xy) + vec2i(id.xy) - vec2i(ap.dest.xy);
  textureStore(cleanPacked,at,splitMottleRecord(id,false));
}
// Stronger test endpoints. The eighth lattice is aligned to the image, not
// the viewport. Its tile halo includes the filter/pool/interpolation reach.
fn m2ChromaRgb(uv: vec2f) -> vec3f {
  let c = fromOpponent(vec3f(0., uv));
  return c - vec3f(dot(c, ACES_LUMA));
}
fn m2Sigma(p: vec2i) -> f32 {
  return max(splitSample(sumTex,p+vec2i(ap.model.xy),vec2i(ap.model.zw),4.).z,1e-10);
}

@compute @workgroup_size(8, 8)
fn splitMottle2GaussianMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let r = i32(ap.frame.z);
  var total = vec4f(0.);
  var norm = 0.;
  for (var tap = -r; tap <= r; tap++) {
    var w = exp(-.5*f32(tap*tap)/(ap.strength.x*ap.strength.x));
    if (ap.strength.y > 0.) {
      w *= 1.-smoothstep(f32(r)-ap.strength.y,f32(r),f32(abs(tap)));
    }
    total += w*splitHere(srcTex,p+tap*splitAxis());
    norm += w;
  }
  textureStore(dstTex,p,total/norm);
}

@compute @workgroup_size(8, 8)
fn splitMottleAWWeightsMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let offset = vec2i(ap.model.xy)/4;
  let dims = vec2i(ap.model.zw);
  let at = p*2+offset;
  let sigma = max(.25*(splitRead(sumTex,at,dims).z + splitRead(sumTex,at+vec2i(1,0),dims).z
    + splitRead(sumTex,at+vec2i(0,1),dims).z + splitRead(sumTex,at+1,dims).z),1e-10);
  let guide = textureLoad(srcTex,p,0);
  let c = length(guide.xy);
  let ratio = c/(8.*sigma);
  let w = (1.-smoothstep(10.,18.,guide.z/sigma))/(1.+ratio*ratio*ratio*ratio);
  let vivid = smoothstep(.65,.95,c/max(guide.z,.38*sigma))*smoothstep(4.,8.,c/sigma);
  textureStore(dstTex,p,vec4f(guide.xy*w,w,vivid));
}

@compute @workgroup_size(8, 8)
fn splitMottleAWPeakMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  var brightest = -3.402823e38;
  var vivid = 0.;
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let at = p+vec2i(x,y);
      vivid = max(vivid,splitHere(auxTex,at).w);
      if (abs(x)<=2 && abs(y)<=2) { brightest = max(brightest,splitHere(srcTex,at).z); }
    }
  }
  textureStore(dstTex,p,vec4f(brightest,vivid,0.,0.));
}

@compute @workgroup_size(8, 8)
fn splitMottleAWDesiredMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let uv = textureLoad(srcTex,p,0).xy;
  let pilot = textureLoad(auxTex,p,0).xy;
  let fit = splitSample(aux2Tex,p,splitCoarseSize(),8.);
  // Interpolate the normalized target, not the weighted sums.
  var targetUv = fit.xy;
  let stable = splitSample(aux3Tex,p,splitCoarseSize(),8.);
  let peaks = splitSample(waveQuarter,p,splitCoarseSize(),8.);
  let sigma = m2Sigma(p);
  let sat = length(stable.xy)/max(stable.z,.38*sigma);
  let snr = length(stable.xy)/sigma;
  let ink = smoothstep(.528,.8976,sat)*smoothstep(.25,.55,snr)
    * smoothstep(.06,.4,length(pilot-targetUv)/sigma);
  targetUv *= .3+.7*smoothstep(.22,.8,length(targetUv)/sigma);
  targetUv = mix(targetUv,pilot,ink);
  let amount = (1.-smoothstep(9.,16.,peaks.x/sigma))*(1.-peaks.y)
    *(1.-smoothstep(.78,1.13,sat)*smoothstep(.3,.7,snr));
  textureStore(dstTex,p,vec4f(mix(uv,targetUv,amount),amount,0.));
}

@compute @workgroup_size(8, 8)
fn splitMottleAWNormalizeMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let v = textureLoad(srcTex,p,0);
  textureStore(dstTex,p,vec4f(v.xy/max(v.z,1e-12),1.,0.));
}

// Closest point at constant Y with the stock endpoint's nonnegative
// channels protected. In two dimensions it lies on one line or a vertex.
fn m2Project(uv: vec2f, packed: f32) -> vec2f {
  let bits = bitcast<u32>(packed);
  let y = bitcast<f32>(bits & ~7u);
  let keepChannel = (vec3u(bits) & vec3u(1u,2u,4u)) != vec3u(0u);
  let rgb = m2ChromaRgb(uv)+vec3f(y);
  if (!any(keepChannel & (rgb<vec3f(0.)))) { return uv; }
  let u = m2ChromaRgb(vec2f(1.,0.));
  let v = m2ChromaRgb(vec2f(0.,1.));
  var best = uv;
  var nearest = 1e30;
  for (var i = 0u; i < 3u; i++) {
    if (!keepChannel[i]) { continue; }
    let n = vec2f(u[i],v[i]);
    let line = uv-rgb[i]/dot(n,n)*n;
    let check = m2ChromaRgb(line)+vec3f(y);
    let d = dot(line-uv,line-uv);
    if (all(!keepChannel | (check>=vec3f(-1e-8))) && d<nearest) { best = line; nearest = d; }
    for (var j = 0u; j < i; j++) {
      if (!keepChannel[j]) { continue; }
      let k = 3u-i-j;
      var vertexRgb = vec3f(0.);
      vertexRgb[k] = y/ACES_LUMA[k];
      let vertex = toOpponent(vertexRgb).yz;
      let dq = dot(vertex-uv,vertex-uv);
      if ((!keepChannel[k] || y>=0.) && dq<nearest) { best = vertex; nearest = dq; }
    }
  }
  return best;
}

@compute @workgroup_size(8, 8)
fn splitMottleAWProjectMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let desired = textureLoad(srcTex,p,0);
  let stock = textureLoad(auxTex,p,0);
  let mode = i32(ap.frame.z);
  let amount = desired.z;
  if (mode == 0) {
    let error = m2Project(desired.xy,stock.w)-desired.xy;
    textureStore(dstTex,p,vec4f(error,select(0.,1.,length(error)>1e-8),0.));
  } else if (mode == 1) {
    let spread = textureLoad(aux2Tex,p,0);
    let field = m2Project(desired.xy+amount*spread.xy/(.07+spread.z),stock.w);
    textureStore(dstTex,p,vec4f(field,field-desired.xy));
  } else {
    let prev = textureLoad(aux2Tex,p,0).xy;
    let bias = splitSample(aux3Tex,p,splitCoarseSize(),8.).zw;
    let field = select(stock.xy,m2Project(prev-1.1*bias*amount,stock.w),amount>0.);
    textureStore(dstTex,p,vec4f(field,0.,stock.w));
  }
}

@compute @workgroup_size(8, 8)
fn splitMottleAWSmoothMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let field = textureLoad(srcTex,p,0);
  let amount = textureLoad(aux2Tex,p,0).z;
  if (amount<=0.) { textureStore(dstTex,p,field); return; }
  var uv = vec2f(0.);
  var norm = 0.;
  for (var tap = -5; tap <= 5; tap++) {
    let w = exp(-.5*f32(tap*tap)/(1.15*1.15));
    uv += w*splitHere(auxTex,p+vec2i(0,tap)).xy;
    norm += w;
  }
  textureStore(dstTex,p,vec4f(m2Project(mix(field.xy,uv/norm,amount),field.w),0.,field.w));
}

@compute @workgroup_size(8, 8)
fn splitMottleCNSigmaMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let sigma = splitRead(sumTex,p+vec2i(ap.model.xy)/4,vec2i(ap.model.zw)).z;
  textureStore(dstTex,p,vec4f(textureLoad(srcTex,p,0).xyz,sigma));
}

fn m2Reflect(p: vec2i) -> vec2i {
  let dims = scratchSize();
  return vec2i(cleanReflect(p.x,dims.x),cleanReflect(p.y,dims.y));
}

fn m2NlmGuide(p: vec2i) -> vec3f {
  let guide = textureLoad(auxTex,p,0).xyz;
  if (ap.frame.w>.5) { return vec3f(textureLoad(srcTex,p,0).xy,guide.z); }
  return guide;
}

// Each 8x8 group shares the same reflected patch guide. The widest search
// reaches 2*4 + 1 cells (candidate offset plus patch shoulder), so the
// group loads at most a 26x26 block. Moment, weight and accumulation
// arithmetic stay unchanged.
override M2_NLM_SHARED: bool = false;
var<workgroup> m2PatchGuide: array<vec3f,676>;
fn m2NlmTap(at: vec2i, base: vec2i, stride: i32) -> vec3f {
  if (!M2_NLM_SHARED) { return m2NlmGuide(m2Reflect(at)); }
  let local = at-base;
  return m2PatchGuide[local.y*stride+local.x];
}

@compute @workgroup_size(8, 8)
fn splitMottleCNNlmMain(@builtin(global_invocation_id) id: vec3u,
                         @builtin(local_invocation_id) local: vec3u,
                         @builtin(local_invocation_index) index: u32) {
  let p = vec2i(id.xy);
  let r = i32(ap.frame.z);
  let reach = 2*r+1;
  let base = p-vec2i(local.xy)-reach;
  let stride = 8+2*reach;
  if (M2_NLM_SHARED) {
    for (var i = i32(index); i < stride*stride; i += 64) {
      m2PatchGuide[i] = m2NlmGuide(m2Reflect(base+vec2i(i%stride,i/stride)));
    }
    workgroupBarrier();
  }
  if (!inScratch(id)) { return; }
  let eighth = ap.frame.w>.5;
  var reference: array<vec3f,9>;
  var inverse: array<vec3f,9>;
  for (var k = 0; k < 9; k++) {
    let at = clampLocal(p+vec2i(k%3-1,k/3-1));
    let centre = m2NlmGuide(at);
    let v = textureLoad(srcTex,at,0).w;
    let sigma = select(v,sqrt(max(v,1e-20)),eighth);
    let sy = 2.2*sigma+.22*max(centre.z,0.);
    let sc = ap.strength.x*sigma+.34*max(centre.z-2.*sigma,0.);
    let scales = vec3f(sc,sc,sy);
    reference[k] = centre;
    inverse[k] = 1./max(scales*scales,vec3f(1e-14));
  }
  let own = textureLoad(srcTex,p,0);
  var total = own.xy;
  var norm = 1.;
  for (var y = -r; y <= r; y++) {
    for (var x = -r; x <= r; x++) {
      if (x==0 && y==0) { continue; }
      let shift = 2*vec2i(x,y);
      var distance = 0.;
      for (var k = 0; k < 9; k++) {
        let at = clampLocal(p+vec2i(k%3-1,k/3-1));
        let d = m2NlmTap(at+shift,base,stride)-reference[k];
        distance += dot(d*d,inverse[k]);
      }
      let t = max(1.-distance/18.,0.);
      if (t>0.) {
        total += textureLoad(srcTex,m2Reflect(p+shift),0).xy*t*t;
        norm += t*t;
      }
    }
  }
  textureStore(dstTex,p,vec4f(total/norm,own.z,select(own.w*own.w,own.w,eighth)));
}

// Build a separate surround estimate. Saturated, coherent cells mark the
// reach of the cleanup but get no vote in the background colour.
@compute @workgroup_size(8, 8)
fn splitMottleCNMarkMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = 2*vec2i(id.xy);
  let dims = splitCoarseSize();
  var field = vec4f(0.);
  for (var y = 0; y <= 1; y++) {
    for (var x = 0; x <= 1; x++) {
      let at = p+vec2i(x,y);
      let guide = splitRead(srcTex,at,dims).xyz;
      let sigma = max(splitRead(auxTex,at,dims).w,1e-10);
      let chroma = length(guide.xy);
      let snr = chroma/sigma;
      let light = guide.z/sigma;
      let saturation = chroma/max(guide.z,.7*sigma);
      let seed = smoothstep(.95,1.6,snr)*smoothstep(.40,.70,saturation)*smoothstep(.85,1.5,light);
      let weight = (1.-smoothstep(.11,.31,chroma/max(guide.z,1.5*sigma)))
        *(1.-smoothstep(.35,.78,snr));
      field += vec4f(weight*guide.xy,weight,seed);
    }
  }
  textureStore(dstTex,vec2i(id.xy),.25*field);
}

@compute @workgroup_size(8, 8)
fn splitMottleCNBackgroundMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let surround = textureLoad(auxTex,p,0);
  textureStore(dstTex,p,vec4f(textureLoad(srcTex,p,0).xy,surround.xy/max(surround.z,.02)));
}

@compute @workgroup_size(8, 8)
fn splitMottleCNEdgeMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  if (ap.frame.z<.5) {
    var low = vec2f(1e30);
    var high = vec2f(-1e30);
    var peak = -1e30;
    var light = 0.;
    for (var y = -2; y <= 2; y++) {
      for (var x = -2; x <= 2; x++) {
        let at = p+vec2i(x,y);
        let luminance = splitHere(auxTex,at).z;
        peak = max(peak,luminance);
        light += luminance;
        if (abs(x)<=1 && abs(y)<=1) {
          let uv = splitHere(srcTex,at).xy;
          low = min(low,uv);
          high = max(high,uv);
        }
      }
    }
    textureStore(dstTex,p,vec4f(length(high-low),peak,light/25.,0.));
  } else {
    var edge = 0.;
    for (var y = -3; y <= 3; y++) {
      for (var x = -3; x <= 3; x++) { edge = max(edge,splitHere(srcTex,p+vec2i(x,y)).x); }
    }
    // A saturated patch alone cannot establish a neutral surround.
    // Fade the repair out when too few neutral samples support the estimate.
    let field = splitSample(auxTex,p,splitCoarseSize(),2.);
    let mark = min(field.w,.014) * smoothstep(.02,.10,field.z);
    textureStore(dstTex,p,vec4f(edge,textureLoad(srcTex,p,0).yz,mark));
  }
}

@compute @workgroup_size(8, 8)
fn splitMottleCNGuideMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let dim = textureLoad(srcTex,p,0).xy;
  textureStore(dstTex,p,vec4f(dim,splitSample(auxTex,p,splitCoarseSize(),2.).xy));
}

fn m2CNShadow(p: vec2i, dims: vec2i, stock: vec3f, sig: f32,
              fine: vec3f, edge: vec3f, bg: vec2f) -> vec2f {
  let local = textureLoad(auxTex,p,0).xy;
  let sy = max(.9*sig+.10*max(stock.z,0.),1e-7);
  let sc = max(.35*sig+.08*length(local),1e-7);
  let pos = (vec2f(p)+.5)/4.-.5;
  let t = fract(pos);
  var targetUv = vec2f(0.);
  var norm = 0.;
  for (var y = 0; y <= 1; y++) {
    for (var x = 0; x <= 1; x++) {
      let at = vec2i(floor(pos))+vec2i(x,y);
      let q = splitRead(aux2Tex,at,dims);
      let d = vec3f((local-q.xy)/sc,(stock.z-q.z)/sy);
      let barrier = 1.+dot(d,d);
      let w = select(1.-t.x,t.x,x==1)*select(1.-t.y,t.y,y==1)/(barrier*barrier);
      targetUv += splitRead(waveQuarter,at,dims).zw*w;
      norm += w;
    }
  }
  targetUv /= max(norm,1e-12);
  let dim = splitSample(waveQuarter,p,dims,4.).xy;
  let dimHue = dim/max(length(dim),1e-9);
  let dimTrust = smoothstep(.36,.62,length(dim)/sig)
    *smoothstep(.28,.48,dot(dim-bg,dimHue)/max(length(dim),sig));
  var delta = targetUv-stock.xy+dimTrust*dot(dim-targetUv,dimHue)*dimHue;
  let direction = local/max(length(local),1e-9);
  let support = max(dot(dim-bg,direction),0.)/sig;
  let ink = smoothstep(1.1,2.,max(dot(direction,fine.xy),0.)/sig)
    *smoothstep(.12,.30,dot(fine.xy-bg,direction)/max(length(fine.xy),sig))
    *smoothstep(.125,.25,support);
  delta -= ink*dot(delta,direction)*direction;
  let stroke = smoothstep(2.4,4.5,length(local-bg)/sig)*smoothstep(.175,.35,support);
  // The dim guard can preserve isolated blue read noise as a real object.
  // Require low light and excess blue unsupported by the broader tint.
  // Do not borrow that tint from across an edge unless the local match
  // corroborates it.
  let isolatedBlue = smoothstep(.10,.30,(bg.x-dim.x)/sig)
    *(1.-smoothstep(.15,.42,-bg.x/sig))*(1.-smoothstep(.8,2.8,edge.z/sig))
    *(1.-smoothstep(.5,1.5,length(bg-targetUv)/sig));
  let matched = mix(stock.xy+.98*(1.-stroke)*delta,bg,isolatedBlue);
  // Patch matching can inherit a broad magenta bias at the read-noise floor.
  // Require the green-opponent direction to dominate red vs blue in the wide
  // guide. A dim but coherent red mark must not lose its hue with the cast.
  let magentaBias = smoothstep(.045,.13,(bg.y-1.25*abs(bg.x))/sig);
  let weakTint = .9*(1.-smoothstep(.70,1.2,edge.z/sig))
    *(1.-smoothstep(.45,.92,length(fine.xy)/sig))*magentaBias;
  return (1.-weakTint)*matched;
}

@compute @workgroup_size(8, 8)
fn splitMottleCNDeltaMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy>=vec2u(ap.tile.zw))) { return; }
  let p = splitShifted(id);
  let dims = splitCoarseSize();
  let sig = max(splitSample(aux2Tex,p,dims,4.).w,1e-10);
  let fine = splitSample(aux3Tex,p,dims,4.).xyz;
  let edge = splitSample(sumTex,p,dims,4.);
  let light = fine.z/sig;
  let amount = (1.-smoothstep(8.5,15.,light))
    *(1.-smoothstep(9.,16.,edge.y/sig))*(1.-smoothstep(2.5,5.,edge.x/sig));
  let surround = smoothstep(.0005,.014,edge.w)*(1.-smoothstep(10.,16.,light));
  let at = vec2i(id.xy);
  if (amount<=0. && surround<=0.) { textureStore(dstTex,at,vec4f(0.)); return; }
  let stock = textureLoad(srcTex,p,0).xyz;
  let background = splitSample(waveQuarterGuide,p,(dims+1)/2,8.);
  var end = stock.xy;
  if (amount>0.) {
    end = mix(stock.xy,m2CNShadow(p,dims,stock,sig,fine,edge.xyz,background.xy),amount);
  }
  if (surround>0.) {
    // Only the resolved stroke gets to keep the ink. The edge-dilation
    // mask is useful for the whole-shadow pass, not for its neutral ring.
    let chroma = length(fine.xy);
    let snr = chroma/sig;
    let saturation = chroma/max(fine.z,.7*sig);
    let keepBright = smoothstep(.32,.64,saturation)*smoothstep(1.25,3.5,snr);
    let keepDim = smoothstep(.46,1.12,snr)*smoothstep(.34,.60,saturation)*smoothstep(.77,1.5,light);
    let dark = 1.-smoothstep(1.3,3.,light);
    let neutral = (1.-.9*dark)*background.zw;
    let ink = mix(end,stock.xy,dark);
    let repair = mix(neutral,ink,max(keepBright,keepDim));
    // Warm material can seed the lettering mask as scattered saturated
    // cells. A wide red-over-blue signal with green support is a diffuse
    // yellow tint, not a red/magenta spill. Keep the patch match only
    // where the diffuse material also clears the shadow noise floor.
    let warmMaterial = smoothstep(.18,.42,background.x/sig)
      *smoothstep(-.06,.025,-background.y/sig)*smoothstep(1.45,1.65,light);
    // A wide sample beside a bright red mark can be dominated by its
    // light. Preserve the resolved warm rim rather than pulling it
    // either toward that light or toward the neutral surround.
    let warmRim = smoothstep(4.,8.,background.x/sig)
      *smoothstep(1.2,1.75,fine.x/sig)*smoothstep(2.7,4.,light)
      *smoothstep(0.,.2,1.-max(fine.y,0.)/max(fine.x,1e-12));
    end = mix(end,repair,surround*(1.-max(warmMaterial,warmRim)));
    end = mix(end,stock.xy,surround*warmRim);
  }
  // At the read-noise floor both patch scales can agree on a red blob.
  // Remove the supported red component, not the luminance or other hues.
  // The separate lettering estimate still owns the surrounding gaps.
  let red = vec2f(.5,.8660254);
  let floorAmount = 1.-smoothstep(.75,1.2,light);
  let wide = background.xy/sig;
  // The dim red ring has stable red-over-blue support across the wide
  // guide. Its colour is not a predominantly green-opponent read cast.
  let dimRed = smoothstep(.13,.22,wide.x)*smoothstep(.015,.07,wide.y)
    *smoothstep(0.,.1,wide.x-.65*wide.y)*(1.-smoothstep(.015,.10,surround));
  let readFloor = .74*floorAmount*(1.-dimRed)*smoothstep(-.055,.1,dot(fine.xy,red)/sig);
  end -= red*(readFloor*max(dot(end,red),0.));
  end = mix(end,stock.xy,.45*floorAmount*dimRed);
  textureStore(dstTex,at,vec4f(end-stock.xy,1.,0.));
}

`;

  const CLEAN_GRAIN_RESIZE_SHADER_SOURCE = PREPARED_GRAIN_FIELDS + ADAPTIVE_COLOUR_CONSTANTS_WGSL
    + ADAPTIVE_COLOUR_TRANSFORMS_WGSL + CLEAN_GRAIN_BOUND_WGSL + `
struct Resize {
  sizes: vec4f,
  strip: vec4f,
  block: vec4f,
  source: vec4f,
};
@group(0) @binding(0) var<uniform> resize: Resize;
@group(0) @binding(1) var pixels: texture_2d<f32>;
@group(0) @binding(2) var low: texture_2d<f32>;
@group(0) @binding(3) var high: texture_2d<f32>;
@group(0) @binding(4) var sampled: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var minValues: texture_storage_2d<rgba32float, write>;
@group(0) @binding(6) var maxValues: texture_storage_2d<rgba32float, write>;

@group(0) @binding(7) var resizedFields: texture_storage_2d<rgba32uint, write>;
@group(0) @binding(8) var nativeFields: texture_2d<u32>;
@group(0) @binding(9) var baseStripOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(10) var baseStrip: texture_2d<f32>;
@group(0) @binding(11) var stockStrip: texture_2d<f32>;

fn sinc(x: f32) -> f32 {
  if (abs(x) < 1e-5) { return 1.0; }
  let angle = x * 3.141592653589793;
  return sin(angle) / angle;
}
fn lanczos(x: f32) -> f32 {
  return select(sinc(x) * sinc(x / 3.0), 0.0, abs(x) >= 3.0);
}
fn support(center: f32, ratio: f32, extent: f32) -> vec2i {
  return vec2i(clamp(vec2f(center - 3.0 * ratio + 0.5, center + 3.0 * ratio + 0.5), vec2f(0.0), vec2f(extent)));
}
fn rangeWindow(center: f32, extent: f32) -> vec2i {
  let block = resize.block.x;
  let anchor = floor(center / block) * block;
  return vec2i(clamp(vec2f(anchor - block, anchor + 2.0 * block), vec2f(0.0), vec2f(extent)));
}

@compute @workgroup_size(8, 8)
fn denoiseGrainResizeHorizontal(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(resize.block.w) || id.y >= u32(resize.strip.y)) { return; }
  let row = i32(id.y);
  let ratio = resize.sizes.x / resize.sizes.z;
  let center = (resize.block.z + f32(id.x) + 0.5) * ratio;
  let taps = support(center, max(1.0, ratio), resize.sizes.x);
  let bounds = rangeWindow(center, resize.sizes.x);
  var sum = vec4f(0.0);
  var weightSum = 0.0;
  var minimum = vec4f(65504.0);
  var maximum = vec4f(-65504.0);
  for (var col = min(taps.x, bounds.x); col < max(taps.y, bounds.y); col++) {
    let fields = textureLoad(nativeFields, vec2i(col - i32(resize.source.x), row), 0);
    let by = unpack2x16float(fields.y);
    var value: vec4f;
    if (resize.source.w > .5) {
      let layers = unpackGrainLayers(fields);
      value = select(layers.source,select(layers.bands,layers.colour,resize.block.y > 1.5),resize.block.y > .5);
    } else if (resize.block.y > 1.5) {
      var stock = unpack2x16float(fields.z);
      if (fields.w != 0u) {
        let base = vec3f(unpack2x16float(fields.x),by.x);
        let raw = unpack2x16float(fields.w);
        // The reduced cap must follow the same bounded endpoint strip as
        // stock Fit. Resizing raw corrections before bounding changes it.
        let bounded = raw * min(1.,cleanGrainBoundScale(base,cleanGrainRgbDelta(raw)));
        stock = vec2f(quantizeToF16(bounded.x),quantizeToF16(bounded.y));
      }
      value = vec4f(stock,0.,0.);
    } else {
      value = select(vec4f(unpack2x16float(fields.x),by.x,0.),
        vec4f(unpack2x16float(fields.z),by.y,0.), resize.block.y > 0.5);
    }
    if (col >= taps.x && col < taps.y) {
      let weight = lanczos((f32(col) + 0.5 - center) / max(1.0, ratio));
      sum += value * weight;
      weightSum += weight;
    }
    if (col >= bounds.x && col < bounds.y) {
      minimum = min(minimum, value);
      maximum = max(maximum, value);
    }
  }
  let dst = vec2i(id.xy);
  textureStore(sampled, dst, sum / weightSum);
  textureStore(minValues, dst, minimum);
  textureStore(maxValues, dst, maximum);
}

fn resizeVertical(destination: vec2i) -> vec4f {
  let ratio = resize.sizes.y / resize.sizes.w;
  let center = (f32(destination.y) + 0.5) * ratio;
  let taps = support(center, max(1.0, ratio), resize.sizes.y);
  let bounds = rangeWindow(center, resize.sizes.y);
  var sum = vec4f(0.0);
  var weightSum = 0.0;
  var minimum = vec4f(65504.0);
  var maximum = vec4f(-65504.0);
  for (var row = min(taps.x, bounds.x); row < max(taps.y, bounds.y); row++) {
    let sourcePoint = vec2i(destination.x, row - i32(resize.strip.x));
    if (row >= taps.x && row < taps.y) {
      let weight = lanczos((f32(row) + 0.5 - center) / max(1.0, ratio));
      sum += textureLoad(pixels, sourcePoint, 0) * weight;
      weightSum += weight;
    }
    if (row >= bounds.x && row < bounds.y) {
      minimum = min(minimum, textureLoad(low, sourcePoint, 0));
      maximum = max(maximum, textureLoad(high, sourcePoint, 0));
    }
  }
  return clamp(sum / weightSum, minimum, maximum);
}

@compute @workgroup_size(8, 8)
fn denoiseGrainResizeVertical(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(resize.block.w) || id.y >= u32(resize.strip.w)) { return; }
  let destination = vec2i(i32(id.x), i32(resize.strip.z) + i32(id.y));
  let value = resizeVertical(destination);
  // The taps are always in frame coordinates, even for a bounded output.
  let outputPoint = destination + vec2i(i32(resize.block.z), 0) - vec2i(resize.source.yz);
  if (resize.source.w > .5) {
    let first = vec2i(id.xy * vec2u(1,2));
    textureStore(resizedFields,outputPoint,packGrainLayers(GrainLayers(
      textureLoad(baseStrip,first,0),textureLoad(baseStrip,first+vec2i(0,1),0),value)));
    return;
  }
  let base = textureLoad(baseStrip, vec2i(id.xy), 0).rgb;
  var stock = 0u;
  if (resize.block.y > 0.5) {
    let word = pack2x16float(textureLoad(stockStrip,vec2i(id.xy),0).xy);
    stock = select(word,word | 0x80000000u,word <= 2u);
  }
  textureStore(resizedFields, outputPoint, vec4u(pack2x16float(base.rg),
    pack2x16float(vec2f(base.b,value.z)),pack2x16float(value.xy),stock));
}

@compute @workgroup_size(8, 8)
fn denoiseGrainResizeBase(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(resize.block.w) || id.y >= u32(resize.strip.w)) { return; }
  let destination = vec2i(i32(id.x), i32(resize.strip.z) + i32(id.y));
  var row = i32(id.y);
  if (resize.source.w > .5) { row = row*2 + i32(resize.block.y); }
  textureStore(baseStripOut, vec2i(i32(id.x),row), resizeVertical(destination));
}
`;

  const SHADER_SOURCE = String.raw`
    @group(0) @binding(0) var sourceTexture: texture_2d<f32>;
    @group(0) @binding(1) var<storage, read> p: array<f32>;
    @group(0) @binding(2) var<storage, read> curveLuts: array<f32>;
    @group(0) @binding(3) var spatialTexture: texture_2d<f32>;
    @group(0) @binding(4) var spatialSampler: sampler;
    @group(0) @binding(5) var overlayMaskTexture: texture_2d<f32>;
    @group(0) @binding(6) var<storage, read> filmStock: array<f32>;
    // Global Feather, a Local Hue mask, or packed Detail log according to the pass.
    @group(0) @binding(7) var hslSelection: texture_2d_array<f32>;
    @group(0) @binding(8) var filmDetailOutput: texture_storage_2d<rgba16float, write>;
    @group(0) @binding(9) var<storage, read_write> grainAtlas: array<u32>;
    struct GrainAtlasRegion {
      origin: vec2i,
      size: vec2i,
      writeOrigin: vec2i,
      writeSize: vec2i,
      mode: u32,
    }
    @group(0) @binding(10) var<uniform> grainAtlasRegion: GrainAtlasRegion;

    struct VertexOut { @builtin(position) position: vec4f }

    @vertex fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOut {
      var positions = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
      var output: VertexOut;
      output.position = vec4f(positions[index], 0.0, 1.0);
      return output;
    }

    fn lumaAces(rgb: vec3f) -> f32 { return dot(rgb, vec3f(${ACESCG_LUMA.join(", ")})); }
    fn lumaSrgb(rgb: vec3f) -> f32 { return dot(rgb, vec3f(${SRGB_LUMA.join(", ")})); }
    fn smoothRange(a: f32, b: f32, v: f32) -> f32 {
      let t = clamp((v - a) / max(b - a, 0.000001), 0.0, 1.0);
      return t * t * (3.0 - 2.0 * t);
    }
    fn curveValueOffset(channel: u32, value: f32, offset: u32) -> f32 {
      let base = offset + channel * 1024u;
      if (value < 0.0) {
        let slope = (curveLuts[base + 1u] - curveLuts[base]) * 1023.0;
        return curveLuts[base] + value * slope;
      }
      if (value > 1.0) {
        let slope = (curveLuts[base + 1023u] - curveLuts[base + 1022u]) * 1023.0;
        return curveLuts[base + 1023u] + (value - 1.0) * slope;
      }
      let location = clamp(value, 0.0, 1.0) * 1023.0;
      let lower = u32(floor(location));
      let upper = min(lower + 1u, 1023u);
      let amount = fract(location);
      return mix(curveLuts[base + lower], curveLuts[base + upper], amount);
    }
    fn filmHdrEncodeLuma(value: f32) -> f32 {
      if (value < 0.0) { return value / 0.36; }
      if (value <= 0.18) { return 0.5 * pow(value / 0.18, 1.0 / log(100.0)); }
      return 0.5 + 0.5 * log2(value / 0.18) / log2(100.0);
    }
    fn filmHdrDecodeLuma(value: f32) -> f32 {
      if (value < 0.0) { return value * 0.36; }
      if (value <= 0.5) { return 0.18 * pow(2.0 * value, log(100.0)); }
      return 0.18 * exp2((value - 0.5) * 2.0 * log2(100.0));
    }
    const CURVE_C: f32 = 0.004;
    const CURVE_LOG_SPAN: f32 = log2(901.0);
    const CURVE_TOE: f32 = CURVE_C * CURVE_LOG_SPAN * log(2.0);
    const CURVE_SDR_SCALE: f32 = (100.0 / 203.0) / 0.18;

    fn curveEncodeChannel(value: f32) -> f32 {
      if (value < 0.0) { return value / CURVE_TOE; }
      return log2(1.0 + value / CURVE_C) / CURVE_LOG_SPAN;
    }
    fn curveDecodeChannel(value: f32) -> f32 {
      if (value < 0.0) { return value * CURVE_TOE; }
      return CURVE_C * (exp2(value * CURVE_LOG_SPAN) - 1.0);
    }
    // Match color.py's CAT02 matrix here without changing other shader stages.
    fn curveSrgbToAcescg(rgb: vec3f) -> vec3f {
      return vec3f(
        0.6131178129 * rgb.r + 0.3411819959 * rgb.g + 0.0457873443 * rgb.b,
        0.0699340823 * rgb.r + 0.9181030375 * rgb.g + 0.0119327755 * rgb.b,
        0.0204629926 * rgb.r + 0.1067686634 * rgb.g + 0.8727159106 * rgb.b
      );
    }
    fn applyCurves(input: vec3f, hdr: bool) -> vec3f {
      return applyCurvesOffset(input, hdr, u32(p[${GPU_PARAMS.CURVES_ENABLED}]), 0u);
    }
    fn applyCurvesOffset(input: vec3f, hdr: bool, channels: u32, offset: u32) -> vec3f {
      if (channels == 0u) { return input; }
      var rgb = input;
      if (!hdr) { rgb = curveSrgbToAcescg(rgb) / CURVE_SDR_SCALE; }
      if ((channels & 1u) != 0u) {
        let sourceLuma = lumaAces(rgb);
        let mapped = curveDecodeChannel(curveValueOffset(0u, curveEncodeChannel(sourceLuma), offset));
        if (sourceLuma > 0.00001) {
          let black = max(0.0, min(curveDecodeChannel(curveLuts[offset]), mapped));
          rgb = vec3f(black) + rgb * ((mapped - black) / sourceLuma);
        } else {
          rgb += vec3f(mapped - sourceLuma);
        }
      }
      for (var channel = 0u; channel < 3u; channel++) {
        if ((channels & (2u << channel)) != 0u) {
          let encoded = curveEncodeChannel(rgb[channel]);
          rgb[channel] = curveDecodeChannel(curveValueOffset(channel + 1u, encoded, offset));
        }
      }
      if (!hdr) { return acescgToSrgb(rgb) * CURVE_SDR_SCALE; }
      return rgb;
    }
    fn acescgToSrgb(rgb: vec3f) -> vec3f {
      return vec3f(
        1.7048873310 * rgb.r - 0.6241572745 * rgb.g - 0.0808867739 * rgb.b,
       -0.1295209353 * rgb.r + 1.1383993260 * rgb.g - 0.0087792418 * rgb.b,
       -0.0241270599 * rgb.r - 0.1246206123 * rgb.g + 1.1488221099 * rgb.b
      );
    }
    fn srgbToAcescg(rgb: vec3f) -> vec3f {
      return vec3f(
        0.6130974024 * rgb.r + 0.3395231366 * rgb.g + 0.0473794610 * rgb.b,
        0.0701937225 * rgb.r + 0.9163538791 * rgb.g + 0.0134523985 * rgb.b,
        0.0206155922 * rgb.r + 0.1095697729 * rgb.g + 0.8698146349 * rgb.b
      );
    }
    fn acescgToP3(rgb: vec3f) -> vec3f {
      return vec3f(
        1.3793363837 * rgb.r - 0.3112868172 * rgb.g - 0.0680495665 * rgb.b,
       -0.0687964722 * rgb.r + 1.0799570656 * rgb.g - 0.0111605934 * rgb.b,
       -0.0022666792 * rgb.r - 0.0417050150 * rgb.g + 1.0439716942 * rgb.b
      );
    }
    fn acescgToBt2020(rgb: vec3f) -> vec3f {
      return vec3f(
        ${acescgToBt2020Wgsl}
      );
    }
    fn bt2020ToAcescg(rgb: vec3f) -> vec3f {
      return vec3f(
        0.9746957086 * rgb.r + 0.0216339017 * rgb.g + 0.0036703891 * rgb.b,
        0.0016784991 * rgb.r + 0.9977360501 * rgb.g + 0.0005854508 * rgb.b,
        0.0048862547 * rgb.r + 0.0211319326 * rgb.g + 0.9739818130 * rgb.b
      );
    }
    fn bt2020ToP3(rgb: vec3f) -> vec3f {
      return vec3f(
        1.3435782526 * rgb.r - 0.2821796705 * rgb.g - 0.0613985821 * rgb.b,
       -0.0652974528 * rgb.r + 1.0757879158 * rgb.g - 0.0104904631 * rgb.b,
        0.0028217873 * rgb.r - 0.0195984945 * rgb.g + 1.0167767073 * rgb.b
      );
    }
    const SDR_GAMUT_ALPHA: f32 = 5.0;
    const SDR_GAMUT_HIGHLIGHT_START: f32 = 0.85;
    const SDR_GAMUT_HIGHLIGHT_ALPHA: f32 = 0.05;
    const SDR_GAMUT_LOW_SAT_HIGHLIGHT_START: f32 = 0.70;
    const SDR_GAMUT_SATURATION_LOW: f32 = 0.08;
    const SDR_GAMUT_SATURATION_HIGH: f32 = 0.20;
    const GAMUT_CHROMA_EPS: f32 = 0.00001;
    const GAMUT_MATH_EPS: f32 = 0.000001;
    const GAMUT_RESIDUE_EPS: f32 = 0.00002;
    const GAMUT_NEUTRAL_RGB_EPS: f32 = 0.001;
    const SIGNED_CHANNEL_TOE: f32 = 0.001;

    struct GamutCusp {
      lightness: f32,
      chroma: f32,
    }
    fn gamutFinite(value: f32) -> bool {
      return value == value && abs(value) < 3.402823e+38;
    }
    fn gamutSignedCbrt(value: f32) -> f32 {
      return sign(value) * pow(abs(value), 1.0 / 3.0);
    }
    fn linearSrgbToOklab(input: vec3f) -> vec3f {
      let ell = 0.4122214708 * input.r + 0.5363325363 * input.g + 0.0514459929 * input.b;
      let em = 0.2119034982 * input.r + 0.6806995451 * input.g + 0.1073969566 * input.b;
      let ess = 0.0883024619 * input.r + 0.2817188376 * input.g + 0.6299787005 * input.b;
      let ellRoot = gamutSignedCbrt(ell);
      let emRoot = gamutSignedCbrt(em);
      let essRoot = gamutSignedCbrt(ess);
      return vec3f(
        0.2104542553 * ellRoot + 0.7936177850 * emRoot - 0.0040720468 * essRoot,
        1.9779984951 * ellRoot - 2.4285922050 * emRoot + 0.4505937099 * essRoot,
        0.0259040371 * ellRoot + 0.7827717662 * emRoot - 0.8086757660 * essRoot
      );
    }
    fn oklabToLinearSrgb(input: vec3f) -> vec3f {
      let ellRoot = input.x + 0.3963377774 * input.y + 0.2158037573 * input.z;
      let emRoot = input.x - 0.1055613458 * input.y - 0.0638541728 * input.z;
      let essRoot = input.x - 0.0894841775 * input.y - 1.2914855480 * input.z;
      let ell = ellRoot * ellRoot * ellRoot;
      let em = emRoot * emRoot * emRoot;
      let ess = essRoot * essRoot * essRoot;
      return vec3f(
        4.0767416621 * ell - 3.3077115913 * em + 0.2309699292 * ess,
       -1.2684380046 * ell + 2.6097574011 * em - 0.3413193965 * ess,
       -0.0041960863 * ell - 0.7034186147 * em + 1.7076147010 * ess
      );
    }
    fn gamutMaxSaturation(aa: f32, bb: f32) -> f32 {
      var k0: f32;
      var k1: f32;
      var k2: f32;
      var k3: f32;
      var k4: f32;
      var weights: vec3f;
      // Keep the blue vertex on the green-limited side at a float32 tie.
      let redBoundary = -1.88170328 * aa - 0.80936493 * bb;
      let blueVertex = bb < 0.0 && abs(redBoundary - 1.0) <= GAMUT_RESIDUE_EPS;
      if (redBoundary > 1.0 && !blueVertex) {
        k0 = 1.19086277; k1 = 1.76576728; k2 = 0.59662641; k3 = 0.75515197; k4 = 0.56771245;
        weights = vec3f(4.0767416621, -3.3077115913, 0.2309699292);
      } else if (1.81444104 * aa - 1.19445276 * bb > 1.0 || blueVertex) {
        k0 = 0.73956515; k1 = -0.45954404; k2 = 0.08285427; k3 = 0.12541070; k4 = 0.14503204;
        weights = vec3f(-1.2684380046, 2.6097574011, -0.3413193965);
      } else {
        k0 = 1.35733652; k1 = -0.00915799; k2 = -1.15130210; k3 = -0.50559606; k4 = 0.00692167;
        weights = vec3f(-0.0041960863, -0.7034186147, 1.7076147010);
      }
      var saturation = k0 + k1 * aa + k2 * bb + k3 * aa * aa + k4 * aa * bb;
      let k = vec3f(
        0.3963377774 * aa + 0.2158037573 * bb,
       -0.1055613458 * aa - 0.0638541728 * bb,
       -0.0894841775 * aa - 1.2914855480 * bb
      );
      for (var iteration = 0; iteration < 2; iteration++) {
        let roots = vec3f(1.0) + saturation * k;
        let cubed = roots * roots * roots;
        let first = 3.0 * k * roots * roots;
        let second = 6.0 * k * k * roots;
        let function = dot(weights, cubed);
        let derivative = dot(weights, first);
        let derivative2 = dot(weights, second);
        let denominator = derivative * derivative - 0.5 * function * derivative2;
        let candidate = saturation - function * derivative / select(1.0, denominator, abs(denominator) > GAMUT_MATH_EPS);
        if (abs(denominator) > GAMUT_MATH_EPS && gamutFinite(candidate) && candidate > GAMUT_MATH_EPS) {
          saturation = candidate;
        }
      }
      return saturation;
    }
    fn gamutCusp(aa: f32, bb: f32) -> GamutCusp {
      let saturation = gamutMaxSaturation(aa, bb);
      let atMaximum = oklabToLinearSrgb(vec3f(1.0, saturation * aa, saturation * bb));
      let maximum = max(max(atMaximum.r, atMaximum.g), max(atMaximum.b, GAMUT_MATH_EPS));
      let lightness = gamutSignedCbrt(1.0 / maximum);
      return GamutCusp(lightness, lightness * saturation);
    }
    fn gamutHalleyDelta(function: f32, derivative: f32, second: f32) -> f32 {
      let denominator = derivative * derivative - 0.5 * function * second;
      if (abs(denominator) <= GAMUT_MATH_EPS) { return 1e20; }
      let reciprocal = derivative / denominator;
      let delta = -function * reciprocal;
      if (!gamutFinite(reciprocal) || !gamutFinite(delta) || reciprocal < 0.0) { return 1e20; }
      return delta;
    }
    fn gamutIntersection(aa: f32, bb: f32, lightness: f32, chroma: f32, focus: f32, cusp: GamutCusp) -> f32 {
      let lower = (lightness - focus) * cusp.chroma - (cusp.lightness - focus) * chroma <= 0.0;
      var parameter: f32;
      if (lower) {
        let denominator = chroma * cusp.lightness + cusp.chroma * (focus - lightness);
        parameter = cusp.chroma * focus / select(1.0, denominator, abs(denominator) > GAMUT_MATH_EPS);
      } else {
        let denominator = chroma * (cusp.lightness - 1.0) + cusp.chroma * (focus - lightness);
        parameter = cusp.chroma * (focus - 1.0) / select(1.0, denominator, abs(denominator) > GAMUT_MATH_EPS);
      }
      parameter = clamp(parameter, 0.0, 1.0);
      let deltaLightness = lightness - focus;
      let k = vec3f(
        0.3963377774 * aa + 0.2158037573 * bb,
       -0.1055613458 * aa - 0.0638541728 * bb,
       -0.0894841775 * aa - 1.2914855480 * bb
      );
      let rootsDelta = vec3f(deltaLightness) + chroma * k;
      if (!lower) {
        for (var iteration = 0; iteration < 2; iteration++) {
          let currentLightness = focus * (1.0 - parameter) + parameter * lightness;
          let currentChroma = parameter * chroma;
          let roots = vec3f(currentLightness) + currentChroma * k;
          let cubed = roots * roots * roots;
          let first = 3.0 * rootsDelta * roots * roots;
          let second = 6.0 * rootsDelta * rootsDelta * roots;
          let rgb = vec3f(
            4.0767416621 * cubed.x - 3.3077115913 * cubed.y + 0.2309699292 * cubed.z - 1.0,
           -1.2684380046 * cubed.x + 2.6097574011 * cubed.y - 0.3413193965 * cubed.z - 1.0,
           -0.0041960863 * cubed.x - 0.7034186147 * cubed.y + 1.7076147010 * cubed.z - 1.0
          );
          let rgbFirst = vec3f(
            4.0767416621 * first.x - 3.3077115913 * first.y + 0.2309699292 * first.z,
           -1.2684380046 * first.x + 2.6097574011 * first.y - 0.3413193965 * first.z,
           -0.0041960863 * first.x - 0.7034186147 * first.y + 1.7076147010 * first.z
          );
          let rgbSecond = vec3f(
            4.0767416621 * second.x - 3.3077115913 * second.y + 0.2309699292 * second.z,
           -1.2684380046 * second.x + 2.6097574011 * second.y - 0.3413193965 * second.z,
           -0.0041960863 * second.x - 0.7034186147 * second.y + 1.7076147010 * second.z
          );
          let step = min(
            gamutHalleyDelta(rgb.r, rgbFirst.r, rgbSecond.r),
            min(gamutHalleyDelta(rgb.g, rgbFirst.g, rgbSecond.g), gamutHalleyDelta(rgb.b, rgbFirst.b, rgbSecond.b))
          );
          let candidate = parameter + step;
          if (gamutFinite(candidate) && candidate >= 0.0 && candidate <= 1.0) { parameter = candidate; }
        }
      }
      return parameter;
    }
    fn compressSrgbGamut(rgb: vec3f) -> vec3f {
      if (all(rgb >= vec3f(0.0)) && all(rgb <= vec3f(1.0))) { return rgb; }
      let floor = min(rgb.r, min(rgb.g, rgb.b));
      var input = rgb;
      if (floor < 0.0) {
        // Match the CPU toe before calculating hue, at every brightness.
        let positive = max(rgb, vec3f(0.0));
        let knee = min(-floor, SIGNED_CHANNEL_TOE);
        let t = min(positive, vec3f(knee)) / knee;
        input = positive * t * (2.0 - t);
      }
      if (all(input <= vec3f(1.0 + GAMUT_RESIDUE_EPS + GAMUT_MATH_EPS))) {
        return clamp(input, vec3f(0.0), vec3f(1.0));
      }
      if (max(input.r, max(input.g, input.b)) - min(input.r, min(input.g, input.b)) < GAMUT_NEUTRAL_RGB_EPS) {
        return clamp(input, vec3f(0.0), vec3f(1.0));
      }
      let lab = linearSrgbToOklab(input);
      let lightness = lab.x;
      let chroma = length(lab.yz);
      if (chroma < GAMUT_CHROMA_EPS) { return clamp(input, vec3f(0.0), vec3f(1.0)); }
      let direction = lab.yz / chroma;
      let cusp = gamutCusp(direction.x, direction.y);
      let delta = lightness - cusp.lightness;
      let k = max(2.0 * select(cusp.lightness, 1.0 - cusp.lightness, delta > 0.0), GAMUT_MATH_EPS);
      let perceptualSaturation = chroma / max(abs(lightness), GAMUT_MATH_EPS);
      let saturationT = clamp(
        (perceptualSaturation - SDR_GAMUT_SATURATION_LOW)
          / (SDR_GAMUT_SATURATION_HIGH - SDR_GAMUT_SATURATION_LOW),
        0.0,
        1.0
      );
      let saturationWeight = saturationT * saturationT * (3.0 - 2.0 * saturationT);
      let highlightStart = mix(
        SDR_GAMUT_LOW_SAT_HIGHLIGHT_START,
        SDR_GAMUT_HIGHLIGHT_START,
        saturationWeight
      );
      let highlightT = clamp(
        (lightness - highlightStart) / (1.0 - highlightStart),
        0.0,
        1.0
      );
      let highlightWeight = select(0.0, highlightT * highlightT * (3.0 - 2.0 * highlightT), delta > 0.0);
      let strength = mix(SDR_GAMUT_ALPHA, SDR_GAMUT_HIGHLIGHT_ALPHA, highlightWeight);
      let e1 = 0.5 * k + abs(delta) + strength * chroma / k;
      let adaptiveFocus = cusp.lightness + 0.5 * sign(delta) * (e1 - sqrt(max(e1 * e1 - 2.0 * k * abs(delta), 0.0)));
      let neutralAxisWeight = highlightWeight * (1.0 - saturationWeight);
      let focus = mix(adaptiveFocus, lightness, neutralAxisWeight);
      let parameter = gamutIntersection(direction.x, direction.y, lightness, chroma, focus, cusp);
      let clippedLightness = focus * (1.0 - parameter) + parameter * lightness;
      let clippedChroma = parameter * chroma;
      let mapped = oklabToLinearSrgb(vec3f(clippedLightness, clippedChroma * direction.x, clippedChroma * direction.y));
      return clamp(mapped, vec3f(0.0), vec3f(1.0));
    }
    @group(0) @binding(10) var<storage, read> gamutParityInputs: array<vec4f>;
    @group(0) @binding(11) var<storage, read_write> gamutParityOutputs: array<vec4f>;
    @compute @workgroup_size(64)
    fn gamutParityMain(@builtin(global_invocation_id) id: vec3u) {
      if (id.x >= arrayLength(&gamutParityInputs)) { return; }
      gamutParityOutputs[id.x] = vec4f(compressSrgbGamut(gamutParityInputs[id.x].rgb), 1.0);
    }
    fn whiteBalance(input: vec3f) -> vec3f {
      let offset = (p[${GPU_PARAMS.WHITE_BALANCE_KELVIN}] - 6500.0) / 6500.0;
      return input * vec3f(1.0 + offset * 0.15, 1.0 + p[${GPU_PARAMS.TINT}] * 0.08, 1.0 - offset * 0.15);
    }
    ${colorDesaturationWgsl("p", "colorDesaturation", "lumaAces")}
    fn hdrColor(input: vec3f) -> vec3f {
      let rgb = vec3f(
        p[${GPU_PARAMS.PRIMARIES_MATRIX_00}] * input.r + p[${GPU_PARAMS.PRIMARIES_MATRIX_01}] * input.g + p[${GPU_PARAMS.PRIMARIES_MATRIX_02}] * input.b,
        p[${GPU_PARAMS.PRIMARIES_MATRIX_10}] * input.r + p[${GPU_PARAMS.PRIMARIES_MATRIX_11}] * input.g + p[${GPU_PARAMS.PRIMARIES_MATRIX_12}] * input.b,
        p[${GPU_PARAMS.PRIMARIES_MATRIX_20}] * input.r + p[${GPU_PARAMS.PRIMARIES_MATRIX_21}] * input.g + p[${GPU_PARAMS.PRIMARIES_MATRIX_22}] * input.b
      );
      let y = lumaAces(rgb);
      let neutral = vec3f(y);
      let chroma = rgb - neutral;
      let maximum = max(rgb.r, max(rgb.g, rgb.b));
      let minimum = min(rgb.r, min(rgb.g, rgb.b));
      let denominator = max(max(abs(maximum), abs(minimum)), max(abs(y), 0.000001));
      let relativeChroma = clamp((maximum - minimum) / denominator, 0.0, 1.0);
      let vibranceWeight = pow(1.0 - relativeChroma, 2.0);
      let vibranceFactor = max(0.0, 1.0 + p[${GPU_PARAMS.VIBRANCE}] * vibranceWeight);
      let saturationFactor = max(0.0, 1.0 + p[${GPU_PARAMS.SATURATION}]);
      return colorDesaturation(neutral + chroma * vibranceFactor * saturationFactor);
    }
    fn toneZoneWeight(stops: f32, center: f32, width: f32) -> f32 {
      return 1.0 - smoothstep(0.0, max(width * 0.5, 0.001), abs(stops - center));
    }
    ${toneZonesWgsl(GPU_PARAMS, "toneZones")}
    fn hdrBase(input: vec3f) -> vec3f {
      return input * exp2(p[${GPU_PARAMS.EXPOSURE}]);
    }
    fn hdrContrast(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.CONTRAST}] == 0.0) { return input; }
      let y = max(lumaAces(input), 0.0);
      let pivot = max(p[${GPU_PARAMS.CONTRAST_PIVOT}], 0.000001);
      let stops = log2(max(y, 0.00000001) / pivot);
      let targetStops = stops * exp2(p[${GPU_PARAMS.CONTRAST}]);
      if (y <= 0.00000001) { return input; }
      return input * (pivot * exp2(clamp(targetStops, -32.0, 32.0)) / y);
    }
    fn gradingVector(hue: f32, hdr: bool) -> vec3f {
      let angle = radians(hue);
      var tint = vec3f(cos(angle), cos(angle - 2.0943951), cos(angle + 2.0943951));
      let neutral = select(lumaSrgb(tint), lumaAces(tint), hdr);
      tint -= vec3f(neutral);
      return tint / max(max(abs(tint.r), abs(tint.g)), max(abs(tint.b), 0.000001));
    }
    fn applyColorGrading(input: vec3f, hdr: bool) -> vec3f {
      if (p[${GPU_PARAMS.COLOR_GRADING_ENABLED}] < 0.5) { return input; }
      // Export treats neutral wheels as identity, including signed RAW
      // colours near black. Running the luminance normalization anyway would
      // erase a positive channel when the weighted luminance is nonpositive.
      if (p[${GPU_PARAMS.COLOR_GRADING_SHADOW_SATURATION}] == 0.0 && p[${GPU_PARAMS.COLOR_GRADING_SHADOW_LUMINANCE_EV}] == 0.0 && p[${GPU_PARAMS.COLOR_GRADING_MIDTONE_SATURATION}] == 0.0
        && p[${GPU_PARAMS.COLOR_GRADING_MIDTONE_LUMINANCE_EV}] == 0.0 && p[${GPU_PARAMS.COLOR_GRADING_HIGHLIGHT_SATURATION}] == 0.0 && p[${GPU_PARAMS.COLOR_GRADING_HIGHLIGHT_LUMINANCE_EV}] == 0.0) { return input; }
      let sourceY = max(select(lumaSrgb(input), lumaAces(input), hdr), 0.0);
      let signal = log2(max(sourceY, 0.0000001) / select(0.18 * (100.0 / 203.0), 0.18 * 0.18, hdr));
      let shadow = 1.0 - smoothRange(-1.0 + p[${GPU_PARAMS.COLOR_GRADING_BALANCE}] - p[${GPU_PARAMS.COLOR_GRADING_BLENDING}] * 0.5, -1.0 + p[${GPU_PARAMS.COLOR_GRADING_BALANCE}] + p[${GPU_PARAMS.COLOR_GRADING_BLENDING}] * 0.5, signal);
      let highlight = smoothRange(1.0 + p[${GPU_PARAMS.COLOR_GRADING_BALANCE}] - p[${GPU_PARAMS.COLOR_GRADING_BLENDING}] * 0.5, 1.0 + p[${GPU_PARAMS.COLOR_GRADING_BALANCE}] + p[${GPU_PARAMS.COLOR_GRADING_BLENDING}] * 0.5, signal);
      let midtone = max(0.0, 1.0 - shadow - highlight);
      let total = max(shadow + midtone + highlight, 0.000001);
      let masks = vec3f(shadow, midtone, highlight) / total;
      var tint = vec3f(0.0);
      var luminanceEv = 0.0;
      var affected = false;
      for (var index: u32 = 0u; index < 3u; index = index + 1u) {
        let offset = ${GPU_PARAMS.COLOR_GRADING_SHADOW_HUE} + index * 3;
        affected = affected || (masks[index] > 0.0 && (p[offset + 1] != 0.0 || p[offset + 2] != 0.0));
        tint += gradingVector(p[offset], hdr) * p[offset + 1] * masks[index];
        luminanceEv += p[offset + 2] * masks[index];
      }
      if (!affected) { return input; }
      var result = input + tint * sourceY;
      let tintedY = max(select(lumaSrgb(result), lumaAces(result), hdr), 0.0000001);
      if (sourceY > 0.0000001) { result *= sourceY / tintedY; }
      return result * exp2(luminanceEv);
    }
    fn hdrSoftCeiling(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.HIGHLIGHT_MODE}] != 2.0 || p[${GPU_PARAMS.HIGHLIGHT_SOFTNESS}] <= 0.0) { return input; }
      let y = max(lumaAces(input), 0.0);
      let start = max(p[${GPU_PARAMS.HIGHLIGHT_START}], 0.000001);
      if (y <= start) { return input; }
      let targetLevel = max(p[${GPU_PARAMS.HIGHLIGHT_TARGET}], start + 0.0018);
      let span = targetLevel - start;
      let normalized = (y - start) / span;
      let softness = clamp(p[${GPU_PARAMS.HIGHLIGHT_SOFTNESS}] / 100.0, 0.0, 1.0);
      let exponent = exp2(5.0 * (1.0 - softness));
      var compressed: f32;
      if (normalized <= 1.0) {
        compressed = normalized / pow(1.0 + pow(normalized, exponent), 1.0 / exponent);
      } else {
        compressed = 1.0 / pow(1.0 + pow(1.0 / normalized, exponent), 1.0 / exponent);
      }
      if (compressed > 0.99999) { compressed = 1.0; }
      let activationPosition = clamp(p[${GPU_PARAMS.HIGHLIGHT_SOFTNESS}] / 10.0, 0.0, 1.0);
      let activation = activationPosition * activationPosition * (3.0 - 2.0 * activationPosition);
      var targetValue: f32;
      if (activation >= 1.0) {
        targetValue = start + span * compressed;
      } else {
        targetValue = start + mix(y - start, span * compressed, activation);
      }
      return input * (targetValue / max(y, 0.00000001));
    }
    fn peakFitChannel(
      channel: f32,
      effectiveStart: f32,
      effectiveStartStop: f32,
      peakStop: f32,
      curveBias: f32,
      stopSpan: f32,
      m0: f32,
      m1: f32
    ) -> f32 {
      if (channel <= effectiveStart) { return channel; }
      let u = clamp((log2(channel) - effectiveStartStop) / max(peakStop - effectiveStartStop, 0.000001), 0.0, 1.0);
      let w = clamp(u + curveBias * u * (1.0 - u), 0.0, 1.0);
      let mapped = w * (1.0 - w) * (1.0 - w) * m0 + w * w * (3.0 - 2.0 * w) + w * w * (w - 1.0) * m1;
      return exp2(effectiveStartStop + stopSpan * mapped);
    }
    // AgX-style Attenuate (prototype): mirrors _agx_attenuate in adjustments.py.
    // Mix toward luminance, re-gain so the brightest channel is unchanged,
    // shoulder each channel, then restore the mix only where little was
    // compressed. Uncompressed pixels return exactly as they came in.
    fn agxAttenuate(
      working: vec3f,
      weights: vec3f,
      inset: f32,
      effectiveStart: f32,
      effectiveStartStop: f32,
      peakStop: f32,
      curveBias: f32,
      stopSpan: f32,
      m0: f32,
      m1: f32,
      compressionSpanStops: f32
    ) -> vec3f {
      let s = clamp(inset, 0.0, 0.9);
      let mixedRaw = working * (1.0 - s) + vec3f(s * dot(working, weights));
      let workingPeak = max(max(working.r, working.g), working.b);
      var gain = 1.0;
      if (workingPeak > 0.0) { gain = workingPeak / max(max(max(mixedRaw.r, mixedRaw.g), mixedRaw.b), 1e-12); }
      let mixed = mixedRaw * gain;
      var mapped = vec3f(
        peakFitChannel(mixed.r, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1),
        peakFitChannel(mixed.g, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1),
        peakFitChannel(mixed.b, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1)
      );
      let mixedPeak = max(max(max(mixed.r, mixed.g), mixed.b), 1e-12);
      let mappedPeak = max(max(max(mapped.r, mapped.g), mapped.b), 1e-12);
      let compression = log2(mixedPeak / mappedPeak);
      let restore = 1.0 - smoothstep(0.0, max(compressionSpanStops, 1e-6), compression);
      if (s > 0.0) {
        let outset = (mapped - vec3f(s * dot(mapped, weights))) / ((1.0 - s) * gain);
        mapped = mapped + restore * (outset - mapped);
      }
      return mapped;
    }
    // Mirrors _concave_shoulder: Detail picks an end slope that keeps the
    // per-channel shoulder concave, so hue never turns back near the peak.
    fn concaveEndSlope(m0: f32, detail: f32) -> f32 {
      let low = max(0.0, 3.0 - 2.0 * m0);
      let high = max(low, 0.9 * (3.0 - m0) / 2.0);
      return low + clamp(detail, 0.0, 1.0) * (high - low);
    }
    fn hdrPeakFitBlend(input: vec3f, mapped: vec3f, activation: f32) -> vec3f {
      if (max(max(abs(input.r),abs(input.g)),abs(input.b)) > 32752.0
          && p[${GPU_PARAMS.FILM_STOCK_SLOT}] > 0.5) {
        let base=(u32(p[${GPU_PARAMS.FILM_STOCK_SLOT}]+0.5)-1u)*${FILM_STOCK.slotFloats}u;
        if (filmStock[base + ${STOCK.SCAN_FILM}u] == 2.0) {
          // Preserve the exact CPU's float32 subtraction before its final mix.
          // At extreme ideal-paper gains, algebraic mix loses this rounding.
          if (activation >= 1.0) {
            let step = exp2(floor(log2(max(abs(input),vec3f(0.00006103515625))))-23.0);
            return round(mapped/step)*step;
          }
          let difference = mapped-input;
          return input + difference*activation;
        }
      }
      return mix(input,mapped,activation);
    }
    fn hdrPeakFit(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.HIGHLIGHT_MODE}] != 1.0) { return input; }
      let y = max(lumaAces(input), 0.0);
      let channelPeak = max(max(input.r, input.g), input.b);
      let transport = acescgToBt2020(input);
      let transportPeak = max(max(transport.r, transport.g), transport.b);
      var signal = y;
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 1.5) {
        signal = max(transportPeak, 0.0);
      } else if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 0.5) {
        signal = max(channelPeak, 0.0);
      }
      let start = max(p[${GPU_PARAMS.HIGHLIGHT_START}], 0.000001);
      let targetLevel = max(p[${GPU_PARAMS.HIGHLIGHT_TARGET}], start + 0.0018);
      let peakLevel = max(p[${GPU_PARAMS.HIGHLIGHT_ANCHOR}], targetLevel);
      if (peakLevel <= targetLevel) { return input; }
      let startStop = log2(start);
      let targetStop = log2(targetLevel);
      let peakStop = log2(peakLevel);
      // Fade the shoulder in over the first quarter stop of overage.  This
      // keeps a measurement crossing the target from switching the complete
      // colour treatment on at once; the later delivery clamp stays exact.
      let peakFitActivation = smoothstep(0.0, 0.25, peakStop - targetStop);
      let curveBias = p[${GPU_PARAMS.HIGHLIGHT_BIAS}];
      let requestedRatio = (targetStop - startStop) / max(peakStop - startStop, 0.000001);
      let requiredRatio = clamp((1.0 / (1.0 + curveBias) + p[${GPU_PARAMS.HIGHLIGHT_PEAK_DETAIL}] / (1.0 - curveBias)) / 3.0, 0.001, 0.95);
      var effectiveStartStop = startStop;
      if (requestedRatio < requiredRatio) {
        effectiveStartStop = (targetStop - requiredRatio * peakStop) / (1.0 - requiredRatio);
      }
      let effectiveStart = exp2(effectiveStartStop);
      if (signal <= effectiveStart) { return input; }
      let u = clamp((log2(signal) - effectiveStartStop) / max(peakStop - effectiveStartStop, 0.000001), 0.0, 1.0);
      let w = clamp(u + curveBias * u * (1.0 - u), 0.0, 1.0);
      let stopSpan = targetStop - effectiveStartStop;
      let m0 = (peakStop - effectiveStartStop) / max(stopSpan * (1.0 + curveBias), 0.000001);
      var m1 = p[${GPU_PARAMS.HIGHLIGHT_PEAK_DETAIL}] * (peakStop - effectiveStartStop) / max(stopSpan * (1.0 - curveBias), 0.000001);
      // Attenuate (3) keeps its whole shoulder concave; Smooth color rolloff (2)
      // keeps brightness on m1 and takes channel ratios from the concave m1c.
      let m1c = concaveEndSlope(m0, p[${GPU_PARAMS.HIGHLIGHT_PEAK_DETAIL}]);
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 2.5) { m1 = m1c; }
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 2.5) {
        let attenuated = agxAttenuate(
          transport, vec3f(0.2627, 0.6780, 0.0593), p[${GPU_PARAMS.HIGHLIGHT_ATTENUATION}],
          effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1, peakStop - targetStop
        );
        return mix(input, bt2020ToAcescg(attenuated), peakFitActivation);
      }
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 1.5) {
        // Mirrors the CPU: brightest channel on the shoulder as set, the others
        // at their concave-shoulder ratio to it, so hue never turns back.
        let brightest = max(transportPeak, 1e-12);
        let scale = peakFitChannel(brightest, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1)
          / max(peakFitChannel(brightest, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c), 1e-12);
        let mappedTransport = select(transport, vec3f(
          peakFitChannel(transport.r, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c),
          peakFitChannel(transport.g, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c),
          peakFitChannel(transport.b, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c)
        ) * scale, transport > vec3f(0.0));
        if (max(max(abs(input.r),abs(input.g)),abs(input.b)) > 32752.0) {
          return hdrPeakFitBlend(input, bt2020ToAcescg(mappedTransport), peakFitActivation);
        }
        return mix(input, bt2020ToAcescg(mappedTransport), peakFitActivation);
      }
      let mapped = w * (1.0 - w) * (1.0 - w) * m0 + w * w * (3.0 - 2.0 * w) + w * w * (w - 1.0) * m1;
      let targetValue = exp2(effectiveStartStop + stopSpan * mapped);
      let mappedRgb = input * (targetValue / max(signal, 0.00000001));
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] < 0.5) { return hdrPeakFitBlend(input, mappedRgb, peakFitActivation); }
      let progress = u * u * (3.0 - 2.0 * u);
      let neutralized = vec3f(targetValue) + (mappedRgb - vec3f(targetValue)) * (1.0 - progress);
      return hdrPeakFitBlend(input, neutralized, peakFitActivation);
    }
    fn sdrSoftCeiling(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.HIGHLIGHT_MODE}] != 2.0 || p[${GPU_PARAMS.HIGHLIGHT_SOFTNESS}] <= 0.0) { return input; }
      let y = max(lumaSrgb(input), 0.0);
      let start = max(p[${GPU_PARAMS.HIGHLIGHT_START}], 0.000001);
      if (y <= start) { return input; }
      let span = 1.0 - start;
      let normalized = (y - start) / span;
      let softness = clamp(p[${GPU_PARAMS.HIGHLIGHT_SOFTNESS}] / 100.0, 0.0, 1.0);
      let exponent = exp2(5.0 * (1.0 - softness));
      var compressed: f32;
      if (normalized <= 1.0) {
        compressed = normalized / pow(1.0 + pow(normalized, exponent), 1.0 / exponent);
      } else {
        compressed = 1.0 / pow(1.0 + pow(1.0 / normalized, exponent), 1.0 / exponent);
      }
      let position = clamp(p[${GPU_PARAMS.HIGHLIGHT_SOFTNESS}] / 10.0, 0.0, 1.0);
      let activation = position * position * (3.0 - 2.0 * position);
      let targetValue = start + mix(y - start, span * compressed, activation);
      return input * (targetValue / max(y, 0.00000001));
    }
    fn sdrPeakFit(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.HIGHLIGHT_MODE}] != 1.0) { return input; }
      let y = max(lumaSrgb(input), 0.0);
      let channelPeak = max(max(input.r, input.g), input.b);
      var signal = y;
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 0.5) { signal = max(channelPeak, 0.0); }
      let start = max(p[${GPU_PARAMS.HIGHLIGHT_START}], 0.000001);
      // Skip against the authored target, matching the CPU limiter. A fixed
      // 1.0 scene-linear threshold is reference-white dependent and diverges
      // from it for any target above that level.
      let targetPeak = max(p[${GPU_PARAMS.HIGHLIGHT_TARGET}], 0.000001);
      let peakLevel = max(p[${GPU_PARAMS.HIGHLIGHT_ANCHOR}], targetPeak);
      if (peakLevel <= targetPeak) { return input; }
      let startStop = log2(start);
      let peakStop = log2(peakLevel);
      let curveBias = p[${GPU_PARAMS.HIGHLIGHT_BIAS}];
      let requestedRatio = -startStop / max(peakStop - startStop, 0.000001);
      let requiredRatio = clamp((1.0 / (1.0 + curveBias) + p[${GPU_PARAMS.HIGHLIGHT_PEAK_DETAIL}] / (1.0 - curveBias)) / 3.0, 0.001, 0.95);
      var effectiveStartStop = startStop;
      if (requestedRatio < requiredRatio) {
        effectiveStartStop = (-requiredRatio * peakStop) / (1.0 - requiredRatio);
      }
      let effectiveStart = exp2(effectiveStartStop);
      if (signal <= effectiveStart) { return input; }
      let sourceSpan = max(peakStop - effectiveStartStop, 0.000001);
      let stopSpan = -effectiveStartStop;
      let m0 = sourceSpan / max(stopSpan * (1.0 + curveBias), 0.000001);
      var m1 = p[${GPU_PARAMS.HIGHLIGHT_PEAK_DETAIL}] * sourceSpan / max(stopSpan * (1.0 - curveBias), 0.000001);
      // Attenuate (3) keeps its whole shoulder concave; Smooth color rolloff (2)
      // keeps brightness on m1 and takes channel ratios from the concave m1c.
      let m1c = concaveEndSlope(m0, p[${GPU_PARAMS.HIGHLIGHT_PEAK_DETAIL}]);
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 2.5) { m1 = m1c; }
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 2.5) {
        return agxAttenuate(
          input, vec3f(0.2126, 0.7152, 0.0722), p[${GPU_PARAMS.HIGHLIGHT_ATTENUATION}],
          effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1, peakStop
        );
      }
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 1.5) {
        let sdrScale = peakFitChannel(channelPeak, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1)
          / max(peakFitChannel(max(channelPeak, 0.00000001), effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c), 1e-12);
        let perChannel = select(input, vec3f(
          peakFitChannel(input.r, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c),
          peakFitChannel(input.g, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c),
          peakFitChannel(input.b, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c)
        ) * sdrScale, input > vec3f(0.0));
        // Per-channel mapping leaves a small secondary channel behind while
        // its primary shrinks, turning hard-compressed saturated red magenta.
        // As the brightest channel's compression grows, move to a hue-keeping
        // form: the middle channel holds its relative position and a
        // below-zero channel shrinks with the brightest. The 0.5 and 2.0 stop
        // edges are SDR_ROLLOFF_HUE_KEEP_*_STOPS in adjustments.py.
        let low = min(min(input.r, input.g), input.b);
        let safeHigh = max(channelPeak, 0.00000001);
        let mappedHigh = peakFitChannel(channelPeak, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1);
        var mappedLow = peakFitChannel(low, effectiveStart, effectiveStartStop, peakStop, curveBias, stopSpan, m0, m1c) * sdrScale;
        if (low < 0.0) { mappedLow = low * mappedHigh / safeHigh; }
        let position = (input - vec3f(low)) / max(channelPeak - low, 0.00000001);
        let hueKept = clamp(vec3f(mappedLow) + position * (mappedHigh - mappedLow), vec3f(mappedLow), vec3f(mappedHigh));
        let hueWeight = smoothstep(0.5, 2.0, log2(safeHigh / max(mappedHigh, 0.00000001)));
        return mix(perChannel, hueKept, hueWeight);
      }
      let u = clamp((log2(signal) - effectiveStartStop) / sourceSpan, 0.0, 1.0);
      let w = clamp(u + curveBias * u * (1.0 - u), 0.0, 1.0);
      let mapped = w * (1.0 - w) * (1.0 - w) * m0 + w * w * (3.0 - 2.0 * w) + w * w * (w - 1.0) * m1;
      let targetValue = exp2(effectiveStartStop + stopSpan * mapped);
      let mappedRgb = input * (targetValue / max(signal, 0.00000001));
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] < 0.5) { return mappedRgb; }
      let progress = u * u * (3.0 - 2.0 * u);
      return vec3f(targetValue) + (mappedRgb - vec3f(targetValue)) * (1.0 - progress);
    }
    fn hdrPrimaries(input: vec3f) -> vec3f {
      return toneZones(input, max(lumaAces(input), 0.0));
    }
    fn toneEqualizerNodeEv(index: u32) -> f32 { return p[${GPU_PARAMS.TONE_EQUALIZER_INPUT_EV_0}u + index]; }
    fn toneEqualizerTarget(index: u32) -> f32 {
      return toneEqualizerNodeEv(index) + p[${GPU_PARAMS.TONE_EQUALIZER_ADJUSTMENT_EV_0}u + index];
    }
    fn toneEqualizerSlope(index: u32) -> f32 {
      let count = u32(p[${GPU_PARAMS.TONE_EQUALIZER_NODE_COUNT}]);
      if (index == 0u) { return (toneEqualizerTarget(1u) - toneEqualizerTarget(0u)) / max(toneEqualizerNodeEv(1u) - toneEqualizerNodeEv(0u), 0.0001); }
      if (index + 1u >= count) { return (toneEqualizerTarget(index) - toneEqualizerTarget(index - 1u)) / max(toneEqualizerNodeEv(index) - toneEqualizerNodeEv(index - 1u), 0.0001); }
      let previous = (toneEqualizerTarget(index) - toneEqualizerTarget(index - 1u)) / max(toneEqualizerNodeEv(index) - toneEqualizerNodeEv(index - 1u), 0.0001);
      let following = (toneEqualizerTarget(index + 1u) - toneEqualizerTarget(index)) / max(toneEqualizerNodeEv(index + 1u) - toneEqualizerNodeEv(index), 0.0001);
      if (previous <= 0.0 || following <= 0.0) { return 0.0; }
      return 2.0 * previous * following / (previous + following);
    }
    fn toneEqualizer(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.TONE_EQUALIZER_ENABLED}] < 0.5) { return input; }
      let y = max(select(lumaSrgb(input), lumaAces(input), p[${GPU_PARAMS.HDR_LANE}] > 0.5), 0.0);
      if (y <= 0.00000001) { return input; }
      let inputEv = log2(max(y, 0.00000001) / 0.18);
      var targetEv = inputEv;
      let count = u32(p[${GPU_PARAMS.TONE_EQUALIZER_NODE_COUNT}]);
      if (inputEv < -6.0) {
        targetEv += p[${GPU_PARAMS.TONE_EQUALIZER_ADJUSTMENT_EV_0}];
      } else if (inputEv > 6.0) {
        targetEv += p[${GPU_PARAMS.TONE_EQUALIZER_ADJUSTMENT_EV_0}u + count - 1u];
      } else {
        var segment = 0u;
        for (var index = 0u; index < 15u; index++) {
          if (index + 1u < count && inputEv >= toneEqualizerNodeEv(index + 1u)) { segment = index + 1u; }
        }
        segment = min(segment, count - 2u);
        let width = max(toneEqualizerNodeEv(segment + 1u) - toneEqualizerNodeEv(segment), 0.0001);
        let local = (inputEv - toneEqualizerNodeEv(segment)) / width;
        let y0 = toneEqualizerTarget(segment);
        let y1 = toneEqualizerTarget(segment + 1u);
        let m0 = toneEqualizerSlope(segment) * width;
        let m1 = toneEqualizerSlope(segment + 1u) * width;
        let local2 = local * local;
        let local3 = local2 * local;
        let cubic = (2.0 * local3 - 3.0 * local2 + 1.0) * y0
          + (local3 - 2.0 * local2 + local) * m0
          + (-2.0 * local3 + 3.0 * local2) * y1
          + (local3 - local2) * m1;
        let linear = mix(y0, y1, local);
        targetEv = mix(linear, cubic, clamp(p[${GPU_PARAMS.TONE_EQUALIZER_SMOOTHING}], 0.0, 1.0));
      }
      return input * (0.18 * exp2(clamp(targetEv, -32.0, 32.0)) / y);
    }
    fn srgbEncode(value: f32) -> f32 {
      return select(1.055 * pow(clamp(value, 0.0, 1.0), 1.0 / 2.4) - 0.055, value * 12.92, value <= 0.0031308);
    }
    fn srgbDecode(value: f32) -> f32 {
      return select(pow((clamp(value, 0.0, 1.0) + 0.055) / 1.055, 2.4), value / 12.92, value <= 0.04045);
    }
    fn displayEncodeChannel(value: f32) -> f32 {
      // Canvas colorSpace values use the nonlinear sRGB/Display-P3 transfer
      // function even when the swap-chain texture itself is floating point.
      let magnitude = abs(value);
      let encoded = select(1.055 * pow(magnitude, 1.0 / 2.4) - 0.055, magnitude * 12.92, magnitude <= 0.0031308);
      return sign(value) * encoded;
    }
    fn displayEncode(rgb: vec3f) -> vec3f {
      return vec3f(displayEncodeChannel(rgb.r), displayEncodeChannel(rgb.g), displayEncodeChannel(rgb.b));
    }
    fn sdrContrast(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.CONTRAST}] == 0.0) { return input; }
      let rgb = input;
      let linearY = max(lumaSrgb(rgb), 0.0);
      let encodedY = displayEncodeChannel(linearY);
      let targetValue = (encodedY - p[${GPU_PARAMS.CONTRAST_PIVOT}]) * exp2(p[${GPU_PARAMS.CONTRAST}] * 0.5) + p[${GPU_PARAMS.CONTRAST_PIVOT}];
      let positive = max(targetValue, 0.0);
      let targetY = select(pow((positive + 0.055) / 1.055, 2.4), positive / 12.92, positive <= 0.04045);
      if (linearY > 0.000001) { return rgb * (targetY / linearY); }
      return vec3f(targetY);
    }
    fn sdrPrimaries(input: vec3f) -> vec3f {
      return toneZones(input, max(lumaSrgb(input), 0.0));
    }
    ${blackAndWhiteWgsl("p", "blackAndWhite")}
    // The source-pixel lattice mean for Black & White's guide, filled by
    // baseFragmentMain only when a slider is set.
    var<private> blackAndWhiteGuideSource: vec3f;
    fn sceneColor(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.COLOR_ENABLED}] < 0.5) { return input; }
      return hdrColor(whiteBalance(input));
    }
    fn sdrReferenceColor(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.COLOR_ENABLED}] < 0.5) { return input; }
      return acescgToSrgb(sceneColor(srgbToAcescg(input)));
    }
    ${HSL_WGSL}
    fn renderHdrBeforeHsl(source: vec3f) -> vec3f {
      let scene = sceneColor(hdrContrast(hdrBase(source)));
      var guide = scene;
      if (blackAndWhiteNeedsGuide()) { guide = sceneColor(hdrContrast(hdrBase(blackAndWhiteGuideSource))); }
      let balanced = blackAndWhite(scene, guide);
      let equalized = toneEqualizer(balanced);
      return hdrPrimaries(equalized);
    }
    fn renderHdrBase(source: vec3f) -> vec3f {
      let primaries = renderHdrBeforeHsl(source);
      // Export retains signed HDR channels until Detail and locals have run.
      // Clipping here changes the neighbourhood's luminance and Sharpen fence.
      return applyColorGrading(applyCurves(applyHsl(primaries, true, true), true), true);
    }
    fn displayHdr(rgb: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.HDR_SURFACE}] > 0.5) {
        // Chromium currently treats extended canvas values relative to its
        // 203-nit canvas convention. This is a qualified runtime convention,
        // not a universal WebGPU physical-nit guarantee.
        // Clamp in BT.2020 before converting to P3, exactly as the PQ encoder
        // does, so exposed highlights do not change at the settled handoff.
        let transportRgb = clamp(acescgToBt2020(rgb), vec3f(0.0), vec3f(p[${GPU_PARAMS.HDR_DISPLAY_HEADROOM}]));
        return bt2020ToP3(transportRgb) * (p[${GPU_PARAMS.PROJECT_REFERENCE_WHITE_NITS}] / p[${GPU_PARAMS.FILM_REFERENCE_WHITE_NITS}]) / 0.18;
      }
      let display = max(acescgToSrgb(rgb), vec3f(0.0));
      return display / (vec3f(1.0) + display);
    }
    fn sdrReferencePrefix(source: vec3f) -> vec3f {
      let rgb = max(source, vec3f(0.0)) * exp2(p[${GPU_PARAMS.EXPOSURE}]);
      return rgb;
    }
    fn sdrScenePrefix(source: vec3f) -> vec3f {
      let rgb = source * exp2(p[${GPU_PARAMS.EXPOSURE}]);
      return sceneColor(rgb);
    }
    fn renderSdrBeforeHsl(source: vec3f) -> vec3f {
      var rgb: vec3f;
      let needsGuide = blackAndWhiteNeedsGuide();
      if (p[${GPU_PARAMS.SOURCE_LINEAR_SRGB}] > 0.5) {
        rgb = sdrReferencePrefix(source);
        // BW-01: on this path Color runs after the highlight stage, but B&W
        // must come before it (adjustments.py _sdr_reference_pre_highlight).
        if (p[${GPU_PARAMS.BLACK_AND_WHITE_ENABLED}] > 0.5) {
          var guide = rgb;
          if (needsGuide) { guide = sdrReferencePrefix(blackAndWhiteGuideSource); }
          rgb = acescgToSrgb(blackAndWhite(srgbToAcescg(rgb), srgbToAcescg(guide)));
        }
        rgb = toneEqualizer(rgb);
        rgb = sdrContrast(rgb);
        rgb = sdrReferenceColor(rgb);
        rgb = sdrPrimaries(rgb);
      } else {
        let scene = sdrScenePrefix(source);
        var guide = scene;
        if (needsGuide) { guide = sdrScenePrefix(blackAndWhiteGuideSource); }
        let grey = blackAndWhite(scene, guide);
        // Fixed placement retains headroom through tone and Film Look.
        rgb = acescgToSrgb(grey) * ((100.0 / 203.0) / 0.18);
        rgb = toneEqualizer(rgb);
        rgb = sdrContrast(rgb);
        rgb = sdrPrimaries(rgb);
      }
      return rgb;
    }
    fn renderSdrBase(source: vec3f) -> vec3f {
      let rgb = renderSdrBeforeHsl(source);
      // Contrast and wheels retain headroom for Detail, locals and Film Look.
      // The final output gamut mapper owns SDR white and gamut.
      return applyColorGrading(applyCurves(applyHsl(rgb, false, true), false), false);
    }

    fn filmLuma(rgb: vec3f) -> f32 {
      return select(lumaSrgb(rgb), lumaAces(rgb), p[${GPU_PARAMS.HDR_LANE}] > 0.5);
    }
    fn filmSignalFromLuma(value: f32) -> f32 {
      return select(srgbEncode(clamp(value, 0.0, 1.0)), filmHdrEncodeLuma(max(value, 0.0)), p[${GPU_PARAMS.HDR_LANE}] > 0.5);
    }
    fn filmLumaFromSignal(value: f32) -> f32 {
      return select(srgbDecode(clamp(value, 0.0, 1.0)), filmHdrDecodeLuma(value), p[${GPU_PARAMS.HDR_LANE}] > 0.5);
    }
    // Film stock: the chain F of backend/hdr_finisher/film_stock.py on the
    // stock's baked tables, read from the lane's slot of filmStock. Lookups
    // are clamped linear (1D, 256 samples) and clamped trilinear (3D) with the
    // CPU's float32 scales, and every blend is a + (b - a) * t as there.
    fn stockLerp(a: vec3f, b: vec3f, t: f32) -> vec3f { return a + (b - a) * t; }
    fn stockVec3(at: u32) -> vec3f { return vec3f(filmStock[at], filmStock[at + 1u], filmStock[at + 2u]); }
    fn stockLog10(value: vec3f) -> vec3f { return log2(value) * 0.30102999566398120; }
    fn stockCurveChannel(curve: u32, channel: u32, position: f32) -> f32 {
      let index = min(u32(position), ${FILM_STOCK.curveSamples - 2}u);
      let at = curve + index * 3u + channel;
      let a = filmStock[at];
      return a + (filmStock[at + 3u] - a) * (position - f32(index));
    }
    fn stockCurve(curve: u32, low: f32, scale: f32, value: vec3f) -> vec3f {
      let position = clamp((value - vec3f(low)) * scale, vec3f(0.0), vec3f(${FILM_STOCK.curveSamples - 1}.0));
      return vec3f(stockCurveChannel(curve, 0u, position.x), stockCurveChannel(curve, 1u, position.y), stockCurveChannel(curve, 2u, position.z));
    }
    fn stockTable(base: u32, header: u32, value: vec3f) -> vec3f {
      let size = u32(filmStock[base + header]);
      let values = base + u32(filmStock[base + header + 1u]);
      let position = clamp((value - stockVec3(base + header + 2u)) * stockVec3(base + header + 5u), vec3f(0.0), vec3f(f32(size - 1u)));
      let index = min(vec3u(position), vec3u(size - 2u));
      let t = position - vec3f(index);
      let stride0 = size * size * 3u;
      let stride1 = size * 3u;
      let corner = values + ((index.x * size + index.y) * size + index.z) * 3u;
      let near = stockLerp(
        stockLerp(stockVec3(corner), stockVec3(corner + 3u), t.z),
        stockLerp(stockVec3(corner + stride1), stockVec3(corner + stride1 + 3u), t.z),
        t.y,
      );
      let far = stockLerp(
        stockLerp(stockVec3(corner + stride0), stockVec3(corner + stride0 + 3u), t.z),
        stockLerp(stockVec3(corner + stride0 + stride1), stockVec3(corner + stride0 + stride1 + 3u), t.z),
        t.y,
      );
      return stockLerp(near, far, t.x);
    }
    // Linear sRGB -> film layer exposure -> developed density (two passes
    // for the DIR couplers). film_stock.py _film_exposure and _film_density.
    fn stockDensity(base: u32, rgb: vec3f, exposureGain: f32) -> vec3f {
      let matrix = base + ${STOCK.INPUT_MATRIX}u;
      let exposure = max(vec3f(
        dot(stockVec3(matrix), rgb), dot(stockVec3(matrix + 3u), rgb), dot(stockVec3(matrix + 6u), rgb),
      ), vec3f(0.0)) * exposureGain;
      let logExposure = stockLog10(exposure + vec3f(1e-10));
      let gamma = p[${GPU_PARAMS.FILM_DEVELOPMENT_GAMMA}];
      if (filmStock[base + ${STOCK.SCAN_FILM}u] >= 2.0) { return logExposure * gamma; }
      let low = filmStock[base + ${STOCK.FILM_LOW}u];
      let scale = filmStock[base + ${STOCK.FILM_SCALE}u];
      var first = stockCurve(base + ${STOCK.FILM_CURVES_PLAIN}u, low, scale, logExposure * gamma);
      if (filmStock[base + ${STOCK.SCAN_FILM}u] == 1.0) { first = stockVec3(base + ${STOCK.FILM_DENSITY_MAX}u) - first; }
      let shifted = first + filmStock[base + ${STOCK.COUPLER_SHIFT}u] * first * first;
      let couplers = base + ${STOCK.COUPLER_MATRIX}u;
      let correction = shifted.x * stockVec3(couplers) + shifted.y * stockVec3(couplers + 3u) + shifted.z * stockVec3(couplers + 6u);
      return stockCurve(base + ${STOCK.FILM_CURVES_CORRECTED}u, low, scale, (logExposure - correction) * gamma);
    }
    // Film density -> print exposure (with the enlarger filter shifts and
    // preflash) -> print density -> scanned linear sRGB. _print_and_scan.
    fn stockPrintDensity(base: u32, density: vec3f, printGain: f32) -> vec3f {
      if (filmStock[base + ${STOCK.SCAN_FILM}u] == 1.0) { return density; }
      let printLog = select(stockTable(base, ${STOCK.PRINT_TABLE}u, density), -density, filmStock[base + ${STOCK.SCAN_FILM}u] >= 2.0)
        + (p[${GPU_PARAMS.FILM_STOCK_WARMTH}] * stockVec3(base + ${STOCK.PRINT_WARMTH_SHIFT}u)
          + p[${GPU_PARAMS.FILM_STOCK_TINT}] * stockVec3(base + ${STOCK.PRINT_TINT_SHIFT}u));
      let printRaw = exp2(printLog * 3.32192809488736235) * printGain + p[${GPU_PARAMS.FILM_STOCK_PREFLASH}] * stockVec3(base + ${STOCK.PREFLASH_RAW}u);
      let printDensity = stockCurve(
        base + ${STOCK.PRINT_CURVES}u, filmStock[base + ${STOCK.PRINT_LOW}u], filmStock[base + ${STOCK.PRINT_SCALE}u],
        stockLog10(printRaw + vec3f(1e-10)),
      );
      return printDensity;
    }
    fn stockPrintScan(base: u32, density: vec3f, printGain: f32) -> vec3f {
      let paper = stockPrintDensity(base, density, printGain);
      if (filmStock[base + ${STOCK.SCAN_FILM}u] != 2.0) { return stockTable(base, ${STOCK.SCAN_TABLE}u, paper); }
      // Invert the same monotone 256-sample ideal paper as the CPU. Eight
      // bisections bracket one interval; no extra tables or GPU limits.
      var result = vec3f(0.0);
      for (var c = 0u; c < 3u; c++) {
        let offset = base + ${STOCK.FILM_CURVES_PLAIN}u + c;
        var lo = 0u; var hi = 255u;
        for (var step = 0u; step < 8u; step++) {
          let mid = (lo + hi) / 2u;
          if (filmStock[offset + mid*3u] <= paper[c]) { lo = mid; } else { hi = mid; }
        }
        let a = filmStock[offset + lo*3u];
        let b = filmStock[offset + hi*3u];
        let t = clamp((paper[c]-a)/max(b-a,1e-20),0.0,1.0);
        let position = f32(lo) + t*f32(hi-lo);
        let logE = filmStock[base + ${STOCK.FILM_LOW}u] + position/filmStock[base + ${STOCK.FILM_SCALE}u];
        result[c] = exp2(-logE * 3.32192809488736235);
      }
      // The ideal scanner has no physical white. Saturate extreme signals
      // to white before ACES/half-float cancellation can create false colour.
      // Keep in sync with film_stock.py scan_density; measured stocks bypass it.
      if (any(result > vec3f(16.0))) { result = vec3f(16.0); }
      let levels = stockVec3(base + ${STOCK.FILM_DENSITY_MAX}u);
      if (levels.z > 0.5) {
        let y = dot(result, vec3f(.2126,.7152,.0722));
        result *= clamp(levels.x*y+levels.y,0.0,1.0)/(y+1e-10);
      }
      return result;
    }
    // HDR keeps reference white at 0.18 and its generated SDR is the scene times
    // (100 / 203) / 0.18, so the film is exposed on the SDR scale in both lanes.
    fn stockLaneScale() -> f32 { return select(1.0, 2.7367268, p[${GPU_PARAMS.HDR_LANE}] > 0.5); }
    fn stockToSrgb(rgb: vec3f) -> vec3f { return select(rgb, acescgToSrgb(rgb) * stockLaneScale(), p[${GPU_PARAMS.HDR_LANE}] > 0.5); }
    fn stockFromSrgb(rgb: vec3f) -> vec3f {
      // Match colour.py's CAT02 conversion used by the exact stock reference.
      // The general shader conversion predates the physical stock chain and
      // has different coefficients; stronger development exposes that error.
      let aces = vec3f(
        dot(rgb, vec3f(.613117812906,.341181995856,.045787344282)),
        dot(rgb, vec3f(.069934082308,.918103037509,.011932775530)),
        dot(rgb, vec3f(.020462992638,.106768663383,.872715910619)));
      return select(rgb, aces / stockLaneScale(), p[${GPU_PARAMS.HDR_LANE}] > 0.5);
    }
    // adjustments.py _apply_film_stock, in the branch's working space. Above
    // reference white (1.0 on the SDR scale) colour is evaluated at white and the tone gain is
    // held, so HDR highlights keep their ratios. The grey (Y, Y, Y) and the
    // middle grey (0.18, 0.18, 0.18) are converted to sRGB like the pixel.
    fn filmStockStage(rgb: vec3f, densityDelta: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.FILM_STOCK_SLOT}] < 0.5) { return rgb; }
      let base = (u32(p[${GPU_PARAMS.FILM_STOCK_SLOT}] + 0.5) - 1u) * ${FILM_STOCK.slotFloats}u;
      let color = p[${GPU_PARAMS.FILM_STOCK_COLOR}];
      let tone = p[${GPU_PARAMS.FILM_STOCK_TONE}];
      let referenceWhite = 1.0 / stockLaneScale();
      let middleGrey = 0.18 / stockLaneScale();
      // Calibrate at zero camera/print EV, independently of the picture.
      let neutral = filmStock[base + ${STOCK.SCAN_FILM}u] >= 2.0;
      let delta = select(densityDelta, -densityDelta, neutral);
      var toneGain = 1.0;
      if (!neutral) {
        let middle = stockFromSrgb(stockPrintScan(base, stockDensity(base, stockToSrgb(vec3f(middleGrey)), 1.0), 1.0));
        toneGain = middleGrey / max(filmLuma(middle), 0.000001);
      }
      let rawLuma = filmLuma(rgb);
      let luma = max(rawLuma, 0.0);
      let highlightScale = referenceWhite / max(luma, referenceWhite);
      let greyDensity = stockDensity(base, stockToSrgb(vec3f(luma * highlightScale)), p[${GPU_PARAMS.FILM_STOCK_EXPOSURE_GAIN}]);
      let cleanGreyLuma = max(filmLuma(stockFromSrgb(stockPrintScan(base, greyDensity, p[${GPU_PARAMS.FILM_PRINT_EXPOSURE_GAIN}]))), 0.000001);
      var greyLuma = cleanGreyLuma;
      if (any(densityDelta != vec3f(0.0))) {
        greyLuma = max(filmLuma(stockFromSrgb(stockPrintScan(base, greyDensity + delta, p[${GPU_PARAMS.FILM_PRINT_EXPOSURE_GAIN}]))), 0.000001);
      }
      let cleanTarget = luma + (toneGain * cleanGreyLuma / highlightScale - luma) * tone;
      let toneTarget = cleanTarget * (greyLuma / cleanGreyLuma);
      var result = vec3f(0.0);
      if (color < 1.0) {
        // Film black is light, not photo colour. A photo black lifted to it must
        // not have the trace of colour in its noise multiplied thousands of times.
        // Fade the floor guard out by source luminance so highlights at or above
        // paper white always keep their exact channel ratios, and subtract signed
        // luminance so signed shadow noise keeps the intended target luminance.
        let divisor = max(luma, 0.0000001);
        var gain = cleanTarget / divisor;
        if (tone > 0.0 && luma < referenceWhite) {
          let black = stockFromSrgb(stockPrintScan(base, stockDensity(base, vec3f(0.0), p[${GPU_PARAMS.FILM_STOCK_EXPOSURE_GAIN}]), p[${GPU_PARAMS.FILM_PRINT_EXPOSURE_GAIN}]));
          let floorTarget = max(toneGain * max(filmLuma(black), 0.0) * tone, 0.0) * (1.0 - luma / referenceWhite);
          gain = min(gain, max(2.0 * (cleanTarget - floorTarget) / divisor, 1.0));
        }
        result = (rgb * gain + vec3f(cleanTarget - rawLuma * gain)) * (greyLuma / cleanGreyLuma);
      }
      if (color > 0.0) {
        var density = stockDensity(base, stockToSrgb(rgb * highlightScale), p[${GPU_PARAMS.FILM_STOCK_EXPOSURE_GAIN}]);
        if (p[${GPU_PARAMS.FILM_STOCK_SEPARATION_GAIN}] != 1.0) {
          density = greyDensity + (density - greyDensity) * p[${GPU_PARAMS.FILM_STOCK_SEPARATION_GAIN}];
        }
        let stocked = stockFromSrgb(stockPrintScan(base, density + delta, p[${GPU_PARAMS.FILM_PRINT_EXPOSURE_GAIN}])) * (toneTarget / greyLuma);
        result += (stocked - result) * color;
      }
      return result;
    }
    fn hdrOutputPeakUpperBound(result: vec3f, reference: f32) -> f32 {
      let transport = acescgToBt2020(result);
      let peak = max(max(transport.r, transport.g), transport.b) / 0.18 * reference;
      // CPU delivery forms the dot products in f64 before rounding to f32.
      // For these nonnegative, gamut-clipped RGB values the peak is >= .97
      // times the largest input channel and each row's absolute sum is < 1.06.
      // 32 f32 unit roundoffs cover the matrix coefficients and operations,
      // WGSL's 2.5 ULP division, both nits conversions and this final multiply.
      // This rounds the check outwards, not the authored or encoded ceiling.
      return peak * 1.0000019073486328125;
    }
    // Clip in the delivery primaries so the selected target is also a hard
    // per-channel ceiling in the encoded signal.
    fn clipToOutputTarget(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.HDR_LANE}] > 0.5) {
        var result = bt2020ToAcescg(clamp(acescgToBt2020(input), vec3f(0.0), vec3f(p[${GPU_PARAMS.HIGHLIGHT_TARGET}])));
        // Check after the matrix round trip, against the exact target in nits.
        let targetNits = p[${GPU_PARAMS.HIGHLIGHT_TARGET_NITS}];
        let reference = p[${GPU_PARAMS.PROJECT_REFERENCE_WHITE_NITS}];
        var peak = hdrOutputPeakUpperBound(result, reference);
        while (peak > targetNits) {
          let gain = min(targetNits / peak, 1.0);
          result *= bitcast<f32>(bitcast<u32>(gain) - 1u);
          peak = hdrOutputPeakUpperBound(result, reference);
        }
        return result;
      }
      return compressSrgbGamut(input);
    }
    // The shoulder shapes the picture and the ceiling guarantees the delivery
    // spec. A shoulder anchored on a measured peak cannot promise the target on
    // its own, because ringing and grain samples sit above the picture it fits.
    fn fixedCap(input: vec3f, hdr: bool) -> vec3f {
      let transport = select(input, acescgToBt2020(input), hdr);
      let signal = max(max(max(transport.r, transport.g), transport.b), 0.0);
      let knee = p[${GPU_PARAMS.HIGHLIGHT_START}];
      if (signal <= knee) { return input; }
      let capTarget = select(1.0, p[${GPU_PARAMS.HIGHLIGHT_TARGET}], hdr);
      let span = capTarget - knee;
      let mapped = min(knee + span * (1.0 - exp(-(signal-knee)/span)), capTarget);
      return input * min(mapped/signal, 1.0);
    }
    fn outputIsHdr() -> bool {
      return p[${GPU_PARAMS.HDR_LANE}] > 0.5 && p[${GPU_PARAMS.LINKED_SDR}] < 0.5;
    }
    fn applyOutputExposure(input: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.LINKED_SDR}] > 0.5) {
        return acescgToSrgb(input) * (100.0 / 203.0 / 0.18) * p[${GPU_PARAMS.OUTPUT_EXPOSURE_GAIN}];
      }
      return input * p[${GPU_PARAMS.OUTPUT_EXPOSURE_GAIN}];
    }
    fn applyOutputHighlights(input: vec3f) -> vec3f {
      let mode = p[${GPU_PARAMS.HIGHLIGHT_MODE}];
      let hdr = outputIsHdr();
      if (!hdr) {
        var result = input;
        if (mode == 4.0) { result = fixedCap(input, false); }
        else if (mode == 3.0) { result = clamp(input, vec3f(0.0), vec3f(1.0)); }
        else if (mode > 0.5) { result = sdrPeakFit(sdrSoftCeiling(input)); }
        return compressSrgbGamut(result);
      }
      if (mode < 0.5) { return input; }
      if (mode == 4.0) { return clipToOutputTarget(fixedCap(input, true)); }
      if (mode == 3.0) { return clipToOutputTarget(input); }
      return clipToOutputTarget(hdrPeakFit(hdrSoftCeiling(input)));
    }
    // The tile work texture is allocated once at the largest tile plus halo and
    // reused, so an edge tile's valid region is smaller than the texture it
    // lives in. Every neighbourhood read has to clamp to the valid region, or
    // an edge tile samples whatever the previous tile left behind.
    fn validTileDimensions() -> vec2i {
      let textureSize = vec2i(textureDimensions(sourceTexture));
      if (arrayLength(&p) > ${GPU_PARAMS.TILE_VALID_HEIGHT}u && p[${GPU_PARAMS.TILE_VALID_WIDTH}] > 0.0 && p[${GPU_PARAMS.TILE_VALID_HEIGHT}] > 0.0) {
        return min(textureSize, vec2i(i32(p[${GPU_PARAMS.TILE_VALID_WIDTH}]), i32(p[${GPU_PARAMS.TILE_VALID_HEIGHT}])));
      }
      return textureSize;
    }

    // The whole picture's size, which is not this tile's size. Any radius
    // expressed as a fraction of the frame -- or as a physical distance on the
    // film plane -- has to be derived from this, or a tile would compute a
    // different radius than the Direct render of the same grade.
    fn frameDimensions() -> vec2f {
      if (arrayLength(&p) > ${GPU_PARAMS.FRAME_HEIGHT}u && p[${GPU_PARAMS.FRAME_WIDTH}] > 0.0 && p[${GPU_PARAMS.FRAME_HEIGHT}] > 0.0) {
        return vec2f(p[${GPU_PARAMS.FRAME_WIDTH}], p[${GPU_PARAMS.FRAME_HEIGHT}]);
      }
      return vec2f(textureDimensions(sourceTexture));
    }

    // This pixel's position in the whole picture. Vignette is placed against
    // the frame and grain is a fixed field over it, so both must ask where they
    // are in the frame, not where they are in the tile. Direct leaves the tile
    // origin at zero, which makes this the identity.
    fn frameCoordinate(coordinate: vec2i) -> vec2i {
      if (arrayLength(&p) > ${GPU_PARAMS.TILE_ORIGIN_Y}u) {
        return coordinate + vec2i(i32(p[${GPU_PARAMS.TILE_ORIGIN_X}]), i32(p[${GPU_PARAMS.TILE_ORIGIN_Y}]));
      }
      return coordinate;
    }

    fn boundedCoordinate(coordinate: vec2i) -> vec2i {
      return clamp(coordinate, vec2i(0), validTileDimensions() - vec2i(1));
    }
    fn sampleFilm(coordinate: vec2i) -> vec3f {
      return textureLoad(sourceTexture, boundedCoordinate(coordinate), 0).rgb;
    }
    fn outputRelativeOffset(percentDiagonal: f32, maximumRadius: i32) -> i32 {
      let dimensions = frameDimensions();
      return clamp(i32(round(length(dimensions) * max(percentDiagonal, 0.0) / 100.0)), 1, maximumRadius);
    }
    fn filmPixelsPerMm(dimensions: vec2f) -> f32 {
      var pixelsPerMm = max(dimensions.x / p[${GPU_PARAMS.FILM_GATE_WIDTH_MM}], dimensions.y / p[${GPU_PARAMS.FILM_GATE_HEIGHT_MM}]);
      if (p[${GPU_PARAMS.FILM_GATE_AXIS}] > 0.5 && p[${GPU_PARAMS.FILM_GATE_AXIS}] < 1.5) { pixelsPerMm = dimensions.y / p[${GPU_PARAMS.FILM_GATE_HEIGHT_MM}]; }
      if (p[${GPU_PARAMS.FILM_GATE_AXIS}] > 1.5) { pixelsPerMm = dimensions.x / p[${GPU_PARAMS.FILM_GATE_WIDTH_MM}]; }
      return pixelsPerMm;
    }
    fn filmPhysicalOffset(percent35mmDiagonal: f32, maximumRadius: i32) -> i32 {
      let dimensions = frameDimensions();
      let radiusMm = 43.2666153 * max(percent35mmDiagonal, 0.0) / 100.0;
      return clamp(i32(round(filmPixelsPerMm(dimensions) * radiusMm)), 1, maximumRadius);
    }
    // The Film Resolution low-pass used to be a nine-sample star: a centre and eight taps on
    // the axes and diagonals, each carrying a twelfth of the weight. Nothing
    // filled the space between them, so a bright point came back as itself
    // plus eight separate copies at 8.3% -- a faint cross rather than a blur.
    // It is the same defect the spatial kernel had, at a tenth of the radius.
    //
    // At a sigma of 0.7 times the radius, Film Resolution moves a frame
    // within 0.3% of what the star moved it, so presets keep their tuning.
    // Truncation stays on the
    // same +/- radius square the halo already reserves, which leaves about a
    // third of the peak weight at the boundary -- the cost of holding the
    // star's width on the star's support, since the star carried its width by
    // putting weight at exactly +/- radius. The response still falls
    // monotonically, so the cutoff reads as a glow that ends, not as a rim.
    const filmDetailBlock = vec2i(${FILM_DETAIL_BLOCK.width}, ${FILM_DETAIL_BLOCK.height});
    const filmResolutionMaxRadius = 32;
    var<workgroup> filmDetailWeights: array<f32, filmResolutionMaxRadius + 1>;
    var<workgroup> filmDetailRows: array<vec3f, filmDetailBlock.x * (filmDetailBlock.y + 2 * filmResolutionMaxRadius)>;
    fn filmDetailTap(coordinate: vec2i, bound: vec2i, stored: bool) -> vec3f {
      let texel = textureLoad(sourceTexture, clamp(coordinate, vec2i(0), bound), 0);
      return select(texel.rgb, filmStoredRgb(texel), stored);
    }
    fn filmDetailBlur(coordinate: vec2i, local: vec2i, bound: vec2i, radius: i32, stored: bool) -> vec3f {
      let weightIndex = local.y * filmDetailBlock.x + local.x;
      if (weightIndex <= radius) {
        let sigma = max(f32(radius), 1.0) * 0.7;
        filmDetailWeights[weightIndex] = exp(-f32(weightIndex * weightIndex) / (2.0 * sigma * sigma));
      }
      workgroupBarrier();
      for (var row = local.y; row < filmDetailBlock.y + 2 * radius; row += filmDetailBlock.y) {
        let center = vec2i(coordinate.x, coordinate.y - local.y + row - radius);
        var horizontal = filmDetailTap(center, bound, stored);
        for (var offset = 1; offset <= radius; offset++) {
          let step = vec2i(offset, 0);
          horizontal += (filmDetailTap(center - step, bound, stored)
            + filmDetailTap(center + step, bound, stored)) * filmDetailWeights[offset];
        }
        filmDetailRows[row * filmDetailBlock.x + local.x] = horizontal;
      }
      workgroupBarrier();
      let center = (local.y + radius) * filmDetailBlock.x + local.x;
      var vertical = filmDetailRows[center];
      var weightTotal = 1.0;
      for (var offset = 1; offset <= radius; offset++) {
        let step = offset * filmDetailBlock.x;
        let weight = filmDetailWeights[offset];
        vertical += (filmDetailRows[center - step] + filmDetailRows[center + step]) * weight;
        weightTotal += 2.0 * weight;
      }
      return vertical / (weightTotal * weightTotal);
    }
    fn filmHighlightMask(rgb: vec3f, sensitivity: f32) -> f32 {
      let threshold = 0.92 - 0.50 * clamp(sensitivity, 0.0, 1.0);
      return smoothRange(threshold, threshold + 0.16, filmSignalFromLuma(max(filmLuma(rgb), 0.0)));
    }
    fn qualifiedSample(coordinate: vec2i, sensitivity: f32) -> vec3f {
      let rgb = sampleFilm(coordinate);
      return rgb * filmHighlightMask(rgb, sensitivity);
    }

    fn qualifiedLuma(coordinate: vec2i, sensitivity: f32) -> f32 {
      let rgb = sampleFilm(coordinate);
      return max(filmLuma(rgb), 0.0) * filmHighlightMask(rgb, sensitivity);
    }
    fn halationEdgeSource(coordinate: vec2i, sensitivity: f32, edgeRadius: i32) -> f32 {
      let center = qualifiedLuma(coordinate, sensitivity);
      let neighbourMean = (
        qualifiedLuma(coordinate + vec2i(edgeRadius, 0), sensitivity)
        + qualifiedLuma(coordinate + vec2i(-edgeRadius, 0), sensitivity)
        + qualifiedLuma(coordinate + vec2i(0, edgeRadius), sensitivity)
        + qualifiedLuma(coordinate + vec2i(0, -edgeRadius), sensitivity)
      ) * 0.25;
      let relativeEdge = max(center - neighbourMean, 0.0) / (center + 0.02);
      return center * smoothRange(0.004, 0.12, relativeEdge);
    }

    fn packedQualifiedSample(coordinate: vec2f) -> vec4f {
      let pixel = vec2i(coordinate);
      let rgb = sampleFilm(pixel);
      let halationRadius = filmPhysicalOffset(p[${GPU_PARAMS.HALATION_RADIUS}], 256);
      let edgeRadius = clamp(halationRadius / 4, 1, 16);
      let halation = halationEdgeSource(pixel, 0.75, edgeRadius) * select(0.0, 1.0, p[${GPU_PARAMS.HALATION_ENABLED}] > 0.5);
      return vec4f(vec3f(0.0), halation);
    }
    // The spatial intermediates are a quarter-resolution grid anchored to the
    // frame at a strict factor of four, rather than a proportional rescale of
    // whatever texture they happen to live in. That is what lets a tile's grid
    // coincide with the frame's: with a halo that is a multiple of four, a
    // tile's texel j is the frame's texel j + haloRect.x / 4, covering the same
    // four source pixels the Direct render covered.
    // Frame pixels per spatial texel: 1, 2 or 4 by the frame's long edge, so
    // the default halation glow spans about two texels or more at every size
    // (NEXT-01 #1). Mirrors HDRGraphScale.spatialGridScale; tile halos are
    // multiples of four, so a tile's grid lines up with the frame's at every
    // scale.
    fn spatialScale() -> f32 {
      let longEdge = max(frameDimensions().x, frameDimensions().y);
      return select(select(1.0, 2.0, longEdge >= 2048.0), 4.0, longEdge >= 4096.0);
    }

    fn validSpatialDimensions() -> vec2i {
      return vec2i(ceil(vec2f(validTileDimensions()) / spatialScale()));
    }

    fn frameSpatialDimensions() -> vec2f {
      return ceil(frameDimensions() / spatialScale());
    }

    // Sampling is in texel coordinates, not in normalized uv, because the
    // texture an edge tile lives in is larger than its valid region: the clamp
    // has to stop at the last valid texel's centre and not at the texture's.
    fn sampleSpatialTexel(texel: vec2f) -> vec4f {
      let texture = vec2f(textureDimensions(spatialTexture));
      let valid = vec2f(validSpatialDimensions());
      let clamped = clamp(texel, vec2f(0.5), max(valid - vec2f(0.5), vec2f(0.5)));
      return textureSampleLevel(spatialTexture, spatialSampler, clamped / texture, 0.0);
    }
    // The kernel is the same truncated Gaussian it has always been,
    // exp(-4.5 * (offset / radius)^2) out to +/- the radius. What matters is
    // how densely it is sampled: a separable pass whose taps are further than
    // one texel apart does not blur, it reprints the source once per tap, and
    // the horizontal and vertical passes multiply those copies into a grid.
    // A fixed nine taps hold together only while the radius is about four
    // texels, which is why a draft looked clean and Full echoed -- the radius
    // grows with the frame while the tap count did not.
    fn spatialGaussianWeight(offset: f32, radius: f32) -> f32 {
      let normalized = offset / max(radius, 0.0001);
      return exp(-4.5 * normalized * normalized);
    }

    // Whole texels, addressed by index. The obvious optimisation here is to
    // read taps in pairs through the linear sampler, which halves the fetch
    // count for the same kernel, but it cannot be used: a sampler is addressed
    // in normalised uv, so every tap divides by the texture's size and the
    // sampler multiplies it back, and a tile's texture is not the frame's
    // size. On a tap that lands exactly on a texel centre that round trip
    // rounds one way for the frame and the other way for a tile, which leaves
    // a sub-LSB difference in the blur. Most of the picture absorbs it. A
    // pixel sitting on a knife edge in the tone map downstream does not, and
    // Direct and Tiled then disagree by a whole channel on a handful of
    // pixels. textureLoad takes an integer texel and has no such round trip,
    // so the two agree bit for bit at every radius.
    fn loadSpatialTexel(texel: vec2i) -> vec4f {
      return textureLoad(spatialTexture, clamp(texel, vec2i(0), validSpatialDimensions() - vec2i(1)), 0);
    }

    // The furthest tap lands at floor(radius), never past it. A tile's halo is
    // reserved from the radius, and a tap beyond it reads a texel the tile
    // does not hold.
    fn spatialGaussianAxis(direction: vec2f, coordinate: vec2f, radius: f32) -> vec4f {
      let extent = i32(floor(max(radius, 0.0)));
      let base = vec2i(floor(coordinate));
      let step = vec2i(direction);
      var total = loadSpatialTexel(base);
      var weightTotal = 1.0;
      for (var index: i32 = 1; index <= extent; index = index + 1) {
        let weight = spatialGaussianWeight(f32(index), radius);
        total += (loadSpatialTexel(base + step * index) + loadSpatialTexel(base - step * index)) * weight;
        weightTotal += 2.0 * weight;
      }
      return total / weightTotal;
    }

    fn spatialBlur(direction: vec2f, coordinate: vec2f) -> vec4f {
      // Bloom is an output-relative optical finish. Halation is a film-plane
      // distance and shares Film Format/capture geometry with grain and MTF.
      // Both are properties of the picture, so both are derived from the
      // frame's quarter-resolution size and not from this tile's.
      // The CPU/export cap of 256 full-resolution pixels is 256 / scale
      // samples in this texture.
      let frameSpatial = frameSpatialDimensions();
      let blurCap = 256.0 / spatialScale();
      let halationRadiusMm = 43.2666153 * max(p[${GPU_PARAMS.HALATION_RADIUS}], 0.0) / 100.0;
      let halationRadius = clamp(filmPixelsPerMm(frameSpatial) * halationRadiusMm, 0.25, blurCap);
      // The two effects carry different radii in the same packed texture, so
      // each walks its own kernel. An inactive effect's channels are already
      // zero out of the extract pass and are not worth walking.
      var result = vec4f(0.0);
      if (p[${GPU_PARAMS.HALATION_ENABLED}] > 0.5) {
        result.a = spatialGaussianAxis(direction, coordinate, halationRadius).a;
      }
      return result;
    }
    // Film grain: exposure develops individual grains, which overlap as
    // a union. The CPU splats the same packed grains that the GPU gathers.
    fn grainCountU(h24: u32) -> u32 {
      // Exact integer thresholds verified against all 2^24 values of f32(h24) * 2^-24.
      return select(0u, 1u, h24 > 886939u) + select(0u, 1u, h24 > 3494542u)
        + select(0u, 1u, h24 > 7327719u) + select(0u, 1u, h24 > 11084232u)
        + select(0u, 1u, h24 > 13845268u) + select(0u, 1u, h24 > 15468758u)
        + select(0u, 1u, h24 > 16264268u) + select(0u, 1u, h24 > 16598382u)
        + select(0u, 1u, h24 > 16721169u);
    }
    fn grainMix(value: u32) -> u32 {
      var x = value;
      x = x ^ (x >> 16u);
      x = x * 0x7feb352du;
      x = x ^ (x >> 15u);
      x = x * 0x846ca68bu;
      x = x ^ (x >> 16u);
      return x;
    }
    fn grainSeed(salt: u32) -> u32 {
      // The seed arrives split in 16-bit halves, which f32 carries exactly.
      let seed = u32(p[${GPU_PARAMS.GRAIN_SEED_LOW}]) | (u32(p[${GPU_PARAMS.GRAIN_SEED_HIGH}]) << 16u);
      return grainMix(seed + salt * 0x9e3779b9u);
    }
    fn grainMottleCell(cell: vec2i, seeded: u32) -> u32 {
      return grainMix(grainMix(seeded ^ bitcast<u32>(cell.x)) ^ bitcast<u32>(cell.y));
    }
    fn grainMottleValue(hashed: u32) -> f32 {
      return f32(grainMix(hashed) >> 8u) * (1.0 / 16777216.0);
    }
    fn grainMottle(coordinate: vec2f, seeded: u32) -> f32 {
      let cell = floor(coordinate);
      let local = coordinate - cell;
      let blend = local * local * (vec2f(3.0) - 2.0 * local);
      let c = vec2i(cell);
      let v00 = grainMottleValue(grainMottleCell(c, seeded)) * 2.0 - 1.0;
      let v10 = grainMottleValue(grainMottleCell(c + vec2i(1, 0), seeded)) * 2.0 - 1.0;
      let v01 = grainMottleValue(grainMottleCell(c + vec2i(0, 1), seeded)) * 2.0 - 1.0;
      let v11 = grainMottleValue(grainMottleCell(c + vec2i(1, 1), seeded)) * 2.0 - 1.0;
      let top = v00 + (v10 - v00) * blend.x;
      let bottom = v01 + (v11 - v01) * blend.x;
      return top + (bottom - top) * blend.y;
    }
    fn grainDevelop(signal: f32) -> f32 {
      return 0.06 + 0.88 * clamp(signal, 0.0, 1.0);
    }
    // Mean and spread of coverage for a flat exposure, in closed form for a
    // Poisson field of grains with this profile.
    fn grainCoverageStats(develop: f32, opacity: f32, edge: f32) -> vec2f {
      let run = 1.0 - edge;
      let first = 6.2831853 * (edge * edge * 0.5 + run * (edge * 0.5 + 0.15 * run));
      let second = 6.2831853 * (edge * edge * 0.5 + run * (edge * 13.0 / 35.0 + run * 3.0 / 35.0));
      let density = 6.0 * 0.26333333;
      let meanLoss = density * opacity * develop * first;
      let squareLoss = density * (2.0 * opacity * develop * first - opacity * opacity * (develop - 0.04 / 6.0) * second);
      let transmit = exp(-meanLoss);
      return vec2f(1.0 - transmit, sqrt(max(exp(-squareLoss) - transmit * transmit, 0.0)));
    }
    fn grainPack(hashed: u32, slot: u32) -> u32 {
      var x = hashed + (slot + 1u) * 0x85ebca6bu;
      x = (x ^ (x >> 16u)) * 0x045d9f3bu;
      return x ^ (x >> 16u);
    }
    fn grainCell(c: vec2i, seeded: u32) -> u32 {
      let key = (bitcast<u32>(c.x) * 0x9e3779b1u) ^ (bitcast<u32>(c.y) * 0x85ebca77u);
      return grainMix(key + seeded);
    }
    fn grainRadius(bits: u32) -> f32 {
      return 0.428571429 + f32((bits >> 18u) & 63u) * (4.0 / (7.0 * 63.0));
    }
    fn grainPosition(bits: u32) -> vec2f {
      return vec2f(f32(bits & 511u), f32((bits >> 9u) & 511u)) * (1.0 / 512.0);
    }
    fn grainActivation(bits: u32, develop: f32) -> f32 {
      return (develop - f32(bits >> 24u) * (1.0 / 255.0)) * 25.0 + 0.5;
    }
    fn grainGatherFour(ux: vec4f, uy: vec4f, lo: vec2i, hi: vec2i, develop: f32,
        seeded: u32, opacity: f32, edge: f32) -> vec4f {
      var transmit = vec4f(1.0);
      let invEdge = 1.0 / (1.0 - edge);
      for (var cy = lo.y; cy <= hi.y; cy++) {
        for (var cx = lo.x; cx <= hi.x; cx++) {
          let h = grainCell(vec2i(cx, cy), seeded);
          let count = grainCountU(h >> 8u);
          for (var k = 0u; k < count; k++) {
            let bits = grainPack(h, k);
            let dev = grainActivation(bits, develop);
            if (dev <= 0.0) { continue; }
            let pos = grainPosition(bits);
            let dx = ux - f32(cx) - pos.x;
            let dy = uy - f32(cy) - pos.y;
            let r = grainRadius(bits);
            let d2 = dx * dx + dy * dy;
            if (all(d2 >= vec4f(r * r))) { continue; }
            let t = clamp((sqrt(d2) / r - edge) * invEdge, vec4f(0.0), vec4f(1.0));
            transmit *= 1.0 - opacity * min(dev, 1.0) * (1.0 - t * t * (3.0 - 2.0 * t));
          }
        }
      }
      return transmit;
    }
    fn grainGatherOne(u: vec2f, develop: f32, seeded: u32, opacity: f32, edge: f32) -> f32 {
      var transmit = 1.0;
      let base = vec2i(floor(u));
      let invEdge = 1.0 / (1.0 - edge);
      for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
          let cell = base + vec2i(x, y);
          let h = grainCell(cell, seeded);
          let count = grainCountU(h >> 8u);
          for (var k = 0u; k < count; k++) {
            let bits = grainPack(h, k);
            let dev = grainActivation(bits, develop);
            if (dev <= 0.0) { continue; }
            let d = u - vec2f(cell) - grainPosition(bits);
            let r = grainRadius(bits);
            let d2 = dot(d, d);
            if (d2 >= r * r) { continue; }
            let t = clamp((sqrt(d2) / r - edge) * invEdge, 0.0, 1.0);
            transmit *= 1.0 - opacity * min(dev, 1.0) * (1.0 - t * t * (3.0 - 2.0 * t));
          }
        }
      }
      return transmit;
    }
    fn grainLayerNoise(frame: vec2f, pitch: f32, scale: f32, signal: f32, salt: u32,
        opacity: f32, clumping: f32, edge: f32, midSpread: f32, gamma: f32) -> f32 {
      let cellPitch = 0.7 * pitch;
      let seeded = grainSeed(salt);
      let shift = 0.5 * (1.0 - scale);
      let centre = frame + vec2f(shift);
      let mottle = grainMottle(centre / (5.0 * pitch), grainSeed(salt + 101u));
      let develop = grainDevelop(signal + clumping * mottle);
      var transmit: f32;
      if (scale >= 1.0) {
        transmit = grainGatherOne(frame / cellPitch, develop, seeded, opacity, edge);
      } else {
        let spread = 0.25;
        let lo = (frame + vec2f(shift - spread)) / cellPitch;
        let hi = (frame + vec2f(shift + spread)) / cellPitch;
        if (pitch < 0.32) {
          // These samples are farther than two radii apart. Four 3x3
          // gathers bound the work without visiting the cells between them.
          transmit = (grainGatherOne(lo, develop, seeded, opacity, edge)
            + grainGatherOne(vec2f(hi.x, lo.y), develop, seeded, opacity, edge)
            + grainGatherOne(vec2f(lo.x, hi.y), develop, seeded, opacity, edge)
            + grainGatherOne(hi, develop, seeded, opacity, edge)) * 0.25;
        } else {
          let t = grainGatherFour(vec4f(lo.x, hi.x, lo.x, hi.x), vec4f(lo.y, lo.y, hi.y, hi.y),
            vec2i(floor(lo)) - vec2i(1), vec2i(floor(hi)) + vec2i(1), develop, seeded, opacity, edge);
          transmit = (((t.x + t.y) + t.z) + t.w) * 0.25;
        }
      }
      let stats = grainCoverageStats(grainDevelop(signal), opacity, edge);
      return gamma * ((1.0 - transmit) - stats.x) / sqrt(max(stats.y, 0.0001) * midSpread);
    }
    fn filmModuleActive() -> bool {
      return p[${GPU_PARAMS.FILM_LOOK_ENABLED}] > 0.5 && p[${GPU_PARAMS.FILM_FINISH_STRENGTH}] > 0.0
        && p[${GPU_PARAMS.FILM_RESPONSE_ENABLED}] >= 0.5 && p[${GPU_PARAMS.FILM_LOOK_STRENGTH}] > 0.0
        && (p[${GPU_PARAMS.FILM_STOCK_SLOT}] > 0.5 || p[${GPU_PARAMS.SCAN_SHARPENING}] > 0.0
          || p[${GPU_PARAMS.HALATION_ENABLED}] > 0.5
          || p[${GPU_PARAMS.FILM_RESOLUTION}] < 1.0
          || (p[${GPU_PARAMS.GRAIN_ENABLED}] > 0.5 && (p[${GPU_PARAMS.GRAIN_AMOUNT}] > 0.0 || p[${GPU_PARAMS.GRAIN_VIEW_MAP}] > 0.5)));
    }
    // Eight quadratic exposure knots, identical to film_grain.py. Fit can
    // hold all eight bytes per dye. Tiled zooms memoize the two needed knots
    // and their interval in one word per dye.
    // The correction preserves variance while cross-fading nested grains.
    struct GrainInterval { index: u32, t: f32, correction: f32 }
    fn grainKnot(index: u32) -> f32 {
      let x = f32(index) / 7.0;
      return x * x;
    }
    fn grainInterval(signal: f32) -> GrainInterval {
      let i = min(u32(sqrt(signal) * 7.0), 6u);
      let lo = grainKnot(i);
      let hi = grainKnot(i + 1u);
      let t = clamp((signal - lo) / (hi - lo), 0.0, 1.0);
      let rho = sqrt(grainDevelop(lo) / grainDevelop(hi));
      return GrainInterval(i, t, inverseSqrt(1.0 - 2.0 * t * (1.0 - t) * (1.0 - rho)));
    }
    // Precision is concentrated around zero. The outer ranges cover the
    // entire possible normalised Poisson coverage, including silver fog.
    fn encodeGrainKnot(value: f32) -> u32 {
      if (value < -1.5) { return u32(floor(max(0.0, (value + 3.5) * 8.0) + 0.5)); }
      if (value > 1.5) { return u32(floor(min(47.0, (value - 1.5) * 8.0) + 0.5)) + 208u; }
      return u32(sign(value) * floor(abs(value) * 64.0 + 0.5) + 112.0);
    }
    fn decodeGrainKnot(value: u32) -> f32 {
      if (value < 16u) { return f32(value) * 0.125 - 3.5; }
      if (value > 208u) { return f32(value - 208u) * 0.125 + 1.5; }
      return (f32(value) - 112.0) * (1.0 / 64.0);
    }
    fn blendGrain(interval: GrainInterval, low: f32, high: f32) -> f32 {
      return mix(low, high, interval.t) * interval.correction;
    }
    struct GrainField {
      scale: f32,
      physicalPitch: f32,
      opacity: f32,
      clumping: f32,
      edge: f32,
      gamma: vec3f,
    }
    fn grainField() -> GrainField {
      let scale = clamp(p[${GPU_PARAMS.SOURCE_PIXEL_SCALE}], 0.05, 1.0);
      let physicalPitch = filmPixelsPerMm(frameDimensions()) * (6.0 + 24.0 * p[${GPU_PARAMS.GRAIN_SIZE}]) / 1000.0;
      let silver = p[${GPU_PARAMS.GRAIN_FILM_TYPE}] > 0.5;
      let gamma = select(vec3f(1.0), vec3f(p[${GPU_PARAMS.GRAIN_GAMMA_R}],
        p[${GPU_PARAMS.GRAIN_GAMMA_G}], p[${GPU_PARAMS.GRAIN_GAMMA_B}]), scale < 0.5);
      return GrainField(scale, physicalPitch, select(0.45, 0.55, silver), select(0.12, 0.20, silver),
        select(0.25, 0.45, silver) * (1.0 - p[${GPU_PARAMS.GRAIN_SOFTNESS}]), gamma);
    }
    fn grainDevelopment(rgb: vec3f) -> vec3f {
      // HDR develops in sRGB primaries at the same exposure as SDR, before
      // their tone curves diverge. Otherwise the gain map fills with grain.
      let linear = select(rgb, acescgToSrgb(rgb) * 2.7367268, p[${GPU_PARAMS.HDR_LANE}] > 0.5);
      if (p[${GPU_PARAMS.GRAIN_FILM_TYPE}] > 0.5) {
        return vec3f(clamp(srgbEncode(clamp(lumaSrgb(linear), 0.0, 1.0)) / 0.45, 0.0, 1.0));
      }
      let c = clamp(linear, vec3f(0.0), vec3f(1.0));
      return clamp(vec3f(srgbEncode(c.r), srgbEncode(c.g), srgbEncode(c.b)) / 0.45, vec3f(0.0), vec3f(1.0));
    }
    fn grainAtKnot(field: GrainField, frame: vec2f, layer: u32, knot: u32, mid: f32) -> f32 {
      let silver = p[${GPU_PARAMS.GRAIN_FILM_TYPE}] > 0.5;
      let pitch = field.physicalPitch * select(vec3f(0.9, 1.0, 1.3)[layer], 1.0, silver);
      let salt = select(vec3u(211u, 223u, 227u)[layer], 239u, silver);
      return grainLayerNoise(frame, max(field.scale, pitch), field.scale, grainKnot(knot), salt,
        field.opacity, field.clumping, field.edge, mid, field.gamma[select(layer, 1u, silver)]);
    }
    fn readGrainKnot(slot: u32, level: u32) -> u32 {
      return (grainAtlas[slot + level / 4u] >> ((level % 4u) * 8u)) & 255u;
    }
    fn resolveGrainLayer(field: GrainField, frame: vec2i, layer: u32, signal: f32,
        slot: u32, resident: bool, mode: u32) -> f32 {
      let interval = grainInterval(signal);
      let i = interval.index;
      if (resident && mode == 0u) {
        return blendGrain(interval, decodeGrainKnot(readGrainKnot(slot, i)),
          decodeGrainKnot(readGrainKnot(slot, i + 1u)));
      }
      let bake = mode == 1u;
      let memo = resident && mode == 2u;
      // The low and high bytes sit next to two valid bits and the interval.
      // A fresh WebGPU buffer is zeroed, meaning neither endpoint is present.
      var saved = 0u;
      if (memo) { saved = grainAtlas[slot]; }
      let savedIndex = (saved >> 18u) & 7u;
      let same = savedIndex == i;
      var values = vec2u(0u);
      var valid = 0u;
      if (same) {
        values = vec2u(saved & 255u, (saved >> 8u) & 255u);
        valid = (saved >> 16u) & 3u;
      } else if (savedIndex + 1u == i && (saved & 0x20000u) != 0u) {
        values.x = (saved >> 8u) & 255u;
        valid = 1u;
      } else if (i + 1u == savedIndex && (saved & 0x10000u) != 0u) {
        values.y = saved & 255u;
        valid = 2u;
      }
      let need = select(3u, select(1u, 2u, interval.t >= 1.0), interval.t <= 0.0 || interval.t >= 1.0);
      if (bake || (valid & need) != need) {
        // A single knot evaluation site gives atlas, memo and uncached
        // delivery the same FP rounding, including at a quantization tie.
        let mid = grainCoverageStats(grainDevelop(0.5), field.opacity, field.edge).y;
        var packed = 0u;
        for (var k = select(i, 0u, bake); k < select(i + 2u, 8u, bake); k++) {
          let endpoint = k - i;
          let mask = 1u << endpoint;
          if (bake || ((need & ~valid) & mask) != 0u) {
            let value = encodeGrainKnot(grainAtKnot(field, vec2f(frame), layer, k, mid));
            if (bake) {
              packed |= value << ((k % 4u) * 8u);
              if (k % 4u == 3u) {
                grainAtlas[slot + k / 4u] = packed;
                packed = 0u;
              }
            } else {
              values[endpoint] = value;
              valid |= mask;
            }
          }
        }
      }
      if (memo) {
        let updated = values.x | (values.y << 8u) | (valid << 16u) | (i << 18u);
        if (updated != saved) { grainAtlas[slot] = updated; }
      }
      // At a clamped endpoint, the original uncached program supplied the
      // same value to both sides. Do that on hits too.
      let lo = select(values.x, values.y, interval.t >= 1.0);
      let hi = select(values.y, values.x, interval.t <= 0.0);
      return blendGrain(interval, decodeGrainKnot(lo), decodeGrainKnot(hi));
    }
    fn combineGrain(field: GrainField, rgb: vec3f, layers: vec3f, master: f32) -> vec3f {
      let signal = clamp(filmSignalFromLuma(max(filmLuma(rgb), 0.0)), 0.0, 1.0);
      var grain = layers;
      if (p[${GPU_PARAMS.GRAIN_FILM_TYPE}] < 0.5) {
        let weights = vec3f(0.2126, 0.7152, 0.0722);
        let mono = dot(layers, weights) / length(weights);
        let chroma = p[${GPU_PARAMS.GRAIN_CHROMA}] * (1.0 - 0.8 * smoothRange(0.88, 1.0, signal));
        grain = vec3f(mono) + chroma * 0.6 * (layers - vec3f(mono));
      }
      grain *= 0.37;
      let shadowWeight = pow(1.0 - signal, 2.0);
      let highlightWeight = pow(signal, 2.0);
      let midWeight = max(0.0, 1.0 - shadowWeight - highlightWeight);
      let response = shadowWeight * p[${GPU_PARAMS.GRAIN_SHADOW_RESPONSE}] + midWeight * p[${GPU_PARAMS.GRAIN_MIDTONE_RESPONSE}] + highlightWeight * p[${GPU_PARAMS.GRAIN_HIGHLIGHT_RESPONSE}];
      let coverage = min(1.0, field.physicalPitch / field.scale);
      return grain * (0.18 * p[${GPU_PARAMS.GRAIN_AMOUNT}] * master * response * coverage);
    }
    fn resolutionScatter(rgb: vec3f, blur: vec3f, loss: f32) -> vec3f {
      if (!filmModuleActive()) { return rgb; }
      let fineDetail = rgb - blur;
      let relativeDetail = max(abs(fineDetail.r), max(abs(fineDetail.g), abs(fineDetail.b)))
        / (max(abs(rgb.r), max(abs(rgb.g), abs(rgb.b))) + 0.02);
      let edgeProtection = smoothRange(0.025, 0.20, relativeDetail);
      return rgb - fineDetail * loss * 0.85 * (1.0 - edgeProtection);
    }
    fn filmStoredRgb(sample: vec4f) -> vec3f { return sample.rgb * sample.a; }
    fn sampleScannedFilm(coordinate: vec2i) -> vec3f {
      return filmStoredRgb(textureLoad(sourceTexture, boundedCoordinate(coordinate), 0));
    }
    // Matches backend/hdr_finisher/bloom.py. The spatial binding in these
    // passes is the same whole-frame map for Direct and every tile.
    fn bloomWhite() -> f32 {
      return select(1.0, 0.18, p[${GPU_PARAMS.HDR_LANE}] > 0.5);
    }
    fn bloomBrightness(rgb: vec3f) -> f32 {
      let metric = select(rgb, acescgToSrgb(rgb), p[${GPU_PARAMS.HDR_LANE}] > 0.5);
      return max(0.0, max(metric.r, max(metric.g, metric.b)));
    }
    fn bloomThreshold(rgb: vec3f) -> vec3f {
      let safe = clamp(rgb, vec3f(0.0), vec3f(64.0 * bloomWhite()));
      let threshold = p[${GPU_PARAMS.BLOOM_THRESHOLD}];
      if (threshold <= 0.0) { return safe; }
      let brightness = bloomBrightness(safe);
      let knee = 0.5 * threshold;
      let rq = clamp(brightness - threshold + knee, 0.0, 2.0 * knee);
      let soft = (rq * rq) / max(4.0 * knee, 0.000001);
      return safe * (max(soft, brightness - threshold) / max(brightness, 0.000001));
    }
    fn bloomMapAt(pixel: vec2i, frame: vec2f) -> vec3f {
      let size = vec2i(textureDimensions(spatialTexture));
      let point = (vec2f(pixel) + vec2f(0.5)) * (vec2f(size) / frame) - vec2f(0.5);
      let first = clamp(vec2i(floor(point)), vec2i(0), size - 1);
      let next = min(first + 1, size - 1);
      let t = clamp(point - vec2f(first), vec2f(0.0), vec2f(1.0));
      let a = textureLoad(spatialTexture, first, 0).rgb;
      let b = textureLoad(spatialTexture, vec2i(next.x, first.y), 0).rgb;
      let c = textureLoad(spatialTexture, vec2i(first.x, next.y), 0).rgb;
      let d = textureLoad(spatialTexture, next, 0).rgb;
      let top = a + (b - a) * t.x;
      let bottom = c + (d - c) * t.x;
      return top + (bottom - top) * t.y;
    }
    fn applyBloom(rgb: vec3f, coordinate: vec2i) -> vec3f {
      let amount = p[${GPU_PARAMS.BLOOM_AMOUNT}];
      if (amount <= 0.0) { return rgb; }
      let glow = bloomMapAt(frameCoordinate(coordinate), frameDimensions());
      return rgb + amount * (glow - bloomThreshold(rgb));
    }

    @fragment fn bloomPrefilterFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let center = vec2i(input.position.xy) * 2;
      let bound = vec2i(textureDimensions(sourceTexture)) - 1;
      var sum = vec3f(0.0);
      var total = 0.0;
      for (var y = 0; y < 2; y++) {
        for (var x = 0; x < 2; x++) {
          let sample = bloomThreshold(filmStoredRgb(textureLoad(sourceTexture, min(center + vec2i(x,y), bound), 0)));
          let weight = 1.0 / (1.0 + bloomBrightness(sample) / bloomWhite());
          sum += sample * weight;
          total += weight;
        }
      }
      return vec4f(sum / max(total, 0.000001), 1.0);
    }
    fn bloomBinomial(pixel: vec2i, axis: vec2i) -> vec4f {
      let center = pixel + pixel * axis;
      let bound = vec2i(textureDimensions(sourceTexture)) - 1;
      let weights = array<f32, 5>(0.0625, 0.25, 0.375, 0.25, 0.0625);
      var sum = vec3f(0.0);
      for (var i = 0; i < 5; i++) {
        let at = clamp(center + (i - 2) * axis, vec2i(0), bound);
        sum += textureLoad(sourceTexture, at, 0).rgb * weights[i];
      }
      return vec4f(sum, 1.0);
    }
    @fragment fn bloomAcrossFragmentMain(input: VertexOut) -> @location(0) vec4f {
      return bloomBinomial(vec2i(input.position.xy), vec2i(1, 0));
    }
    @fragment fn bloomDownFragmentMain(input: VertexOut) -> @location(0) vec4f {
      return bloomBinomial(vec2i(input.position.xy), vec2i(0, 1));
    }
    @fragment fn bloomFoldFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let at = vec2i(input.position.xy);
      var rgb = textureLoad(sourceTexture, at, 0).rgb * p[${GPU_PARAMS.BLOOM_RADIUS}];
      if (p[${GPU_PARAMS.BLOOM_AMOUNT}] > 0.0) {
        rgb += bloomMapAt(at, vec2f(textureDimensions(sourceTexture)));
      }
      return vec4f(rgb, 1.0);
    }

    // Alpha zero means Halation returned its diagnostic map. The entry
    // points share this and the stock stage, whether the atlas is resident
    // or the same knots are evaluated on demand for delivery or a miss.
    fn filmAfterHalation(coordinate: vec2i) -> vec4f {
      var rgb = sampleFilm(coordinate);
      var spatial = vec4f(0.0);
      if (p[${GPU_PARAMS.HALATION_ENABLED}] > 0.5) {
        spatial = sampleSpatialTexel((vec2f(coordinate) + vec2f(0.5)) / spatialScale());
      }
      if (p[${GPU_PARAMS.HALATION_ENABLED}] > 0.5) {
        let halationRadius = filmPhysicalOffset(p[${GPU_PARAMS.HALATION_RADIUS}], 256);
        let edgeRadius = clamp(halationRadius / 4, 1, 16);
        let edgeSource = halationEdgeSource(coordinate, 0.75, edgeRadius);
        let haloY = max(spatial.a - edgeSource * 0.15, 0.0);
        let angle = radians(45.0 * p[${GPU_PARAMS.HALATION_HUE}]);
        // Base-reflected light re-exposes mostly the red layer (_halation_tint).
        let warm = vec3f(1.0, 0.30 + 0.20 * sin(angle), 0.08 * max(-sin(angle), 0.0));
        let warmY = lumaSrgb(warm);
        let canonicalTintSrgb = mix(vec3f(warmY), warm, clamp(p[${GPU_PARAMS.HALATION_SATURATION}], 0.0, 1.0));
        let tint = select(canonicalTintSrgb, srgbToAcescg(canonicalTintSrgb), p[${GPU_PARAMS.HDR_LANE}] > 0.5);
        // The map's white sits at SDR white in either lane (adjustments.py
        // _apply_halation): 0.18 / (100 / 203) in HDR scene values.
        if (p[${GPU_PARAMS.HALATION_VIEW_MAP}] > 0.5) {
          return vec4f(vec3f(clamp(filmSignalFromLuma(haloY), 0.0, 1.0) * select(1.0, 0.18 / (100.0 / 203.0), p[${GPU_PARAMS.HDR_LANE}] > 0.5)), 0.0);
        }
        rgb += haloY * tint * (0.42 * p[${GPU_PARAMS.HALATION_AMOUNT}]);
      }

      return vec4f(rgb, 1.0);
    }
    fn filmAfterGrain(rgb: vec3f, stops: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.FILM_STOCK_SLOT}] > 0.5) {
        return filmStockStage(rgb, -0.3010299956639812 * stops);
      }
      return rgb * exp2(stops);
    }
    // Neutral's ideal paper can put a saturated HDR colour exactly on an
    // sRGB boundary. Independent ACES half-float rounding then creates colour
    // in the nearly empty channel. Choose a nearby representable ACES triplet
    // by its sRGB error; the texture format, allocation and limits stay fixed.
    fn filmHalfPrecision(rgb: vec3f) -> vec3f {
      if (p[${GPU_PARAMS.HDR_LANE}] < 0.5 || p[${GPU_PARAMS.FILM_STOCK_SLOT}] < 0.5) { return rgb; }
      let base = (u32(p[${GPU_PARAMS.FILM_STOCK_SLOT}] + 0.5) - 1u) * ${FILM_STOCK.slotFloats}u;
      if (filmStock[base + ${STOCK.SCAN_FILM}u] != 2.0) { return rgb; }
      let referenceRgb = acescgToSrgb(rgb);
      let q = quantizeToF16(rgb);
      let ulp = exp2(floor(log2(max(abs(q),vec3f(0.00006103515625))))-10.0);
      let rowR = vec3f(1.7048873310,-0.6241572745,-0.0808867739);
      let rowG = vec3f(-0.1295209353,1.1383993260,-0.0087792418);
      let rowB = vec3f(-0.0241270599,-0.1246206123,1.1488221099);
      var weakest = 0u;
      if (abs(referenceRgb.g) < abs(referenceRgb[weakest])) { weakest = 1u; }
      if (abs(referenceRgb.b) < abs(referenceRgb[weakest])) { weakest = 2u; }
      let row = select(select(rowR,rowG,weakest==1u),rowB,weakest==2u);
      // Solve the weakest channel using the smallest matrix coefficient;
      // that channel's half-float steps then give the finest correction.
      var solved = 0u;
      if (abs(row.g) < abs(row[solved])) { solved = 1u; }
      if (abs(row.b) < abs(row[solved])) { solved = 2u; }
      let a = (solved+1u)%3u; let b = (solved+2u)%3u;
      let weights = 1.0/max(abs(referenceRgb),vec3f(0.00001));
      var best = q;
      let initialDelta = acescgToSrgb(q)-referenceRgb;
      var error = dot(initialDelta*initialDelta,weights);
      for (var x = -1; x <= 1; x++) {
        for (var y = -1; y <= 1; y++) {
          var candidate = q;
          candidate[a] = quantizeToF16(q[a]+f32(x)*ulp[a]);
          candidate[b] = quantizeToF16(q[b]+f32(y)*ulp[b]);
          candidate[solved] = quantizeToF16((referenceRgb[weakest]-row[a]*candidate[a]-row[b]*candidate[b])/row[solved]);
          let delta = acescgToSrgb(candidate)-referenceRgb;
          let score = dot(delta*delta,weights);
          if (score < error) { best = candidate; error = score; }
        }
      }
      return best;
    }
    fn storeFilm(rgb: vec3f) -> vec4f {
      var scale = 1.0;
      if (p[${GPU_PARAMS.FILM_STOCK_SLOT}] > 0.5) {
        let base = (u32(p[${GPU_PARAMS.FILM_STOCK_SLOT}]+0.5)-1u)*${FILM_STOCK.slotFloats}u;
        if (filmStock[base + ${STOCK.SCAN_FILM}u] == 2.0) {
          // Preserve extreme ideal-paper highlights before the output shoulder.
          // Only the post-negative film, scanner and Detail passes use this
          // representation. Other stocks and earlier stages retain alpha=1.
          let peak = max(max(abs(rgb.r),abs(rgb.g)),abs(rgb.b));
          scale = exp2(max(0.0,ceil(log2(max(peak/32752.0,1.0)))));
        }
      }
      return vec4f(filmHalfPrecision(rgb/scale),scale);
    }
    fn filmDiagnosticMap() -> bool {
      return filmModuleActive() && ((p[${GPU_PARAMS.HALATION_ENABLED}] > 0.5 && p[${GPU_PARAMS.HALATION_VIEW_MAP}] > 0.5)
        || (p[${GPU_PARAMS.GRAIN_ENABLED}] > 0.5 && p[${GPU_PARAMS.GRAIN_VIEW_MAP}] > 0.5));
    }
    fn scanFilm(coordinate: vec2i) -> vec3f {
      var rgb = sampleScannedFilm(coordinate);
      if (filmDiagnosticMap()) { return applyVignette(rgb, coordinate); }
      if (filmModuleActive()) {
        let sigma = 0.7 * clamp(p[${GPU_PARAMS.SOURCE_PIXEL_SCALE}], 0.05, 1.0);
        let radius = i32(floor(4.0 * sigma + 0.5));
        if (p[${GPU_PARAMS.SCAN_SHARPENING}] > 0.0 && radius > 0) {
          var blurred = vec3f(0.0);
          var total = 0.0;
          for (var y = -3; y <= 3; y += 1) {
            for (var x = -3; x <= 3; x += 1) {
              if (abs(x) > radius || abs(y) > radius) { continue; }
              let weight = exp(-0.5 * f32(x*x + y*y) / (sigma*sigma));
              blurred += sampleScannedFilm(coordinate + vec2i(x,y)) * weight;
              total += weight;
            }
          }
          rgb += p[${GPU_PARAMS.SCAN_SHARPENING}] * (rgb - blurred / total);
        }
        let original = textureLoad(overlayMaskTexture, boundedCoordinate(coordinate), 0).rgb;
        rgb = mix(original, rgb, p[${GPU_PARAMS.FILM_LOOK_STRENGTH}]);
      }
      return applyVignette(applyBloom(rgb, coordinate), coordinate);
    }
    fn applyVignette(rgb: vec3f, coordinate: vec2i) -> vec3f {
      if (p[${GPU_PARAMS.VIGNETTE_ENABLED}] < 0.5 || abs(p[${GPU_PARAMS.VIGNETTE_AMOUNT}]) < 0.000001) { return rgb; }
      let dimensions = frameDimensions();
      let center = vec2f(p[${GPU_PARAMS.VIGNETTE_CENTER_X}], p[${GPU_PARAMS.VIGNETTE_CENTER_Y}]) * max(dimensions - vec2f(1.0), vec2f(1.0));
      let scale = max(1.0, 0.5 * min(dimensions.x, dimensions.y));
      let delta = abs((vec2f(frameCoordinate(coordinate)) - center) / scale)
        / vec2f(p[${GPU_PARAMS.VIGNETTE_SCALE_X}], p[${GPU_PARAMS.VIGNETTE_SCALE_Y}]);
      let exponent = max(p[${GPU_PARAMS.VIGNETTE_ROUNDNESS}], 1.0);
      let radius = pow(pow(delta.x, exponent) + pow(delta.y, exponent), 1.0 / exponent);
      var mask = smoothRange(p[${GPU_PARAMS.VIGNETTE_MIDPOINT}], p[${GPU_PARAMS.VIGNETTE_MIDPOINT}] + p[${GPU_PARAMS.VIGNETTE_FEATHER}], radius);
      if (p[${GPU_PARAMS.VIGNETTE_AMOUNT}] < 0.0 && p[${GPU_PARAMS.VIGNETTE_HIGHLIGHT_PROTECTION}] > 0.0) {
        let highlight = smoothRange(0.55, 0.95, filmSignalFromLuma(max(filmLuma(rgb), 0.0)));
        mask *= 1.0 - highlight * p[${GPU_PARAMS.VIGNETTE_HIGHLIGHT_PROTECTION}];
      }
      return rgb * exp2(p[${GPU_PARAMS.VIGNETTE_AMOUNT}] * mask);
    }

    fn localSaturation(input: vec3f) -> vec3f {
      let y = lumaAces(input);
      let neutral = vec3f(y);
      let chroma = input - neutral;
      let maximum = max(input.r, max(input.g, input.b));
      let minimum = min(input.r, min(input.g, input.b));
      let denominator = max(max(abs(maximum), abs(minimum)), max(abs(y), 0.000001));
      let relativeChroma = clamp((maximum - minimum) / denominator, 0.0, 1.0);
      let vibranceWeight = pow(1.0 - relativeChroma, 2.0);
      return neutral + chroma * max(0.0, 1.0 + p[${MASK_PARAMS.LOCAL.VIBRANCE}] * vibranceWeight) * max(0.0, 1.0 + p[${MASK_PARAMS.LOCAL.SATURATION}]);
    }

    ${toneZonesWgsl(MASK_PARAMS.LOCAL, "localToneZones")}
    fn applyLocalGrade(input: vec3f) -> vec3f {
      let hdr = p[${MASK_PARAMS.LOCAL.HDR_LANE}] > 0.5;
      let sourceY = max(select(lumaSrgb(input), lumaAces(input), hdr), 0.00000001);
      let pivot = max(p[${MASK_PARAMS.LOCAL.CONTRAST_PIVOT}], 0.000001);
      let stops = log2(sourceY / pivot);
      let targetStops = stops * exp2(p[${MASK_PARAMS.LOCAL.CONTRAST}]) + p[${MASK_PARAMS.LOCAL.EXPOSURE}];
      var gain = pivot * exp2(clamp(targetStops, -32.0, 24.0)) / sourceY;
      if (p[${MASK_PARAMS.LOCAL.CONTRAST}] == 0.0) { gain = exp2(p[${MASK_PARAMS.LOCAL.EXPOSURE}]); }
      var rgb = input * gain;
      rgb = localToneZones(rgb, max(select(lumaSrgb(rgb), lumaAces(rgb), hdr), 0.0));
      if (hdr) {
        let offset = (p[${MASK_PARAMS.LOCAL.WHITE_BALANCE_KELVIN}] - 6500.0) / 6500.0;
        rgb *= vec3f(1.0 + offset * 0.15, 1.0 + p[${MASK_PARAMS.LOCAL.TINT}] * 0.08, 1.0 - offset * 0.15);
        rgb = localSaturation(rgb);
      } else {
        // Local export converts display-linear sRGB with CAT02. The shared
        // source transform serves a different input contract.
        var aces = vec3f(
          0.61311781290644*rgb.r + 0.34118199585562525*rgb.g + 0.04578734428233729*rgb.b,
          0.06993408230751336*rgb.r + 0.9181030375085815*rgb.g + 0.011932775530201238*rgb.b,
          0.0204629926377373*rgb.r + 0.1067686633825107*rgb.g + 0.8727159106194422*rgb.b
        );
        let offset = (p[${MASK_PARAMS.LOCAL.WHITE_BALANCE_KELVIN}] - 6500.0) / 6500.0;
        aces *= vec3f(1.0 + offset * 0.15, 1.0 + p[${MASK_PARAMS.LOCAL.TINT}] * 0.08, 1.0 - offset * 0.15);
        rgb = acescgToSrgb(localSaturation(aces));
      }
      rgb = applyHsl(rgb,hdr,false);
      // Local curves precede colour wheels and Detail, just as in export.
      rgb = applyCurvesOffset(rgb,hdr,u32(p[${MASK_PARAMS.LOCAL.CURVE_FLAGS}]),u32(p[${MASK_PARAMS.LOCAL.CURVE_OFFSET}]));
      rgb = applyColorGrading(rgb,hdr);
      // Wheels retain headroom through Detail and the local mask blend.
      return rgb;
    }

    // Log luminance needs a floor well above zero. A floor at the edge of float
    // precision makes the local neighbourhood range around any near-black sample
    // span twenty stops or more, which the sharpening halo fence reads as licence
    // for an unbounded excursion.
    const DETAIL_LUMA_FLOOR: f32 = 0.0001;
    // Absolute ceiling on how far a sharpened sample may travel past its local
    // neighbourhood. The fence stays range-relative for ordinary structure and
    // only this cap engages at high-contrast edges.
    const SHARPEN_HALO_ALLOWANCE_EV: f32 = 0.25;

    fn detailLogLuma(rgb: vec3f) -> f32 {
      let y = select(lumaSrgb(rgb), lumaAces(rgb), p[${GPU_PARAMS.HDR_LANE}] > 0.5);
      return log2(max(y, DETAIL_LUMA_FLOOR));
    }

    fn detailSharpenRadius() -> f32 {
      return max(0.30, p[${GPU_PARAMS.SHARPEN_RADIUS}] * p[${GPU_PARAMS.SOURCE_PIXEL_SCALE}]);
    }

    // Sharpen follows detail.py's three box passes, rather than a sparse
    // Gaussian. Fuse each axis in the interior; retain each pass's edge
    // clamping at the image boundary. The axes commute, including clamping.
    fn sharpenBoxRadius(sigma: f32) -> i32 {
      if (sigma < 0.35) { return 0; }
      var width = max(3, i32(floor(sqrt(4.0 * sigma * sigma + 1.0) + 0.5)));
      if (width % 2 == 0) { width += 1; }
      return width / 2;
    }

    fn sharpenTriangle(value: i32) -> f32 {
      if (value < 0) { return 0.0; }
      return f32((value + 1) * (value + 2)) * 0.5;
    }

    fn sharpenBoxWeight(offset: i32, radius: i32) -> f32 {
      let width = 2 * radius + 1;
      let index = offset + 3 * radius;
      return (sharpenTriangle(index) - 3.0 * sharpenTriangle(index - width)
        + 3.0 * sharpenTriangle(index - 2 * width) - sharpenTriangle(index - 3 * width))
        / f32(width * width * width);
    }

    // The bounded tiled route computes this once at full float precision.
    // Binding 0 is unfilterable-float and the blur still uses integer loads.
    override detailUseLogPlane: bool = false;

    @fragment fn detailLogLumaFragmentMain(input: VertexOut) -> @location(0) f32 {
      return detailLogLuma(textureLoad(sourceTexture, vec2i(input.position.xy), 0).rgb);
    }

    fn detailBoxSample(coordinate: vec2i, vertical: bool, channel: u32) -> f32 {
      if (!vertical && detailUseLogPlane) { return textureLoad(sourceTexture, coordinate, 0).r; }
      if (vertical) {
        let sample = textureLoad(sourceTexture, coordinate, 0);
        if (channel == 3u) { return sample.w + sample.z; }
        return sample[channel];
      }
      return detailLogLuma(textureLoad(spatialTexture, coordinate, 0).rgb);
    }

    fn detailBoxCount(origin: i32, samplePosition: i32, limit: i32, radius: i32) -> f32 {
      if (limit == 0) { return f32(2 * radius + 1); }
      if (samplePosition == 0) { return f32(max(0, radius - origin + 1)); }
      if (samplePosition == limit) { return f32(max(0, origin + radius - limit + 1)); }
      return select(0.0, 1.0, abs(samplePosition - origin) <= radius);
    }

    fn detailBoxBlur(coordinate: vec2i, sigma: f32, vertical: bool, channel: u32) -> f32 {
      let radius = sharpenBoxRadius(sigma);
      if (radius == 0) { return detailBoxSample(coordinate, vertical, channel); }
      let step = select(vec2i(1, 0), vec2i(0, 1), vertical);
      let bound = detailNativeDimensions() - vec2i(1);
      let position = select(coordinate.x, coordinate.y, vertical);
      let limit = select(bound.x, bound.y, vertical);
      let frame = frameCoordinate(coordinate);
      let size = frameDimensions();
      let framePosition = select(frame.x, frame.y, vertical);
      let frameLimit = i32(select(size.x, size.y, vertical)) - 1;
      var total = 0.0;
      // Only the picture's own edge needs the slow path. A tile's inner edge
      // lies in its halo, outside the pixels the tile can keep.
      if (framePosition < 3 * radius || framePosition + 3 * radius > frameLimit) {
        // Extending the original image once is different from clamping after
        // each box. This small boundary strip retains the reference's order.
        // Count the first two clamped passes at each intermediate texel,
        // then apply the final box. Quadratic work avoids a cubic edge strip
        // for Texture's wider native-resolution support.
        for (var middle = max(0, position - 2 * radius); middle <= min(limit, position + 2 * radius); middle++) {
          var count = 0.0;
          for (var first = max(0, position - radius); first <= min(limit, position + radius); first++) {
            count += detailBoxCount(position, first, limit, radius)
              * detailBoxCount(first, middle, limit, radius);
          }
          var last = 0.0;
          for (var sample = max(0, middle - radius); sample <= min(limit, middle + radius); sample++) {
            last += detailBoxSample(coordinate + (sample - position) * step, vertical, channel)
              * detailBoxCount(middle, sample, limit, radius);
          }
          total += count * last;
        }
        let width = 2 * radius + 1;
        return total / f32(width * width * width);
      }
      if (radius == 1) {
        for (var index = 0; index < 7; index++) {
          let tap = index - 3;
          // Use the original division, not a rounded reciprocal.
          let weight = array<f32,7>(1, 3, 6, 7, 6, 3, 1)[index] / 27.0;
          total += detailBoxSample(clamp(coordinate + tap * step, vec2i(0), bound), vertical, channel) * weight;
        }
        return total;
      }
      for (var offset = -3 * radius; offset <= 3 * radius; offset++) {
        total += detailBoxSample(clamp(coordinate + offset * step, vec2i(0), bound), vertical, channel) * sharpenBoxWeight(offset, radius);
      }
      return total;
    }

    fn sharpenBlur(coordinate: vec2i, sigma: f32, vertical: bool) -> f32 {
      return detailBoxBlur(coordinate, sigma, vertical, 3u);
    }

    fn packSharpenBand(fine: f32, coarse: f32, sharpen: f32) -> vec4f {
      // The unused Clarity channel carries the Sharpen remainder, avoiding
      // half-float log-luminance rounding before threshold qualification.
      let high = unpack2x16float(pack2x16float(vec2f(sharpen, 0.0))).x;
      return vec4f(fine, coarse, sharpen - high, high);
    }

    fn splitDetailLuma(value: f32) -> vec2f {
      let high = quantizeToF16(value);
      return vec2f(high, value - high);
    }

    override detailCompositeLog: bool = false;

    fn detailLocalExtrema(coordinate: vec2i) -> vec2f {
      let dimensions = validTileDimensions();
      var minimum = 1000000.0;
      var maximum = -1000000.0;
      for (var y: i32 = -1; y <= 1; y = y + 1) {
        for (var x: i32 = -1; x <= 1; x = x + 1) {
          let sampleCoordinate = clamp(coordinate + vec2i(x, y), vec2i(0), dimensions - vec2i(1));
          var value: f32;
          if (detailCompositeLog) {
            value = textureLoad(hslSelection, sampleCoordinate, 0, 0).r;
          } else {
            value = detailLogLuma(textureLoad(sourceTexture, sampleCoordinate, 0).rgb);
          }
          minimum = min(minimum, value);
          maximum = max(maximum, value);
        }
      }
      return vec2f(minimum, maximum);
    }

    fn applyDetailSharpen(coordinate: vec2i, adjusted: f32, edge: f32, amount: f32, threshold: f32) -> f32 {
      let qualification = select(smoothRange(threshold, threshold + 0.04, abs(edge)), 1.0, threshold <= 0.000001);
      let correction = edge * qualification * amount;
      if (correction == 0.0) { return adjusted; }
      let extrema = detailLocalExtrema(coordinate);
      let allowance = min(0.12 * (extrema.y - extrema.x), SHARPEN_HALO_ALLOWANCE_EV);
      // Don't clamp contrast already added by Texture or Clarity. Sharpen
      // can move it toward the fence, but not farther outside it.
      return clamp(adjusted + correction, min(adjusted, extrema.x - allowance), max(adjusted, extrema.y + allowance));
    }

    // Fixed native half-grid. Edge cells replicate within the actual frame.
    fn detailPyramidOrigin() -> vec2i {
      return vec2i(i32(p[${GPU_PARAMS.TILE_ORIGIN_X}]), i32(p[${GPU_PARAMS.TILE_ORIGIN_Y}]));
    }

    fn detailNativeDimensions() -> vec2i {
      let extent = vec2i(i32(p[${GPU_PARAMS.TILE_VALID_WIDTH}]), i32(p[${GPU_PARAMS.TILE_VALID_HEIGHT}]));
      if (all(extent > vec2i(0))) { return extent; }
      return vec2i(frameDimensions());
    }

    fn detailCompactLimit() -> vec2i {
      return (detailPyramidOrigin() + detailNativeDimensions() + vec2i(1)) / 2
        - detailPyramidOrigin() / 2 - vec2i(1);
    }

    @fragment fn detailPyramidPoolFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let origin = detailPyramidOrigin();
      let pixel = (vec2i(input.position.xy) + origin / 2) * 2 - origin;
      let limit = validTileDimensions() - vec2i(1);
      var total = 0.0;
      for (var y = 0; y < 2; y++) {
        for (var x = 0; x < 2; x++) {
          total += detailLogLuma(textureLoad(sourceTexture, clamp(pixel + vec2i(x,y), vec2i(0), limit), 0).rgb);
        }
      }
      return vec4f(splitDetailLuma(total * 0.25), 0.0, 1.0);
    }

    // Two short separable filters. The fine kernel is [1,2,1]/4; the
    // broader one is a normalized discrete Gaussian, sigma 2 half texels.
    const TEX_BLUR = array<f32,5>(0.20416369, 0.18017382, 0.12383154, 0.06628225, 0.02763055);

    @fragment fn textureCompactHorizontal(input: VertexOut) -> @location(0) vec4f {
      let q = vec2i(input.position.xy);
      let limit = detailCompactLimit();
      let middle = textureLoad(sourceTexture, q, 0);
      let center = middle.x + middle.y;
      var coarse = 0.0;
      var fine = 0.0;
      var low = 0.0;
      var high = 0.0;
      for (var tap = 1; tap <= 4; tap++) {
        let d = vec2i(tap,0);
        let l = textureLoad(sourceTexture, max(q-d, vec2i(0)), 0);
        let r = textureLoad(sourceTexture, min(q+d, limit), 0);
        let a = (l.x - middle.x) + (l.y - middle.y);
        let b = (r.x - middle.x) + (r.y - middle.y);
        if (tap == 1) { fine = 0.25 * (a + b); }
        coarse += (a + b) * TEX_BLUR[tap];
        low = min(low, min(a, b));
        high = max(high, max(a, b));
      }
      // Half precision fine is adequate here because both branches use it
      // as a common reference. The difference is stored before rounding.
      return vec4f(center + fine, coarse - fine, low - fine, high - fine);
    }

    @fragment fn textureCompactVertical(input: VertexOut) -> @location(0) vec4f {
      let q = vec2i(input.position.xy);
      let limit = detailCompactLimit();
      let middle = textureLoad(sourceTexture, q, 0);
      var fine = 0.0;
      var coarse = middle.y * TEX_BLUR[0];
      var low = middle.z;
      var high = middle.w;
      for (var tap = 1; tap <= 4; tap++) {
        let d = vec2i(0,tap);
        let a = textureLoad(sourceTexture, max(q-d, vec2i(0)), 0);
        let b = textureLoad(sourceTexture, min(q+d, limit), 0);
        let af = a.x - middle.x;
        let bf = b.x - middle.x;
        if (tap == 1) { fine = 0.25 * (af + bf); }
        coarse += (af + a.y + bf + b.y) * TEX_BLUR[tap];
        low = min(low, min(af + a.z, bf + b.z));
        high = max(high, max(af + a.w, bf + b.w));
      }
      // Use the full support of pooled cell means, not isolated noisy
      // native maxima or a gradient that can miss a symmetric wire.
      let edges = 1.0 - smoothstep(0.80, 2.00, high - low);
      let band = clamp(fine - coarse, -0.12, 0.12);
      let noise = smoothstep(0.003, 0.016, abs(band));
      let shadow = mix(0.35, 1.0, smoothstep(-9.0, -5.0, middle.x + fine));
      return vec4f(band * edges * noise * shadow, band * edges, 0.0, 1.0);
    }

    fn textureCompactSample(coordinate: vec2i) -> vec2f {
      let origin = detailPyramidOrigin();
      let grid = (vec2f(coordinate + origin % 2) + 0.5) * 0.5 - 0.5;
      let valid = clamp(grid, vec2f(0), vec2f(detailCompactLimit()));
      let uv = (valid + 0.5) / vec2f(textureDimensions(spatialTexture));
      return textureSampleLevel(spatialTexture, spatialSampler, uv, 0.0).xy;
    }

    override detailUsePyramid: bool = false;
    const DETAIL_SIZE_TEXTURE_GAIN: f32 = 0.865;
    const DETAIL_SIZE_CLARITY_GAIN: f32 = 1.52;
    const DETAIL_SIZE_CLARITY_SMOOTH: f32 = 0.70;
    const DETAIL_SIZE_SMOOTH_OVERLAP: f32 = 0.30;
    const DETAIL_SIZE_CLARITY_RANGE: f32 = 0.87;
    const DETAIL_SIZE_TEX_COARSE = array<f32,8>(0.1631685191, 0.1501274951, 0.1169315854, 0.0770994307, 0.0430346462, 0.0203344784, 0.0081338389, 0.0027542657);
    const DETAIL_SIZE_TEX_FINE = array<f32,3>(0.375, 0.25, 0.0625);

    fn detailSizeRangeWeight(diff: f32) -> f32 {
      let d = diff / DETAIL_SIZE_CLARITY_RANGE;
      let d2 = d * d;
      return exp(-0.5 * d2 * d2);
    }

    fn detailClarityGain(amount: f32, textureAmount: f32) -> f32 {
      let smoothingGain = DETAIL_SIZE_CLARITY_SMOOTH * (1.0 - DETAIL_SIZE_SMOOTH_OVERLAP * max(0.0, -textureAmount));
      return select(smoothingGain, DETAIL_SIZE_CLARITY_GAIN, amount > 0.0);
    }

    fn detailQuarterLimit() -> vec2i {
      let xy = detailPyramidOrigin();
      return (xy + detailNativeDimensions() + vec2i(3)) / 4 - xy / 4 - vec2i(1);
    }

    @fragment fn detailQuarterPool(input: VertexOut) -> @location(0) vec4f {
      let xy = detailPyramidOrigin();
      let pixel = (vec2i(input.position.xy) + xy / 4) * 4 - xy;
      let limit = detailNativeDimensions() - vec2i(1);
      let center = detailLogLuma(textureLoad(sourceTexture, clamp(pixel + vec2i(1), vec2i(0), limit), 0).rgb);
      var total = 0.0;
      var weightSum = 0.0;
      for (var y = 0; y < 4; y++) {
        for (var x = 0; x < 4; x++) {
          let d = detailLogLuma(textureLoad(sourceTexture, clamp(pixel + vec2i(x,y), vec2i(0), limit), 0).rgb) - center;
          let w = detailSizeRangeWeight(d);
          total += w * d;
          weightSum += w;
        }
      }
      return vec4f(splitDetailLuma(center + total / weightSum), 0.0, 0.0);
    }

    override detailOctaveStride: i32 = 1;
    @fragment fn detailQuarterOctave(input: VertexOut) -> @location(0) vec4f {
      let q = vec2i(input.position.xy);
      let middle = textureLoad(sourceTexture, q, 0);
      let limit = detailQuarterLimit();
      var total = 0.0;
      var weightSum = 0.25;
      for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
          if (x == 0 && y == 0) { continue; }
          let n = textureLoad(sourceTexture, clamp(q + detailOctaveStride * vec2i(x,y), vec2i(0), limit), 0);
          let d = (n.x - middle.x) + (n.y - middle.y);
          let w = select(0.125, 0.0625, x != 0 && y != 0) * detailSizeRangeWeight(d);
          total += w * (d + (n.z - middle.z));
          weightSum += w;
        }
      }
      return vec4f(middle.xy, middle.z + total / weightSum, 0.0);
    }

    fn detailSizeClarity(coordinate: vec2i, logY: f32) -> f32 {
      let grid = (vec2f(coordinate + detailPyramidOrigin() % 4) + 0.5) * 0.25 - 0.5;
      let low = vec2i(floor(grid));
      let f = fract(grid);
      let limit = detailQuarterLimit();
      var total = 0.0;
      var weightSum = 0.0;
      for (var y = 0; y < 2; y++) {
        for (var x = 0; x < 2; x++) {
          let v = textureLoad(overlayMaskTexture, clamp(low + vec2i(x,y), vec2i(0), limit), 0);
          let w = select(1.0-f.x, f.x, x == 1) * select(1.0-f.y, f.y, y == 1)
            * detailSizeRangeWeight(1.25 * ((v.x - logY) + v.y));
          total -= w * v.z;
          weightSum += w;
        }
      }
      return total / max(0.001, weightSum);
    }

    fn detailTextureX(coordinate: vec2i) -> vec2f {
      let limit = detailNativeDimensions() - vec2i(1);
      let center = detailBoxSample(coordinate, false, 3u);
      var fine = 0.0;
      var coarse = 0.0;
      for (var i = 1; i <= 7; i++) {
        let d = vec2i(i, 0);
        let a = detailBoxSample(max(coordinate-d, vec2i(0)), false, 3u) - center;
        let b = detailBoxSample(min(coordinate+d, limit), false, 3u) - center;
        if (i <= 2) { fine += (a+b) * DETAIL_SIZE_TEX_FINE[i]; }
        coarse += (a+b) * DETAIL_SIZE_TEX_COARSE[i];
      }
      return vec2f(center + fine, coarse - fine);
    }

    fn detailTextureY(coordinate: vec2i) -> f32 {
      let limit = detailNativeDimensions() - vec2i(1);
      let center = textureLoad(sourceTexture, coordinate, 0).xy;
      var fine = 0.0;
      var coarse = center.y * DETAIL_SIZE_TEX_COARSE[0];
      for (var i = 1; i <= 7; i++) {
        let d = vec2i(0, i);
        let a = textureLoad(sourceTexture, max(coordinate-d, vec2i(0)), 0).xy;
        let b = textureLoad(sourceTexture, min(coordinate+d, limit), 0).xy;
        let pair = (a.x-center.x) + (b.x-center.x);
        if (i <= 2) { fine += pair * DETAIL_SIZE_TEX_FINE[i]; }
        coarse += (pair + a.y + b.y) * DETAIL_SIZE_TEX_COARSE[i];
      }
      return fine - coarse;
    }

    fn detailHorizontalPacked(coordinate: vec2i, sharpen: f32, texture: bool) -> vec4f {
      let s = packSharpenBand(0.0, 0.0, sharpen);
      if (!texture) { return s; }
      return vec4f(detailTextureX(coordinate), s.zw);
    }

    fn detailPacked(coordinate: vec2i, sharpen: f32, texture: bool, clarity: bool) -> vec4f {
      var bands = vec2f(0.0);
      if (detailUsePyramid && texture) {
        bands = vec2f(detailTextureY(coordinate), textureCompactSample(coordinate).y);
      }
      if (clarity) {
        let logY = detailLogLuma(textureLoad(hslSelection, coordinate, 0, 0).rgb);
        return vec4f(bands, detailSizeClarity(coordinate, logY), sharpen);
      }
      return packSharpenBand(bands.x, bands.y, sharpen);
    }

    @fragment fn detailHorizontalFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = vec2i(input.position.xy);
      var sharpen = 0.0;
      if (p[${GPU_PARAMS.SHARPEN_AMOUNT}] > 0.000001) { sharpen = sharpenBlur(coordinate, detailSharpenRadius(), false); }
      return detailHorizontalPacked(coordinate, sharpen, abs(p[${GPU_PARAMS.TEXTURE_AMOUNT}]) > 0.000001);
    }

    @fragment fn detailVerticalFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = vec2i(input.position.xy);
      var sharpen = 0.0;
      if (p[${GPU_PARAMS.SHARPEN_AMOUNT}] > 0.000001) { sharpen = sharpenBlur(coordinate, detailSharpenRadius(), true); }
      return detailPacked(coordinate, sharpen, abs(p[${GPU_PARAMS.TEXTURE_AMOUNT}]) > 0.000001,
        abs(p[${GPU_PARAMS.CLARITY_AMOUNT}]) > 0.000001);
    }

    @fragment fn detailCompositeFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = vec2u(validTileDimensions());
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), vec2i(dimensions) - vec2i(1));
      let source = textureLoad(sourceTexture, coordinate, 0).rgb;
      let blurred = textureLoad(spatialTexture, coordinate, 0);
      let sourceY = max(select(lumaSrgb(source), lumaAces(source), p[${GPU_PARAMS.HDR_LANE}] > 0.5), DETAIL_LUMA_FLOOR);
      let logY = log2(sourceY);
      var adjusted = logY;
      if (abs(p[${GPU_PARAMS.TEXTURE_AMOUNT}]) > 0.000001) {
        let amount = p[${GPU_PARAMS.TEXTURE_AMOUNT}];
        adjusted += select(blurred.y, blurred.x * DETAIL_SIZE_TEXTURE_GAIN, amount > 0.0) * amount;
      }
      if (abs(p[${GPU_PARAMS.CLARITY_AMOUNT}]) > 0.000001) {
        let amount = p[${GPU_PARAMS.CLARITY_AMOUNT}];
        adjusted += blurred.z * amount * detailClarityGain(amount, p[${GPU_PARAMS.TEXTURE_AMOUNT}]);
      }
      if (p[${GPU_PARAMS.SHARPEN_AMOUNT}] > 0.000001) {
        let edge = logY - (blurred.w + select(blurred.z, 0.0, abs(p[${GPU_PARAMS.CLARITY_AMOUNT}]) > 0.000001));
        adjusted = applyDetailSharpen(coordinate, adjusted, edge, p[${GPU_PARAMS.SHARPEN_AMOUNT}], p[${GPU_PARAMS.SHARPEN_THRESHOLD}]);
      }
      let delta = clamp(adjusted - logY, -16.0, 16.0);
      if (abs(delta) <= 0.0000001) { return vec4f(source, 1.0); }
      var result = source * exp2(delta);
      // Preserve SDR headroom until Film Look and the final output ceiling.
      return vec4f(result, 1.0);
    }

    fn localSharpenRadius() -> f32 {
      return max(0.30, p[${MASK_PARAMS.LOCAL.SHARPEN_RADIUS}] * p[${MASK_PARAMS.LOCAL.SOURCE_PIXEL_SCALE}]);
    }

    @fragment fn localDetailHorizontalFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = vec2i(input.position.xy);
      var sharpen = 0.0;
      if (p[${MASK_PARAMS.LOCAL.SHARPEN_AMOUNT}] > 0.000001) { sharpen = sharpenBlur(coordinate, localSharpenRadius(), false); }
      return detailHorizontalPacked(coordinate, sharpen, abs(p[${MASK_PARAMS.LOCAL.TEXTURE_AMOUNT}]) > 0.000001);
    }

    @fragment fn localDetailVerticalFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = vec2i(input.position.xy);
      var sharpen = 0.0;
      if (p[${MASK_PARAMS.LOCAL.SHARPEN_AMOUNT}] > 0.000001) { sharpen = sharpenBlur(coordinate, localSharpenRadius(), true); }
      return detailPacked(coordinate, sharpen, abs(p[${MASK_PARAMS.LOCAL.TEXTURE_AMOUNT}]) > 0.000001,
        abs(p[${MASK_PARAMS.LOCAL.CLARITY_AMOUNT}]) > 0.000001);
    }

    @fragment fn localDetailCompositeFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = vec2u(validTileDimensions());
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), vec2i(dimensions) - vec2i(1));
      let source = textureLoad(sourceTexture, coordinate, 0).rgb;
      let blurred = textureLoad(spatialTexture, coordinate, 0);
      let sourceY = max(select(lumaSrgb(source), lumaAces(source), p[${MASK_PARAMS.LOCAL.HDR_LANE}] > 0.5), DETAIL_LUMA_FLOOR);
      let logY = log2(sourceY);
      var adjusted = logY;
      if (abs(p[${MASK_PARAMS.LOCAL.TEXTURE_AMOUNT}]) > 0.000001) {
        let amount = p[${MASK_PARAMS.LOCAL.TEXTURE_AMOUNT}];
        adjusted += select(blurred.y, blurred.x * DETAIL_SIZE_TEXTURE_GAIN, amount > 0.0) * amount;
      }
      if (abs(p[${MASK_PARAMS.LOCAL.CLARITY_AMOUNT}]) > 0.000001) {
        let amount = p[${MASK_PARAMS.LOCAL.CLARITY_AMOUNT}];
        adjusted += blurred.z * amount * detailClarityGain(amount, p[${MASK_PARAMS.LOCAL.TEXTURE_AMOUNT}]);
      }
      if (p[${MASK_PARAMS.LOCAL.SHARPEN_AMOUNT}] > 0.000001) {
        let edge = logY - (blurred.w + select(blurred.z, 0.0, abs(p[${MASK_PARAMS.LOCAL.CLARITY_AMOUNT}]) > 0.000001));
        adjusted = applyDetailSharpen(coordinate, adjusted, edge, p[${MASK_PARAMS.LOCAL.SHARPEN_AMOUNT}], p[${MASK_PARAMS.LOCAL.SHARPEN_THRESHOLD}]);
      }
      let delta = clamp(adjusted - logY, -16.0, 16.0);
      if (abs(delta) <= 0.0000001) { return vec4f(source, 1.0); }
      var result = source * exp2(delta);
      // Preserve SDR headroom until Film Look and the final output ceiling.
      return vec4f(result, 1.0);
    }

    // Denoise's Show noise view. The difference is taken after a fixed display
    // transform (lane exposure, a simple shoulder, a 2.2 gamma) so shadow noise
    // reads about as strongly as it looks, and so the view is independent of
    // every other grade setting. Mid gray is "nothing removed".
    // Mirrors NOISE_VIEW_INDEX in the JS above.
    const NOISE_VIEW_INDEX: u32 = ${GPU_PARAMS.NOISE_VIEW}u;
    const NOISE_VIEW_GAIN: f32 = 6.0;
    fn noiseViewEncode(rgb: vec3f) -> vec3f {
      let exposed = max(rgb * exp2(p[${GPU_PARAMS.EXPOSURE}]), vec3f(0.0));
      return pow(exposed / (vec3f(1.0) + exposed), vec3f(1.0 / 2.2));
    }
    fn noiseViewActive() -> bool {
      return arrayLength(&p) > NOISE_VIEW_INDEX && p[NOISE_VIEW_INDEX] > 0.5;
    }

    @fragment fn baseFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = textureDimensions(sourceTexture);
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), vec2i(dimensions) - vec2i(1));
      let source = textureLoad(sourceTexture, coordinate, 0).rgb;
      if (noiseViewActive()) {
        // 1: the original is bound as the source and the denoised picture as
        // the overlay. 2: Denoise produced nothing for this frame, so nothing
        // was removed and the view is flat.
        if (p[NOISE_VIEW_INDEX] > 1.5) { return vec4f(vec3f(0.5), 1.0); }
        let denoised = textureLoad(overlayMaskTexture, coordinate, 0).rgb;
        let removed = noiseViewEncode(source) - noiseViewEncode(denoised);
        return vec4f(clamp(vec3f(0.5) + removed * NOISE_VIEW_GAIN, vec3f(0.0), vec3f(1.0)), 1.0);
      }
      if (blackAndWhiteNeedsGuide()) {
        blackAndWhiteGuideSource = blackAndWhiteLatticeMean(sourceTexture, coordinate, validTileDimensions());
      }
      if (p[${GPU_PARAMS.HSL_SHARED_SELECTION}] > 2.5) {
        hslMapFrame = frameDimensions();
        hslMapPixel = frameCoordinate(coordinate);
      }
      if (p[${GPU_PARAMS.HDR_LANE}] > 0.5) { return vec4f(renderHdrBase(source), 1.0); }
      return vec4f(renderSdrBase(source), 1.0);
    }

    // Each lane grades one native texel, storing just its f32 guide.
    // Threads sharing a frame-aligned chroma cell pool relative a/L,b/L in
    // workgroup memory. A partial cell averages its actual pixels only.
    @group(1) @binding(0) var hslNativeGuide: texture_storage_2d<r32float,write>;
    @group(1) @binding(1) var hslRawChroma: texture_storage_2d<rg32float,write>;
    @group(1) @binding(2) var<storage,read> hslSeed: array<f32>;
    var<workgroup> hslAb: array<vec3f,64>;
    @compute @workgroup_size(64) fn hslFieldsComputeMain(
      @builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32
    ) {
      let size = vec2i(i32(hslSeed[0]), i32(hslSeed[1]));
      let origin = vec2i(i32(hslSeed[2]), i32(hslSeed[3]));
      let cell = u32(hslSeed[4]);
      let area = cell * cell;
      let cellsPerGroup = 64u / area;
      let inCell = lane % area;
      let localCell = vec2i(i32(group.x * cellsPerGroup + lane / area), i32(group.y));
      let frameCell = localCell + origin / i32(cell);
      let coordinate = frameCell * i32(cell) + vec2i(i32(inCell % cell), i32(inCell / cell)) - origin;
      let valid = lane < cellsPerGroup * area && localCell.x < i32(hslSeed[5]);
      hslAb[lane] = vec3f(0.);
      if (valid && all(coordinate >= vec2i(0)) && all(coordinate < size)) {
        let source = textureLoad(sourceTexture, coordinate, 0).rgb;
        if (blackAndWhiteNeedsGuide()) {
          blackAndWhiteGuideSource = blackAndWhiteLatticeMean(sourceTexture, coordinate, size);
        }
        var rgb: vec3f;
        if (p[${GPU_PARAMS.HDR_LANE}] > .5) { rgb = acescgToSrgb(renderHdrBeforeHsl(source)); }
        else { rgb = renderSdrBeforeHsl(source); }
        let fields = hslSelectionFields(rgb);
        textureStore(hslNativeGuide, coordinate, vec4f(fields.z));
        hslAb[lane] = vec3f(fields.xy, 1.);
      }
      workgroupBarrier();
      if (valid && inCell == 0u) {
        var sums = vec3f(0.);
        for (var j = 0u; j < area; j++) { sums += hslAb[lane+j]; }
        textureStore(hslRawChroma, localCell, vec4f(sums.xy / max(1., sums.z), 0., 0.));
      }
    }

    fn hslGlobalLabAt(coordinate: vec2i, size: vec2i) -> vec3f {
      let source = textureLoad(sourceTexture, coordinate, 0).rgb;
      if (blackAndWhiteNeedsGuide()) {
        blackAndWhiteGuideSource = blackAndWhiteLatticeMean(sourceTexture, coordinate, size);
      }
      if (p[${GPU_PARAMS.HDR_LANE}] > 0.5) { return hslLab(acescgToSrgb(renderHdrBeforeHsl(source))); }
      return hslLab(renderSdrBeforeHsl(source));
    }
    fn hslSharpWeight(v: vec3f, at: u32) -> f32 {
      return hslHueWeight(degrees(atan2(v.z,v.y)), at, false).x * hslNeutral(v.x,length(v.yz),true);
    }

    @group(1) @binding(3) var hslFeatherOutput: texture_storage_2d_array<r32float, write>;
    @group(1) @binding(4) var hslFeatherInput: texture_2d_array<f32>;
    @compute @workgroup_size(8,8) fn hslFeatherSeed(@builtin(global_invocation_id) id: vec3u) {
      let size = vec2i(textureDimensions(hslFeatherOutput));
      let coordinate = vec2i(id.xy);
      if (any(coordinate >= size)) { return; }
      let at = hslChannelOffset(id.z);
      if (p[at+7u] <= 0.0) { return; }
      textureStore(hslFeatherOutput, coordinate, i32(id.z), vec4f(hslSharpWeight(hslGlobalLabAt(coordinate,size),at)));
    }
    fn hslBlurFeather(id: vec3u, axis: vec2i) {
      let size = vec2i(textureDimensions(hslFeatherOutput));
      let xy = vec2i(id.xy);
      if (any(xy >= size)) { return; }
      let radius = p[hslChannelOffset(id.z) + 7u] * p[${GPU_PARAMS.SOURCE_PIXEL_SCALE}];
      if (radius <= 0.0) { return; }
      var sum = textureLoad(hslFeatherInput, xy, i32(id.z), 0).x;
      let reach = i32(ceil(radius));
      for (var d=1; d<=reach; d++) {
        let weight = min(1.0, radius - f32(d - 1));
        let lo = clamp(xy-d*axis, vec2i(0), size-1);
        let hi = clamp(xy+d*axis, vec2i(0), size-1);
        sum += weight * (textureLoad(hslFeatherInput,lo,i32(id.z),0).x + textureLoad(hslFeatherInput,hi,i32(id.z),0).x);
      }
      let mixIn = select(1.0, min(1.0,radius), axis.y != 0);
      textureStore(hslFeatherOutput, xy, i32(id.z), vec4f(sum / (1.0+2.0*radius) * mixIn));
    }
    @compute @workgroup_size(8,8) fn hslFeatherHorizontal(@builtin(global_invocation_id) id: vec3u) {
      hslBlurFeather(id,vec2i(1,0));
    }
    @compute @workgroup_size(8,8) fn hslFeatherVertical(@builtin(global_invocation_id) id: vec3u) {
      hslBlurFeather(id,vec2i(0,1));
    }

    // Optional readout samples the actual base-pass weight at visible native
    // coordinates. No extra selection computation on ordinary picture renders.
    @group(1) @binding(5) var<storage,read> hslReadout: array<u32>;
    @group(1) @binding(6) var<storage,read_write> hslAlpha: array<u32>;
    @compute @workgroup_size(8,8) fn hslOverlayCompute(@builtin(global_invocation_id) id: vec3u) {
      if (id.x >= hslReadout[0] || id.y >= hslReadout[1]) { return; }
      let index = vec2u(hslReadout[2],hslReadout[3]) + id.xy;
      let pos = vec2u(hslReadout[4],hslReadout[5]) + index*hslReadout[6];
      let sourceOrigin = vec2u(hslReadout[7],hslReadout[8]);
      let k = hslReadout[10];
      let at = hslChannelOffset(k);
      let v = hslGlobalLabAt(vec2i(pos-sourceOrigin),validTileDimensions());
      if (p[${GPU_PARAMS.HSL_SHARED_SELECTION}] > 2.5) {
        hslMapFrame = frameDimensions();
        hslMapPixel = vec2i(pos);
      }
      let w = hslCoverage(hslSharpWeight(v,at),k,at) * p[at+5u];
      hslAlpha[index.y*hslReadout[9]+index.x] = u32(round(w * 115.0));
    }

    // A Local hue-mask leaf: lane 0 of the bound shared selection, written into
    // a mask texture. TILE_ORIGIN is the selection region's offset inside the
    // mask (one band of a large frame); HSL_SHARED_SELECTION 2 inverts.
    @fragment fn hslMaskFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = vec2i(input.position.xy)
        - vec2i(i32(p[${GPU_PARAMS.TILE_ORIGIN_X}]), i32(p[${GPU_PARAMS.TILE_ORIGIN_Y}]));
      var coverage = textureLoad(hslSelection, coordinate, 0, 0).x;
      if (p[${GPU_PARAMS.HSL_SHARED_SELECTION}] > 1.5) { coverage = 1.0 - coverage; }
      return vec4f(coverage, 0.0, 0.0, 1.0);
    }

    // Where a pass's pixel falls in its mask texture. A mask texture normally
    // has one texel per pixel of the pass. A soft mask is one small bitmap of
    // a stated rectangle of the picture (slots 186-189: origin and size, in
    // frame pixels), stretched over whatever the pass is drawing; slots 160
    // and 161 hold the pass's own origin in the frame.
    fn maskUv(coordinate: vec2i, textureSize: vec2f) -> vec2f {
      if (arrayLength(&p) > ${GPU_PARAMS.MASK_RECT_HEIGHT}u && p[${GPU_PARAMS.MASK_RECT_WIDTH}] > 0.0 && p[${GPU_PARAMS.MASK_RECT_HEIGHT}] > 0.0) {
        let framePosition = vec2f(p[${GPU_PARAMS.TILE_ORIGIN_X}], p[${GPU_PARAMS.TILE_ORIGIN_Y}]) + vec2f(coordinate) + vec2f(0.5);
        return (framePosition - vec2f(p[${GPU_PARAMS.MASK_RECT_X}], p[${GPU_PARAMS.MASK_RECT_Y}])) / vec2f(p[${GPU_PARAMS.MASK_RECT_WIDTH}], p[${GPU_PARAMS.MASK_RECT_HEIGHT}]);
      }
      return (vec2f(coordinate) + vec2f(0.5)) / textureSize;
    }

    // The one place a local reads its mask. The local passes and the
    // diagnostic probe below all call it, so what the probe reports is what
    // the picture was drawn with.
    fn localMaskValue(coordinate: vec2i) -> f32 {
      let uv = maskUv(coordinate, vec2f(textureDimensions(spatialTexture)));
      return textureSampleLevel(spatialTexture, spatialSampler, uv, 0.0).r;
    }

    // Diagnostic only: the mask as a local pass samples it, before the local's
    // and the mask's opacity, for the preview-versus-export comparison.
    @fragment fn localMaskProbeFragmentMain(input: VertexOut) -> @location(0) vec4f {
      // Every pixel of the probe's target is a pixel of the pass it stands in
      // for, where the local passes' clamp to the valid size changes nothing.
      return vec4f(vec3f(localMaskValue(vec2i(input.position.xy))), 1.0);
    }

    @fragment fn localAdjustmentFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = vec2u(validTileDimensions());
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), vec2i(dimensions) - vec2i(1));
      let source = textureLoad(sourceTexture, coordinate, 0).rgb;
      let influence = clamp(localMaskValue(coordinate) * p[${MASK_PARAMS.LOCAL.OPACITY}] * p[${MASK_PARAMS.LOCAL.MASK_OPACITY}], 0.0, 1.0);
      let graded = applyLocalGrade(source);
      let candidate = graded;
      return vec4f(mix(source,candidate,influence), 1.0);
    }

    @fragment fn localCandidateFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = textureDimensions(sourceTexture);
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), vec2i(dimensions) - vec2i(1));
      return vec4f(applyLocalGrade(textureLoad(sourceTexture, coordinate, 0).rgb), 1.0);
    }

    // A candidate atlas has unrelated real source pixels beside one another.
    // Its position atlas keeps mask lookup in the photograph's coordinates.
    // Neighbourhood effects are evaluated later in bounded native patches.
    @fragment fn peakCandidateLocalFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = vec2i(input.position.xy);
      let source = textureLoad(sourceTexture, coordinate, 0).rgb;
      let frameUv = textureLoad(overlayMaskTexture, coordinate, 0).xy;
      let mask = textureSampleLevel(spatialTexture, spatialSampler, frameUv, 0.0).r;
      let influence = clamp(mask * p[${MASK_PARAMS.LOCAL.OPACITY}] * p[${MASK_PARAMS.LOCAL.MASK_OPACITY}], 0.0, 1.0);
      return vec4f(mix(source, applyLocalGrade(source), influence), 1.0);
    }

    @fragment fn localDetailMixFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = vec2u(validTileDimensions());
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), vec2i(dimensions) - vec2i(1));
      let source = textureLoad(sourceTexture, coordinate, 0).rgb;
      let influence = clamp(localMaskValue(coordinate) * p[${MASK_PARAMS.LOCAL.OPACITY}] * p[${MASK_PARAMS.LOCAL.MASK_OPACITY}], 0.0, 1.0);
      let candidate = textureLoad(overlayMaskTexture, coordinate, 0).rgb;
      return vec4f(mix(source, candidate, influence), 1.0);
    }

    @fragment fn filmResponseFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = textureDimensions(sourceTexture);
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), vec2i(dimensions) - vec2i(1));
      return textureLoad(sourceTexture, coordinate, 0);
    }

    fn filmDetailRegion(offset: u32) -> vec4i {
      let start = ${FILM_DETAIL_REGION_START}u + offset;
      if (arrayLength(&p) >= ${FILM_DETAIL_REGION_START + FILM_DETAIL_REGION_FLOATS}u) {
        return vec4i(i32(p[start]), i32(p[start + 1u]), i32(p[start + 2u]), i32(p[start + 3u]));
      }
      return vec4i(vec2i(0), validTileDimensions());
    }

    @compute @workgroup_size(${FILM_DETAIL_BLOCK.width}, ${FILM_DETAIL_BLOCK.height})
    fn scatterComputeMain(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_id) local: vec3u) {
      let region = filmDetailRegion(0u);
      let coordinate = vec2i(id.xy) + (region.xy / filmDetailBlock) * filmDetailBlock;
      let bound = validTileDimensions() - vec2i(1);
      let loss = 1.0 - p[${GPU_PARAMS.FILM_RESOLUTION}];
      let radius = filmPhysicalOffset(0.04 + 0.08 * loss, filmResolutionMaxRadius);
      let blur = filmDetailBlur(coordinate, vec2i(local.xy), bound, radius, false);
      if (any(coordinate < region.xy) || any(coordinate >= region.xy + region.zw)) { return; }
      let rgb = textureLoad(sourceTexture, coordinate, 0).rgb;
      textureStore(filmDetailOutput, coordinate, vec4f(resolutionScatter(rgb, blur, loss), 1.0));
    }

    @fragment fn spatialExtractFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let center = input.position.xy * spatialScale();
      let offset = vec2f(spatialScale() * 0.25);
      return (
        packedQualifiedSample(center + vec2f(-offset.x, -offset.y))
        + packedQualifiedSample(center + vec2f(offset.x, -offset.y))
        + packedQualifiedSample(center + vec2f(-offset.x, offset.y))
        + packedQualifiedSample(center + vec2f(offset.x, offset.y))
      ) * 0.25;
    }

    @fragment fn spatialBlurHorizontalFragmentMain(input: VertexOut) -> @location(0) vec4f {
      return spatialBlur(vec2f(1.0, 0.0), input.position.xy);
    }

    @fragment fn spatialBlurVerticalFragmentMain(input: VertexOut) -> @location(0) vec4f {
      return spatialBlur(vec2f(0.0, 1.0), input.position.xy);
    }

    // Film Look, Vignette and grain resolve into their own texture so the output
    // limiter measures the finished picture rather than predicting it from the
    // source, and so the scope pass reads that result instead of recomputing it.
    @fragment fn scanFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), validTileDimensions() - vec2i(1));
      let rgb = scanFilm(coordinate);
      return storeFilm(applyOutputExposure(rgb));
    }

    @fragment fn finishFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = clamp(vec2i(input.position.xy), vec2i(0), validTileDimensions() - vec2i(1));
      if (!filmModuleActive()) { return storeFilm(sampleFilm(coordinate)); }
      let film = filmAfterHalation(coordinate);
      if (film.a == 0.0) { return storeFilm(film.rgb); }
      if (p[${GPU_PARAMS.GRAIN_ENABLED}] > 0.5 && p[${GPU_PARAMS.GRAIN_VIEW_MAP}] > 0.5) {
        return storeFilm(vec3f(filmLumaFromSignal(0.5)));
      }
      return storeFilm(filmAfterGrain(film.rgb, vec3f(0.0)));
    }

    @compute @workgroup_size(8, 8)
    fn grainFinishComputeMain(@builtin(global_invocation_id) id: vec3u) {
      let local = vec2i(id.xy);
      if (any(local >= grainAtlasRegion.writeSize)) { return; }
      let mode = grainAtlasRegion.mode;
      let bake = mode == 1u;
      let coordinate = grainAtlasRegion.writeOrigin + local;
      var frame = grainAtlasRegion.origin + local;
      var film = vec4f(1.0);
      var develop = vec3f(0.0);
      if (!bake) {
        frame = frameCoordinate(coordinate);
        film = filmAfterHalation(coordinate);
        if (film.a == 0.0) {
          textureStore(filmDetailOutput, coordinate, storeFilm(film.rgb));
          return;
        }
        develop = grainDevelopment(film.rgb);
      }
      let at = frame - grainAtlasRegion.origin;
      let resident = all(at >= vec2i(0)) && all(at < grainAtlasRegion.size);
      let pixel = u32(at.y * grainAtlasRegion.size.x + at.x);
      let layers = select(3u, 1u, p[${GPU_PARAMS.GRAIN_FILM_TYPE}] > 0.5);
      var values = vec3f(0.0);
      let field = grainField();
      for (var layer = 0u; layer < layers; layer++) {
        let slot = (pixel * layers + layer) * select(2u, 1u, mode == 2u);
        values[layer] = resolveGrainLayer(field, frame, layer, develop[layer], slot, resident, mode);
      }
      if (bake) { return; }
      if (layers == 1u) { values = vec3f(values.r); }
      let map = p[${GPU_PARAMS.GRAIN_VIEW_MAP}] > 0.5;
      let stops = combineGrain(field, film.rgb, values, select(1.0, p[${GPU_PARAMS.FILM_LOOK_STRENGTH}], map));
      if (map) {
        textureStore(filmDetailOutput, coordinate, storeFilm(vec3f(filmLumaFromSignal(0.5)) * exp2(stops)));
      } else {
        textureStore(filmDetailOutput, coordinate, storeFilm(filmAfterGrain(film.rgb, stops)));
      }
    }

    fn finishedAt(coordinate: vec2i) -> vec3f {
      return filmStoredRgb(textureLoad(sourceTexture, boundedCoordinate(coordinate), 0));
    }
    fn scopeOutputAt(coordinate: vec2i) -> vec3f {
      let filmOutput = applyOutputHighlights(finishedAt(coordinate));
      return select(clamp(filmOutput, vec3f(0.0), vec3f(1.0)), max(filmOutput, vec3f(0.0)), outputIsHdr());
    }
    fn scopePeakSignal(rgb: vec3f) -> f32 {
      // SDR scopes report display signal, matching scopes.py and the histogram.
      let signal = vec3f(srgbEncode(rgb.r), srgbEncode(rgb.g), srgbEncode(rgb.b));
      return max(select(lumaSrgb(signal), lumaAces(rgb), outputIsHdr()), 0.0);
    }
    fn highlightAnchorSignal(rgb: vec3f) -> f32 {
      if (!outputIsHdr()) {
        if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 0.5) { return max(max(max(rgb.r, rgb.g), rgb.b), 0.0); }
        return max(lumaSrgb(rgb), 0.0);
      }
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 1.5) {
        let transport = acescgToBt2020(rgb);
        return max(max(max(transport.r, transport.g), transport.b), 0.0);
      }
      if (p[${GPU_PARAMS.HIGHLIGHT_COLOR_HANDLING}] > 0.5) {
        return max(max(max(rgb.r, rgb.g), rgb.b), 0.0);
      }
      return max(lumaAces(rgb), 0.0);
    }
    @fragment fn scopeFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let targetDimensions = max(vec2f(p[${GPU_PARAMS.SCOPE_WIDTH}], p[${GPU_PARAMS.SCOPE_HEIGHT}]), vec2f(1.0));
      let sourceDimensions = vec2f(textureDimensions(sourceTexture));
      let cellOrigin = floor(input.position.xy - vec2f(0.5));
      let sourceStart = cellOrigin * sourceDimensions / targetDimensions;
      let sourceSpan = sourceDimensions / targetDimensions;
      var total = vec3f(0.0);
      var peak = 0.0;
      // Interactive scopes use bounded stratified coverage. They remain
      // responsive while sampling the full cell footprint instead of one
      // nearest texel, and the settled pass below replaces this estimate.
      for (var sy: u32 = 0u; sy < 4u; sy = sy + 1u) {
        for (var sx: u32 = 0u; sx < 4u; sx = sx + 1u) {
          let samplePosition = sourceStart + (vec2f(f32(sx), f32(sy)) + vec2f(0.5)) * sourceSpan / 4.0;
          let coordinate = clamp(vec2i(samplePosition), vec2i(0), vec2i(sourceDimensions) - vec2i(1));
          let output = scopeOutputAt(coordinate);
          total += output;
          peak = max(peak, scopePeakSignal(output));
        }
      }
      return vec4f(total / 16.0, peak);
    }
    // The exact maximum of the finished picture over one tile.
    //
    // This is the number a delivery decision is made on -- "is this under 1000
    // nits" -- so it is a true maximum over every pixel, never a sample. The
    // grid it writes into is a reduction target and not a picture: cell (i, j)
    // holds the maximum over its share of *this tile*, with no relationship to
    // any frame position. A maximum is decomposable, so max-blending every
    // tile into one grid and taking the largest cell at the end is exactly the
    // maximum over the frame, whatever the tiling. That is what makes this
    // affordable: the grid stays small, each fragment's loop stays short, and
    // the readback is one small texture per generation rather than one per
    // tile.
    //
    // It reduces the same expression the settled scope pass reduces, so this
    // cannot drift from what the scopes draw.
    @fragment fn scopePeakTileFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let grid = max(vec2u(u32(p[${GPU_PARAMS.SCOPE_WIDTH}]), u32(p[${GPU_PARAMS.SCOPE_HEIGHT}])), vec2u(1u));
      let valid = vec2u(max(validTileDimensions(), vec2i(1)));
      let cell = vec2u(input.position.xy - vec2f(0.5));
      let start = vec2u(floor(vec2f(cell) * vec2f(valid) / vec2f(grid)));
      let end = min(
        valid,
        max(start + vec2u(1u), vec2u(ceil(vec2f(cell + vec2u(1u)) * vec2f(valid) / vec2f(grid))))
      );
      var peak = 0.0;
      for (var y = start.y; y < end.y; y = y + 1u) {
        for (var x = start.x; x < end.x; x = x + 1u) {
          let coordinate = vec2i(i32(x), i32(y));
          // p[${GPU_PARAMS.HIGHLIGHT_MODE}] == -1 selects the native, pre-compression Peak Fit anchor.
          // Ordinary scope reductions continue to measure post-compression
          // output luminance.
          let signal = select(
            scopePeakSignal(scopeOutputAt(coordinate)),
            highlightAnchorSignal(finishedAt(coordinate)),
            p[${GPU_PARAMS.HIGHLIGHT_MODE}] < -0.5
          );
          peak = max(peak, signal);
        }
      }
      return vec4f(peak, peak, peak, peak);
    }

    @fragment fn settledScopeFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let targetDimensions = max(vec2u(u32(p[${GPU_PARAMS.SCOPE_WIDTH}]), u32(p[${GPU_PARAMS.SCOPE_HEIGHT}])), vec2u(1u));
      let sourceDimensions = textureDimensions(sourceTexture);
      let cell = vec2u(input.position.xy - vec2f(0.5));
      let start = vec2u(floor(vec2f(cell) * vec2f(sourceDimensions) / vec2f(targetDimensions)));
      let end = min(
        sourceDimensions,
        max(start + vec2u(1u), vec2u(ceil(vec2f(cell + vec2u(1u)) * vec2f(sourceDimensions) / vec2f(targetDimensions))))
      );
      var total = vec3f(0.0);
      var peak = 0.0;
      var count = 0u;
      // Settled/refined scopes cover every source texel assigned to this cell.
      // RGB is area-averaged for distributions; alpha carries the conservative
      // full-cell maximum so isolated speculars cannot disappear on resize.
      for (var y = start.y; y < end.y; y = y + 1u) {
        for (var x = start.x; x < end.x; x = x + 1u) {
          let output = scopeOutputAt(vec2i(i32(x), i32(y)));
          total += output;
          peak = max(peak, scopePeakSignal(output));
          count += 1u;
        }
      }
      return vec4f(total / f32(max(count, 1u)), peak);
    }

    // The finished, output-mapped picture itself, one texel per pixel. The
    // settled scope pass above is a reduction whose float cell bounds can
    // take in a neighbouring row; a readback of the picture must not.
    @fragment fn outputPictureFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let output = scopeOutputAt(vec2i(input.position.xy));
      return vec4f(output, scopePeakSignal(output));
    }

    // What a region pass shows outside the tiles it has drawn: the whole
    // picture from the last finished frame, which may be a smaller one,
    // stretched over this frame and given the same output mapping.
    @fragment fn placeholderFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let uv = input.position.xy / frameDimensions();
      let dimensions=vec2i(textureDimensions(spatialTexture));
      let point=uv*vec2f(dimensions)-vec2f(0.5);
      let first=vec2i(floor(point)); let fraction=fract(point);
      let bound=dimensions-vec2i(1);
      let a=filmStoredRgb(textureLoad(spatialTexture,clamp(first,vec2i(0),bound),0));
      let b=filmStoredRgb(textureLoad(spatialTexture,clamp(first+vec2i(1,0),vec2i(0),bound),0));
      let c=filmStoredRgb(textureLoad(spatialTexture,clamp(first+vec2i(0,1),vec2i(0),bound),0));
      let d=filmStoredRgb(textureLoad(spatialTexture,clamp(first+vec2i(1,1),vec2i(0),bound),0));
      let filmOutput = applyOutputHighlights(mix(mix(a,b,fraction.x),mix(c,d,fraction.x),fraction.y));
      let output = select(clamp(filmOutput, vec3f(0.0), vec3f(1.0)), displayHdr(filmOutput), outputIsHdr());
      return vec4f(displayEncode(output), 1.0);
    }

    @fragment fn fragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = textureDimensions(sourceTexture);
      // This is the one pass whose render target is the whole canvas while its
      // input may be a single tile, so it is the one place that has to convert
      // a global fragment position into a tile-local texel. p[${GPU_PARAMS.TILE_ORIGIN_X}..161] are the
      // tile origin, and Direct leaves them at zero.
      let tileOrigin = vec2i(i32(p[${GPU_PARAMS.TILE_ORIGIN_X}]), i32(p[${GPU_PARAMS.TILE_ORIGIN_Y}]));
      let coordinate = clamp(vec2i(input.position.xy) - tileOrigin, vec2i(0), vec2i(dimensions) - vec2i(1));
      // The noise view is already display-encoded gray; it bypasses the grade's
      // output mapping, and the canvas transfer is the same sRGB curve.
      if (noiseViewActive()) { return vec4f(clamp(finishedAt(coordinate), vec3f(0.0), vec3f(1.0)), 1.0); }
      let filmOutput = applyOutputHighlights(finishedAt(coordinate));
      let output = select(clamp(filmOutput, vec3f(0.0), vec3f(1.0)), displayHdr(filmOutput), outputIsHdr());
      var encoded = displayEncode(output);
      if (p[${GPU_PARAMS.OVERLAY_ENABLED}] > 0.5) {
        let uv = maskUv(coordinate, vec2f(textureDimensions(overlayMaskTexture)));
        let mask = textureSampleLevel(overlayMaskTexture, spatialSampler, uv, 0.0).r;
        encoded = mix(encoded, vec3f(p[${GPU_PARAMS.OVERLAY_RED}], p[${GPU_PARAMS.OVERLAY_GREEN}], p[${GPU_PARAMS.OVERLAY_BLUE}]), clamp(mask * p[${GPU_PARAMS.OVERLAY_OPACITY}] * 0.52, 0.0, 0.52));
      }
      return vec4f(encoded, 1.0);
    }
  `;

  const LUMA_MASK_SHADER_SOURCE = String.raw`
    @group(0) @binding(0) var sourceTexture: texture_2d<f32>;
    @group(0) @binding(1) var<storage, read> p: array<f32>;
    @group(0) @binding(2) var operandTexture: texture_2d<f32>;

    struct VertexOut { @builtin(position) position: vec4f }

    @vertex fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOut {
      var positions = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
      var output: VertexOut;
      output.position = vec4f(positions[index], 0.0, 1.0);
      return output;
    }

    fn pixelCoordinate(position: vec2f) -> vec2i {
      let dimensions = textureDimensions(sourceTexture);
      return clamp(vec2i(position), vec2i(0), vec2i(dimensions) - vec2i(1));
    }

    @fragment fn sceneLuminanceFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let source = textureLoad(sourceTexture, pixelCoordinate(input.position.xy), 0).rgb;
      let luma = dot(source, vec3f(0.2722287, 0.6740818, 0.0536895));
      return vec4f(luma, luma, luma, 1.0);
    }

    @fragment fn linearGradientFragmentMain(input: VertexOut) -> @location(0) vec4f {
      var coordinate = input.position.xy + vec2f(p[${MASK_PARAMS.GRADIENT.ORIGIN_X}], p[${MASK_PARAMS.GRADIENT.ORIGIN_Y}]);
      let transform = u32(p[${MASK_PARAMS.GRADIENT.TRANSFORM}]);
      let rotation = transform & 3u;
      let sourceSize = vec2f(p[${MASK_PARAMS.GRADIENT.SOURCE_WIDTH}], p[${MASK_PARAMS.GRADIENT.SOURCE_HEIGHT}]);
      let outputSize = select(sourceSize, sourceSize.yx, (rotation & 1u) != 0u);
      if ((transform & 4u) != 0u) { coordinate.x = outputSize.x - coordinate.x; }
      if ((transform & 8u) != 0u) { coordinate.y = outputSize.y - coordinate.y; }
      if (rotation == 1u) { coordinate = vec2f(coordinate.y, sourceSize.y - coordinate.x); }
      else if (rotation == 2u) { coordinate = sourceSize - coordinate; }
      else if (rotation == 3u) { coordinate = vec2f(sourceSize.x - coordinate.y, coordinate.x); }
      let uv = coordinate / max(vec2f(p[${MASK_PARAMS.GRADIENT.SOURCE_WIDTH}], p[${MASK_PARAMS.GRADIENT.SOURCE_HEIGHT}]), vec2f(1.0));
      let axis = vec2f(p[${MASK_PARAMS.GRADIENT.END_X}] - p[${MASK_PARAMS.GRADIENT.START_X}], p[${MASK_PARAMS.GRADIENT.END_Y}] - p[${MASK_PARAMS.GRADIENT.START_Y}]);
      let denominator = max(dot(axis, axis), 0.00000001);
      let axisLength = max(sqrt(denominator), 0.00000001);
      let perpendicular = tanh(dot(uv - vec2f(p[${MASK_PARAMS.GRADIENT.START_X}], p[${MASK_PARAMS.GRADIENT.START_Y}]), vec2f(-axis.y, axis.x)) / (axisLength * axisLength));
      let fanScale = clamp(1.0 + p[${MASK_PARAMS.GRADIENT.FAN}] * 0.8 * perpendicular * perpendicular, 0.2, 1.8);
      let position = dot(uv - vec2f(p[${MASK_PARAMS.GRADIENT.START_X}], p[${MASK_PARAMS.GRADIENT.START_Y}]), axis) / denominator / fanScale;
      let first = clamp(position / max(p[${MASK_PARAMS.GRADIENT.MIDPOINT_1}], 0.000001), 0.0, 1.0);
      let middle = clamp((position - p[${MASK_PARAMS.GRADIENT.MIDPOINT_1}]) / max(p[${MASK_PARAMS.GRADIENT.MIDPOINT_2}] - p[${MASK_PARAMS.GRADIENT.MIDPOINT_1}], 0.000001), 0.0, 1.0);
      let last = clamp((position - p[${MASK_PARAMS.GRADIENT.MIDPOINT_2}]) / max(1.0 - p[${MASK_PARAMS.GRADIENT.MIDPOINT_2}], 0.000001), 0.0, 1.0);
      var value = select(1.0 - first / 3.0,
        select(2.0 / 3.0 - middle / 3.0, (1.0 - last) / 3.0, position > p[${MASK_PARAMS.GRADIENT.MIDPOINT_2}]),
        position > p[${MASK_PARAMS.GRADIENT.MIDPOINT_1}]);
      if (p[${MASK_PARAMS.GRADIENT.INVERT}] > 0.5) { value = 1.0 - value; }
      if (p[${MASK_PARAMS.GRADIENT.ENABLED}] < 0.5) { value = 0.0; }
      // Keep Fan coverage in float: rounding its curved profile to a byte
      // before half-float storage adds a second quantization at byte ties.
      // The neutral Fan path retains its established byte coverage.
      value = clamp(value, 0.0, 1.0);
      if (p[${MASK_PARAMS.GRADIENT.FAN}] == 0.0) { value = round(value * 255.0) / 255.0; }
      return vec4f(value, value, value, 1.0);
    }

    fn maskSegmentDistance(point: vec2f, first: vec2f, last: vec2f, floorValue: f32) -> f32 {
      let delta = last - first;
      let projection = clamp(dot(point - first, delta) / max(dot(delta, delta), floorValue), 0.0, 1.0);
      return distance(point, first + projection * delta);
    }

    // Native hard edges need the CPU's rounded pixel-centre division. A GPU
    // reciprocal approximation can move a centre across a polygon edge.
    fn maskDivide(numerator: f32, denominator: f32) -> f32 {
      let quotient = numerator / denominator;
      return quotient + fma(-quotient, denominator, numerator) / denominator;
    }

    fn shapeRasterCoverage(position: vec2f) -> vec2f {
      var pixel = position + vec2f(p[${MASK_PARAMS.RASTER.ORIGIN_X}], p[${MASK_PARAMS.RASTER.ORIGIN_Y}]);
      // Export rasterizes in source space, then applies quarter turns and
      // flips. Invert those exact pixel permutations before qualification.
      let transform = u32(p[${MASK_PARAMS.RASTER.TRANSFORM}]);
      let rotation = transform & 3u;
      let sourceSize = vec2f(p[${MASK_PARAMS.RASTER.SOURCE_WIDTH}],p[${MASK_PARAMS.RASTER.SOURCE_HEIGHT}]);
      let outputSize = select(sourceSize,sourceSize.yx,(rotation & 1u) != 0u);
      if ((transform & 4u) != 0u) { pixel.x = outputSize.x-pixel.x; }
      if ((transform & 8u) != 0u) { pixel.y = outputSize.y-pixel.y; }
      if (rotation == 1u) { pixel = vec2f(pixel.y,sourceSize.y-pixel.x); }
      else if (rotation == 2u) { pixel = sourceSize-pixel; }
      else if (rotation == 3u) { pixel = vec2f(sourceSize.x-pixel.y,pixel.x); }
      let uv = vec2f(maskDivide(pixel.x, p[${MASK_PARAMS.RASTER.SOURCE_WIDTH}]), maskDivide(pixel.y, p[${MASK_PARAMS.RASTER.SOURCE_HEIGHT}]));
      var value = 0.0;
      var attenuation = 1.0;
      let count = u32(p[${MASK_PARAMS.RASTER.ITEM_COUNT}]);
      if (p[${MASK_PARAMS.RASTER.KIND}] > 0.5) {
        var inside = false;
        var edge = 1e20;
        let aspect = p[${MASK_PARAMS.RASTER.SOURCE_WIDTH}] / p[${MASK_PARAMS.RASTER.SOURCE_HEIGHT}];
        let metric = vec2f(max(aspect, 1.0), max(1.0 / aspect, 1.0));
        let outer = p[${MASK_PARAMS.RASTER.KIND}] > 1.5;
        let stride = select(${PASS_LAYOUTS.layouts.PATH_POINT.count}u,${PASS_LAYOUTS.layouts.PATH_POINT.count + PASS_LAYOUTS.layouts.PATH_WIDTH.count}u,outer);
        let start = select(${PASS_LAYOUTS.layouts.RASTER.count}u,${PASS_LAYOUTS.layouts.RASTER.count + PASS_LAYOUTS.layouts.PATH_OUTER.count}u,outer);
        var transition = 0.0;
        for (var i = 0u; i < count; i++) {
          let firstIndex = start + stride * i;
          let lastIndex = start + stride * ((i + 1u) % count);
          let first = vec2f(p[${PASS_LAYOUTS.offset("firstIndex", MASK_PARAMS.PATH_POINT.X)}], p[${PASS_LAYOUTS.offset("firstIndex", MASK_PARAMS.PATH_POINT.Y)}]);
          let last = vec2f(p[${PASS_LAYOUTS.offset("lastIndex", MASK_PARAMS.PATH_POINT.X)}], p[${PASS_LAYOUTS.offset("lastIndex", MASK_PARAMS.PATH_POINT.Y)}]);
          let crossing = (first.y > uv.y) != (last.y > uv.y);
          let edgeX = maskDivide((last.x-first.x)*(uv.y-first.y), last.y-first.y+1e-12)+first.x;
          if (crossing && uv.x < edgeX) { inside = !inside; }
          edge = min(edge, maskSegmentDistance(uv*metric, first*metric, last*metric, 1e-12));
          if (outer) {
            let a=first*metric;let delta=last*metric-a;
            let projection=clamp(dot(uv*metric-a,delta)/max(dot(delta,delta),1e-12),0.0,1.0);
            let distance=length(uv*metric-(a+projection*delta));
            let width=p[${PASS_LAYOUTS.offset("firstIndex", PASS_LAYOUTS.layouts.PATH_POINT.count + MASK_PARAMS.PATH_WIDTH.WIDTH_START)}]+projection*(p[${PASS_LAYOUTS.offset("firstIndex", PASS_LAYOUTS.layouts.PATH_POINT.count + MASK_PARAMS.PATH_WIDTH.WIDTH_END)}]-p[${PASS_LAYOUTS.offset("firstIndex", PASS_LAYOUTS.layouts.PATH_POINT.count + MASK_PARAMS.PATH_WIDTH.WIDTH_START)}]);
            let t=distance/max(width,1e-6);
            let compact=clamp(1.0-t,0.0,1.0);
            let compactProfile=compact*compact*(3.0-2.0*compact);
            var soft=1.0-(t-.05)/.9;
            if(t<.1){soft=1.0-t*t/.18;}
            else if(t>.9){soft=(1.0-t)*(1.0-t)/.18;}
            soft=select(0.0,clamp(soft,0.0,1.0),t<=1.0);
            transition=max(transition,compactProfile+clamp(p[${PASS_LAYOUTS.layouts.RASTER.count + MASK_PARAMS.PATH_OUTER.SOFTNESS}],0.0,1.0)*(soft-compactProfile));
          }
        }
        value = select(0.0, 1.0, inside);
        if (outer) {value=select(transition,1.0,inside);}
        else if (count > 0u && p[${MASK_PARAMS.RASTER.FEATHER}] > 0.0) {
          let feather = clamp(edge / max(p[${MASK_PARAMS.RASTER.FEATHER}], 1e-6), 0.0, 1.0);
          value = select(0.5-0.5*feather, 0.5+0.5*feather, inside);
        }
      } else {
        let point = pixel / p[${MASK_PARAMS.RASTER.SOURCE_WIDTH}];
        var cursor = ${PASS_LAYOUTS.layouts.RASTER.count}u;
        var eraseSeen = false;
        for (var i = 0u; i < count; i++) {
          let segments = u32(p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.SEGMENT_COUNT)}]);
          let hardness = p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.HARDNESS)}];
          let flow = p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.FLOW)}];
          let opacity = p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.OPACITY)}];
          let erase = p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.ERASE)}] > 0.5;
          let within = pixel.x >= p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.LEFT)}] && pixel.y >= p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.TOP)}]
            && pixel.x < p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.RIGHT)}] && pixel.y < p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.STROKE.BOTTOM)}];
          cursor += ${PASS_LAYOUTS.layouts.STROKE.count}u;
          var coverage = 0.0;
          for (var j = 0u; j < segments; j++) {
            if (within) {
              let first = vec2f(p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.SEGMENT.START_X)}],p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.SEGMENT.START_Y)}]);
              let last = vec2f(p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.SEGMENT.END_X)}],p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.SEGMENT.END_Y)}]);
              let radius = p[${PASS_LAYOUTS.offset("cursor", MASK_PARAMS.SEGMENT.RADIUS)}];
              let distance = maskSegmentDistance(point, first, last, 1e-8);
              coverage = max(coverage, 1.0-clamp((distance-radius*hardness)/max(radius*(1.0-hardness),1e-6),0.0,1.0));
            }
            cursor += ${PASS_LAYOUTS.layouts.SEGMENT.count}u;
          }
          let strength = min(opacity, coverage*flow);
          if (erase) { attenuation *= 1.0-strength; eraseSeen = true; }
          else if (within) {
            value = max(value, min(opacity, value+strength));
            if (eraseSeen) { attenuation = max(attenuation, min(opacity, attenuation+strength)); }
          }
        }
      }
      return vec2f(value, attenuation);
    }

    @fragment fn brushPaintFragmentMain(input: VertexOut) -> @location(0) vec4f {
      return vec4f(shapeRasterCoverage(input.position.xy).xxx, 1.0);
    }
    @fragment fn brushEraseFragmentMain(input: VertexOut) -> @location(0) vec4f {
      return vec4f(shapeRasterCoverage(input.position.xy).yyy, 1.0);
    }
    // Feather/Invert precede Erase in export. Keep the qualified painted
    // bitmap, but evaluate post-feather attenuation at native pixel centres.
    @fragment fn brushRegionalEraseFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let tail=arrayLength(&p)-${PASS_LAYOUTS.layouts.REGIONAL_ERASE.count}u;
      let frame=vec2f(p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.FRAME_WIDTH)}],p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.FRAME_HEIGHT)}]);
      let pixel=input.position.xy+vec2f(p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.ORIGIN_X)}],p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.ORIGIN_Y)}]);
      let origin=vec2f(p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.RECT_X)}],p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.RECT_Y)}]);
      let extent=vec2f(p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.RECT_WIDTH)}],p[${PASS_LAYOUTS.offset("tail", MASK_PARAMS.REGIONAL_ERASE.RECT_HEIGHT)}]);
      let size=vec2i(textureDimensions(sourceTexture));
      let at=(pixel/frame-origin)/extent*vec2f(size)-.5;
      let base=vec2i(floor(at));let fraction=fract(at);
      let a=textureLoad(sourceTexture,clamp(base,vec2i(0),size-1),0).r;
      let b=textureLoad(sourceTexture,clamp(base+vec2i(1,0),vec2i(0),size-1),0).r;
      let c=textureLoad(sourceTexture,clamp(base+vec2i(0,1),vec2i(0),size-1),0).r;
      let d=textureLoad(sourceTexture,clamp(base+vec2i(1,1),vec2i(0),size-1),0).r;
      let painted=mix(mix(a,b,fraction.x),mix(c,d,fraction.x),fraction.y);
      let value=round(clamp(painted*shapeRasterCoverage(input.position.xy).y,0.0,1.0)*255.0)/255.0;
      return vec4f(vec3f(value),1.0);
    }
    @fragment fn shapeRasterFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coverage = shapeRasterCoverage(input.position.xy);
      var value = coverage.x;
      if (p[${MASK_PARAMS.RASTER.INVERT}] > 0.5) { value = 1.0-value; }
      value *= coverage.y;
      if (p[${MASK_PARAMS.RASTER.ENABLED}] < 0.5) { value = 0.0; }
      value = round(clamp(value,0.0,1.0)*255.0)/255.0;
      return vec4f(value,value,value,1.0);
    }

    @fragment fn lumaQualificationFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let luma = textureLoad(sourceTexture, pixelCoordinate(input.position.xy), 0).r;
      let ev = log2(max(luma, 0.00000001) / 0.18);
      let rise = clamp((ev - p[${MASK_PARAMS.LUMA.FADE_IN_START}]) / max(p[${MASK_PARAMS.LUMA.FULL_START}] - p[${MASK_PARAMS.LUMA.FADE_IN_START}], 0.000001), 0.0, 1.0);
      let fall = clamp((p[${MASK_PARAMS.LUMA.FADE_OUT_END}] - ev) / max(p[${MASK_PARAMS.LUMA.FADE_OUT_END}] - p[${MASK_PARAMS.LUMA.FULL_END}], 0.000001), 0.0, 1.0);
      let mask = min(rise, fall);
      return vec4f(mask, mask, mask, 1.0);
    }

    // One axis of a Gaussian feather: p[${MASK_PARAMS.LUMA.FADE_IN_START}] sigma in texels, p[${MASK_PARAMS.LUMA.FULL_END}] axis (0 x,
    // 1 y), p[${MASK_PARAMS.LUMA.FADE_OUT_END}] invert. Every texel within three sigma is read. The former
    // pass read 25 taps a quarter-sigma apart, which skipped any feature
    // narrower than the spacing and turned a thin strip into a row of copies.
    // The edge is extended, as in the backend's blur.
    @fragment fn maskRefinementFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = vec2i(textureDimensions(sourceTexture));
      let coordinate = pixelCoordinate(input.position.xy);
      let sigma = p[${MASK_PARAMS.FEATHER.SIGMA}];
      var value = textureLoad(sourceTexture, coordinate, 0).r;
      if (p[${MASK_PARAMS.FEATHER.TAP_COUNT}] > 0.0 && sigma >= 0.25) {
        let direction = select(vec2i(1,0),vec2i(0,1),p[${MASK_PARAMS.FEATHER.AXIS}]>.5);
        value*=p[${PASS_LAYOUTS.layouts.FEATHER.count + MASK_PARAMS.FEATHER_WEIGHT.WEIGHT}];
        for(var tap=1;tap<i32(p[${MASK_PARAMS.FEATHER.TAP_COUNT}]);tap++){
          value+=p[u32(tap)+${PASS_LAYOUTS.layouts.FEATHER.count + MASK_PARAMS.FEATHER_WEIGHT.WEIGHT}u]*(textureLoad(sourceTexture,clamp(coordinate+direction*tap,vec2i(0),dimensions-1),0).r
            +textureLoad(sourceTexture,clamp(coordinate-direction*tap,vec2i(0),dimensions-1),0).r);
        }
      } else if (sigma >= 0.25) {
        let direction = select(vec2i(1, 0), vec2i(0, 1), p[${MASK_PARAMS.FEATHER.AXIS}] > 0.5);
        let reach = min(i32(ceil(sigma * 3.0)), 64);
        var total = 0.0;
        var weightTotal = 0.0;
        for (var tap = -reach; tap <= reach; tap = tap + 1) {
          let weight = exp(-0.5 * f32(tap * tap) / (sigma * sigma));
          let sampleCoordinate = clamp(coordinate + direction * tap, vec2i(0), dimensions - vec2i(1));
          total += textureLoad(sourceTexture, sampleCoordinate, 0).r * weight;
          weightTotal += weight;
        }
        value = total / max(weightTotal, 0.000001);
      }
      if (p[${MASK_PARAMS.FEATHER.INVERT}] > 0.5) { value = 1.0 - value; }
      return vec4f(value, value, value, 1.0);
    }

    // Area-average p[${MASK_PARAMS.FEATHER.SIGMA}] texels along one axis (p[${MASK_PARAMS.FEATHER.TAP_COUNT}]: 0 x, 1 y) into one. A
    // thin feature keeps its share of the average instead of being missed.
    @fragment fn maskDownsampleFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let dimensions = vec2i(textureDimensions(sourceTexture));
      let output = vec2i(input.position.xy);
      let factor = i32(p[${MASK_PARAMS.DOWNSAMPLE.FACTOR}]);
      let alongY = p[${MASK_PARAMS.DOWNSAMPLE.AXIS}] > 0.5;
      let start = select(output.x, output.y, alongY) * factor;
      let stop = min(start + factor, select(dimensions.x, dimensions.y, alongY));
      var total = 0.0;
      var count = 0.0;
      for (var index = start; index < stop; index = index + 1) {
        let coordinate = select(vec2i(index, output.y), vec2i(output.x, index), alongY);
        total += textureLoad(sourceTexture, clamp(coordinate, vec2i(0), dimensions - vec2i(1)), 0).r;
        count += 1.0;
      }
      let value = total / max(count, 1.0);
      return vec4f(value, value, value, 1.0);
    }

    // Bilinear upsample of a mask reduced by p[${MASK_PARAMS.DOWNSAMPLE.FACTOR}] in both axes; p[${MASK_PARAMS.DOWNSAMPLE.AXIS}] inverts.
    @fragment fn maskUpsampleFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let reduced = vec2i(textureDimensions(sourceTexture));
      let position = input.position.xy / p[${MASK_PARAMS.UPSAMPLE.FACTOR}] - vec2f(0.5);
      let origin = floor(position);
      let fraction = position - origin;
      let base = vec2i(origin);
      let last = reduced - vec2i(1);
      let a = textureLoad(sourceTexture, clamp(base, vec2i(0), last), 0).r;
      let b = textureLoad(sourceTexture, clamp(base + vec2i(1, 0), vec2i(0), last), 0).r;
      let c = textureLoad(sourceTexture, clamp(base + vec2i(0, 1), vec2i(0), last), 0).r;
      let d = textureLoad(sourceTexture, clamp(base + vec2i(1, 1), vec2i(0), last), 0).r;
      var value = mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y);
      if (p[${MASK_PARAMS.UPSAMPLE.INVERT}] > 0.5) { value = 1.0 - value; }
      return vec4f(value, value, value, 1.0);
    }

    @fragment fn maskCombineFragmentMain(input: VertexOut) -> @location(0) vec4f {
      let coordinate = pixelCoordinate(input.position.xy);
      let left = clamp(textureLoad(sourceTexture, coordinate, 0).r * p[${MASK_PARAMS.COMBINE.LEFT_OPACITY}], 0.0, 1.0);
      let right = clamp(textureLoad(operandTexture, coordinate, 0).r * p[${MASK_PARAMS.COMBINE.RIGHT_OPACITY}], 0.0, 1.0);
      var value = max(left, right);
      if (p[${MASK_PARAMS.COMBINE.OPERATOR}] > 0.5 && p[${MASK_PARAMS.COMBINE.OPERATOR}] < 1.5) { value = left * right; }
      if (p[${MASK_PARAMS.COMBINE.OPERATOR}] > 1.5) { value = left * (1.0 - right); }
      if (p[${MASK_PARAMS.COMBINE.INVERT}] > 0.5) { value = 1.0 - value; }
      return vec4f(value, value, value, 1.0);
    }
  `;

  const HDRWebGPUShaders = Object.freeze({
    BLACK_AND_WHITE_PARAM,
    FILM_DETAIL_BLOCK,
    FILM_DETAIL_REGION_FLOATS,
    PEAK_REDUCTION_SHADER_SOURCE,
    editingPeakCandidateSignal,
    SCALED_FILM_PEAK_REDUCTION_SHADER_SOURCE,
    ADAPTIVE_DENOISE_SHADER_SOURCE,
    GRAIN_DENOISE_SHADER_SOURCE, SPLIT_CLEAN_GRAIN_SHADER_SOURCE, CLEAN_GRAIN_MOTTLE_SHADER_SOURCE, GRAIN_DENOISE_BANDS, GRAIN_DENOISE_RADIUS, GRAIN_FIT_BLOCK,
    CLEAN_GRAIN_SHADER_SOURCE, CLEAN_GRAIN_RESIZE_SHADER_SOURCE,
    SHADER_SOURCE,
    LUMA_MASK_SHADER_SOURCE,
  });

  if (typeof window !== "undefined") window.HDRWebGPUShaders = HDRWebGPUShaders;
  if (typeof module !== "undefined" && module.exports) module.exports = { HDRWebGPUShaders };
})();
