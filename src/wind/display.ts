import { domain } from './solverShaders';
import { noise2D } from '../gpu/noise';

export const composite = domain + noise2D + `
@group(0) @binding(2) var flow: texture_2d<f32>;
@group(0) @binding(3) var linear: sampler;
@group(0) @binding(4) var dye: texture_2d<f32>;
fn line(p:vec2f,a:vec2f,b:vec2f) -> f32 {
  let v = p-a; let d=b-a;
  return length(v-d*clamp(dot(v,d)/dot(d,d),0.0,1.0));
}
fn shape(q:vec2f) -> f32 {
  let p=vec2i(floor(q-0.5)); let f=fract(q-0.5);
  return mix(mix(wall[index(p)],wall[index(p+X)],f.x),
    mix(wall[index(p+Y)],wall[index(p+X+Y)],f.x),f.y);
}
@fragment fn fragment(@builtin(position) pixel:vec4f) -> @location(0) vec4f {
  let uv = pixel.xy / u.screen;
  let q = uv*u.size;
  let detail = hash21(pixel.xy);
  var rgb:vec3f;
  if (u.mode==0.0) {
    let ink = textureSampleLevel(dye,linear,uv,0);
    let edge = length((uv-.5)*vec2f(.8,1.0));
    let grid = abs(fract(q/28.0+0.5)-0.5);
    rgb = vec3f(.011,.022,.054) * (1.15-edge);
    rgb += vec3f(.003,.008,.012)*(1.0-smoothstep(.002,.014,min(grid.x,grid.y)));
    let lit = textureSampleLevel(dye,linear,uv-vec2f(1.7,2.1)/u.size,0).a;
    let rim = textureSampleLevel(dye,linear,uv+vec2f(1.2,-0.8)/u.size,0).a;
    let smoke = ink.rgb*ink.rgb/(ink.a+0.025);
    let scattering = exp(-lit*1.9)*1.45+0.51;
    rgb += smoke*scattering*1.55 + ink.rgb*.15;
    rgb += abs(rim-ink.a)*ink.rgb*2.2;
  } else {
    let field = textureSampleLevel(flow,linear,uv,0);
    if (u.mode==1.0 || u.mode==2.0) {
      let value = select(field.z*1.4,field.w*.12,u.mode==2.0);
      rgb = vec3f(.006,.018,.038)+mix(vec3f(.015,.49,1.0),vec3f(1.0,.17,.02),step(0.,value))*abs(value);
    } else {
      let speed = length(field.xy)/max(0.05,u.speed);
      rgb = mix(vec3f(.002,.01,.04),vec3f(.02,.58,1.0),smoothstep(0.0,1.2,speed));
      rgb = mix(rgb,vec3f(1.,.32,.01),smoothstep(1.2,2.,speed));
    }
  }
  if (u.arrows>0) {
    let size = 22.0;
    let center = (floor(q/size)+.5)*size;
    let v = textureSampleLevel(flow,linear,center/u.size,0).xy;
    let n = v/(length(v)+.0001);
    let p = vec2f(dot(q-center,n),dot(q-center,vec2f(n.y,-n.x)));
    let r = clamp(length(v)*1.4,.2,7.);
    let d = min(line(p,vec2f(-r,0),vec2f(r,0)),line(abs(p.y)*vec2f(0,1)+vec2f(p.x,0),vec2f(r-2.,1.6),vec2f(r,0)));
    rgb += vec3f(.65)*(1.-smoothstep(.1,.7,d))*smoothstep(.02,.24,length(v));
  }
  var d=1.0;
  if (u.plume==0.0 && distance(q,u.origin)<u.reach) { d=shape(q); }
  if (d<.38) {
    let normal = vec2f(shape(q+vec2f(1,0))-d, shape(q+vec2f(0,1))-d);
    let polish = max(0.,dot(normal, vec2f(-.56,-.82)));
    var metal = mix(vec3f(.015,.028,.044),vec3f(.135,.19,.235),polish*0.85+detail*0.15);
    metal *= .65+.33*smoothstep(-5.,-4.,d);
    metal += vec3f(.22,.35,.47)*exp(-abs(d+2.25)*2.7);
    metal += vec3f(1.0,1.25,1.45)*exp(-abs(d+.45)*3.8)*(.15+polish);
    let pivot = length(q-u.origin);
    metal = mix(metal,vec3f(.01),1.-smoothstep(2.,2.7,pivot));
    metal += vec3f(.36,.93,1.4)*exp(-abs(pivot-3.1)*3.);
    rgb = mix(rgb,metal,1.-smoothstep(-.32,.38,d));
  }
  return vec4f(pow(1.-exp(-max(rgb,vec3f(0))),vec3f(.51))+(detail-.5)*.013,1);
}
`;
