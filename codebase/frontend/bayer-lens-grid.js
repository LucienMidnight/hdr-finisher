(() => {
  "use strict";

  function readPreparation(body) {
    const size = new DataView(body).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, size)));
    const values = new Float32Array(body, 4 + size);
    const { lens } = header;
    if (!lens && values.length === 0) return header;
    const validSize = (w, h) => (w === 0 && h === 0) || [w, h].every(n => Number.isSafeInteger(n) && n >= 2);
    if (!lens || !validSize(lens.gain_width, lens.gain_height)
        || !validSize(lens.coordinate_width, lens.coordinate_height)) throw Error("Invalid Bayer lens grid.");
    const gainCount = lens.gain_width * lens.gain_height;
    if (!values.length || values.length !== lens.floats
        || values.length !== gainCount + 6 * lens.coordinate_width * lens.coordinate_height
        || !values.every((v, i) => Number.isFinite(v) && (i >= gainCount || v > 0))) {
      throw Error("Invalid Bayer lens grid values.");
    }
    // The binary payload is needed for bounds and one upload, not cache keys.
    return { ...header, lens: { ...lens, values } };
  }

  function lensSourceBounds({ width, height, lens }, rect) {
    if (!lens?.coordinate_width) return rect;
    const { coordinate_width: gw, coordinate_height: gh, values } = lens;
    const gainCount = lens.gain_width * lens.gain_height;
    // Within a grid cell each channel's map is bilinear, so its extrema
    // on the clipped cell occur at its corners, including interior nodes.
    const knots = (first, count, extent, nodes) => {
      const start = first * (nodes - 1) / Math.max(1, extent - 1);
      const end = (first + count - 1) * (nodes - 1) / Math.max(1, extent - 1);
      const points = [start];
      for (let k = Math.floor(start) + 1; k < end; k++) points.push(k);
      if (end > start) points.push(end);
      return points.map(p => {
        const low = Math.floor(p);
        return [low, Math.min(low + 1, nodes - 1), p - low];
      });
    };
    const cols = knots(rect.x, rect.width, width, gw), rows = knots(rect.y, rect.height, height, gh);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [y0, y1, fy] of rows) {
      for (const [x0, x1, fx] of cols) {
        const a = gainCount + 6 * (y0 * gw + x0), b = gainCount + 6 * (y0 * gw + x1);
        const c = gainCount + 6 * (y1 * gw + x0), d = gainCount + 6 * (y1 * gw + x1);
        const blend = k => (values[a + k] * (1 - fx) + values[b + k] * fx) * (1 - fy)
          + (values[c + k] * (1 - fx) + values[d + k] * fx) * fy;
        for (let k = 0; k < 6; k += 2) {
          const x = blend(k), y = blend(k + 1);
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
    const index = (v, extent) => Math.floor(Math.max(0, Math.min(v, extent - 1)));
    // Keys uses -1 through +2. Keep the CPU route's spare pixel on each
    // side for rounding differences in the GPU's grid interpolation.
    const x = Math.max(0, index(minX, width) - 2), y = Math.max(0, index(minY, height) - 2);
    return { x, y, width: Math.min(width, index(maxX, width) + 4) - x,
      height: Math.min(height, index(maxY, height) + 4) - y };
  }

  window.HDRBayerLensGrid = Object.freeze({ readPreparation, lensSourceBounds });
})();
