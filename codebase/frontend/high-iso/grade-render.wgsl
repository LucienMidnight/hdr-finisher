struct Params {
  dims: vec4f,    // full image size, origin of the input texture
  tile: vec4f,    // output rectangle
  dst: vec4f,     // destination origin, orientation, plane
  misc: vec4f,    // gain and Lensfun flags, gain grid dimensions
  lensc: vec4f,   // geometry grid dimensions and offset
  controls: vec4f,
  reduction: vec4f, // scale of the full output grid, row stride of this band
  bounds: vec4f,    // top-left and size of the contributing native rectangle
}
@group(0) @binding(0) var src: texture_2d_array<f32>;
@group(0) @binding(1) var dst: texture_storage_2d_array<rgba32float, write>;
@group(0) @binding(2) var rgb: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<storage, read_write> sums: array<vec4f>;
@group(0) @binding(6) var<uniform> p: Params;

fn OW() -> i32 { return i32(p.dims.x); }
fn OH() -> i32 { return i32(p.dims.y); }
fn term(q: vec2i, layer: i32) -> vec3f {
  if (textureNumLayers(src) == 5u) { return textureLoad(src,q,layer,0).rgb; }
  switch layer {
    case 0: { return textureLoad(src,q,0,0).rgb; }
    case 1: { return vec3f(textureLoad(src,q,0,0).a); }
    case 2: { return textureLoad(src,q,1,0).rgb; }
    case 3: { return vec3f(textureLoad(src,q,1,0).a); }
    default: { return textureLoad(src,q,2,0).rgb; }
  }
}
fn at(k: i32, fr: i32, fc: i32) -> f32 {
  let value = term(vec2i(fc,fr) - vec2i(p.dims.zw), i32(p.dst.w))[k];
  if (hasGain()) { return value * gain(f32(fr), f32(fc)); }
  return value;
}

@compute @workgroup_size(8,8)
fn orient(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  var sample = xy;
  switch i32(p.dst.z) {
    case 3: { sample = vec2i(OW()-1-xy.x, OH()-1-xy.y); }
    case 5: { sample = vec2i(OH()-1-xy.y, xy.x); }
    case 6: { sample = vec2i(xy.y, OW()-1-xy.x); }
    default: {}
  }
  textureStore(dst, xy - vec2i(p.dst.xy), i32(id.z), textureLoad(src, sample - vec2i(p.dims.zw), i32(id.z), 0));
}

@compute @workgroup_size(8,8)
fn lens(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  var value: vec3f;
  for (var k = 0; k < 3; k++) {
    if (hasGeometry()) {
      // Keep the common anti-ringing clamp on the baseline. The correction
      // terms use the same coordinates and cubic weights, which are linear.
      value[k] = remapSample(k, xy.yx, p.dst.w == 0.);
    } else { value[k] = at(k, xy.y, xy.x); }
  }
  textureStore(dst, vec2i(id.xy), i32(p.dst.w), vec4f(value, 0));
}

// Pixel-area reduction. Every invocation adds only the part of its pixel
// footprint covered by this native core. Adjacent cores have no shared
// samples and are dispatched in sequence, so no atomics are needed.
@compute @workgroup_size(8,8)
fn reduce(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  let lo = vec2f(xy) * p.reduction.xy;
  let hi = vec2f(xy + 1) * p.reduction.xy;
  let begin = max(vec2i(floor(lo)), vec2i(p.bounds.xy));
  let end = min(vec2i(ceil(hi)), vec2i(p.bounds.xy + p.bounds.zw));
  let bandPixel = xy - vec2i(p.dst.xy);
  let index = (bandPixel.y * i32(p.reduction.z) + bandPixel.x) * 5 + i32(id.z);
  var sum = vec3f(0.);
  for (var y = begin.y; y < end.y; y++) {
    for (var x = begin.x; x < end.x; x++) {
      let q = vec2i(x,y);
      let overlap = min(hi, vec2f(q + 1)) - max(lo, vec2f(q));
      sum += (overlap.x * overlap.y) * term(q - vec2i(p.dims.zw), i32(id.z));
    }
  }
  sums[index] += vec4f(sum / (p.reduction.x * p.reduction.y),0);
}

fn blend(base: vec3f, luminance: vec3f, color: vec3f, grain: vec3f, shadows: vec3f) -> vec4f {
  let scene = base + (1. - p.controls.x) * luminance + (1. - p.controls.y) * color
    + (p.controls.z - .15) * grain + (p.controls.y * p.controls.w) * shadows;
  return vec4f(scene * p.misc.x, 1.);
}

@compute @workgroup_size(8,8)
fn native(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  let readAt = xy - vec2i(p.dims.zw);
  textureStore(rgb, xy - vec2i(p.dst.xy),
    blend(term(readAt,0),term(readAt,1),term(readAt,2),term(readAt,3),term(readAt,4)));
}

@compute @workgroup_size(8,8)
fn reduced(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  let bandPixel = xy - vec2i(p.dims.zw);
  let i = (bandPixel.y * i32(p.reduction.z) + bandPixel.x) * 5;
  textureStore(rgb, xy - vec2i(p.dst.xy), blend(sums[i].rgb,sums[i+1].rgb,sums[i+2].rgb,sums[i+3].rgb,sums[i+4].rgb));
}
