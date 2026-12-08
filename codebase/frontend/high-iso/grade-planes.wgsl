@group(0) @binding(6) var gradeDst: texture_storage_2d_array<rgba32float, write>;
@group(0) @binding(11) var extraTerms: texture_2d<f32>;

// The default is the Step 13 full gate, including its 15% grain residual.
// The other planes are linear corrections to that picture. Ramp is evaluated
// here at native size, so filtering can act on C*ramp and C independently.
@compute @workgroup_size(8,8)
fn gradePlanes(@builtin(global_invocation_id) id: vec3u) {
  let out = vec2i(id.xy);
  if (any(id.xy >= textureDimensions(gradeDst))) { return; }
  let p = out + cfg.crop.xy;
  let clean = textureLoad(a,out,0);
  let original = textureLoad(b,p,0).rgb;
  let rawY = lum(original) / cfg.luma.w;
  let cleanY = lum(clean.rgb) / cfg.luma.w;
  let cleanChroma = clean.rgb - cleanY;
  let ramp = smoothstep(.25, 1., clean.w);
  let gatedChroma = ramp * cleanChroma;
  let baseline = select(vec3f(cleanY) + gatedChroma, clean.rgb, ramp == 1.);
  let residual = textureLoad(c,p,0).x - textureLoad(d,p,0).x;
  let extra = textureLoad(extraTerms,out,0).xyz;
  let extraChroma = ramp*colour(vec3f(0.),extra.yz);
  // The luma and grain corrections are scalar on the sensor grid. The
  // chroma corrections have zero luminance, so R and B determine G.
  textureStore(gradeDst,out,0,vec4f(baseline,rawY - cleanY));
  textureStore(gradeDst,out,1,vec4f((original - rawY - gatedChroma).rb,residual,extra.x));
  textureStore(gradeDst,out,2,vec4f((cleanChroma - gatedChroma).rb,extraChroma.rb));
}
