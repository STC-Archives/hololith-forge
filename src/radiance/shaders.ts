import { noise2D } from '../gpu/noise';

const common = `
struct Scene {
  screen: vec2f, time: f32, strength: f32,
  orb: vec2f, radius: f32, bounce: f32,
  exposure: f32, debug: f32, haze: f32, sky: f32,
};
@group(0) @binding(0) var<uniform> scene: Scene;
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

fn farSample(p: vec2i, angular: vec2i, s: i32) -> vec3f {
  let size = vec2i(textureDimensions(farAtlas)) / s;
  let probe = clamp(p, vec2i(0), size - 1);
  return textureLoad(farAtlas, probe*s + angular, 0).rgb;
}

// Interpolate the four neighbouring probes for the *same* angular bin.
fn merge(origin: vec2f, ray: i32) -> vec3f {
  if (level.last > 0.0) { return vec3f(0.0); }
  let s = i32(level.side)*2;
  let angular = vec2i(ray % s, ray / s);
  let pos = origin / f32(s*2) - 0.5;
  let p = vec2i(floor(pos));
  let f = fract(pos);
  return mix(mix(farSample(p,angular,s), farSample(p+vec2i(1,0),angular,s), f.x),
    mix(farSample(p+vec2i(0,1),angular,s), farSample(p+vec2i(1),angular,s), f.x), f.y);
}

fn interval(origin: vec2f, ray: i32, dir: vec2f) -> vec3f {
  let extent = vec2f(textureDimensions(field));
  var t = level.start;
  for (var i=0; i<40; i++) {
    if (t>=level.end) { break; }
    let q = origin + dir * t;
    if (any(q<vec2f(0)) || any(q>=extent)) { return vec3f(0.0); }
    let site = textureLoad(field,vec2i(q),0).xy;
    let sdf = select(4096.0, distance(site,q), site.x>=0);
    let orb = distance(scene.orb, q) - scene.radius;
    if (orb<0.7) { return orbColor * scene.strength * 1.45; }
    if (sdf<0.87) {
      let c = textureLoad(art,vec2i(site),0).rgb;
      let outside = clamp(q-dir*2.8,vec2f(0),extent-1);
      let irradiance = textureLoad(indirect,vec2i(outside*0.5),0).rgb;
      let albedo = min(vec3f(0.78),c*1.55 + 0.12);
      return emission(c) + albedo * min(irradiance,vec3f(1.5)) * scene.bounce;
    }
    t += max(0.8,min(orb,sdf)-0.6);
  }
  return merge(origin,ray);
}

@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let side = i32(level.side);
  let pixel = vec2i(id.xy);
  let origin = (vec2f(pixel/side)+0.5)*f32(2*side);
  let bin = pixel.x % side + (pixel.y % side)*side;
  var light = vec3f(0);
  for (var i=0; i<4; i++) {
    let ray = bin*4+i;
    let theta = (f32(ray)+0.5)*6.2831853 / f32(side*side*4);
    light += interval(origin,ray,vec2f(cos(theta),sin(theta)));
  }
  textureStore(outAtlas,pixel,vec4f(light*0.25,1.0));
}
`;

export const compose = common + noise2D + `
@group(0) @binding(3) var lighting: texture_2d<f32>;
@group(0) @binding(4) var linearSampler: sampler;

@fragment fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / scene.screen;
  let size = vec2f(textureDimensions(art));
  let q = uv*size;
  let dx = 1.0/size;
  let surface = textureSampleLevel(art,linearSampler,uv,0);
  let site = textureLoad(field,vec2i(q),0);
  let d = site.z;
  let orb = length(q - scene.orb) - scene.radius;
  var light = textureSampleLevel(lighting,linearSampler,uv,0).rgb * 0.4;
  for (var j=0; j<4; j++) {
    let a = f32(j)*1.5707963;
    light += textureSampleLevel(lighting,linearSampler,uv+vec2f(cos(a),sin(a))*dx*1.75,0).rgb*0.15;
  }
  let grain = hash21(pos.xy);
  let mist = fbm2(q*0.018 + vec2f(scene.time*0.034,scene.time*0.01));
  let sky = vec3f(.002,.004,.015) + vec3f(.015,.014,.036)*(1.0-uv.y)*scene.sky;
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
  if (scene.debug == 1.0) { rgb=light; }
  if (scene.debug == 2.0) {
    let r = min(d,max(0.0,orb));
    rgb = mix(vec3f(.012,.026,.055),vec3f(.02,.68,.9),1.0-exp(-r*0.02));
    rgb += vec3f(.22,.64,.72)*(1.0-smoothstep(0.0,0.07,abs(fract(r/14.0)-0.5)));
    rgb = mix(rgb,vec3f(.008,.012,.02),surface.a);
  }
  let mapped = 1.0-exp(-rgb*scene.exposure);
  return vec4f(pow(max(mapped,vec3f(0)),vec3f(0.4545))+(grain-0.5)/255.0,1);
}
`;
