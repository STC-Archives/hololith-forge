export const cells = 80;
export const grid = `
const N = ${cells}u;
const S = N+1u;
fn volume(p: vec3u) -> u32 { return p.x+S*(p.y+S*p.z); }
fn point(p: vec3u) -> vec3f { return vec3f(p)*(2.0/f32(N))-1.0; }
`;

export const view = `
struct View {
  vp: mat4x4f,
  inverse: mat4x4f,
  eye: vec4f,
  brush: vec4f,  // NDC pointer, radius, strength
  style: vec4f,  // material, wireframe, tool, pointer visibility
  scene: vec4f,  // preset, stroke phase, viewport size
};
struct Hit { position: vec4f, previous: vec4f };
@group(0) @binding(0) var<uniform> u: View;
fn ray(ndc: vec2f) -> vec3f {
  let far = u.inverse*vec4f(ndc,1,1);
  return normalize(far.xyz/far.w-u.eye.xyz);
}
`;

const shapes = `
fn segment(p: vec3f, a: vec3f, b: vec3f) -> f32 {
  let ab=b-a;
  return length(p-a-ab*clamp(dot(p-a,ab)/max(dot(ab,ab),1e-8),0.0,1.0));
}
fn join(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k-abs(a-b),0.0);
  return min(a,b)-h*h*.25/k;
}
fn seal(p: vec3f, d: f32) -> f32 {
  return max(d,max(max(abs(p.x),abs(p.y)),abs(p.z))-.965);
}
`;

export const seed = grid + view + shapes + `
@group(0) @binding(1) var<storage,read> spine: array<vec4f>;
@group(0) @binding(2) var<storage,read_write> density: array<f32>;

fn rabbit(p: vec3f) -> f32 {
  let q = vec3f(abs(p.x),p.yz);
  let body = length((p-vec3f(0,-.42,0))*vec3f(1.14,1,1.12))-.47;
  let head = length((p-vec3f(0,.095,.07))*vec3f(.88,1,1.08))-.385;
  let ear = segment(q*vec3f(1,1,1.47),vec3f(.16,.32,.012),vec3f(.26,.80,-.03))-.127;
  var d = join(join(body,head,.12),ear,.07);
  let inner = segment(q,vec3f(.18,.45,.116),vec3f(.252,.77,.085))-.086;
  d = -join(-d,inner,.02);
  d = join(d,length((q-vec3f(.286,-.717,.209))*vec3f(.83,1,.6))-.158,.068);
  d = join(d,segment(q,vec3f(.267,-.255,.25),vec3f(.337,-.452,.238))-.117,.055);
  d = join(d,length(p-vec3f(0,-.547,-.415))-.155,.045);
  d = join(d,length((q-vec3f(.078,.012,.39))*vec3f(.91,1,1.34))-.114,.054);
  d = join(d,length(p-vec3f(0,.071,.462))-.046,.023);
  let eye = length((q-vec3f(.183,.15,.383))*vec3f(1,.79,1))-.043;
  return join(d,eye,.013);
}

@compute @workgroup_size(4,4,4)
fn main(@builtin(global_invocation_id) c: vec3u) {
  if (any(c>=vec3u(S))) { return; }
  let p=point(c);
  var value = 10.0;
  if (u.scene.x<.5) {
    for (var k=1u;k<arrayLength(&spine);k++) {
      value = min(value,segment(p,spine[k-1].xyz,spine[k].xyz)-.185);
    }
  } else if (u.scene.x<1.5) {
    let s=p*8.15;
    let sheet = (abs(dot(sin(s),cos(s.yzx)))-.48)*.087;
    value = -join(-sheet,.86-length(p),.066);
  } else {
    value = rabbit(p);
  }
  density[volume(c)] = seal(p,value);
}
`;

export const sample = `
@group(0) @binding(1) var<storage,read> field: array<f32>;
fn at(c: vec3u) -> f32 { return field[volume(c)]; }
fn sampleField(p: vec3f) -> f32 {
  let q = clamp((p+1.0)*(.5*f32(N)),vec3f(0),vec3f(f32(N)-.0001));
  let c = vec3u(q);
  let w = fract(q);
  let x=vec3u(1,0,0); let y=vec3u(0,1,0); let z=vec3u(0,0,1);
  return mix(mix(mix(at(c),at(c+x),w.x),mix(at(c+y),at(c+x+y),w.x),w.y),
    mix(mix(at(c+z),at(c+x+z),w.x),mix(at(c+y+z),at(c+x+y+z),w.x),w.y),w.z);
}
`;

// Anchor the drag to a plane through the first surface hit. Otherwise adding
// clay would cause the next sample to march towards the camera every frame.
export const pick = grid + view + sample + `
@group(0) @binding(2) var<storage,read_write> hit: Hit;
@compute @workgroup_size(1)
fn main() {
  let o = u.eye.xyz;
  let d = ray(u.brush.xy);
  let axis = normalize(-o);
  if (u.scene.y>1.5 && hit.position.w>0.0) {
    let t = dot(hit.position.xyz-o,axis)/dot(d,axis);
    hit.previous=hit.position;
    hit.position=vec4f(o+d*t,1);
    return;
  }
  let a = (-1.0-o)/d;
  let b = (1.0-o)/d;
  let enter = min(a,b);
  let leave = max(a,b);
  let first = max(max(enter.x,enter.y),max(enter.z,0.0));
  let last = min(min(leave.x,leave.y),leave.z);
  var h = vec4f(o-d*dot(o,axis)/dot(d,axis),0);
  var prev = 1.0;
  let stepSize = 1.0/f32(N);
  for (var t=first;t<=last;t+=stepSize) {
    let f=sampleField(o+d*t);
    if (f<=0) {
      h = vec4f(o+d*(t+stepSize*f/max(prev-f,1e-7)),1);
      break;
    }
    prev=f;
  }
  if (h.w==0 && u.style.z<.5 && all(abs(h.xyz)<vec3f(.965))) { h.w=1; }
  hit.position=h;
  hit.previous=h;
}
`;

export const sculpt = grid + view + shapes + sample + `
@group(0) @binding(2) var<storage,read> hit: Hit;
@group(0) @binding(3) var<storage,read_write> result: array<f32>;
@compute @workgroup_size(4,4,4)
fn main(@builtin(global_invocation_id) c: vec3u) {
  if (any(c>=vec3u(S))) { return; }
  let idx = volume(c);
  let old = field[idx];
  let p = point(c);
  var value=old;
  if (hit.position.w>0.0 && all(c>vec3u(0)) && all(c<vec3u(N))) {
    let dist = segment(p,hit.position.xyz,hit.previous.xyz);
    let r = u.brush.z;
    let k = .46*r;
    if (u.style.z<.5) {
      value = join(old,dist-r,k);
    } else if (u.style.z<1.5) {
      value = -join(-old,dist-r,k);
    } else if (dist<r) {
      let avg=(field[idx+1]+field[idx-1]+field[idx+S]+field[idx-S]+field[idx+S*S]+field[idx-S*S])/6.0;
      value=mix(old,avg,1.0-smoothstep(0.0,r,dist));
    }
  }
  result[idx] = seal(p,mix(old,value,u.brush.w));
}
`;
