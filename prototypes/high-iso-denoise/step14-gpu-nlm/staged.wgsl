// Astra: six adjacent offsets; share samples and patch distances.
// 23x10 x (P,V) + 21x8 x B + 6x18x10 scalar distances = 14,368 bytes.
const W = 16;
const H = 8;
const DW = W + 2;
const DH = H + 2;
const BATCH = 6;
const SW = DW + BATCH - 1;
const BW = W + BATCH - 1;
var<workgroup> samplesP: array<vec4f, SW * DH>;
var<workgroup> samplesV: array<vec4f, SW * DH>;
var<workgroup> samplesB: array<vec4f, BW * H>;
var<workgroup> distances: array<f32, BATCH * DW * DH>;
override COMPENSATE_BOX = false;

// Keep the rounding residual of each nonnegative addition. OpenCV's
// float box filter sums in double and rounds the normalized sum once.
fn addDistance(pair: vec2f, x: f32) -> vec2f {
  let sum = pair.x + x;
  let error = min(pair.x, x) - (sum - max(pair.x, x));
  return vec2f(sum, pair.y + error);
}

fn boxCost(top: i32) -> f32 {
  let mid = top + DW;
  let low = mid + DW;
  if (COMPENSATE_BOX) {
    var pair = vec2f(distances[top], 0.0);
    pair = addDistance(pair, distances[top+1]);
    pair = addDistance(pair, distances[top+2]);
    for (var row = mid; row <= low; row += DW) {
      pair = addDistance(pair, distances[row]);
      pair = addDistance(pair, distances[row+1]);
      pair = addDistance(pair, distances[row+2]);
    }
    let q = pair.x / 9.0;
    return fma(fma(-q, 9.0, pair.x) + pair.y, 1.0/9.0, q);
  }
  let sum = distances[top] + distances[top+1] + distances[top+2]
          + distances[mid] + distances[mid+1] + distances[mid+2]
          + distances[low] + distances[low+1] + distances[low+2];
  return sum / 9.0;
}

@compute @workgroup_size(W, H)
fn nlm(@builtin(local_invocation_id) lid: vec3u, @builtin(local_invocation_index) linear: u32,
       @builtin(workgroup_id) gid: vec3u) {
  let lane = i32(linear);
  let l = vec2i(lid.xy);
  let base = vec2i(gid.xy) * vec2i(W, H);
  let out = base + l;
  let activePixel = all(out < cfg.core);
  let patchBase = cfg.origin + base - 1;

  // First 128 threads handle the 16x8 patch interior. The rest of the
  // 18x10 halo slots are assigned to the first 52 threads below.
  let q = reflect101(patchBase + l + 1);
  let p = textureLoad(rawAtlas, atlas(q), 0);
  let v = textureLoad(variance, atlas(q), 0);
  let b = textureLoad(pilot, atlas(q), 0);
  let center = l + 1;
  let centerX = q.x - patchBase.x;
  let edgeIndex = lane;
  let e = select(vec2i(select(0, DW-1, (edgeIndex & 1) != 0), 1 + (edgeIndex-2*DW)/2),
                 vec2i(edgeIndex % DW, select(0, DH-1, edgeIndex >= DW)), edgeIndex < 2*DW);
  let qe = reflect101(patchBase + e);
  var pe = vec4f(0);
  var ve = vec4f(0);
  if (lane < 2*DW + 2*H) {
    pe = textureLoad(rawAtlas, atlas(qe), 0);
    ve = textureLoad(variance, atlas(qe), 0);
  }
  var t = initial(p);
  for (var dy = -SEARCH; dy <= SEARCH; dy++) {
    for (var dx0 = -SEARCH; dx0 <= SEARCH; dx0 += BATCH) {
      for (var k = lane; k < SW * DH; k += W * H) {
        let row = k / SW;
        let y = reflect101(patchBase + vec2i(0, row)).y;
        let a = atlas(vec2i(patchBase.x + k % SW + dx0, y + dy));
        samplesP[k] = textureLoad(rawAtlas, a, 0);
        samplesV[k] = textureLoad(variance, a, 0);
      }
      for (var k = lane; k < BW * H; k += W * H) {
        let y = reflect101(patchBase + vec2i(0, 1 + k / BW)).y;
        samplesB[k] = textureLoad(pilot, atlas(vec2i(patchBase.x + 1 + k % BW + dx0, y + dy)), 0);
      }
      workgroupBarrier();

      let count = min(BATCH, SEARCH - dx0 + 1);
      for (var i = 0; i < count; i++) {
        let j = center.y * SW + centerX + i;
        distances[(i * DH + center.y) * DW + center.x] = distance(p - samplesP[j], v + samplesV[j]);
        if (lane < 2*DW + 2*H) {
          let ej = e.y * SW + qe.x - patchBase.x + i;
          distances[(i * DH + e.y) * DW + e.x] = distance(pe - samplesP[ej], ve + samplesV[ej]);
        }
      }
      workgroupBarrier();

      if (activePixel) {
        for (var i = 0; i < count; i++) {
          let dx = dx0 + i;
          if (dx == 0 && dy == 0) { continue; }
          let j = center.y * SW + centerX + i;
          let bp = samplesB[l.y * BW + l.x + i];
          let candidate = samplesP[j];
          let gate = distance(b - bp, cfg.pilotEnergy * v + cfg.pilotEnergy * samplesV[j]);
          let top = (i * DH + l.y) * DW + l.x;
          accumulate(&t, candidate, boxCost(top), gate, deadzone[(dy+SEARCH)*ROW + dx+SEARCH]);
        }
      }
      workgroupBarrier();
    }
  }
  if (activePixel) { finish(out, t); }
}
