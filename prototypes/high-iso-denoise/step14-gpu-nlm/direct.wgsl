// Neon: 16x16 lanes including the 1-cell patch border, 14x14 output.
// Four offsets batched per pair of barriers. 4096 bytes of shared distance
// storage, with texture-cache reuse instead of explicitly staged samples.
const W = 16;
const CORE = W - 2;
const BATCH = 4;
var<workgroup> distances: array<vec4f, W * W>;

@compute @workgroup_size(W, W)
fn nlm(@builtin(local_invocation_id) lid: vec3u, @builtin(local_invocation_index) lane: u32,
       @builtin(workgroup_id) gid: vec3u) {
  let l = vec2i(lid.xy);
  let out = vec2i(gid.xy) * CORE + l - 1;
  let activePixel = all(l >= vec2i(1)) && all(l < vec2i(W-1)) && all(out < cfg.core);
  let q = atlas(reflect101(cfg.origin + out));
  let p = textureLoad(rawAtlas, q, 0);
  let v = textureLoad(variance, q, 0);
  let b = textureLoad(pilot, q, 0);
  var t = initial(p);
  for (var dy = -SEARCH; dy <= SEARCH; dy++) {
    for (var dx0 = -SEARCH; dx0 <= SEARCH; dx0 += BATCH) {
      let count = min(BATCH, SEARCH - dx0 + 1);
      var costs = vec4f(0);
      for (var i = 0; i < count; i++) {
        let a = q + vec2i(dx0+i, dy);
        costs[i] = distance(p - textureLoad(rawAtlas, a, 0), v + textureLoad(variance, a, 0));
      }
      distances[lane] = costs;
      workgroupBarrier();

      if (activePixel) {
        let top = lane - u32(W+1);
        let mid = top + u32(W);
        let low = mid + u32(W);
        let sum = distances[top] + distances[top+1] + distances[top+2]
                + distances[mid] + distances[mid+1] + distances[mid+2]
                + distances[low] + distances[low+1] + distances[low+2];
        for (var i = 0; i < count; i++) {
          let dx = dx0 + i;
          if (dx == 0 && dy == 0) { continue; }
          let a = q + vec2i(dx, dy);
          let candidate = textureLoad(rawAtlas, a, 0);
          let gate = distance(b - textureLoad(pilot, a, 0),
            cfg.pilotEnergy * v + cfg.pilotEnergy * textureLoad(variance, a, 0));
          accumulate(&t, candidate, sum[i] / 9.0, gate, deadzone[(dy+SEARCH)*ROW + dx+SEARCH]);
        }
      }
      workgroupBarrier();
    }
  }
  if (activePixel) { finish(out, t); }
}
