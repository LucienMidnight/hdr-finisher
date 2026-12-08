struct Scene {
  luma: vec4f,
  opponent0: vec4f,
  opponent1: vec4f,
  varianceLuma: vec4f,
  noise: vec4f, // a, b, c, band sigma
  misc: vec4f,  // read sigma Y
  crop: vec4i,  // local origin and core dimensions
  coarseSigma: array<vec4f,3>, // bands 2–4, two opponent components
}
@group(0) @binding(0) var<uniform> cfg: Scene;
@group(0) @binding(1) var a: texture_2d<f32>;
@group(0) @binding(2) var b: texture_2d<f32>;
@group(0) @binding(3) var c: texture_2d<f32>;
@group(0) @binding(4) var d: texture_2d<f32>;
@group(0) @binding(5) var dst: texture_storage_2d<rgba32float, write>;
@group(0) @binding(7) var auxDst: texture_storage_2d<rgba32float, write>;
@group(0) @binding(11) var auxInput: texture_2d<f32>;
override axis = 0;
override kernel = 0;
override floorColour = 0.;

fn valid(p: vec2i) -> bool { return all(p < vec2i(textureDimensions(dst))); }
fn reflect(p: vec2i, extent: vec2i) -> vec2i {
  let q = abs(p); return min(q,2*(extent-1)-q);
}
fn read(t: texture_2d<f32>, p: vec2i) -> vec4f {
  return textureLoad(t,reflect(p,vec2i(textureDimensions(t))),0);
}
fn lum(v: vec3f) -> f32 { return dot(v,cfg.luma.xyz); }
fn chroma(v: vec3f) -> vec2f { return vec2f(dot(v,cfg.opponent0.xyz),dot(v,cfg.opponent1.xyz)); }
fn colour(v: vec3f, delta: vec2f) -> vec3f {
  let r = delta.x*cfg.opponent0.xyz+delta.y*cfg.opponent1.xyz;
  return v+r-lum(r)/cfg.luma.w;
}

@compute @workgroup_size(8,8)
fn fields(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let rgb = textureLoad(a,p,0).xyz;
  let original = textureLoad(b,p,0).xyz;
  textureStore(dst,p,vec4f(lum(original-rgb),dot(rgb,cfg.varianceLuma.xyz),lum(rgb),0));
}

fn fieldWeights(i: i32) -> vec3f {
  var w = vec3f(0,0,K3[i+12]);
  if (abs(i)<=3) { w.x = K075[i+3]; }
  if (abs(i)<=6) { w.y = B3x2[i+6]; }
  return w;
}
@compute @workgroup_size(8,8)
fn fieldsBlur(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let step = select(vec2i(1,0),vec2i(0,1),axis==1);
  var sum = vec3f(0.);
  if (axis==0) {
    for (var i = -12; i <= 12; i++) { sum = fma(read(a,p+step*i).xyz,fieldWeights(i),sum); }
  } else {
    sum = read(a,p).xyz*fieldWeights(0);
    for (var i = 1; i <= 12; i++) {
      sum = fma(read(a,p-step*i).xyz+read(a,p+step*i).xyz,fieldWeights(i),sum);
    }
  }
  textureStore(dst,p,vec4f(sum,0));
}
@compute @workgroup_size(8,8)
fn mixGrain(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let rgb = textureLoad(a,p,0).xyz;
  let tone = textureLoad(c,p,0).xyz;
  let v = max(tone.y,0.);
  let sigma = sqrt(max(cfg.noise.z*v*v+cfg.noise.x*v+cfg.noise.y,1e-20))*cfg.noise.w;
  let delta = 0.15*(textureLoad(b,p,0).x-tone.x);
  textureStore(dst,p,vec4f(rgb+delta,sigma));
}

@compute @workgroup_size(8,8)
fn features(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let v = textureLoad(a,p,0).rgb;
  textureStore(dst,p,vec4f(lum(v),chroma(v),0));
}

fn radius() -> i32 {
  switch kernel {
    case 0: { return 5; } // edge feature 1.25
    case 1: { return 6; } // tensor 1.4
    case 2: { return 4; } // shoulders .85
    case 3: { return 2; } // speck Y .55
    case 4: { return 7; } // edge Y 1.6
    default: { return 3; } // guided Y .7
  }
}
fn weight(i: i32) -> f32 {
  switch kernel {
    case 0: { return K125[i+5]; }
    case 1: { return K14[i+6]; }
    case 2: { return K085[i+4]; }
    case 3: { return K055[i+2]; }
    case 4: { return K16[i+7]; }
    default: { return K07[i+3]; }
  }
}
@compute @workgroup_size(8,8)
fn gaussian(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let step = select(vec2i(1,0),vec2i(0,1),axis==1);
  var sum = vec4f(0.);
  if (axis==0) {
    for (var i = -radius(); i <= radius(); i++) { sum = fma(read(a,p+step*i),vec4f(weight(i)),sum); }
  } else {
    sum = read(a,p)*weight(0);
    for (var i = 1; i <= radius(); i++) {
      sum = fma(read(a,p-step*i)+read(a,p+step*i),vec4f(weight(i)),sum);
    }
  }
  textureStore(dst,p,sum);
}

fn sobel(t: texture_2d<f32>, p: vec2i, step: vec2i) -> vec3f {
  let side = step.yx;
  let one = p+step; let two = p-step;
  let hi = read(t,one-side).xyz+2.*read(t,one).xyz+read(t,one+side).xyz;
  let lo = read(t,two-side).xyz+2.*read(t,two).xyz+read(t,two+side).xyz;
  return (hi-lo)*0.125;
}
@compute @workgroup_size(8,8)
fn tensors(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let dx = sobel(a,p,vec2i(1,0))*vec3f(1.5,1.,1.);
  let dy = sobel(a,p,vec2i(0,1))*vec3f(1.5,1.,1.);
  textureStore(dst,p,vec4f(dot(dx,dx),dot(dx,dy),dot(dy,dy),0));
}
fn shoulder(p: vec2i, offset: vec2f) -> vec2f {
  // OpenCV remap uses bilinear weights quantized to 1/32 pixel.
  let q = round((vec2f(p)+offset)*32.)/32.;
  let base = vec2i(floor(q)); let f = fract(q);
  let lo = mix(read(d,base).yz,read(d,base+vec2i(1,0)).yz,f.x);
  let hi = mix(read(d,base+vec2i(0,1)).yz,read(d,base+vec2i(1,1)).yz,f.x);
  return mix(lo,hi,f.y);
}

fn sampleLuma(p: vec2i, offset: vec2f) -> f32 {
  let q = round((vec2f(p)+offset)*32.)/32.;
  let base = vec2i(floor(q));
  let f = fract(q);
  let lo = mix(read(b,base).x,read(b,base+vec2i(1,0)).x,f.x);
  let hi = mix(read(b,base+vec2i(0,1)).x,read(b,base+vec2i(1,1)).x,f.x);
  return mix(lo,hi,f.y);
}

fn tangentLuma(p: vec2i, tangent: vec2f, amount: f32, sigma: f32, rangeScale: f32) -> f32 {
  let y = textureLoad(b,p,0).x;
  if (amount==0.) { return y; }
  let t0 = sampleLuma(p,-2.2*tangent);
  let t1 = sampleLuma(p,-1.1*tangent);
  let t2 = sampleLuma(p,1.1*tangent);
  let t3 = sampleLuma(p,2.2*tangent);
  let low = max(min(t0,t1),min(t2,t3));
  let high = min(max(t0,t1),max(t2,t3));
  let median = max(min(low,high),min(max(low,high),y));
  let scale = max(rangeScale*sigma,.025*abs(y)+1e-5);
  let taps = vec4f(t0,t1,t2,t3);
  let diff = (taps-median)/scale;
  let weights = exp(-.5*(diff*diff+vec4f(4.,1.,1.,4.)*(1./1.3)*(1./1.3)));
  let centerDiff = (y-median)/scale;
  let centerWeight = exp(-.5*centerDiff*centerDiff);
  let estimate = (dot(weights,taps)+centerWeight*y)/(dot(weights,vec4f(1.))+centerWeight);
  return y+amount*(estimate-y);
}

@compute @workgroup_size(8,8)
fn repairFringe(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let v = textureLoad(a,p,0);
  let uv = textureLoad(b,p,0).yz;
  let g = textureLoad(c,p,0).xyz;
  let strength = length(vec2f(g.x-g.z,2.*g.y));
  let coherence = strength/max(g.x+g.z,1e-20);
  let slope = sqrt(0.5*(g.x+g.z+strength))/v.w;
  let amount = smoothstep(0.16,0.40,slope)*smoothstep(0.45,0.75,coherence);
  let theta = 0.5*atan2(2.*g.y,g.x-g.z);
  let normal = vec2f(cos(theta),sin(theta));
  let delta = 7.*normal;
  let left = shoulder(p,-delta); let right = shoulder(p,delta);
  let chord = right-left;
  let t = clamp(dot(uv-left,chord)/max(dot(chord,chord),1e-20),0.,1.);
  let correction = left+t*chord-uv;
  let excess = max(1.-0.08*v.w/max(length(correction),1e-12),0.);
  textureStore(dst,p,vec4f(colour(v.rgb,(uv+amount*(uv+excess*correction-uv))-uv),v.w));
  let tangent = vec2f(-normal.y,normal.x);
  let edgeWeight = smoothstep(.12,.32,slope)*smoothstep(.30,.65,coherence)
    *(1.-.95*smoothstep(.55,.90,slope));
  let y = tangentLuma(p,tangent,.65*edgeWeight,v.w,1.8);
  textureStore(auxDst,p,vec4f(y,tangent,edgeWeight));
}

@compute @workgroup_size(8,8)
fn tangentEndpoint(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let v = textureLoad(b,p,0);
  let sigma = textureLoad(a,p,0).w;
  let endpoint = tangentLuma(p,v.yz,.70*v.w,sigma,1.8);
  textureStore(dst,p,vec4f(v.x,endpoint,0.,0.));
}

const DIR = array<vec2i,8>(vec2i(2,0),vec2i(2,2),vec2i(0,2),vec2i(-2,2),
                            vec2i(-2,0),vec2i(-2,-2),vec2i(0,-2),vec2i(2,-2));
@compute @workgroup_size(8,8)
fn speckEvidence(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let original = textureLoad(b,p,0).yz;
  let sigma = textureLoad(a,p,0).w;
  let y = textureLoad(c,p,0).x;
  var samples: array<vec3f,ANNULUS_N>;
  for (var i=0; i<ANNULUS_N; i++) {
    let q = p+ANNULUS[i];
    samples[i] = vec3f(read(b,q).yz,read(c,q).x);
  }
  let mid = middle(&samples);
  for (var i=0; i<ANNULUS_N; i++) {
    let q = p+ANNULUS[i];
    samples[i] = vec3f(length(read(b,q).yz-mid.xy),abs(read(c,q).x-mid.z),0.);
  }
  let scatter = middle(&samples);
  let noise = max(0.05*sigma,1.4826*scatter.x);
  let difference = original-mid.xy;
  let departure = length(difference);
  let z = departure/noise;
  let point = abs(y-mid.z)>max(max(0.85*sigma,2.5*scatter.y),0.35*departure);
  let edge = length(vec2f(sobel(d,p,vec2i(1,0)).x,sobel(d,p,vec2i(0,1)).x))>max(0.32*sigma,0.70*scatter.y);
  var support = 3.402823e38;
  for (var i=0; i<8; i++) {
    let near = length(read(b,p+DIR[i]).yz-original);
    let far = length(read(b,p+2*DIR[i]).yz-original);
    support = min(support,max(near,far));
    if (i<4) { support = min(support,max(near,length(read(b,p-DIR[i]).yz-original))); }
  }
  let score = select(z,0.,point || edge || support<=2.*noise);
  textureStore(dst,p,vec4f(score,select(z,0.,point),difference/max(departure,1e-12)));
}
@compute @workgroup_size(8,8)
fn repairSpecks(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let v = textureLoad(a,p,0);
  let ev = textureLoad(b,p,0);
  var blend = smoothstep(4.5,6.,ev.x);
  if (ev.x<=4.5 && ev.y>2.5) {
    var count = 0.;
    var direction = vec2f(0.);
    for (var y=-1; y<=1; y++) {
      for (var x=-1; x<=1; x++) {
        let other = read(b,p+vec2i(x,y));
        if (other.x>4.5) { count += 1.; direction += other.zw; }
      }
    }
    if (count>=2. && dot(ev.zw,direction)>=0.70*count) { blend = smoothstep(2.5,4.5,ev.y); }
  }
  var out = v;
  if (blend>0.) {
    var samples: array<vec3f,ANNULUS_N>;
    for (var i=0; i<ANNULUS_N; i++) { samples[i] = vec3f(chroma(read(a,p+ANNULUS[i]).rgb),0.); }
    let uv = chroma(v.rgb);
    let median = middle(&samples).xy;
    out = vec4f(colour(v.rgb,(uv+blend*(median-uv))-uv),v.w);
  }
  textureStore(dst,p,out);
}

@compute @workgroup_size(8,8)
fn medianGuide(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let limit = vec2i(textureDimensions(a))-1;
  var uvs: array<vec2f,9>;
  for (var i=0; i<9; i++) {
    uvs[i] = textureLoad(a,clamp(p+vec2i(i%3-1,i/3-1),vec2i(0),limit),0).yz;
  }
  for (var i=1; i<9; i++) {
    for (var j=i; j>0; j--) {
      let lo=min(uvs[j-1],uvs[j]); uvs[j]=max(uvs[j-1],uvs[j]); uvs[j-1]=lo;
    }
  }
  textureStore(dst,p,vec4f(textureLoad(b,p,0).x,uvs[4],0));
}
@compute @workgroup_size(8,8)
fn guidedColour(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let v = textureLoad(a,p,0);
  let guide = textureLoad(b,p,0).xyz;
  let invSigma = 1./max(v.w*vec3f(3.5,4.,4.),vec3f(1e-10));
  var total = vec2f(0.);
  var weights = 0.;
  for (var y=-4; y<=4; y++) {
    for (var x=-4; x<=4; x++) {
      let q = p+vec2i(x,y);
      let diff = (read(b,q).xyz-guide)*invSigma;
      let w = exp(-0.5*(dot(diff,diff)+f32(x*x+y*y)/((4.*0.67)*(4.*0.67))));
      total += w*read(c,q).yz;
      weights += w;
    }
  }
  let colourGuide = textureLoad(d,p,0).z/cfg.misc.x;
  textureStore(dst,p,vec4f(colour(v.rgb,total/weights-textureLoad(c,p,0).yz),colourGuide));
}
@compute @workgroup_size(8,8)
fn shadowGate(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  if (!valid(p)) { return; }
  let v = textureLoad(a,p,0);
  let keep = floorColour+(1.-floorColour)*smoothstep(0.25,1.,v.w);
  let y = lum(v.rgb)/cfg.luma.w;
  let rgb = select(vec3f(y)+keep*(v.rgb-y),v.rgb,keep==1.);
  textureStore(dst,p,vec4f(rgb,1.));
}
