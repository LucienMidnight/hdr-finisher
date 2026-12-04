(function () {
  "use strict";

  const vectorscopeTransferLutCache = new Map();
  const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

function hdrWaveformRec2020(r, g, b, result = []) {
  result[0] = Math.max(0, 1.0260187082 * r - 0.0221655448 * g - 0.0038531634 * b);
  result[1] = Math.max(0, -0.0017230808 * r + 1.0023190716 * g - 0.0005959908 * b);
  result[2] = Math.max(0, -0.0051099278 * r - 0.0216355504 * g + 1.0267454781 * b);
  return result;
}

function linearSrgbToScopeSignal(value) {
  const linear = clamp(value, 0, 1);
  return linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
}

function buildGpuScopePayload(analysis, { lane, mode, tier, generation, bins, columns, maxNits, scopeRegion = null, exactPeak = null, channelMode = "rgb", referenceWhite = 203, displayPeakNits = 1000 }) {
  const hdr = lane === "hdr";
  const ceiling = maxNits === 1000 ? 1000 : maxNits === 10000 ? 10000 : 4000;
  const channelEntries = channelMode === "luma"
    ? [[3, "Y"]]
    : [[0, "R"], [1, "G"], [2, "B"]];
  if (mode === "vectorscope") return buildGpuVectorscopePayload(analysis, { lane, tier, generation, bins, scopeRegion, referenceWhite, displayPeakNits });
  const binEdges = hdr
    ? Array.from({ length: bins + 1 }, (_, index) => 10 ** (Math.log10(ceiling) * index / bins))
    : Array.from({ length: bins + 1 }, (_, index) => index / bins);
  const counts = channelEntries.map(() => new Int32Array(mode === "waveform" ? bins * columns : bins));
  const bounds = scopeAnalysisBounds(analysis, scopeRegion);
  const lumaValues = new Float32Array(bounds.width * bounds.height);
  const values = new Float64Array(4);
  let peak = 0;
  let clipped = false;
  let regionPixel = 0;
  for (let sourceY = bounds.y0; sourceY < bounds.y1; sourceY += 1) {
    for (let sourceX = bounds.x0; sourceX < bounds.x1; sourceX += 1) {
      const pixel = sourceY * analysis.width + sourceX;
      const offset = pixel * 3;
      const r = Math.max(0, analysis.pixels[offset]);
      const g = Math.max(0, analysis.pixels[offset + 1]);
      const b = Math.max(0, analysis.pixels[offset + 2]);
      if (hdr) hdrWaveformRec2020(r, g, b, values);
      else {
        values[0] = linearSrgbToScopeSignal(r);
        values[1] = linearSrgbToScopeSignal(g);
        values[2] = linearSrgbToScopeSignal(b);
      }
      const luma = hdr
        ? 0.2627 * values[0] + 0.6780 * values[1] + 0.0593 * values[2]
        : 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
      values[0] = hdr ? values[0] / 0.18 * referenceWhite : clamp(values[0], 0, 1);
      values[1] = hdr ? values[1] / 0.18 * referenceWhite : clamp(values[1], 0, 1);
      values[2] = hdr ? values[2] / 0.18 * referenceWhite : clamp(values[2], 0, 1);
      values[3] = hdr ? luma / 0.18 * referenceWhite : clamp(luma, 0, 1);
      lumaValues[regionPixel] = values[3];
      regionPixel += 1;
      peak = Math.max(peak, values[3]);
      if (hdr && analysis.cellPeaks) {
        peak = Math.max(peak, Math.max(0, analysis.cellPeaks[pixel]) / 0.18 * referenceWhite);
      }
      clipped ||= hdr
        ? values[0] >= 10000 || values[1] >= 10000 || values[2] >= 10000
        : r >= 1 || g >= 1 || b >= 1;
      const column = Math.min(columns - 1, Math.floor((sourceX - bounds.x0) / bounds.width * columns));
      for (let channel = 0; channel < channelEntries.length; channel += 1) {
        const value = values[channelEntries[channel][0]];
        const bin = hdr
          ? Math.min(bins - 1, Math.max(0, Math.floor(Math.log10(clamp(value, 1, ceiling)) / Math.log10(ceiling) * bins)))
          : Math.min(bins - 1, Math.max(0, Math.floor(value * bins)));
        counts[channel][mode === "waveform" ? bin * columns + column : bin] += 1;
      }
    }
  }
  // A measured full-resolution peak replaces the proxy's rather than being
  // maximised with it. The proxy can read *high* as well as low -- Lanczos
  // rings at a hard edge and can overshoot the values it resampled from -- and
  // that overshoot is an artifact of the preview, not something the export
  // will contain. What this number promises is what the export contains.
  const measuredPeak = Number.isFinite(exactPeak?.peak)
    ? exactPeak.peak / 0.18 * referenceWhite
    : null;
  const reportedPeak = hdr && measuredPeak !== null ? measuredPeak : peak;
  const peakLabel = hdr && measuredPeak !== null ? "Peak" : "Peak (preview)";
  const stats = buildScopeStats(lumaValues, { hdr, peak: reportedPeak, peakLabel, referenceWhite, displayPeakNits });
  const channels = channelEntries.map(([, name], index) => ({
    name,
    bins: mode === "waveform" ? [] : Array.from(counts[index]),
    grid: mode === "waveform"
      ? Array.from({ length: bins }, (_, row) => Array.from(counts[index].subarray(row * columns, (row + 1) * columns)))
      : [],
  }));
  const populationPeak = robustScopePopulationPeak(counts, mode === "histogram" ? 0.985 : 0.995);
  const hdrGuides = [[1, "1 nit"], [10, "10"], [25, "25"], [50, "50"], [100, "100 controlled white"], [203, "203 standard white"], [400, "400"], [600, "600"], [1000, "1000"], [2000, "2000"], [4000, "4000"], [10000, "10000 PQ limit"]]
    .map(([value, label]) => [value, value === referenceWhite ? `${label} · active` : label]);
  return {
    preview_kind: lane,
    scope_type: hdr ? `reference_nits_${mode}` : `normalized_${mode}`,
    tier,
    generation,
    normalization_peak: populationPeak,
    peak_value: reportedPeak,
    peak_exact: hdr && measuredPeak !== null,
    peak_measured_long_edge: exactPeak?.longEdge ?? null,
    clipped,
    x_axis: hdr ? "reference_nits_log10" : "normalized",
    bin_edges: binEdges,
    guides: hdr ? hdrGuides.filter(([value]) => value <= ceiling).map(([value, label]) => ({ value, label })) : [{ value: 0.18, label: mode === "histogram" ? "18% signal" : "18%" }, { value: 0.5, label: mode === "histogram" ? "50% signal" : "50%" }, { value: 1, label: mode === "histogram" ? "100% signal" : "100%" }],
    stats,
    channels,
  };
}

// k-th smallest of values[from, to) by three-way quickselect, in place. Equal
// runs (clipped or black regions) collapse in one pass instead of degrading.
function selectInPlace(values, k, from = 0, to = values.length) {
  let low = from, high = to - 1;
  while (low < high) {
    const a = values[low], b = values[(low + high) >>> 1], c = values[high];
    const pivot = a < b ? (b < c ? b : a < c ? c : a) : (a < c ? a : b < c ? c : b);
    let lt = low, i = low, gt = high;
    while (i <= gt) {
      const value = values[i];
      if (value < pivot) { values[i] = values[lt]; values[lt] = value; lt += 1; i += 1; }
      else if (value > pivot) { values[i] = values[gt]; values[gt] = value; gt -= 1; }
      else i += 1;
    }
    if (k < lt) high = lt - 1;
    else if (k > gt) low = gt + 1;
    else return values[k];
  }
  return values[k];
}

function buildScopeStats(luma, { hdr, peak, peakLabel = "Peak (preview)", referenceWhite, displayPeakNits }) {
  // The same order statistics a full numeric sort gives (NaN last), without
  // sorting: NaN moves to the end, then two selections and two counts.
  let finite = luma.length;
  for (let index = 0; index < finite; index += 1) {
    if (Number.isNaN(luma[index])) {
      finite -= 1;
      luma[index] = luma[finite];
      luma[finite] = NaN;
      index -= 1;
    }
  }
  const high = Math.round((luma.length - 1) * 0.99);
  const middle = Math.round((luma.length - 1) * 0.5);
  const brightest = high < finite ? selectInPlace(luma, high, 0, finite) : NaN;
  // Selection leaves everything below index `high` no larger than it.
  const median = middle < finite ? selectInPlace(luma, middle, 0, Math.min(finite, high + 1)) : NaN;
  const format = (value) => hdr
    ? `${value.toFixed(value >= 1000 ? 0 : value >= 99.995 ? 1 : 2)} nit`
    : value.toFixed(3);
  const stats = [
    { label: peakLabel, value: format(peak) },
    { label: "Brightest 1%", value: format(brightest || 0) },
    { label: "Median brightness", value: format(median || 0) },
  ];
  if (hdr) {
    // Samples not at or below the threshold, NaN included, as the sorted
    // binary search counted them.
    const above = (threshold) => {
      let count = luma.length - finite;
      for (let index = 0; index < finite; index += 1) if (luma[index] > threshold) count += 1;
      return `${(count / Math.max(1, luma.length) * 100).toFixed(2)}%`;
    };
    stats.push(
      { label: "Above reference white", value: above(referenceWhite) },
      { label: `% > ${displayPeakNits} nit`, value: above(displayPeakNits) },
    );
  }
  return stats;
}

function robustScopePopulationPeak(counts, percentile = 0.995) {
  let total = 0;
  for (const channel of counts) for (let index = 0; index < channel.length; index += 1) if (channel[index] > 0) total += 1;
  if (!total) return 1;
  const positive = new Float64Array(total);
  let next = 0;
  for (const channel of counts) {
    for (let index = 0; index < channel.length; index += 1) if (channel[index] > 0) positive[next++] = channel[index];
  }
  return Math.max(1, selectInPlace(positive, Math.floor((total - 1) * percentile)));
}

function scopeAnalysisBounds(analysis, region = null) {
  if (!region) return { x0: 0, y0: 0, x1: analysis.width, y1: analysis.height, width: analysis.width, height: analysis.height };
  const x0 = Math.min(analysis.width - 1, Math.max(0, Math.floor(region.x * analysis.width)));
  const y0 = Math.min(analysis.height - 1, Math.max(0, Math.floor(region.y * analysis.height)));
  const x1 = Math.min(analysis.width, Math.max(x0 + 1, Math.ceil((region.x + region.width) * analysis.width)));
  const y1 = Math.min(analysis.height, Math.max(y0 + 1, Math.ceil((region.y + region.height) * analysis.height)));
  return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 };
}

function buildGpuVectorscopePayload(analysis, { lane, tier, generation, bins, scopeRegion = null, referenceWhite = 203, displayPeakNits = 1000 }) {
  const hdr = lane === "hdr";
  const transfer = vectorscopeTransferLut(hdr, referenceWhite);
  const grid = Array.from({ length: bins }, () => new Int32Array(bins));
  let peak = 0;
  const bounds = scopeAnalysisBounds(analysis, scopeRegion);
  const lumaValues = new Float32Array(bounds.width * bounds.height);
  let regionPixel = 0;
  for (let sourceY = bounds.y0; sourceY < bounds.y1; sourceY += 1) {
    for (let sourceX = bounds.x0; sourceX < bounds.x1; sourceX += 1) {
      const pixel = sourceY * analysis.width + sourceX;
      const offset = pixel * 3;
      const workingR = Math.max(0, analysis.pixels[offset]);
      const workingG = Math.max(0, analysis.pixels[offset + 1]);
      const workingB = Math.max(0, analysis.pixels[offset + 2]);
      const sceneY = hdr
        ? 0.2722287 * workingR + 0.6740818 * workingG + 0.0536895 * workingB
        : 0.2126 * workingR + 0.7152 * workingG + 0.0722 * workingB;
      peak = Math.max(peak, hdr ? sceneY / 0.18 * referenceWhite : sceneY);
      if (hdr && analysis.cellPeaks) {
        peak = Math.max(peak, Math.max(0, analysis.cellPeaks[pixel]) / 0.18 * referenceWhite);
      }
      const linearR = hdr ? Math.max(0, 1.0260187082 * workingR - 0.0221655448 * workingG - 0.0038531634 * workingB) : workingR;
      const linearG = hdr ? Math.max(0, -0.0017230808 * workingR + 1.0023190716 * workingG - 0.0005959908 * workingB) : workingG;
      const linearB = hdr ? Math.max(0, -0.0051099278 * workingR - 0.0216355504 * workingG + 1.0267454781 * workingB) : workingB;
      const r = sampleVectorscopeTransfer(transfer, linearR);
      const g = sampleVectorscopeTransfer(transfer, linearG);
      const b = sampleVectorscopeTransfer(transfer, linearB);
      const [kr, kg, kb] = hdr ? [0.2627, 0.6780, 0.0593] : [0.2126, 0.7152, 0.0722];
      const y = kr * r + kg * g + kb * b;
      lumaValues[regionPixel++] = hdr ? sceneY / 0.18 * referenceWhite : clamp(sceneY, 0, 1);
      const u = clamp(0.5 + (b - y) / (2 * (1 - kb)), 0, 1);
      const v = clamp(0.5 + (r - y) / (2 * (1 - kr)), 0, 1);
      grid[Math.min(bins - 1, Math.floor(v * bins))][Math.min(bins - 1, Math.floor(u * bins))] += 1;
    }
  }
  const normalizationPeak = robustScopePopulationPeak(grid);
  return {
    preview_kind: lane,
    scope_type: "vectorscope",
    tier,
    generation,
    normalization_peak: normalizationPeak,
    peak_value: peak,
    clipped: peak >= (hdr ? 10000 : 1),
    x_axis: "chroma_uv",
    bin_edges: Array.from({ length: bins + 1 }, (_, index) => index / bins),
    guides: [],
    stats: buildScopeStats(lumaValues, { hdr, peak, referenceWhite, displayPeakNits }),
    channels: [{ name: "Y", bins: [], grid: grid.map((row) => Array.from(row)) }],
  };
}

function vectorscopeTransferLut(hdr, referenceWhite) {
  const key = `${hdr ? "pq" : "srgb"}:${hdr ? referenceWhite : 1}`;
  const cached = vectorscopeTransferLutCache.get(key);
  if (cached) return cached;
  const size = 4096;
  const maximumLinear = hdr ? 10000 * 0.18 / Math.max(1, referenceWhite) : 1;
  const values = new Float32Array(size);
  for (let index = 0; index < size; index += 1) {
    const linear = maximumLinear * index / (size - 1);
    if (hdr) {
      const m1 = 2610 / 16384;
      const m2 = 2523 / 32;
      const c1 = 3424 / 4096;
      const c2 = 2413 / 128;
      const c3 = 2392 / 128;
      const lm1 = Math.pow(linear / maximumLinear, m1);
      values[index] = Math.pow((c1 + c2 * lm1) / (1 + c3 * lm1), m2);
    } else {
      values[index] = linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
    }
  }
  const result = { values, maximumLinear };
  vectorscopeTransferLutCache.set(key, result);
  return result;
}

function sampleVectorscopeTransfer(transfer, linear) {
  const position = clamp(linear / transfer.maximumLinear, 0, 1) * (transfer.values.length - 1);
  const lower = Math.floor(position);
  const upper = Math.min(transfer.values.length - 1, lower + 1);
  const mix = position - lower;
  return transfer.values[lower] + (transfer.values[upper] - transfer.values[lower]) * mix;
}


  const HDRScopeAnalysis = Object.freeze({
    buildGpuScopePayload,
    robustScopePopulationPeak,
    scopeAnalysisBounds,
    hdrWaveformRec2020,
    linearSrgbToScopeSignal,
  });

  if (typeof window !== "undefined") window.HDRScopeAnalysis = HDRScopeAnalysis;
  if (typeof module !== "undefined" && module.exports) module.exports = { HDRScopeAnalysis };
})();
