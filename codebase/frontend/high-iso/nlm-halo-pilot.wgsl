// Median-anchored bilateral guide. The range guide comes
// from the same raw centre in both passes, not the horizontal blur.
@group(0) @binding(1) var input: texture_2d<f32>;
@group(0) @binding(2) var temp2: texture_storage_2d<rgba32float, write>;
@group(0) @binding(3) var temp3: texture_storage_2d<rgba32float, write>;
@group(0) @binding(4) var horizontal2: texture_2d<f32>;
@group(0) @binding(5) var horizontal3: texture_2d<f32>;
@group(0) @binding(6) var rawAtlas: texture_storage_2d<rgba32float, write>;
@group(0) @binding(7) var variance: texture_storage_2d<rgba32float, write>;
@group(0) @binding(8) var pilot: texture_storage_2d<rgba32float, write>;
@group(0) @binding(9) var guideOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(10) var scaleOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(11) var guide: texture_2d<f32>;
@group(0) @binding(12) var scale: texture_2d<f32>;
override SHARED_PILOT = false;

@compute @workgroup_size(16, 8)
fn anchor(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= cfg.frame)) { return; }
  let med = median9(p);
  let raw = textureLoad(input, p, 0);
  let v = max(med, vec4f(0)) * cfg.noiseA + cfg.noiseB;
  let diff = raw - med;
  let g = med + sign(diff) * max(abs(diff) - 3.5 * sqrt(v), vec4f(0));
  textureStore(guideOut, p, g);
  textureStore(scaleOut, p, vec4f(1.0 / (8.0 * 3.5 * 3.5)) / v);
}

fn rangeWeight(p: vec2i, centre: vec4f, inv: vec4f) -> f32 {
  let d = textureLoad(guide, p, 0) - centre;
  return exp(-dot(d * d, inv));
}

fn weightFine(i: i32, r: f32) -> f32 {
  if (SHARED_PILOT) { return r * K2Shared[i+6]; }
  if (abs(i) <= 8) { return r * K2[i+8]; }
  return 0.0;
}

@compute @workgroup_size(16, 8)
fn bilateralHorizontal(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= cfg.core + vec2i(2 * HALO, 2 * HALO + 18))) { return; }
  let src = reflect101(p + cfg.origin - vec2i(HALO, HALO + 9));
  let g = textureLoad(guide, src, 0);
  let inv = textureLoad(scale, src, 0);
  let radius = select(9, 6, SHARED_PILOT);
  var fine = vec4f(0);
  var coarse = vec4f(0);
  var sumFine = 0.0;
  var sumCoarse = 0.0;
  for (var i = -radius; i <= radius; i++) {
    let q = reflect101(src + vec2i(i, 0));
    let v = textureLoad(input, q, 0);
    let r = rangeWeight(q, g, inv);
    let k = weightFine(i, r);
    fine = fma(v, vec4f(k), fine);
    sumFine += k;
    if (!SHARED_PILOT) {
      let kc = r * K3[i+9];
      coarse = fma(v, vec4f(kc), coarse);
      sumCoarse += kc;
    }
    if (i == 0 && p.y >= 9 && p.y < cfg.core.y + 2 * HALO + 9) {
      textureStore(rawAtlas, p - vec2i(0, 9), v);
    }
  }
  textureStore(temp2, p, fine / sumFine);
  if (!SHARED_PILOT) { textureStore(temp3, p, coarse / sumCoarse); }
}

@compute @workgroup_size(16, 8)
fn bilateralVertical(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= cfg.core + 2 * HALO)) { return; }
  let c = p + vec2i(0, 9);
  let src = p + cfg.origin - HALO;
  let centre = reflect101(src);
  let g = textureLoad(guide, centre, 0);
  let inv = textureLoad(scale, centre, 0);
  let radius = select(9, 6, SHARED_PILOT);
  var fine = vec4f(0);
  var coarse = vec4f(0);
  var sumFine = 0.0;
  var sumCoarse = 0.0;
  for (var i = -radius; i <= radius; i++) {
    let dy = vec2i(0, i);
    let r = rangeWeight(reflect101(src + dy), g, inv);
    let k = weightFine(i, r);
    fine = fma(textureLoad(horizontal2, c + dy, 0), vec4f(k), fine);
    sumFine += k;
    if (!SHARED_PILOT) {
      let kc = r * K3[i+9];
      coarse = fma(textureLoad(horizontal3, c + dy, 0), vec4f(kc), coarse);
      sumCoarse += kc;
    }
  }
  let value = fine / sumFine;
  textureStore(variance, p, max(value, vec4f(0)) * cfg.noiseA + cfg.noiseB);
  if (SHARED_PILOT) { textureStore(pilot, p, value); }
  else { textureStore(pilot, p, coarse / sumCoarse); }
}
