import { fullscreen } from '../gpu/device';
import { noise2D } from '../gpu/noise';
import { cachedNoise } from '../gpu/noiseTable';
import { grid, sample, view } from './field';

export const plinth = fullscreen + view + noise2D + `
@fragment
fn fragment(@builtin(position) px: vec4f) -> @location(0) vec4f {
  let ndc = (px.xy/u.scene.zw-.5)*vec2f(2,-2);
  let d = ray(ndc);
  let halo = exp(-dot(ndc,ndc)*1.25);
  let tone = select(vec3f(.07,.18,.22),vec3f(.26,.115,.08),u.style.x==1);
  var col = vec3f(.027,.039,.067)+tone*halo;
  let t = (-.984-u.eye.y)/d.y;
  let p = (u.eye.xyz+d*t).xz;
  let r = length(p);
  let aa=max(fwidth(r),.001);
  let gv = p*5.0;
  let gridAA = max(fwidth(gv),vec2f(.001));
  if (t>0.0 && r<5.5) {
    let grid = abs(fract(gv+.5)-.5)/gridAA;
    let gu = 1.0-min(min(grid.x,grid.y),1.0);
    let edge = 1.0-smoothstep(1.23-aa,1.23+aa,r);
    var ticks=0.0;
    if (r>1.115 && r<1.18) {
      let scale = atan2(p.y,p.x)*28.64789;
      ticks = (1.0-smoothstep(.02,.25,abs(fract(scale+.5)-.5)))
        *smoothstep(1.115,1.14,r)*(1.0-smoothstep(1.17,1.18,r));
    }
    let lines = exp(-abs(r-1.2)*.85/aa)+.37*exp(-abs(r-1.12)*.85/aa);
    let base = vec3f(.047,.057,.08) + .54*tone + tone*gu*.27;
    let platform = base+.04+tone*exp(-abs(r-1.2)*19.0);
    let etch = mix(vec3f(.32,.91,.84),vec3f(1,.58,.26),f32(u.style.x==1));
    let floor = mix(base,platform,edge)*(1.0-.81*exp(-r*r*2.5))
      + etch*(.46*lines+.25*ticks);
    col = mix(col,floor,1.0-smoothstep(1.7,5.5,r));
  }
  return vec4f(col+(hash21(px.xy)-.5)*.013,1);
}
`;

export const surface = grid + view + sample + cachedNoise(4) + `
@group(0) @binding(2) var<storage,read> refs: array<u32>;
@group(0) @binding(3) var<storage,read> hit: Hit;

fn slope(i: u32, coord: u32, stride: u32) -> f32 {
  return field[i+min(1u,N-coord)*stride]-field[i-min(1u,coord)*stride];
}
fn gradient(c:vec3u) -> vec4f {
  let i=volume(c);
  return vec4f(slope(i,c.x,1u),slope(i,c.y,S),slope(i,c.z,S*S),field[i]);
}

struct Vertex {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) bary: vec3f,
  @location(3) ao: f32,
};
@vertex fn vertex(@builtin(vertex_index) id: u32) -> Vertex {
  var index=id;
  if (u.style.y>.5) { index=refs[id]; }
  let k=index/3u;
  let axis=index%3u;
  let a=vec3u(k%S,(k/S)%S,k/(S*S));
  var b=a;
  b[axis]++;
  let ga=gradient(a); let gb=gradient(b);
  let t=ga.w/(ga.w-gb.w);
  let p=mix(point(a),point(b),t);
  let n=normalize(mix(ga.xyz,gb.xyz,t)+vec3f(1e-9));
  var bary=vec3f(0);
  if (u.style.y>.5) { bary[id%3u]=1.0; }
  var ao = 0.0;
  for (var i=1;i<=5;i++) {
    let dist = .052*f32(i);
    let probe = p+n*dist;
    if (all(abs(probe)<vec3f(.951))) {
      ao += clamp(1.0-sampleField(probe)/dist,0.0,1.0);
    }
  }
  return Vertex(u.vp*vec4f(p,1),p,n,bary,1.0-.145*ao);
}

fn boxLight(r: vec3f, center: vec3f, width: f32, height: f32) -> f32 {
  let forward=normalize(center);
  let right=normalize(cross(forward,vec3f(0,1,0)));
  let v=vec2f(dot(r,right),dot(r,cross(right,forward)));
  let q=abs(v)/vec2f(width,height);
  return (1.0-smoothstep(.69,1.21,max(q.x,q.y)))*max(0.0,dot(r,forward));
}
@fragment fn fragment(v: Vertex) -> @location(0) vec4f {
  let n=normalize(v.normal);
  let eye=normalize(u.eye.xyz-v.world);
  let r=reflect(-eye,n);
  let key=normalize(vec3f(-.59,.84,.51));
  let rim=normalize(vec3f(.91,.73,-.55));
  let fresnel=pow(1.0-max(dot(n,eye),0.0),3.0);
  let top = smoothstep(-.4,.9,n.y);
  let light = .13+.28*top+.72*max(dot(n,key),0.0);
  var grain=0.0;
  if (u.style.x!=2) { grain=fbm2(v.world.xy*3.4+v.world.z*vec2f(3,-2)); }
  var albedo = mix(vec3f(.001,.079,.078),vec3f(.052,.72,.448),smoothstep(.09,.95,grain));
  var metal = .25;
  if (u.style.x==1) { albedo=vec3f(.92,.313,.117)*(.75+.39*grain); metal=.85; }
  if (u.style.x==2) { albedo=vec3f(.89,.77,.61); metal=.05; }
  // A small amount of colored glaze on the porcelain rabbit.
  var glaze=0.0;
  if (u.style.x==2 && u.scene.x==2) {
    let q = vec3f(abs(v.world.x),v.world.yz);
    let eyeDist = length((q-vec3f(.183,.15,.383))*vec3f(1,.79,1));
    let iris = 1.0-smoothstep(.045,.049,eyeDist);
    let nose = 1.0-smoothstep(.044,.052,distance(q,vec3f(0,.071,.462)));
    let ear = length((q.xy-vec2f(.208+(q.y-.61)*.22,.61))*vec2f(1,.32));
    let pink = (1.0-smoothstep(.052,.061,ear))*smoothstep(-.015,.018,q.z);
    albedo=mix(albedo,vec3f(.94,.305,.226),max(pink*.69,nose));
    albedo=mix(albedo,vec3f(.009,.005,.011),iris);
    glaze=iris;
  }
  let spec=mix(vec3f(1),albedo,metal);
  let reflection = boxLight(r,vec3f(-.84,1,.17),.56,.143)
    + boxLight(r,vec3f(.95,.55,.4),.112,.58)
    + .64*boxLight(r,vec3f(.3,1,-.8),.62,.16);
  var c=albedo*(light+vec3f(.35,.64,.82)*max(dot(n,rim),0.0)*.68);
  c+=spec*(.67*reflection+pow(max(dot(r,key),0.0),32.0)*.47+.26*top*metal);
  c+=vec3f(.32,.85,1)*fresnel*(.23+.7*top);
  c+=vec3f(.97,.46,.19)*pow(max(dot(n,-rim),0.0),3.0)*.079;
  c=mix(c,albedo+vec3f(smoothstep(.94,.999,dot(r,key))),glaze*.98);
  c*=v.ao*v.ao*smoothstep(-1.18,-.52,v.world.y);
  c=pow(c/(.62+c*.72),vec3f(.4545));
  if (u.style.y>.5) {
    let grid = smoothstep(vec3f(0),fwidth(v.bary)*.97,v.bary);
    let line = 1.0-min(grid.x,min(grid.y,grid.z));
    c=mix(c,vec3f(.032,.065,.093),line*.82);
  }
  if (u.style.w>.5) {
    let radius = distance(v.world,hit.position.xyz)-u.brush.z;
    let band = max(fwidth(radius),.002);
    if (hit.position.w>0.0) {
      let ink = select(vec3f(.25,1,.88),vec3f(1,.27,.13),u.style.z==1);
      c=mix(c,ink,.14*(1.0-smoothstep(-band,band,radius))+.86*(1.0-smoothstep(band,band*2.1,abs(radius))));
    }
  }
  return vec4f(c,1);
}
`;
