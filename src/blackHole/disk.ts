import { noise2D } from '../gpu/noise';
import { cachedNoise } from '../gpu/noiseTable';
import { constants } from './trace';
import { sky } from './sky';

const disk=constants+cachedNoise(5)+sky+`
@group(0) @binding(1) var<storage,read> path:array<f32>;
@group(0) @binding(2) var<storage,read> fate:array<vec2f>;
@group(0) @binding(3) var hdr:texture_storage_2d<rgba16float,write>;

fn column(b:f32) -> f32 {
  let c=boundary();
  let factor=select((b-c)/(maxImpact()-c),(c-b)/c,b<c);
  let span=select(f32(width-middle-1u),-f32(middle),b<c);
  return clamp(f32(middle)+span*sqrt(max(0.0,factor)),0.0,f32(width-1u)-.001);
}
fn reciprocalRadius(i:u32,phi:f32) -> f32 {
  if (phi>=fate[i].x) { return 0.0; }
  let j=min(f32(limit)-.001,phi/angularStep);
  let k=u32(j)*width+i;
  return mix(path[k],path[k+width],fract(j));
}

fn radialSample(b:f32,phi:f32) -> f32 {
  let coord=column(b);
  let i=u32(coord);
  return mix(reciprocalRadius(i,phi),reciprocalRadius(i+1u,phi),fract(coord));
}

// Fade an octave to its mean when the projected footprint covers a lattice
// cell. This matters most for the grazing foreground and higher-order arcs.
fn filteredNoise(p:vec2f,extent:f32) -> f32 {
  var f=extent;
  var q=p;
  var result=.5;
  var weight=.56;
  for (var j=0;j<4;j++) {
    if (f>1.37) { break; }
    result+=weight*(noise2(q)-.5)*(1.0-smoothstep(.40,1.37,f));
    q=mat2x2f(1.61,1.19,-1.19,1.61)*q+vec2f(6.1,2.3);
    weight*=.49;
    f*=2.0;
  }
  return result;
}
fn turbulence(pos:vec3f,r:f32,phase:f32,span:f32) -> f32 {
  let dir=vec2f(cos(phase)*pos.x-sin(phase)*pos.z,sin(phase)*pos.x+cos(phase)*pos.z);
  let coarse=filteredNoise(dir*(r*.49)+vec2f(.51*r,-.18*r),span*.59);
  let k=r+.46*(coarse-.5)+.098*sin(3.0*atan2(dir.y,dir.x)+r*1.1);
  let bands=filteredNoise(vec2f(4.06*k,k*.69)+dir*2.85,span*3.0);
  let fine=mix(noise2(dir*7.2+vec2f(k*21.4,-k*3.4)),.5,smoothstep(.39,1.4,span*12.0));
  return .44*coarse+.49*bands+.19*fine;
}

// The velocity and frequency ratio use circular geodesics outside the ISCO.
fn layer(pos:vec3f, r:f32, angularMomentum:f32, footprint:f32) -> vec4f {
  let omega=inverseSqrt(r*r*r);
  // Cross-fade two advected fields so the differential angular velocity
  // cannot wind the texture into subpixel filaments indefinitely.
  let t=fract(u.frame.z/275.0);
  let weight=smoothstep(0.0,1.0,abs(t-.5)*2.0);
  let density=mix(turbulence(pos,r,(t-.5)*275.0*omega,footprint),
    turbulence(pos,r,(fract(t+.5)-.5)*275.0*omega,footprint),weight);
  let cutoff=smoothstep(6.0,6.65,r)*(1.0-smoothstep(.71*u.disk.x,u.disk.x,r));
  let flux=pow(6.0/r,2.67)*(1.0-sqrt(6.0/r))*17.5;
  let g=sqrt((1.0-3.0/r)/(1.0-2.0/u.camera.x))/(1.0-omega*angularMomentum);
  let ratio=mix(1.0,g,u.disk.z);
  let temp=pow(max(flux,0.0),.25)*ratio;
  var color=mix(vec3f(1,.083,.01),vec3f(1,.368,.074),smoothstep(.42,.96,temp));
  color=mix(color,vec3f(1,.83,.54),smoothstep(.98,1.45,temp));
  if (u.disk.w==1.0) {
    color=mix(vec3f(.31,.053,1),vec3f(.028,.61,1),smoothstep(.53,.95,temp));
    color=mix(color,vec3f(.48,.96,1),smoothstep(.98,1.48,temp));
  }
  if (u.disk.w==2.0) {
    color=mix(vec3f(1,.082,.012),vec3f(.98,.68,.24),smoothstep(.67,1.0,ratio));
    color=mix(color,vec3f(.057,.4,1),smoothstep(.995,1.048,ratio));
  }
  let power=u.disk.y*flux*pow(ratio,3.0)*(.085+pow(density,4.28)*12.9);
  return vec4f(color*power,cutoff*clamp(.54+density*.65,0.0,1.0));
}

// A single disk crossing can be shaded for any time from its radius,
// azimuth, footprint, axial momentum and the unobscured HDR background.
// Sky-only pixels stay in the HDR image. Retrace multiple crossings and
// supersampled rim pixels to retain the full lensing and opacity model.
const empty=0u;
const retrace=1u;
struct Ray {
  light:vec3f,
  record:vec4u,
};
fn radiance(screen:vec2f, remember:bool) -> Ray {
  var record=vec4u(empty);
  let slope=screen*u.camera.w;
  let rho=max(length(slope),.0000001);
  let b=maxImpact()*rho*inverseSqrt(1.0+rho*rho);
  let xy=slope/rho;
  let footprint=u.camera.w*2.0/u.frame.y;
  let db=maxImpact()*footprint*pow(1.0+rho*rho,-1.5);
  let elev=u.camera.y; let az=u.camera.z;
  let radial=vec3f(sin(az)*cos(elev),sin(elev),cos(az)*cos(elev));
  let right=vec3f(cos(az),0,-sin(az));
  let tangent=right*xy.x+cross(radial,right)*xy.y;
  let coord=column(b);
  let i=u32(coord);
  let f=fract(coord);
  let end=mix(fate[i],fate[i+1u],f);
  // Backwards ray tracing reverses the photon's signed axial momentum.
  let axial=-b*cross(radial,tangent).y;
  var c=vec3f(0.0);
  var trans=1.0;
  if (u.effects.z>.5) {
    let first=atan2(radial.y,-tangent.y);
    let dp=abs(radial.y*cos(elev)*xy.x)*footprint/(rho*(radial.y*radial.y+tangent.y*tangent.y));
    let node=radial*cos(first)+tangent*sin(first);
    for(var j=0u;j<5u;j++) {
      let phi=first+f32(j)*pi;
      if (phi>=end.x || (!remember && trans<.015)) { break; }
      let invR=mix(reciprocalRadius(i,phi),reciprocalRadius(i+1u,phi),f);
      if (invR<1.0/u.disk.x || invR>1.0/6.0) { continue; }
      if (remember && record.x!=empty) {
        record.x=retrace;
        if (trans<.015) { break; }
      }
      let delta=vec2f(radialSample(b+db,phi),radialSample(b,phi+dp))-invR;
      let span=length(delta)/(invR*invR);
      let pos=select(node,-node,(j&1u)==1u);
      if (remember && record.x==empty) {
        record.x=bitcast<u32>(1.0/invR);
        record.y=pack2x16unorm(vec2f(atan2(pos.z,pos.x)/(2.0*pi)+.5,span*.4));
      }
      let gas=layer(pos,1.0/invR,axial,span);
      c+=gas.rgb*trans*gas.w;
      trans*=1.0-gas.w;
    }
  }
  var background=vec3f(0);
  if (end.y>.5 && (trans>.005 || (remember && record.x>retrace)) && u.effects.y>0.0) {
    let d=radial*cos(end.x)+tangent*sin(end.x);
    background=galaxy(d,b)*u.effects.y;
    if (trans>.005) { c+=background*trans; }
  }
  if (remember && record.x>retrace) {
    record.z=pack2x16float(background.rg);
    record.w=pack2x16float(vec2f(background.b,axial));
  }
  return Ray(c,record);
}

fn trace(p:vec2u, remember:bool) -> Ray {
  let screen=(vec2f(p)+.5-u.frame.xy*.5)*vec2f(2,-2)/u.frame.y;
  let pixel=2.0/u.frame.y;
  let b=boundary()/maxImpact();
  let radius=b*inverseSqrt(1.0-b*b)/u.camera.w;
  if (abs(length(screen)-radius)<max(3.0*pixel,.061*radius)) {
    let offset=vec2f(.25,-.25)*pixel;
    let light=.25*(radiance(screen+offset,false).light+radiance(screen-offset,false).light
      +radiance(screen+offset.xx,false).light+radiance(screen-offset.xx,false).light);
    return Ray(light,vec4u(retrace));
  }
  return radiance(screen,remember);
}
`;

export const renderDisk=disk+`
@group(0) @binding(4) var records:texture_storage_2d<rgba32uint,write>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u) {
  if (any(id.xy>=vec2u(u.frame.xy))) { return; }
  let remember=u.effects.w>.5;
  let ray=trace(id.xy,remember);
  textureStore(hdr,id.xy,vec4f(ray.light,1));
  if (remember) { textureStore(records,id.xy,ray.record); }
}
`;

export const updateDisk=disk+`
@group(0) @binding(4) var records:texture_2d<u32>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u) {
  if (any(id.xy>=vec2u(u.frame.xy))) { return; }
  let record=textureLoad(records,id.xy,0);
  if (record.x==empty) { return; }
  var light:vec3f;
  if (record.x==retrace) {
    light=trace(id.xy,false).light;
  } else {
    let p=unpack2x16unorm(record.y);
    let phi=(p.x-.5)*(2.0*pi);
    let data=unpack2x16float(record.w);
    let gas=layer(vec3f(cos(phi),0,sin(phi)),bitcast<f32>(record.x),data.y,p.y*2.5);
    light=gas.rgb*gas.w;
    if (gas.w<.995) { light+=vec3f(unpack2x16float(record.z),data.x)*(1.0-gas.w); }
  }
  textureStore(hdr,id.xy,vec4f(light,1));
}
`;

export const finish=constants+noise2D+`
@group(0) @binding(1) var scene:texture_2d<f32>;
@group(0) @binding(2) var glow:texture_2d<f32>;
@group(0) @binding(3) var linearSampler:sampler;
@fragment fn fragment(@builtin(position) p:vec4f) -> @location(0) vec4f {
  let uv=p.xy/u.frame.xy;
  let bloom=textureSampleLevel(glow,linearSampler,uv,0).rgb;
  let raw=textureLoad(scene,vec2i(p.xy),0).rgb;
  let bloomShape=bloom*smoothstep(vec3f(.0),vec3f(.048),bloom);
  let c=raw+bloomShape*u.effects.x;
  let v=length(uv-.5);
  let mapped=pow(1.0-exp(-c*1.16/(1.0+.12*c)),vec3f(.48))*(1.0-.42*v*v);
  return vec4f(mapped+(hash21(p.xy)-.5)*.008,1);
}
`;
