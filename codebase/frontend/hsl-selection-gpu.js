/* Shared "Light" colour selection for Global HSL and the Local hue mask.
 * GPU route; backend/hdr_finisher/hsl_selection.py is the matching CPU reference.
 * Input: a fields texture the renderer fills from the HSL stage input (D65 linear
 * sRGB): (a/L, b/L, log2 L, 1). Output: rgba32float array layers, one coverage per
 * lane (four channels per layer). RGB is never altered here.
 * Distances are source pixels converted by the processing scale; the coarse grid
 * is anchored to the frame origin so tiles with enough halo match the whole frame.
 */
(function () {
  const CELL = 4, GUIDE = 4, SURROUND = 2, MIN_SCALE = .05, LANE_RANGES = 32;
  const FEATHER_MAX_TAPS = 128, FEATHER_SPAN = 32, FEATHER_LINES = 2;
  const round = v => Math.floor(v + .5);
  function geometry(scale = 1, controls = {}) {
    const s = Math.min(1, Math.max(MIN_SCALE, Number(scale) || 1));
    const cell = Math.max(1, round(CELL * s)), sigma = CELL * s / cell;
    const taps = Math.max(1, Math.ceil(4 * sigma));
    const guide = Math.max(1, round(GUIDE * s)), surround = Math.max(1, round(SURROUND * s));
    return { cell, sigma, taps, guide, surround, reach: cell * (taps + 2) + 2 * guide + surround + 2
      + Math.ceil(Math.abs(controls.edge || 0) * s) + Math.ceil(2 * (controls.edge_feather || 0) * s) };
  }
  // Store only the final lanes, without changing their precision. The
  // narrower formats pay for active channels rather than four padded lanes.
  function planCoverage(rect, source, { reach, alignment, cell, width, height, channels, limit, maxDimension }) {
    const layers = Math.ceil(channels / 4);
    const format = channels === 1 ? "r32float" : channels === 2 ? "rg32float" : "rgba32float";
    const bytes = rect.width * rect.height * layers * (channels <= 2 ? channels * 4 : 16);
    if (!rect.width || !rect.height || bytes >= limit || Math.max(rect.width, rect.height) > maxDimension) return null;
    // Find the band shape with the fewest padded input pixels that still
    // shares the original one-tile allocation ceiling. Band reads snap out
    // to the upstream reconstruction grid, not to the coarse HSL grid.
    const pad = 2 * (reach + alignment - 1);
    let best = null;
    const start = (x, lo) => Math.max(lo, Math.floor((x - reach) / alignment) * alignment);
    const end = (x, hi) => Math.min(hi, Math.ceil((x + reach) / alignment) * alignment);
    const right = rect.x + rect.width, bottom = rect.y + rect.height;
    const budget = limit - bytes;
    for (let w = Math.min(width, source.width); w > pad || w === source.width; w -= 32) {
      const cw = Math.ceil(w / cell) + 2;
      const h = Math.min(height, rect.height + pad, Math.floor((budget - cw * 48 * 3) /
        (w * (64 + 16 * layers) + cw * 48 / cell)));
      if (h < source.height && h <= pad) continue;
      const cols = w >= source.width ? 1 : Math.ceil(rect.width / (w - pad));
      const rows = h >= source.height ? 1 : Math.ceil(rect.height / (h - pad));
      if (cols * rows > 128) continue; // A tiny core is worse than a bounded tile rebuild.
      const stepX = Math.ceil(rect.width / cols), stepY = Math.ceil(rect.height / rows);
      const bands = [];
      let inputPixels = 0, maxW = 0, maxH = 0;
      for (let y = rect.y; y < bottom; y += stepY) for (let x = rect.x; x < right; x += stepX) {
        const core = { x, y, width: Math.min(stepX, right - x), height: Math.min(stepY, bottom - y) };
        const x0 = start(x, source.x), y0 = start(y, source.y);
        const read = { x: x0, y: y0, width: end(x + core.width, source.x + source.width) - x0,
          height: end(y + core.height, source.y + source.height) - y0 };
        maxW = Math.max(maxW, read.width); maxH = Math.max(maxH, read.height);
        inputPixels += read.width * read.height;
        bands.push({ core, read });
      }
      const capacity = HslSelectionGpu.capacity(maxW, maxH, layers, cell);
      const scratch = HslSelectionGpu.capacityBytes(capacity);
      if (scratch + bytes > limit || maxW > width || maxH > height) continue;
      if (!best || inputPixels < best.inputPixels) best = { rect, bands, capacity, inputPixels, format, bytes };
    }
    return best;
  }

  const shader = `
@group(0) @binding(0) var fields: texture_2d<f32>;
@group(0) @binding(1) var coarse: texture_2d<f32>;
@group(0) @binding(2) var guideTex: texture_2d<f32>;
@group(0) @binding(3) var coefA: texture_2d<f32>;
@group(0) @binding(4) var coefB: texture_2d<f32>;
@group(0) @binding(5) var<storage,read> p: array<f32>;
@group(0) @binding(6) var<storage,read> ranges: array<vec4f>;
@group(0) @binding(7) var storeA: texture_storage_2d<rgba32float,write>;
@group(0) @binding(8) var storeB: texture_storage_2d<rgba32float,write>;
@group(0) @binding(11) var<storage,read> featherWeights: array<vec4f>;
@group(0) @binding(12) var<storage,read_write> overlayAlpha: array<u32>;
@group(0) @binding(10) var coverage: texture_2d_array<f32>;
@group(0) @binding(9) var storeLayers: texture_storage_2d_array<rgba32float,write>;
@group(0) @binding(13) var storeOne: texture_storage_2d_array<r32float,write>;
@group(0) @binding(14) var storeTwo: texture_storage_2d_array<rg32float,write>;

@compute @workgroup_size(8,8) fn copyOne(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy);
  if (!inside(xy, vec2i(i32(p[0]), i32(p[1])))) { return; }
  textureStore(storeOne, xy + vec2i(i32(p[4]), i32(p[5])), 0,
    textureLoad(coverage, xy + vec2i(i32(p[2]), i32(p[3])), 0, 0));
}
@compute @workgroup_size(8,8) fn copyTwo(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy);
  if (!inside(xy, vec2i(i32(p[0]), i32(p[1])))) { return; }
  textureStore(storeTwo, xy + vec2i(i32(p[4]), i32(p[5])), 0,
    textureLoad(coverage, xy + vec2i(i32(p[2]), i32(p[3])), 0, 0));
}

// p: 0 width, 1 height, 2 coarse width, 3 coarse height, 4 origin x, 5 origin y,
// 6 cell, 7 sigma, 8 taps, 9 guide radius, 10 surround radius, 11 layer,
// 12..15 floors, 16..19 counts, 20..23 signed edge radii,
// 24..27 feather sigma, 28..31 guide epsilon, 32..35 guide enabled,
// 36 feather taps, 37 index of sole feathered lane (-1 when several).
const EPSILON: f32 = .03;
fn region() -> vec2i { return vec2i(i32(p[0]), i32(p[1])); }
fn coarseSize() -> vec2i { return vec2i(i32(p[2]), i32(p[3])); }
fn cell() -> i32 { return i32(p[6]); }
fn origin() -> vec2i { return vec2i(i32(p[4]), i32(p[5])); }
fn firstCell() -> vec2i { return origin() / cell(); }
fn reflectIndex(v: i32, n: i32) -> i32 {
  let period = 2 * n; let q = ((v % period) + period) % period;
  return select(q, period - 1 - q, q >= n);
}
fn reflect2(xy: vec2i, n: vec2i) -> vec2i { return vec2i(reflectIndex(xy.x, n.x), reflectIndex(xy.y, n.y)); }
fn field(xy: vec2i) -> vec4f { return textureLoad(fields, reflect2(xy, region()), 0); }
fn guideAt(xy: vec2i) -> vec4f { return textureLoad(guideTex, reflect2(xy, region()), 0); }
fn coarseAt(xy: vec2i) -> vec4f { return textureLoad(coarse, clamp(xy, vec2i(0), coarseSize() - 1), 0); }
// Bilinear from cell centres in frame coordinates; outermost samples clamp.
fn interpolate(xy: vec2i) -> vec4f {
  let position = (vec2f(xy + origin()) + .5) / f32(cell()) - .5 - vec2f(firstCell());
  let base = vec2i(floor(position)); let f = position - floor(position);
  return mix(mix(coarseAt(base), coarseAt(base + vec2i(1, 0)), f.x),
             mix(coarseAt(base + vec2i(0, 1)), coarseAt(base + 1), f.x), f.y);
}
fn inside(xy: vec2i, size: vec2i) -> bool { return all(xy >= vec2i(0)) && all(xy < size); }

// Show selection samples the output that the base pass actually reads.
// p carries atlas pitch, piece dimensions, offsets, step, channel and opacity.
@compute @workgroup_size(8,8) fn captureOverlay(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy);
  if (!inside(xy,vec2i(i32(p[1]),i32(p[2])))) { return; }
  let src = vec2i(i32(p[3]),i32(p[4])) + xy*i32(p[7]);
  let dst = vec2u(vec2i(i32(p[5])+xy.x,i32(p[6])+xy.y));
  let channel = u32(p[8]);
  let value = textureLoad(coverage,src,i32(channel/4u),0)[channel%4u];
  overlayAlpha[dst.y*u32(p[0])+dst.x] = u32(round(clamp(value*p[9],0.,1.)*115.));
}

@compute @workgroup_size(8,8) fn reduce(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy); if (!inside(xy, coarseSize())) { return; }
  let c = cell(); let lo = max((firstCell() + xy) * c - origin(), vec2i(0));
  let hi = min((firstCell() + xy + 1) * c - origin(), region());
  var sum = vec2f(0.); var count = 0.;
  for (var y = lo.y; y < hi.y; y++) { for (var x = lo.x; x < hi.x; x++) {
    sum += textureLoad(fields, vec2i(x, y), 0).xy; count += 1.;
  } }
  textureStore(storeA, xy, vec4f(sum / max(count, 1.), 0., 1.));
}
fn blur(xy: vec2i, axis: vec2i) -> vec4f {
  var sum = vec4f(0.); var total = 0.; let taps = i32(p[8]);
  for (var i = -taps; i <= taps; i++) {
    let w = exp(-.5 * (f32(i) / p[7]) * (f32(i) / p[7]));
    sum += textureLoad(coarse, reflect2(xy + axis * i, coarseSize()), 0) * w; total += w;
  }
  return sum / total;
}
@compute @workgroup_size(8,8) fn horizontal(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy); if (!inside(xy, coarseSize())) { return; } textureStore(storeA, xy, blur(xy, vec2i(1, 0)));
}
@compute @workgroup_size(8,8) fn vertical(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy); if (!inside(xy, coarseSize())) { return; } textureStore(storeA, xy, blur(xy, vec2i(0, 1)));
}
// Range-independent: (log2 L, protection, box mean of log2 L, its box variance).
// Protection is 1 everywhere: small bright spots follow their surroundings
// (Steve, 2026-10-27; the bright-spot exclusion left harsh dots when darkening).
// The maximum guide radius is four. Share the 16x16 neighbourhood of
// each 8x8 group, but add in the original y-then-x order for every pixel.
var<workgroup> neighbourhoodA: array<vec4f, 256>;
var<workgroup> neighbourhoodB: array<vec4f, 256>;
fn guideSample(start: vec2i, index: i32, radius: i32) -> vec2i {
  let stride = 8 + 2*radius;
  return reflect2(start + vec2i(index % stride, index / stride) - radius, region());
}
@compute @workgroup_size(8,8) fn guide(@builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_id) local: vec3u, @builtin(local_invocation_index) thread: u32) {
  let xy = vec2i(id.xy); let l = vec2i(local.xy);
  let f = field(xy); let g = i32(p[9]);
  let stride = 8 + 2*g;
  for (var i = i32(thread); i < stride*stride; i += 64) {
    neighbourhoodA[i] = textureLoad(fields, guideSample(xy-l, i, g), 0);
  }
  workgroupBarrier();
  if (!inside(xy, region())) { return; }
  var mean = 0.; var square = 0.;
  for (var y = -g; y <= g; y++) { for (var x = -g; x <= g; x++) {
    let v = neighbourhoodA[(l.y + y + g)*stride + l.x + x + g].z;
    mean += v; square += v * v;
  } }
  let n = f32((2 * g + 1) * (2 * g + 1)); mean /= n; square /= n;
  textureStore(storeA, xy, vec4f(f.z, 1., mean, square - mean * mean));
}
fn qualifyLane(ab: vec2f, lane: u32) -> f32 {
  let count = u32(p[16u + lane]); if (count == 0u) { return 0.; }
  let h = degrees(atan2(ab.y, ab.x)); var inc = 0.; var exc = 0.;
  for (var j = 0u; j < count; j++) {
    let r = ranges[lane * ${LANE_RANGES}u + j];
    let delta = abs((h - r.x + 180.) - floor((h - r.x + 180.) / 360.) * 360. - 180.);
    let w = 1. - smoothstep(r.y, r.y + r.z, delta);
    if (r.w > .5) { exc = max(exc, w); } else { inc = max(inc, w); }
  }
  let floor_ = p[12u + lane];
  return inc * (1. - exc) * smoothstep(floor_, floor_ + .04, length(ab));
}
// Coarse resolution, four channels per texel.
@compute @workgroup_size(8,8) fn qualification(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy); if (!inside(xy, coarseSize())) { return; }
  let ab = textureLoad(coarse, xy, 0).xy;
  textureStore(storeA, xy, vec4f(qualifyLane(ab, 0u), qualifyLane(ab, 1u), qualifyLane(ab, 2u), qualifyLane(ab, 3u)));
}
// Guided filter with log2 L as the guide; coarse here is the qualified grid.
@compute @workgroup_size(8,8) fn coefficients(@builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_id) local: vec3u, @builtin(local_invocation_index) thread: u32) {
  let xy = vec2i(id.xy); let l = vec2i(local.xy); let g = i32(p[9]);
  let stride = 8 + 2*g;
  for (var i = i32(thread); i < stride*stride; i += 64) {
    let t = guideSample(xy-l, i, g);
    neighbourhoodA[i] = interpolate(t);
    neighbourhoodB[i] = textureLoad(guideTex,t,0);
  }
  workgroupBarrier();
  if (!inside(xy, region())) { return; }
  var mp = vec4f(0.); var mip = vec4f(0.);
  for (var y = -g; y <= g; y++) { for (var x = -g; x <= g; x++) {
    let i = (l.y + y + g)*stride + l.x + x + g;
    let v = neighbourhoodA[i];
    mp += v; mip += neighbourhoodB[i].x*v;
  } }
  let n = f32((2 * g + 1) * (2 * g + 1)); mp /= n; mip /= n;
  let c = guideAt(xy);
  let eps = vec4f(p[28],p[29],p[30],p[31]);
  let a = (mip - c.z * mp) / max(vec4f(c.w) + eps, eps) * vec4f(p[32],p[33],p[34],p[35]);
  textureStore(storeA, xy, a); textureStore(storeB, xy, mp - a * c.z);
}
@compute @workgroup_size(8,8) fn refinement(@builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_id) local: vec3u, @builtin(local_invocation_index) thread: u32) {
  let xy = vec2i(id.xy); let l = vec2i(local.xy); let g = i32(p[9]);
  let stride = 8 + 2*g;
  for (var i = i32(thread); i < stride*stride; i += 64) {
    let t = guideSample(xy-l, i, g);
    neighbourhoodA[i] = textureLoad(coefA,t,0);
    neighbourhoodB[i] = textureLoad(coefB,t,0);
  }
  workgroupBarrier();
  if (!inside(xy, region())) { return; }
  var ma = vec4f(0.); var mb = vec4f(0.);
  for (var y = -g; y <= g; y++) { for (var x = -g; x <= g; x++) {
    let i = (l.y + y + g)*stride + l.x + x + g;
    ma += neighbourhoodA[i]; mb += neighbourhoodB[i];
  } }
  let n = f32((2 * g + 1) * (2 * g + 1)); let c = guideAt(xy);
  textureStore(storeLayers, xy, i32(p[11]), clamp((ma / n * c.x + mb / n) * c.y, vec4f(0.), vec4f(1.)));
}

// The coefficient textures are free after refinement: reuse them for shaping.
fn initial(xy: vec2i) -> vec4f { return textureLoad(coverage, reflect2(xy, region()), i32(p[11]), 0); }
fn morph(xy: vec2i, axis: vec2i, first: bool) -> vec4f {
  var result = vec4f(0.);
  for (var lane=0u; lane<4u; lane++) {
    let radius=abs(p[20u+lane]); let lo=i32(floor(radius)); let hi=i32(ceil(radius));
    var inner=select(vec4f(1.),vec4f(0.),p[20u+lane]>=0.);
    var outer=inner;
    for(var i=-hi;i<=hi;i++) {
      let t=xy+axis*i;
      var v=vec4f(0.);
      if(first) { v=initial(t); } else { v=field(t); }
      if(p[20u+lane]>=0.) {
        outer=max(outer,v); if(abs(i)<=lo) { inner=max(inner,v); }
      } else {
        outer=min(outer,v); if(abs(i)<=lo) { inner=min(inner,v); }
      }
    }
    result[lane]=mix(inner[lane],outer[lane],fract(radius));
  }
  return result;
}
@compute @workgroup_size(8,8) fn edgeHorizontal(@builtin(global_invocation_id) id: vec3u) {
  let xy=vec2i(id.xy); if(!inside(xy,region())) { return; }
  textureStore(storeA,xy,morph(xy,vec2i(1,0),true));
}
@compute @workgroup_size(8,8) fn edgeVertical(@builtin(global_invocation_id) id: vec3u) {
  let xy=vec2i(id.xy); if(!inside(xy,region())) { return; }
  textureStore(storeA,xy,morph(xy,vec2i(0,1),false));
}
// Read the overlap with neighbouring pixels just once per group and axis.
const SPAN: i32 = ${FEATHER_SPAN};
const LINES: i32 = ${FEATHER_LINES};
var<workgroup> featherLine: array<vec4f, ${FEATHER_LINES*(FEATHER_SPAN+2*FEATHER_MAX_TAPS)}>;
fn loadFeatherLine(start: vec2i, axis: vec2i, cross: vec2i, thread: i32) {
  let taps = i32(p[36]);
  let length = SPAN + 2*taps;
  for (var i = thread; i < length*LINES; i += SPAN*LINES) {
    let xy = start + (i % length - taps)*axis + (i/length)*cross;
    featherLine[i] = field(xy);
  }
}
fn feathered(thread: i32) -> vec4f {
  let taps = i32(p[36]);
  let center = (thread / SPAN)*(SPAN + 2*taps) + (thread % SPAN) + taps;
  var v = featherLine[center];
  if (p[37] >= 0.) {
    let lane = u32(p[37]);
    var sum = v[lane]*featherWeights[0][lane];
    for (var i = 1; i <= taps; i++) {
      sum += (featherLine[center-i][lane]+featherLine[center+i][lane])*featherWeights[i][lane];
    }
    v[lane] = sum;
    return v;
  }
  var sum = v*featherWeights[0];
  for (var i = 1; i <= taps; i++) {
    sum += (featherLine[center-i]+featherLine[center+i])*featherWeights[i];
  }
  return sum;
}
@compute @workgroup_size(${FEATHER_SPAN * FEATHER_LINES}) fn featherHorizontal(
  @builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) local: u32) {
  let start = vec2i(group.xy)*vec2i(SPAN,LINES);
  let thread = i32(local);
  loadFeatherLine(start,vec2i(1,0),vec2i(0,1),thread);
  workgroupBarrier();
  let xy = start + vec2i(thread % SPAN,thread / SPAN);
  if (inside(xy,region())) { textureStore(storeA,xy,feathered(thread)); }
}
@compute @workgroup_size(${FEATHER_SPAN * FEATHER_LINES}) fn featherVertical(
  @builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) local: u32) {
  let start = vec2i(group.xy)*vec2i(LINES,SPAN);
  let thread = i32(local);
  loadFeatherLine(start,vec2i(0,1),vec2i(1,0),thread);
  workgroupBarrier();
  let xy = start + vec2i(thread / SPAN,thread % SPAN);
  if (inside(xy,region())) { textureStore(storeLayers,xy,i32(p[11]),feathered(thread)); }
}
// Grow can move a boundary but cannot make excluded hues or neutrals seed
// the fade. Once seeded, the spatial fade can cross either kind of boundary.
fn edgeGate(xy: vec2i, input: vec4f) -> vec4f {
  var v=input; let ab=interpolate(xy).xy;
  let h=degrees(atan2(ab.y,ab.x));
  for(var lane=0u;lane<4u;lane++) {
    if(p[20u+lane]==0. && p[24u+lane]==0.) { continue; }
    var exc=0.;
    for(var j=0u;j<u32(p[16u+lane]);j++) {
      let r=ranges[lane*${LANE_RANGES}u+j];
      if(r.w>.5) {
        let delta=abs((h-r.x+180.)-floor((h-r.x+180.)/360.)*360.-180.);
        exc=max(exc,1.-smoothstep(r.y,r.y+r.z,delta));
      }
    }
    let floor_=p[12u+lane];
    v[lane]=min(v[lane],(1.-exc)*smoothstep(floor_,floor_+.04,length(ab)));
  }
  return v;
}
@compute @workgroup_size(8,8) fn gateRefinement(@builtin(global_invocation_id) id: vec3u) {
  let xy=vec2i(id.xy); if(!inside(xy,region())) { return; }
  textureStore(storeA,xy,edgeGate(xy,initial(xy)));
}
@compute @workgroup_size(8,8) fn gateMorph(@builtin(global_invocation_id) id: vec3u) {
  let xy=vec2i(id.xy); if(!inside(xy,region())) { return; }
  textureStore(storeA,xy,edgeGate(xy,textureLoad(fields,xy,0)));
}
@compute @workgroup_size(8,8) fn finishMorph(@builtin(global_invocation_id) id: vec3u) {
  let xy=vec2i(id.xy); if(!inside(xy,region())) { return; }
  textureStore(storeLayers,xy,i32(p[11]),edgeGate(xy,textureLoad(fields,xy,0)));
}
`;
  class HslSelectionGpu {
    constructor(device, { onAllocate = null } = {}) {
      this.device = device; this.onAllocate = onAllocate;
      this.textures = {}; this.retired = []; this.capacity = null; this.preparedKey = null; this.selectedKey = null; this.serial = 0;
      this.retiredTextureBytes = 0;
    }
    async initialize() {
      const module = this.device.createShaderModule({ label: "HSL selection", code: shader });
      const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === "error");
      if (errors.length) throw Error(errors.map(e => `${e.lineNum}:${e.linePos} ${e.message}`).join("\n"));
      const names = ["reduce", "horizontal", "vertical", "guide", "qualification", "coefficients", "refinement",
        "edgeHorizontal", "edgeVertical", "gateRefinement", "gateMorph", "finishMorph", "featherHorizontal", "featherVertical", "captureOverlay", "copyOne", "copyTwo"];
      this.pipelines = Object.fromEntries(await Promise.all(names.map(async entry => [entry,
        await this.device.createComputePipelineAsync({ label: `HSL selection ${entry}`, layout: "auto", compute: { module, entryPoint: entry } })])));
      return this;
    }
    static geometry(scale, controls) { return geometry(scale, controls); }
    /** Another scratch/cache owner sharing these compiled pipelines. */
    fork() { const engine = new HslSelectionGpu(this.device, { onAllocate: this.onAllocate }); engine.pipelines = this.pipelines; return engine; }
    static bytesPerPixel(channels) { return 64 + 16 * Math.max(1, Math.ceil(channels / 4)); }
    static capacity(width, height, layers, cellSize) {
      return { width, height, layers, cw: Math.ceil(width / cellSize) + 2, ch: Math.ceil(height / cellSize) + 2 };
    }
    static capacityBytes(c) { return c.width * c.height * (64 + 16 * c.layers) + c.cw * c.ch * 48; }
    /** One working shape. A lease pre-sizes it for any smaller regions it encodes. */
    ensure(width, height, layers, cellSize) {
      const cap = this.capacity;
      const next = HslSelectionGpu.capacity(width, height, layers, cellSize);
      if (cap && Object.keys(next).every(key => cap[key] >= next[key])) return;
      // Commands already encoded but not yet submitted may still use the old
      // textures, so they are retired, not destroyed, until dropRetired().
      this.retiredTextureBytes += this.bytes();
      this.retired.push(...Object.values(this.textures)); this.textures = {}; this.capacity = null; this.invalidate();
      const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;
      const created = [];
      const make = (label, w, h, extra = 0, depth = 1) => {
        const texture = this.device.createTexture({ label, size: [w, h, depth], format: "rgba32float", usage: usage | extra });
        created.push(texture);
        return texture;
      };
      try {
        this.textures = {
          fields: make("HSL selection fields", next.width, next.height, GPUTextureUsage.RENDER_ATTACHMENT),
          guide: make("HSL selection guide", next.width, next.height),
          a: make("HSL selection coefficient a", next.width, next.height),
          b: make("HSL selection coefficient b", next.width, next.height),
          output: make("HSL selection", next.width, next.height, 0, next.layers),
          coarse: make("HSL coarse chroma", next.cw, next.ch),
          scratch: make("HSL coarse scratch", next.cw, next.ch),
          qualified: make("HSL qualified coarse", next.cw, next.ch),
        };
      } catch (error) {
        for (const texture of created) texture.destroy();
        this.onMemoryChange?.(this.retiredTextureBytes);
        throw error;
      }
      this.capacity = next; this.preparedKey = null; this.selectedKey = null;
      this.onAllocate?.(HslSelectionGpu.capacityBytes(next), next);
      this.onMemoryChange?.(this.bytes() + this.retiredTextureBytes);
    }
    fieldsView() { return this.textures.fields.createView(); }
    outputView() { return this.textures.output.createView({ dimension: "2d-array" }); }
    bytes() {
      const c = this.capacity; return c ? HslSelectionGpu.capacityBytes(c) : 0;
    }
    /** True when the fields for this key are already reduced into guide/coarse data. */
    isPrepared(key) { return key != null && key === this.preparedKey; }
    paramBuffer(values) {
      const buffer = this.device.createBuffer({ size: Math.max(16, values.byteLength), usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
      // Bind groups may outlive this call until their encoder is submitted.
      // Reuse the retired-resource lifetime rather than relying on GC to free
      // one new device buffer per preparation/layer on every edit.
      this.retired.push(buffer);
      new Float32Array(buffer.getMappedRange()).set(values); buffer.unmap(); return buffer;
    }
    dispatch(encoder, entry, resources, width, height) {
      const pipeline = this.pipelines[entry], layout = pipeline.getBindGroupLayout(0);
      const pass = encoder.beginComputePass({ label: `HSL selection ${entry}` });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.device.createBindGroup({ layout, entries: Object.entries(resources)
        .map(([binding, resource]) => ({ binding: Number(binding), resource })) }));
      const block = entry === "featherHorizontal" ? [FEATHER_SPAN, FEATHER_LINES]
        : entry === "featherVertical" ? [FEATHER_LINES, FEATHER_SPAN] : [8, 8];
      pass.dispatchWorkgroups(Math.ceil(width / block[0]), Math.ceil(height / block[1])); pass.end();
    }
    static planCoverage(rect, source, options) { return planCoverage(rect, source, options); }
    copyCoverage(encoder, coverage, { core, read }) {
      const src = [core.x - read.x, core.y - read.y];
      const dst = [core.x - coverage.rect.x, core.y - coverage.rect.y];
      if (coverage.texture.format === "rgba32float") {
        encoder.copyTextureToTexture({ texture: this.textures.output, origin: src },
          { texture: coverage.texture, origin: dst }, [core.width, core.height, coverage.texture.depthOrArrayLayers]);
      } else {
        const two = coverage.texture.format === "rg32float";
        const params = this.paramBuffer(new Float32Array([core.width, core.height, ...src, ...dst]));
        this.dispatch(encoder, two ? "copyTwo" : "copyOne",
          { 5: { buffer: params }, 10: this.outputView(), [two ? 14 : 13]: coverage.view }, core.width, core.height);
      }
    }
    captureOverlay(encoder, atlas, core, halo, channel, opacity, selection = this.outputView()) {
      const { rect, step, width, height, buffer } = atlas;
      // Assign each sample to exactly one kept tile core, never the halo.
      const ix = Math.max(0, Math.ceil((core.x - rect.x) / step));
      const iy = Math.max(0, Math.ceil((core.y - rect.y) / step));
      const w = Math.min(width, Math.ceil((core.x + core.width - rect.x) / step)) - ix;
      const h = Math.min(height, Math.ceil((core.y + core.height - rect.y) / step)) - iy;
      if (w <= 0 || h <= 0) return 0;
      const params = this.paramBuffer(new Float32Array([width, w, h,
        rect.x + ix * step - halo.x, rect.y + iy * step - halo.y, ix, iy, step, channel, opacity]));
      this.dispatch(encoder, "captureOverlay", { 5: { buffer: params }, 10: selection, 12: { buffer } }, w, h);
      return w * h;
    }
    /**
     * Encode preparation (when needed) and selection. The caller must already have
     * rendered the fields for `region` unless `isPrepared(prepareKey)`. `channels`
     * is [{ ranges: [{center,width,feather,subtract}], floor }]. Returns layer count.
     */
    encode(encoder, { width, height, originX = 0, originY = 0, scale = 1, channels, prepareKey = null, selectKey = null }) {
      if (!channels.length) throw Error("Selection needs at least one channel");
      if (channels.length > 16) throw Error("Selection supports at most 16 channels");
      const geo = geometry(scale), layers = Math.ceil(channels.length / 4);
      this.ensure(width, height, layers, geo.cell);
      const t = this.textures, view = texture => texture.createView();
      const first = [Math.floor(originX / geo.cell), Math.floor(originY / geo.cell)];
      const cw = Math.floor((originX + width - 1) / geo.cell) - first[0] + 1;
      const ch = Math.floor((originY + height - 1) / geo.cell) - first[1] + 1;
      const base = [width, height, cw, ch, originX, originY, geo.cell, geo.sigma, geo.taps, geo.guide, geo.surround, 0];
      const prepared = this.isPrepared(prepareKey);
      const selected = prepared && selectKey != null && selectKey === this.selectedKey;
      if (!prepared) {
        const params = { 5: { buffer: this.paramBuffer(new Float32Array([...base, 0, 0, 0, 0, 0, 0, 0, 0])) } };
        this.dispatch(encoder, "reduce", { 0: view(t.fields), ...params, 7: view(t.scratch) }, cw, ch);
        this.dispatch(encoder, "horizontal", { 1: view(t.scratch), ...params, 7: view(t.qualified) }, cw, ch);
        this.dispatch(encoder, "vertical", { 1: view(t.qualified), ...params, 7: view(t.coarse) }, cw, ch);
        this.dispatch(encoder, "guide", { 0: view(t.fields), ...params, 7: view(t.guide) }, width, height);
        // Cached data counts only once the commands writing it are submitted.
        this.preparedKey = null; this.selectedKey = null; this.serial += 1;
      }
      if (selected) return { layers };
      this.selectedKey = null;
      for (let layer = 0; layer < layers; layer++) {
        const lanes = channels.slice(layer * 4, layer * 4 + 4);
        const values = new Float32Array(38);
        values.set(base); values[11] = layer; values.fill(.03,28,32); values.fill(1,32,36);
        const packed = new Float32Array(4 * LANE_RANGES * 4);
        lanes.forEach((channel, lane) => {
          if (channel.ranges.length > LANE_RANGES) throw Error(`Selection is limited to ${LANE_RANGES} ranges`);
          values[12 + lane] = Number(channel.floor ?? .02); values[16 + lane] = channel.ranges.length;
          const scale_ = Math.min(1, Math.max(MIN_SCALE, Number(scale) || 1));
          values[20+lane] = (channel.edge ?? 0)*scale_;
          values[24+lane] = (channel.edge_feather ?? 0)*scale_/2;
          values[28+lane] = .03 * 10 ** ((50-(channel.edge_detail ?? 50))/25);
          values[32+lane] = channel.edge_detail === 0 ? 0 : 1;
          channel.ranges.forEach((r, j) => packed.set([r.center, r.width, r.feather, r.subtract ? 1 : 0], (lane * LANE_RANGES + j) * 4));
        });
        const sigmas = values.slice(24, 28);
        const featheredLanes = [...sigmas.keys()].filter(lane => sigmas[lane] > 0);
        const taps = Math.ceil(4 * Math.max(...sigmas));
        values[36] = taps;
        values[37] = featheredLanes.length === 1 ? featheredLanes[0] : -1;
        const params = { 5: { buffer: this.paramBuffer(values) } };
        const rangeBuffer = { buffer: this.paramBuffer(packed) };
        this.dispatch(encoder, "qualification", { 1: view(t.coarse), ...params, 6: rangeBuffer, 7: view(t.qualified) }, cw, ch);
        this.dispatch(encoder, "coefficients", { 1: view(t.qualified), 2: view(t.guide), ...params, 7: view(t.a), 8: view(t.b) }, width, height);
        this.dispatch(encoder, "refinement", { 2: view(t.guide), 3: view(t.a), 4: view(t.b), ...params,
          9: t.output.createView({ dimension: "2d-array" }) }, width, height);
        const morph = lanes.some(c => c.edge);
        if (morph) {
          this.dispatch(encoder, "edgeHorizontal", { 0: view(t.b), 10: this.outputView(), ...params, 7: view(t.a) }, width, height);
          this.dispatch(encoder, "edgeVertical", { 0: view(t.a), 10: this.outputView(), ...params, 7: view(t.b) }, width, height);
        }
        const gate = { 1: view(t.coarse), ...params, 6: rangeBuffer };
        if (taps > 0) {
          this.dispatch(encoder, morph ? "gateMorph" : "gateRefinement",
            { ...(morph ? { 0: view(t.b) } : { 10: this.outputView() }), ...gate, 7: view(t.a) }, width, height);
          const weights = new Float32Array((taps + 1) * 4);
          sigmas.forEach((sigma, lane) => {
            const reach = Math.ceil(4 * sigma);
            const kernel = Array.from({ length: reach + 1 }, (_, i) => i === 0 ? 1 : Math.exp(-.5 * (i / sigma) ** 2));
            const total = 2 * kernel.reduce((sum, weight) => sum + weight, 0) - 1;
            kernel.forEach((weight, i) => { weights[4 * i + lane] = weight / total; });
          });
          const kernelBinding = { 11: { buffer: this.paramBuffer(weights) } };
          this.dispatch(encoder, "featherHorizontal", { 0: view(t.a), ...params, ...kernelBinding, 7: view(t.b) }, width, height);
          this.dispatch(encoder, "featherVertical", { 0: view(t.b), ...params, ...kernelBinding, 9: this.outputView() }, width, height);
        } else if (morph) {
          this.dispatch(encoder, "finishMorph", { 0: view(t.b), ...gate, 9: this.outputView() }, width, height);
        }
      }
      return { layers, prepareKey: prepared ? undefined : prepareKey, selectKey };
    }
    /** Call after the encoder holding `token`'s commands has been submitted. */
    commit(token) {
      if (token?.prepareKey !== undefined) this.preparedKey = token.prepareKey;
      if (token?.selectKey !== undefined) this.selectedKey = token.selectKey;
    }
    /** Forget cached preparation; the next encode re-reads the fields. */
    invalidate() { this.preparedKey = null; this.selectedKey = null; }
    /** Destroy grown-out textures and parameter buffers after their encoders are submitted or dropped. */
    dropRetired() {
      for (const resource of this.retired) resource.destroy();
      this.retired = [];
      this.retiredTextureBytes = 0;
      this.onMemoryChange?.(this.bytes());
    }
    takeScratch() {
      const resources = [...Object.values(this.textures), ...this.retired];
      const bytes = this.bytes() + this.retiredTextureBytes;
      this.textures = {}; this.capacity = null; this.retired = []; this.retiredTextureBytes = 0;
      this.invalidate(); this.onMemoryChange?.(0);
      return { bytes, destroy: () => resources.forEach(resource => resource.destroy()) };
    }
    release() { this.takeScratch().destroy(); }
    destroy() { this.release(); }
  }
  globalThis.HDRHslSelectionGpu = HslSelectionGpu;
  if (typeof module !== "undefined") module.exports = { HslSelectionGpu, geometry, shader };
})();
