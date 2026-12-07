// Fill a reflect-padded atlas. Gaussians of the reflect-101 extension are
// themselves reflect-101 extensions (both kernels are symmetric).
@group(0) @binding(1) var input: texture_2d<f32>;
@group(0) @binding(2) var temp2: texture_storage_2d<rgba32float, write>;
@group(0) @binding(3) var temp3: texture_storage_2d<rgba32float, write>;
@group(0) @binding(4) var horizontal2: texture_2d<f32>;
@group(0) @binding(5) var horizontal3: texture_2d<f32>;
@group(0) @binding(6) var rawAtlas: texture_storage_2d<rgba32float, write>;
@group(0) @binding(7) var variance: texture_storage_2d<rgba32float, write>;
@group(0) @binding(8) var pilot: texture_storage_2d<rgba32float, write>;

@compute @workgroup_size(16, 8)
fn horizontal(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= cfg.core + vec2i(2 * HALO, 2 * HALO + 18))) { return; }
  let src = reflect101(p + cfg.origin - vec2i(HALO, HALO + 9));
  var fine = vec4f(0);
  var coarse = vec4f(0);
  for (var i = -9; i <= 9; i++) {
    let v = textureLoad(input, reflect101(src + vec2i(i, 0)), 0);
    coarse = fma(v, vec4f(K3[i+9]), coarse);
    if (abs(i) <= 8) { fine = fma(v, vec4f(K2[i+8]), fine); }
    if (i == 0 && p.y >= 9 && p.y < cfg.core.y + 2 * HALO + 9) {
      textureStore(rawAtlas, p - vec2i(0, 9), v);
    }
  }
  textureStore(temp2, p, fine);
  textureStore(temp3, p, coarse);
}

@compute @workgroup_size(16, 8)
fn vertical(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= cfg.core + 2 * HALO)) { return; }
  let c = p + vec2i(0, 9);
  var fine = textureLoad(horizontal2, c, 0) * K2[8];
  var coarse = textureLoad(horizontal3, c, 0) * K3[9];
  // Match OpenCV's symmetric column sum (centre, then mirrored pairs).
  for (var i = 1; i <= 9; i++) {
    let dy = vec2i(0, i);
    let coarsePair = textureLoad(horizontal3, c-dy, 0) + textureLoad(horizontal3, c+dy, 0);
    coarse = fma(coarsePair, vec4f(K3[i+9]), coarse);
    if (i <= 8) {
      let finePair = textureLoad(horizontal2, c-dy, 0) + textureLoad(horizontal2, c+dy, 0);
      fine = fma(finePair, vec4f(K2[i+8]), fine);
    }
  }
  textureStore(variance, p, max(fine, vec4f(0)) * cfg.noiseA + cfg.noiseB);
  textureStore(pilot, p, coarse);
}

@group(0) @binding(9) var synthetic: texture_storage_2d<rgba32float, write>;
fn hash(v: vec4u) -> vec4u {
  let a = (v ^ (v >> vec4u(16))) * vec4u(0x7feb352du);
  let b = (a ^ (a >> vec4u(15))) * vec4u(0x846ca68bu);
  return b ^ (b >> vec4u(16));
}
@compute @workgroup_size(16, 8)
fn generate(@builtin(global_invocation_id) id: vec3u) {
  let shape = textureDimensions(synthetic);
  if (any(id.xy >= shape)) { return; }
  let key = 4u * (id.x + id.y * shape.x) + vec4u(0, 1, 2, 3);
  let n = vec4f(hash(key) >> vec4u(16)) / 65535.0;
  textureStore(synthetic, vec2i(id.xy), vec4f(32, 55, 55, 24) + (n - 0.5) * 80.0);
}
