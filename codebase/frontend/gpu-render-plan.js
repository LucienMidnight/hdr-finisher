const GPU_PARAMS = window.HDRGpuParamLayout.indices;

  // 160 and 161 carry the tile origin in global output coordinates. Direct
  // execution leaves them at zero, so its arithmetic is unchanged.
  // 160/161: tile origin; 162/163: valid tile extent; 164/165: full output
  // extent. Direct leaves the tile fields zero and falls back to the bound
  // texture dimensions. 166 is Denoise's Show noise view (0 off, 1 on, 2 on
  // with nothing removed); it is view state and never reaches an export.
  // 167-171 describe the Clarity brightness map this buffer's Clarity reads:
  // its block scale, dense-blur sigma and tap count (from `clarityMapPlan`),
  // and the frame texel that the bound map's texel (0, 0) holds. The global
  // buffer's map covers the frame, so its origin is zero; a local's map is
  // built inside its tile and starts at the tile's first block. 172-174 are
  // the same pair for the base map the picture is first averaged into (its
  // block size, then its origin), which every radius averages further.
  // 175 is the grain film type (0 color negative, 1 black & white) and 176
  // the high 16 bits of the grain seed, whose low half is 109.
  const PARAM_COUNT = window.HDRGpuParamLayout.count;
  // Slots 186-189: the frame rectangle a mask texture covers when it is one
  // small bitmap stretched over the pass (a soft mask), else zero.
  const MASK_RECT_INDEX = GPU_PARAMS.MASK_RECT_X;
  // A soft mask is drawn from the bitmap a Fit view already holds. When none
  // is resident it is asked for at this long edge. Above the larger edge a
  // frame is magnified and its soft masks come from the small bitmap.
  const SOFT_MASK_LONG_EDGE = 1600;
  const SOFT_MASK_MAX_EDGE = 3200;
  // Un-resampled scene luminance for source-space masks: tile side, resident
  // bytes, the largest feathered region one request may build, and the
  // largest it filters with exact boxes away from the frame edge.
  const ORIENTED_LUMINANCE_TILE = 2048;
  const ORIENTED_LUMINANCE_BYTES = 192 * 1024 * 1024;
  const ORIENTED_LUMA_REGION_PIXELS = 24 * 1024 * 1024;
  const ORIENTED_LUMA_EXACT_PIXELS = 12 * 1024 * 1024;
  const TILE_ORIGIN_X_INDEX = GPU_PARAMS.TILE_ORIGIN_X;
  const TILE_ORIGIN_Y_INDEX = GPU_PARAMS.TILE_ORIGIN_Y;
  const NOISE_VIEW_INDEX = GPU_PARAMS.NOISE_VIEW;
  const GRAIN_FILM_TYPE_INDEX = GPU_PARAMS.GRAIN_FILM_TYPE;
  const GRAIN_SEED_HIGH_INDEX = GPU_PARAMS.GRAIN_SEED_HIGH;
  const CLARITY_MAP_SCALE_INDEX = GPU_PARAMS.CLARITY_MAP_SCALE;
  const CLARITY_MAP_SIGMA_INDEX = GPU_PARAMS.CLARITY_MAP_SIGMA;
  const CLARITY_MAP_TAPS_INDEX = GPU_PARAMS.CLARITY_MAP_TAPS;
  const CLARITY_MAP_ORIGIN_X_INDEX = GPU_PARAMS.CLARITY_MAP_ORIGIN_X;
  const CLARITY_MAP_ORIGIN_Y_INDEX = GPU_PARAMS.CLARITY_MAP_ORIGIN_Y;
  const CLARITY_BASE_SCALE_INDEX = GPU_PARAMS.CLARITY_BASE_SCALE;
  const CLARITY_BASE_ORIGIN_X_INDEX = GPU_PARAMS.CLARITY_BASE_ORIGIN_X;
  const CLARITY_BASE_ORIGIN_Y_INDEX = GPU_PARAMS.CLARITY_BASE_ORIGIN_Y;
  // The map stores each value as a half-float pair (value, remainder): the
  // pair keeps near-float precision in a format the filterable binding takes.
  const CLARITY_MAP_FORMAT = "rg16float";
  const CURVE_SAMPLES = 1024;
  const PEAK_HISTOGRAM_BINS = 4096;
  // The tile peak reduction target. A maximum is decomposable, so this grid
  // is a work-splitting device and not a picture: any size gives the exact same
  // answer. 64 x 64 keeps each fragment's loop to roughly (workTile / 64)^2
  // iterations -- about 64 for a 528-pixel work tile -- and the readback to
  // 32 KB per generation.
  const SCOPE_PEAK_GRID = 64;

  /**
   * The processing-scale contract shared by preview nodes and diagnostics.
   *
   * Every scale-dependent radius and every tile halo is declared and computed
   * in `graph-scale.js`, which the page loads before this file. The resolver is
   * deliberately lazy and loud: a build that forgot the script must fail at the
   * first halo computation rather than quietly reserve a halo of zero.
   */
  // Frame pixels per halation/bloom texel for a frame of this size. The rule
  // is HDRGraphScale.spatialGridScale; the memory models below also run where
  // that module is not loaded, so they fall back to the same rule.
  function spatialGridScale(width, height) {
    const contract = typeof window !== "undefined" ? window.HDRGraphScale : null;
    if (contract?.spatialGridScale) return contract.spatialGridScale(width, height);
    const longEdge = Math.max(Number(width) || 1, Number(height) || 1);
    if (longEdge >= 4096) return 4;
    return longEdge >= 2048 ? 2 : 1;
  }

  // Ordinary bounded Grade draws do not consume the halo-wide diagnostic
  // peak. Live scopes and editing peak estimates measure independently.
  // Peak Fit may clip work only when the picture already carries its one
  // frame-wide shoulder anchor. Keep explicit reductions and view modes on
  // their original footprint, even when the picture has an anchor.
  function usesBoundedGradeTilePath(params, options, micro = false) {
    const mode = params[GPU_PARAMS.HIGHLIGHT_MODE];
    const frameAnchor = options?.frameHighlightAnchor;
    return Boolean(options?.gradePreview && options.boundedPresentation && options.viewport
      && (options.tier === "interactive" || options.tier === "settled" || options.tier === "refinement")
      && !options.measureOnly && !options.delivery && !options.analysisPatch && !options.roiCatchUp
      && !options.scopeAnalysis && !options.auxiliaryFrame && !options.underlayerOnly && !options.backgroundUnderlayer
      && !options.peakReadback && !options.requireTilePeak && !options.neutralPaperAnchor && !options.highlightAnchorOnly
      && !options.noiseView && !params[NOISE_VIEW_INDEX] && !micro && !options.microQuick
      && !options.hslOverlay && !(options.overlayIndex >= 0) && mode >= 0
      && (mode !== 1 || (Number.isFinite(frameAnchor) && frameAnchor >= 0 && frameAnchor === params[GPU_PARAMS.HIGHLIGHT_ANCHOR])));
  }

  function graphScaleContract() {
    const module = (typeof window !== "undefined" && window.HDRGraphScale) || null;
    if (!module) {
      throw new Error("HDRGraphScale is not loaded; the processing-scale contract is required");
    }
    return module;
  }

  function sourceTransport() {
    const module = (typeof window !== "undefined" && window.HDRSourceTransport) || null;
    if (!module) {
      throw new Error("HDRSourceTransport is not loaded; bounded source transport is required");
    }
    return module;
  }

  function maskLoader() {
    const module = (typeof window !== "undefined" && window.HDRMaskLoader) || null;
    if (!module) {
      throw new Error("HDRMaskLoader is not loaded; bounded mask loading is required");
    }
    return module;
  }

  function scopeReadback() {
    const module = (typeof window !== "undefined" && window.HDRScopeReadback) || null;
    if (!module) {
      throw new Error("HDRScopeReadback is not loaded; scope readback is required");
    }
    return module;
  }

  function shaderSources() {
    const module = (typeof window !== "undefined" && window.HDRWebGPUShaders) || null;
    if (!module) {
      throw new Error("HDRWebGPUShaders is not loaded; WebGPU shader sources are required");
    }
    return module;
  }

  const {
    BLACK_AND_WHITE_PARAM,
    PEAK_REDUCTION_SHADER_SOURCE,
    ADAPTIVE_DENOISE_SHADER_SOURCE,
    GRAIN_DENOISE_SHADER_SOURCE,
    CLEAN_GRAIN_SHADER_SOURCE, CLEAN_GRAIN_RESIZE_SHADER_SOURCE,
    GRAIN_DENOISE_BANDS, GRAIN_DENOISE_RADIUS, GRAIN_FIT_BLOCK, GRAIN_RESIZE_SHADER_SOURCE,
    SHADER_SOURCE,
    LUMA_MASK_SHADER_SOURCE,
  } = shaderSources();

  // Adaptive denoise: the WebGPU half of backend/hdr_finisher/denoise_adaptive.py.
  // Five undecimated B3 bands in an orthonormal luminance/opponent basis, each
  // scaled by a local Wiener gain against a per-pixel noise map from a model the
  // backend measures on this exact proxy. Every constant and every edge rule
  // mirrors the Python, so the preview and the export agree.
  const ADAPTIVE_DENOISE_ALGORITHM_VERSION = "adaptive-atrous-v1";
  const ADAPTIVE_DENOISE_LEVELS = 5;
  // A tile's result equals the whole frame's when its scratch extends this far:
  // the coarsest band reaches 62 pixels and the Wiener window 3 more.
  const ADAPTIVE_DENOISE_TILE = 512;
  const ADAPTIVE_DENOISE_MARGIN = 66;
  const ADAPTIVE_DENOISE_SCRATCH = ADAPTIVE_DENOISE_TILE + 2 * ADAPTIVE_DENOISE_MARGIN;
  // Per-dispatch uniform stride.
  const ADAPTIVE_DENOISE_SLOT = 256;

  /**
   * The live controls, mapped exactly as AdaptiveControls maps them in Python:
   * 0.5 everywhere is the measured result.
   */
  function adaptiveDenoiseStrengths(controls) {
    const overall = 2 * controls.amount;
    return {
      luma: overall * 2 * controls.luminance,
      chroma: overall * 2 * controls.colorNoise,
      fineMultiplier: 1 + Math.max(0, 0.5 - controls.detailRecovery),
      fineFloor: Math.max(0, controls.detailRecovery - 0.5) * 0.6,
      // By noise size, for both components: band 0, band 1, band 2, bands 3-4.
      sizeMultiplier: (level) => 2 * (level < 3 ? [controls.finestNoise, controls.fineNoise, controls.mediumNoise][level] : controls.coarseNoise),
    };
  }

  // The size controls only the adaptive method reads, validated like the rest.
  // Finest falls back to Fine, which covered both bands before it was split.
  function adaptiveDenoiseSizes(controls = {}) {
    const fallback = { finestNoise: controls.fineNoise };
    return Object.fromEntries(["finestNoise", "fineNoise", "mediumNoise", "coarseNoise"].map((name) => {
      const value = Number(controls[name] ?? fallback[name] ?? 0.5);
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`${name} must be between 0 and 1`);
      return [name, value];
    }));
  }

  function adaptiveResolveOptions(controls) {
    const sizes = adaptiveDenoiseSizes(controls);
    if (!controls.method || controls.method === "standard") return sizes;
    if (controls.method === "micro_grain") {
      return { ...sizes, method: controls.method, microLuminance: controls.microLuminance ?? 0.5,
        microColor: controls.microColor ?? 0.5, microDetail: controls.microDetail ?? 0.5 };
    }
    const options = { ...sizes, method: controls.method, cleanSplotches: controls.cleanSplotches !== false,
      cleanFringes: controls.cleanFringes !== false,
      protectColorEdges: controls.protectColorEdges === true, splotchSize: controls.splotchSize ?? "small" };
    for (const key of ["grainEvenness", "colorSplotches"]) {
      const value = Number(controls[key] ?? 1);
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`${key} must be between 0 and 1`);
      options[key] = value;
    }
    return options;
  }

  // The grid a tile's halo and a region's origin are rounded to while Denoise
  // is on: 2 ** levels, and Denoise is set up with one level.
  function denoiseTileAlignment(levels) {
    if (!Number.isInteger(levels) || levels < 1 || levels > 4) {
      throw new Error("Denoise alignment supports one through four levels.");
    }
    return 2 ** levels;
  }

  const DEVICE_LIMIT_NAMES = [
    "maxTextureDimension1D", "maxTextureDimension2D", "maxTextureDimension3D",
    "maxTextureArrayLayers", "maxBindGroups", "maxBindingsPerBindGroup",
    "maxDynamicUniformBuffersPerPipelineLayout", "maxDynamicStorageBuffersPerPipelineLayout",
    "maxSampledTexturesPerShaderStage", "maxSamplersPerShaderStage",
    "maxStorageBuffersPerShaderStage", "maxStorageTexturesPerShaderStage",
    "maxUniformBuffersPerShaderStage", "maxUniformBufferBindingSize",
    "maxStorageBufferBindingSize", "minUniformBufferOffsetAlignment",
    "minStorageBufferOffsetAlignment", "maxBufferSize", "maxColorAttachments",
    "maxColorAttachmentBytesPerSample", "maxComputeWorkgroupStorageSize",
    "maxComputeInvocationsPerWorkgroup", "maxComputeWorkgroupSizeX",
    "maxComputeWorkgroupSizeY", "maxComputeWorkgroupSizeZ",
    "maxComputeWorkgroupsPerDimension",
  ];

  const STATIC_PREVIEW_MEMORY_CASES = Object.freeze([
    Object.freeze({ id: "24MP", width: 6000, height: 4000 }),
    Object.freeze({ id: "42MP", width: 7000, height: 6000 }),
    Object.freeze({ id: "8K UHD", width: 7680, height: 4320 }),
  ]);

  function denoiseLogicalBytes(width, height, levels = 2) {
    let inputWidth = width;
    let inputHeight = height;
    let evidenceBytes = 0;
    let reconstructionScratchBytes = 0;
    for (let level = 0; level < levels; level += 1) {
      const levelWidth = Math.ceil(inputWidth / 2);
      const levelHeight = Math.ceil(inputHeight / 2);
      evidenceBytes += levelWidth * levelHeight * 8 * 3;
      if (level > 0) reconstructionScratchBytes += inputWidth * inputHeight * 8;
      inputWidth = levelWidth;
      inputHeight = levelHeight;
    }
    return {
      evidenceBytes,
      reconstructionScratchBytes,
      resolvedBytes: width * height * 8,
      totalBytes: evidenceBytes + reconstructionScratchBytes + width * height * 8,
    };
  }

  function directPreviewMemoryModel(width, height, options = {}) {
    const normalizedWidth = Math.max(1, Math.floor(Number(width) || 1));
    const normalizedHeight = Math.max(1, Math.floor(Number(height) || 1));
    const pixels = normalizedWidth * normalizedHeight;
    const detailActive = options.detailActive !== false;
    const spatialActive = options.spatialActive !== false;
    const denoiseLevels = Math.max(0, Math.min(4, Math.floor(Number(options.denoiseLevels ?? 2) || 0)));
    const sourceBytesPerPixel = options.sourceBytesPerPixel === 16 ? 16 : 8;
    const sourceBytes = pixels * sourceBytesPerPixel;
    const gradingBytes = pixels * 8 * 4;
    const detailBytes = (detailActive ? pixels * 8 * 2 : 0)
      + (options.detailPyramid ? graphScaleContract().detailPyramidBytes(normalizedWidth, normalizedHeight) : 0);
    const spatialGrid = spatialGridScale(normalizedWidth, normalizedHeight);
    const spatialWidth = Math.ceil(normalizedWidth / spatialGrid);
    const spatialHeight = Math.ceil(normalizedHeight / spatialGrid);
    const spatialBytes = spatialActive ? spatialWidth * spatialHeight * 8 * 2 : 0;
    const denoise = denoiseLevels > 0
      ? denoiseLogicalBytes(normalizedWidth, normalizedHeight, denoiseLevels)
      : { evidenceBytes: 0, reconstructionScratchBytes: 0, resolvedBytes: 0, totalBytes: 0 };
    const residentBytes = sourceBytes + gradingBytes + detailBytes + spatialBytes
      + denoise.evidenceBytes + denoise.resolvedBytes;
    const transientBytes = denoise.reconstructionScratchBytes;
    const retainedPresentationOverlapBytes = Math.max(0, Math.floor(Number(options.retainedPresentationOverlapBytes) || 0));
    return {
      width: normalizedWidth,
      height: normalizedHeight,
      pixelCount: pixels,
      sourceBytesPerPixel,
      categories: {
        sourceBytes,
        gradingBytes,
        detailBytes,
        spatialBytes,
        denoiseEvidenceBytes: denoise.evidenceBytes,
        denoiseResolvedBytes: denoise.resolvedBytes,
        denoiseReconstructionScratchBytes: denoise.reconstructionScratchBytes,
      },
      plannedBytes: residentBytes + transientBytes,
      residentBytes,
      transientBytes,
      cachedBytes: sourceBytes + denoise.evidenceBytes,
      retainedPresentationOverlapBytes,
      peakLogicalBytes: residentBytes + transientBytes + retainedPresentationOverlapBytes,
      totalBytes: residentBytes + transientBytes + retainedPresentationOverlapBytes,
    };
  }

  function snapshotDeviceLimits(limits) {
    if (!limits) return null;
    return Object.fromEntries(DEVICE_LIMIT_NAMES
      .filter((name) => Number.isFinite(Number(limits[name])))
      .map((name) => [name, Number(limits[name])]));
  }

  // Conservative fallback for Auto before gpu-budget.js calibrates from the
  // desktop's detected dedicated VRAM, adapter limits and allocation probe.
  // WebGPU alone cannot report physical VRAM capacity.
  const GPU_BUDGET_AUTO_BYTES = 2 * 1024 * 1024 * 1024;
  const GPU_PLAN_CONTINGENCY_FRACTION = 0.1;

  function normalizeGpuBudgetBytes(value) {
    if (value === "auto" || value === null || value === undefined) return GPU_BUDGET_AUTO_BYTES;
    const gib = Number(value);
    if (!Number.isFinite(gib) || gib < 0.25 || gib > 64) return GPU_BUDGET_AUTO_BYTES;
    return Math.round(gib * 1024 * 1024 * 1024);
  }

  /**
   * Enumerate every resource a Direct render of this graph would hold, rather
   * than estimating a bytes-per-pixel figure. PRD 4.3 admits Direct only when
   * the predicted peak â€” including retained-presentation overlap, transient
   * scratch, and a contingency margin â€” fits the configured budget and the
   * device's own limits.
   *
   * This function is pure: the same inputs always produce the same plan and the
   * same decision.
   */
  const DEFAULT_TILE_SIZE = 512;
  // A highlight measurement this many times the estimate (or the carried last
  // measurement) is measured once more before it is trusted.
  const HIGHLIGHT_ANCHOR_RECHECK_FACTOR = 8;
  function detailTileHalo(width, height, params, localAdjustments = [], lane = "hdr") {
    return graphScaleContract().detailReach(width, height, params, localAdjustments, lane);
  }

  /**
   * How far past its own rectangle a tile has to be correct for the film stage.
   *
   * Every number here mirrors a line of the shader, because a halo that is
   * derived differently from the radius it is covering is a seam waiting to
   * appear at one particular setting. The blur runs on the frame's spatial
   * grid (1, 2 or 4 pixels a texel), so its reach converts back by that; the extract
   * and the finish pass read the film texture directly and reach their own
   * short distances into it.
   *
   * The result is rounded up to a multiple of four so that a tile's halo
   * rectangle starts on a frame quarter-texel boundary. Without that the
   * tile's spatial grid would be offset from the frame's by one, two or three
   * pixels and could not be byte-exact against Direct whatever its size.
   */
  function spatialTileHalo(width, height, params) {
    return graphScaleContract().spatialReach(width, height, params);
  }

  // Tile position changes the uniform slots, but neither the local grade nor
  // the picture entering its Detail bands. Build those once per generation,
  // especially for brush masks whose serialized stroke history can be large.
  function buildTiledLocalState(proxyIdentity, params, locals, lane, sourcePixelScale = 1, curveOffsets = new Map(), curveSignatures, warmLocalIds = new Set()) {
    const states = locals.map((local) => ({
      params: buildLocalParams(local, lane, sourcePixelScale,curveOffsets.get(local.id) || 0, params), detailPrefix: null,
    }));
    const detailCandidates = locals.map(local =>
      gpuLocalDetailActive(local[`${lane}_grade`]) || warmLocalIds.has(local.id));
    const lastDetail = detailCandidates.lastIndexOf(true);
    if (lastDetail < 0) return states;
    let precedingIdentity = `${proxyIdentity}|${JSON.stringify(Array.from(params))}`;
    locals.forEach((local, index) => {
      if (index > lastDetail) return;
      if (detailCandidates[index]) {
        const curveSignature = curveSignatures?.get(local.id);
        const candidateIdentity = curveSignature == null ? precedingIdentity : `${precedingIdentity}|${curveSignature}`;
        const key = texture => `local:${local.id}|${detailBandIdentity(states[index].params, candidateIdentity, "local", texture)}`;
        states[index].detailPrefix = key();
        if (warmLocalIds.has(local.id)) states[index].warmDetailPrefix = key(true);
      }
      if (index < lastDetail) {
        precedingIdentity += `|${JSON.stringify(gpuMaskRenderPayload(local.mask))}|${JSON.stringify(local[`${lane}_grade`])}|${local.opacity}`;
      }
    });
    return states;
  }

  // renderHdrBase / renderSdrBase feed both clarityReduceFragmentMain and
  // detailHorizontalFragmentMain. This prefix is also what HSL selects on.
  const BASE_GRADE_BEFORE_HSL_FIELDS = [
    "HDR_LANE", "SOURCE_LINEAR_SRGB", "SOURCE_PIXEL_SCALE",
    "EXPOSURE", "CONTRAST", "CONTRAST_PIVOT", "WHITE_BALANCE_KELVIN", "TINT",
    "COLOR_ENABLED", "SATURATION", "VIBRANCE", "HIGHLIGHT_DESATURATION", "HIGHLIGHT_DESATURATION_START",
    "SHADOW_DESATURATION", "SHADOW_DESATURATION_START",
    "BLACKS", "WHITES", "SHADOWS", "MIDTONES", "HIGHLIGHTS",
    "SHADOWS_CENTER", "SHADOWS_WIDTH", "MIDTONES_CENTER", "MIDTONES_WIDTH", "HIGHLIGHTS_CENTER", "HIGHLIGHTS_WIDTH",
    "TONE_LIMITER", "TONE_KNEE", "TONE_GREY", "TONE_PEAK",
  ].map(name => GPU_PARAMS[name]);
  function gradeParamRange(first, last) {
    return Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
  }
  BASE_GRADE_BEFORE_HSL_FIELDS.push(
    ...gradeParamRange(GPU_PARAMS.TONE_EQUALIZER_ENABLED, GPU_PARAMS.TONE_EQUALIZER_ADJUSTMENT_EV_15),
    ...gradeParamRange(GPU_PARAMS.PRIMARIES_MATRIX_00, GPU_PARAMS.PRIMARIES_MATRIX_22),
    ...gradeParamRange(GPU_PARAMS.BLACK_AND_WHITE_ENABLED, GPU_PARAMS.BLACK_AND_WHITE_MAGENTAS),
  );
  const BASE_GRADE_FIELDS = [...BASE_GRADE_BEFORE_HSL_FIELDS, GPU_PARAMS.CURVES_ENABLED,
    ...gradeParamRange(GPU_PARAMS.COLOR_GRADING_ENABLED, GPU_PARAMS.COLOR_GRADING_HIGHLIGHT_LUMINANCE_EV)];

  function baseGradeIdentity(params, source, curveSamples, sharedHsl = params[GPU_PARAMS.HSL_SHARED_SELECTION] > 0.5) {
    const hsl = [];
    const { CHANNEL_BASE, CHANNEL_STRIDE } = globalThis.HDRHSL;
    for (let k = 0; k < params[GPU_PARAMS.HSL_CHANNEL_COUNT]; k += 1) {
      const at = CHANNEL_BASE + k * CHANNEL_STRIDE;
      const header = params.slice(at, at + (sharedHsl ? 8 : 6));
      const ranges = params.slice(at + 8, at + 8 + 4 * params[at + 4]);
      // Ignore the physical atlas lane and its origin: they address the same
      // coverage. Include the controls that actually generate and apply it.
      hsl.push([...header, ...ranges, ...(sharedHsl ? [params[at + 136]] : [])]);
    }
    return JSON.stringify([source, params[GPU_PARAMS.CURVES_ENABLED] ? curveSamples : null,
      BASE_GRADE_FIELDS.map(index => params.at(index)), sharedHsl, hsl]);
  }

  function globalPackedDetailIdentity(params, baseIdentity,
    texture = Math.abs(params[GPU_PARAMS.TEXTURE_AMOUNT]) > Math.fround(.000001),
    sharpen = params[GPU_PARAMS.SHARPEN_AMOUNT] > Math.fround(.000001)) {
    // Zero Sharpen omits the native passes. A later nonzero amount must
    // never reuse the zeroed sharpen channels of a Texture-only tile.
    return `${baseIdentity}|sharpen:${sharpen}:${params[GPU_PARAMS.SHARPEN_RADIUS]}|texture:${texture}`;
  }

  function detailBandIdentity(params, inputIdentity, scope = "global", texture) {
    if (scope === "global") return globalPackedDetailIdentity(params, baseGradeIdentity(params, inputIdentity));
    const values = Array.from(params || []);
    // Non-zero amounts and sharpen threshold consume the same packed bands.
    // Zero Texture omits both Texture bands, so keep its activity in the key. Clarity
    // no longer has a packed band at all -- it reads its brightness map -- so
    // its radius and map description are excluded too, and a Radius drag
    // leaves every texture and sharpen band cached.
    const clarityMap = [
      CLARITY_MAP_SCALE_INDEX, CLARITY_MAP_SIGMA_INDEX, CLARITY_MAP_TAPS_INDEX,
      CLARITY_MAP_ORIGIN_X_INDEX, CLARITY_MAP_ORIGIN_Y_INDEX,
      CLARITY_BASE_SCALE_INDEX, CLARITY_BASE_ORIGIN_X_INDEX, CLARITY_BASE_ORIGIN_Y_INDEX,
    ];
    const ignored = [15, 16, 19];
    if (values.length > 17) values[17] = Number(values[17] > Math.fround(.000001));
    if (values.length > 14) values[14] = Number(texture ?? Math.abs(values[14]) > Math.fround(0.000001));
    [...ignored, ...clarityMap].forEach((index) => { if (index < values.length) values[index] = 0; });
    return `${inputIdentity}|${JSON.stringify(values)}`;
  }

  /**
   * The texel extents of a Clarity map built from the picture rectangle
   * `x, y, width, height`: the base map's and the finished map's, each
   * covering every block the rectangle touches.
   */
  function clarityMapExtents(plan, x, y, width, height) {
    const extent = (scale, origin, size) => Math.ceil((origin + size) / scale) - Math.floor(origin / scale);
    return {
      scale: plan.scale,
      baseScale: plan.baseScale,
      width: extent(plan.scale, x, width),
      height: extent(plan.scale, y, height),
      baseWidth: extent(plan.baseScale, x, width),
      baseHeight: extent(plan.baseScale, y, height),
    };
  }

  /**
   * Describe the Clarity map a parameter buffer's Clarity will read. The
   * shader takes these numbers as given rather than deriving them, so the
   * pyramid level is chosen once, here, with the same float64 arithmetic as
   * `detail.py`. `originX`/`originY` is the picture pixel the maps are built
   * from: zero for a whole-frame map, the halo rectangle's corner for a map
   * built inside a tile.
   */
  function writeClarityPlan(values, width, height, radiusPercent, originX = 0, originY = 0) {
    const contract = graphScaleContract();
    const plan = contract.clarityMapPlan(contract.claritySigma(width, height, radiusPercent));
    const baseScale = Math.min(plan.scale, 8);
    values[CLARITY_MAP_SCALE_INDEX] = plan.scale;
    values[CLARITY_MAP_SIGMA_INDEX] = plan.denseSigma;
    values[CLARITY_MAP_TAPS_INDEX] = plan.taps;
    values[CLARITY_MAP_ORIGIN_X_INDEX] = Math.floor(originX / plan.scale);
    values[CLARITY_MAP_ORIGIN_Y_INDEX] = Math.floor(originY / plan.scale);
    values[CLARITY_BASE_SCALE_INDEX] = baseScale;
    values[CLARITY_BASE_ORIGIN_X_INDEX] = Math.floor(originX / baseScale);
    values[CLARITY_BASE_ORIGIN_Y_INDEX] = Math.floor(originY / baseScale);
    return { ...plan, baseScale };
  }

  // A measurement patch can read Clarity's map from a reduced render of the
  // whole frame (`measurementClaritySurround`) instead of building it from
  // its own halo. The map texture then covers the blocks the halo rectangle
  // touches plus this margin, which is as far as the B-spline reads past the
  // block a pixel is in.
  const SURROUND_MAP_MARGIN = 2;

  function surroundMapRect(haloRect, scale) {
    const x = Math.floor(haloRect.x / scale) - SURROUND_MAP_MARGIN;
    const y = Math.floor(haloRect.y / scale) - SURROUND_MAP_MARGIN;
    return {
      x, y,
      width: Math.ceil((haloRect.x + haloRect.width) / scale) + SURROUND_MAP_MARGIN - x,
      height: Math.ceil((haloRect.y + haloRect.height) / scale) + SURROUND_MAP_MARGIN - y,
    };
  }

  // The grade as the halo sees it when those maps come from the surround:
  // that Clarity reaches no further than the tile itself.
  function surroundHaloParams(params, surround) {
    if (!surround?.global) return params;
    const values = params.slice();
    values[GPU_PARAMS.CLARITY_AMOUNT] = 0;
    return values;
  }

  function surroundHaloLocals(locals, lane, surround) {
    if (!surround?.locals.size) return locals;
    return locals.map((local) => {
      const grade = local[`${lane}_grade`];
      if (!surround.locals.has(local.id) || !grade?.detail) return local;
      return { ...local, [`${lane}_grade`]: { ...grade, detail: { ...grade.detail, clarity_amount: 0 } } };
    });
  }

  /**
   * Model a Tiled execution of the same graph.
   *
   * Direct sizes every intermediate to the whole output, which is what puts a
   * 42 MP or 8K graph over the budget. Tiled keeps the source and the
   * presentation surface whole but sizes the working set to one tile plus its
   * halo, so peak residency stops following the image.
   */
  // Keep standalone planning and the GPU allocator on the same model.
  function hslSelectionBytes(width, height, options) {
    const count = Math.max(0, Math.floor(Number(options.hslSelectionChannels) || 0));
    if (!count) return 0;
    const cell = Math.max(1, Math.floor(Number(options.hslSelectionCell) || 1));
    const HSL = globalThis.HDRHslSelectionGpu || require("./hsl-selection-gpu.js").HslSelectionGpu;
    return HSL.capacityBytes(HSL.capacity(width, height, count, cell));
  }

  function buildTiledPlan(options = {}) {
    const width = Math.max(1, Math.floor(Number(options.width) || 1));
    const height = Math.max(1, Math.floor(Number(options.height) || 1));
    const tileSize = Math.max(64, Math.floor(Number(options.tileSize) || DEFAULT_TILE_SIZE));
    const halo = Math.max(0, Math.floor(Number(options.halo) || 0));
    const sourceBytesPerPixel = options.sourceBytesPerPixel === 16 ? 16 : 8;
    const detailActive = options.detailActive !== false;
    const spatialActive = options.spatialActive !== false;
    const denoiseLevels = Math.max(0, Math.min(4, Math.floor(Number(options.denoiseLevels ?? 0) || 0)));
    const retainedPresentation = options.retainedPresentation !== false;
    const contingencyFraction = Number.isFinite(Number(options.contingencyFraction))
      ? Math.max(0, Number(options.contingencyFraction))
      : GPU_PLAN_CONTINGENCY_FRACTION;

    const columns = Math.ceil(width / tileSize);
    const rows = Math.ceil(height / tileSize);
    const tileCount = columns * rows;
    // The working tile is one full tile plus its halo on every side, which is
    // the largest tile the graph ever has to hold.
    const workWidth = Math.min(width, tileSize + halo * 2);
    const workHeight = Math.min(height, tileSize + halo * 2);
    const workPixels = workWidth * workHeight;

    const entries = [];
    const add = (id, category, lifetime, bytes, detail = {}) => {
      if (bytes > 0) entries.push({ id, category, lifetime, bytes, ...detail });
    };

    // Whole-image resources that tiling does not shrink.
    add("bloom-prefix", "bloom", "cached", Number(options.bloomPrefixBytes) || 0);
    add("bloom-map", "bloom", "cached", Number(options.bloomMapBytes) || 0);
    add("source-proxy", "source", "cached", width * height * sourceBytesPerPixel, { bytesPerPixel: sourceBytesPerPixel });
    add("presentation-surface", "presentation", "resident", width * height * 8, { whole: true });

    // Per-tile working set, sized to one tile rather than to the image.
    add("tile-grading-core", "grading", "resident", workPixels * 8 * 4, { textures: 4, tile: true });
    if (options.detailPyramid) add("tile-detail-pyramid", "detail", "transient", graphScaleContract().detailPyramidBytes(workWidth, workHeight, true));
    if (detailActive) {
      add("tile-detail-packed-cache", "detail", "cached",
        Math.max(0, Math.floor(Number(options.detailCacheBytes) || width * height * 8)),
        { textures: "one packed RGBA16F band tile per resident output tile", tile: true });
      add("tile-detail-horizontal-scratch", "detail", "transient", workPixels * 8,
        { textures: 1, tile: true });
    }
    if (spatialActive) {
      add("tile-spatial-film", "spatial", "resident",
        Math.ceil(workWidth / spatialGridScale(width, height)) * Math.ceil(workHeight / spatialGridScale(width, height)) * 8 * 2,
        { textures: 2, tile: true });
    }
    add("tile-hsl-selection", "hsl-selection", "resident", hslSelectionBytes(workWidth, workHeight, options),
      { tile: true, channels: options.hslSelectionChannels || 0 });
    if (denoiseLevels > 0) {
      const denoise = denoiseLogicalBytes(workWidth, workHeight, denoiseLevels);
      add("tile-denoise-evidence", "denoise", "cached", denoise.evidenceBytes, { levels: denoiseLevels, tile: true });
      add("tile-denoise-resolved", "denoise", "resident", denoise.resolvedBytes, { tile: true });
      add("tile-denoise-scratch", "denoise", "transient", denoise.reconstructionScratchBytes, { tile: true });
    }
    if (options.cleanGrain) {
      add("tile-clean-grain", "denoise", "transient", workPixels * 16 * 4, { tiles: 4 });
    }
    add("tile-result-cache", "tile-cache", "cached",
      Math.max(0, Math.floor(Number(options.tileCacheBytes) || 0)), { tile: true });
    add("upload-staging", "staging", "transient", Math.max(0, Math.floor(Number(options.stagingBytes) || 0)));
    add("parameter-buffers", "parameter", "resident", Math.max(0, Math.floor(Number(options.parameterBufferBytes) || 0)));

    const sumBy = (lifetime) => entries
      .filter((entry) => entry.lifetime === lifetime)
      .reduce((total, entry) => total + entry.bytes, 0);
    const residentBytes = sumBy("resident");
    const cachedBytes = sumBy("cached");
    const transientBytes = sumBy("transient");
    const retainedPresentationOverlapBytes = retainedPresentation ? width * height * 8 : 0;
    if (retainedPresentationOverlapBytes > 0) {
      entries.push({
        id: "retained-presentation-overlap",
        category: "presentation",
        lifetime: "overlap",
        bytes: retainedPresentationOverlapBytes,
      });
    }
    const beforeContingency = residentBytes + cachedBytes + transientBytes + retainedPresentationOverlapBytes;
    const contingencyBytes = Math.round(beforeContingency * contingencyFraction);
    if (contingencyBytes > 0) {
      entries.push({ id: "contingency-margin", category: "margin", lifetime: "margin", bytes: contingencyBytes });
    }

    return {
      mode: "tiled",
      width,
      height,
      tileSize,
      halo,
      columns,
      rows,
      tileCount,
      workWidth,
      workHeight,
      entries,
      totals: {
        residentBytes,
        cachedBytes,
        transientBytes,
        retainedPresentationOverlapBytes,
        contingencyBytes,
        peakLogicalBytes: beforeContingency + contingencyBytes,
      },
    };
  }

  function buildRenderPlan(options = {}) {
    const width = Math.max(1, Math.floor(Number(options.width) || 1));
    const height = Math.max(1, Math.floor(Number(options.height) || 1));
    const pixels = width * height;
    const spatialPixels = Math.ceil(width / spatialGridScale(width, height)) * Math.ceil(height / spatialGridScale(width, height));
    const sourceBytesPerPixel = options.sourceBytesPerPixel === 16 ? 16 : 8;
    const detailActive = options.detailActive !== false;
    const spatialActive = options.spatialActive !== false;
    const denoiseLevels = Math.max(0, Math.min(4, Math.floor(Number(options.denoiseLevels ?? 0) || 0)));
    const cachedProxyLevels = Math.max(1, Math.floor(Number(options.cachedProxyLevels ?? 1) || 1));
    // The live planner knows what each resident source level really occupies.
    // Charging the current frame's size once per cached level counted a 1024
    // px mip as if it were native, so a 42 MP render was charged 2.37 GB for
    // 339 MB of source.
    const residentSourceBytes = Number.isFinite(Number(options.sourceProxyBytes))
      ? Math.max(0, Number(options.sourceProxyBytes)) : null;
    const maskCount = Math.max(0, Math.floor(Number(options.maskCount) || 0));
    const booleanMaskPasses = Math.max(0, Math.floor(Number(options.booleanMaskPasses) || 0));
    const sceneLuminanceEntries = Math.max(0, Math.floor(Number(options.sceneLuminanceEntries) || 0));
    const comparisonLanes = Math.max(0, Math.floor(Number(options.comparisonLanes) || 0));
    const scopeBytes = Math.max(0, Math.floor(Number(options.scopeBytes) || 0));
    const parameterBufferBytes = Math.max(0, Math.floor(Number(options.parameterBufferBytes) || 0));
    const stagingBytes = Math.max(0, Math.floor(Number(options.stagingBytes) || 0));
    const retainedPresentation = options.retainedPresentation !== false;
    const contingencyFraction = Number.isFinite(Number(options.contingencyFraction))
      ? Math.max(0, Number(options.contingencyFraction))
      : GPU_PLAN_CONTINGENCY_FRACTION;

    const entries = [];
    const add = (id, category, lifetime, bytes, detail = {}) => {
      if (bytes > 0) entries.push({ id, category, lifetime, bytes, ...detail });
    };

    add("source-proxy", "source", "cached", residentSourceBytes ?? pixels * sourceBytesPerPixel * cachedProxyLevels,
      { levels: cachedProxyLevels, bytesPerPixel: sourceBytesPerPixel, measured: residentSourceBytes !== null });
    add("grading-core", "grading", "resident", pixels * 8 * 4, { textures: 4 });
    if (options.detailPyramid) add("detail-pyramid", "detail", "resident", graphScaleContract().detailPyramidBytes(width, height));
    if (detailActive) add("grading-detail", "detail", "resident", pixels * 8 * 2, { textures: 2 });
    if (spatialActive) add("spatial-film", "spatial", "resident", spatialPixels * 8 * 2, { textures: 2 });
    add("hsl-selection", "hsl-selection", "resident", hslSelectionBytes(width, height, options),
      { channels: options.hslSelectionChannels || 0 });

    if (denoiseLevels > 0) {
      const denoise = denoiseLogicalBytes(width, height, denoiseLevels);
      add("denoise-evidence", "denoise", "cached", denoise.evidenceBytes, { levels: denoiseLevels });
      add("denoise-resolved", "denoise", "resident", denoise.resolvedBytes);
      add("denoise-reconstruction-scratch", "denoise", "transient", denoise.reconstructionScratchBytes);
    }
    if (options.cleanGrain) add("clean-grain", "denoise", "cached", pixels * 16);

    add("cpu-mask-leaves", "mask", "cached", pixels * maskCount, { masks: maskCount });
    add("boolean-mask-nodes", "mask", "resident", pixels * 2 * booleanMaskPasses, { passes: booleanMaskPasses });
    add("scene-luminance", "mask", "cached", pixels * 2 * sceneLuminanceEntries, { entries: sceneLuminanceEntries });
    add("bloom-prefix", "bloom", "cached", Number(options.bloomPrefixBytes) || 0);
    add("bloom-map", "bloom", "cached", Number(options.bloomMapBytes) || 0);
    add("scope-pool", "scope", "resident", scopeBytes);
    add("parameter-buffers", "parameter", "resident", parameterBufferBytes);
    add("upload-staging", "staging", "transient", stagingBytes);
    // A comparison canvas owns a second graph of the same size.
    add("comparison-lanes", "comparison", "resident", comparisonLanes * pixels * 8 * 4, { lanes: comparisonLanes });

    const sumBy = (lifetime) => entries
      .filter((entry) => entry.lifetime === lifetime)
      .reduce((total, entry) => total + entry.bytes, 0);
    const residentBytes = sumBy("resident");
    const cachedBytes = sumBy("cached");
    const transientBytes = sumBy("transient");

    // PRD 2.2 keeps the previous accepted image alive while the replacement is
    // built, so its surface overlaps the new graph and must be admitted.
    const retainedPresentationOverlapBytes = retainedPresentation ? pixels * 8 : 0;
    if (retainedPresentationOverlapBytes > 0) {
      entries.push({
        id: "retained-presentation-overlap",
        category: "presentation",
        lifetime: "overlap",
        bytes: retainedPresentationOverlapBytes,
      });
    }

    const beforeContingency = residentBytes + cachedBytes + transientBytes + retainedPresentationOverlapBytes;
    const contingencyBytes = Math.round(beforeContingency * contingencyFraction);
    if (contingencyBytes > 0) {
      entries.push({
        id: "contingency-margin",
        category: "margin",
        lifetime: "margin",
        bytes: contingencyBytes,
        fraction: contingencyFraction,
      });
    }
    const peakLogicalBytes = beforeContingency + contingencyBytes;

    const budgetBytes = normalizeGpuBudgetBytes(options.budget);
    const limits = options.limits || null;
    const maxTextureDimension2D = Number(limits?.maxTextureDimension2D) || null;

    const violations = [];
    if (maxTextureDimension2D && (width > maxTextureDimension2D || height > maxTextureDimension2D)) {
      violations.push({
        rule: "maxTextureDimension2D",
        detail: `${width}x${height} exceeds the device limit of ${maxTextureDimension2D}`,
      });
    }
    if (peakLogicalBytes > budgetBytes) {
      violations.push({
        rule: "budget",
        detail: `predicted peak ${peakLogicalBytes} exceeds the configured budget ${budgetBytes}`,
      });
    }
    if (options.formatsSupported === false) {
      violations.push({ rule: "formats", detail: "a planned texture format or usage is unsupported" });
    }
    if (options.allocationBackoff) {
      violations.push({ rule: "allocation-backoff", detail: String(options.allocationBackoff) });
    }

    // The Tiled alternative is computed for every plan, so a Direct refusal
    // always arrives with the execution that replaces it rather than with a
    // question about the resolution.
    const tiled = buildTiledPlan({
      ...options,
      width,
      height,
      sourceBytesPerPixel,
      detailActive,
      spatialActive,
      denoiseLevels,
      contingencyFraction,
      retainedPresentation,
      stagingBytes,
      parameterBufferBytes,
    });

    return {
      width,
      height,
      pixelCount: pixels,
      entries,
      totals: {
        residentBytes,
        cachedBytes,
        transientBytes,
        retainedPresentationOverlapBytes,
        contingencyBytes,
        peakLogicalBytes,
      },
      tiled,
      budgetBytes,
      limits,
      decision: {
        // Admission chooses how to execute. It never changes the selected
        // resolution: PRD 4.3 requires allocation failure to retry through
        // Tiled execution instead of silently reducing the tier.
        //
        // `executionOverride` forces one route for testing. It can only make
        // admission *more* conservative or equal to it: forcing Tiled is always
        // safe, and forcing Direct is honoured only when admission would have
        // allowed it anyway. Otherwise the override could ask for a render the
        // budget cannot hold, and a diagnostic switch has no business
        // overriding the memory guard.
        mode: options.executionOverride === "tiled" ? "tiled"
          : options.executionOverride === "direct" && violations.length === 0 ? "direct"
            : violations.length ? "tiled" : "direct",
        overridden: options.executionOverride === "tiled"
          || (options.executionOverride === "direct" && violations.length === 0),
        overrideRefused: options.executionOverride === "direct" && violations.length > 0,
        admitted: violations.length === 0,
        violations,
        tier: options.tier ?? null,
      },
    };
  }

