import { noise2D } from '../gpu/noise';
import { shared } from './binning';

const lightBuffer = shared + `
@group(0) @binding(1) var<storage,read> lamps:array<Light>;
`;
export function architectureShader(mirror:boolean) {
  const reflection=mirror ? '' : `
@group(0) @binding(5) var reflected: texture_2d<f32>;
@group(0) @binding(6) var linearSampler: sampler;
`;
  const polish = mirror ? '' : `
  if (material==2 && u.style.w>0.0) {
    let tex = v.clip.xy/u.screen.xy+vec2f(0.0,noise2(p.xz*12.0)-.5)*.0035;
    let stepUV = vec2f(1.0,2.0)/u.screen.xy;
    let light = textureSampleLevel(reflected,linearSampler,tex,0).rgb*.5
      + textureSampleLevel(reflected,linearSampler,tex+stepUV,0).rgb*.25
      + textureSampleLevel(reflected,linearSampler,tex-stepUV,0).rgb*.25;
    let f=.17+.47*pow(1.0-max(0.0,dot(n,eye)),3.0);
    mapped=mix(mapped,light,f*seam);
  }
`;
  return lightBuffer + reflection + noise2D + `
@group(0) @binding(2) var<storage,read> counts:array<u32>;
@group(0) @binding(3) var<storage,read> offsets:array<u32>;
@group(0) @binding(4) var<storage,read> ids:array<u32>;
struct Surface {
  @builtin(position) clip: vec4f,
  @location(0) point: vec3f,
  @location(1) normal: vec3f,
  @location(2) paint: vec4f,
};

@vertex fn vertex(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) paint: vec4f) -> Surface {
  return Surface(u.vp*vec4f(p,1),p,n,paint);
}

fn film(rgb: vec3f) -> vec3f {
  let x=rgb*.765;
  return pow(clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),vec3f(0),vec3f(1)),vec3f(1.0/2.2));
}

fn clusterColor(b:vec3u, uv:vec2f, count:u32, normal:vec3f) -> vec3f {
  let t=clamp(log2(f32(count)+1.0)/8.0,0.0,1.0);
  var ramp=mix(vec3f(.046,.086,.25),vec3f(.042,.72,1),smoothstep(.0,.43,t));
  ramp=mix(ramp,vec3f(.2,.95,.63),smoothstep(.42,.56,t));
  ramp=mix(ramp,vec3f(1,.78,.19),smoothstep(.56,.69,t));
  ramp=mix(ramp,vec3f(1,.135,.045),smoothstep(.69,.88,t));
  if (u.style.z==2) {
    let f=f32(b.z)/f32(tiles.z);
    ramp=vec3f(.53,.48,.48)+.45*cos(6.283*(vec3f(.48,.24,.1)+f*1.2));
  }
  let g = abs(fract(uv*vec2f(tiles.xy))-.5);
  let edge=smoothstep(.473,.5,max(g.x,g.y));
  return ramp*(.57+.43*abs(dot(normal,normalize(vec3f(1,2,1)))))+edge*.25;
}

@fragment fn fragment(v:Surface) -> @location(0) vec4f {
  let p=v.point;
  let n=normalize(v.normal);
  let depth=1.0/v.clip.w;
  let b=bucket(v.clip.xy,depth);
  let cluster=linear(b);
  let count=counts[cluster];
  let material=u32(round(v.paint.w));
  let g=abs(fract(p.xz*.8+.5)-.5);
  let border=min(g.x,g.y);
  let aa=max(.0001,fwidth(border));
  let seam=smoothstep(.003-aa,.009+aa,border);
  if (u.style.z>0.0) { return vec4f(clusterColor(b,v.clip.xy/u.screen.xy,count,n),1); }
  let eye=normalize(u.eye.xyz-p);
  let metal=material==1;
  let floorTile=material==2;
  var albedo=v.paint.rgb;
  if (floorTile) {
    let tile=hash21(floor(p.xz*.8+.5));
    let vein=pow(noise2(p.xz*5.2+noise2(p.xz*3.0)),4.0);
    albedo*=(.3+seam*.7)*(.62+.57*tile+.26*vein);
    // Mosaic diamond border along the central aisle.
    let a=abs(p.x);
    if (a>2.63 && a<3.42) {
      let diamond=abs(abs(a-3.025)+abs(fract(p.z+.5)-.5)-.302);
      albedo=mix(albedo,vec3f(.55,.345,.12),1.0-smoothstep(.024,.054,diamond));
    }
  } else if (!metal) {
    albedo*=.87+.19*noise2((p.xy+p.zy)*4.0);
  }
  let ambient=mix(vec3f(.039,.034,.058),vec3f(.082,.121,.225),.5+.5*n.y);
  var c=albedo*ambient;
  let start=(offsets[cluster]+cluster)/2u;
  let gloss=select(select(29.0,112.0,floorTile),64.0,metal);
  let spec=select(select(vec3f(.055),vec3f(.39),floorTile),albedo*1.83,metal);
  let end=select(count,0u,material==3u);
  for(var j=0u;j<end;j++) {
    let pair=ids[start+j/2u];
    let lamp=lamps[(pair>>((j&1u)*16u))&65535u];
    let delta=lamp.world.xyz-p;
    let dist2=dot(delta,delta);
    let atten=1.0-dist2*lamp.world.w;
    let cosine=dot(n,delta);
    if (atten<=0.0 || cosine<=0.0) { continue; }
    let invDistance=inverseSqrt(max(dist2,.0001));
    let h=normalize(delta*invDistance+eye);
    let ndl=cosine*invDistance;
    let direct=lamp.emission.rgb*(atten*atten/(.27+dist2));
    let shine=pow(max(dot(n,h),0.0),gloss);
    c+=direct*(albedo*ndl+spec*shine*smoothstep(0.0,.14,ndl));
  }
  if (material==3) {
    let dotEye=max(dot(eye,n),0.0);
    let curl=fbm2(p.xy*3.0+p.z*.51+u.eye.w*.13);
    let storm=fbm2(p.xy*7.2+vec2f(1.55*curl,.58*curl)-u.eye.w*.14);
    let corona=pow(1.0-dotEye,3.0);
    let tone=mix(palette(0u),palette(2u),smoothstep(.29,.71,storm));
    c=tone*(.24+3.4*storm*storm+3.6*corona);
  } else if (material>=4) {
    c=c*.12+palette(material-4u)*(.66+.94*pow(max(0.0,dot(n,eye)),4.0));
  }
  let haze=vec3f(.018,.023,.043)+palette(1u)*.027;
  let transmission=exp(-depth*depth*.00047);
  var mapped=film(mix(haze,c,transmission));
  ${polish}
  return vec4f(mapped+(hash21(v.clip.xy)-.5)*.01,1);
}
`;
}

export const sprites=lightBuffer+`
struct Glint {
  @builtin(position) clip:vec4f,
  @location(0) uv:vec2f,
  @location(1) color:vec3f,
  @location(2) energy:f32,
};
@vertex fn vertex(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32) -> Glint {
  let uv=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),
    vec2f(-1,1),vec2f(1,-1),vec2f(1,1))[i];
  let lamp=lamps[j];
  let size=lamp.emission.w;
  let axis=normalize(u.eye.xyz-lamp.world.xyz);
  var clip=u.vp*vec4f(lamp.world.xyz+axis*(size*1.95),1.0);
  let radius=max(size*10.0,clip.w*7.0/(u.lens.y*u.screen.y));
  clip=vec4f(clip.xy+u.lens.xy*uv*radius,clip.zw);
  let color=lamp.emission.rgb;
  let power=max(max(color.x,color.y),color.z);
  let gain=clamp(sqrt(power)*.64,.13,1.6)*exp(-max(clip.w,0.0)*.019)
    *mix(1.0,.34,smoothstep(.065,.085,size))*(1.0-.71*smoothstep(.16,.54,size));
  return Glint(clip,uv,color/max(power,.0001),gain);
}
@fragment fn fragment(v:Glint) -> @location(0) vec4f {
  let r=length(v.uv);
  let glow=(.039/(.042+r*r))*(1.0-smoothstep(.21,1.0,r));
  let core=exp(-r*r*154.0);
  let rgb=mix(v.color,vec3f(1),.54*core);
  return vec4f(rgb*v.energy*(core*1.37+glow*.81),0);
}
`;
