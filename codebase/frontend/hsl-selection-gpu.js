/* Shared Global HSL and Local hue coverage. The renderer writes one native
 * f32 guide and frame-cell chroma. All selection work before reconstruction is
 * on frame-aligned work grids. CPU reference: hdr_finisher/hsl_selection.py. */
(function () {
  const FIT = 2, LANE_RANGES = 32;
  const OUTPUT_FORMAT = "r32float";
  const smoothUnit = value => {
    const x = Math.max(0, Math.min(1, value));
    return x * x * (3 - 2 * x);
  };
  function geometry(scale = 1, { edge = 0, edge_feather = 0 } = {}) {
    const s = Math.min(1, Math.max(.05, Number(scale) || 1));
    const cell = Math.max(1, Math.round(4 * s)), sigma = 4 * s / cell;
    const taps = Math.max(1, Math.ceil(4 * sigma));
    const shift = Math.fround(edge * s / FIT), feather = edge_feather * s;
    const featherScale = feather > 0 ? (edge_feather > 24 ? 8 : 4) : 0;
    const variance = featherScale ? (featherScale ** 2 - 1) / 12 + featherScale ** 2 / 6 : 0;
    const featherSigma = featherScale ? Math.sqrt(Math.max(.25, (feather / 2) ** 2 - variance)) / featherScale : 0;
    const featherTaps = Math.ceil(4 * featherSigma);
    const featherMix = featherScale ? Math.min(1, (feather / 2) ** 2 / (variance + .25)) : 0;
    const shapeMix = smoothUnit(Math.abs(edge) * s + feather), detailGain = 1 - smoothUnit(feather / 4);

    // Trace the actual support over one repeat of the composed lattice, not
    // each band's padded extent. No alignment requirement on its origin.
    let reach = 0;
    for (let x = 0; x < cell * (featherScale || FIT); x++) {
      let lo = Math.floor((2 * x + 1 - FIT) / (2 * FIT)), hi = lo + 1;
      if (featherScale) {
        const fl = Math.floor((2 * x + 1 - featherScale) / (2 * featherScale));
        const ratio = featherScale / FIT;
        lo = Math.min(lo, (fl - featherTaps) * ratio);
        hi = Math.max(hi, (fl + 2 + featherTaps) * ratio - 1);
      }
      const radius = Math.ceil(Math.abs(shift)) + 4;
      const left = FIT * (lo - radius), right = FIT * (hi + radius + 1) - 1;
      const cl = Math.floor((2 * left + 1 - cell) / (2 * cell)) - taps;
      const cr = Math.floor((2 * right + 1 - cell) / (2 * cell)) + 1 + taps;
      reach = Math.max(reach, x - cell * cl, cell * (cr + 1) - 1 - x);
    }
    return { cell, sigma, taps, fitScale: FIT, shift, featherScale, featherSigma, featherTaps,
      featherMix, shapeMix, detailGain, reach };
  }

  function planCoverage(rect, source, { reach, alignment, cell, width, height, channels, limit, maxDimension }) {
    const bytes = rect.width * rect.height * channels * 4;
    if (!rect.width || !rect.height || bytes >= limit || Math.max(rect.width, rect.height) > maxDimension) return null;
    const pad = 2 * (reach + alignment - 1);
    const start = (x, lo) => Math.max(lo, Math.floor((x - reach) / alignment) * alignment);
    const end = (x, hi) => Math.min(hi, Math.ceil((x + reach) / alignment) * alignment);
    const right = rect.x + rect.width, bottom = rect.y + rect.height;
    const capacityFor = (w, h) => HslSelectionGpu.capacity(w, h, channels, cell);
    const budget = limit - bytes;
    let best = null;
    for (let w = Math.min(width, source.width); w > pad || w === source.width; w -= 32) {
      let h = Math.min(height, source.height, rect.height + pad);
      if (HslSelectionGpu.capacityBytes(capacityFor(w, h)) > budget) {
        let lo = 0, hi = h;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (HslSelectionGpu.capacityBytes(capacityFor(w, mid)) <= budget) lo = mid;
          else hi = mid - 1;
        }
        h = lo;
      }
      if (!h || (h < source.height && h <= pad)) continue;
      const cols = w >= source.width ? 1 : Math.ceil(rect.width / (w - pad));
      const rows = h >= source.height ? 1 : Math.ceil(rect.height / (h - pad));
      if (cols * rows > 128) continue;
      const stepX = Math.ceil(rect.width / cols), stepY = Math.ceil(rect.height / rows);
      const bands = [];
      let inputPixels = 0, maxW = 0, maxH = 0;
      for (let y = rect.y; y < bottom; y += stepY) for (let x = rect.x; x < right; x += stepX) {
        const core = { x, y, width: Math.min(stepX, right - x), height: Math.min(stepY, bottom - y) };
        const x0 = start(x, source.x), y0 = start(y, source.y);
        const read = { x: x0, y: y0, width: end(x + core.width, source.x + source.width) - x0,
          height: end(y + core.height, source.y + source.height) - y0 };
        maxW = Math.max(maxW, read.width); maxH = Math.max(maxH, read.height);
        inputPixels += read.width * read.height;
        bands.push({ core, read });
      }
      const capacity = capacityFor(maxW, maxH);
      if (HslSelectionGpu.capacityBytes(capacity) > budget || maxW > width || maxH > height) continue;
      if (!best || inputPixels < best.inputPixels) best = { rect, bands, capacity, inputPixels, format: OUTPUT_FORMAT, bytes };
      if (bands.length === 1) break;
    }
    return best;
  }

  const shader = `
@group(0) @binding(0) var tileGuide: texture_2d<f32>;
@group(0) @binding(1) var chroma: texture_2d<f32>;
@group(0) @binding(2) var data: texture_2d<f32>;
@group(0) @binding(3) var shape: texture_2d<f32>;
@group(0) @binding(4) var feather: texture_2d<f32>;
@group(0) @binding(5) var<storage,read> p: array<f32>;
@group(0) @binding(6) var<storage,read> ranges: array<vec4f>;
@group(0) @binding(7) var dstChroma: texture_storage_2d<rg32float,write>;
@group(0) @binding(8) var dstData: texture_storage_2d<rgba32float,write>;
@group(0) @binding(9) var dstCoverage: texture_storage_2d_array<r32float,write>;
@group(0) @binding(10) var coverage: texture_2d_array<f32>;
@group(0) @binding(11) var<storage,read> weights: array<f32>;
@group(0) @binding(12) var<storage,read_write> overlayAlpha: array<u32>;
@group(0) @binding(13) var dstScalar: texture_storage_2d<r32float,write>;

// p: region.xy, origin.xy, coarseSize.xy, halfSize.xy, cell, layer,
// range count, floor, whether to subtract, epsilon, whether to fit a,
// Shift radius, shape mix, detail gain, Feather scale, Feather size.xy,
// Feather taps, Feather mix; or compact overlay parameters.
fn region() -> vec2i { return vec2i(i32(p[0]), i32(p[1])); }
fn origin() -> vec2i { return vec2i(i32(p[2]), i32(p[3])); }
fn coarseSize() -> vec2i { return vec2i(i32(p[4]), i32(p[5])); }
fn halfSize() -> vec2i { return vec2i(i32(p[6]), i32(p[7])); }
fn cell() -> i32 { return i32(p[8]); }
fn featherScale() -> i32 { return i32(p[18]); }
fn featherSize() -> vec2i { return vec2i(i32(p[19]), i32(p[20])); }
fn inside(xy: vec2i, n: vec2i) -> bool { return all(xy < n); }
fn bounded(xy: vec2i, n: vec2i) -> vec2i { return clamp(xy, vec2i(0), n - 1); }
fn reflectIndex(v: i32, n: i32) -> i32 {
  let period = 2 * n; let q = ((v % period) + period) % period;
  return select(q, period - 1 - q, q >= n);
}
fn reflect(x: vec2i, n: vec2i) -> vec2i { return vec2i(reflectIndex(x.x, n.x), reflectIndex(x.y, n.y)); }

// x2 is the frame-space sample centre, in half-pixel units. Keep the
// interpolation phase independent of region size and origin, even for cell=3.
fn sampleGrid(tex: texture_2d<f32>, x2: vec2i, step: i32, size: vec2i) -> vec4f {
  let d = 2 * step;
  let num = x2 - step;
  let r = ((num % d) + d) % d;
  let x = (num - r) / d - origin() / step;
  let f = vec2f(r) / f32(d);
  return mix(mix(textureLoad(tex, bounded(x, size), 0),
                 textureLoad(tex, bounded(x + vec2i(1,0), size), 0), f.x),
             mix(textureLoad(tex, bounded(x + vec2i(0,1), size), 0),
                 textureLoad(tex, bounded(x + 1, size), 0), f.x), f.y);
}
fn blur(tex: texture_2d<f32>, q: vec2i, axis: vec2i, n: vec2i, taps: i32) -> vec4f {
  var result = textureLoad(tex, q, 0) * weights[0];
  for (var j = 1; j <= taps; j++) {
    result += (textureLoad(tex, reflect(q - axis*j,n),0) +
               textureLoad(tex, reflect(q + axis*j,n),0)) * weights[j];
  }
  return result;
}
@compute @workgroup_size(8,8) fn chromaX(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,coarseSize())) { return; }
  textureStore(dstChroma,q,blur(chroma,q,vec2i(1,0),coarseSize(),i32(p[9])));
}
@compute @workgroup_size(8,8) fn chromaY(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,coarseSize())) { return; }
  textureStore(dstChroma,q,blur(chroma,q,vec2i(0,1),coarseSize(),i32(p[9])));
}
fn neutralWeight(ab: vec2f) -> f32 { return smoothstep(p[11],p[11]+.04,length(ab)); }
fn rangeWeight(h: f32, r: vec4f) -> f32 {
  return 1. - smoothstep(r.y,r.y+r.z,abs(fract((h-r.x+180.)/360.)*360.-180.));
}
@compute @workgroup_size(8,8) fn qualify(@builtin(global_invocation_id) id: vec3u) {
  let q = vec2i(id.xy); if (!inside(q,coarseSize())) { return; }
  let ab = textureLoad(chroma,q,0).xy;
  let h = degrees(atan2(ab.y,ab.x));
  var inc = 0.; var exc = 0.;
  for (var j=0u; j<u32(p[10]); j++) {
    let r=ranges[j]; let w=rangeWeight(h,r);
    if (r.w > .5) { exc=max(exc,w); } else { inc=max(inc,w); }
  }
  textureStore(dstScalar,q,vec4f(inc*(1.-exc)*neutralWeight(ab)));
}

fn halfStart(q: vec2i) -> vec2i { return (q + origin()/2)*2; }
fn light(x: vec2i) -> f32 { return textureLoad(tileGuide, x - origin(), 0).x; }
fn pixel(x: vec2i) -> vec2i { return bounded(x - origin(),region()) + origin(); }
fn halfGuide(q: vec2i) -> f32 {
  let x = halfStart(q);
  let i = light(pixel(x)) + light(pixel(x+vec2i(1,0))) +
    light(pixel(x+vec2i(0,1))) + light(pixel(x+1));
  return i*.25;
}
@compute @workgroup_size(8,8) fn moments(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,halfSize())) { return; }
  let start=halfStart(q);
  var m=vec4f(0.);
  for (var y=0; y<2; y++) { for (var x=0; x<2; x++) {
    let v=pixel(start+vec2i(x,y));
    let i=light(v); let w=sampleGrid(data,v*2+1,cell(),coarseSize()).x;
    m+=vec4f(i,0.,i*i,i*w);
  }}
  m*=.25;
  m.y=sampleGrid(data,start*2+2,cell(),coarseSize()).x;
  textureStore(dstData,q,m);
}
const MOMENT = array<f32,3>(5./29.,8./29.,4./29.);
const COEFF = array<f32,3>(1./11.,4./11.,1./11.);
fn fitBlur(q: vec2i, axis: vec2i, kernel: array<f32,3>) -> vec4f {
  var s=textureLoad(data,q,0)*kernel[0];
  for (var j=1; j<=2; j++) {
    s+=(textureLoad(data,reflect(q-j*axis,halfSize()),0)+
        textureLoad(data,reflect(q+j*axis,halfSize()),0))*kernel[j];
  }
  return s;
}
@compute @workgroup_size(8,8) fn momentX(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,halfSize())) { return; }
  textureStore(dstData,q,fitBlur(q,vec2i(1,0),MOMENT));
}
@compute @workgroup_size(8,8) fn fitY(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,halfSize())) { return; }
  let m=fitBlur(q,vec2i(0,1),MOMENT);
  let variance=max(0.,m.z-m.x*m.x);
  let a=select(0.,(m.w-m.x*m.y)/(variance+p[13]),p[14]>0.);
  textureStore(dstData,q,vec4f(a,m.y-a*m.x,0.,0.));
}
@compute @workgroup_size(8,8) fn coeffX(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,halfSize())) { return; }
  textureStore(dstData,q,fitBlur(q,vec2i(1,0),COEFF));
}
@compute @workgroup_size(8,8) fn coeffY(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,halfSize())) { return; }
  textureStore(dstData,q,fitBlur(q,vec2i(0,1),COEFF));
}

fn halfCoverage(q: vec2i) -> f32 {
  let ab=textureLoad(data,q,0).xy;
  return clamp(ab.x*halfGuide(q)+ab.y,0.,1.);
}
fn shifted(q: vec2i, axis: vec2i, vertical: bool) -> f32 {
  let radius=abs(p[15]); let lo=i32(floor(radius)); let hi=i32(ceil(radius));
  let grow=p[15]>=0.;
  var inner=select(1.,0.,grow);
  var outer=inner;
  for (var j=-hi; j<=hi; j++) {
    let x=reflect(q+j*axis,halfSize());
    var w=0.;
    if (vertical) { w=textureLoad(shape,x,0).x; } else { w=halfCoverage(x); }
    outer=select(min(outer,w),max(outer,w),grow);
    if (abs(j)<=lo) { inner=select(min(inner,w),max(inner,w),grow); }
  }
  return mix(inner,outer,fract(radius));
}
@compute @workgroup_size(8,8) fn shiftX(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,halfSize())) { return; }
  // Every output of this pass has the same layout as the vertical reader.
  textureStore(dstScalar,q,vec4f(shifted(q,vec2i(1,0),false)));
}
@compute @workgroup_size(8,8) fn gate(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,halfSize())) { return; }
  let fit=textureLoad(data,q,0).xy;
  let i=halfGuide(q);
  var w=clamp(fit.x*i+fit.y,0.,1.);
  if (p[15]!=0.) { w=shifted(q,vec2i(0,1),true); }
  let ab=sampleGrid(chroma,halfStart(q)*2+2,cell(),coarseSize()).xy;
  var exc=0.;
  if (p[12]>0.) {
    let h=degrees(atan2(ab.y,ab.x));
    for (var j=0u; j<u32(p[10]); j++) {
      let r=ranges[j];
      if (r.w>.5) { exc=max(exc,rangeWeight(h,r)); }
    }
  }
  let gated=min(w,(1.-exc)*neutralWeight(ab));
  let a=fit.x*p[17]*smoothstep(0.,.04,gated)*smoothstep(0.,.04,1.-gated);
  textureStore(dstData,q,vec4f(mix(fit,vec2f(a,gated-a*i),p[16]),gated,0.));
}
@compute @workgroup_size(8,8) fn featherPool(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,featherSize())) { return; }
  let f=featherScale(); let ratio=f/2;
  let start=(q+origin()/f)*ratio-origin()/2;
  var w=0.;
  for (var y=0; y<ratio; y++) { for (var x=0; x<ratio; x++) {
    w+=textureLoad(data,bounded(start+vec2i(x,y),halfSize()),0).z;
  }}
  textureStore(dstScalar,q,vec4f(w/f32(ratio*ratio)));
}
@compute @workgroup_size(8,8) fn featherX(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,featherSize())) { return; }
  textureStore(dstScalar,q,blur(data,q,vec2i(1,0),featherSize(),i32(p[21])));
}
@compute @workgroup_size(8,8) fn featherY(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,featherSize())) { return; }
  textureStore(dstScalar,q,blur(data,q,vec2i(0,1),featherSize(),i32(p[21])));
}

@compute @workgroup_size(8,8) fn reconstruct(@builtin(global_invocation_id) id: vec3u) {
  let q=vec2i(id.xy); if (!inside(q,region())) { return; }
  let v=(q+origin())*2+1;
  let fit=sampleGrid(data,v,2,halfSize());
  var weight=fit.x*textureLoad(tileGuide,q,0).x+fit.y;
  let f=featherScale();
  if (f>0) {
    let blurred=sampleGrid(feather,v,f,featherSize()).x;
    weight+=p[22]*(blurred-fit.z);
  }
  textureStore(dstCoverage,q,i32(p[9]),vec4f(clamp(weight,0.,1.)));
}
@compute @workgroup_size(8,8) fn captureOverlay(@builtin(global_invocation_id) id: vec3u) {
  let xy = vec2i(id.xy);
  if (!inside(xy,vec2i(i32(p[1]),i32(p[2])))) { return; }
  let pixel=vec2i(i32(p[3]),i32(p[4]))+xy*i32(p[7]);
  let dim=vec2i(textureDimensions(coverage));
  let layer=i32(p[8]);
  var weight=0.;
  if (p[10]>0.) {
    let pos=(vec2f(pixel)+0.5)*vec2f(dim)/vec2f(p[10],p[11])-0.5;
    let q=vec2i(floor(pos));
    let f=fract(pos);
    let a=bounded(q,dim); let b=bounded(q+1,dim);
    let upper=mix(textureLoad(coverage,a,layer,0).x,textureLoad(coverage,vec2i(b.x,a.y),layer,0).x,f.x);
    let lower=mix(textureLoad(coverage,vec2i(a.x,b.y),layer,0).x,textureLoad(coverage,b,layer,0).x,f.x);
    weight=mix(upper,lower,f.y);
  } else {
    weight=textureLoad(coverage,pixel,layer,0).x;
  }
  let dst=vec2i(i32(p[5]),i32(p[6]))+xy;
  overlayAlpha[u32(dst.y)*u32(p[0])+u32(dst.x)]=u32(floor(clamp(weight*p[9],0.,1.)*115.+.5));
}
`;
  class HslSelectionGpu {
    constructor(device, { onAllocate = null } = {}) {
      this.device = device; this.onAllocate = onAllocate;
      this.textures = {}; this.retired = []; this.capacity = null; this.preparedKey = null; this.selectedKey = null; this.serial = 0;
      this.retiredBytes = 0;
    }
    async initialize() {
      const module = this.device.createShaderModule({ label: "HSL selection", code: shader });
      const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === "error");
      if (errors.length) throw Error(errors.map(e => `${e.lineNum}:${e.linePos} ${e.message}`).join("\n"));
      const names = ["chromaX", "chromaY", "qualify", "moments", "momentX", "fitY", "coeffX", "coeffY",
        "shiftX", "gate", "featherPool", "featherX", "featherY", "reconstruct", "captureOverlay"];
      this.pipelines = Object.fromEntries(await Promise.all(names.map(async entry => [entry,
        await this.device.createComputePipelineAsync({ label: `HSL selection ${entry}`, layout: "auto", compute: { module, entryPoint: entry } })])));
      return this;
    }
    static geometry(scale, controls) { return geometry(scale, controls); }
    /** Another scratch/cache owner sharing these compiled pipelines. */
    fork() { const engine = new HslSelectionGpu(this.device, { onAllocate: this.onAllocate }); engine.pipelines = this.pipelines; return engine; }
    static capacity(width, height, layers, cellSize) {
      // Worst frame phase at each work scale, without padding a full cell.
      const span = (n, s) => Math.ceil((n + s - 1) / s);
      return { width, height, layers, cw: span(width, cellSize), ch: span(height, cellSize),
        hw: span(width, FIT), hh: span(height, FIT), fw: span(width, 4), fh: span(height, 4) };
    }
    static capacityBytes(c) {
      return c.width * c.height * 4 * (1 + c.layers) + c.cw * c.ch * 20
        + c.hw * c.hh * 36 + c.fw * c.fh * 8;
    }
    /** One working shape. A lease pre-sizes it for any smaller regions it encodes. */
    ensure(width, height, layers, cellSize) {
      const cap = this.capacity;
      const next = HslSelectionGpu.capacity(width, height, layers, cellSize);
      if (cap && Object.keys(next).every(key => cap[key] >= next[key])) return;
      // Commands already encoded but not yet submitted may still use the old
      // textures, so they are retired, not destroyed, until dropRetired().
      this.retiredBytes += this.bytes();
      this.retired.push(...Object.values(this.textures)); this.textures = {}; this.capacity = null; this.invalidate();
      const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING;
      const transport = GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;
      const created = [];
      const make = (label, w, h, format, extra = 0, depth = 1) => {
        const texture = this.device.createTexture({ label: `HSL ${label}`, size: [w, h, depth], format, usage: usage | extra });
        created.push(texture);
        return texture;
      };
      try {
        this.textures = {
          guide: make("native guide", next.width, next.height, "r32float", GPUTextureUsage.COPY_DST),
          coarse: make("coarse chroma", next.cw, next.ch, "rg32float", GPUTextureUsage.COPY_DST),
          scratch: make("coarse blur", next.cw, next.ch, "rg32float"),
          qualified: make("coarse qualification", next.cw, next.ch, "r32float"),
          a: make("half moments and coefficients", next.hw, next.hh, "rgba32float"),
          b: make("half fit and shaping scratch", next.hw, next.hh, "rgba32float"),
          shift: make("half Shift", next.hw, next.hh, "r32float"),
          lowA: make("Feather", next.fw, next.fh, "r32float"),
          lowB: make("Feather scratch", next.fw, next.fh, "r32float"),
          output: make("coverage", next.width, next.height, OUTPUT_FORMAT, transport, next.layers),
        };
      } catch (error) {
        for (const texture of created) texture.destroy();
        this.onMemoryChange?.(this.retiredBytes);
        throw error;
      }
      this.capacity = next; this.preparedKey = null; this.selectedKey = null;
      this.onAllocate?.(HslSelectionGpu.capacityBytes(next), next);
      this.onMemoryChange?.(this.bytes() + this.retiredBytes);
    }
    outputView() { return this.textures.output.createView({ dimension: "2d-array" }); }
    bytes() {
      const c = this.capacity; return c ? HslSelectionGpu.capacityBytes(c) : 0;
    }
    /** True when the fields for this key are already reduced into guide/coarse data. */
    isPrepared(key) { return key != null && key === this.preparedKey; }
    paramBuffer(values) {
      const size = Math.max(16, values.byteLength);
      const buffer = this.device.createBuffer({ size, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
      // Bind groups may outlive this call until their encoder is submitted.
      // Reuse the retired-resource lifetime rather than relying on GC to free
      // one new device buffer per preparation/layer on every edit.
      this.retired.push(buffer);
      this.retiredBytes += size;
      this.onMemoryChange?.(this.bytes() + this.retiredBytes);
      new Float32Array(buffer.getMappedRange()).set(values); buffer.unmap(); return buffer;
    }
    dispatch(encoder, entry, resources, width, height) {
      const pipeline = this.pipelines[entry], layout = pipeline.getBindGroupLayout(0);
      const pass = encoder.beginComputePass({ label: `HSL selection ${entry}` });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.device.createBindGroup({ layout, entries: Object.entries(resources)
        .map(([binding, resource]) => ({ binding: Number(binding), resource })) }));
      pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8)); pass.end();
    }
    static planCoverage(rect, source, options) { return planCoverage(rect, source, options); }
    copyCoverage(encoder, coverage, { core, read }) {
      const src = [core.x - read.x, core.y - read.y];
      const dst = [core.x - coverage.rect.x, core.y - coverage.rect.y];
      encoder.copyTextureToTexture({ texture: this.textures.output, origin: src },
        { texture: coverage.texture, origin: dst }, [core.width, core.height, coverage.texture.depthOrArrayLayers]);
    }
    captureOverlay(encoder, atlas, core, halo, channel, opacity, selection = this.outputView(), frame = null) {
      const { rect, step, width, height, buffer } = atlas;
      // Assign each sample to exactly one kept tile core, never the halo.
      const ix = Math.max(0, Math.ceil((core.x - rect.x) / step));
      const iy = Math.max(0, Math.ceil((core.y - rect.y) / step));
      const w = Math.min(width, Math.ceil((core.x + core.width - rect.x) / step)) - ix;
      const h = Math.min(height, Math.ceil((core.y + core.height - rect.y) / step)) - iy;
      if (w <= 0 || h <= 0) return 0;
      const params = this.paramBuffer(new Float32Array([width, w, h,
        rect.x + ix * step - halo.x, rect.y + iy * step - halo.y, ix, iy, step, channel, opacity,
        frame?.width || 0, frame?.height || 0]));
      this.dispatch(encoder, "captureOverlay", { 5: { buffer: params }, 10: selection, 12: { buffer } }, w, h);
      return w * h;
    }
    /** Seed native guide and raw coarse chroma externally when not prepared. */
    encode(encoder, { width, height, originX = 0, originY = 0, scale = 1, channels, prepareKey = null, selectKey = null }) {
      const layers = channels.length;
      if (!layers || layers > 16) throw Error("Selection needs one to sixteen channels");
      const geo = geometry(scale);
      this.ensure(width, height, layers, geo.cell);
      const t = this.textures, view = texture => texture.createView();
      const grid = step => [
        Math.floor((originX + width - 1) / step) - Math.floor(originX / step) + 1,
        Math.floor((originY + height - 1) / step) - Math.floor(originY / step) + 1,
      ];
      const [cw, ch] = grid(geo.cell), [hw, hh] = grid(FIT);
      const base = [width, height, originX, originY, cw, ch, hw, hh, geo.cell];
      const params = values => ({ 5: { buffer: this.paramBuffer(new Float32Array(values)) } });
      const kernel = (sigma, taps) => {
        const w = Array.from({ length: taps + 1 }, (_, i) => Math.exp(-.5 * (i / sigma) ** 2));
        const normal = 2 * w.reduce((sum, v) => sum + v, 0) - 1;
        return { 11: { buffer: this.paramBuffer(Float32Array.from(w, v => v / normal)) } };
      };
      const prepared = this.isPrepared(prepareKey);
      if (prepared && selectKey != null && selectKey === this.selectedKey) return { layers };
      if (!prepared) {
        const chroma = { ...params([...base, geo.taps]), ...kernel(geo.sigma, geo.taps) };
        this.dispatch(encoder, "chromaX", { ...chroma, 1: view(t.coarse), 7: view(t.scratch) }, cw, ch);
        this.dispatch(encoder, "chromaY", { ...chroma, 1: view(t.scratch), 7: view(t.coarse) }, cw, ch);
        // Cached data counts only once the commands writing it are submitted.
        this.preparedKey = null; this.serial += 1;
      }
      this.selectedKey = null;
      channels.forEach((channel, layer) => {
        const count = channel.ranges.length;
        if (count > LANE_RANGES) throw Error(`Selection is limited to ${LANE_RANGES} ranges`);
        const ranges = new Float32Array(Math.max(1, count) * 4);
        channel.ranges.forEach((r, j) => ranges.set([r.center, r.width, r.feather, r.subtract ? 1 : 0], j * 4));
        const rangeBuffer = { 6: { buffer: this.paramBuffer(ranges) } };
        const controls = geometry(scale, channel);
        const { shift, shapeMix, detailGain, featherScale, featherTaps, featherSigma, featherMix } = controls;
        const [fw, fh] = featherScale ? grid(featherScale) : [0, 0];
        const selection = params([...base, layer, count, channel.floor ?? .02, Number(channel.ranges.some(r => r.subtract)),
          .023 * 10 ** ((50 - (channel.edge_detail ?? 50)) / 25), Number(channel.edge_detail !== 0),
          shift, shapeMix, detailGain, featherScale, fw, fh, featherTaps, featherMix]);
        this.dispatch(encoder, "qualify", { ...selection, ...rangeBuffer, 1: view(t.coarse), 13: view(t.qualified) }, cw, ch);
        this.dispatch(encoder, "moments", { ...selection, 0: view(t.guide), 2: view(t.qualified), 8: view(t.a) }, hw, hh);
        this.dispatch(encoder, "momentX", { ...selection, 2: view(t.a), 8: view(t.b) }, hw, hh);
        this.dispatch(encoder, "fitY", { ...selection, 2: view(t.b), 8: view(t.a) }, hw, hh);
        this.dispatch(encoder, "coeffX", { ...selection, 2: view(t.a), 8: view(t.b) }, hw, hh);
        this.dispatch(encoder, "coeffY", { ...selection, 2: view(t.b), 8: view(t.a) }, hw, hh);

        if (shift) this.dispatch(encoder, "shiftX",
          { ...selection, 0: view(t.guide), 2: view(t.a), 3: view(t.lowA), 13: view(t.shift) }, hw, hh);
        if (shapeMix) this.dispatch(encoder, "gate",
          { ...selection, ...rangeBuffer, 0: view(t.guide), 1: view(t.coarse), 2: view(t.a), 3: view(t.shift), 8: view(t.b) }, hw, hh);
        if (featherScale) {
          const blur = { ...selection, ...kernel(featherSigma, featherTaps) };
          this.dispatch(encoder, "featherPool", { ...selection, 2: view(t.b), 13: view(t.lowA) }, fw, fh);
          this.dispatch(encoder, "featherX", { ...blur, 2: view(t.lowA), 13: view(t.lowB) }, fw, fh);
          this.dispatch(encoder, "featherY", { ...blur, 2: view(t.lowB), 13: view(t.lowA) }, fw, fh);
        }
        this.dispatch(encoder, "reconstruct", { ...selection, 0: view(t.guide), 2: view(shapeMix ? t.b : t.a),
          4: view(t.lowA), 9: this.outputView() }, width, height);
      });
      return { layers, prepareKey: prepared ? undefined : prepareKey, selectKey };
    }
    /** Call after the encoder holding `token`'s commands has been submitted. */
    commit(token) {
      if (token?.prepareKey !== undefined) this.preparedKey = token.prepareKey;
      if (token?.selectKey !== undefined) this.selectedKey = token.selectKey;
    }
    /** Forget cached preparation; the next encode re-reads the fields. */
    invalidate() { this.preparedKey = null; this.selectedKey = null; }
    takeRetired() {
      const resources = this.retired, bytes = this.retiredBytes;
      this.retired = [];
      this.retiredBytes = 0;
      this.onMemoryChange?.(this.bytes());
      return { bytes, destroy: () => resources.forEach(resource => resource.destroy()) };
    }
    /** Standalone users release resources after submitting or dropping the encoder. */
    dropRetired() { this.takeRetired().destroy(); }
    takeScratch() {
      const resources = [...Object.values(this.textures), ...this.retired];
      const bytes = this.bytes() + this.retiredBytes;
      this.textures = {}; this.capacity = null; this.retired = []; this.retiredBytes = 0;
      this.invalidate(); this.onMemoryChange?.(0);
      return { bytes, destroy: () => resources.forEach(resource => resource.destroy()) };
    }
    release() { this.takeScratch().destroy(); }
    destroy() { this.release(); }
  }
  globalThis.HDRHslSelectionGpu = HslSelectionGpu;
  if (typeof module !== "undefined") module.exports = { HslSelectionGpu, geometry, shader };
})();
