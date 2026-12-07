@group(0) @binding(9) var synthetic: texture_storage_2d<rgba32float, write>;
fn hash(v: vec4u) -> vec4u {
  let a = (v ^ (v >> vec4u(16))) * vec4u(0x7feb352du);
  let b = (a ^ (a >> vec4u(15))) * vec4u(0x846ca68bu);
  return b ^ (b >> vec4u(16));
}
@compute @workgroup_size(16, 8)
fn generate(@builtin(global_invocation_id) id: vec3u) {
  let shape = textureDimensions(synthetic);
  if (any(id.xy >= shape)) { return; }
  let key = 4u * (id.x + id.y * shape.x) + vec4u(0, 1, 2, 3);
  let n = vec4f(hash(key) >> vec4u(16)) / 65535.0;
  textureStore(synthetic, vec2i(id.xy), vec4f(32, 55, 55, 24) + (n - 0.5) * 80.0);
}
