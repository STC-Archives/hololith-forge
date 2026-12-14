import { noise2D } from '../gpu/noise';

const uniforms = `
struct Scene {
  screen: vec2f, time: f32, strength: f32,
  orb: vec2f, radius: f32, bounce: f32,
  exposure: f32, debug: f32, haze: f32, rebuild: f32,
};
@group(0) @binding(0) var<uniform> scene: Scene;
`;
const common = uniforms + `
@group(0) @binding(1) var art: texture_2d<f32>;
@group(0) @binding(2) var field: texture_2d<f32>;
const orbColor = vec3f(0.98,0.48,0.096);
fn emission(c: vec3f) -> vec3f {
  return c*c * smoothstep(0.56,0.75,max(c.r,max(c.g,c.b))) * scene.strength;
}
`;

export const trace = common + `
struct Level { side: f32, start: f32, end: f32, last: f32 };
@group(0) @binding(3) var farAtlas: texture_2d<f32>;
@group(0) @binding(4) var indirect: texture_2d<f32>;
@group(0) @binding(5) var outAtlas: texture_storage_2d<rgba16float,write>;
@group(0) @binding(6) var<uniform> level: Level;

@group(0) @binding(7) var bilinear: sampler;
@group(0) @binding(8) var<storage,read_write> paths:array<u32>;

// Neighbouring probes for a given direction occupy one rectangular tile.
// Clamp to its texel centres so filtering cannot bleed into the next bin.
fn merge(origin: vec2f, ray: i32) -> vec3f {
  if (level.last > 0.0) { return vec3f(0.0); }
  let s = i32(level.side)*2;
  let tile = vec2f(vec2i(ray % s, ray / s));
  let size = vec2f(textureDimensions(farAtlas));
  let grid = size/f32(s);
  let p = clamp(origin/f32(2*s),vec2f(.5),grid-.5);
  return textureSampleLevel(farAtlas,bilinear,(tile*grid+p)/size,0).rgb;
}

// Only geometry is cached. Re-evaluate diffuse feedback with the previous
// frame even on a cache hit. Valid artwork coordinates are below 1024.
const escape=0x000fffffu;
const through=0x000ffffeu;
const dynamicRay=0x000ffffdu;
fn shadePath(hit:u32,origin:vec2f,ray:i32) -> vec3f {
  if (hit==escape) { return vec3f(0); }
  if (hit==through) { return merge(origin,ray); }
  let texel=vec2i(i32(hit&1023u),i32((hit>>10u)&1023u));
  let offset=vec2i(i32((hit>>20u)&7u),i32((hit>>23u)&7u))-2;
  let c=textureLoad(art,texel,0).rgb;
  let irradiance=textureLoad(indirect,texel/2+offset,0).rgb;
  let albedo=min(vec3f(.78),c*1.55+.12);
  return emission(c)+albedo*min(irradiance,vec3f(1.5))*scene.bounce;
}

fn interval(origin:vec2f, ray:i32, dir:vec2f, key:u32) -> vec3f {
  let start=origin+dir*level.start;
  let unit=(level.end-level.start+.8)/63.0;
  if (scene.rebuild==0) {
    let record=paths[key];
    let hit=record&0x03ffffffu;
    let reach=f32(record>>26u)*unit;
    if (hit!=dynamicRay && distance(scene.orb,start)>scene.radius+reach+.01) {
      return shadePath(hit,origin,ray);
    }
  }
  let extent=vec2f(textureDimensions(field));
  var t=level.start;
  var reach=0.0;
  var hit=through;
  var affected=false;
  for (var i=0; i<40; i++) {
    if (t>=level.end) { break; }
    let q=origin+dir*t;
    if (any(q<vec2f(0)) || any(q>=extent)) { hit=escape; break; }
    let site=textureLoad(field,vec2i(q),0).xy;
    let sdf=select(4096.0,distance(site,q),site.x>=0);
    // Bound every SDF step by a disk about the first sample. If the orb
    // touches any disk the original march is required, even on near misses.
    let stepBound=min(max(sdf,.7),level.end-t+.7);
    reach=max(reach,t-level.start+stepBound);
    let orb=distance(scene.orb,q)-scene.radius;
    if (orb<.7) {
      paths[key]=dynamicRay;
      return orbColor*scene.strength*1.45;
    }
    if (orb<stepBound) { affected=true; }
    if (sdf<.87) {
      let texel=vec2u(site);
      let outside=vec2u(clamp(q-dir*2.8,vec2f(0),extent-1)*.5);
      // The 2.8 px offset plus a <0.87 px hit span at most two probes.
      let delta=outside+2u-texel/2u;
      hit=texel.x|(texel.y<<10u)|(delta.x<<20u)|(delta.y<<23u);
      break;
    }
    t+=max(.8,min(orb,sdf)-.6);
  }
  paths[key]=select(hit|(u32(ceil(reach/unit))<<26u),dynamicRay,affected);
  return shadePath(hit,origin,ray);
}

@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let side = i32(level.side);
  let pixel = vec2i(id.xy);
  let grid = vec2i(textureDimensions(outAtlas))/side;
  let tile = pixel/grid;
  let origin = (vec2f(pixel-tile*grid)+0.5)*f32(2*side);
  let bin = tile.x+tile.y*side;
  let size=textureDimensions(outAtlas);
  var light = vec3f(0);
  for (var i=0; i<4; i++) {
    let ray = bin*4+i;
    let theta = (f32(ray)+0.5)*6.2831853 / f32(side*side*4);
    light += interval(origin,ray,vec2f(cos(theta),sin(theta)),id.x+size.x*(id.y+size.y*u32(i)));
  }
  textureStore(outAtlas,pixel,vec4f(light*0.25,1.0));
}
`;

// Diffuse lighting and fog are band-limited by the artwork grid. Keep
// brush silhouettes, glowing edges, grain and motes at full canvas resolution.
export const filterLight = uniforms + noise2D + `
@group(0) @binding(1) var lighting: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
@group(0) @binding(3) var filtered: texture_storage_2d<rgba16float,write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size=vec2f(textureDimensions(filtered));
  let q=vec2f(id.xy)+.5;
  let uv=q/size;
  let dx=vec2f(1.75/size.x,0);
  let dy=vec2f(0,1.75/size.y);
  let light=textureSampleLevel(lighting,linearSampler,uv,0).rgb*.4+.15*(
    textureSampleLevel(lighting,linearSampler,uv+dx,0).rgb+
    textureSampleLevel(lighting,linearSampler,uv-dx,0).rgb+
    textureSampleLevel(lighting,linearSampler,uv+dy,0).rgb+
    textureSampleLevel(lighting,linearSampler,uv-dy,0).rgb);
  var mist=.5;
  if (scene.debug==0) { mist=fbm2(q*.018+vec2f(scene.time*.034,scene.time*.01)); }
  textureStore(filtered,id.xy,vec4f(light,mist));
}
`;

export const compose = common + noise2D + `
@group(0) @binding(3) var lighting: texture_2d<f32>;
@group(0) @binding(4) var linearSampler: sampler;

fn outputColor(rgb: vec3f, grain:f32) -> vec4f {
  let mapped = 1.0-exp(-rgb*scene.exposure);
  return vec4f(pow(max(mapped,vec3f(0)),vec3f(0.4545))+(grain-0.5)/255.0,1);
}
@fragment fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / scene.screen;
  let size = vec2f(textureDimensions(art));
  let q = uv*size;
  let surface = textureSampleLevel(art,linearSampler,uv,0);
  let site = textureLoad(field,vec2i(q),0);
  let d = site.z;
  let orb = length(q - scene.orb) - scene.radius;
  let grain = hash21(pos.xy);
  if (scene.debug == 2.0) {
    let r = min(d,max(0.0,orb));
    var rgb = mix(vec3f(.012,.026,.055),vec3f(.02,.68,.9),1.0-exp(-r*0.02));
    rgb += vec3f(.22,.64,.72)*(1.0-smoothstep(0.0,0.07,abs(fract(r/14.0)-0.5)));
    rgb = mix(rgb,vec3f(.008,.012,.02),surface.a);
    return outputColor(rgb,grain);
  }
  let sample = textureSampleLevel(lighting,linearSampler,uv,0);
  let light = sample.rgb;
  if (scene.debug == 1.0) { return outputColor(light,grain); }
  let mist = sample.a;
  let sky = vec3f(.002,.004,.015) + vec3f(.015,.014,.036)*(1.0-uv.y)*scene.haze;
  let albedo = surface.rgb*surface.rgb;
  let matte = albedo*(0.17+min(light,vec3f(2.0))*1.3)*(0.48+mist*0.72+grain*0.14);
  let haze = mix(1.0, 0.45 + mist*1.1,scene.haze);
  let contact = textureLoad(art, vec2i(max(vec2f(0),site.xy)),0).rgb;
  let glow = emission(contact) * (exp(-d*0.28)*0.27+exp(-d*0.068)*0.04);
  let beam = orbColor * scene.strength * (exp(-max(orb,0.0)*0.32)*0.8+exp(-max(orb,0.0)*0.07)*0.11);
  var rgb = mix(sky + light*haze, matte+emission(surface.rgb)*1.7, surface.a);
  rgb += glow + beam*(1.0-surface.a);
  rgb = mix(rgb,orbColor*scene.strength*3.0,1.0-smoothstep(-0.5,0.5,orb));
  // A few slow drifting particles catch light only in the open regions.
  let dust = q*0.067+vec2f(0.0,scene.time*0.21);
  let seed = hash21(floor(dust));
  let fleck = 1.0-smoothstep(0.0,0.065,length(fract(dust)-vec2f(seed,fract(seed*147.3))));
  rgb += (light+0.025)*fleck*step(0.6,seed)*(1.0-surface.a)*scene.haze*2.5;
  return outputColor(rgb,grain);
}
`;
