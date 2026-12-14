import type { ComputeContext } from '../gpu/device';
import { columns, critical, pivot, step, steps } from './orbit';

export const constants = `
const pi=3.14159265359;
const width=${columns}u;
const middle=${pivot}u;
const angularStep=${step};
const limit=${steps}u;
const critical=${critical};
struct Viewer {
  camera: vec4f, // radius, elevation, azimuth, tan(vertical fov / 2)
  frame: vec4f,  // image size, time, lensing
  disk: vec4f,   // outer edge, power, frequency shift, color mapping
  effects: vec4f,// bloom, stars, disk visibility, ray caching
};
@group(0) @binding(0) var<uniform> u:Viewer;
fn maxImpact() -> f32 { return u.camera.x*inverseSqrt(1.0-2.0*u.frame.w/u.camera.x); }
fn boundary() -> f32 { return select(2.0,f32(critical),u.frame.w>.5); }
`;

const integrate = constants + `
@group(0) @binding(1) var<storage,read_write> path:array<f32>;
@group(0) @binding(2) var<storage,read_write> fate:array<vec2f>;

fn impactAt(i:u32) -> f32 {
  let below = i<=middle;
  let a = (f32(i)-f32(middle))/select(f32(width-middle-1u),f32(middle),below);
  return boundary()+a*a*select(maxImpact()-boundary(),-boundary(),below);
}
fn derivative(state:vec2f) -> vec2f {
  return vec2f(state.y,state.x*(3.0*u.frame.w*state.x-1.0));
}

// Spherical symmetry makes every ray planar. Share a radial orbit across
// all pixels with the same impact parameter and rotate the plane at lookup.
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  if (i>=width) { return; }
  let b=max(impactAt(i),.00001);
  let r=1.0/u.camera.x;
  let velocity=sqrt(max(0.0,1.0/(b*b)-r*r*(1.0-2.0*u.frame.w*r)));
  var state=vec2f(r,velocity);
  let h=f32(angularStep);
  path[i]=r;
  fate[i]=vec2f(f32(limit)*h,0);
  for(var j=1u;j<=limit;j++) {
    let k1=derivative(state);
    let k2=derivative(state+k1*(.5*h));
    let k3=derivative(state+k2*(.5*h));
    let k4=derivative(state+k3*h);
    let next=state+(k1+2.0*(k2+k3)+k4)*(h/6.0);
    path[j*width+i]=next.x;
    if (next.x>=.5 || next.x<=0) {
      let escape=next.x<=0;
      let frac=(select(.5,0.0,escape)-state.x)/(next.x-state.x);
      fate[i]=vec2f((f32(j-1u)+frac)*h,select(0.0,1.0,escape));
      break;
    }
    state=next;
  }
}
`;

export function rayTable(gpu:ComputeContext, settings:GPUBuffer) {
  const path=gpu.buffer('null geodesics · inverse radius',columns*(steps+1)*4);
  const fate=gpu.buffer('asymptotic angle and escape',columns*8,
    GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
  const dispatch=gpu.kernel('Schwarzschild radial trajectories',integrate)(
    [settings,path,fate],Math.ceil(columns/64));
  return { path,fate,dispatch };
}
