// Step 13 gated Bayer NLM. Coordinates are in packed Bayer cells.
const HALO = 31;
struct Params {
  frame: vec2i,
  origin: vec2i,
  core: vec2i,
  outputOrigin: vec2i,
  noiseA: vec4f,
  noiseB: vec4f,
  project: vec4f,
  neutral: vec4f,
  pilotEnergy: f32,
}
@group(0) @binding(0) var<uniform> cfg: Params;

// All coordinates reach at most one fold beyond either frame edge.
fn reflect101(p: vec2i) -> vec2i {
  let a = abs(p);
  return min(a, 2 * (cfg.frame - 1) - a);
}

fn atlas(p: vec2i) -> vec2i {
  return p - cfg.origin + HALO;
}
