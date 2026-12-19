(function () {
  "use strict";
  const zones = ["shadows", "midtones", "highlights"];
  const limits = [1.3, 1.2, 1.2];
  const cache = new Map();
  const clamp = value => Math.max(0, Math.min(1, value));
  const smooth = value => value * value * (3 - 2 * value);
  const blackStart = -4.5, blackSpan = 3.5, whiteStart = 1, whiteSpan = 2.25, blackStops = 1.2;

  const specularStart = whiteStart + whiteSpan, specularSpan = 5, specularEase = 0.5;

  function shape(branch, hdr, zone) {
    const index = zones.indexOf(zone);
    const defaults = [[-1.5, 5], [0, 4], hdr ? [2.25, 4.5] : [1.75, 3.5]][index];
    return [branch[`${zone}_center`] ?? defaults[0], (branch[`${zone}_width`] ?? defaults[1]) / 2];
  }

  function weight(branch, hdr, zone, stops) {
    if (zone === "blacks") return 1 - smooth(clamp((stops - blackStart) / blackSpan));
    if (zone === "whites") return smooth(clamp((stops - whiteStart) / whiteSpan))
      - specularEase * smooth(clamp((stops - specularStart) / specularSpan));
    if (!zones.includes(zone)) return 0;
    const [center, half] = shape(branch, hdr, zone);
    return 1 - smooth(clamp(Math.abs(stops - center) / half));
  }

  // Mirror tone.py. Bound the linear slope across every interval, including
  // the derivative extrema between samples. Only slider settings enter here.
  function parameters(branch, hdr) {
    const grey = 0.18 * (hdr ? 0.18 : 100 / 203);
    const knee = grey / 8;
    const blacks = (branch.blacks || 0) / 100, whites = (branch.whites || 0) / 100;
    const shapes = zones.map(zone => [(branch[zone] || 0) / 100, ...shape(branch, hdr, zone)]);
    if (!blacks && !whites && shapes.every(([strength]) => !strength)) return [0, 0, 0, 1, knee];
    const key = JSON.stringify([grey, blacks, whites, shapes]);
    if (cache.has(key)) return cache.get(key);
    const amounts = shapes.map(([strength, , half], i) => strength * Math.min(limits[i], 0.6 * half));
    const ramps = [];
    if (blacks) ramps.push([blackStart, blackSpan, -blackStops * blacks]);
    if (whites) ramps.push([whiteStart, whiteSpan, whites], [specularStart, specularSpan, -specularEase * whites]);
    shapes.forEach(([, center, half], i) => {
      if (amounts[i]) ramps.push([center - half, half, amounts[i]], [center, half, -amounts[i]]);
    });
    const edges = ramps.flatMap(([start, span]) => [start, start + span]);
    const points = new Set(edges);
    const end = Math.ceil(Math.max(...edges) * 16);
    for (let i = Math.floor(Math.min(...edges) * 16); i <= end; i++) points.add(i / 16);
    const knots = [...points].sort((a, b) => a - b);
    let lowest = 2 ** (blackStops * blacks) - 0.9 * Math.max(blacks, 0);
    for (let i = 1; i < knots.length; i++) {
      let lower = blackStops * blacks, upper = lower, slope = 1;
      for (const [start, span, amount] of ramps) {
        const a = clamp((knots[i - 1] - start) / span), b = clamp((knots[i] - start) / span);
        const left = amount * smooth(a), right = amount * smooth(b);
        lower += Math.min(left, right);
        upper += Math.max(left, right);
        const scale = amount / span;
        slope += amount < 0 && a <= 0.5 && b >= 0.5 ? 1.5 * scale
          : Math.min(scale * 6 * a * (1 - a), scale * 6 * b * (1 - b));
      }
      const floorSlope = -0.9 * Math.max(blacks, 0) * Math.max(1 - grey * 2 ** knots[i - 1] / knee, 0);
      lowest = Math.min(lowest, 2 ** (slope < 0 ? upper : lower) * slope + floorSlope);
    }
    const result = [...amounts, lowest >= 0.1 ? 1 : 0.9 / (1 - lowest), knee];
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  }
  const api = Object.freeze({ parameters, weight });
  if (typeof window !== "undefined") window.HDRTone = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
