import { noise2D } from '../gpu/noise';

const settings = `
struct Params {
  size: vec2f, screen: vec2f,
  time: f32, speed: f32, confinement: f32, viscosity: f32,
  cursor: vec2f, delta: vec2f,
  radius: f32, plume: f32, loss: f32, width: f32,
  pigment: vec3f, mode: f32,
  origin: vec2f, arrows: f32, dt: f32,
  reach: f32,
}
@group(0) @binding(0) var<uniform> u: Params;
`;

export const domain = settings + `
@group(0) @binding(1) var<storage, read> wall: array<f32>;
const X = vec2i(1,0);
const Y = vec2i(0,1);
fn index(p: vec2i) -> u32 {
  let v = clamp(p, vec2i(0), vec2i(u.size)-1);
  return u32(v.x + v.y*i32(u.size.x));
}
fn solid(p: vec2i) -> bool {
  return wall[index(p)] < 0;
}
fn limitVelocity(p: vec2i, v: vec2f) -> vec2f {
  let xWall = solid(p+X) || (u.plume>0 && p.x == i32(u.size.x)-1);
  let yWall = solid(p+Y) || (u.plume==0 && p.y == i32(u.size.y)-1);
  if (solid(p)) { return vec2f(0); }
  return select(v,vec2f(0),vec2<bool>(xWall,yWall));
}
fn brush(q: vec2f) -> f32 {
  let d = (q-u.cursor)/u.radius;
  return exp(-dot(d,d)*2.0);
}
`;

const velocity = `
@group(0) @binding(2) var flow: texture_2d<f32>;
@group(0) @binding(3) var linear: sampler;
// Horizontal and vertical fluxes live on the right and bottom faces.
fn at(q: vec2f) -> vec2f {
  let x = textureSampleLevel(flow,linear,(q-vec2f(0.5,0))/u.size,0).x;
  let y = textureSampleLevel(flow,linear,(q-vec2f(0,0.5))/u.size,0).y;
  return vec2f(x,y);
}
fn backtrace(q: vec2f) -> vec2f {
  return q - at(q-0.5*at(q)*u.dt)*u.dt;
}
`;

export const transport = domain + velocity + noise2D + `
@group(0) @binding(4) var dye: texture_2d<f32>;
@group(0) @binding(5) var outFlow: texture_storage_2d<rgba16float,write>;
fn sampleV(p: vec2i) -> vec3f {
  return textureLoad(flow,clamp(p,vec2i(0),vec2i(u.size)-1),0).xyz;
}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let q = vec2f(p)+0.5;
  let l = sampleV(p-X); let r = sampleV(p+X);
  let t = sampleV(p-Y); let b = sampleV(p+Y);
  let adv = sampleV(p);
  let curl = (r.y-l.y-b.x+t.x)*0.5;
  let grad = vec2f(abs(r.z)-abs(l.z),abs(b.z)-abs(t.z));
  let confinement = vec2f(grad.y,-grad.x) * curl * u.confinement / (length(grad)+0.001);
  let viscous = (l.xy+r.xy+t.xy+b.xy-4.0*adv.xy)*u.viscosity;
  var v = vec2f(at(backtrace(q+vec2f(.5,0))).x, at(backtrace(q+vec2f(0,.5))).y);
  v += (confinement+viscous)*u.dt;
  if (u.plume>0) {
    let x = q.x/u.size.x;
    let density = textureLoad(dye,p,0).a;
    v.y -= density*0.067*u.speed*u.dt;
    v.x += sin(q.y*0.032+u.time*1.5)*0.009*density;
    v *= 0.994;
    if (q.y>u.size.y-7.0) {
      let jets = pow(max(cos((x-0.5)*31.41593),0.0),5.0)*step(abs(x-0.5),.28);
      v = vec2f(0.32*sin(u.time*4.0+x*31.0), -u.speed*(jets+0.05));
    }
  } else {
    // Small transverse disturbances break bilateral symmetry in the wake.
    let inlet = vec2f(u.speed,0.045*sin(u.time*4.5+q.y*0.075));
    if (q.x<6.0) { v = inlet; }
    let band = smoothstep(0.72,0.97,abs(q.y/u.size.y*2.0-1.0));
    v = mix(v,inlet,band*0.06);
  }
  v += brush(q) * (u.delta*0.52+vec2f(0,-.34));
  v *= min(1.0, max(u.speed*2.45,5.0)/(length(v)+0.0001));
  textureStore(outFlow,p,vec4f(limitVelocity(p,v),curl,0));
}
`;

// Compute boundary conditions once per cell, not on every relaxation.
const stencil = `
struct Cell { rhs:f32, mask:u32 };
`;
export const divergence = domain + stencil + `
@group(0) @binding(2) var source: texture_2d<f32>;
@group(0) @binding(3) var<storage,read_write> cells: array<Cell>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let v = textureLoad(source,p,0).xy;
  var west = textureLoad(source,p-X,0).x;
  var north = textureLoad(source,p-Y,0).y;
  if (p.x==0) { west = select(u.speed,0.0,u.plume>0); }
  if (p.y==0) { north = select(0.0,v.y,u.plume>0); }
  let extent=vec2i(u.size)-1;
  let mask=u32(p.x==0 || solid(p-X))
    | (u32(p.x==extent.x || solid(p+X))<<1u)
    | (u32(p.y==0 || solid(p-Y))<<2u)
    | (u32(p.y==extent.y || solid(p+Y))<<3u)
    | (u32(solid(p))<<4u)
    | (u32(p.x==extent.x && u.plume==0)<<5u)
    | (u32(p.y==0 && u.plume>0)<<6u);
  cells[index(p)]=Cell(v.x-west+v.y-north,mask);
}
`;

export const pressure = settings + stencil + `
@group(0) @binding(1) var<storage,read> cells: array<Cell>;
@group(0) @binding(2) var<storage,read> src: array<f32>;
@group(0) @binding(3) var<storage,read_write> dst: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  let w=u32(u.size.x);
  let cell=cells[i];
  let m=cell.mask;
  let c=src[i];
  var total:f32;
  if (m==0u) {
    total=src[i-1u]+src[i+1u]+src[i-w]+src[i+w];
  } else {
    if ((m&16u)!=0u) { dst[i]=0.0; return; }
    // Solid faces reflect pressure. Only the open outlet takes zero.
    let left=src[i-select(1u,0u,(m&1u)!=0u)];
    let right=src[i+select(1u,0u,(m&2u)!=0u)];
    let up=src[i-select(w,0u,(m&4u)!=0u)];
    let down=src[i+select(w,0u,(m&8u)!=0u)];
    total=left+select(right,0.0,(m&32u)!=0u)+select(up,0.0,(m&64u)!=0u)+down;
  }
  dst[i]=mix(c,.25*(total-cell.rhs),.84);
}
`;

export const project = domain + `
@group(0) @binding(2) var source: texture_2d<f32>;
@group(0) @binding(3) var<storage,read> pressure: array<f32>;
@group(0) @binding(4) var velocity: texture_storage_2d<rgba16float,write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let v = textureLoad(source,p,0);
  let c = pressure[index(p)];
  let r = select(pressure[index(p+X)],0.0,p.x==i32(u.size.x)-1 && u.plume==0);
  let gradient = vec2f(r,pressure[index(p+Y)])-c;
  let corrected = limitVelocity(p,v.xy-gradient);
  textureStore(velocity,p,vec4f(corrected,v.z,c));
}
`;

export const predictDye = domain + velocity + `
@group(0) @binding(4) var source: texture_2d<f32>;
@group(0) @binding(5) var result: texture_storage_2d<rgba16float,write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let departure = backtrace(vec2f(p)+0.5);
  let d = textureSampleLevel(source,linear,departure/u.size,0);
  textureStore(result,p,select(d,vec4f(0),solid(p)));
}
`;

export const correctDye = domain + velocity + noise2D + `
@group(0) @binding(4) var original: texture_2d<f32>;
@group(0) @binding(5) var prediction: texture_2d<f32>;
@group(0) @binding(6) var result: texture_storage_2d<rgba16float,write>;
fn dye(p:vec2i) -> vec4f {
  return textureLoad(original,clamp(p,vec2i(0),vec2i(u.size)-1),0);
}
fn spectral(t: f32) -> vec3f {
  let a = mix(vec3f(0.68,0.065,1.0),vec3f(.02,.47,1.0),smoothstep(0.0,.29,t));
  let b = mix(vec3f(.015,1.0,.81),vec3f(1.0,.65,.035),smoothstep(.42,.62,t));
  let c = mix(vec3f(1.0,.28,.04),vec3f(1.0,.018,.32),smoothstep(.68,1.0,t));
  return mix(mix(a,b,smoothstep(.29,.42,t)),c,smoothstep(.62,.72,t));
}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy);
  let q = vec2f(p)+0.5;
  let predicted = textureLoad(prediction,p,0);
  let reversed = textureSampleLevel(prediction,linear,(q+at(q)*u.dt)/u.size,0);
  let donor = vec2i(floor(backtrace(q)-0.5));
  let a = dye(donor); let b = dye(donor+X);
  let c = dye(donor+Y); let d = dye(donor+X+Y);
  let lo = min(min(a,b),min(c,d)); let hi = max(max(a,b),max(c,d));
  // Limited MacCormack prevents ringing at the sharp edges of a plume.
  var ink = clamp(predicted+0.5*(dye(p)-reversed),lo,hi)*u.loss;
  if (u.plume>0) {
    let x = q.x/u.size.x;
    if (q.y>u.size.y-7.0) {
      let stream = pow(max(0.0,cos((x-0.5)*31.41593)),4.0/u.width)*step(abs(x-0.5),.28);
      ink = vec4f(spectral((x-0.23)*1.85),1.0)*stream*(.8+noise2(vec2f(x*85,u.time*6.0)));
    }
  } else if (q.x<7.0) {
    let y = q.y/u.size.y;
    let line = (y-0.5)*15.0 + .09*sin(u.time*5.0+y*13.0);
    let lane = abs(fract(line+0.5)-0.5);
    let fog = exp(-lane*lane*50.0/u.width)*(1.0-smoothstep(.34,.43,abs(y-.5)));
    ink = vec4f(spectral(clamp(y*1.28-.14,0.0,1.0)),1.0)*fog*(.64+noise2(vec2f(y*58.0,u.time*6.0)));
  }
  ink = mix(ink,vec4f(u.pigment,1.0)*1.5,brush(q));
  if (solid(p)) { ink = vec4f(0); }
  textureStore(result,p,ink);
}
`;
