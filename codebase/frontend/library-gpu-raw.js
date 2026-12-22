/* Camera RAW development on the GPU (WebGPU), with the same maths as Grade's
 * CPU import: opposed-colour highlight repair, LibRaw 0.22.1 AHD demosaic,
 * camera RGB to signed ACEScg, fixed calibration,
 * full-source measurements and Pillow-equivalent bilinear reduction.
 * The Library uses it for camera RAW grid thumbnails (backend:
 * library_gpu_raw.py); tools/gpu_raw_prototype compares it with the CPU. */
(function (root) {
  "use strict";

  // Bound CPU copies, not GPU passes. Yielding here leaves bytes, permits and
  // queue ordering unchanged while letting input and animation tasks run.
  const yieldToWindow = () => new Promise(resolve=>setTimeout(resolve,0));
  async function uploadBuffer(device, target, bytes, count=bytes.byteLength, signal, check, wireMaximum, releaseInput = false) {
    let slice=performance.now();
    const band=4*1024*1024;
    // The CPU verified these codes against the decoder's float32 samples.
    // Restore a single upload band at a time, before any shader sees them.
    if(wireMaximum && count!==2*bytes.byteLength)throw Error('Invalid packed RGB length.');
    const codes=wireMaximum && new Uint16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2);
    const expanded=codes && new Float32Array(Math.min(count,band)/4);
    const scale=codes && Math.fround(1/wireMaximum);
    for(let offset=0;offset<count;offset+=band){
      if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
      check?.("raw-input-upload");
      const size=Math.min(band,count-offset);
      if(codes){
        for(let i=0;i<size/4;i++)expanded[i]=codes[offset/4+i]*scale;
        device.queue.writeBuffer(target,offset,expanded.buffer,0,size);
      }else device.queue.writeBuffer(target,offset,bytes.buffer,bytes.byteOffset+offset,size);
      // Native HEIC owns this rendition exclusively. Drain each staging
      // copy before queuing another, then drop the CPU input before colour.
      if(releaseInput)await device.queue.onSubmittedWorkDone();
      if(offset+band<count&&performance.now()-slice>=4){await yieldToWindow();slice=performance.now();}
    }
    if(releaseInput){
      bytes.buffer.transfer(0);
      // V8 can keep detached upload storage charged until its next major
      // collection. Retire it before the native scene's save starts.
      if(typeof root.gc==="function"){
        try { await root.gc({type:"major",execution:"async",flavor:"last-resort"}); }
        catch { /* The renderer may not expose explicit collection. */ }
      }
    }
  }

  const COMMON = /* wgsl */ `
  struct P {
    dims: vec4<u32>,        // w, h, flip, stride
    dims2: vec4<u32>,       // coarse w, coarse h, flipped out w, sample row width
    cfa_rgb: vec4<u32>,     // CFA position (row&1)*2+(col&1) -> 0 R, 1 G, 2 B
    cfa_raw: vec4<u32>,     // CFA position -> LibRaw raw channel 0..3
    raw_black: vec4<f32>,   // per raw channel
    raw_range: vec4<f32>,   // per raw channel, white - black
    wb: vec4<f32>,          // per RGB, green 1
    thr: vec4<f32>,         // per RGB clipping threshold after white balance
    chroma: vec4<f32>,      // per RGB opposed-colour residual
    inv_range: vec4<f32>,   // per RGB 1 / (white - black)
    m0: vec4<f32>, m1: vec4<f32>, m2: vec4<f32>,   // camera -> ACEScg rows
    x0: vec4<f32>, x1: vec4<f32>, x2: vec4<f32>,   // LibRaw xyz_cam rows (AHD Lab)
    b0: vec4<f32>, b1: vec4<f32>, b2: vec4<f32>,   // ACEScg -> BT.2020 rows
    misc: vec4<f32>,        // calibration gain, lens flags, gain grid w, h
    lensc: vec4<f32>,       // lens coordinate grid w, h, offset in the lens buffer
    dispatch: vec4<u32>,    // RAW uses yzw for first row, green and vote scratch origins
  };
  @group(0) @binding(0) var<uniform> p: P;
  fn W() -> i32 { return i32(p.dims.x); }
  fn H() -> i32 { return i32(p.dims.y); }
  fn FC(r: i32, c: i32) -> u32 { return p.cfa_rgb[u32((r & 1) * 2 + (c & 1))]; }
  fn RAWCH(r: i32, c: i32) -> u32 { return p.cfa_raw[u32((r & 1) * 2 + (c & 1))]; }
  `;

  const NORMALIZE = COMMON + /* wgsl */ `
  @group(0) @binding(1) var<storage, read> mosaic: array<u32>;
  @group(0) @binding(2) var<storage, read_write> norm: array<f32>;
  @group(0) @binding(3) var<storage, read_write> ints: array<i32>;
  @group(0) @binding(4) var<storage, read_write> clipbits: array<atomic<u32>>;
  @group(0) @binding(5) var<storage, read_write> coarse: array<atomic<u32>>;
  @group(0) @binding(6) var<storage, read_write> counts: array<atomic<u32>>;
  var<workgroup> wgCount: array<atomic<u32>, 3>;
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    if (li < 3u) { atomicStore(&wgCount[li], 0u); }
    workgroupBarrier();
    let c = i32(g.x); let r = i32(g.y);
    if (c < W() && r < H()) {
      let i = u32(r * W() + c);
      let raw = f32((mosaic[i >> 1u] >> ((i & 1u) * 16u)) & 0xffffu);
      let ch = RAWCH(r, c); let rgb = FC(r, c);
      let black = p.raw_black[ch];
      var v = (raw - black) * (1.0 / p.raw_range[ch]);
      v = v * p.wb[rgb];
      norm[i] = v;
      ints[i] = i32(raw - black);
      if (v >= p.thr[rgb]) {
        atomicOr(&clipbits[i >> 5u], 1u << (i & 31u));
        atomicOr(&coarse[u32(r / 3) * p.dims2.x + u32(c / 3)], 1u << rgb);
        atomicAdd(&wgCount[rgb], 1u);
      }
    }
    workgroupBarrier();
    if (li < 3u) { let n = atomicLoad(&wgCount[li]); if (n > 0u) { atomicAdd(&counts[li], n); } }
  }`;

  const HOT_PIXEL = /* wgsl */ `
  struct Cleanup {
    shot: vec4<f32>, read: vec4<f32>, steps: vec4<f32>, limits: vec4<f32>,
  };
  @group(0) @binding(7) var<uniform> cleanup: Cleanup;
  fn sensor_sample(row: i32, column: i32) -> f32 {
    let index = u32(row * W() + column);
    let raw = f32((mosaic[index >> 1u] >> ((index & 1u) * 16u)) & 0xffffu);
    let channel = RAWCH(row, column);
    return (raw - p.raw_black[channel]) * (1.0 / p.raw_range[channel]);
  }
  const offsets = array<vec2<i32>, 8>(
    vec2(-2,-2), vec2(-2,0), vec2(-2,2), vec2(0,-2),
    vec2(0,2), vec2(2,-2), vec2(2,0), vec2(2,2));
  const directions = array<vec2<i32>, 4>(vec2(0,2),vec2(2,0),vec2(2,2),vec2(2,-2));
  fn clean_sensor(row: i32, column: i32, original: f32) -> f32 {
    if row < 4 || column < 4 || row >= H()-4 || column >= W()-4 { return original; }
    let phase = u32((row & 1) * 2 + (column & 1));
    let centre = sensor_sample(row, column);
    var largest = -3.402823e38;
    for (var neighbour=0u; neighbour<8u; neighbour++) {
      largest = max(largest, sensor_sample(row+offsets[neighbour].x,column+offsets[neighbour].y));
    }
    let quantisation = cleanup.steps[phase]*cleanup.steps[phase]/12.;
    let variance = cleanup.shot[phase]*max(centre,0.) + cleanup.read[phase] + quantisation;
    var floor = cleanup.limits.y;
    if floor < 0. { floor = -floor * sqrt(cleanup.read[phase] + quantisation); }
    if centre-largest <= max(cleanup.limits.x*sqrt(variance),floor) { return original; }
    for (var delta_row=-2; delta_row<=2; delta_row++) {
      for (var delta_column=-2; delta_column<=2; delta_column++) {
        if sensor_sample(row+delta_row,column+delta_column) >= cleanup.limits.w { return original; }
      }
    }
    for (var delta_row=-1; delta_row<=1; delta_row++) {
      for (var delta_column=-1; delta_column<=1; delta_column++) {
        let support_row = row+delta_row;
        let support_column = column+delta_column;
        let support_phase = u32((support_row & 1)*2+(support_column & 1));
        if FC(support_row,support_column) == FC(row,column) { continue; }
        var values: array<f32,8>;
        for (var neighbour=0u; neighbour<8u; neighbour++) {
          values[neighbour] = sensor_sample(support_row+offsets[neighbour].x,support_column+offsets[neighbour].y);
        }
        for (var first=0u; first<8u; first++) {
          for (var second=first+1u; second<8u; second++) {
            if values[second] < values[first] {
              let saved = values[first]; values[first] = values[second]; values[second] = saved;
            }
          }
        }
        let background = .5*(values[3]+values[4]);
        let support = sensor_sample(support_row,support_column);
        let sigma = sqrt(cleanup.shot[support_phase]*max(max(support,background),0.) + cleanup.read[support_phase] + cleanup.steps[support_phase]*cleanup.steps[support_phase]/12.);
        if support-background > max(cleanup.limits.z*sigma,2.*cleanup.steps[support_phase]) { return original; }
      }
    }
    var smallest_difference = 3.402823e38;
    var replacement = centre;
    for (var direction=0u; direction<4u; direction++) {
      let offset = directions[direction];
      let first = sensor_sample(row-offset.x,column-offset.y);
      let second = sensor_sample(row+offset.x,column+offset.y);
      if abs(first-second) < smallest_difference {
        smallest_difference = abs(first-second); replacement = .5*(first+second);
      }
    }
    let channel = RAWCH(row,column);
    return clamp(round(replacement*p.raw_range[channel]+p.raw_black[channel]),0.,65535.);
  }
  `;
  const NORMALIZE_CLEAN = NORMALIZE.replace("var<workgroup> wgCount", HOT_PIXEL + "var<workgroup> wgCount")
    .replace("let raw = f32((mosaic[i >> 1u] >> ((i & 1u) * 16u)) & 0xffffu);",
      "let raw = clean_sensor(r, c, f32((mosaic[i >> 1u] >> ((i & 1u) * 16u)) & 0xffffu));");

  const DILATE = COMMON + /* wgsl */ `
  @group(0) @binding(1) var<storage, read> coarse: array<u32>;
  @group(0) @binding(2) var<storage, read_write> dilated: array<u32>;
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    let cw = i32(p.dims2.x); let chh = i32(p.dims2.y);
    let x = i32(g.x); let y = i32(g.y);
    if (x >= cw || y >= chh) { return; }
    var bits = 0u;
    for (var dy = -3; dy <= 3; dy++) {
      for (var dx = -3; dx <= 3; dx++) {
        if (dy * dy + dx * dx > 13) { continue; }
        let yy = y + dy; let xx = x + dx;
        if (yy < 0 || xx < 0 || yy >= chh || xx >= cw) { continue; }
        bits = bits | coarse[u32(yy * cw + xx)];
      }
    }
    dilated[u32(y * cw + x)] = bits;
  }`;

  const OPPOSED = /* wgsl */ `
  fn cbrt0(x: f32) -> f32 { return select(0.0, pow(x, 1.0 / 3.0), x > 0.0); }
  fn opposed(r: i32, c: i32, goal: u32) -> f32 {
    var s = vec3<f32>(0.0); var n = vec3<f32>(0.0);
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        let rr = r + dy; let cc = c + dx;
        if (rr < 0 || cc < 0 || rr >= H() || cc >= W()) { continue; }
        let k = FC(rr, cc);
        s[k] += max(norm[u32(rr * W() + cc)], 0.0); n[k] += 1.0;
      }
    }
    var a = vec3<f32>(0.0);
    for (var k = 0u; k < 3u; k++) { if (n[k] > 0.0) { a[k] = cbrt0(s[k] / n[k]); } }
    var m = 0.0;
    if (goal == 0u) { m = (a.y + a.z) * 0.5; } else if (goal == 1u) { m = (a.x + a.z) * 0.5; } else { m = (a.x + a.y) * 0.5; }
    return m * m * m;
  }`;

  const RESIDUAL = COMMON + /* wgsl */ `
  @group(0) @binding(1) var<storage, read> norm: array<f32>;
  @group(0) @binding(2) var<storage, read> dilated: array<u32>;
  @group(0) @binding(3) var<storage, read_write> partials: array<f32>;
  ${OPPOSED}
  var<workgroup> sums: array<f32, 768>;
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>, @builtin(local_invocation_index) li: u32,
          @builtin(workgroup_id) wg0: vec3<u32>, @builtin(num_workgroups) nw: vec3<u32>) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    let c = i32(g.x); let r = i32(g.y);
    var value = vec3<f32>(0.0); var count = vec3<f32>(0.0);
    if (c < W() && r < H()) {
      let i = u32(r * W() + c); let rgb = FC(r, c); let v = norm[i];
      let near = (dilated[u32(r / 3) * p.dims2.x + u32(c / 3)] >> rgb) & 1u;
      if (near == 1u && v >= 0.2 * p.thr[rgb] && v < p.thr[rgb]) {
        value[rgb] = v - opposed(r, c, rgb); count[rgb] = 1.0;
      }
    }
    for (var k = 0u; k < 3u; k++) { sums[k * 256u + li] = value[k]; }
    workgroupBarrier();
    for (var step = 128u; step > 0u; step = step >> 1u) {
      if (li < step) { for (var k = 0u; k < 3u; k++) { sums[k * 256u + li] += sums[k * 256u + li + step]; } }
      workgroupBarrier();
    }
    let wg = wg0 + vec3<u32>(0u, p.dispatch.y / 16u, 0u);
    let slot = (wg.y * nw.x + wg.x) * 6u;
    if (li == 0u) { for (var k = 0u; k < 3u; k++) { partials[slot + k] = sums[k * 256u]; } }
    workgroupBarrier();
    for (var k = 0u; k < 3u; k++) { sums[k * 256u + li] = count[k]; }
    workgroupBarrier();
    for (var step = 128u; step > 0u; step = step >> 1u) {
      if (li < step) { for (var k = 0u; k < 3u; k++) { sums[k * 256u + li] += sums[k * 256u + li + step]; } }
      workgroupBarrier();
    }
    if (li == 0u) { for (var k = 0u; k < 3u; k++) { partials[slot + 3u + k] = sums[k * 256u]; } }
  }`;

  const REPAIR = COMMON + /* wgsl */ `
  @group(0) @binding(1) var<storage, read> norm: array<f32>;
  @group(0) @binding(2) var<storage, read> clipbits: array<u32>;
  @group(0) @binding(3) var<storage, read_write> ints: array<i32>;
  ${OPPOSED}
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    let c = i32(g.x); let r = i32(g.y);
    if (c >= W() || r >= H()) { return; }
    let i = u32(r * W() + c);
    if (((clipbits[i >> 5u] >> (i & 31u)) & 1u) == 0u) { return; }
    let rgb = FC(r, c); let ch = RAWCH(r, c);
    let v = norm[i];
    let repaired = max(v, opposed(r, c, rgb) + p.chroma[rgb]) / p.wb[rgb];
    let encoded = clamp(round(repaired * p.raw_range[ch] + p.raw_black[ch]), 0.0, 65535.0);
    ints[i] = i32(encoded - p.raw_black[ch]);
  }`;

  const GREEN = COMMON + /* wgsl */ `
  @group(0) @binding(1) var<storage, read> ints: array<i32>;
  @group(0) @binding(2) var<storage, read_write> greenHorizontal: array<i32>;
  @group(0) @binding(3) var<storage, read_write> greenVertical: array<i32>;
  fn px(r: i32, c: i32) -> i32 { return ints[u32(r * W() + c)]; }
  fn ulim(x: i32, y: i32, z: i32) -> i32 { return clamp(x, min(y, z), max(y, z)); }
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    let c = i32(g.x); let r = i32(g.y);
    if (c >= W() || r >= H()) { return; }
    let i = u32((r - i32(p.dispatch.z)) * W() + c);
    if (FC(r, c) == 1u) { let v = px(r, c); greenHorizontal[i] = v; greenVertical[i] = v; return; }
    if (r < 2 || c < 2 || r >= H() - 2 || c >= W() - 2) { greenHorizontal[i] = 0; greenVertical[i] = 0; return; }
    let ctr = px(r, c);
    let L = px(r, c - 1); let R = px(r, c + 1);
    let gh = ulim(((L + ctr + R) * 2 - px(r, c - 2) - px(r, c + 2)) >> 2u, L, R);
    let U = px(r - 1, c); let D = px(r + 1, c);
    let gv = ulim(((U + ctr + D) * 2 - px(r - 2, c) - px(r + 2, c)) >> 2u, U, D);
    greenHorizontal[i] = gh; greenVertical[i] = gv;
  }`;

  const AHD_RGB = /* wgsl */ `
  @group(0) @binding(1) var<storage, read> ints: array<i32>;
  @group(0) @binding(2) var<storage, read> greenHorizontal: array<i32>;
  @group(0) @binding(10) var<storage, read> greenVertical: array<i32>;
  fn px(r: i32, c: i32) -> i32 { return ints[u32(r * W() + c)]; }
  fn gd(r: i32, c: i32, d: u32) -> i32 {
    let index = u32((r - i32(p.dispatch.z)) * W() + c);
    return select(greenHorizontal[index], greenVertical[index], d == 1u);
  }
  fn clip16(v: i32) -> i32 { return min(v, 65535); }
  // LibRaw ahd_interpolate_r_and_b_in_rgb: full camera RGB at (r, c) for direction d.
  fn rgbd(r: i32, c: i32, d: u32) -> vec3<i32> {
    var out = vec3<i32>(0);
    let f = FC(r, c);
    if (f == 1u) {
      let cb = FC(r + 1, c); let t1 = 2u - cb; let G = px(r, c);
      out[t1] = clip16(G + ((px(r, c - 1) + px(r, c + 1) - gd(r, c - 1, d) - gd(r, c + 1, d)) >> 1u));
      out[cb] = clip16(G + ((px(r - 1, c) + px(r + 1, c) - gd(r - 1, c, d) - gd(r + 1, c, d)) >> 1u));
      out[1] = G;
    } else {
      let k = 2u - f; let g0 = gd(r, c, d);
      let s = px(r - 1, c - 1) + px(r - 1, c + 1) + px(r + 1, c - 1) + px(r + 1, c + 1)
            - gd(r - 1, c - 1, d) - gd(r - 1, c + 1, d) - gd(r + 1, c - 1, d) - gd(r + 1, c + 1, d);
      out[k] = clip16(g0 + ((s + 1) >> 2u));
      out[f] = px(r, c);
      out[1] = g0;
    }
    return out;
  }`;

  const ahdLab = type => /* wgsl */ `
  @group(0) @binding(4) var<storage, read> labTable: array<f32>;
  fn cbrt_lab(i: i32) -> f32 {
    if (i < 0) { return 7.787 * (f32(i) / 65535.0) + 16.0 / 116.0; }
    return labTable[u32(min(i, 65535))];
  }
  fn lab(v: vec3<${type}>) -> vec3<i32> {
    let f = vec3<f32>(v);
    let x = cbrt_lab(clip16(i32(((0.5 + p.x0.x * f.x) + p.x0.y * f.y) + p.x0.z * f.z)));
    let y = cbrt_lab(clip16(i32(((0.5 + p.x1.x * f.x) + p.x1.y * f.y) + p.x1.z * f.z)));
    let z = cbrt_lab(clip16(i32(((0.5 + p.x2.x * f.x) + p.x2.y * f.y) + p.x2.z * f.z)));
    return vec3<i32>(i32(64.0 * (116.0 * y - 16.0)), i32(64.0 * 500.0 * (x - y)), i32(64.0 * 200.0 * (y - z)));
  }`;

  const homogeneityBody = (row = 'r') => /* wgsl */ `
  @group(0) @binding(3) var<storage, read_write> homo: array<u32>;
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    let c = i32(g.x); let r = i32(g.y);
    if (c >= W() || r >= H()) { return; }
    let i = u32(${row} * W() + c);
    if (r < 4 || c < 4 || r >= H() - 4 || c >= W() - 4) { homo[i] = 0u; return; }
    var ld: array<array<u32, 4>, 2>; var ab: array<array<f32, 4>, 2>;
    let offs = array<vec2<i32>, 4>(vec2<i32>(0, -1), vec2<i32>(0, 1), vec2<i32>(-1, 0), vec2<i32>(1, 0));
    for (var d = 0u; d < 2u; d++) {
      let l0 = lab(rgbd(r, c, d));
      for (var k = 0u; k < 4u; k++) {
        let ln = lab(rgbd(r + offs[k].x, c + offs[k].y, d));
        ld[d][k] = u32(abs(l0.x - ln.x));
        let da = f32(l0.y - ln.y); let db = f32(l0.z - ln.z);
        ab[d][k] = da * da + db * db;
      }
    }
    let leps = min(max(ld[0][0], ld[0][1]), max(ld[1][2], ld[1][3]));
    let abeps = min(max(ab[0][0], ab[0][1]), max(ab[1][2], ab[1][3]));
    var h = vec2<u32>(0u);
    for (var d = 0u; d < 2u; d++) {
      for (var k = 0u; k < 4u; k++) { if (ld[d][k] <= leps && ab[d][k] <= abeps) { h[d] += 1u; } }
    }
    homo[i] = h.x | (h.y << 8u);
  }`;

  const HOMOGENEITY = COMMON + AHD_RGB + ahdLab("i32") + homogeneityBody("(r - i32(p.dispatch.w))");

  // Turned picture <-> sensor coordinates, as LibRaw turns its output.
  const TURN = /* wgsl */ `
  fn flipped() -> bool { return p.dims.z == 5u || p.dims.z == 6u; }
  fn OW() -> i32 { return select(W(), H(), flipped()); }
  fn OH() -> i32 { return select(H(), W(), flipped()); }
  fn turned(r: i32, c: i32) -> vec2<i32> {
    let flip = p.dims.z;
    if (flip == 3u) { return vec2<i32>(H() - 1 - r, W() - 1 - c); }
    if (flip == 6u) { return vec2<i32>(c, H() - 1 - r); }
    if (flip == 5u) { return vec2<i32>(W() - 1 - c, r); }
    return vec2<i32>(r, c);
  }
  fn sensorOf(fr: i32, fc: i32) -> vec2<i32> {
    let flip = p.dims.z;
    if (flip == 3u) { return vec2<i32>(H() - 1 - fr, W() - 1 - fc); }
    if (flip == 6u) { return vec2<i32>(H() - 1 - fc, fr); }
    if (flip == 5u) { return vec2<i32>(fc, W() - 1 - fr); }
    return vec2<i32>(fr, fc);
  }`;

  // Grade's Lensfun correction over the turned picture, on even grids (point
  // k sits at k * (size - 1) / (grid - 1)): the vignetting gain, then exact
  // full-size per-channel source coordinates for distortion and colour
  // fringing. misc.y: 1 gain present, 2 coordinates present.
  const LENS = /* wgsl */ `
  @group(0) @binding(9) var<storage, read> lensGrid: array<f32>;
  fn hasGain() -> bool { return (u32(p.misc.y) & 1u) != 0u; }
  fn hasGeometry() -> bool { return (u32(p.misc.y) & 2u) != 0u; }
  // Component comp of a grid with width values per point, at turned (fr, fc).
  fn grid(base: i32, width: i32, comp: i32, fr: f32, fc: f32, gw: i32, gh: i32) -> f32 {
    let x = clamp(fc * f32(gw - 1) / f32(max(OW() - 1, 1)), 0.0, f32(gw - 1));
    let y = clamp(fr * f32(gh - 1) / f32(max(OH() - 1, 1)), 0.0, f32(gh - 1));
    let x0 = i32(floor(x)); let y0 = i32(floor(y)); let x1 = min(x0 + 1, gw - 1); let y1 = min(y0 + 1, gh - 1);
    let fx = x - f32(x0); let fy = y - f32(y0);
    let a = lensGrid[u32(base + (y0 * gw + x0) * width + comp)]; let b = lensGrid[u32(base + (y0 * gw + x1) * width + comp)];
    let c = lensGrid[u32(base + (y1 * gw + x0) * width + comp)]; let d = lensGrid[u32(base + (y1 * gw + x1) * width + comp)];
    return mix(mix(a, b, fx), mix(c, d, fx), fy);
  }
  fn gain(fr: f32, fc: f32) -> f32 { return grid(0, 1, 0, fr, fc, i32(p.misc.z), i32(p.misc.w)); }
  fn coordinate(comp: i32, fr: f32, fc: f32) -> f32 { return grid(i32(p.lensc.z), 6, comp, fr, fc, i32(p.lensc.x), i32(p.lensc.y)); }`;

  // After signed lens correction: the calibration, then
  // the full-source measurements Grade takes (exact peaks, strided sample).
  const finishingSource = (row = "r") => /* wgsl */ `
  @group(0) @binding(4) var<storage, read_write> outR: array<f32>;
  @group(0) @binding(5) var<storage, read_write> outG: array<f32>;
  @group(0) @binding(6) var<storage, read_write> outB: array<f32>;
  @group(0) @binding(7) var<storage, read_write> peaks: array<atomic<u32>>;
  @group(0) @binding(8) var<storage, read_write> samples: array<f32>;
  var<workgroup> wgPeak: array<atomic<u32>, 3>;
  fn finish(value: vec3<f32>, r: i32, c: i32) {
    var aces = value;
    aces = aces * p.misc.x;
    let i = u32(${row} * W() + c);
    outR[i] = aces.x; outG[i] = aces.y; outB[i] = aces.z;
    let top = max(aces.x, max(aces.y, aces.z));
    let luma = dot(vec3<f32>(0.2722287, 0.6740818, 0.0536895), aces);
    let bt = vec3<f32>(dot(p.b0.xyz, aces), dot(p.b1.xyz, aces), dot(p.b2.xyz, aces));
    let btop = max(bt.x, max(bt.y, bt.z));
    atomicMax(&wgPeak[0], bitcast<u32>(max(top, 0.0)));
    atomicMax(&wgPeak[1], bitcast<u32>(max(luma, 0.0)));
    atomicMax(&wgPeak[2], bitcast<u32>(max(btop, 0.0)));
    // Grade samples every stride-th row and column of the turned picture.
    let t = turned(r, c); let st = i32(p.dims.w);
    if (t.x % st == 0 && t.y % st == 0) {
      let si = u32(t.x / st) * p.dims2.w + u32(t.y / st);
      samples[si * 3u] = max(luma, 0.0); samples[si * 3u + 1u] = max(top, 0.0); samples[si * 3u + 2u] = max(btop, 0.0);
    }
  }`;

  const FINISHING = finishingSource();
  const COMBINE = COMMON + AHD_RGB + TURN + LENS + FINISHING + /* wgsl */ `
  @group(0) @binding(3) var<storage, read> homo: array<u32>;
  fn border(r: i32, c: i32) -> vec3<i32> {
    var s = vec3<i32>(0); var n = vec3<i32>(0);
    for (var y = r - 1; y <= r + 1; y++) {
      for (var x = c - 1; x <= c + 1; x++) {
        if (y < 0 || x < 0 || y >= H() || x >= W()) { continue; }
        let f = FC(y, x); s[f] += px(y, x); n[f] += 1;
      }
    }
    var out = vec3<i32>(0); let own = FC(r, c);
    for (var k = 0u; k < 3u; k++) { if (k != own && n[k] > 0) { out[k] = s[k] / n[k]; } }
    out[own] = px(r, c);
    return out;
  }
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    if (li < 3u) { atomicStore(&wgPeak[li], 0u); }
    workgroupBarrier();
    let c = i32(g.x); let r = i32(g.y);
    if (c < W() && r < H()) {
      var cam: vec3<i32>;
      if (r >= 5 && c >= 5 && r < H() - 5 && c < W() - 5) {
        var hm = vec2<u32>(0u);
        for (var y = r - 1; y <= r + 1; y++) {
          for (var x = c - 1; x <= c + 1; x++) {
            let h = homo[u32((y - i32(p.dispatch.w)) * W() + x)]; hm.x += h & 0xffu; hm.y += (h >> 8u) & 0xffu;
          }
        }
        if (hm.x != hm.y) { cam = rgbd(r, c, select(0u, 1u, hm.y > hm.x)); }
        else { cam = (rgbd(r, c, 0u) + rgbd(r, c, 1u)) >> vec3<u32>(1u); }
      } else { cam = border(r, c); }
      let camf = vec3<f32>(cam) * p.inv_range.xyz * p.wb.xyz;
      var aces = vec3<f32>(dot(p.m0.xyz, camf), dot(p.m1.xyz, camf), dot(p.m2.xyz, camf));
      let edgeColour = p.lensc.w > 0.;
      if (edgeColour) {
        let cameraLinear = vec3<f32>(cam) * p.inv_range.xyz;
        samples[u32(r*W()+c)] = max(cameraLinear.x,max(cameraLinear.y,cameraLinear.z)) / (p.thr.y/p.wb.y);
      }
      if (hasGain() && !edgeColour) { let t = turned(r, c); aces = aces * gain(f32(t.x), f32(t.y)); }
      if (hasGeometry() || edgeColour) {
        // The lens remap reads neighbours: keep ACEScg for the next pass.
        let i = u32(r * W() + c); outR[i] = aces.x; outG[i] = aces.y; outB[i] = aces.z;
      } else { finish(aces, r, c); }
    }
    workgroupBarrier();
    if (li < 3u) { atomicMax(&peaks[li], atomicLoad(&wgPeak[li])); }
  }`;


  // Step 13 keeps signed fractional DN at every interpolation. It shares the
  // LibRaw Lab quantization and homogeneity vote with Library,
  // but blends that vote by local structure in units of RAW noise.
  function floatAhdSources() {
    const input = COMMON + /* wgsl */ `
      @group(0) @binding(1) var mosaic: texture_2d<f32>;
      fn px(r: i32, c: i32) -> f32 {
        let phase = (r & 1)*2 + (c & 1);
        return min(textureLoad(mosaic,vec2i(c/2,r/2),0)[phase],65535.);
      }`;
    const green = input + /* wgsl */ `
      @group(0) @binding(2) var<storage, read_write> horizontal: array<f32>;
      @group(0) @binding(3) var<storage, read_write> vertical: array<f32>;
      @compute @workgroup_size(16, 16)
      fn main(@builtin(global_invocation_id) id: vec3u) {
        let c = i32(id.x); let r = i32(id.y);
        if (c < 2 || r < 2 || c >= W()-2 || r >= H()-2) { return; }
        let i = u32(r*W()+c);
        let v = px(r,c);
        if (FC(r,c) == 1u) { horizontal[i] = v; vertical[i] = v; return; }
        let l = px(r,c-1); let h = px(r,c+1);
        let u = px(r-1,c); let d = px(r+1,c);
        horizontal[i] = clamp(((l+v+h)*2.-px(r,c-2)-px(r,c+2))/4.,min(l,h),max(l,h));
        vertical[i] = clamp(((u+v+d)*2.-px(r-2,c)-px(r+2,c))/4.,min(u,d),max(u,d));
      }`;
    const interpolate = input + /* wgsl */ `
      @group(0) @binding(2) var<storage, read> horizontal: array<f32>;
      @group(0) @binding(10) var<storage, read> vertical: array<f32>;
      fn gd(r: i32, c: i32, d: u32) -> f32 {
        let i = u32(r*W()+c);
        return select(horizontal[i],vertical[i],d == 1u);
      }
      fn clip16(v: i32) -> i32 { return min(v,65535); }
      fn rgbd(r: i32, c: i32, d: u32) -> vec3f {
        let f = FC(r,c);
        let v = px(r,c);
        var out = vec3f(0);
        if (f == 1u) {
          let cb = FC(r+1,c);
          out[2u-cb] = min(v+(px(r,c-1)+px(r,c+1)-gd(r,c-1,d)-gd(r,c+1,d))/2.,65535.);
          out[cb] = min(v+(px(r-1,c)+px(r+1,c)-gd(r-1,c,d)-gd(r+1,c,d))/2.,65535.);
          out[1] = v;
        } else {
          let g = gd(r,c,d);
          let s = px(r-1,c-1)+px(r-1,c+1)+px(r+1,c-1)+px(r+1,c+1)
                  -gd(r-1,c-1,d)-gd(r-1,c+1,d)-gd(r+1,c-1,d)-gd(r+1,c+1,d);
          // Step 8 removed floorf, not the original diagonal +1.
          out[2u-f] = min(g+(s+1.)/4.,65535.);
          out[f] = v; out[1] = g;
        }
        return out;
      }`;
    const vote = interpolate + ahdLab("f32") + homogeneityBody();
    const output = interpolate + /* wgsl */ `
      @group(0) @binding(3) var<storage, read> homo: array<u32>;
      @group(0) @binding(4) var output: texture_storage_2d<rgba32float, write>;
      fn variance(v: f32, phase: i32) -> f32 {
        return p.raw_range[phase]*max(v,0.) + p.raw_black[phase] + 1./12.;
      }
      fn greenWeight(r: i32, c: i32) -> f32 {
        let phase = (r & 1)*2 + (c & 1);
        let m = px(r,c); let l = px(r,c-2); let h = px(r,c+2);
        let u = px(r-2,c); let d = px(r+2,c);
        let v = 4.*variance(m,phase);
        let x = abs(l+h-2.*m)/sqrt(v+variance(l,phase)+variance(h,phase));
        let y = abs(u+d-2.*m)/sqrt(v+variance(u,phase)+variance(d,phase));
        return smoothstep(1.,3.,max(abs(x-y),0.5*max(x,y)));
      }
      fn border(r: i32, c: i32) -> vec3f {
        var total = vec3f(0); var n = vec3f(0);
        for (var y = max(0,r-1); y <= min(H()-1,r+1); y++) {
          for (var x = max(0,c-1); x <= min(W()-1,c+1); x++) {
            let f = FC(y,x); total[f] += px(y,x); n[f] += 1.;
          }
        }
        var out = trunc(total/max(n,vec3f(1.)));
        out[FC(r,c)] = px(r,c);
        return out;
      }
      @compute @workgroup_size(16, 16)
      fn main(@builtin(global_invocation_id) id: vec3u) {
        let c = i32(id.x); let r = i32(id.y);
        if (c >= W() || r >= H()) { return; }
        var cam: vec3f;
        if (r >= 5 && c >= 5 && r < H()-5 && c < W()-5) {
          var hm = vec2u(0);
          for (var y = r-1; y <= r+1; y++) {
            for (var x = c-1; x <= c+1; x++) {
              let v = homo[u32(y*W()+x)];
              hm += vec2u(v & 255u,v >> 8u);
            }
          }
          var keep: f32;
          if (FC(r,c) == 1u) { keep = greenWeight(r,c); }
          else {
            keep = max(max(greenWeight(r,c-1),greenWeight(r,c+1)),
                       max(greenWeight(r-1,c),greenWeight(r+1,c)));
          }
          let a = rgbd(r,c,0u); let b = rgbd(r,c,1u);
          let average = (a+b)*0.5;
          let voted = select(select(a,b,hm.y>hm.x),average,hm.y==hm.x);
          cam = select(average+keep*(voted-average),voted,keep==1.);
        } else { cam = border(r,c); }
        let rgb = cam*p.inv_range.xyz*p.wb.xyz;
        textureStore(output,vec2i(c,r),vec4f(dot(p.m0.xyz,rgb),dot(p.m1.xyz,rgb),dot(p.m2.xyz,rgb),1.));
      }`;
    return [green, vote, output];
  }

  const EDGE_FINISH = COMMON + TURN + LENS + FINISHING + /* wgsl */ `
  @group(0) @binding(1) var<storage, read> inR: array<f32>;
  @group(0) @binding(2) var<storage, read> inG: array<f32>;
  @group(0) @binding(3) var<storage, read> inB: array<f32>;
  @compute @workgroup_size(16,16)
  fn main(@builtin(global_invocation_id) g0:vec3<u32>,@builtin(local_invocation_index) li:u32){
    let g=g0+vec3<u32>(0u,p.dispatch.y,0u);
    if(li<3u){atomicStore(&wgPeak[li],0u);}workgroupBarrier();
    let c=i32(g.x);let r=i32(g.y);
    if(c<W() && r<H()){
      let i=u32(r*W()+c);var value=vec3<f32>(inR[i],inG[i],inB[i]);
      if(hasGain()){let t=turned(r,c);value*=gain(f32(t.x),f32(t.y));}
      if(hasGeometry()){outR[i]=value.x;outG[i]=value.y;outB[i]=value.z;}
      else {finish(value,r,c);}
    }
    workgroupBarrier();if(li<3u){atomicMax(&peaks[li],atomicLoad(&wgPeak[li]));}
  }`;

  // Shared with Grade Deep Clean. Each caller supplies at() for its input.
  // Match CPU Lensfun's Keys bicubic taps and signed central 2x2 range.
  const LENS_REMAP = /* wgsl */ `
  fn keysWeights(t: f32) -> vec4<f32> {
    let s = 1.0 - t; let t2 = t * t; let s2 = s * s;
    return vec4<f32>((-0.75 * t) * s2, 1.0 + t2 * (1.25 * t - 2.25),
                     1.0 + s2 * (1.25 * s - 2.25), (-0.75 * s) * t2);
  }
  fn remapRow(k: i32, y: i32, cols: vec4<i32>) -> vec4<f32> {
    return vec4<f32>(at(k, y, cols.x), at(k, y, cols.y), at(k, y, cols.z), at(k, y, cols.w));
  }
  fn keysSum(w: vec4<f32>, v: vec4<f32>) -> f32 {
    return ((v.x * w.x + v.y * w.y) + v.z * w.z) + v.w * w.w;
  }
  fn remapSample(k: i32, t: vec2i, clampRinging: bool) -> f32 {
    let x = clamp(coordinate(k * 2, f32(t.x), f32(t.y)), 0.0, f32(OW() - 1));
    let y = clamp(coordinate(k * 2 + 1, f32(t.x), f32(t.y)), 0.0, f32(OH() - 1));
    let x0 = i32(floor(x)); let y0 = i32(floor(y));
    let x1 = min(x0 + 1, OW() - 1); let y1 = min(y0 + 1, OH() - 1);
    let cols = vec4<i32>(max(x0 - 1, 0), x0, x1, min(x0 + 2, OW() - 1));
    let wx = keysWeights(x - f32(x0)); let wy = keysWeights(y - f32(y0));
    let above = remapRow(k, max(y0 - 1, 0), cols);
    let top = remapRow(k, y0, cols);
    let bottom = remapRow(k, y1, cols);
    let below = remapRow(k, min(y0 + 2, OH() - 1), cols);
    let v = keysSum(wy, vec4<f32>(keysSum(wx, above), keysSum(wx, top),
                                 keysSum(wx, bottom), keysSum(wx, below)));
    if (!clampRinging) { return v; }
    return clamp(v, min(min(top.y, top.z), min(bottom.y, bottom.z)),
                    max(max(top.y, top.z), max(bottom.y, bottom.z)));
  }
  fn remapChannel(k: i32, t: vec2i) -> f32 {
    return remapSample(k, t, true);
  }`;

  const REMAP = COMMON + TURN + LENS + LENS_REMAP + finishingSource("(r - i32(p.dispatch.y))") + /* wgsl */ `
  @group(0) @binding(1) var<storage, read> inR: array<f32>;
  @group(0) @binding(2) var<storage, read> inG: array<f32>;
  @group(0) @binding(3) var<storage, read> inB: array<f32>;
  fn at(k: i32, fr: i32, fc: i32) -> f32 {
    let s = sensorOf(fr, fc); let i = u32(s.x * W() + s.y);
    if (k == 0) { return inR[i]; } else if (k == 1) { return inG[i]; }
    return inB[i];
  }
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g0: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let g = g0 + vec3<u32>(0u, p.dispatch.y, 0u);
    if (li < 3u) { atomicStore(&wgPeak[li], 0u); }
    workgroupBarrier();
    let c = i32(g.x); let r = i32(g.y);
    if (c < W() && r < H()) {
      let t = turned(r, c);
      var value = vec3<f32>(0.0);
      for (var k = 0; k < 3; k++) { value[k] = remapChannel(k, t); }
      finish(value, r, c);
    }
    workgroupBarrier();
    if (li < 3u) { atomicMax(&peaks[li], atomicLoad(&wgPeak[li])); }
  }`;

  // Pillow ImagingResample (BILINEAR, 32-bit float): horizontal then vertical.
  const REDUCE = /* wgsl */ `
  struct R { size: vec4<u32> };  // in length along the axis, out length, rows/cols across, axis (0 h, 1 v)
  @group(0) @binding(0) var<uniform> q: R;
  @group(0) @binding(1) var<storage, read> src: array<f32>;
  @group(0) @binding(2) var<storage, read_write> dst: array<f32>;
  @compute @workgroup_size(16, 16)
  fn main(@builtin(global_invocation_id) g: vec3<u32>) {
    let inLen = q.size.x; let outLen = q.size.y; let across = q.size.z;
    let o = g.x; let a = g.y;
    if (o >= outLen || a >= across) { return; }
    let scale = f32(inLen) / f32(outLen);
    let fs = max(scale, 1.0); let support = fs; let ss = 1.0 / fs;
    let center = (f32(o) + 0.5) * scale;
    let xmin = max(i32(center - support + 0.5), 0);
    let xmax = min(i32(center + support + 0.5), i32(inLen));
    var acc = 0.0; var ww = 0.0;
    for (var x = xmin; x < xmax; x++) {
      let t = abs((f32(x) - center + 0.5) * ss);
      let w = select(0.0, 1.0 - t, t < 1.0);
      var idx: u32;
      if (q.size.w == 0u) { idx = a * inLen + u32(x); } else { idx = u32(x) * across + a; }
      acc += w * src[idx]; ww += w;
    }
    var outIdx: u32;
    if (q.size.w == 0u) { outIdx = a * outLen + o; } else { outIdx = o * across + a; }
    dst[outIdx] = select(0.0, acc / ww, ww != 0.0);
  }`;

  // One device and one set of pipelines. Developments are exclusive: fitting
  // in memory does not mean two photos can share GPU bandwidth at full speed.
  const gpuFailures=new Map(),gpuRejectedWork=new Set(),activeGpuWorks=new Map(),decodedSources=new Map();
  const decodedBytes=()=>[...decodedSources.values()].reduce((n,v)=>n+v.body.byteLength,0);
  function dropDecoded(key){const value=decodedSources.get(key);if(!value)return;decodedSources.delete(key);clearInterval(value.renewal);return fetch('/api/library/live-source/'+value.token,{method:'DELETE'}).catch(()=>{});}
  root.HDRLibraryRAM?.register('decoded-source','sharp',decodedBytes,target=>{for(const key of decodedSources.keys()){if(decodedBytes()<=target)break;dropDecoded(key);}});
  let shared = null, storageLimit = 0;
  async function hardwareAdapter() {
    if (!navigator.gpu) throw Object.assign(new Error("WebGPU is unavailable."),{gpuUnavailable:true});
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) throw Object.assign(new Error("No WebGPU adapter."),{gpuUnavailable:true});
    if (adapter.isFallbackAdapter || /swiftshader|llvmpipe|lavapipe|software rasterizer/i.test(
      [adapter.info?.vendor, adapter.info?.architecture, adapter.info?.device, adapter.info?.description].join(" ")))
      throw Object.assign(new Error("No hardware GPU is available."),{gpuUnavailable:true});
    return adapter;
  }
  async function sourceStorageLimit() {
    if (!storageLimit) storageLimit=(await hardwareAdapter()).limits.maxStorageBufferBindingSize;
    return storageLimit || null;
  }
  async function gpu(beforeNext = async () => {}) {
    if (shared) return shared;
    shared = (async () => {
      const adapter = await hardwareAdapter();
      const device = await adapter.requestDevice({ requiredFeatures:adapter.features.has("timestamp-query") ? ["timestamp-query"] : [], requiredLimits: {
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
        maxBufferSize: adapter.limits.maxBufferSize,
        maxStorageBuffersPerShaderStage: Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage) } });
      const errors = [];
      device.addEventListener("uncapturederror", event => errors.push(event.error.message));
      const state = {lost:false};
      device.lost.then(() => {
        state.lost=true; shared = null;
        for(const [key,work] of activeGpuWorks)if(work.state===state){work.lossCounted=true;gpuFailures.set(key,(gpuFailures.get(key)||0)+1);}
        releaseNative();
        root.HDRLibraryGrants?.gpuLost();
      });
      return { device, pipelines: {}, errors, state, compilation: new Map() };
    })();
    try { return await shared; } catch (error) { shared = null; throw error; }
  }

  async function retireIdleDevice(device) {
    const owner = shared;
    if (!owner || activeGpuWorks.size || (await owner).device !== device) return;
    await device.queue.onSubmittedWorkDone().catch(() => {});
    if (shared !== owner || activeGpuWorks.size) return;
    device.destroy();
    await device.lost;
  }

  async function preparePipelines(context, beforeNext = async () => {}, names = null) {
    const {device,pipelines,compilation}=context;
    const codes={ NORMALIZE, NORMALIZE_CLEAN, DILATE, RESIDUAL, REPAIR, GREEN, HOMOGENEITY, COMBINE, EDGE_FINISH, REMAP, REDUCE };
    for(const name of names || Object.keys(codes).filter(name => name !== "NORMALIZE_CLEAN")) {
      await beforeNext();
      if(pipelines[name])continue;
      if(!compilation.has(name))compilation.set(name,device.createComputePipelineAsync({layout:"auto",compute:{module:device.createShaderModule({code:codes[name]}),entryPoint:"main"}})
        .then(value=>pipelines[name]=value).catch(error=>{compilation.delete(name);throw error;}));
      await compilation.get(name);
    }
    return pipelines;
  }

  // Python's round(): halves go to the even neighbour (Pillow sizes come from it).
  function pyRound(value) {
    const floor = Math.floor(value), diff = value - floor;
    if (diff > 0.5) return floor + 1;
    if (diff < 0.5) return floor;
    return floor % 2 === 0 ? floor : floor + 1;
  }
  // reduce_picture's size, in sensor orientation (a 90 degree turn swaps the axes).
  function reducedSize(meta, edge) {
    const turned = meta.flip === 5 || meta.flip === 6;
    const outH = turned ? meta.width : meta.height, outW = turned ? meta.height : meta.width;
    const scale = Math.min(1, edge / Math.max(outH, outW));
    const h = Math.max(1, pyRound(outH * scale)), w = Math.max(1, pyRound(outW * scale));
    return turned ? [w, h] : [h, w];
  }

  // numpy.quantile (linear) of one interleaved channel, by selection instead of a full sort.
  function select(values, k) {
    let left = 0, right = values.length - 1;
    while (right > left) {
      const pivot = values[(left + right) >> 1];
      let i = left, j = right;
      while (i <= j) {
        while (values[i] < pivot) i++;
        while (values[j] > pivot) j--;
        if (i <= j) { const t = values[i]; values[i] = values[j]; values[j] = t; i++; j--; }
      }
      if (k <= j) right = j; else if (k >= i) left = i; else break;
    }
    return values[k];
  }
  function quantile(samples, channel, q) {
    let n = 0; const values = new Float32Array(samples.length / 3);
    for (let i = 0; i < values.length; i++) { const v = samples[i * 3 + channel]; if (v >= 0) values[n++] = v; }
    if (!n) return 0;
    const kept = values.subarray(0, n);
    const position = (n - 1) * q, lo = Math.floor(position), hi = Math.ceil(position);
    const low = select(kept, lo);
    let high = low;
    if (hi !== lo) { high = Infinity; for (let i = lo + 1; i < n; i++) if (kept[i] < high) high = kept[i]; }
    return low + (high - low) * (position - lo);
  }

  // The developed picture as library_gpu_raw.unframe reads it: a 4-byte header
  // length, the JSON header padded to 4 bytes, then the planes. One contiguous
  // buffer is copied once here and transferred to the upload worker; a Blob body
  // would be streamed for a second through Electron's browser process instead.
  function handoffBody(header, planes) {
    const text = new TextEncoder().encode(JSON.stringify(header));
    const prefix = new Uint8Array(4 + text.length + ((4 - ((4 + text.length) % 4)) % 4)).fill(32);
    new DataView(prefix.buffer).setUint32(0, prefix.length - 4, true);
    prefix.set(text, 4);
    const body = new Uint8Array(prefix.byteLength + planes.reduce((n, plane) => n + plane.byteLength, 0));
    body.set(prefix);
    let at = prefix.byteLength;
    for (const plane of planes) { body.set(new Uint8Array(plane), at); at += plane.byteLength; }
    return body.buffer;
  }

  // Full-size detail planes stay on the GPU until the upload, then leave in
  // bounded bands. Reading whole planes first held a second full-size copy
  // in this window while the backend admitted its own (November 5: a 48 MP
  // zoom reached 5.1 GB against the 4.4 GB limit). Bytes are unchanged.
  const READBACK_BAND = 64 * 1024 * 1024;
  // A plane kept on the GPU: the caller owns and destroys its buffer.
  const keptPlane = (gpuBuffer, device, byteLength) => ({ gpuBuffer, device, byteLength });
  const destroyKept = reduced => { for (const picture of Object.values(reduced || {})) if (!picture.retained) for (const plane of picture.planes || []) plane?.gpuBuffer?.destroy(); };
  const nativeHealthPipelines = new WeakMap();
  // Keep the existing RAW empty-channel guard before first presentation,
  // without downloading a full plane merely to count its zero samples.
  async function checkNativePlanes(picture, check) {
    const device=picture.planes[0].device;
    let pipeline=nativeHealthPipelines.get(device);
    if(!pipeline){
      const module=device.createShaderModule({code:`
        struct P { count:u32, channel:u32, pad:vec2<u32> };
        @group(0) @binding(0) var<uniform> p:P;
        @group(0) @binding(1) var<storage,read> source:array<u32>;
        @group(0) @binding(2) var<storage,read_write> zeros:array<atomic<u32>>;
        @compute @workgroup_size(256)
        fn main(@builtin(global_invocation_id) g:vec3<u32>){
          let i=g.x+g.y*65535u*256u;
          if(i<p.count && source[i]==0u){atomicAdd(&zeros[p.channel],1u);}
        }`});
      pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
      nativeHealthPipelines.set(device,pipeline);
    }
    check?.("raw-native-validation");
    const params=device.createBuffer({size:768,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
    const zeros=device.createBuffer({size:12,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
    const readback=device.createBuffer({size:12,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    try{
      const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);
      picture.planes.forEach((plane,c)=>{
        const count=plane.byteLength/4,groups=Math.ceil(count/256);
        device.queue.writeBuffer(params,c*256,new Uint32Array([count,c,0,0]));
        pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
          {binding:0,resource:{buffer:params,offset:c*256,size:16}},
          {binding:1,resource:{buffer:plane.gpuBuffer}}, {binding:2,resource:{buffer:zeros}}]}));
        pass.dispatchWorkgroups(Math.min(65535,groups),Math.ceil(groups/65535));
      });
      pass.end();encoder.copyBufferToBuffer(zeros,0,readback,0,12);device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ);
      const counts=new Uint32Array(readback.getMappedRange());
      for(let c=0;c<3;c++)if(counts[c]>=picture.planes[c].byteLength/4*.99){
        throw Object.assign(Error(`GPU development returned an empty ${['red','green','blue'][c]} channel at 100000.`),{gpuMemory:true,emptyChannel:true});
      }
    }finally{if(readback.mapState==='mapped')readback.unmap();params.destroy();zeros.destroy();readback.destroy();}
  }
  async function writePlane(plane, write, check) {
    if (!plane.gpuBuffer) {
      for (let at = 0; at < plane.byteLength; at += READBACK_BAND) await write(plane.slice(at, Math.min(plane.byteLength, at + READBACK_BAND)));
      return;
    }
    const { device, gpuBuffer, byteLength } = plane, band = Math.min(byteLength, READBACK_BAND);
    const staging = device.createBuffer({ size: band, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    try {
      for (let at = 0; at < byteLength; at += band) {
        check?.("raw-readback");
        const size = Math.min(band, byteLength - at);
        const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(gpuBuffer, at, staging, 0, size); device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ, 0, size);
        const bytes = staging.getMappedRange(0, size).slice(0); staging.unmap();
        await write(bytes);
      }
    } finally { staging.destroy(); }
  }
  // Streams the framed scene (header part first) to the backend's admitted
  // receiving buffer. Answers like HDRLibraryUpload.send.
  async function sendStreamed(url, parts, signal, checkEmpty, path) {
    const total = parts.reduce((n, part) => n + part.byteLength, 0);
    const stream = root.HDRLibraryUpload.stream(url, { total, headers: { "Content-Type": "application/octet-stream" }, signal });
    const write = async bytes => {
      const answer = await stream.write(bytes);
      if (!answer.ok) throw Object.assign(Error(answer.text || "Library request failed."), { answer });
    };
    try {
      await stream.open();
      for (const [index, part] of parts.entries()) {
        let zero = 0, count = 0;
        await writePlane(part, async bytes => {
          if (checkEmpty && index > 0) { const bits = new Uint32Array(bytes); count += bits.length; for (let k = 0; k < bits.length; k++) if (bits[k] === 0) zero++; }
          await write(bytes);
        },stage=>root.HDRLibraryForeground?.check(stage,path));
        // The same empty-channel guard as reduced RAW pictures (see developRaw).
        if (checkEmpty && index > 0 && count && zero >= count * 0.99) {
          const channel = ["red", "green", "blue"][(index - 1) % 3];
          root.HDRLibraryStopwatch?.("picture_development_empty_channel", { path, edge: 100000, channel });
          throw Object.assign(Error(`GPU development returned an empty ${channel} channel at 100000.`), { gpuMemory: true, emptyChannel: true });
        }
      }
      return await stream.end();
    } catch (error) {
      stream.cancel();
      if (error.answer) return error.answer;
      throw error;
    }
  }

  function preTcaWindows(w, h, flip) {
    const turned = flip === 5 || flip === 6;
    const [width, height] = turned ? [h,w] : [w,h];
    const full = width*height <= 1024**2;
    const tw = full ? width : Math.min(width,256), th = full ? height : Math.min(height,256);
    const count = full ? 1 : 4;
    const windows = [];
    for (let i=0;i<count;i++) for (let j=0;j<count;j++) {
      const x=Math.floor(j*(width-tw)/3), y=Math.floor(i*(height-th)/3);
      const rect = flip === 3 ? [w-x-tw,h-y-th,tw,th] :
        flip === 5 ? [w-y-th,x,th,tw] : flip === 6 ? [y,h-x-tw,th,tw] : [x,y,tw,th];
      windows.push({rect,edges:[y===0,y+th===height,x===0,x+tw===width]});
    }
    return {width:tw,height:th,windows};
  }

  async function measurePreTca(device, planes, meta, budget, own, release, signal, observe, check) {
    const {width:w,height:h,flip}=meta;
    const description=preTcaWindows(w,h,flip);
    const {width:tw,height:th,windows}=description, area=tw*th, bytes=area*windows.length*4;
    const measurement=root.HDRDenoiseMeasurement;
    const pixels=new Float32Array(bytes); // RGBA, in Grade's oriented window order.
    const gain=Math.fround(meta.calibration_gain);
    // Use ordinary GPU copies from the vignetted planes. Only the sample
    // windows cross to the host, without a new shader or full-frame readback.
    const staging=own(device.createBuffer({size:bytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}));
    try {
      for(let ch=0;ch<3;ch++) {
        signal?.throwIfAborted();
        const encoder=device.createCommandEncoder();
        for(const [index,{rect:[x,y,rw,rh]}] of windows.entries()) {
          for(let row=0;row<rh;row++) encoder.copyBufferToBuffer(planes[ch],((y+row)*w+x)*4,
            staging,(index*area+row*rw)*4,rw*4);
        }
        check?.("raw-noise-sample");
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const input=new Float32Array(staging.getMappedRange());
        for(let i=0;i<windows.length;i++) for(let y=0;y<th;y++) for(let x=0;x<tw;x++) {
          const at=flip===3 ? (th-1-y)*tw+tw-1-x : flip===5 ? x*th+th-1-y :
            flip===6 ? (tw-1-x)*th+y : y*tw+x;
          const dest=(i*area+y*tw+x)*4;
          pixels[dest+ch]=input[i*area+at]*gain;
          if(ch===0)pixels[dest+3]=1;
        }
        staging.unmap();
      }
    } finally {release(staging);}
    const result=await measurement.measure(device,
      {...description,version:measurement.version,calibration:meta.pre_tca_calibration},
      pixels,budget,signal,observe);
    signal?.throwIfAborted();
    return result.model;
  }

  async function developRaw({ mosaic, meta, joinSizes, preview = false, lensData = null, edges = Object.keys(meta.reduced_sizes_sensor || {}).map(Number), syncStages = false, beforeSubmit = null, memoryBudget = Infinity, signal = null, context = null, keepNative = false }) {
    const sharedContext = context || await gpu();
    await preparePipelines(sharedContext, beforeSubmit?.local);
    const cleanup = !meta.pixel_cleanup_applied && meta.raw_import_settings?.pixel_cleanup?.remove_hot_pixels && meta.pixel_cleanup;
    if (cleanup) await preparePipelines(sharedContext, beforeSubmit?.local, ["NORMALIZE_CLEAN"]);
    const { device, pipelines, errors } = sharedContext;
    const errorStart = errors.length;
    const w = meta.width, h = meta.height, n = w * h;
    const cw = Math.ceil(w / 3), chh = Math.ceil(h / 3);
    const turned = meta.flip === 5 || meta.flip === 6;
    const outW = turned ? h : w, outH = turned ? w : h;
    const st = meta.sample_stride, sw = Math.ceil(outW / st), sh = Math.ceil(outH / st);
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const owned = new Set(), kept = []; let liveBytes = 0, peakBytes = 0, done = false;
    const own = buffer => { owned.add(buffer); liveBytes += buffer.size; peakBytes = Math.max(peakBytes, liveBytes); return buffer; };
    const release = buffer => { if (owned.delete(buffer)) { liveBytes -= buffer.size; buffer.destroy(); } };
    const make = bytes => {
      const size = Math.max(4, Math.ceil(bytes / 4) * 4);
      if (size > device.limits.maxStorageBufferBindingSize || size > device.limits.maxBufferSize) throw Error("GPU RAW buffer exceeds this device's storage limit.");
      if (liveBytes + size > memoryBudget) throw Error("GPU RAW development exceeds the reserved memory budget.");
      return own(device.createBuffer({ size, usage }));
    };
    const timings = {}; let mark = performance.now();
    const stage = async name => { if (syncStages) await device.queue.onSubmittedWorkDone(); const now = performance.now(); timings[name] = (timings[name] || 0) + now - mark; mark = now; };
    try {
      beforeSubmit?.local?.("raw-setup");
      const params = new ArrayBuffer(22 * 16);
      const u32 = new Uint32Array(params), f32 = new Float32Array(params);
      const setU = (slot, values) => values.forEach((v, k) => { u32[slot * 4 + k] = v; });
      const setF = (slot, values) => values.forEach((v, k) => { f32[slot * 4 + k] = v; });
      setU(0, [w, h, meta.flip, st]); setU(1, [cw, chh, outW, sw]);
      setU(2, meta.cfa_rgb); setU(3, meta.cfa_raw);
      setF(4, meta.raw_black); setF(5, meta.raw_white.map((v, k) => v - meta.raw_black[k]));
      setF(6, meta.wb); setF(7, meta.wb.map(v => v * meta.threshold)); setF(8, [0, 0, 0]);
      setF(9, meta.rgb_white.map((v, k) => Math.fround(1 / (v - meta.rgb_black[k]))));
      meta.camera_to_acescg.forEach((row, k) => setF(10 + k, row));
      meta.xyz_cam.forEach((row, k) => setF(13 + k, row));
      meta.acescg_to_bt2020.forEach((row, k) => setF(16 + k, row));
      const lens = lensData && meta.lens_grid;
      const edgeHighlight = meta.raw_import_settings?.highlight_reconstruction;
      const edgeColour = edgeHighlight?.enabled && edgeHighlight.method === "edge_colour_v1";
      const lensFlags = lens ? (lens.gain_width ? 1 : 0) | (lens.coordinate_width ? 2 : 0) : 0;
      setF(19, [meta.calibration_gain, lensFlags, lens?.gain_width || 2, lens?.gain_height || 2]);
      setF(20, [lens?.coordinate_width || 2, lens?.coordinate_height || 2, (lens?.gain_width || 0) * (lens?.gain_height || 0), edgeColour ? 1 : 0]);
      const uniform = device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      own(uniform);
      device.queue.writeBuffer(uniform, 0, params);

      let cleanupUniform = null;
      if (cleanup) {
        const values = new Float32Array([
          ...cleanup.noise.map(phase => phase.a), ...cleanup.noise.map(phase => phase.b),
          ...cleanup.spans.map(span => Math.fround(1 / span)), ...cleanup.thresholds,
        ]);
        cleanupUniform = own(device.createBuffer({size: values.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST}));
        device.queue.writeBuffer(cleanupUniform, 0, values);
      }

      const mosaicBuf = make(n * 2);
      const whole = Math.floor(mosaic.byteLength / 4) * 4;
      await uploadBuffer(device,mosaicBuf,mosaic,whole,signal,beforeSubmit?.local);
      beforeSubmit?.local?.();
      if (whole < mosaic.byteLength) { const tail = new Uint8Array(4); tail.set(mosaic.subarray(whole)); device.queue.writeBuffer(mosaicBuf, whole, tail); }
      await stage("upload");

      const norm = make(n * 4), ints = make(n * 4), clip = make(Math.ceil(n / 32) * 4);
      const coarse = make(cw * chh * 4), dilated = make(cw * chh * 4), counts = make(16);
      const wgX = Math.ceil(w / 16), wgY = Math.ceil(h / 16);
      const partials = make(wgX * wgY * 6 * 4);
      // Check the permit before each submission. Use full passes except for
      // the preview strips that bound demosaic and lens scratch.
      const run = async (name, entries, x, y, dispatch = [0, 0, 0, 0]) => {
        const pipe = pipelines[name];
        const group = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: entries.flatMap((value, binding) =>
          value ? [{ binding, resource: value.buffer ? value : { buffer: value } }] : []) });
        if (beforeSubmit) await beforeSubmit();
        beforeSubmit?.local?.("raw-"+name.toLowerCase());
        if (name !== "REDUCE") device.queue.writeBuffer(uniform, 21 * 16, new Uint32Array(dispatch));
        const encoder = device.createCommandEncoder(); const pass = encoder.beginComputePass();
        pass.setPipeline(pipe); pass.setBindGroup(0, group); pass.dispatchWorkgroups(x, y); pass.end();
        device.queue.submit([encoder.finish()]);
        // One fence per pass keeps passes from piling up (the approved GPU
        // estimate is a peak, not a running total); per-band fencing was the
        // part that cost hundreds of waits per photo.
        if (beforeSubmit) await device.queue.onSubmittedWorkDone();
      };
      const read = async (buffer, bytes) => {
        beforeSubmit?.local?.("raw-statistics-readback");
        if (liveBytes + bytes > memoryBudget) throw Error("GPU RAW readback exceeds the reserved memory budget.");
        const staging = own(device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
        const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(buffer, 0, staging, 0, bytes); device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ); const copy = staging.getMappedRange().slice(0); release(staging); return copy;
      };

      await run(cleanup ? "NORMALIZE_CLEAN" : "NORMALIZE", [uniform, mosaicBuf, norm, ints, clip, coarse, counts, cleanupUniform], wgX, wgY);
      if (cleanupUniform) { await device.queue.onSubmittedWorkDone(); release(cleanupUniform); }
      const clipped = new Uint32Array(await read(counts, 16)).slice(0, 3);
      let chroma = [0, 0, 0];
      if (clipped.some(v => v > 0)) {
        await run("DILATE", [uniform, coarse, dilated], Math.ceil(cw / 16), Math.ceil(chh / 16));
        await run("RESIDUAL", [uniform, norm, dilated, partials], wgX, wgY);
        const sums = new Float32Array(await read(partials, wgX * wgY * 6 * 4));
        const total = [0, 0, 0, 0, 0, 0];
        for (let k = 0; k < sums.length; k += 6) for (let j = 0; j < 6; j++) total[j] += sums[k + j];
        // raw_import keeps a correction only with more than 100 nearby samples.
        chroma = [0, 1, 2].map(k => total[3 + k] > 100 ? Math.fround(total[k] / total[3 + k]) : 0);
        setF(8, chroma); device.queue.writeBuffer(uniform, 0, params);
        await run("REPAIR", [uniform, norm, clip, ints], wgX, wgY);
      }
      await stage("highlights");
      await device.queue.onSubmittedWorkDone();
      for (const buffer of [mosaicBuf, norm, clip, coarse, dilated, counts, partials]) release(buffer);

      // Only the Library preview uses strips. COMBINE reads votes one row
      // away. A vote reads green up to two rows away. Pad each dependency
      // by one 16-row workgroup and keep sensor coordinates for all maths.
      const rows = preview && h > 576 ? 512 : h;
      const greenBytes = Math.min(h, rows + 64) * w * 4;
      const greenHorizontal = make(greenBytes), greenVertical = make(greenBytes);
      const homo = make(Math.min(h, rows + 32) * w * 4);
      // LibRaw builds this table once in float32. GPU pow approximations can
      // change the integer Lab votes and choose the other demosaic direction.
      const table = new Float32Array(65536), f = Math.fround;
      for (let i = 0; i < table.length; i++) {
        const x = f(i / 65535);
        table[i] = x > f(0.008856) ? Math.pow(x, f(1 / 3)) : f(f(f(7.787) * x) + f(16 / 116));
      }
      const labTable = make(table.byteLength);
      device.queue.writeBuffer(labTable, 0, table);
      const planes = [];
      const peaks = make(16); let samples = make((edgeColour ? Math.max(n, sw * sh * 3) : sw * sh * 3) * 4);
      const grid = make(lens ? lensData.byteLength : 4);
      if (lens) device.queue.writeBuffer(grid, 0, lensData.buffer, lensData.byteOffset, lensData.byteLength);
      for (let row = 0; row < h; row += rows) {
        const end = Math.min(h, row + rows);
        const voteRow = Math.max(0, row - 16), greenRow = Math.max(0, row - 32);
        const groups = (start, padding) => Math.ceil((Math.min(h, end + padding) - start) / 16);
        await run("GREEN", [uniform, ints, greenHorizontal, greenVertical], wgX, groups(greenRow, 32), [0, greenRow, greenRow, 0]);
        await run("HOMOGENEITY", [uniform, ints, greenHorizontal, homo, labTable, null, null, null, null, null, greenVertical],
          wgX, groups(voteRow, 16), [0, voteRow, greenRow, voteRow]);
        if (end === h) { await device.queue.onSubmittedWorkDone(); release(labTable); }
        await stage("demosaic");
        if (!row) planes.push(make(n * 4), make(n * 4), make(n * 4));
        await run("COMBINE", [uniform, ints, greenHorizontal, homo, ...planes, peaks, samples, grid, greenVertical],
          wgX, groups(row, 0), [0, row, greenRow, voteRow]);
        if (end < h) await stage("combine_colour_measure");
      }
      await device.queue.onSubmittedWorkDone();
      for (const buffer of [ints, greenHorizontal, greenVertical, homo]) release(buffer);
      let edgeDiagnostics = null;
      if (edgeColour) {
        await stage("camera_colour");
        edgeDiagnostics = await root.HDREdgeColour.reconstruct({device, planes, ratio:samples,
          width:w,height:h,expand:edgeHighlight.edge_colour_expand_percent,
          toBT:meta.acescg_to_bt2020,fromBT:meta.bt2020_to_acescg,make,release,read,
          beforeSubmit:beforeSubmit || (async()=>{})});
        if(edgeDiagnostics.planes !== planes){for(const b of planes)release(b);planes.splice(0,3,...edgeDiagnostics.planes);}
        delete edgeDiagnostics.planes;
        Object.assign(edgeDiagnostics,{renderer:"gpu",algorithm_version:"hdr-finisher-edge-colour-v1",
          stage:"acescg_after_camera_conversion_before_lens_correction",expand_percent:edgeHighlight.edge_colour_expand_percent});
        release(samples); samples=make(sw*sh*3*4);
        const finished=[make(n*4),make(n*4),make(n*4)];
        await run("EDGE_FINISH",[uniform,...planes,...finished,peaks,samples,grid],wgX,wgY);
        await device.queue.onSubmittedWorkDone();
        for(const b of planes)release(b);planes.splice(0,3,...finished);
        await stage("edge_colour");
      }
      let preTcaNoiseModel;
      if ((lensFlags & 2) && lens.active_tca && meta.pre_tca_calibration && Math.min(w,h)>=16) {
        if (beforeSubmit) await beforeSubmit();
        if (liveBytes + Math.min(n,1024**2)*4 > memoryBudget) throw Error("GPU RAW TCA samples exceed the reserved memory budget.");
        preTcaNoiseModel=await measurePreTca(device,planes,meta,memoryBudget-liveBytes,own,release,signal,
          bytes=>{peakBytes=Math.max(peakBytes,liveBytes+bytes);},beforeSubmit?.local);
      }
      // Lens correction needs all source neighbours. Its output only needs
      // complete rows for the horizontal filter. Keep full planes for repairs,
      // native detail or when the intermediates would cost more than the result.
      const reduce = async (src, dst, inLen, outLen, across, axis) => {
        const settings = own(device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
        device.queue.writeBuffer(settings, 0, new Uint32Array([inLen, outLen, across, axis]));
        await run("REDUCE", [settings, src, dst], Math.ceil(outLen / 16), Math.ceil(across / 16));
        release(settings);
      };
      const horizontal = new Map();
      if (preview && (lensFlags & 2) && !meta.repairs?.length && rows < h) {
        joinSizes?.();
        const widths = edges.map(edge => reducedSize(meta, edge)[1]);
        if (w * rows + h * widths.reduce((a,b) => a+b, 0) < n) {
          const strip = planes.map(() => make(w * rows * 4));
          edges.forEach((edge,i) => horizontal.set(edge, planes.map(() => make(h * widths[i] * 4))));
          for (let row = 0; row < h; row += rows) {
            const count = Math.min(rows, h - row);
            await run("REMAP", [uniform, ...planes, ...strip, peaks, samples, grid],
              wgX, Math.ceil(count / 16), [0, row, 0, 0]);
            await stage("lens");
            for (const [edge, mid] of horizontal) {
              const rw = reducedSize(meta, edge)[1];
              // Each strip starts on a 512-row boundary, so even odd widths
              // meet the storage binding alignment of 256 bytes.
              for (let k = 0; k < 3; k++)
                await reduce(strip[k], {buffer:mid[k], offset:row * rw * 4}, w, rw, count, 0);
            }
            await stage("reduce");
          }
          await device.queue.onSubmittedWorkDone();
          strip.forEach(release);
          planes.forEach(release);
        }
      }
      if ((lensFlags & 2) && !horizontal.size) {
        // Lens geometry reads neighbours, so it runs as its own pass.
        const corrected = [make(n * 4), make(n * 4), make(n * 4)];
        await run("REMAP", [uniform, ...planes, ...corrected, peaks, samples, grid], wgX, wgY);
        await stage("lens");
        await device.queue.onSubmittedWorkDone();
        for (const buffer of planes) release(buffer);
        planes.splice(0, 3, ...corrected);
      }
      await stage("combine_colour_measure");

      if(meta.repairs?.length){
        root.HDRLibraryScenes?.stage(meta.path,"Replaying saved repairs");
        const repaired=await root.HDRLibraryRetouch({device,repairDevice:sharedContext.baseDevice||device,meta,planes,make,release,read,
          budget:()=>memoryBudget-liveBytes,permit:beforeSubmit|| (async()=>{}),signal,peaks,samples,timings});
        planes.forEach(release);planes.splice(0,3,...repaired);await stage("retouch");
      }
      // Freeze joined sizes at the first reduction. Later demand is handled
      // by the existing extra-size pass under the same source grant.
      if (!horizontal.size) joinSizes?.();
      const reduced = {};
      for (const edge of edges) {
        const [rh, rw] = reducedSize(meta, edge);
        reduced[edge] = { height: rh, width: rw, planes: [] };
        for (let k = 0; k < 3; k++) {
          const mid = horizontal.get(edge)?.[k] ?? make(h * rw * 4), out = make(rh * rw * 4);
          if (!horizontal.size) await reduce(planes[k], mid, w, rw, h, 0);
          await reduce(mid, out, h, rh, rw, 1);
          await device.queue.onSubmittedWorkDone();
          release(mid);
          reduced[edge].planes.push(out);
        }
      }
      await stage("reduce");
      await device.queue.onSubmittedWorkDone();
      for (const buffer of planes) release(buffer);
      for (const edge of Object.keys(reduced)) {
        const r = reduced[edge];
        r.planes = keepNative && Number(edge) === 100000
          ? r.planes.map(buffer => { owned.delete(buffer); liveBytes -= buffer.size; kept.push(buffer); return keptPlane(buffer, sharedContext.baseDevice || device, r.height * r.width * 4); })
          : await Promise.all(r.planes.map(buffer => read(buffer, r.height * r.width * 4)));
      }
      // A real photo never has a colour channel that is (almost) all exact zero.
      // One that does means a GPU step silently wrote nothing (November 1: teal
      // and black 42 MP thumbnails). "Almost": faulty VRAM can sprinkle a
      // few stray values into the empty channel. Real photos peak near 29% zero
      // (crushed blacks). Treat it like a GPU memory failure: retry, then CPU.
      for (const [edge, r] of Object.entries(reduced)) r.planes.forEach((plane, c) => {
        if (plane.gpuBuffer) return; // checked while streaming (sendStreamed)
        const bits = new Uint32Array(plane); let zero = 0;
        for (let k = 0; k < bits.length; k++) if (bits[k] === 0) zero++;
        if (zero < bits.length * 0.99) return;
        const channel = ["red", "green", "blue"][c];
        root.HDRLibraryStopwatch?.("picture_development_empty_channel", {path: meta.path, edge: Number(edge), channel});
        throw Object.assign(Error(`GPU development returned an empty ${channel} channel at ${edge}.`), {gpuMemory: true, emptyChannel: true});
      });
      const peakValues = new Float32Array(await read(peaks, 16));
      const sampleData = new Float32Array(await read(samples, sw * sh * 3 * 4));
      await stage("readback");
      if (errors.length > errorStart) throw new Error(errors.slice(errorStart).join("\n"));
      done = true;
      return { timings, memory_peak_bytes: peakBytes, edge_diagnostics:edgeDiagnostics, preTcaNoiseModel, errors: errors.slice(errorStart), clipped: [...clipped], chroma,
        peaks: { peak: peakValues[0], peak_luma: peakValues[1], peak_bt2020: peakValues[2] },
        samples: sampleData, sampleShape: [sh, sw], reduced };
    } finally {
      await device.queue.onSubmittedWorkDone().catch(() => {});
      for (const buffer of [...owned]) release(buffer);
      if (!done) for (const buffer of kept) buffer.destroy();
    }
  }

  function enabled() {
    try { if (root.localStorage?.getItem("library-gpu-raw") === "off") return false; } catch { /* storage may be blocked */ }
    return !!root.navigator?.gpu;
  }

  const wait = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Cancelled", "AbortError"));
    const stop = () => { clearTimeout(timer); reject(new DOMException("Cancelled", "AbortError")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });

  // A camera RAW grid thumbnail: the backend unpacks the sensor, this window
  // develops it on the GPU, the backend stores it where Grade's CPU development
  // would. Resolves null when the photo keeps the CPU route. An edited photo
  // (savedGradeOnly) answers with its saved-grade picture or a wait.
  function allocationScope(context){
    const pending=[],failures=[];
    const device=new Proxy(context.device,{get(target,key){
      if(key==='createBuffer'||key==='createTexture')return descriptor=>{
        target.pushErrorScope('out-of-memory');
        try{return target[key](descriptor);}
        finally{pending.push(target.popErrorScope().then(error=>{if(error)failures.push(error.message);}));}
      };
      const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
    }});
    return {context:{...context,device,baseDevice:context.device,errors:[]},async check(){
      await Promise.all(pending.splice(0));
      if(failures.length)throw Object.assign(Error('GPU out of memory: '+failures.join('; ')),{gpuUnavailable:true,gpuMemory:true});
    }};
  }
  // `consume` runs inside this development's GPU lease with full-size planes
  // still on the GPU, so their memory stays reserved until they are uploaded.
  async function scheduledDevelopment({mosaic, meta, lensData, edges, sharedJob, background = false, syncStages = false, importance = () => 30, grant = null, consume = null}, signal) {
    // Keep the approved reservation; requesting fewer products must not remove
    // headroom used by full-source RGB preparation. Only development is tiered.
    let retained = false;
    // This path schedules Library camera work, not Grade/delivery's shared kernels.
    const local=stage=>root.HDRLibraryForeground?.check(stage,meta.path);
    const id = crypto.randomUUID(), bytes = rawBudget(meta, edges.includes(100000) ? [100000] : [640,2560,...edges]);
    const highlight = meta.raw_import_settings?.highlight_reconstruction;
    const edgeColour = !meta.rgb && highlight?.enabled && highlight.method === "edge_colour_v1";
    const canonical=value=>Array.isArray(value) ? value.map(canonical) : value && typeof value==='object'
      ? Object.fromEntries(Object.keys(value).sort().map(name=>[name,canonical(value[name])])) : value;
    const keyFor=sizes=>JSON.stringify(canonical([meta.path,meta.identity,meta.failure_revision,meta.source_quality,
      meta.raw_import_settings,meta.repairs,[...sizes].sort((left,right)=>left-right)]));
    let key=keyFor(edges);
    // GPU failure rule (master PRD, November 6): work that already failed on the
    // GPU this session goes straight to the CPU; other work keeps the GPU.
    if(gpuRejectedWork.has(key))throw Object.assign(Error('GPU result was rejected earlier this session; using the CPU.'),{gpuUnavailable:true,gpuInvalidPixels:true});
    if((gpuFailures.get(key)||0)>=2)throw Object.assign(Error('GPU failed twice; using visible CPU fallback.'),{gpuUnavailable:true});
    local();
    const context = await gpu(local);
    local();
    const allocations=allocationScope(context);
    const work={state:context.state,grant,lossCounted:false};
    activeGpuWorks.set(key,work);
    const joinSizes=()=>{
      if(!sharedJob || !grant || work.lossCounted)return;
      for(const size of sharedJob.edges){
        if((size!==640 && size!==2560) || edges.includes(size) || sharedJob.results.has(size))continue;
        const combined=keyFor([...edges,size]);
        // A joined request must never bypass the GPU failure policy.
        if([combined,keyFor([size])].some(k=>gpuRejectedWork.has(k)||gpuFailures.has(k)||activeGpuWorks.has(k)))continue;
        activeGpuWorks.delete(key);
        key=combined;
        activeGpuWorks.set(key,work);
        edges.push(size);
      }
    };
    const url = `/api/delivery/gpu/raw-budget/${id}`;
    const lease = async release => {
      local();
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      const response = await fetch(url, { method: "POST", signal,
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({bytes, release, background, grant, edgeColour, priority:importance(),concurrent:true}) });
      if (!response.ok) throw Error("GPU memory scheduler unavailable.");
      const value=await response.json();
      if(value.foreground_yield)throw ticketYield();
      local();
      return value;
    };
    try {
      // Finished Library surfaces are disposable, not a reason to abandon GPU development.
      if (background) await root.HDRLibraryScenes?.reclaim(bytes,true);
      let reclaimed = false, attempts = 0;
      for (;;) {
        const value = await lease(false);
        if(grant && value.fallback)throw Object.assign(Error(value.fallback),{gpuUnavailable:true});
        if(grant && value.preempt)throw Object.assign(Error(value.retry ? 'Library GPU reservation lost; requesting a fresh turn.' : 'Grade or export needs the GPU.'),{libraryRequeue:true});
        if (value.waiting === "memory" || value.fallback) {
          if (background && !reclaimed) {
            reclaimed = true;
            for(const entry of directScenes.values()){if(entry.native)entry.dispose();else await entry.store();}
            forgetDirect();
            await root.HDRLibraryScenes?.reclaim(bytes,true); continue;
          }
          const work = root.HDRLibraryScenes?.snapshot();
          if (background && (work?.draws.active || work?.quickDraws?.active)) {
            // Drop this waiting reservation so the already-started window draw can finish.
            await fetch(url,{method:"DELETE"}); await wait(50,signal); reclaimed = false; continue;
          }
          root.HDRLibraryScenes?.stage(meta.path,"Waiting for GPU memory",true);
          await wait(100,signal); reclaimed=false; continue;
        }
        if (!value.granted || value.preempt) {
          root.HDRLibraryScenes?.stage(meta.path,"Waiting to develop photo",true);
          if (value.granted) await lease(true);
          await wait(50, signal); continue;
        }
        attempts++;
        root.HDRLibraryStopwatch?.("picture_development_admitted", {path:meta.path,attempt:attempts,route:"shared-gpu",duration_ms:0,reason:importance() === 0 ? "selected photo" : "spare capacity"});
        let touched = 0;
        let edgePermitAt = 0;
        const beforeSubmit = async () => {
          local();
          if(signal?.aborted)throw new DOMException("Cancelled", "AbortError");
          await allocations.check();
          local();
          // Edge colour has many short blur bands. Reuse the same permit
          // window as delivery rather than making each band a network wait.
          const permitWindow=meta.dng_warp ? 20 : 100;
          // A bounded DNG tile has several short stages. Reuse a permit for
          // at most 20 ms; cancellation still checks on every boundary.
          if(performance.now()-edgePermitAt<permitWindow)return;
          if(meta.source_job && performance.now()-touched>5000){
            const check=await fetch("/api/library/live-source/"+meta.source_job,{method:"POST"});
            if(!check.ok) throw new DOMException("Library source preparation was invalidated.","AbortError"); touched=performance.now();
          }
          const status = await lease(false);
          if (!status.granted || status.preempt || status.fallback) { const error = Error("Yielding GPU RAW to shared work."); error.yieldRaw = true; throw error; }
          edgePermitAt=performance.now();
        };
        beforeSubmit.local=local;
        root.HDRLibraryScenes?.stage(meta.path,"Developing photo");
        try {
          const result=await (meta.rgb ? root.HDRLibraryRGB.develop : developRaw)({mosaic, meta, lensData, edges, preview:!edges.includes(100000), joinSizes, beforeSubmit, syncStages, signal, context:allocations.context, memoryBudget:bytes,direct:background && !!meta.rgb && !meta.dng_warp && !meta.dng_linear && !edges.includes(100000) && !root.HDRLibraryProfileLegacy,keepNative:!!consume});
          try{
            await allocations.check();
            // Validate downloaded scenes before drawing or deferring their save.
            // A transport rejection is invalid GPU output and must reach the CPU
            // fallback while this job still owns its scheduler identity.
            for(const [edge,picture] of Object.entries(result.reduced || {})){
              if(Number(edge)===100000 || (picture.sample_bytes || 4)!==4)continue;
              for(const plane of picture.planes || []){
                if(plane.gpuBuffer)continue; // Native planes stay on the GPU.
                const samples=new Float32Array(plane);
                for(let i=0;i<samples.length;i++)if(!Number.isFinite(samples[i]) || Math.abs(samples[i])>65504){
                  throw Object.assign(Error(`GPU RAW source exceeds finite half-float transport (sample ${i}: ${samples[i]}).`),{gpuUnavailable:true,gpuInvalidPixels:true});
                }
              }
            }
          }
          catch(error){for(const picture of Object.values(result.reduced || {}))for(const texture of picture.textures || [])texture.destroy();destroyKept(result.reduced);throw error;}
          root.HDRLibraryStopwatch?.('picture_development_gpu_done',{path:meta.path,gpu_estimate_bytes:bytes,gpu_peak_bytes:result.memory_peak_bytes,peak_scope:'job-allocated'});
          if(consume){try{
            result.device=context.device;
            result.retain=async amount=>{
              const response=await fetch(url,{method:'POST',signal,headers:{'Content-Type':'application/json'},
                body:JSON.stringify({bytes:amount,grant,retain:true,background:true,concurrent:true,draw:true,priority:0})});
              const value=await response.json();
              if(value.foreground_yield)throw ticketYield();
              if(!response.ok || !value.granted || value.preempt)throw Object.assign(Error('Selected scene lost its GPU reservation.'),{libraryRequeue:true});
              retained=true;
              return {url,bytes:amount};
            };
            result.consumed=await consume(result);
          }finally{destroyKept(result.reduced);}}
          gpuFailures.delete(key);
          return result;
        }
        catch (error) {
          // A newer saved recipe made this attempt obsolete, not invalid.
          if(error.foregroundYield || error.repairSuperseded)throw error;
          const rejected=!!(error.gpuInvalidPixels || error.emptyChannel);
          if(context.state?.lost && !rejected){
            throw error;
          }
          await allocations.check().catch(oom=>{if(!rejected)error=oom;});
          // A rejected result (invalid pixels, or an empty channel that means a
          // GPU step wrote nothing) cannot be trusted: CPU now, no GPU retry, and
          // the same work skips the GPU for the rest of the session.
          if(error.gpuMemory && !rejected){
            // One retry only when other GPU work could have held the memory.
            const failures=(gpuFailures.get(key)||0)+1;gpuFailures.set(key,failures);
            const scenes=root.HDRLibraryScenes?.snapshot?.();
            const contended=[...activeGpuWorks.keys()].some(other=>other!==key) || !!(scenes?.draws?.active || scenes?.quickDraws?.active);
            if(failures===1&&grant&&contended){
              root.HDRLibraryStopwatch?.("picture_development_gpu_retry", {path:meta.path,attempt:2,reason:"memory held by other GPU work: "+error.message});
              throw Object.assign(error,{libraryRequeue:true,gpuRetry:true});
            }
            gpuFailures.set(key,2);
            root.HDRLibraryStopwatch?.("picture_development_gpu_fallback", {path:meta.path,attempt:attempts,reason:error.message});
            throw Object.assign(error,{gpuUnavailable:true});
          }
          // Cancellation is not a failure: pass it through unchanged.
          if (!rejected && (signal?.aborted || error?.name === "AbortError")) throw error;
          // Neither is a refused detail upload: it asks for memory, then retries.
          if (error.needsMemory && !rejected) throw error;
          // Yielding to more urgent work is not a failure either: release the
          // lease and wait for the next turn without spending an attempt.
          if (error.yieldRaw && !rejected) {
            if(grant)throw Object.assign(error,{libraryRequeue:true});
            attempts--;
            root.HDRLibraryStopwatch?.("picture_development_restart", {path:meta.path,attempt:attempts+1,reason:error.message});
          } else {
            if(rejected)gpuRejectedWork.add(key);else gpuFailures.set(key,2);
            root.HDRLibraryStopwatch?.(rejected ? "picture_development_gpu_rejected" : "picture_development_failed", {path:meta.path,attempt:attempts,reason:error.message});
            // A GPU development error repeats with the same input: the CPU takes
            // the work. DOMException messages are read-only, so wrap rather than rewrite.
            throw Object.assign(Error(`Development stopped after ${attempts} attempt${attempts === 1 ? "" : "s"}: ${error?.message ?? error}`, {cause:error}),
              {gpuUnavailable:true, gpuInvalidPixels:rejected, yieldRaw:false});
          }
        }
        // developRaw's finally has freed every buffer before Grade sees zero.
        await lease(true); await wait(50, signal);
      }
    } catch (error) {
      if(context.state?.lost && !error.foregroundYield && !error.repairSuperseded && !error.gpuInvalidPixels && !error.emptyChannel){
        if(!work.lossCounted){work.lossCounted=true;gpuFailures.set(key,(gpuFailures.get(key)||0)+1);}
        const failures=gpuFailures.get(key),retry=!!grant && failures<2;
        root.HDRLibraryStopwatch?.(retry ? 'picture_development_gpu_retry' : 'picture_development_gpu_fallback',
          {path:meta.path,attempt:retry ? 2 : failures,reason:'GPU device lost.'});
        error=Object.assign(Error('GPU device lost.',{cause:error}),{libraryRequeue:retry,gpuUnavailable:!retry,gpuRetry:retry});
      }
      root.HDRLibraryStopwatch?.(error.libraryRequeue ? "picture_development_requeued" : "picture_development_outcome", {path:meta.path,reason:error.message,
        work_stage:error.libraryRequeue ? "waiting" : error.gpuInvalidPixels ? "CPU fallback" : error.name === "AbortError" ? "cancelled" : "failed"});
      throw error;
    } finally { await context.device.queue.onSubmittedWorkDone().catch(()=>{});activeGpuWorks.delete(key);if(!retained)await fetch(url, {method:"DELETE"}).catch(() => {}); }
  }

  const directScenes = new Map();
  const directBytes = () => [...directScenes.values()].reduce((n,entry)=>n+(entry.native ? 0 : entry.bytes),0);
  function releaseNative(except = null) {
    for(const [key,entry] of directScenes)if(entry.native && entry.path!==except){entry.dispose();directScenes.delete(key);}
  }
  async function releaseScreen(path,version) {
    const key=path+"|"+version,entry=directScenes.get(key);
    if(!entry || entry.native)return false;
    await entry.store();
    if(directScenes.get(key)!==entry)return false;
    entry.dispose();
    directScenes.delete(key);
    return true;
  }
  function selectDirect(path) { releaseNative(path); }
  root.HDRLibraryRAM?.register('direct','sharp',directBytes,target=>{
    for(const [key,entry] of directScenes){if(directBytes()<=target)break;if(entry.native)continue;entry.dispose();directScenes.delete(key);}
  });
  function forgetDirect(path = null) {
    for(const key of decodedSources.keys())if(path===null||key.startsWith(path+'|'))dropDecoded(key);
    for(const [key,entry] of directScenes)if(path===null || entry.path===path){entry.dispose();directScenes.delete(key);}
  }
  // The GPU route gave up for this photo: drop its retained decoded source so
  // the CPU fallback can claim the source instead of waiting on that claim.
  function releaseSource(path) {
    for(const key of decodedSources.keys())if(key.startsWith(path+'|'))dropDecoded(key);
  }
  function cachedDirect(path,edge,version) {
    return directScenes.get(path+"|"+version)?.variants[edge] || null;
  }
  const ticketYield=()=>Object.assign(Error("Library RAW yielded to Grade."),{foregroundYield:true,libraryRequeue:true});
  async function develop(path, edge, signal, savedGradeOnly, nativeMode = false, liveScene = false, importance = () => 30, sceneIdentity = "", grant = null, gpuDone = () => {}, sharedJob = null) {
    root.HDRLibraryForeground?.check();
    const begun = performance.now();
    const diagnostics = root.HDRDiagnostics;
    const action = root.HDRLibraryFolderAction?.(path);
    const photo = { id: path, name: path.split(/[\\/]/).at(-1) };
    const sourceHeaders = { "Content-Type": "application/json" };
    const diagnosticHeaders = diagnostics && action ? Object.fromEntries(diagnostics.headers(action, sourceHeaders)) : sourceHeaders;
    // A completed thumbnail can still own the source until its deferred save.
    // Publish that existing tier before a late screen request claims the source;
    // otherwise the new request polls its predecessor's 30-second idle lease.
    const previous = liveScene && directScenes.get(path+"|"+sceneIdentity);
    if(previous && !previous.variants[edge])await previous.store();
    const decodedKey=path+'|'+(liveScene && !nativeMode ? 'scene' : edge)+'|'+sceneIdentity.split(':')[0];
    // Take over a retained decoded source when one exists: renew its claim,
    // clear its renewal, and release it if the backend no longer honours it.
    const adoptKept=async()=>{
      const entry=decodedSources.get(decodedKey);
      if(!entry)return null;
      const check=await fetch('/api/library/live-source/'+entry.token,{method:'POST',signal});
      decodedSources.delete(decodedKey);clearInterval(entry.renewal);
      if(check.ok)return entry;
      await fetch('/api/library/live-source/'+entry.token,{method:'DELETE'}).catch(()=>{});
      return null;
    };
    let kept=sharedJob?.source || await adoptKept();
    let sourceJob=liveScene ? kept?.token || crypto.randomUUID().replaceAll("-", "") : null;
    let retainedSource = false, gpuResult, sourceRenewal, body;
    try {
    // Inspect only the adapter limit; do not wait for pipeline compilation.
    const sourceLimit=await sourceStorageLimit();
    let response, requestWaitMs = 0;
    if(!kept)for (;;) {
      root.HDRLibraryForeground?.check();
      // A requeued attempt can start before the previous attempt stores its
      // decoded source. Adopt it here so its held claim is reused, not waited on.
      const late=await adoptKept();
      if(late){kept=late;sourceJob=late.token;break;}
      response = await root.HDRLibraryUpload.fetchSource(liveScene ? "/api/library/live-scene" : "/api/library/raw-sensor", { method: "POST", priority:"low", signal,
        headers: diagnosticHeaders,
        body: JSON.stringify(liveScene ? {path, edge:nativeMode?100000:edge, grant, gpu:true,max_storage_bytes:sourceLimit,source_job:sourceJob,priority:importance()} : { path, edge, grant, saved_grade_only: savedGradeOnly, native_mode:nativeMode }) });
      if(response.headers.get("X-Library-Yield"))throw ticketYield();
      if(grant && response.headers.get("X-Library-Wait")==="memory")await root.HDRLibraryGrants.wait(grant,signal);
      if (response.status !== 202) break;
      root.HDRLibraryScenes?.stage(path,"Waiting to develop photo",true);
      const waitingAt = performance.now();
      await wait(150, signal);
      requestWaitMs += performance.now()-waitingAt;
    }
    root.HDRLibraryScenes?.stage(path,"Reading photo samples");
    if(!kept){
    if (response.status === 204) {
      // An unsupported source is not a missing GPU. Do not turn it into an
      // unbounded CPU development while hardware is available.
      throw Object.assign(new Error(response.headers.get("X-Library-Fallback") || "This source has no supported GPU development route."),{unsupportedSource:true});
    }
    if (!response.ok) { const result = await response.json().catch(() => ({})); const error = result.changed || result.offline ? new DOMException(result.detail,"AbortError") : new Error(result.detail || "Library request failed."); if(result.offline) window.dispatchEvent(new CustomEvent("library-offline",{detail:result})); error.status = response.status; error.libraryError = result.library_error || (result.library_timeout ? {path:result.path,reason:result.detail,timeout:true,time:Date.now()/1000} : undefined); error.cloudOnly = !!result.cloud_only; throw error; }
    if ((response.headers.get("Content-Type") || "").includes("application/json")) return response.json();
    }
    const transferAt = performance.now();
    body = kept?.body || await response.arrayBuffer();
    const reference=response?.reference;
    root.HDRLibraryStopwatch?.("picture_source_transfer",{path,duration_ms:performance.now()-transferAt,bytes:body.byteLength+(reference?.byteLength || 0),request_wait_ms:requestWaitMs});
    const sensorMs = performance.now() - begun;
    const length = new DataView(body).getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, length)));
    // Ownership must survive waiting for a GPU permit and preview handoff,
    // not just shader submissions. Idle/abandoned direct scenes still expire.
    if(meta.source_job){
      let renewing=false;
      sourceRenewal=setInterval(()=>{
        if(renewing)return;renewing=true;
        fetch("/api/library/live-source/"+meta.source_job,{method:"POST"})
          .catch(()=>{}).finally(()=>{renewing=false;});
      },10000);
    }
    if(sharedJob && meta.source_job) sharedJob.source={body,token:meta.source_job};
    const mosaic = new Uint8Array(body, 4 + length, meta.wire_bytes ?? meta.mosaic_bytes);
    if(meta.dng_linear?.support){
      const mask=meta.dng_linear.support;meta.dng_support=new Float32Array(body,4+length+mask.offset,mask.bytes/4);
    }
    if(meta.sdr_reference){
      const ref=meta.sdr_reference;
      if(reference && (reference.byteLength!==ref.bytes || 4+length+ref.offset!==body.byteLength))
        throw Error('Invalid Library reference boundary.');
      ref.samples=reference ? new Uint8Array(reference) : new Uint8Array(body,4+length+ref.offset,ref.wire_bytes ?? ref.bytes);
    }
    // Split native inputs cannot be reused after a yield. A fresh grant
    // must read the complete source again, even if only one plane uploaded.
    if(reference || response?.headers.get("X-Library-Reference-Bytes")==="0"){
      if(!grant || !nativeMode || sharedJob || !!reference!==!!meta.sdr_reference)
        throw Error('Unexpected split Library source.');
      meta.release_input=true;
      body=null;
    }
    const lensData = meta.lens_grid ? new Float32Array(body, 4 + length + meta.lens_offset, meta.lens_grid.floats) : null;
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const started = performance.now();
    root.HDRLibraryScenes?.stage(path,"Waiting to develop photo",true);
    const edges = nativeMode ? [100000] : sharedJob ? [...sharedJob.edges].filter(size=>!sharedJob.results.has(size)) : [edge];
    let gpuMs = 0, quantileMs = 0, handoffStarted = 0, selectedResult;
    const finish = async developed => {
    gpuMs = performance.now() - started;
    // `meta` lives on with the cell (renewal timer, redraw helpers). Drop its
    // views into the downloaded source, or every cell keeps its whole source.
    if(meta.sdr_reference)meta.sdr_reference.samples=null;
    meta.dng_support=null;
    const nativeDirect=liveScene && nativeMode && meta.direct_eligible!==false && !root.HDRLibraryProfileLegacy;
    if(!nativeDirect){gpuDone();if(grant) await root.HDRLibraryGrants.gpuDone(grant);}
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const measured = performance.now();
    const robust = { luma: quantile(developed.samples, 0, 0.9999), channel: quantile(developed.samples, 1, 0.9999), bt2020: quantile(developed.samples, 2, 0.9999) };
    quantileMs = performance.now() - measured;
    root.HDRLibraryScenes?.stage(path,"Saving preview data");
    handoffStarted = performance.now();
    const entries = [];
    for (const storedEdge of edges) {
      const picture = developed.reduced[storedEdge];
      const header = { draw_first:liveScene && !nativeMode, rgb:meta.rgb, has_sdr_reference:!!meta.sdr_reference, colour:meta.colour, layout:meta.layout, orientation:meta.orientation, source_job:meta.source_job, path: meta.path, identity: meta.identity, raw_import_settings: meta.raw_import_settings,
      edge:storedEdge, sample_bytes:picture.sample_bytes || 4, source_quality:meta.source_quality, item_path:meta.item_path, native_mode:nativeMode && !liveScene, flip: meta.flip, height: picture.height, width: picture.width,
      source_width: meta.flip === 5 || meta.flip === 6 ? meta.height : meta.width, source_height: meta.flip === 5 || meta.flip === 6 ? meta.width : meta.height,
      peaks: developed.peaks, robust, lens_corrected: !!meta.lens_grid, raw_start_brightness: meta.raw_start_brightness, gpu_ms: Math.round(gpuMs),
      pre_tca_noise_model: developed.preTcaNoiseModel,
      memory_peak_bytes: developed.memory_peak_bytes,
      edge_diagnostics: developed.edge_diagnostics,
      dng_diagnostics: developed.dng_tiles ? {banded:developed.dng_banded,tiles:developed.dng_tiles,max_source_bytes:developed.dng_max_source_bytes,reserved_bytes:rawBudget(meta,nativeMode?[100000]:[640,2560,edge])} : undefined,
      timing_ms: { ...meta.source_timings_ms, ...developed.timings, preparation:Math.round(performance.now()-begun), exr_channels:meta.colour?.decoder_metadata?.library_exr_timings_ms?.channels, exr_interleave:meta.colour?.decoder_metadata?.library_exr_timings_ms?.interleave, decode:meta.decode_ms, gain_map:developed.timings.gain_map ?? meta.gain_map_ms, highlight_support:meta.highlight_support_ms, sensor: Math.round(sensorMs), gpu: Math.round(gpuMs), quantiles: Math.round(quantileMs) } };
      entries.push({header,picture});
    }
    const send = async (entry, describeOnly = false, background = false) => {
      const {header,picture}=entry, packedAt=performance.now();
      // Transfer native planes individually. A full-size contiguous fetch body
      // makes Chromium duplicate hundreds of MB before the backend sees it.
      const parts=nativeMode && !describeOnly ? [handoffBody(header,[]),...picture.planes] : null;
      // Reduced scenes are stored as half floats. Converting here (round to
      // nearest even, as numpy does) halves the transfer and stores the same
      // values; out-of-range and non-finite samples are refused, never clipped.
      const half=!parts && !describeOnly && (header.sample_bytes || 4)===4 && typeof Float16Array!=="undefined";
      const toHalf=plane=>{
        const source=new Float32Array(plane);
        for(let i=0;i<source.length;i++){
          const value=source[i];
          if(!Number.isFinite(value)||Math.abs(value)>65504)throw Error("GPU RAW source exceeds finite half-float transport.");
        }
        return new Float16Array(source).buffer;
      };
      const planes=describeOnly ? [] : half ? picture.planes.map(toHalf) : picture.planes;
      const framed=parts ? null : handoffBody(describeOnly ? {...header,describe_only:true} : half ? {...header,sample_bytes:2} : header,planes);
      // The worker owns transferred buffers. Native uploads use small pieces
      // so Chromium cannot retain another contiguous full-size request body.
      const payload=framed, bytes=parts ? parts.reduce((n,p)=>n+p.byteLength,0) : framed.byteLength, sentAt=performance.now();
      const target=liveScene ? "/api/library/live-developed" : "/api/library/raw-developed";
      const stored=parts ? await sendStreamed(target,parts,typeof background==='object' ? background : background ? undefined : signal,!meta.rgb,path)
        : await root.HDRLibraryUpload.send(target,{body:payload,signal:background ? undefined : signal,headers:{"Content-Type":"application/octet-stream"}});
      root.HDRLibraryStopwatch?.(describeOnly ? "picture_scene_description" : "picture_scene_handoff",{
        path,edge:header.edge,pack_ms:sentAt-packedAt,request_ms:performance.now()-sentAt,bytes});
      const result=JSON.parse(stored.text || "{}");
      if(!stored.ok){const error=result.changed?new DOMException(result.detail,"AbortError"):Error(result.detail || "Library request failed.");error.status=stored.status;error.needsMemory=!!result.needs_memory || /not enough memory|waiting for memory to save detail/i.test(error.message);throw error;}
      if(sharedJob) sharedJob.results.set(entry.header.edge,result);
      return result;
    };
    if(nativeDirect){
      const entry=entries[0];
      if(!meta.rgb)await checkNativePlanes(entry.picture,stage=>root.HDRLibraryForeground?.check(stage,path));
      const value=await send(entry,true);
      if(value.direct_supported && value.render_identity===sceneIdentity){
        releaseNative();
        const {picture}=entry, bytes=picture.planes.reduce((n,p)=>n+p.byteLength,0);
        // Keep the existing bounded readback band inside the transferred grant.
        const reservedBytes=bytes+Math.min(READBACK_BAND,picture.planes[0].byteLength);
        const reservation=await developed.retain(reservedBytes);
        let disposed=false, storing, stored=false, polling=false, renewing;
        const upload=new AbortController();
        const releaseReservation=()=>fetch(reservation.url,{method:'DELETE'}).catch(()=>{});
        // No decoded source body is retained by this owner. Only GPU planes,
        // the small description and the existing source publication token.
        const dispose=()=>{
          if(disposed)return;disposed=true;clearInterval(heartbeat);clearInterval(sourceRenewal);
          upload.abort();
          const queue=picture.planes[0].device.queue;
          for(const plane of picture.planes)plane.gpuBuffer.destroy();
          picture.planes=[];
          // Retire the destroyed planes even if the next photo spends
          // several seconds in a CPU decoder before submitting GPU work.
          queue.submit([]);
          void queue.onSubmittedWorkDone().catch(()=>{});
          void releaseReservation();
          // A renewal still on its way to the broker can recreate the lease.
          if(renewing)void renewing.then(releaseReservation,releaseReservation);
          void fetch('/api/library/live-source/'+sourceJob,{method:'DELETE'}).catch(()=>{});
          root.HDRLibraryStopwatch?.('picture_native_released',{path,bytes});
        };
        const store=()=>{
          if(stored)return Promise.resolve();
          if(disposed)return Promise.reject(new DOMException('Selected scene released','AbortError'));
          if(!storing)storing=send(entry,false,upload.signal).then(()=>{
            stored=true;clearInterval(sourceRenewal);
            return fetch('/api/library/live-source/'+sourceJob,{method:'DELETE'}).catch(()=>{});
          }).catch(error=>{storing=null;throw error;});
          return storing;
        };
        const poolKey=path+'|'+sceneIdentity;
        const heartbeat=setInterval(async()=>{
          if(polling||disposed)return;polling=true;
          try{
            const response=await (renewing=fetch(reservation.url,{method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({bytes:reservedBytes,background:true,concurrent:true,draw:true,priority:0})}));
            renewing=null;
            const status=await response.json();
            if(status.foreground_yield)return;
            if(!response.ok || !status.granted || status.preempt){dispose();if(directScenes.get(poolKey)?.variants[100000]===value)directScenes.delete(poolKey);}
          }catch{renewing=null;dispose();if(directScenes.get(poolKey)?.variants[100000]===value)directScenes.delete(poolKey);}finally{polling=false;}
        },100);
        picture.retained=true;
        value.directScene={native:true,usable:()=>!disposed,planes:()=>!disposed && picture.planes,rawWidth:picture.width,rawHeight:picture.height,
          flip:meta.rgb?0:meta.flip,device:developed.device,store};
        directScenes.get(poolKey)?.dispose();
        directScenes.set(poolKey,{path,native:true,variants:{100000:value},bytes,dispose,store});
        retainedSource=true;if(sharedJob)sharedJob.retainedToken=sourceJob;
        selectedResult=value;
        gpuDone();if(grant)await root.HDRLibraryGrants.gpuDone(grant);
        root.HDRLibraryStopwatch?.('picture_native_retained',{path,bytes});
      }else{gpuDone();if(grant)await root.HDRLibraryGrants.gpuDone(grant);}
    }
    // Masks, warps and denoise need the backend's copy: skip the description
    // round trip and hand the scene over at once (meta.direct_eligible).
    if(liveScene && !nativeMode && !root.HDRLibraryProfileLegacy && meta.direct_eligible!==false && entries.every(({picture})=>picture.planes?.length)){
      const variants={};
      for(const entry of entries)variants[entry.header.edge]=await send(entry,true);
      if(Object.values(variants).every(value=>value.direct_supported && value.render_identity===sceneIdentity) && entries.reduce((n,{picture})=>n+picture.planes.reduce((m,p)=>m+p.byteLength,0)+picture.width*picture.height*8*(picture.textures?.length || 0),0)<=(root.HDRLibraryRAM?.limit('sharp') ?? 512_000_000)){
        const poolKey=path+"|"+sceneIdentity;
        let disposed=false;
        const dispose=()=>{
          if(disposed)return;disposed=true;clearTimeout(timer);clearInterval(sourceRenewal);
          for(const {picture} of entries)for(const texture of picture.textures || [])texture.destroy();
        };
        let storing, stored=false;
        const store=()=>{
          if(stored)return Promise.resolve();
          if(!storing)storing=(async()=>{
            for(const entry of entries)await send(entry,false,true);
            stored=true;clearInterval(sourceRenewal);
            for(const {picture} of entries)picture.planes=[];
            await fetch("/api/library/live-source/"+sourceJob,{method:"DELETE"}).catch(()=>{});
          })().catch(error=>{storing=null;throw error;});
          return storing;
        };
        for(const {header,picture} of entries){
          const value=variants[header.edge];
          value.directScene={planes:()=>!disposed && picture.planes,sampleBytes:header.sample_bytes || 4,flip:meta.rgb ? 0 : meta.flip,rawWidth:picture.width,rawHeight:picture.height,device:developed.device,texture:lane=>!disposed && picture.textures?.[lane==="sdr" && value.adjustments.sdr.use_authored_base && value.has_reference ? 1 : 0],store};
        }
        const bytes=entries.reduce((n,{picture})=>n+picture.planes.reduce((m,p)=>m+p.byteLength,0)+picture.width*picture.height*8*(picture.textures?.length || 0),0);
        const timer=setTimeout(()=>{void store().catch(error=>root.HDRLibraryStopwatch?.("picture_store_failed",{path,reason:error.message})).finally(()=>{dispose();if(directScenes.get(poolKey)?.variants===variants)directScenes.delete(poolKey);});},30000);
        timer.unref?.();
        directScenes.get(poolKey)?.dispose();
        directScenes.set(poolKey,{path,variants,bytes,dispose,store});
        root.HDRLibraryRAM?.enforce();
        while(directBytes()>(root.HDRLibraryRAM?.limit('sharp') ?? 512_000_000) && directScenes.size>1){const key=directScenes.keys().next().value;directScenes.get(key).dispose();directScenes.delete(key);}
        retainedSource=true;if(sharedJob)sharedJob.retainedToken=sourceJob;
        selectedResult=variants[edge];
      }
    }
    if(!selectedResult){
      try {for(const entry of entries){const result=await send(entry);if(entry.header.edge===edge || nativeMode)selectedResult=result;}}
      finally {for(const {picture} of entries)for(const texture of picture.textures || [])texture.destroy();}
    }
    };
    gpuResult = await scheduledDevelopment({mosaic, meta, lensData, sharedJob, syncStages:!!root.HDRLibraryProfile, background:liveScene, importance, grant, edges, consume:nativeMode ? finish : null}, signal);
    if (sharedJob && grant) {
      // A Single request can join a thumbnail while the GPU is working.
      // Both sizes are reserved. Finish the newly requested size before
      // switching the grant to saving, while the decoded source is still ours.
      const extra = [...sharedJob.edges].filter(size => !edges.includes(size) && !sharedJob.results.has(size));
      if (extra.length) {
        // Do not capture mosaic or lensData in a local closure. Direct
        // preview callbacks can retain the entire source through that scope.
        const more = await scheduledDevelopment({mosaic, meta, lensData, syncStages:!!root.HDRLibraryProfile, background:liveScene, importance, grant, edges:extra}, signal);
        Object.assign(gpuResult.reduced, more.reduced);
        gpuResult.memory_peak_bytes = Math.max(gpuResult.memory_peak_bytes, more.memory_peak_bytes);
        edges.push(...extra);
      }
      // Freeze the sizes going to disk. Later demand is rediscovered by
      // loadOnce under a fresh grant, never under this saving reservation.
      sharedJob.edges = new Set(edges);
      sharedJob.saving = true;
    }
    if (!nativeMode) await finish(gpuResult);
    body=null;
    root.HDRLibraryStopwatch?.("picture_development", {path, duration_ms:performance.now()-begun, gpu_ms:gpuMs, sensor_ms:sensorMs, source_ms:meta.source_timings_ms, gpu_stages_ms:gpuResult.timings, quantiles_ms:quantileMs, handoff_ms:performance.now()-handoffStarted});
    diagnostics?.event("raw", "development_finished", {
      route: "gpu", reason: "raw_developed", photo, rendered_edge_px: edge,
      duration_ms: Math.round(performance.now() - begun), peak_bytes: gpuResult.memory_peak_bytes,
    }, action);
    selectedResult.scene_stored=!liveScene || (nativeMode && !selectedResult.directScene);
    return selectedResult;
    } catch(error){
      const cancelled = error?.name === "AbortError" || signal?.aborted;
      const reason = cancelled ? "raw_development_cancelled"
        : error.unsupportedSource ? "unsupported_raw_source"
        : error.gpuInvalidPixels ? "gpu_validation_error"
        : error.gpuMemory || error.needsMemory ? "gpu_budget_exceeded"
        : error.yieldRaw || error.libraryRequeue ? "gpu_preempted"
        : error.gpuUnavailable ? "raw_gpu_unavailable" : "raw_development_failed";
      diagnostics?.event("raw", error.foregroundYield ? "development_yielded" : error.libraryRequeue ? "development_retry" : "development_finished", {
        route: cancelled ? "refused" : error.libraryRequeue ? "gpu" : error.gpuUnavailable ? "cpu" : "refused",
        level: cancelled || error.foregroundYield ? "info" : "warn", reason, photo, requested_edge_px: edge,
        duration_ms: Math.round(performance.now() - begun),
      }, action);
      // CPU fallback must never wait on this attempt's own source claim.
      if(error.gpuUnavailable && sharedJob)sharedJob.source=null;
      if(error.libraryRequeue && !error.gpuUnavailable && !error.gpuRetry && body && sourceJob && root.HDRLibraryRAM?.admit('sharp',body.byteLength)){
        decodedSources.set(decodedKey,{body,token:sourceJob,renewal:sourceRenewal});retainedSource=true;
        root.HDRLibraryRAM.enforce();
      }
      throw error;
    } finally {
      if(!retainedSource)clearInterval(sourceRenewal);
      if(!retainedSource)for(const picture of Object.values(gpuResult?.reduced || {}))for(const texture of picture.textures || [])texture.destroy();
      // Until the frame header arrives, even a shared request owns its
      // claim here. A failed transfer must not leave the next reader
      // polling that claim until the backend idle lease expires.
      if(sourceJob && !retainedSource && !sharedJob?.source) await fetch("/api/library/live-source/"+sourceJob,{method:"DELETE"}).catch(()=>{});
    }
  }

  // At most two photos in flight: their sensor transfers must never hold up
  // camera previews or other Library requests. Scrolled-past jobs are dropped.
  const LIMIT = 2, waiting = [], inflight = new Map();
  let running = 0;
  const cancelled = () => new DOMException("Cancelled", "AbortError");
  function pump() {
    while (running < LIMIT && waiting.length) {
      waiting.sort((a,b)=>a.importance()-b.importance());
      const job = waiting.shift();
      if (job.signal.aborted) { job.reject(cancelled()); continue; }
      running++;
      let released = false;
      const release = () => {if(!released){released=true;running--;pump();}};
      Promise.resolve().then(()=>job.task(release)).then(job.resolve, job.reject).finally(release);
    }
  }
  // The grid and the filmstrip can ask for the same photo: they share one job,
  // which stops only when every asker has scrolled past it.
  function thumbnail(path, edge, signal, { savedGradeOnly = false, nativeMode = false, liveScene = false, importance = () => 30, sceneIdentity = "", grant = null, edges = null } = {}) {
    root.HDRIdleWarmup?.touch();
    // Native demand stays selected-only, separate from shared scene tiers.
    if (nativeMode) edges = new Set([edge]);
    const tier = liveScene && !nativeMode ? 0 : edge;
    const key = `${path}|${tier}|${savedGradeOnly}|${nativeMode}|${liveScene}|${sceneIdentity}`;
    let job = inflight.get(key);
    if (job?.controller.signal.aborted || (job?.saving && !job.edges.has(edge)) || (job?.done && !job.results.has(edge))) job = null;
    if (!job) {
      const controller = new AbortController();
      job = { controller, users: 0, edges:edges || new Set([edge]), results:new Map(), source:null };
      job.promise = new Promise((resolve, reject) => {
        waiting.push({ signal: controller.signal, resolve, reject, importance, task: async gpuDone => {
          try {
            do {
              const size=[...job.edges].find(size=>!job.results.has(size));
              const result=await develop(path, size, controller.signal, savedGradeOnly, nativeMode, liveScene, importance, sceneIdentity, grant, gpuDone, liveScene && !nativeMode ? job : null);
              job.results.set(size,result);
            } while([...job.edges].some(size=>!job.results.has(size)));
            job.done=true;
            return job.results;
          } finally {
            const {token,body}=job.source || {};
            // Finished direct-scene callbacks can outlive this job. They share
            // its lexical context, so dropping the backend claim alone leaves
            // every downloaded source buffer reachable through job.source.
            // Only the explicit decoded-source cache may keep samples on yield.
            job.source=null;
            const cached=token && [...decodedSources.values()].some(value=>value.token===token);
            // The final tier has fenced. A direct picture may keep its
            // backend token, but only a requeued decode owns source bytes.
            if(!cached && body){
              // Use the transfer worker's 64 MiB cleanup interval. The sharp
              // cache limit missed a 509 MB EXR just before the next RAW.
              const large=body.byteLength>=64*1024**2;
              body.transfer?.(0);
              if(large && typeof root.gc==='function'){
                try { await root.gc({type:'major',execution:'async',flavor:'last-resort'}); }
                catch { /* Collection is optional. Always release the source claim. */ }
              }
            }
            if(token && job.retainedToken!==token && !cached)
              await fetch("/api/library/live-source/"+token,{method:"DELETE"}).catch(()=>{});
          }
        } });
        pump();
      }).finally(() => { if (inflight.get(key) === job) inflight.delete(key); });
      job.promise.catch(() => {});
      inflight.set(key, job);
    }
    job.edges.add(edge);
    job.users++;
    return new Promise((resolve, reject) => {
      if(signal?.aborted){job.users--;if(job.users<=0)job.controller.abort();reject(cancelled());return;}
      const leave = () => {
        job.users--;
        if (job.users <= 0) job.controller.abort();
        // A running grant must survive until develop() fences and releases.
        if(!grant)reject(cancelled());
      };
      signal?.addEventListener("abort", leave, { once: true });
      job.promise.then(values => {
        signal?.removeEventListener("abort", leave);
        const value=values.get(edge);
        if(signal?.aborted)reject(cancelled());else resolve(cachedDirect(path,edge,sceneIdentity) || value);
      },
        error => { signal?.removeEventListener("abort", leave); reject(error); });
    });
  }

  const warmup = async beforeNext => { if (enabled()) await preparePipelines(await gpu(),beforeNext); };
  // Interval arithmetic encloses every channel's distorted source footprint,
  // including non-monotone radial/tangential terms; corner sampling cannot.
  function dngFootprint(warp, x, y, width, height) {
    const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
    const mul=(a,b)=>{const v=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return [Math.min(...v),Math.max(...v)];};
    const scale=(a,k)=>mul(a,[k,k]);
    const square=a=>[a[0]<=0&&a[1]>=0?0:Math.min(a[0]*a[0],a[1]*a[1]),Math.max(a[0]*a[0],a[1]*a[1])];
    const affine=a=>add(add(scale([x,x+width-1],a[0]),scale([y,y+height-1],a[1])),[a[2],a[2]]);
    const X=scale(add(affine(warp.affine_x),[-warp.center[0],-warp.center[0]]),1/warp.radius);
    const Y=scale(add(affine(warp.affine_y),[-warp.center[1],-warp.center[1]]),1/warp.radius);
    const xx=square(X), yy=square(Y), xy=mul(X,Y), r=add(xx,yy).map(v=>Math.min(v,1));
    let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;
    for(const k of warp.coefficients){
      const radial=add([k[0],k[0]],mul(r,add([k[1],k[1]],mul(r,add([k[2],k[2]],scale(r,k[3]))))));
      const sx=add(mul(X,radial),add(scale(xy,2*k[4]),scale(add(r,scale(xx,2)),k[5])));
      const sy=add(mul(Y,radial),add(scale(add(r,scale(yy,2)),k[4]),scale(xy,2*k[5])));
      const px=add(scale(sx,warp.radius),[warp.center[0],warp.center[0]]),py=add(scale(sy,warp.radius),[warp.center[1],warp.center[1]]);
      xmin=Math.min(xmin,px[0]);xmax=Math.max(xmax,px[1]);ymin=Math.min(ymin,py[0]);ymax=Math.max(ymax,py[1]);
    }
    // Two cubic neighbours plus float32 arithmetic guard. Expand rather than
    // clipping the sampling coordinates to a tile: only image borders clamp.
    const guard=4+Math.max(warp.width,warp.height)*1e-5;
    const left=Math.max(0,Math.min(warp.width-1,Math.floor(xmin-guard)));
    const top=Math.max(0,Math.min(warp.height-1,Math.floor(ymin-guard)));
    const right=Math.max(left+1,Math.min(warp.width,Math.ceil(xmax+guard)+1));
    const bottom=Math.max(top+1,Math.min(warp.height,Math.ceil(ymax+guard)+1));
    if(![left,top,right,bottom].every(Number.isFinite))throw Error("Invalid DNG source footprint.");
    return {left,top,width:right-left,height:bottom-top};
  }
  function dngBudget(meta, edges) {
    // Tiled correction retains <=16 MiB camera samples, <=6 MiB output,
    // readbacks and metadata. Reduction retains one full plane, a horizontal
    // intermediate, output and staging. No full camera source lives on GPU.
    let peak=32*1024*1024;
    for(const edge of edges){
      const [h,w]=reducedSize(meta,edge);
      if(h!==meta.height||w!==meta.width)
        peak=Math.max(peak,meta.width*meta.height*4+meta.height*w*4+h*w*8+4*1024*1024);
    }
    return peak;
  }
  function linearDngBudget(meta, edges) {
    const input=Math.max(meta.mosaic_bytes ?? meta.dng_linear.width*meta.dng_linear.height*12,
      meta.sdr_reference?.bytes ?? 0);
    const support=meta.dng_support?.byteLength ?? meta.dng_linear.support?.bytes ?? 4;
    const {width,height}=meta, planes=width*height*12;
    const stride=meta.sample_stride ?? Math.max(1,Math.ceil(Math.sqrt(width*height/2_000_000)));
    const samples=Math.ceil(width/stride)*Math.ceil(height/stride)*12;
    // No Bayer candidates. The embedded SDR reference runs after the primary
    // frame has released its GPU buffers, so reserve for the larger input.
    // Upload can stage a copy of the input, drained before colour conversion.
    // By reduction the input is gone and we reduce/read one plane at a time.
    let peak=Math.max(2*input,input+planes+samples+2*support);
    for(const edge of edges){
      const [h,w]=reducedSize(meta,edge);
      const scratch=h===height&&w===width ? h*w*4 : Math.max(height*w*4+h*w*4,h*w*8);
      peak=Math.max(peak,planes+samples+support+scratch);
    }
    return peak+64*1024*1024;
  }
  const rawBudget = (meta,edges=[640,2560]) => {
    if(meta.dng_warp)return dngBudget(meta,edges);
    if(meta.dng_linear?.width && !edges.includes(100000) && !meta.repairs?.length && !meta.colour?.authored_sdr)
      return linearDngBudget(meta,edges);
    // Signed Bayer combine holds 28 bytes/photosite. Both green candidates
    // are freed before Edge colour, lens remap and reduction. Plain native
    // reduction also peaks at 28: the three input and three output planes
    // plus one horizontal pass. Edge colour's existing 44-byte peak is a
    // separate stage, so it does not inherit the extra signed green scratch.
    const highlight=meta.raw_import_settings?.highlight_reconstruction;
    const edgeColour=highlight?.enabled && highlight.method === "edge_colour_v1";
    const complex=meta.repairs?.length || meta.dng_linear ||
      (meta.rgb && (highlight?.method === "edge_colour_v1" || edges.includes(100000)));
    const perPixel=complex ? 48 : edgeColour ? 44 : 32;
    let estimate=meta.width*meta.height*perPixel+64*1024*1024;
    if(meta.lens_grid?.active_tca && meta.pre_tca_calibration && Math.min(meta.width,meta.height)>=16){
      const area=meta.width*meta.height;
      const samplePixels=Math.min(area,1024**2);
      estimate=Math.max(estimate,area*12+meta.lens_grid.floats*4+24*1024**2+samplePixels*16*9+8*1024**2);
    }
    if(meta.rgb){
      const lanes=meta.colour?.authored_sdr || meta.sdr_reference ? 6 : 3;
      const source=meta.width*meta.height*lanes*4;
      let textures=0;
      for(const edge of [...new Set(edges)]){
        const [h,w]=reducedSize(meta,edge),pixels=h*w;
        // Conservative overlap: full source, retained reduced buffers, packed
        // textures, one horizontal reduction and its mapped readback.
        estimate=Math.max(estimate,source+textures+pixels*lanes*4+pixels*(lanes/3)*8
          +meta.height*w*4+pixels*4+64*1024*1024);
        textures+=pixels*(lanes/3)*8;
      }
    }
    return estimate;
  };
  let adapterMemory=null;
  async function preflight(meta,edge,signal){
    if(!adapterMemory){
      const desktop=root.hdrFinisherDesktop || root.parent?.hdrFinisherDesktop;
      adapterMemory=Promise.resolve(desktop?.videoMemory?.()).catch(()=>null);
    }
    const info=await adapterMemory;
    const unified=!(Number(info?.bytes)>=4*1024**3);
    if(meta){
      const edges=edge===100000?[100000]:[640,2560,edge];
      let bytes=rawBudget(meta,edges);
      // Late PNG metadata can swap axes. Cover both reduction layouts
      // until the admitted decoder reads the authoritative orientation.
      if(meta.orientation_pending)bytes=Math.max(bytes,rawBudget({...meta,width:meta.height,height:meta.width},edges));
      return {bytes,unified};
    }
    const response=await fetch('/api/delivery/gpu/permit',{signal});
    if(!response.ok)throw Error('GPU scheduling unavailable.');
    return {bytes:Math.max(0,(await response.json()).budget-(640*640*64+64*1024**2)),unified};
  }
  const exported = Object.freeze({ reclaimDecoded:async(needed)=>{let released=0;for(const [key,value] of decodedSources){if(released>=needed)break;released+=value.body.byteLength;await dropDecoded(key);}for(const [key,entry] of directScenes){if(released>=needed)break;released+=entry.bytes;entry.dispose();directScenes.delete(key);}return released;}, checkNativePlanes, nativeBytes:()=>[...directScenes.values()].reduce((n,e)=>n+(e.native?e.bytes:0),0), preflight, cachedDirect, forgetDirect, releaseScreen, selectDirect, releaseNative, releaseSource, directBytes, rawBudget, handoffBody, shared:Object.freeze({gpu,retireIdleDevice,preparePipelines,COMMON,TURN,FINISHING,reducedSize,dngFootprint,uploadBuffer,yieldToWindow}), developRaw, thumbnail:(path,edge,signal,options)=>root.HDRLibraryForeground?.retry(()=>thumbnail(path,edge,signal,options),signal) ?? thumbnail(path,edge,signal,options), enabled, quantile, reducedSize, warmup, liveScene:(path, edge, signal, importance, sceneIdentity, grant, edges) => thumbnail(path, edge, signal, {liveScene:true,nativeMode:edge===100000,importance,sceneIdentity,grant,edges}) });
  root.HDRLibraryGpuRaw = exported;
  root.HDRLensGridShader = Object.freeze({ grid: LENS, remap: LENS_REMAP });
  root.HDRHighIsoAhdSources = floatAhdSources;
  root.developRaw = developRaw;
})(typeof window === "undefined" ? globalThis : window);
