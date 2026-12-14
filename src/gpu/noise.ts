/** Deterministic lattice noise for native WGSL kernels and TSL wgslFn includes. */
export const hash21 = `
fn hash21(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * vec3f(.1031,.1030,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;
export const fractal = `fn fbm2(pos: vec2f) -> f32 {
  var sum = 0.0;
  var p = pos;
  var amp = 0.54;
  for (var i=0; i<5; i++) {
    sum += noise2(p) * amp;
    p = mat2x2f(1.62,1.21,-1.21,1.62)*p + vec2f(12.2, 3.1);
    amp *= 0.49;
  }
  return sum;
}
`;

export const noise2D = hash21 + `fn noise2(p: vec2f) -> f32 {
  let i = floor(p);
  let f = smoothstep(vec2f(0), vec2f(1), fract(p));
  return mix(mix(hash21(i), hash21(i+vec2f(1,0)), f.x),
    mix(hash21(i+vec2f(0,1)), hash21(i+vec2f(1,1)), f.x), f.y);
}
` + fractal;
