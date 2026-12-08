@group(0) @binding(1) var rawAtlas: texture_2d<f32>;
@group(0) @binding(2) var variance: texture_2d<f32>;
@group(0) @binding(3) var pilot: texture_2d<f32>;
@group(0) @binding(4) var<storage, read> deadzone: array<f32>;
@group(0) @binding(5) var result: texture_storage_2d<rgba32float, write>;
@group(0) @binding(6) var confidence: texture_storage_2d<rgba32float, write>;
@group(0) @binding(7) var fittedColour: texture_2d<f32>;
@group(0) @binding(8) var fittedLight: texture_2d<f32>;

const SEARCH = 30;
const ROW = 2 * SEARCH + 1;
const HC2 = (1.05 * 0.75) * (1.05 * 0.75);
const HL2 = HC2 * 0.25;
struct Totals { numC: vec4f, denC: f32, numY: f32, denY: f32, best: vec2f }
// OpenCV 4-to-1 transform in phase order, as used by the CPU reference.
fn project4(p: vec4f, weights: vec4f) -> f32 {
  return fma(p.w, weights.w, fma(p.z, weights.z, fma(p.y, weights.y, p.x * weights.x)));
}
fn accumulate(t: ptr<function, Totals>, p: vec4f, cost: f32, pilotCost: f32, dz: f32) {
  let gate = max(pilotCost - dz, 0.0) / 6.25;
  let excess = max(cost - 2.0, 0.0);
  let wc = exp(-(excess / HC2 + gate));
  let wy = exp(-(excess / HL2 + gate));
  (*t).numC += wc * p;
  (*t).denC += wc;
  (*t).numY += wy * project4(p, cfg.project);
  (*t).denY += wy;
  (*t).best = max((*t).best, vec2f(wc, wy));
}
fn finish(out: vec2i, p: vec4f, t: Totals) {
  let rare = 1. - smoothstep(1.5, 7.5, t.denC);
  let centerWeight = max(t.best, vec2f(max(rare, 1e-6)));
  let c = (t.numC + centerWeight.x * p) / (t.denC + centerWeight.x);
  let y = (t.numY + centerWeight.y * project4(p, cfg.project)) / (t.denY + centerWeight.y);
  textureStore(result, out, c);
  textureStore(confidence, out, vec4f(y, t.denC, t.denY, 0.));
}

// Keep a connected ridge inside the neighbour range. Where colour has
// more matches, discard one neighbour at each end to catch paired specks.
@compute @workgroup_size(8, 8)
fn clampImpulse(@builtin(global_invocation_id) id: vec3u) {
  let out = vec2i(id.xy);
  if (any(out >= vec2i(textureDimensions(result)))) { return; }
  let p = out + cfg.outputOrigin;
  let c = textureLoad(fittedColour, p, 0);
  let fit = textureLoad(fittedLight, p, 0);
  var y = fit.x;
  if (fit.z < 10.) {
    var lo = 3.402823e38;
    var lo2 = lo;
    var hi = -lo;
    var hi2 = hi;
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        if (i == 0 && j == 0) { continue; }
        let q = reflect101(cfg.origin + p + vec2i(i,j)) - cfg.origin;
        let v = textureLoad(fittedLight, q, 0).x;
        lo2 = min(lo2, max(lo, v));
        lo = min(lo, v);
        hi2 = max(hi2, min(hi, v));
        hi = max(hi, v);
      }
    }
    let t = smoothstep(2.5, 6., fit.y);
    let neighbour = clamp(y, mix(lo,lo2,t), mix(hi,hi2,t));
    y += (1. - smoothstep(1.5, 10., fit.z)) * (neighbour - y);
  }
  textureStore(result, out, c + (y - project4(c, cfg.project)) * cfg.neutral);
}
fn distance(diff: vec4f, pairVariance: vec4f) -> f32 {
  return project4(diff * diff / (0.5 * pairVariance), vec4f(0.25));
}
