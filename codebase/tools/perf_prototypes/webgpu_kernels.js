// Standalone workload kernels. No imports from the shipping renderer.
const common = `
const Y = vec3f(.2722287, .6740818, .0536895);
const C1 = vec3f(.70710678, 0, -.70710678);
const C2 = vec3f(.40824829, -.81649658, .40824829);
fn opp(rgb: vec3f) -> vec3f { return vec3f(dot(rgb,Y),dot(rgb,C1),dot(rgb,C2)); }
fn rgbDelta(v: vec3f) -> vec3f {
  let c = v.y*C1+v.z*C2;
  return vec3f(v.x-dot(c,Y))+c;
}
fn bounds(p: vec2i, n: vec2i) -> vec2i { return clamp(p,vec2i(0),n-1); }
fn idx(p:vec2i,n:vec2i)->u32 { let q=bounds(p,n); return u32(q.y*n.x+q.x); }
fn unpack(v:vec2u)->vec4f { return vec4f(unpack2x16float(v.x),unpack2x16float(v.y)); }
fn pack(v:vec3f)->vec2u { return vec2u(pack2x16float(v.xy),pack2x16float(vec2f(v.z,1))); }
fn safeStep(a:vec3f,d:vec3f,protect:vec3<bool>)->vec3f {
  let lim=select(vec3f(1e20),a/max(-d,vec3f(1e-30)),protect & (d<vec3f(0)));
  return a+d*min(1.,.999999*min(lim.x,min(lim.y,lim.z)));
}
fn toLab(rgb:vec3f)->vec3f {
  let lms=vec3f(dot(rgb,vec3f(.41222147,.53633254,.05144599)),
    dot(rgb,vec3f(.2119035,.68069955,.10739696)),dot(rgb,vec3f(.08830246,.28171884,.6299787)));
  let s=sign(lms)*pow(max(abs(lms),vec3f(1e-20)),vec3f(1./3.));
  return vec3f(dot(s,vec3f(.21045426,.79361779,-.00407205)),
    dot(s,vec3f(1.9779985,-2.4285922,.45059371)),dot(s,vec3f(.02590404,.78277177,-.80867577)));
}
fn fromLab(v:vec3f)->vec3f {
  let t=vec3f(dot(v,vec3f(1,.39633778,.21580376)),dot(v,vec3f(1,-.10556135,-.06385417)),
    dot(v,vec3f(1,-.08948418,-1.29148555)));
  let s=t*t*t;
  return vec3f(dot(s,vec3f(4.0767417,-3.3077116,.23096993)),
    dot(s,vec3f(-1.268438,2.6097574,-.3413194)),dot(s,vec3f(-.00419609,-.70341861,1.7076147)));
}
fn toSrgb(v:vec3f)->vec3f {
  return vec3f(dot(v,vec3f(1.70505,-.62179,-.08326)),dot(v,vec3f(-.13026,1.14080,-.01055)),
    dot(v,vec3f(-.024,-.12897,1.15297)));
}
fn toAP1(v:vec3f)->vec3f {
  return vec3f(dot(v,vec3f(.6131,.3395,.0474)),dot(v,vec3f(.0702,.9164,.0134)),
    dot(v,vec3f(.0206,.1096,.8698)));
}
const B3 = array<f32,5>(.0625,.25,.375,.25,.0625);
fn noise(y:f32)->f32 { return sqrt(max(y,0.)*.00024+.00000015); }
fn relative(o:vec3f)->vec2f { return o.yz/(max(o.x,0.)+2*noise(o.x)+1e-7); }
`;

const seed = `
@group(0) @binding(0) var<storage,read> fixture:array<vec2u>;
@group(0) @binding(1) var<storage,read_write> dst:array<vec2u>;
struct Params { dims:vec2i, offset:vec2i, frame:vec2i, core:vec2i }
@group(0) @binding(2) var<uniform> params:Params;
fn mirror(i:i32)->i32 { let a=i%1024; return min(a,1023-a); }
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let p=vec2i(id.xy); if any(p>=params.dims){return;}
  let q=bounds(p+params.offset,params.frame);
  dst[idx(p,params.dims)] = fixture[u32(512*mirror(q.y)+mirror(q.x))];
}`;

const grainFine = `
var<workgroup> inputTile:array<vec3f,400>;
var<workgroup> firstX:array<vec3f,320>;
var<workgroup> first:array<vec3f,256>;
@compute @workgroup_size(8,8)
fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32,
        @builtin(local_invocation_id) lid:vec3u,@builtin(global_invocation_id) gid:vec3u) {
  let origin=vec2i(group.xy*8)-6;
  for(var i=lane;i<400;i+=64){ inputTile[i]=opp(unpack(src[idx(origin+vec2i(i32(i%20),i32(i/20)),n0)]).xyz); }
  workgroupBarrier();
  for(var i=lane;i<320;i+=64){
    var v=vec3f(0); let q=(i/16)*20+i%16;
    for(var j=0u;j<5;j++){v+=B3[j]*inputTile[q+j];}
    firstX[i]=v;
  }
  workgroupBarrier();
  for(var i=lane;i<256;i+=64){
    var v=vec3f(0);for(var j=0u;j<5;j++){v+=B3[j]*firstX[i+j*16];} first[i]=v;
  }
  workgroupBarrier();
  for(var i=lane;i<128;i+=64){
    var v=vec3f(0); let q=(i/8)*16+i%8;
    for(var j=0u;j<5;j++){v+=B3[j]*first[q+2*j];} firstX[i]=v;
  }
  workgroupBarrier();
  let p=vec2i(gid.xy); if any(p>=n0){return;}
  let a=inputTile[(lid.y+6)*20+lid.x+6];
  let b=first[(lid.y+4)*16+lid.x+4];
  var c=vec3f(0);for(var j=0u;j<5;j++){c+=B3[j]*firstX[lane+16*j];}
  let v=noise(c.x);
  let d=a-b; let e=b-c;
  let loss0=min(vec3f(.66,.93,.93),vec3f(.43,1.25,1.25)*v/(abs(d)+v));
  let loss1=min(vec3f(.55,.90,.90),vec3f(.27,.83,.83)*v/(abs(e)+v));
  smooth0[idx(p,n0)]=vec4f(c,a.x);
  delta0[idx(p,n0)]=vec4f(-d*loss0-e*loss1,0);
}`;

const grainPool = (isQuarter) => `
fn body(p:vec2i) {
  var b=vec3f(0);var y=0.;var c=vec2f(0);var peak=-1e20;
  for(var j=0;j<2;j++){for(var i=0;i<2;i++){
    let q=p*2+vec2i(i,j);
    ${isQuarter ? `
      let g=guide0[idx(q,n0)];
      b+=bands[idx(q,n0)].xyz;y+=g.x;c+=g.yz;peak=max(peak,g.w);
    ` : `
      let o=opp(unpack(src[idx(q,n0)]).xyz);
      let g=smooth0[idx(q,n0)];
      b+=g.xyz;y+=o.x;c+=relative(o);peak=max(peak,g.w);
    `}
  }}
  dst[idx(p,nOut)]=vec4f(b*.25,0);
  guide[idx(p,nOut)]=vec4f(y*.25,c*.25,peak);
}`;

const grainCoarse = (axis, step, work) => `
fn body(p:vec2i) {
  var low=vec4f(0);var peak=-1e20;
  for(var j=-2;j<=2;j++){
    let q=p+${axis}*j*${step};
    low+=B3[u32(j+2)]*src[idx(q,n0)];
    ${work ? 'peak=max(peak,guide[idx(q,n0)].w);' : ''}
  }
  let i=idx(p,nOut);
  dst[i]=low;
  ${work ? `
    let g=guide[i]; let d=original[i].xyz-low.xyz; let s=noise(g.x);
    let clean=(1.-.97*smoothstep(.065,.125,peak));
    let loss=vec3f(.23,.82*clean,.82*clean)*s/(abs(d)+s);
    delta[i]=vec4f(-d*loss${work === 'add' ? '+prev[i].xyz' : ''},0);
  ` : ''}
}`;

// Opposed samples distinguish a local blotch from a continued colour edge.
const grainColour = (reach) => `
fn body(p:vec2i){
  let i=idx(p,nOut);let g=guide[i];let center=g.yz;
  let axes=array<vec2i,4>(vec2i(${reach},0),vec2i(0,${reach}),vec2i(5,5),vec2i(5,-5));
  var surround=vec2f(0);var near=1e20;var lo=vec2f(1e20);var hi=vec2f(-1e20);
  for(var j=0u;j<4;j++){
    let a=guide[idx(p+axes[j],n0)].yz;let b=guide[idx(p-axes[j],n0)].yz;
    let pair=.5*(a+b);surround+=pair;lo=min(lo,pair);hi=max(hi,pair);
    near=min(near,min(length(center-a),length(center-b)));
  }
  let d=center-.5*(surround-lo-hi);let signal=length(d);
  let local=max(.006,noise(g.x)/(max(g.x,0.)+3.*noise(g.x))*.3);
  let protectedEdge=mix(1.,smoothstep(.1,.65,near/max(signal,1e-7)),smoothstep(5.,12.,signal/local));
  let protectLight=1.-.97*smoothstep(.065,.125,g.w);
  let strength=smoothstep(1.5,5.,signal/local)*protectedEdge*protectLight;
  let light=max(g.x,0.)+2.*noise(g.x);
  let v=src[i];dst[i]=vec4f(v.x,v.yz-d*strength*light,0);
}`;

function grainLift() { return `
fn lift2(p:vec2i,o:vec3f,c:vec2f,scale:f32)->vec3f {
  let f=(vec2f(p)+.5)/scale-.5;
  let lo=vec2i(floor(f));let t=fract(f);
  var sum=vec3f(0);var denom=0.;var luma=0.;
  for(var y=0;y<2;y++){for(var x=0;x<2;x++){
    let q=lo+vec2i(x,y);
    var g:vec4f;var d:vec3f;
    if(scale==2.) { let i=idx(q,n1);g=gHalf[i];d=dHalf[i].xyz; }
    else { let i=idx(q,n2);g=gQuarter[i];d=dQuarter[i].xyz; }
    let w=mix(1.-t.x,t.x,f32(x))*mix(1.-t.y,t.y,f32(y));
    let dy=(o.x-g.x)/(.005+.16*max(g.x,0.));
    let dc=(c-g.yz)/(.13+2.*noise(g.x));
    let v=w/((1.+dy*dy)*(1.+dot(dc,dc)));
    sum+=d*v;denom+=v;luma+=w*d.x;
  }}
  return vec3f(luma,sum.yz/max(denom,1e-15));
}
fn body(p:vec2i){
  if any(p>=params.core){return;}
  let q=p+params.offset;
  let rgb=unpack(src[idx(q,n0)]).xyz; let o=opp(rgb);let c=relative(o);
  let d=delta0[idx(q,n0)].xyz+lift2(q,o,c,2.)+lift2(q,o,c,4.);
  let protect=rgb>=vec3f(0);let base=safeStep(rgb,vec3f(d.x),protect);
  dst[idx(p,nOut)]=pack(safeStep(base,rgbDelta(vec3f(0,d.yz)),protect));
}`; }

// Compute native log lightness once while making the frame-aligned 4×4
// chroma plane. Qualification lives on the shipping chroma grid.
const hslPool = `
fn body(p:vec2i){
  var ab=vec2f(0);
  for(var y=0;y<4;y++){for(var x=0;x<4;x++){
    let q=p*4+vec2i(x,y);
    let lab=toLab(toSrgb(unpack(src[idx(q,n0)]).xyz));
    let l=max(abs(lab.x),1e-6);
    light[idx(q,n0)]=log2(max(l,1e-4));
    ab+=lab.yz/l;
  }}
  dst[idx(p,nOut)]=vec4f(ab/16.,0,0);
}`;

const hslQualify = `
fn body(p:vec2i){
  let ab=src[idx(p,n0)].xy;
  let angle=atan2(ab.y,ab.x)-.610865238;
  let weight=(1.-smoothstep(.523598776,.872664626,abs(atan2(sin(angle),cos(angle)))))*smoothstep(.02,.06,length(ab));
  dst[idx(p,nOut)]=vec4f(ab,weight,0.);
}`;

const bilinear = `
fn sample4(p:vec2i,scale:f32,n:vec2i)->vec4f {
  let f=(vec2f(p)+.5)/scale-.5; let q=vec2i(floor(f)); let t=fract(f);
  return mix(mix(src[idx(q,n)],src[idx(q+vec2i(1,0),n)],t.x),
             mix(src[idx(q+vec2i(0,1),n)],src[idx(q+1,n)],t.x),t.y);
}`;

const hslMoments = bilinear+`
fn body(p:vec2i){
  var m=vec4f(0.);
  for(var y=0;y<2;y++){for(var x=0;x<2;x++){
    let q=p*2+vec2i(x,y);
    let i=light[idx(q,n1)]; let w=sample4(q,4.,n0).z;
    m+=vec4f(i,w,i*i,i*w);
  }}
  dst[idx(p,nOut)]=m*.25;
}`;
const hslBox = (axis, mode) => `
const boxWeights=array<f32,5>(${mode==="coeff" ? "1./11.,4./11.,1./11.,4./11.,1./11." :
  "4./29.,8./29.,5./29.,8./29.,4./29."});
fn reflect(p:vec2i,n:vec2i)->vec2i {let q=select(p,-p-1,p<vec2i(0)); return min(q,2*n-1-q);}
fn body(p:vec2i){
  var s=${mode==="coeff" ? "vec2f" : "vec4f"}(0);
  for(var j=-2;j<=2;j++){s+=boxWeights[u32(j+2)]*src[idx(reflect(p+j*${axis},n0),n0)];}
  ${mode==="fit" ? "let a=(s.w-s.x*s.y)/(max(0.,s.z-s.x*s.x)+.023); dst[idx(p,nOut)]=vec2f(a,s.y-a*s.x);" : "dst[idx(p,nOut)]=s;"}
}`;

const hslEval = `
fn refined(p:vec2i,n:vec2i,g:f32)->f32 {
  let f=(vec2f(p)+.5)*.5-.5;let q=vec2i(floor(f));let t=fract(f);
  let ab=mix(mix(coeff[idx(q,n)],coeff[idx(q+vec2i(1,0),n)],t.x),
             mix(coeff[idx(q+vec2i(0,1),n)],coeff[idx(q+1,n)],t.x),t.y);
  return clamp(ab.x*g+ab.y,0.,1.);
}`;
const hslRefine = hslEval+`
fn body(p:vec2i) {dst[idx(p,nOut)]=refined(p,n1,light[idx(p,n0)]);}
`;
const hslShift = (axis) => `
fn body(p:vec2i) {
  var w=0.;
  for(var j=-4;j<=4;j++){w=max(w,src[idx(p+j*${axis},n0)]);}
  dst[idx(p,nOut)]=w;
}`;
const hslGate = (scale) => `
fn chroma(p:vec2i)->vec2f {
  let f=(vec2f(p)+.5)*.25-.5;let q=vec2i(floor(f));let t=fract(f);
  return mix(mix(chrom[idx(q,n1)].xy,chrom[idx(q+vec2i(1,0),n1)].xy,t.x),
             mix(chrom[idx(q+vec2i(0,1),n1)].xy,chrom[idx(q+1,n1)].xy,t.x),t.y);
}
fn body(p:vec2i){
  var s=0.;
  for(var y=0;y<${scale};y++){for(var x=0;x<${scale};x++){
    let q=bounds(p*${scale}+vec2i(x,y),n0);
    s+=min(src[idx(q,n0)],smoothstep(.02,.06,length(chroma(q))));
  }}
  dst[idx(p,nOut)]=s/f32(${scale*scale});
}`;

const blur = (axis, sigma, radius, scalar=false) => {
  const weights = Array.from({length:2*radius+1}, (_,j)=>Math.exp(-.5*((j-radius)/sigma)**2));
  const sum = weights.reduce((a,b)=>a+b);
  return `const W=array<f32,${weights.length}>(${weights.map(n=>(n/sum).toFixed(10)).join(",")});
fn body(p:vec2i){var v=${scalar ? "0." : "vec4f(0)"};
  for(var j=-${radius};j<=${radius};j++){
    let q=p+${axis}*j;
    let r=select(q,-q-1,q<vec2i(0));
    v+=W[u32(j+${radius})]*src[idx(min(r,2*n0-1-r),n0)];
  }
  dst[idx(p,nOut)]=v;
}`;
};
const hslApply = (scale) => (scale ? `
fn coverage(p:vec2i,g:f32)->f32 {
  let f=(vec2f(p)+.5)/${scale}.0-.5;let q=vec2i(floor(f));let t=fract(f);
  return mix(mix(mask[idx(q,n1)],mask[idx(q+vec2i(1,0),n1)],t.x),
             mix(mask[idx(q+vec2i(0,1),n1)],mask[idx(q+1,n1)],t.x),t.y);
}` : hslEval+`
fn coverage(p:vec2i,g:f32)->f32 {return refined(p,n1,g);}
`) + `
fn body(p:vec2i){
  let v=unpack(src[idx(p,n0)]).xyz;let lab=toLab(toSrgb(v));let g=log2(max(abs(lab.x),.0001));
  // One active window, +55 hue, +50 saturation, +0.6 EV.
  let a=lab.yz;let outLab=vec3f(lab.x*1.148698,vec2f(.573576*a.x-.819152*a.y,.819152*a.x+.573576*a.y)*1.723047);
  dst[idx(p,nOut)]=pack(mix(v,toAP1(fromLab(outLab)),coverage(p,g)));
}`;

const detailLog = `
fn body(p:vec2i){dst[idx(p,nOut)]=log2(max(.0001,dot(unpack(src[idx(p,n0)]).xyz,Y)));}
`;

const poolScalar = (scale) => `
fn body(p:vec2i) { var a=0.;
  for(var y=0;y<${scale};y++){for(var x=0;x<${scale};x++){a+=src[idx(p*${scale}+vec2i(x,y),n0)];}}
  dst[idx(p,nOut)]=a/f32(${scale*scale});
}`;

// Shipping's three radius-one boxes on each axis at default sigma .8.
// Fuse the 7 taps in the interior and clamp between boxes at the boundary.
const sharpenBox = (axis) => `
const k=array<f32,7>(1./27.,3./27.,6./27.,7./27.,6./27.,3./27.,1./27.);
fn body(p:vec2i){
  var s=0.;
  if all(p>=3*${axis}) && all(p+3*${axis}<n0) {
    for(var j=-3;j<=3;j++){s+=k[u32(j+3)]*src[idx(p+j*${axis},n0)];}
  } else {
    for(var a=-1;a<=1;a++){for(var b=-1;b<=1;b++){for(var c=-1;c<=1;c++){
      let q=bounds(bounds(p+a*${axis},n0)+b*${axis},n0)+c*${axis};
      s+=src[idx(q,n0)]/27.;
    }}}
  }
  dst[idx(p,nOut)]=s;
}`;

const detailApply = `
fn logL(p:vec2i)->f32 {return logy[idx(p,n0)];}
fn bspline(i:i32,t:f32)->f32{
  let a=abs(t-f32(i));if a<1. {return (4.-6.*a*a+3.*a*a*a)/6.;}
  return pow(max(2.-a,0.),3.)/6.;
}
fn coarseAt(p:vec2i)->f32{
  let f=(vec2f(bounds(p,n0))+.5)*.25-.5;let q=vec2i(floor(f));let t=fract(f);
  return mix(mix(coarse[idx(q,n2)],coarse[idx(q+vec2i(1,0),n2)],t.x),
             mix(coarse[idx(q+vec2i(0,1),n2)],coarse[idx(q+1,n2)],t.x),t.y);
}
fn body(p:vec2i){
  let rgb=unpack(src[idx(p,n0)]).xyz;let l=logL(p);
  let f=(vec2f(p)+.5)*.5-.5;let q=vec2i(floor(f));let t=fract(f);
  let fineV=mix(mix(fine[idx(q,n1)],fine[idx(q+vec2i(1,0),n1)],t.x),
                mix(fine[idx(q+vec2i(0,1),n1)],fine[idx(q+1,n1)],t.x),t.y);
  let coarseV=coarseAt(p);
  var g=abs(l-coarseV);
  for(var a=-1;a<=1;a+=2){
    g=max(g,abs(coarseV-coarseAt(p+vec2i(23*a,0))));
    g=max(g,abs(coarseV-coarseAt(p+vec2i(0,23*a))));
  }
  let texture=.5*(fineV-coarseV)*exp(-pow(g/.2,2.));
  let ct=(vec2f(p+params.offset)+.5)/32.-.5;let ct0=vec2i(floor(ct));let at=fract(ct);
  var cl=0.;
  for(var y=-1;y<=2;y++){for(var x=-1;x<=2;x++){
    cl+=bspline(x,at.x)*bspline(y,at.y)*clarity[idx(ct0+vec2i(x,y),n3)];
  }}
  let b=l-cl;
  let adjusted=l+texture+.4*b*exp(-pow(abs(b)/.75,2.));
  var lMin=l;var lMax=l;
  for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
    let v=logL(p+vec2i(x,y));lMin=min(lMin,v);lMax=max(lMax,v);
  }}
  let d=l-sharp[idx(p,n0)]; let allowance=min(.12*(lMax-lMin),.25);
  let sharpen=clamp(adjusted+.8*d*smoothstep(.005,.045,abs(d)),min(lMin-allowance,adjusted),max(lMax+allowance,adjusted));
  let delta=clamp(sharpen-l,-16.,16.);
  dst[idx(p,nOut)]=pack(rgb*select(1.,exp2(delta),abs(delta)>1e-7));
}`;
const base = `
fn body(p:vec2i){
  let rgb=unpack(src[idx(p,n0)]).xyz;
  let white=rgb*vec3f(1.13,1.02,.96);
  let y=dot(white,Y);let gained=(white-y)*1.08+y;
  let exposed=gained*exp2(.45);
  let peak=max(exposed.x,max(exposed.y,exposed.z));
  let high=max(peak-.7,0.);
  dst[idx(p,nOut)]=pack(exposed*((.7+high/(1.+high))/max(peak,.7)));
}`;

const present = `
@group(0) @binding(0) var<storage,read> pixels:array<vec2u>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
  return vec4f(array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3))[i],0,1);
}
@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f {
  let v=toSrgb(unpack(pixels[u32(p.y)*WIDTH+u32(p.x)]).xyz);
  let c=max(v,vec3f(0));
  return vec4f(select(c*12.92,1.055*pow(c,vec3f(1./2.4))-.055,c>vec3f(.0031308)),1);
}`;

module.exports={common,seed,grainFine,grainPool,grainCoarse,grainLift,grainColour,hslPool,hslQualify,
  hslMoments,hslBox,hslRefine,hslShift,hslGate,hslApply,blur,detailLog,poolScalar,sharpenBox,detailApply,base,present};
