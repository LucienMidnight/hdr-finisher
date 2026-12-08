// Coarse Wiener deltas live on the same half- and quarter-size lattice as
// Clean Grain. The RGB image and its fine luminance grain stay at native size.
override band = 0;
override step = 2;
override radiusBox = 1;

fn edgeRead(t: texture_2d<f32>, p: vec2i) -> vec4f {
  return textureLoad(t,clamp(p,vec2i(0),vec2i(textureDimensions(t))-1),0);
}
fn average2(t: texture_2d<f32>, p: vec2i) -> vec4f {
  let q = 2*p;
  return 0.25*(edgeRead(t,q)+edgeRead(t,q+vec2i(1,0))
    +edgeRead(t,q+vec2i(0,1))+edgeRead(t,q+vec2i(1,1)));
}
fn variance(y: f32) -> f32 {
  let v = max(y,0.);
  return max(cfg.noise.z*v*v+cfg.noise.x*v+cfg.noise.y,1e-20);
}

@compute @workgroup_size(8,8)
fn chromaHalf(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  var sum = vec3f(0.);
  for (var j=0;j<2;j++) {
    for (var i=0;i<2;i++) {
      let q = 2*p+vec2i(i,j);
      sum += vec3f(edgeRead(a,q).yz,variance(edgeRead(b,q).y));
    }
  }
  textureStore(dst,p,vec4f(.25*sum,0.));
  // The guide needs quarter variance before the chroma lowpass. Produce it
  // on every second half cell using the same half-then-quarter arithmetic.
  if (all(p%2==vec2i(0))) {
    let last = vec2i(textureDimensions(dst))-1;
    var v = 0.;
    for (var j=0;j<2;j++) {
      for (var i=0;i<2;i++) {
        let halfCell = min(p+vec2i(i,j),last);
        var halfVariance = 0.;
        for (var dy=0;dy<2;dy++) {
          for (var dx=0;dx<2;dx++) {
            halfVariance += variance(edgeRead(b,2*halfCell+vec2i(dx,dy)).y);
          }
        }
        v += .25*halfVariance;
      }
    }
    textureStore(auxDst,p/2,vec4f(0.,0.,.25*v,0.));
  }
}
@compute @workgroup_size(8,8)
fn chromaQuarter(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  textureStore(dst,p,vec4f(average2(a,p).xy,average2(b,p).z,0.));
}

@compute @workgroup_size(8,8)
fn coarseBlur(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let s = step*select(vec2i(1,0),vec2i(0,1),axis==1);
  let v = textureLoad(a,p,0);
  let g = textureLoad(b,p,0);
  let scale = .08+3.*g.w;
  var sum = vec2f(0.);
  var weightSum = 0.;
  for (var i=-2;i<=2;i++) {
    let q = p+i*s;
    let diff = (read(b,q).yz-g.yz)/scale;
    let density = 1.+dot(diff,diff);
    let weight = B3[i+2]/(density*density);
    sum += weight*read(a,q).xy;
    weightSum += weight;
  }
  textureStore(dst,p,vec4f(sum/weightSum,v.zw));
}

fn shrink(uv: vec2f, energy: vec2f, varY: f32) -> vec4f {
  let sigma = 2.*cfg.coarseSigma[band].xy;
  let scaledNoise = sigma*sigma*varY;
  let denominator = max(energy,vec2f(1e-20));
  let full = max(energy-scaledNoise,vec2f(0.))/denominator;
  let extra = max(energy-4.*scaledNoise,vec2f(0.))/denominator;
  return vec4f(uv*(full-1.),uv*(extra-full));
}
@compute @workgroup_size(8,8)
fn coarseWiener(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  var power = vec2f(0.);
  for (var j=-radiusBox;j<=radiusBox;j++) {
    for (var i=-radiusBox;i<=radiusBox;i++) {
      let q = p+vec2i(i,j);
      let diff = edgeRead(a,q).xy-edgeRead(b,q).xy;
      power += diff*diff;
    }
  }
  let src = textureLoad(a,p,0);
  let uv = src.xy-textureLoad(b,p,0).xy;
  let width = f32(2*radiusBox+1);
  var delta = shrink(uv,power/(width*width),src.z);
  if (band == 2) { delta += textureLoad(c,p,0); }
  textureStore(dst,p,delta);
}

fn position(p: vec2i, scale: i32) -> vec2f {
  return (vec2f(p)+.5)/f32(scale)-.5;
}
fn noiseValue(t: texture_2d<f32>, p: vec2i, component: i32) -> f32 {
  let v = edgeRead(t,p)[component];
  if (component == 2) { return sqrt(v); }
  return v;
}
fn sampleNoise(t: texture_2d<f32>, p: vec2i, scale: i32, component: i32) -> f32 {
  let q = position(p,scale);
  let lo = vec2i(floor(q));
  let f = fract(q);
  let top = mix(noiseValue(t,lo,component),noiseValue(t,lo+vec2i(1,0),component),f.x);
  let bottom = mix(noiseValue(t,lo+vec2i(0,1),component),noiseValue(t,lo+vec2i(1,1),component),f.x);
  return mix(top,bottom,f.y);
}
@compute @workgroup_size(8,8)
fn liftGuide(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  var light = 0.;
  for (var j=-1;j<=1;j++) {
    for (var i=-1;i<=1;i++) { light += edgeRead(a,p+vec2i(i,j)).x; }
  }
  light = max(light/9.,0.)+2.*sampleNoise(b,p,4,2)+1e-7;
  let v = textureLoad(a,p,0);
  textureStore(dst,p,vec4f(v.x,v.yz/light,0.));
}
@compute @workgroup_size(8,8)
fn poolGuide(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (valid(p)) { textureStore(dst,p,average2(a,p)); }
}
@compute @workgroup_size(8,8)
fn guideResidual(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  var mean = vec2f(0.);
  for (var j=-1;j<=1;j++) {
    for (var i=-1;i<=1;i++) { mean += edgeRead(a,p+vec2i(i,j)).yz; }
  }
  let v = textureLoad(a,p,0);
  textureStore(dst,p,vec4f(v.xyz,length(v.yz-mean/9.)));
}
@compute @workgroup_size(8,8)
fn guideNoise(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let s = select(vec2i(1,0),vec2i(0,1),axis==1);
  var sum = 0.;
  for (var i=-4;i<=4;i++) { sum += edgeRead(a,p+s*i).w; }
  let noise = select(sum/9.,max(1.25*sum/9.,.004),axis==1);
  textureStore(dst,p,vec4f(textureLoad(a,p,0).xyz,noise));
}
@compute @workgroup_size(8,8)
fn halfGuideNoise(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  textureStore(dst,p,vec4f(textureLoad(a,p,0).xyz,sampleNoise(b,p,2,3)));
}

fn lift(delta: texture_2d<f32>, guide: texture_2d<f32>, p: vec2i, v: vec3f, scale: i32) -> vec4f {
  let q = position(p,scale);
  let lo = vec2i(floor(q));
  let f = fract(q);
  var sum = vec4f(0.);
  var density = 0.;
  for (var j=0;j<2;j++) {
    for (var i=0;i<2;i++) {
      let at = lo+vec2i(i,j);
      let g = edgeRead(guide,at);
      let dy = (v.x-g.x)/(.005+.16*max(g.x,0.));
      let dc = (v.yz-g.yz)/(.13+2.*g.w);
      let w = select(1.-f.x,f.x,i==1)*select(1.-f.y,f.y,j==1)/((1.+dy*dy)*(1.+dot(dc,dc)));
      sum += w*edgeRead(delta,at);
      density += w;
    }
  }
  return sum/max(density,1e-12);
}

// The extra brightness smooth uses the stronger tangent result as its
// guide and limits the centre sample to the strongest neighbour weight.
fn extraSmoothing(p: vec2i, v: vec3f) -> vec3f {
  let value = textureLoad(b,p,0).xyz;
  let lumaScale = max(2.5*sqrt(variance(v.x)),.01*abs(v.x)+1e-5);
  let tangent = textureLoad(auxInput,p,0).xy;
  let tangentScale = max(2.5*sqrt(variance(tangent.y)),.01*abs(tangent.y)+1e-5);
  var colourSum = vec2f(0.);
  var colourDensity = 0.;
  var ySum = 0.;
  var yDensity = 0.;
  var best = 0.;
  for (var j=-2;j<=2;j++) {
    for (var i=-2;i<=2;i++) {
      let q = p+vec2i(i,j);
      let g = edgeRead(b,q).xyz;
      let dy = (g.x-value.x)/lumaScale;
      let dc = (g.yz-value.yz)/.08;
      let space = B3[i+2]*B3[j+2];
      let lumaWeight = space/((1.+dy*dy)*(1.+dy*dy));
      let colourWeight = lumaWeight/(1.+dot(dc,dc));
      colourSum += colourWeight*edgeRead(a,q).yz;
      colourDensity += colourWeight;
      if (i!=0 || j!=0) {
        let y = edgeRead(auxInput,q).y;
        let diff = (y-tangent.y)/tangentScale;
        let weight = space/((1.+diff*diff)*(1.+diff*diff));
        ySum += weight*y;
        yDensity += weight;
        best = max(best,weight);
      }
    }
  }
  let centerWeight = min(B3[2]*B3[2],max(best,1e-12));
  let smoothY = (ySum+centerWeight*tangent.y)/(yDensity+centerWeight);
  return vec3f(tangent.y-tangent.x+.85*(smoothY-tangent.y),.65*(colourSum/colourDensity-v.yz));
}

// Bindings 1 and 2 carry linear and normalized colour guides here. The
// original guided RGB and the half/quarter delta and guide maps are read in
// the final pass; the extra terms are reduced from the ungated pixel.
@group(0) @binding(8) var guidedRgb: texture_2d<f32>;
@group(0) @binding(9) var halfDelta: texture_2d<f32>;
@group(0) @binding(10) var quarterDelta: texture_2d<f32>;
fn boundedColourScale(rgb: vec3f, delta: vec3f) -> f32 {
  var scale = 1.;
  for (var i=0;i<3;i++) {
    if (rgb[i]>=0. && delta[i]<0.) {
      scale = min(scale,.999999*(rgb[i]/-delta[i]));
    }
  }
  return scale;
}
@compute @workgroup_size(8,8)
fn applyCoarse(@builtin(global_invocation_id) id: vec3u) {
  let out = vec2i(id.xy);
  if (!valid(out)) { return; }
  let p = out+cfg.crop.xy;
  let v = textureLoad(guidedRgb,p,0);
  let g = textureLoad(b,p,0).xyz;
  let delta = lift(halfDelta,c,p,g,2)+lift(quarterDelta,d,p,g,4);
  let features = textureLoad(a,p,0).xyz;
  let lumaDelta = (textureLoad(auxInput,p,0).x-features.x)/cfg.luma.w;
  let correction = colour(vec3f(0.),delta.xy);
  let clean = v.rgb+boundedColourScale(v.rgb,correction)*correction+lumaDelta;
  textureStore(dst,out,vec4f(clean,v.w));
  let adjustment = extraSmoothing(p,features);
  let extraColour = adjustment.yz+delta.zw;
  let bound = boundedColourScale(clean,colour(vec3f(0.),extraColour));
  textureStore(auxDst,out,vec4f(adjustment.x/cfg.luma.w,bound*extraColour,0.));
}
