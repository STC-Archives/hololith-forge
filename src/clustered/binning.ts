import type { ComputeContext } from '../gpu/device';
import { prefixSum } from '../gpu/prefixSum';
import { grid, clusterCount, maxLights, depthBias } from './frustum';

export const shared = `
const tiles=vec3u(${grid.x},${grid.y},${grid.z});
const words=${maxLights/32}u;
const bias=f32(${depthBias});
struct Scene {
  vp: mat4x4f,
  view: mat4x4f,
  eye: vec4f,       // world position, clock
  lens: vec4f,      // projection x/y, near, far
  screen: vec4f,    // pixels, light count, palette
  style: vec4f,     // radius multiplier, intensity, debug layer, glow
};
struct Light {
  world: vec4f,     // position and inverse squared cutoff radius
  emission: vec4f,  // RGB power and luminous core size
};
@group(0) @binding(0) var<uniform> u: Scene;
fn palette(k: u32) -> vec3f {
  if (u.screen.w==1) {
    return array<vec3f,4>(vec3f(.1,.69,1),vec3f(.38,.13,1),vec3f(.15,1,.77),vec3f(.95,.37,.84))[k];
  }
  if (u.screen.w==2) {
    return array<vec3f,4>(vec3f(1,.085,.12),vec3f(.34,.085,1),vec3f(1,.51,.14),vec3f(.95,.19,.49))[k];
  }
  return array<vec3f,4>(vec3f(1,.36,.063),vec3f(.054,.46,1),vec3f(1,.71,.24),vec3f(.155,1,.87))[k];
}
fn bucket(px: vec2f, depth: f32) -> vec3u {
  let z=u.lens.zw+bias;
  let f = log((max(depth,u.lens.z)+bias)/z.x)/log(z.y/z.x);
  return min(tiles-1u,vec3u(vec3f(px/u.screen.xy,f)*vec3f(tiles)));
}
fn linear(b: vec3u) -> u32 { return b.x+tiles.x*(b.y+tiles.y*b.z); }
`;

export const animate = shared + `
struct Seed { origin: vec4f, properties: vec4f };
@group(0) @binding(1) var<storage,read> seeds: array<Seed>;
@group(0) @binding(2) var<storage,read_write> lamps: array<Light>;
@group(0) @binding(3) var<storage,read_write> spheres: array<vec4f>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i=id.x;
  if (i>=u32(u.screen.z)) { return; }
  let seed=seeds[i];
  let k=seed.properties;
  let t=u.eye.w;
  let phase=f32(i)*2.39996;
  var p=seed.origin.xyz;
  if (k.w>0.0) {
    let a=phase+t*k.w;
    p+=vec3f(.82*sin(a),.59*cos(a*1.37),1.07*cos(a));
  }
  let rad=seed.origin.w*u.style.x;
  let power=(.92+.08*sin(t*3.27+phase))*k.y*u.style.y;
  let v=u.view*vec4f(p,1);
  lamps[i] = Light(vec4f(p,1.0/(rad*rad)),vec4f(palette(u32(k.x))*power,k.z));
  spheres[i]=vec4f(v.xy,-v.z,rad);
}
`;

// One workgroup per cluster. Each lane classifies a 32-light word and
// reduces its population. No arbitrary list cutoff, even in dense clusters.
const cull = shared + `
@group(0) @binding(1) var<storage,read> spheres: array<vec4f>;
@group(0) @binding(2) var<storage,read_write> masks: array<u32>;
@group(0) @binding(3) var<storage,read_write> counts: array<u32>;
var<workgroup> partial: array<u32,${maxLights/32}>;
@compute @workgroup_size(${maxLights/32})
fn main(@builtin(workgroup_id) b: vec3u, @builtin(local_invocation_index) lane: u32) {
  let index=linear(b);
  let lo=vec2f(b.xy)/vec2f(tiles.xy);
  let hi=vec2f(b.xy+1u)/vec2f(tiles.xy);
  let sides=(vec4f(lo.x,hi.x,hi.y,lo.y)*vec4f(2,2,-2,-2)+vec4f(-1,-1,1,1))/u.lens.xxyy;
  let z=u.lens.zw+bias;
  let ranges=z.x*pow(vec2f(z.y/z.x),vec2f(f32(b.z),f32(b.z+1u))/f32(tiles.z))-bias;
  let norms=sqrt(vec4f(1)+sides*sides);
  // A frustum corner can pass all six plane tests while being
  // outside the sphere. Cull against the enclosing box as well.
  let sign=vec4f(1,-1,1,-1);
  let bounds=min(sides*ranges.x*sign,sides*ranges.y*sign);
  var mask=0u;
  for (var bit=0u;bit<32u;bit++) {
    let i=lane*32u+bit;
    if (i>=u32(u.screen.z)) { break; }
    let q=spheres[i];
    let dz=max(0.0,max(ranges.x-q.z,q.z-ranges.y));
    if (dz>q.w) { continue; }
    let gap=max(bounds-q.xxyy*sign,vec4f(0));
    let signedDist=(sides*q.z-q.xxyy)*sign;
    if (dot(gap,gap)+dz*dz<=q.w*q.w && all(signedDist<=norms*q.w)) { mask |= 1u<<bit; }
  }
  masks[index*words+lane]=mask;
  partial[lane]=countOneBits(mask);
  workgroupBarrier();
  for (var stride=words/2u;stride>0u;stride/=2u) {
    if (lane<stride) { partial[lane]+=partial[lane+stride]; }
    workgroupBarrier();
  }
  if (lane==0u) { counts[index]=partial[0]; }
}
`;

const compact = `
const words=${maxLights/32}u;
@group(0) @binding(0) var<storage,read> masks: array<u32>;
@group(0) @binding(1) var<storage,read> offsets: array<u32>;
@group(0) @binding(2) var<storage,read_write> ids: array<u32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x>=arrayLength(&offsets)) { return; }
  // Give each cluster a word-aligned start, leaving room for an odd tail.
  var j=(offsets[id.x]+id.x)/2u;
  var low=0u;
  var paired=false;
  for (var word=0u;word<words;word++) {
    var mask=masks[id.x*words+word];
    while (mask!=0u) {
      let index=word*32u+countTrailingZeros(mask);
      if (paired) { ids[j]=low|(index<<16u); j++; }
      else { low=index; }
      paired=!paired;
      mask &= mask-1u;
    }
  }
  if (paired) { ids[j]=low; }
}
`;

export function clusterLists(gpu:ComputeContext, cameras:GPUBuffer[], spheres:GPUBuffer) {
  const {buffer,kernel}=gpu;
  const usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC;
  const masks=buffer('visibility bitsets',clusterCount*maxLights/8);
  const counts=buffer('lights per cluster',clusterCount*4,usage);
  const ids=buffer('cluster light references',clusterCount*(maxLights+1)*2,usage);
  const bin=kernel('light sphere vs cluster',cull);
  const classify=cameras.map(camera=>bin([camera,spheres,masks,counts],grid.x,grid.y,grid.z));
  const scan=prefixSum(gpu,counts);
  const gather=kernel('compact cluster lists',compact)([masks,scan.offsets,ids],Math.ceil(clusterCount/64));
  return {
    counts,ids,offsets:scan.offsets,total:scan.total,
    dispatch(pass:GPUComputePassEncoder, view=0) {
      classify[view](pass);
      scan.dispatch(pass);
      gather(pass);
    },
  };
}
