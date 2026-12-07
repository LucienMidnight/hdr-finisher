// RGGB lattice guide and per-phase reconciliation. All values are signed DN.
struct GreenParams {
  a: vec4f,
  b: vec4f,
  g: vec2u,
}
@group(0) @binding(0) var<uniform> cfg: GreenParams;
@group(0) @binding(1) var phases: texture_2d<f32>;
@group(0) @binding(2) var intermediate: texture_2d<f32>;
@group(0) @binding(3) var result: texture_storage_2d<rgba32float, write>;
@group(0) @binding(4) var<storage, read> offsets: array<vec4f>;
fn shape() -> vec2i { return vec2i(textureDimensions(phases)); }
fn reflect(p: vec2i) -> vec2i { let a = abs(p); return min(a, 2*(shape()-1)-a); }

@compute @workgroup_size(8, 8)
fn correctRows(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= shape())) { return; }
  textureStore(result, p, textureLoad(phases, p, 0) - offsets[id.y]);
}

fn meanAt(p: vec2i) -> f32 {
  let v = textureLoad(phases, reflect(p), 0);
  return 0.5*(v[cfg.g.x]+v[cfg.g.y]);
}

@compute @workgroup_size(8, 8)
fn greenBlurX(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= shape())) { return; }
  var sum = 0.;
  for (var i = -3; i <= 3; i++) { sum = fma(K08[i+3], meanAt(p+vec2i(i,0)), sum); }
  textureStore(result, p, vec4f(sum,0,0,0));
}

@compute @workgroup_size(8, 8)
fn greenBlurY(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= shape())) { return; }
  var sum = textureLoad(intermediate,p,0).x*K08[3];
  for (var i = 1; i <= 3; i++) {
    let dy = vec2i(0,i);
    sum = fma(K08[i+3],textureLoad(intermediate,reflect(p-dy),0).x+
                         textureLoad(intermediate,reflect(p+dy),0).x,sum);
  }
  textureStore(result, p, vec4f(sum,0,0,0));
}

fn grad(p: vec2i, d: vec2i) -> f32 {
  let lo = max(p-d,vec2i(0));
  let hi = min(p+d,shape()-1);
  let div = f32(hi.x-lo.x+hi.y-lo.y);
  return (textureLoad(intermediate,hi,0).x-textureLoad(intermediate,lo,0).x)/div;
}

@compute @workgroup_size(8, 8)
fn greenResidual(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= shape())) { return; }
  let dx = grad(p,vec2i(1,0)); let dy = grad(p,vec2i(0,1));
  let g = vec2i(cfg.g);
  let expected = 0.5*(f32(g.x/2-g.y/2)*dy+f32(g.x%2-g.y%2)*dx);
  let v = textureLoad(phases,p,0);
  let mean = 0.5*(v[g.x]+v[g.y]);
  let varY = max(mean,0.)*0.5*(cfg.a[g.x]+cfg.a[g.y])+0.5*(cfg.b[g.x]+cfg.b[g.y]);
  let keep = clamp(2.-length(vec2f(dx,dy))/sqrt(varY),0.,1.);
  textureStore(result,p,vec4f(v[g.x]-v[g.y]-expected,keep,0,0));
}

@compute @workgroup_size(8, 8)
fn greenResidualX(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= shape())) { return; }
  var sum = 0.;
  for (var i = -3; i <= 3; i++) {
    sum = fma(K08[i+3],textureLoad(intermediate,reflect(p+vec2i(i,0)),0).x,sum);
  }
  textureStore(result,p,vec4f(sum,textureLoad(intermediate,p,0).y,0,0));
}

@compute @workgroup_size(8, 8)
fn reconcile(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (any(p >= shape())) { return; }
  let mid = textureLoad(intermediate,p,0).xy;
  var sum = mid.x*K08[3];
  for (var i = 1; i <= 3; i++) {
    let dy = vec2i(0,i);
    sum = fma(K08[i+3],textureLoad(intermediate,reflect(p-dy),0).x+
                         textureLoad(intermediate,reflect(p+dy),0).x,sum);
  }
  let shift = 0.5*mid.y*sum;
  var v = textureLoad(phases,p,0);
  v[cfg.g.x] -= shift;
  v[cfg.g.y] += shift;
  textureStore(result,p,v);
}
