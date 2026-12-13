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
@group(0) @binding(4) var<storage, read_write> compactSums: array<vec2u>;
@group(0) @binding(6) var<uniform> p: Params;

fn OW() -> i32 { return i32(p.dims.x); }
fn OH() -> i32 { return i32(p.dims.y); }
fn neutralChroma(rb: vec2f) -> vec3f {
  // ACEScg luminance. Recover the omitted green from ΔY = 0.
  return vec3f(rb.x,-dot(rb,vec2f(.2722287,.0536895))/.6740818,rb.y);
}
fn term(q: vec2i, layer: i32) -> vec4f {
  if (textureNumLayers(src) == 5u) { return textureLoad(src,q,layer,0); }
  switch layer {
    case 0: { return vec4f(textureLoad(src,q,0,0).rgb,0.); }
    case 1: { return vec4f(vec3f(textureLoad(src,q,0,0).a),textureLoad(src,q,1,0).a); }
    case 2: { return vec4f(neutralChroma(textureLoad(src,q,1,0).xy),textureLoad(src,q,2,0).z); }
    case 3: { return vec4f(vec3f(textureLoad(src,q,1,0).z),0.); }
    default: { return vec4f(neutralChroma(textureLoad(src,q,2,0).xy),textureLoad(src,q,2,0).w); }
  }
}
var<private> remapAlpha: bool;
fn at(k: i32, fr: i32, fc: i32) -> f32 {
  let sample = term(vec2i(fc,fr) - vec2i(p.dims.zw), i32(p.dst.w));
  let value = sample[select(k,3,remapAlpha)];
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
  var extra = 0.;
  if (p.dst.w == 1. || p.dst.w == 2. || p.dst.w == 4.) {
    // Both extra denoise corrections follow the same green geometry, so
    // extra luma stays neutral and extra chroma stays isoluminant.
    remapAlpha = true;
    if (hasGeometry()) { extra = remapSample(1,xy.yx,false); }
    else { extra = at(1,xy.y,xy.x); }
  }
  textureStore(dst, vec2i(id.xy), i32(p.dst.w), vec4f(value,extra));
}

fn reductionSum(xy: vec2i, layer: i32) -> vec4f {
  let lo = vec2f(xy) * p.reduction.xy;
  let hi = vec2f(xy + 1) * p.reduction.xy;
  let begin = max(vec2i(floor(lo)), vec2i(p.bounds.xy));
  let end = min(vec2i(ceil(hi)), vec2i(p.bounds.xy + p.bounds.zw));
  var sum = vec4f(0.);
  for (var y = begin.y; y < end.y; y++) {
    for (var x = begin.x; x < end.x; x++) {
      let q = vec2i(x,y);
      let overlap = min(hi, vec2f(q + 1)) - max(lo, vec2f(q));
      sum += (overlap.x * overlap.y) * term(q - vec2i(p.dims.zw), layer);
    }
  }
  return sum / (p.reduction.x * p.reduction.y);
}

// Pixel-area reduction. Adjacent cores have no shared samples and are
// dispatched in sequence, so no atomics are needed.
@compute @workgroup_size(8,8)
fn reduce(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  let bandPixel = xy - vec2i(p.dst.xy);
  let index = (bandPixel.y * i32(p.reduction.z) + bandPixel.x) * 5 + i32(id.z);
  sums[index] += reductionSum(xy, i32(id.z));
}

fn unpackTerm(v: vec2u) -> vec4f {
  return vec4f(unpack2x16float(v.x), unpack2x16float(v.y));
}

// Only the opportunistic zoom levels round their accumulated terms. Exact
// Fit, visible reductions and native Grade keep their original precision.
@compute @workgroup_size(8,8)
fn reduceCompact(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  let bandPixel = xy - vec2i(p.dst.xy);
  let index = (bandPixel.y * i32(p.reduction.z) + bandPixel.x) * 5 + i32(id.z);
  let sum = unpackTerm(compactSums[index]) + reductionSum(xy, i32(id.z));
  compactSums[index] = vec2u(pack2x16float(sum.xy), pack2x16float(sum.zw));
}

fn blend(base: vec4f, luminance: vec4f, color: vec4f, grain: vec4f, shadows: vec4f) -> vec4f {
  let c = min(p.controls.y,1.);
  let scene = base.rgb + (1. - min(p.controls.x,1.)) * luminance.rgb + (1. - c) * color.rgb
    + (p.controls.z - .15) * grain.rgb + (c * p.controls.w) * shadows.rgb;
  let extra = max(p.controls.x - 1.,0.) * luminance.a
    + max(p.controls.y - 1.,0.) * neutralChroma(vec2f(color.a,shadows.a));
  return vec4f((scene + extra) * p.misc.x, 1.);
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
  textureStore(rgb, xy - vec2i(p.dst.xy), blend(sums[i],sums[i+1],sums[i+2],sums[i+3],sums[i+4]));
}

@compute @workgroup_size(8,8)
fn reducedCompact(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let xy = vec2i(p.tile.xy) + vec2i(id.xy);
  let bandPixel = xy - vec2i(p.dims.zw);
  let i = (bandPixel.y * i32(p.reduction.z) + bandPixel.x) * 5;
  textureStore(rgb, xy - vec2i(p.dst.xy), blend(unpackTerm(compactSums[i]), unpackTerm(compactSums[i+1]),
    unpackTerm(compactSums[i+2]), unpackTerm(compactSums[i+3]), unpackTerm(compactSums[i+4])));
}

// Geometry operates on the five linear Deep Clean terms so Fit and display
// reductions can still respond to sliders without a second sensor search.
// The host supplies a tile-relative inverse matrix in misc, lensc, controls.
fn sceneCubic(a: vec4f, b: vec4f, c: vec4f, d: vec4f, t: f32) -> vec4f {
  return b + t * ((c-a) + t * (2.*(a-b)+c-d + t*(b-a-c+d)));
}
fn sceneTerm(q: vec2i, layer: i32) -> vec4f {
  return term(clamp(q,vec2i(0),vec2i(textureDimensions(src))-1),layer);
}
@compute @workgroup_size(8,8)
fn geometry(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(p.tile.zw))) { return; }
  let coord = vec3f(vec2f(id.xy),1.);
  let pos = vec2f(dot(coord,p.misc.xyz),dot(coord,p.lensc.xyz)) / dot(coord,p.controls.xyz);
  let layer = i32(id.z);
  if (p.dims.x == 0.) {
    textureStore(dst,vec2i(id.xy),layer,sceneTerm(vec2i(round(pos)),layer));
    return;
  }
  let base = vec2i(floor(pos));
  let t = fract(pos);
  var rows: array<vec4f,4>;
  for (var j = 0; j < 4; j++) {
    let q = base + vec2i(-1,j-1);
    rows[j] = sceneCubic(sceneTerm(q,layer),sceneTerm(q+vec2i(1,0),layer),
      sceneTerm(q+vec2i(2,0),layer),sceneTerm(q+vec2i(3,0),layer),t.x);
  }
  textureStore(dst,vec2i(id.xy),layer,sceneCubic(rows[0],rows[1],rows[2],rows[3],t.y));
}
