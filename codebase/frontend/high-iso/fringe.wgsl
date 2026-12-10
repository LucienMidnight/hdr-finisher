// Shared by High ISO and Clean Grain’s optional stronger fringe repair.
fn fringeEdgeStrength(g: vec3f) -> f32 {
  return length(vec2f(g.x-g.z,2.*g.y));
}
fn fringeNormal(g: vec3f) -> vec2f {
  let theta = 0.5*atan2(2.*g.y,g.x-g.z);
  return vec2f(cos(theta),sin(theta));
}
fn fringeWeight(slope: f32, coherence: f32) -> f32 {
  return smoothstep(0.16,0.40,slope)*smoothstep(0.45,0.75,coherence);
}
fn shoulderProjection(uv: vec2f, left: vec2f, right: vec2f) -> vec2f {
  let chord = right-left;
  let t = clamp(dot(uv-left,chord)/max(dot(chord,chord),1e-20),0.,1.);
  return left+t*chord;
}
fn fringeExcess(delta: vec2f, sigma: f32) -> f32 {
  return max(1.-0.08*sigma/max(length(delta),1e-12),0.);
}
fn guardedFringe(uv: vec2f, pilotY: f32, left: vec3f, right: vec3f, sigma: f32, amount: f32) -> vec2f {
  let projected = shoulderProjection(uv,left.yz,right.yz);
  let c = length(uv);
  let shrink = smoothstep(0.,1.,(c-length(projected))/max(.05*c+.08*sigma,1e-6));
  let lightFloor = 2.*sigma+1e-6;
  let saturation = c/(max(pilotY,0.)+lightFloor);
  let lowerShoulder = min(length(left.yz)/(max(left.x,0.)+lightFloor),
                          length(right.yz)/(max(right.x,0.)+lightFloor));
  let shoulderOK = smoothstep(0.,1.,(saturation-lowerShoulder)/max(.10*saturation,1e-4));
  let highY = max(left.x,right.x);
  let ridgeOK = 1.-smoothstep(0.,1.,(pilotY-highY)/max(.25*highY+2.*sigma,1e-5));
  let delta = projected-uv;
  // A convex move toward a strictly shorter opponent vector cannot add saturation.
  return (amount*shrink*shoulderOK*ridgeOK*fringeExcess(delta,sigma))*delta;
}
fn boundedColourScale(rgb: vec3f, delta: vec3f) -> f32 {
  var scale = 1.;
  for (var i=0;i<3;i++) {
    if (rgb[i]>=0. && delta[i]<0.) {
      scale = min(scale,.999999*(rgb[i]/-delta[i]));
    }
  }
  return scale;
}
fn fringeRead(tex: texture_2d<f32>, p: vec2i, extent: vec2i) -> vec3f {
  let span = max(extent-1,vec2i(1));
  let q = abs(p) % (2*span);
  return textureLoad(tex,min(min(q,2*span-q),extent-1),0).xyz;
}
fn fringeShoulder(tex: texture_2d<f32>, extent: vec2i, p: vec2i, offset: vec2f) -> vec3f {
  // OpenCV remap uses bilinear weights quantized to 1/32 pixel.
  let q = round((vec2f(p)+offset)*32.)/32.;
  let base = vec2i(floor(q)); let f = fract(q);
  let lo = mix(fringeRead(tex,base,extent),fringeRead(tex,base+vec2i(1,0),extent),f.x);
  let hi = mix(fringeRead(tex,base+vec2i(0,1),extent),fringeRead(tex,base+vec2i(1,1),extent),f.x);
  return mix(lo,hi,f.y);
}
