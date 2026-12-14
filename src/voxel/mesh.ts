import { corners, edgeOffsets } from './cubes';
import { cells, grid } from './field';

const topology = grid + `
const corners = array<vec3u,8>(${corners.map(c=>'vec3u('+c.join(',')+')').join(',')});
fn linear(c: vec3u) -> u32 { return c.x+N*(c.y+N*c.z); }
fn cell(i: u32) -> vec3u { return vec3u(i%N,(i/N)%N,i/(N*N)); }
`;

export const classify = topology + `
@group(0) @binding(0) var<storage,read> field: array<f32>;
@group(0) @binding(1) var<storage,read> table: array<vec4u>;
@group(0) @binding(2) var<storage,read_write> cases: array<u32>;
@group(0) @binding(3) var<storage,read_write> counts: array<u32>;
@compute @workgroup_size(4,4,4)
fn main(@builtin(global_invocation_id) c: vec3u) {
  if (any(c>=vec3u(N))) { return; }
  var mask=0u;
  for (var j=0u;j<8u;j++) {
    if (field[volume(c+corners[j])]<0) { mask |= 1u<<j; }
  }
  cases[linear(c)] = mask;
  counts[linear(c)] = table[mask].x;
}
`;

// A vertex references one cube edge. Four bytes per vertex allow even the
// worst case (15 vertices/cube) without a fixed draw cap or atomic overflow.
export const emit = topology + `
const offsetsByEdge=array<u32,12>(${edgeOffsets(cells+1).map(v=>v+'u').join(',')});
@group(0) @binding(0) var<storage,read> cases: array<u32>;
@group(0) @binding(1) var<storage,read> table: array<vec4u>;
@group(0) @binding(2) var<storage,read> offsets: array<u32>;
@group(0) @binding(3) var<storage,read> total: array<u32>;
@group(0) @binding(4) var<storage,read_write> refs: array<u32>;
@group(0) @binding(5) var<storage,read_write> args: array<u32>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i=gid.x;
  if (i>=N*N*N) { return; }
  if (i==0) {
    // Zero base offsets allow the wireframe path to use the same first
    // four words as a non-indexed draw, preserving its barycentrics.
    args[0]=total[0]; args[1]=1u; args[2]=0u; args[3]=0u; args[4]=0u;
  }
  let entry=table[cases[i]];
  if (entry.x==0u) { return; }
  let base=volume(cell(i))*3u;
  for(var j=0u;j<entry.x;j++) {
    let edge=(entry[1u+(j>>3u)]>>((j&7u)*4u))&15u;
    refs[offsets[i]+j]=base+offsetsByEdge[edge];
  }
}
`;
