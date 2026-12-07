@group(0) @binding(1) var rawAtlas: texture_2d<f32>;
@group(0) @binding(2) var variance: texture_2d<f32>;
@group(0) @binding(3) var pilot: texture_2d<f32>;
@group(0) @binding(4) var<storage, read> deadzone: array<f32>;
@group(0) @binding(5) var result: texture_storage_2d<rgba32float, write>;

const SEARCH = 30;
const ROW = 2 * SEARCH + 1;
const HC2 = (1.05 * 0.75) * (1.05 * 0.75);
const HL2 = HC2 * 0.25;
struct Totals { numC: vec4f, denC: f32, numY: f32, denY: f32 }
// OpenCV 4-to-1 transform in phase order, as used by the CPU reference.
fn project4(p: vec4f, weights: vec4f) -> f32 {
  return fma(p.w, weights.w, fma(p.z, weights.z, fma(p.y, weights.y, p.x * weights.x)));
}
fn initial(p: vec4f) -> Totals {
  return Totals(p, 1.0, project4(p, cfg.project), 1.0);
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
}
fn finish(out: vec2i, t: Totals) {
  let c = t.numC / t.denC;
  textureStore(result, cfg.outputOrigin + out,
    c + (t.numY / t.denY - project4(c, cfg.project)) * cfg.neutral);
}
fn distance(diff: vec4f, pairVariance: vec4f) -> f32 {
  return project4(diff * diff / (0.5 * pairVariance), vec4f(0.25));
}
