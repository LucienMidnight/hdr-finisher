// Adapts Clean Grain's pre-Evenness wavelet to the shared shoulder repair.
@compute @workgroup_size(8,8)
fn splitFringeFeaturesMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let rgb = textureLoad(srcTex,p,0).rgb;
  textureStore(dstTex,p,vec4f(dot(rgb,ACES_LUMA),toOpponent(rgb).yz,0.));
}

fn splitFringeKernel(i: i32) -> f32 {
  switch i32(ap.frame.z) {
    case 0: { return K125[i+5]; }
    case 1: { return K14[i+6]; }
    default: { return K085[i+4]; }
  }
}

@compute @workgroup_size(8,8)
fn splitFringeBlurMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let dims = scratchSize();
  let axis = splitAxis();
  let radius = array<i32,3>(5,6,4)[i32(ap.frame.z)];
  var sum = vec3f(0.);
  for (var i = -radius; i <= radius; i++) {
    sum = fma(fringeRead(srcTex,p+axis*i,dims),vec3f(splitFringeKernel(i)),sum);
  }
  textureStore(dstTex,p,vec4f(sum,0.));
}

fn splitFringeSobel(p: vec2i, step: vec2i) -> vec3f {
  let side = step.yx; let dims = scratchSize();
  let lo = p-step; let hi = p+step;
  let a = fringeRead(srcTex,lo-side,dims)+2.*fringeRead(srcTex,lo,dims)+fringeRead(srcTex,lo+side,dims);
  let b = fringeRead(srcTex,hi-side,dims)+2.*fringeRead(srcTex,hi,dims)+fringeRead(srcTex,hi+side,dims);
  return (b-a)*vec3f(1.5,1.,1.)*.125;
}
@compute @workgroup_size(8,8)
fn splitFringeTensorsMain(@builtin(global_invocation_id) id: vec3u) {
  if (!inScratch(id)) { return; }
  let p = vec2i(id.xy);
  let dx = splitFringeSobel(p,vec2i(1,0)); let dy = splitFringeSobel(p,vec2i(0,1));
  textureStore(dstTex,p,vec4f(dot(dx,dx),dot(dx,dy),dot(dy,dy),0.));
}
@compute @workgroup_size(8,8)
fn splitGuardedFringeMain(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= vec2u(ap.tile.zw))) { return; }
  let p = vec2i(ap.tile.xy)-scratchOrigin()+vec2i(id.xy);
  let rgb = textureLoad(srcTex,p,0).rgb;
  let uv = toOpponent(rgb).yz;
  let sigma = max(splitSample(sumTex,p,splitCoarseSize(),4.).w,1e-7);
  let g = textureLoad(auxTex,p,0).xyz;
  let strength = fringeEdgeStrength(g);
  let coherence = strength/max(g.x+g.z,1e-20);
  let slope = sqrt(0.5*(g.x+g.z+strength))/sigma;
  let amount = fringeWeight(slope,coherence);
  var delta = vec2f(0.);
  if (amount>0.) {
    let offset = 7.*fringeNormal(g);
    let left = fringeShoulder(aux2Tex,scratchSize(),p,-offset);
    let right = fringeShoulder(aux2Tex,scratchSize(),p,offset);
    delta = guardedFringe(uv,textureLoad(aux2Tex,p,0).x,left,right,sigma,amount);
  }
  // splitCleanRecord applies the non-negative channel bound to this
  // unscaled opponent delta, alongside the independent splotch endpoint.
  textureStore(dstTex,vec2i(id.xy),vec4f(delta,0.,0.));
}
