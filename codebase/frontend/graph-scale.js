(function () {
  "use strict";

  const GPU_PARAMS = ((typeof window !== "undefined" && window.HDRGpuParamLayout)
    || (typeof module !== "undefined" && module.exports && require("./gpu-param-layout.js").HDRGpuParamLayout)).indices;
  const MASK_PARAMS = ((typeof window !== "undefined" && window.HDRGpuPassLayouts)
    || (typeof module !== "undefined" && module.exports && require("./gpu-param-layout.js").HDRGpuPassLayouts)).indices;

  /**
   * The processing-scale contract for the preview graph (sprint PRD Phase 3
   * item 3; PRD 5.9 module parity policy).
   *
   * Every spatial module in the graph is asked two questions at a processing
   * scale that is not necessarily native: where is its radius, and how far past
   * its own rectangle does it read. This module answers both in one place, so
   * the declaration below is the contract and the functions beside it are its
   * arithmetic. `webgpu-preview.js` consumes them for the tile halo, which is
   * the number a missing conversion would turn into a seam.
   *
   * The scale itself is the ratio the CPU reference already uses:
   *
   *     source_pixel_scale = min(1, processing_edge / source_long_edge)
   *
   * (`render_cache.py`, `sessions.py`, `detail.py`). Processing never exceeds
   * native 1.0: CSS magnification must not buy more pixels (PRD 4.2). A radius
   * the user authored in source pixels -- Detail's sharpen radius is the one
   * live case -- converts by multiplying by this scale. A radius authored as a
   * fraction of the frame or as a physical distance on the film plane does not
   * convert at all, because the processing frame is the frame.
   *
   * This file is pure arithmetic and declarations. It holds no GPU resources
   * and performs no rendering, so it is unit-testable on its own.
   */

  const CONTRACT_VERSION = 1;

  // The coarsest grid the spatial stage (halation and bloom) runs on, and the
  // alignment every tile halo keeps: a halo that is a multiple of four starts
  // on a texel of every grid `spatialGridScale` can choose.
  const SPATIAL_SCALE = 4;

  /**
   * How many frame pixels one spatial texel covers, for a frame of this size.
   * Mirrors `spatialScale()` in the shader.
   *
   * NEXT-01 #1: a fixed quarter-resolution grid made the halation glow (0.2%
   * of a 35mm diagonal: about 2 px on a 905 px Fit preview) narrower than one
   * texel, so the effect and the Show halation map went blocky at Fit and
   * changed with zoom while the export stayed the same. The grid now keeps
   * the default glow at about two texels or more at every frame size.
   */
  function spatialGridScale(width, height) {
    const longEdge = Math.max(finiteNumber(width, 1), finiteNumber(height, 1));
    if (longEdge >= 4096) return 4;
    return longEdge >= 2048 ? 2 : 1;
  }

  // Film gate widths the pixels-per-mm conversion divides by, in millimetres.
  // p[140] and p[141] are the gate dimensions, p[142] selects the axis the
  // pixels-per-mm figure is taken from (0 = longer, 1 = width, 2 = height).
  const FILM_GATE_WIDTH_INDEX = GPU_PARAMS.FILM_GATE_WIDTH_MM;
  const FILM_GATE_HEIGHT_INDEX = GPU_PARAMS.FILM_GATE_HEIGHT_MM;
  const FILM_GATE_AXIS_INDEX = GPU_PARAMS.FILM_GATE_AXIS;

  function finiteNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  /**
   * The canonical processing scale of one pass.
   *
   * `sourceSize` is the imported source's dimensions, before geometry;
   * `frame.longEdge` is the requested source proxy resolution, before
   * geometry. Cropping changes the frame dimensions, not the source-pixel
   * pitch. Dimension-only callers retain the uncropped fallback. The result
   * is clamped to 1.0 so an upscaled view is not treated
   * as a reason to process more pixels.
   */
  function processingScaleFor(sourceSize, frame) {
    const frameWidth = Math.max(1, finiteNumber(frame?.width, 1));
    const frameHeight = Math.max(1, finiteNumber(frame?.height, 1));
    const sourceLongEdge = Math.max(
      finiteNumber(sourceSize?.width, 0) || frameWidth,
      finiteNumber(sourceSize?.height, 0) || frameHeight,
    );
    const processingEdge = finiteNumber(frame?.longEdge, 0) || Math.max(frameWidth, frameHeight);
    return Math.min(1, processingEdge / Math.max(1, sourceLongEdge));
  }

  /**
   * Which optional stages this parameter set actually switches on.
   *
   * The planner, the encoder and the halo all ask this question, so it is
   * answered once, from grade-derived slots only, and must not depend on the
   * scale: a coarse pass and a refined pass enable the same modules (PRD 4.3).
   */
  function graphActivity(params) {
    const filmActive = params[GPU_PARAMS.FILM_RESPONSE_ENABLED] > 0.5 && params[GPU_PARAMS.FILM_LOOK_STRENGTH] > 0;
    // Only Halation needs the per-tile spatial scratch pair.
    const spatialActive = filmActive && params[GPU_PARAMS.HALATION_ENABLED] > 0.5;
    return {
      spatialActive,
      filmNeighbourhoodActive: spatialActive || (filmActive && (params[GPU_PARAMS.FILM_RESOLUTION] < 1 || params[GPU_PARAMS.SCAN_SHARPENING] > 0)),
      detailActive: params[GPU_PARAMS.DETAIL_ENABLED] > 0.5
        && (Math.abs(params[GPU_PARAMS.TEXTURE_AMOUNT]) > 0.000001 || Math.abs(params[GPU_PARAMS.CLARITY_AMOUNT]) > 0.000001 || params[GPU_PARAMS.SHARPEN_AMOUNT] > 0.000001),
    };
  }

  function localDetailGrade(local, lane) {
    return local?.[`${lane}_grade`]?.detail || {};
  }

  /**
   * Whether a local grade switches its Detail stage on. The encoder asks this
   * to pick the ordered local chain and the halo asks it to decide whether to
   * reserve one; one answer, so a local cannot be active for just one of them.
   */
  function localDetailActive(grade) {
    const detail = grade?.detail || {};
    return [detail.texture_amount, detail.clarity_amount, detail.sharpen_amount]
      .some((value) => Math.abs(Number(value) || 0) > 0.000001);
  }

  function globalDetailReadsPackedBands(params) {
    const threshold = Math.fround(0.000001);
    return params[GPU_PARAMS.DETAIL_ENABLED] > 0.5
      && (Math.abs(params[GPU_PARAMS.TEXTURE_AMOUNT]) > threshold || Math.abs(params[GPU_PARAMS.CLARITY_AMOUNT]) > threshold || params[GPU_PARAMS.SHARPEN_AMOUNT] > threshold);
  }

  function localDetailReadsPackedBands(params) {
    const threshold = Math.fround(0.000001);
    return Math.abs(params[MASK_PARAMS.LOCAL.TEXTURE_AMOUNT]) > threshold
      || Math.abs(params[MASK_PARAMS.LOCAL.CLARITY_AMOUNT]) > threshold || params[MASK_PARAMS.LOCAL.SHARPEN_AMOUNT] > threshold;
  }

  // Sharpen is independent of the contrast-detail pyramid.
  function detailRadii(width, height, params, locals = [], lane = "hdr") {
    const rawScale = finiteNumber(params?.[155], 0) || 1;
    const radius = detail => Math.min(3, Math.max(0.3, finiteNumber(detail.sharpen_radius_px, 0.8)));
    return {
      sourcePixelScale: rawScale,
      global: [0, Math.max(0.30, finiteNumber(params?.[153], 0) * rawScale)],
      locals: locals.map(local => [0, Math.max(.3, radius(localDetailGrade(local, lane)) * rawScale)]),
    };
  }

  /** Whether global Clarity runs, and so whether the frame map is needed. */
  function clarityActive(params) {
    return params[GPU_PARAMS.DETAIL_ENABLED] > 0.5 && Math.abs(finiteNumber(params[GPU_PARAMS.CLARITY_AMOUNT], 0)) > 0.000001;
  }

  function localClarityActive(grade) {
    return Math.abs(finiteNumber(grade?.detail?.clarity_amount, 0)) > 0.000001;
  }

  // Compact Texture uses four half-grid taps plus pool/interpolation.
  const TEXTURE_COMPACT_REACH = 11;

  function detailPyramidBytes(width, height, tiled = false) {
    const extra = Number(tiled);
    return 12 * Math.ceil((width + extra) / 2) * Math.ceil((height + extra) / 2)
      + 16 * Math.ceil((width + 3 * extra) / 4) * Math.ceil((height + 3 * extra) / 4);
  }

  /** The local stages consume their predecessors, so their reaches add. */
  function detailReach(width, height, params, localAdjustments = [], lane = "hdr") {
    const { global, locals } = detailRadii(width, height, params, localAdjustments, lane);
    const packedReach = ([, sharp], texture, sharpen) => Math.max(
      texture ? TEXTURE_COMPACT_REACH : 0,
      sharpen ? Math.max(1, sharpenBlurReach(sharp + 0.0001)) : 0,
    );
    let result = globalDetailReadsPackedBands(params)
      ? packedReach(global, Math.abs(params[GPU_PARAMS.TEXTURE_AMOUNT]) > Math.fround(0.000001),
        params[GPU_PARAMS.SHARPEN_AMOUNT] > Math.fround(0.000001)) : 0;
    if (clarityActive(params)) result = Math.max(result, 68);
    locals.forEach((radii, index) => {
      const grade = localAdjustments[index]?.[`${lane}_grade`];
      const texture = Math.abs(finiteNumber(grade?.detail?.texture_amount, 0)) > 0.000001;
      const sharpen = finiteNumber(grade?.detail?.sharpen_amount, 0) > 0.000001;
      result += Math.max(packedReach(radii, texture, sharpen),
        localClarityActive(grade) ? 68 : 0);
    });
    return result;
  }

  function sharpenBlurReach(sigma) {
    if (sigma < 0.35) return 0;
    let width = Math.max(3, Math.round(Math.sqrt(4 * sigma * sigma + 1)));
    if (width % 2 === 0) width += 1;
    return 3 * Math.floor(width / 2);
  }

  /**
   * The reaches the film stage reads at, before they are composed into one
   * halo. Every number mirrors a line of the shader, because a halo derived
   * differently from the radius it covers is a seam waiting to appear at one
   * particular setting.
   */
  function spatialReachDetail(width, height, params) {
    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
    const grid = spatialGridScale(width, height);
    const quarter = [
      Math.ceil(Math.max(1, finiteNumber(width, 1)) / grid),
      Math.ceil(Math.max(1, finiteNumber(height, 1)) / grid),
    ];
    // The shader caps a blur at 256 full-resolution pixels (the CPU/export
    // cap), which is 256 / grid texels.
    const blurCap = 256 / grid;
    const halationActive = params[GPU_PARAMS.HALATION_ENABLED] > 0.5;

    // `spatialBlur`: a Gaussian sampled one texel apart out to floor(radius),
    // in quarter-resolution texels, capped at 64 by the shader exactly as it
    // is here. Rounding up below reserves one texel more than the kernel
    // reaches, which is the right way round: a halo shorter than the kernel
    // substitutes the tile's edge for the picture and shows a seam.
    let blurTexels = 0;
    if (halationActive) {
      // `filmPixelsPerMm` over the frame's quarter-resolution size.
      const pixelsPerMm = filmPixelsPerMm(...quarter, params);
      blurTexels += clamp(pixelsPerMm * 43.2666153 * Math.max(finiteNumber(params[GPU_PARAMS.HALATION_RADIUS], 0), 0) / 100, 0.25, blurCap);
    }

    // Full-resolution reads: halation's edge source from `filmPhysicalOffset`,
    // plus the
    // film-resolution blur from `filmPhysicalBlur(<= 0.12, 32)`. The separable
    // passes reach exactly +/- their radius on each axis.
    const frameWidth = Math.max(1, finiteNumber(width, 1));
    const frameHeight = Math.max(1, finiteNumber(height, 1));
    const framePixelsPerMm = filmPixelsPerMm(frameWidth, frameHeight, params);
    const physicalOffset = (percent, maximum) => clamp(
      Math.round(framePixelsPerMm * 43.2666153 * Math.max(percent, 0) / 100), 1, maximum,
    );
    let direct = 0;
    if (halationActive) {
      direct += clamp(Math.floor(physicalOffset(finiteNumber(params[GPU_PARAMS.HALATION_RADIUS], 0), 256) / 4), 1, 16);
    }
    if (params[GPU_PARAMS.FILM_RESOLUTION] < 1) {
      direct += physicalOffset(0.04 + 0.08 * (1 - params[GPU_PARAMS.FILM_RESOLUTION]), 32);
    }

    if (params[GPU_PARAMS.SCAN_SHARPENING] > 0) {
      direct += Math.floor(4 * 0.7 * clamp(finiteNumber(params[GPU_PARAMS.SOURCE_PIXEL_SCALE], 1), 0.05, 1) + 0.5);
      // Scan can carry the last native pixel of its input into the next
      // Halation texel. Keep that cell's full source block at radius jumps.
      if (halationActive) direct += grid - 1;
    }
    // Normalized sampling can round to either side of the center even at
    // grid 1. The Halation pass rectangles reserve that adjacent texel.
    const sampleTexels = halationActive ? 1 : 0;
    const total = (Math.ceil(blurTexels) + sampleTexels) * grid + Math.ceil(direct);
    return {
      quarter,
      blurTexels,
      direct,
      total: total > 0 ? Math.ceil(total / SPATIAL_SCALE) * SPATIAL_SCALE : 0,
    };
  }

  // All write rectangles below are half-open, relative to the original
  // work texture. Scissoring never changes viewport, phase or shader bounds.
  function intersectPassRect(a, b) {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const width = Math.min(a.x + a.width, b.x + b.width) - x;
    const height = Math.min(a.y + a.height, b.y + b.height) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
  }

  function unionPassRect(a, b) {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x,
      height: Math.max(a.y + a.height, b.y + b.height) - y };
  }

  function expandPassRect(rect, x, y, bounds) {
    return intersectPassRect({
      x: rect.x - x, y: rect.y - y, width: rect.width + 2 * x, height: rect.height + 2 * y,
    }, bounds);
  }

  function scalePassRect(rect, scale) {
    return { x: rect.x * scale, y: rect.y * scale, width: rect.width * scale, height: rect.height * scale };
  }

  // Translate a frame rectangle without moving the texture origin.
  function tilePassRect(rect, tileRegion) {
    return { ...rect, x: rect.x - tileRegion.x, y: rect.y - tileRegion.y };
  }

  // Only merge face-adjacent rectangles whose union has no holes. Keep the
  // original tile objects for the pan scheduler and packed-band publication.
  // The cap applies to the shared texture's width * height, not each batch in
  // isolation (a wide and a tall batch still share one allocation).
  function batchGradeTiles(tiles, work, maxPixels, maxDimension, fitsGrowth = null) {
    const batches = [...tiles];
    let { width, height } = work;
    for (;;) {
      let best = null;
      for (let i = 0; i < batches.length; i++) {
        const a = batches[i];
        for (let j = i + 1; j < batches.length; j++) {
          const b = batches[j];
          const rect = unionPassRect(a.rect, b.rect);
          if (rect.width * rect.height !== a.rect.width * a.rect.height + b.rect.width * b.rect.height) continue;
          const haloRect = unionPassRect(a.haloRect, b.haloRect);
          const w = Math.max(width, haloRect.width), h = Math.max(height, haloRect.height);
          if (w > maxDimension || h > maxDimension || w * h > maxPixels || (fitsGrowth && !fitsGrowth(w, h))) continue;
          const saved = a.haloRect.width * a.haloRect.height + b.haloRect.width * b.haloRect.height
            - haloRect.width * haloRect.height;
          // Zero halo still benefits from fewer command passes.
          if (saved < 0 || (best && (saved < best.saved || (saved === best.saved && w * h >= best.w * best.h)))) continue;
          best = { i, j, a, b, rect, haloRect, w, h, saved };
        }
      }
      if (!best) break;
      const { i, j, a, b, rect, haloRect, w, h } = best;
      const members = [...(a.members || [a]), ...(b.members || [b])];
      batches[i] = { rect, haloRect, halo: a.halo, members, key: `batch:${a.key}:${b.key}` };
      batches.splice(j, 1);
      width = w;
      height = h;
    }
    return { tiles: batches, work: { width, height } };
  }

  function gradeTileMembers(tile) {
    return tile.members || [tile];
  }

  function bilinearSpatialRect(rect, grid, bounds) {
    const first = (p) => Math.floor((p + 0.5) / grid - 0.5);
    // At grid 1, hardware normalized sampling may round just to either
    // side of a texel center. Retain both adjacent taps, even at weight 0.
    const x = first(rect.x) - (grid === 1 ? 1 : 0);
    const y = first(rect.y) - (grid === 1 ? 1 : 0);
    return intersectPassRect({ x, y,
      width: first(rect.x + rect.width - 1) + 2 - x,
      height: first(rect.y + rect.height - 1) + 2 - y,
    }, bounds);
  }

  function filmPixelsPerMm(width, height, params) {
    const across = width / params[FILM_GATE_WIDTH_INDEX];
    const down = height / params[FILM_GATE_HEIGHT_INDEX];
    const axis = params[FILM_GATE_AXIS_INDEX];
    return axis > 1.5 ? across : axis > 0.5 && axis < 1.5 ? down : Math.max(across, down);
  }

  function filmPassSupport(width, height, params) {
    const grid = spatialGridScale(width, height);
    const active = params[GPU_PARAMS.FILM_RESPONSE_ENABLED] >= 0.5 && params[GPU_PARAMS.FILM_LOOK_STRENGTH] > 0;
    const halation = active && params[GPU_PARAMS.HALATION_ENABLED] > 0.5;
    const scatter = active && params[GPU_PARAMS.FILM_RESOLUTION] < 1;
    const map = active && ((halation && params[GPU_PARAMS.HALATION_VIEW_MAP] > 0.5)
      || (params[GPU_PARAMS.GRAIN_ENABLED] > 0.5 && params[GPU_PARAMS.GRAIN_VIEW_MAP] > 0.5));
    const clamp = (value, lo, hi) => Math.min(hi, Math.max(value, lo));
    const scale = clamp(params[GPU_PARAMS.SOURCE_PIXEL_SCALE], 0.05, 1);
    const ppm = filmPixelsPerMm(width, height, params);
    const spatialPpm = filmPixelsPerMm(Math.ceil(width / grid), Math.ceil(height / grid), params);
    const physical = (percent) => ppm * (43.2666153 * Math.max(percent, 0) / 100);
    // The shader rounds in f32. Bias the upper bound by a fraction of a tap
    // to include a tap when float32 and float64 straddle the rounding point.
    const roundUp = (value) => Math.floor(value + 0.5001);
    const halationPercent = params[GPU_PARAMS.HALATION_RADIUS];
    return {
      grid, halation, scatter,
      scanRadius: active && !map && params[GPU_PARAMS.SCAN_SHARPENING] > 0 ? roundUp(4 * 0.7 * scale) : 0,
      scatterRadius: scatter ? clamp(roundUp(physical(0.04 + 0.08 * (1 - params[GPU_PARAMS.FILM_RESOLUTION]))), 1, 32) : 0,
      halationEdge: halation ? clamp(Math.floor(roundUp(physical(halationPercent)) / 4), 1, 16) : 0,
      halationRadius: halation ? Math.floor(clamp(spatialPpm * (43.2666153 * Math.max(halationPercent, 0) / 100)
        + 0.0001, 0.25, 256 / grid)) : 0,
    };
  }

  function separablePassRects(output, radii, bounds) {
    const across = radii.map(radius => expandPassRect(output, 0, radius, bounds));
    const radius = Math.max(...radii);
    return { across, output, extract: expandPassRect(output, radius, radius, bounds) };
  }

  // Walk the existing film graph backwards, including the scan blend with
  // the pre-film image and both reads of the halation edge qualification.
  function filmTilePassRects(output, bounds, support) {
    const { grid } = support;
    const spatial = { x: 0, y: 0, width: Math.ceil(bounds.width / grid), height: Math.ceil(bounds.height / grid) };
    const scan = output;
    const finish = expandPassRect(scan, support.scanRadius, support.scanRadius, bounds);
    let film = finish;
    let halation;
    if (support.halation) {
      halation = separablePassRects(bilinearSpatialRect(finish, grid, spatial), [support.halationRadius], spatial);
      film = expandPassRect(unionPassRect(finish, scalePassRect(halation.extract, grid)),
        support.halationEdge, support.halationEdge, bounds);
    }
    const scatterInput = expandPassRect(film, support.scatterRadius, support.scatterRadius, bounds);
    const input = unionPassRect(scatterInput, scan);
    return { output, scan, finish, scatter: film, halation, input };
  }

  function detailPassSupport(params, local = false) {
    const keys = local ? MASK_PARAMS.LOCAL : GPU_PARAMS;
    const texture = Math.abs(params[keys.TEXTURE_AMOUNT]) > Math.fround(0.000001);
    const sharpen = params[keys.SHARPEN_AMOUNT] > Math.fround(0.000001);
    const sharp = Math.max(0.30, params[keys.SHARPEN_RADIUS] * params[keys.SOURCE_PIXEL_SCALE]);
    return { textureReach: Math.abs(params[keys.CLARITY_AMOUNT]) > Math.fround(.000001) ? 68 : texture ? TEXTURE_COMPACT_REACH : 0,
      texture,
      blur: sharpen ? sharpenBlurReach(sharp + .0001) : 0, sharpen };
  }

  function detailTilePassRects(composite, bounds, support, publishCore = null) {
    const packed = publishCore ? unionPassRect(composite, publishCore) : composite;
    const blur = Math.max(support.blur, support.texture ? 7 : 0);
    const horizontal = expandPassRect(packed, 0, blur, bounds);
    const logLuma = expandPassRect(horizontal, blur, 0, bounds);
    const texture = expandPassRect(packed, support.textureReach, support.textureReach, bounds);
    const input = unionPassRect(unionPassRect(logLuma, texture),
      expandPassRect(composite, Number(support.sharpen), Number(support.sharpen), bounds));
    return { composite, vertical: packed, horizontal, logLuma, input };
  }

  function detailCompositeInput(tile, localSupports, support) {
    const bounds = { x: 0, y: 0, width: tile.haloRect.width, height: tile.haloRect.height };
    const core = tilePassRect(tile.rect, tile.haloRect);
    const composite = localSupports.reduceRight((need, local) =>
      local ? detailTilePassRects(need, bounds, local).input : need, core);
    // Sharpen limits the correction to the extrema of the original 3×3 neighbourhood.
    const pad = Number(support.sharpen);
    return expandPassRect(composite, pad, pad, bounds);
  }

  function detailPyramidPassRects(region, packed) {
    const origin = {x: Math.floor(region.x / 2), y: Math.floor(region.y / 2)};
    const bounds = {x: 0, y: 0,
      width: Math.ceil((region.x + region.width) / 2) - origin.x,
      height: Math.ceil((region.y + region.height) / 2) - origin.y};
    const first = (pixel, axis) => Math.floor((region[axis] + pixel + .5) / 2 - .5) - origin[axis];
    const x = first(packed.x, "x"), y = first(packed.y, "y");
    const vertical = intersectPassRect({x, y,
      width: first(packed.x + packed.width - 1, "x") + 2 - x,
      height: first(packed.y + packed.height - 1, "y") + 2 - y}, bounds);
    const horizontal = expandPassRect(vertical, 0, 4, bounds);
    const pool = expandPassRect(horizontal, 4, 0, bounds);
    return {origin, bounds, vertical, horizontal, pool};
  }

  // BW-01: p[177] turns Black & White on, p[178..185] are its sliders; with
  // any slider set, each pixel's colour is the mean of a 5x5 lattice two
  // pixels apart, four pixels either side.
  const BLACK_AND_WHITE_PARAM = GPU_PARAMS.BLACK_AND_WHITE_ENABLED;
  const BLACK_AND_WHITE_GUIDE_REACH = 4;
  function blackAndWhiteGuideReach(params) {
    if (!(params.length > BLACK_AND_WHITE_PARAM + 8) || !(params[BLACK_AND_WHITE_PARAM] > 0.5)) return 0;
    for (let index = 1; index <= 8; index += 1) {
      if (params[BLACK_AND_WHITE_PARAM + index] !== 0) return BLACK_AND_WHITE_GUIDE_REACH;
    }
    return 0;
  }

  function spatialReach(width, height, params) {
    return spatialReachDetail(width, height, params).total;
  }

  /**
   * How far past its rectangle a tile has to be correct for this whole graph.
   *
   * Detail runs before the film stage and the film stage reads a
   * neighbourhood of Detail's output, so the two reaches compose rather than
   * compete. The sum is rounded up to a multiple of four whenever the film
   * stage is involved, because that is what keeps a tile's halo rectangle on
   * a frame quarter-texel boundary and its spatial grid aligned with the
   * frame's.
   */
  function composedReach(width, height, params, localAdjustments = [], lane = "hdr") {
    const { detailActive, filmNeighbourhoodActive } = graphActivity(params);
    const localDetailOn = (Array.isArray(localAdjustments) ? localAdjustments : [])
      .some((local) => localDetailActive(local?.[`${lane}_grade`]));
    const detailHalo = (detailActive || localDetailOn)
      ? detailReach(width, height, params, localAdjustments, lane)
      : 0;
    // Black & White reads each pixel's colour from the source around it
    // (BW_GUIDE_REACH in adjustments.py) before any later stage runs, so that
    // reach adds to whatever Detail and the film stage need.
    // Global HSL is pointwise, with optional whole-frame Feather.
    const blackAndWhiteHalo = blackAndWhiteGuideReach(params);
    const spatialHalo = filmNeighbourhoodActive ? spatialReach(width, height, params) : 0;
    const halo = spatialHalo > 0
      ? Math.ceil((detailHalo + spatialHalo + blackAndWhiteHalo) / SPATIAL_SCALE) * SPATIAL_SCALE
      : detailHalo + blackAndWhiteHalo;
    return { halo, detailHalo, spatialHalo };
  }

  /**
   * Round a composed halo up to a denoise tile's wavelet grid.
   *
   * Decimated planes index from the frame origin. Clean Grain needs the
   * quarter-resolution lattice (four native pixels). The caller gives the
   * reconstruction grid, and rounding up keeps the composed halo conservative.
   */
  function alignReach(halo, alignment) {
    const step = Math.max(1, Math.floor(finiteNumber(alignment, 1)));
    const value = Math.max(0, Math.floor(finiteNumber(halo, 0)));
    return step > 1 && value % step ? Math.ceil(value / step) * step : value;
  }

  // Denoise's grid is a power of two. A 64 px allocation bucket is also
  // aligned on every Film grid and on the smaller Denoise grids.
  function bucketTileHalo(halo, denoiseAlignment) {
    return alignReach(halo, Math.max(64, denoiseAlignment));
  }

  function upstreamTileHalo(detailHalo, blackAndWhiteHalo, denoiseAlignment) {
    return alignReach(Math.ceil(detailHalo + blackAndWhiteHalo), Math.max(SPATIAL_SCALE, denoiseAlignment));
  }

  /**
   * Plan the exact post-Local surface for a batch of pending tiles.
   * The upstream grid covers only its intersection with this surface: using
   * whole border tiles would read beyond the source fetch's composed halo.
   */
  function filmSpatialTilePlan(frame, pending, tileSize, spatialHalo, upstreamHalo, denoiseAlignment = 1, composedCapacity = 0,
    allowPointwise = false, picture = null, filmSupport = null) {
    if (!pending.length || spatialHalo < 0 || (spatialHalo === 0 && !allowPointwise)) return null;
    const alignment = Math.max(SPATIAL_SCALE, denoiseAlignment);
    if (tileSize % alignment) return null;
    const bounds = { x: 0, y: 0, width: frame.width, height: frame.height };
    const support = alignReach(Math.ceil(spatialHalo), alignment);
    const filmTiles = pending.map(tile => {
      const rect = picture ? intersectPassRect(tile.rect, picture) : tile.rect;
      if (!rect) return null;
      if (!filmSupport || !picture) return { ...tile, haloRect: expandPassRect(rect, support, support, bounds) };
      // Trace only the passes that feed these visible pixels. Align the
      // resulting origin to the existing Film and reconstruction lattices,
      // and preserve the underlying scheduler tile for pan accounting.
      const need = filmTilePassRects(rect, bounds, filmSupport).input;
      const x = Math.floor(need.x / alignment) * alignment, y = Math.floor(need.y / alignment) * alignment;
      const right = Math.min(frame.width, Math.ceil((need.x + need.width) / alignment) * alignment);
      const bottom = Math.min(frame.height, Math.ceil((need.y + need.height) / alignment) * alignment);
      return { ...tile, rect, members: [tile], haloRect: { x, y, width: right - x, height: bottom - y } };
    }).filter(Boolean);
    if (!filmTiles.length) return null;
    const region = filmTiles.map(tile => tile.haloRect).reduce(unionPassRect);
    const upstreamTiles = [];
    for (let y = Math.floor(region.y / tileSize) * tileSize; y < region.y + region.height; y += tileSize) {
      for (let x = Math.floor(region.x / tileSize) * tileSize; x < region.x + region.width; x += tileSize) {
        const rect = intersectPassRect(region, { x, y, width: tileSize, height: tileSize });
        upstreamTiles.push({
          key: `upstream:${rect.x},${rect.y},${rect.width},${rect.height}`,
          rect,
          halo: upstreamHalo,
          haloRect: expandPassRect(rect, upstreamHalo, upstreamHalo, bounds),
        });
      }
    }
    const work = halo => ({
      width: Math.min(frame.width, tileSize + 2 * halo),
      height: Math.min(frame.height, tileSize + 2 * halo),
    });
    // Spend any bucket slack on capacity only, without reading a larger
    // rectangle or changing the Phase A/B handoff.
    const upstreamCapacity = Math.max(upstreamHalo, composedCapacity - support);
    const upstreamWork = work(upstreamCapacity);
    const graphWork = picture && filmSupport ? {
      width: Math.max(upstreamWork.width, ...filmTiles.map(t => t.haloRect.width)),
      height: Math.max(upstreamWork.height, ...filmTiles.map(t => t.haloRect.height)),
    } : work(Math.max(upstreamCapacity, support));
    return { region, upstreamTiles, filmTiles, upstreamWork, graphWork };
  }

  /**
   * The declared contract, one entry per module the sprint names.
   *
   * `unit` says what the authored value means before any conversion:
   *   - `frame-diagonal` -- a fraction of the processing frame's diagonal;
   *   - `film-plane`     -- a physical distance on the 35 mm film plane;
   *   - `source-pixels`  -- pixels of the imported source, converted by scale;
   *   - `normalized`     -- 0..1 of the geometry-fixed output;
   *   - `pointwise`      -- no radius at all.
   * `radius` is the conversion in words; `halo` is which reach covers it;
   * `coarse` says whether the module may run at a reduced processing scale
   * (PRD 4.3: only scale-dependent sampling and radii may differ); `cache`
   * names the identity the module's result is keyed by, and `cpuFallback` the
   * reference implementation the parity contract is judged against.
   */
  const MODULE_SCALE_CONTRACT = Object.freeze([
    Object.freeze({
      id: "detail",
      label: "Detail (global)",
      unit: "source-pixels",
      radius: "fixed Texture and Clarity bands, plus Sharpen's authored source-pixel radius",
      halo: "the widest active band (68 processing pixels for Clarity)",
      coarse: "yes",
      cache: "amount-independent packed bands keyed by the upstream Grade",
      cpuFallback: "apply_detail",
    }),
    Object.freeze({
      id: "detail-local",
      label: "Detail (local)",
      unit: "source-pixels",
      radius: "same bands as global Detail, on each local candidate",
      halo: "composed from earlier masked grades",
      coarse: "yes",
      cache: "packed bands keyed by the ordered preceding local adjustments and scale",
      cpuFallback: "apply_local_stack -> _apply_local_grade -> apply_detail",
    }),
    Object.freeze({
      id: "denoise",
      label: "Denoise reconstruction",
      unit: "analysis-grid",
      radius: "the reconstruction's tile origins must land on its sampling grid "
        + "(four native pixels for split Clean Grain), so the composed halo is rounded up to it",
      halo: "wavelet-alignment",
      coarse: "scale-bound: the analysis runs at one long edge and its evidence is indexed "
        + "against that frame, so a pass at another scale renders undenoised rather than "
        + "wrongly until it is re-analysed (item 7 owns making the analysis edge scale-aware)",
      cache: "evidence cache keyed by the proxy identity (which carries long_edge) and the "
        + "locked analysis settings; live reconstruction controls are deliberately absent",
      cpuFallback: "denoise_tiles / denoise_reference",
    }),
    Object.freeze({
      id: "grain",
      label: "Film grain",
      unit: "film-plane",
      radius: "pitch is pixels-per-mm of the processing frame times the millimetre pitch; a "
        + "pitch below one processing pixel reduces coverage instead of growing the field",
      halo: "none (pointwise, frame-placed noise field)",
      coarse: "yes",
      cache: "none; the field is regenerated per pass from the frame anchor",
      cpuFallback: "apply_final_grain",
    }),
    Object.freeze({
      id: "halation",
      label: "Halation",
      unit: "film-plane",
      radius: "a 35 mm film-plane distance converted through the processing frame's "
        + "pixels-per-mm at quarter resolution",
      halo: "spatial",
      coarse: "yes",
      cache: "none",
      cpuFallback: "_apply_film_look halation pass",
    }),
    Object.freeze({
      id: "film-resolution",
      label: "Film Resolution",
      unit: "film-plane",
      radius: "the film-resolution blur is a film-plane distance",
      halo: "spatial",
      coarse: "yes",
      cache: "none",
      cpuFallback: "_apply_film_resolution",
    }),
    Object.freeze({
      id: "masks",
      label: "Local masks (brush, path, gradient, luma)",
      unit: "normalized",
      radius: "compiled backend-side in normalized source coordinates, so feather, shift edge "
        + "and path widths convert through the requested long edge; the GPU luma feather uses "
        + "sigma = 0.09 * amount * long_edge",
      halo: "tile halo (mask tiles are fetched for the tile's halo rect)",
      coarse: "yes",
      cache: "mask tiles keyed by session, local id, long_edge, geometry signature and the "
        + "spatial mask signature; influence-only opacity is excluded",
      cpuFallback: "compile_preview_mask / evaluate_mask",
    }),
    Object.freeze({
      id: "geometry",
      label: "Geometry",
      unit: "source-space",
      radius: "no radius; crop/rotate/perspective are applied before the graph, and the ROI "
        + "fetch region maps through the geometry-fixed frame at the pass's scale",
      halo: "the composed halo is computed in the geometry-fixed frame, so the fetch region "
        + "covers it after the same mapping",
      coarse: "yes",
      cache: "geometry signature is part of every proxy, mask and tile identity",
      cpuFallback: "apply_geometry",
    }),
    Object.freeze({
      id: "bloom",
      label: "Bloom",
      unit: "frame-relative (pointwise)",
      radius: "six levels of the fixed 1024px pre-Bloom picture",
      halo: "0 px at every processing scale",
      coarse: "yes, sample the same map",
      cache: "source and upstream grade, with threshold and radius for the map",
      cpuFallback: "build_bloom_map and apply_bloom",
    }),
    Object.freeze({
      id: "vignette",
      label: "Vignette",
      unit: "frame-relative (pointwise)",
      radius: "placement is a fraction of the frame; no neighbourhood",
      halo: "none",
      coarse: "yes",
      cache: "none",
      cpuFallback: "_apply_vignette",
    }),
  ]);

  const CONTRACT_BY_ID = new Map(MODULE_SCALE_CONTRACT.map((entry) => [entry.id, entry]));

  function moduleContract(id) {
    return CONTRACT_BY_ID.get(String(id)) || null;
  }

  const HDRGraphScale = Object.freeze({
    CONTRACT_VERSION,
    SPATIAL_SCALE,
    spatialGridScale,
    processingScaleFor,
    graphActivity,
    localDetailActive,
    globalDetailReadsPackedBands,
    localDetailReadsPackedBands,
    detailRadii,
    detailReach,
    sharpenBlurReach,
    clarityActive,
    localClarityActive,
    spatialReachDetail,
    intersectPassRect,
    unionPassRect,
    expandPassRect,
    tilePassRect,
    batchGradeTiles,
    gradeTileMembers,
    filmPassSupport,
    filmTilePassRects,
    detailPassSupport,
    detailPyramidBytes,
    detailTilePassRects,
    detailCompositeInput,
    detailPyramidPassRects,
    spatialReach,
    blackAndWhiteGuideReach,
    composedReach,
    alignReach,
    bucketTileHalo,
    upstreamTileHalo,
    filmSpatialTilePlan,
    MODULE_SCALE_CONTRACT,
    moduleContract,
  });

  if (typeof window !== "undefined") window.HDRGraphScale = HDRGraphScale;
  if (typeof module !== "undefined" && module.exports) module.exports = { HDRGraphScale };
})();
