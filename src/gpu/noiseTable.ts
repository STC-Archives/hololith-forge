import type { ComputeContext } from './device';
import { hash21, fractal } from './noise';

// Avoid four hashes per octave for frequently sampled lattice cells.
// Outside the table we evaluate the same hash, without wrapping.
const corners=hash21+`
fn lattice(i:vec2f) -> vec4f {
  return vec4f(hash21(i),hash21(i+vec2f(1,0)),hash21(i+vec2f(0,1)),hash21(i+vec2f(1,1)));
}
const origin=vec2i(-192,-192);
`;

export function cachedNoise(binding:number) {
  return corners+`
@group(0) @binding(${binding}) var cells:texture_2d<u32>;
@group(0) @binding(${binding+1}) var lookup:sampler;
fn noise2(p:vec2f) -> f32 {
  let i=floor(p);
  let cell=vec2i(i)-origin;
  var v:vec4f;
  let dims=textureDimensions(cells);
  if (all(vec2u(cell)<dims-1u)) {
    let uv=vec2f(cell+1)/vec2f(dims);
    // Gather order is lower left, lower right, upper right, upper left.
    v=bitcast<vec4f>(textureGather(0,cells,lookup,uv).wzxy);
  } else {
    v=lattice(i);
  }
  let f=smoothstep(vec2f(0),vec2f(1),fract(p));
  return mix(mix(v.x,v.y,f.x),mix(v.z,v.w,f.x),f.y);
}
`+fractal;
}

export function noiseTable(gpu:ComputeContext) {
  // 1.5 MiB. Store f32 bits in r32uint so a gather needs no optional
  // float32-filterable feature and the interpolation stays full precision.
  const w=768,h=512;
  const texture=gpu.texture('Noise lattice',w,h,'r32uint');
  const seed=gpu.kernel('Cache lattice corners',corners+`
    @group(0) @binding(0) var cells:texture_storage_2d<r32uint,write>;
    @compute @workgroup_size(8,8)
    fn main(@builtin(global_invocation_id) id:vec3u) {
      let p=vec2i(id.xy);
      textureStore(cells,p,vec4u(bitcast<u32>(hash21(vec2f(p+origin)))));
    }
  `)([texture],w/8,h/8);
  let ready=false;
  return {
    texture, sampler:gpu.device.createSampler(),
    prepare(pass:GPUComputePassEncoder) {
      if (ready) return;
      seed(pass);
      ready=true;
    },
  };
}
