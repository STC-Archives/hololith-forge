import { type GPUContext } from '../gpu/device';
import { bloom } from '../gpu/bloom';
import {
  BEAM_WAVELENGTHS,
  CAUSTIC_RES,
  CAUSTIC_SCALE,
  OPTICAL_MATERIALS,
  PHOTON_COUNT,
  TABLE_HALF_X,
  TABLE_HALF_Z,
  type SpectralPreset,
} from './optics';

const opticalCommon = /* wgsl */ `
const PI: f32 = 3.14159265;
const CAUSTIC_RES: i32 = ${CAUSTIC_RES};
const CAUSTIC_SCALE: f32 = ${CAUSTIC_SCALE}.0;
const HALF_X: f32 = ${TABLE_HALF_X};
const HALF_Z: f32 = ${TABLE_HALF_Z};

struct SpecUniform {
  camPos: vec4f,       // xyz = eye, w = preset (0 prism, 1 lens, 2 gem)
  camFwd: vec4f,       // xyz = fwd, w = fovTan
  camRight: vec4f,     // xyz = right, w = aspect
  camUp: vec4f,        // xyz = up, w = dispersionScale
  optics: vec4f,       // x = prismAngleRad, y = beamAngleRad, z = baseIor, w = dispB
  flags: vec4f,        // x = beamEnabled, y = intensity, z = frameSeed, w = accumFrames
  dims: vec4f,         // x = width, y = height, z = beamCount, w = exposure
}

fn cauchyIOR(lambdaNm: f32, baseA: f32, dispB: f32, scale: f32) -> f32 {
  let um = max(0.32, lambdaNm * 0.001);
  return baseA + (dispB * scale) / (um * um);
}

fn wavelengthRGB(w: f32) -> vec3f {
  let x1 = (w - 442.0) * select(0.0374, 0.0624, w < 442.0);
  let x2 = (w - 599.8) * select(0.0323, 0.0264, w < 599.8);
  let x3 = (w - 501.1) * select(0.0382, 0.0490, w < 501.1);
  let x = 0.362 * exp(-0.5 * x1 * x1) + 1.056 * exp(-0.5 * x2 * x2) - 0.065 * exp(-0.5 * x3 * x3);

  let y1 = (w - 568.8) * select(0.0247, 0.0213, w < 568.8);
  let y2 = (w - 530.9) * select(0.0322, 0.0613, w < 530.9);
  let y = 0.821 * exp(-0.5 * y1 * y1) + 0.286 * exp(-0.5 * y2 * y2);

  let z1 = (w - 437.0) * select(0.0278, 0.0845, w < 437.0);
  let z2 = (w - 459.0) * select(0.0725, 0.0385, w < 459.0);
  let z = 1.217 * exp(-0.5 * z1 * z1) + 0.681 * exp(-0.5 * z2 * z2);

  return max(vec3f(0.0), vec3f(
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.2040 * y + 1.0570 * z,
  ));
}

fn fresnelDielectric(cosI: f32, etaI: f32, etaT: f32) -> f32 {
  let ci = clamp(abs(cosI), 0.0, 1.0);
  let sinT = (etaI / etaT) * sqrt(max(0.0, 1.0 - ci * ci));
  if (sinT >= 1.0) { return 1.0; }
  let ct = sqrt(max(0.0, 1.0 - sinT * sinT));
  let rs = (etaI * ci - etaT * ct) / (etaI * ci + etaT * ct);
  let rp = (etaT * ci - etaI * ct) / (etaT * ci + etaI * ct);
  return 0.5 * (rs * rs + rp * rp);
}

fn rotY(p: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}

struct Hit {
  t: f32,
  n: vec3f,
  ok: bool,
}

fn intersectConvexPrism(ro: vec3f, rd: vec3f, angle: f32, height: f32, radius: f32, entry: bool) -> Hit {
  let rro = rotY(ro, -angle);
  let rrd = rotY(rd, -angle);
  var tEnter = -1e9;
  var tExit = 1e9;
  var nEnter = vec3f(0.0, 1.0, 0.0);
  var nExit = vec3f(0.0, 1.0, 0.0);

  // 3 equilateral side planes + top/bottom caps
  for (var i = 0; i < 3; i++) {
    let a = f32(i) * (2.0 * PI / 3.0) + PI * 0.5;
    let pn = vec3f(cos(a), 0.0, sin(a));
    let pd = radius * 0.5; // apothem of equilateral triangle
    let denom = dot(pn, rrd);
    let num = pd - dot(pn, rro);
    if (abs(denom) < 1e-6) {
      if (num < 0.0) { return Hit(1e9, vec3f(0.0), false); }
      continue;
    }
    let t = num / denom;
    if (denom < 0.0) {
      if (t > tEnter) { tEnter = t; nEnter = pn; }
    } else {
      if (t < tExit) { tExit = t; nExit = pn; }
    }
  }
  // y in [0.02, height]
  let caps = array<vec2f, 2>(vec2f(-1.0, -0.02), vec2f(1.0, height));
  for (var i = 0; i < 2; i++) {
    let pn = vec3f(0.0, caps[i].x, 0.0);
    let pd = caps[i].y;
    let denom = dot(pn, rrd);
    let num = pd - dot(pn, rro);
    if (abs(denom) < 1e-6) {
      if (num < 0.0) { return Hit(1e9, vec3f(0.0), false); }
      continue;
    }
    let t = num / denom;
    if (denom < 0.0) {
      if (t > tEnter) { tEnter = t; nEnter = pn; }
    } else {
      if (t < tExit) { tExit = t; nExit = pn; }
    }
  }
  if (tEnter > tExit || tExit < 0.001) { return Hit(1e9, vec3f(0.0), false); }
  if (entry) {
    if (tEnter < 0.001) { return Hit(1e9, vec3f(0.0), false); }
    return Hit(tEnter, normalize(rotY(nEnter, angle)), true);
  }
  return Hit(tExit, normalize(rotY(nExit, angle)), true);
}

fn intersectSphere(ro: vec3f, rd: vec3f, center: vec3f, radius: f32, entry: bool) -> Hit {
  let oc = ro - center;
  let b = dot(oc, rd);
  let c = dot(oc, oc) - radius * radius;
  let h = b * b - c;
  if (h < 0.0) { return Hit(1e9, vec3f(0.0), false); }
  let sq = sqrt(h);
  let t = select(-b + sq, -b - sq, entry);
  if (t < 0.001) { return Hit(1e9, vec3f(0.0), false); }
  let p = ro + rd * t;
  return Hit(t, normalize(p - center), true);
}

fn intersectGem(ro: vec3f, rd: vec3f, angle: f32, entry: bool) -> Hit {
  // Brilliant-cut diamond-inspired convex polyhedron (octagonal crown + pavilion)
  let rro = rotY(ro - vec3f(0.0, 0.88, 0.0), -angle);
  let rrd = rotY(rd, -angle);
  var tEnter = -1e9;
  var tExit = 1e9;
  var nEnter = vec3f(0.0, 1.0, 0.0);
  var nExit = vec3f(0.0, 1.0, 0.0);

  // Table cap
  let tPlanes = array<vec4f, 1>(vec4f(0.0, 1.0, 0.0, 0.42));
  for (var i = 0; i < 1; i++) {
    let pn = tPlanes[i].xyz;
    let pd = tPlanes[i].w;
    let denom = dot(pn, rrd);
    let num = pd - dot(pn, rro);
    if (abs(denom) < 1e-6) { if (num < 0.0) { return Hit(1e9, vec3f(0.0), false); } continue; }
    let t = num / denom;
    if (denom < 0.0) { if (t > tEnter) { tEnter = t; nEnter = pn; } }
    else { if (t < tExit) { tExit = t; nExit = pn; } }
  }
  // 8 crown facets + 8 pavilion facets
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * (PI * 0.25);
    let cn = normalize(vec3f(cos(a) * 0.72, 0.69, sin(a) * 0.72));
    let cDen = dot(cn, rrd);
    let cNum = 0.68 - dot(cn, rro);
    if (abs(cDen) >= 1e-6) {
      let t = cNum / cDen;
      if (cDen < 0.0) { if (t > tEnter) { tEnter = t; nEnter = cn; } }
      else { if (t < tExit) { tExit = t; nExit = cn; } }
    } else if (cNum < 0.0) { return Hit(1e9, vec3f(0.0), false); }

    let b = a + PI * 0.125;
    let pn = normalize(vec3f(cos(b) * 0.80, -0.60, sin(b) * 0.80));
    let pDen = dot(pn, rrd);
    let pNum = 0.56 - dot(pn, rro);
    if (abs(pDen) >= 1e-6) {
      let t = pNum / pDen;
      if (pDen < 0.0) { if (t > tEnter) { tEnter = t; nEnter = pn; } }
      else { if (t < tExit) { tExit = t; nExit = pn; } }
    } else if (pNum < 0.0) { return Hit(1e9, vec3f(0.0), false); }
  }

  if (tEnter > tExit || tExit < 0.001) { return Hit(1e9, vec3f(0.0), false); }
  if (entry) {
    if (tEnter < 0.001) { return Hit(1e9, vec3f(0.0), false); }
    return Hit(tEnter, normalize(rotY(nEnter, angle)), true);
  }
  return Hit(tExit, normalize(rotY(nExit, angle)), true);
}

fn intersectOptic(ro: vec3f, rd: vec3f, preset: u32, angle: f32, entry: bool) -> Hit {
  if (preset == 0u) {
    return intersectConvexPrism(ro, rd, angle, 1.55, 1.18, entry);
  } else if (preset == 1u) {
    return intersectSphere(ro, rd, vec3f(0.0, 0.96, 0.0), 0.92, entry);
  }
  return intersectGem(ro, rd, angle, entry);
}

fn hashU(x: u32) -> u32 {
  var v = x;
  v ^= v >> 16u;
  v *= 0x7feb352du;
  v ^= v >> 15u;
  v *= 0x846ca68bu;
  v ^= v >> 16u;
  return v;
}

fn randF(seed: ptr<function, u32>) -> f32 {
  *seed = hashU(*seed + 0x9e3779b9u);
  return f32(*seed) * (1.0 / 4294967296.0);
}
`;

export const spectralClearCode = opticalCommon + /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> floorR: array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> floorG: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> floorB: array<atomic<u32>>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let total = u32(CAUSTIC_RES * CAUSTIC_RES);
  if (i >= total) { return; }
  atomicStore(&floorR[i], 0u);
  atomicStore(&floorG[i], 0u);
  atomicStore(&floorB[i], 0u);
}
`;

export const spectralTracePhotonsCode = opticalCommon + /* wgsl */ `
@group(0) @binding(0) var<uniform> u: SpecUniform;
@group(0) @binding(1) var<storage, read_write> floorR: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> floorG: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> floorB: array<atomic<u32>>;

fn splatFloor(pos: vec3f, col: vec3f) {
  let ux = (pos.x / (2.0 * HALF_X) + 0.5) * f32(CAUSTIC_RES);
  let uz = (pos.z / (2.0 * HALF_Z) + 0.5) * f32(CAUSTIC_RES);
  let ix = i32(floor(ux));
  let iz = i32(floor(uz));
  if (ix < 1 || ix >= CAUSTIC_RES - 1 || iz < 1 || iz >= CAUSTIC_RES - 1) { return; }
  let fx = ux - f32(ix);
  let fz = uz - f32(iz);
  let w00 = (1.0 - fx) * (1.0 - fz);
  let w10 = fx * (1.0 - fz);
  let w01 = (1.0 - fx) * fz;
  let w11 = fx * fz;
  let ws = array<f32, 4>(w00, w10, w01, w11);
  let offs = array<vec2i, 4>(vec2i(0,0), vec2i(1,0), vec2i(0,1), vec2i(1,1));
  for (var k = 0; k < 4; k++) {
    let idx = u32((iz + offs[k].y) * CAUSTIC_RES + (ix + offs[k].x));
    let e = col * ws[k] * CAUSTIC_SCALE;
    if (e.r > 0.0) { atomicAdd(&floorR[idx], u32(min(e.r, 50000.0))); }
    if (e.g > 0.0) { atomicAdd(&floorG[idx], u32(min(e.g, 50000.0))); }
    if (e.b > 0.0) { atomicAdd(&floorB[idx], u32(min(e.b, 50000.0))); }
  }
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pid = id.x;
  if (pid >= ${PHOTON_COUNT}u) { return; }
  var seed = hashU(pid ^ u32(u.flags.z * 1664525.0 + 1013904223.0));
  let preset = u32(u.camPos.w);
  let angle = u.optics.x;
  let beamAngle = u.optics.y;
  let lambdaNm = 390.0 + randF(&seed) * 300.0;
  let ior = cauchyIOR(lambdaNm, u.optics.z, u.optics.w, u.camUp.w);
  let specCol = wavelengthRGB(lambdaNm) * u.flags.y;

  // Source ray depending on preset
  var ro = vec3f(0.0);
  var rd = vec3f(1.0, 0.0, 0.0);
  var energy = 0.055;
  if (preset == 0u) {
    // Collimated ribbon aimed right through the prism center near minimum deviation
    let y = 0.92 + (randF(&seed) - 0.5) * 0.34;
    let zOff = (randF(&seed) - 0.5) * 0.12;
    let dDir = normalize(vec3f(cos(beamAngle), -0.22, sin(beamAngle)));
    ro = vec3f(0.0, y, -0.08 + zOff) - dDir * 3.4;
    rd = dDir;
    energy = 0.16;
  } else if (preset == 1u) {
    // Wide collimated beam illuminating the crystal sphere for heart caustic & chromatic focus
    let a = randF(&seed) * 2.0 * PI;
    let rr = sqrt(randF(&seed)) * 0.90;
    let dDir = normalize(vec3f(cos(beamAngle), -0.34, sin(beamAngle)));
    let upRef = normalize(vec3f(0.0, 1.0, 0.0) - dDir * dDir.y);
    let sideRef = cross(dDir, upRef);
    ro = vec3f(0.0, 0.96, 0.0) - dDir * 3.2 + sideRef * (cos(a) * rr) + upRef * (sin(a) * rr);
    rd = dDir;
    energy = 0.011;
  } else {
    // High-angle spotlight fanning down through faceted gem
    let a = randF(&seed) * 2.0 * PI;
    let rr = sqrt(randF(&seed)) * 0.72;
    let dDir = normalize(vec3f(cos(beamAngle) * 0.55, -0.78, sin(beamAngle) * 0.55));
    let sideRef = normalize(cross(vec3f(0.0, 0.0, 1.0), dDir));
    let upRef = cross(dDir, sideRef);
    ro = vec3f(0.0, 0.92, 0.0) - dDir * 3.1 + sideRef * (cos(a) * rr) + upRef * (sin(a) * rr);
    rd = dDir;
    energy = 0.032;
  }

  let h0 = intersectOptic(ro, rd, preset, angle, true);
  if (!h0.ok) { return; }
  var p = ro + rd * h0.t;
  var n = h0.n;
  var inside = true;
  var curDir = refract(rd, n, 1.0 / ior);
  if (length(curDir) < 0.1) { return; }
  var throughput = energy * (1.0 - fresnelDielectric(dot(-rd, n), 1.0, ior));

  for (var bounce = 0; bounce < 5; bounce++) {
    let h = intersectOptic(p + curDir * 0.002, curDir, preset, angle, !inside);
    if (!h.ok) { break; }
    p = p + curDir * (h.t + 0.002);
    let hitN = select(h.n, -h.n, inside);
    let eta = select(1.0 / ior, ior, inside);
    let F = fresnelDielectric(dot(-curDir, hitN), select(1.0, ior, inside), select(ior, 1.0, inside));
    let nextRefr = refract(curDir, hitN, eta);
    let chooseReflect = length(nextRefr) < 0.1 || randF(&seed) < F * 0.65;
    if (chooseReflect) {
      curDir = reflect(curDir, hitN);
    } else {
      curDir = normalize(nextRefr);
      inside = !inside;
      throughput *= (1.0 - F * 0.35);
      if (!inside) {
        if (curDir.y < -0.005) {
          let tFloor = -p.y / curDir.y;
          if (tFloor > 0.0) {
            splatFloor(p + curDir * tFloor, specCol * throughput);
          }
        }
        return;
      }
    }
  }
}
`;

export const spectralBeamsCode = opticalCommon + /* wgsl */ `
struct BeamSeg {
  a: vec4f,    // xyz = start, w = intensity
  b: vec4f,    // xyz = end, w = width
  col: vec4f,  // rgb = linear color, w = 0
}
@group(0) @binding(0) var<uniform> u: SpecUniform;
@group(0) @binding(1) var<storage, read_write> segs: array<BeamSeg>;

// Traces exact spectral beams (entry white beam + interior rays + dispersed exit rays)
@compute @workgroup_size(32)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= ${BEAM_WAVELENGTHS}u) { return; }
  let preset = u32(u.camPos.w);
  let angle = u.optics.x;
  let beamAngle = u.optics.y;
  let tW = f32(i) / f32(${BEAM_WAVELENGTHS - 1}u);
  let lambdaNm = 400.0 + tW * 280.0;
  let ior = cauchyIOR(lambdaNm, u.optics.z, u.optics.w, u.camUp.w);
  let col = wavelengthRGB(lambdaNm) * u.flags.y;

  var ro = vec3f(0.0);
  var rd = vec3f(1.0, 0.0, 0.0);
  var width = 0.065;
  if (preset == 0u) {
    rd = normalize(vec3f(cos(beamAngle), -0.22, sin(beamAngle)));
    ro = vec3f(0.0, 0.92, -0.08) - rd * 3.4;
    width = 0.072;
  } else if (preset == 1u) {
    let off = (tW - 0.5) * 1.1;
    rd = normalize(vec3f(cos(beamAngle), -0.18, sin(beamAngle)));
    let side = normalize(cross(vec3f(0.0, 1.0, 0.0), rd));
    ro = vec3f(0.0, 1.15, 0.0) - rd * 3.3 + side * off * 0.4;
    width = 0.048;
  } else {
    rd = normalize(vec3f(cos(beamAngle) * 0.55, -0.78, sin(beamAngle) * 0.55));
    ro = vec3f(0.0, 0.92, 0.0) - rd * 3.1;
    width = 0.055;
  }

  let base = i * 3u;
  // Clear slots
  segs[base] = BeamSeg(vec4f(0.0), vec4f(0.0), vec4f(0.0));
  segs[base + 1u] = BeamSeg(vec4f(0.0), vec4f(0.0), vec4f(0.0));
  segs[base + 2u] = BeamSeg(vec4f(0.0), vec4f(0.0), vec4f(0.0));

  let h0 = intersectOptic(ro, rd, preset, angle, true);
  if (!h0.ok) { return; }
  let p0 = ro + rd * h0.t;
  // White entry beam stored only on thread 0
  if (i == 0u) {
    segs[base] = BeamSeg(vec4f(ro, 1.25), vec4f(p0, width * 1.35), vec4f(1.0, 0.96, 0.92, 0.0));
  }
  let d1 = refract(rd, h0.n, 1.0 / ior);
  if (length(d1) < 0.1) { return; }
  let h1 = intersectOptic(p0 + d1 * 0.002, d1, preset, angle, false);
  if (!h1.ok) { return; }
  let p1 = p0 + d1 * (h1.t + 0.002);
  segs[base + 1u] = BeamSeg(vec4f(p0, 0.42), vec4f(p1, width * 0.9), vec4f(col, 0.0));

  let d2 = refract(d1, -h1.n, ior);
  var exitDir = d2;
  if (length(d2) < 0.1) {
    // One internal reflection before exiting
    let rDir = reflect(d1, -h1.n);
    let h2 = intersectOptic(p1 + rDir * 0.002, rDir, preset, angle, false);
    if (!h2.ok) { return; }
    let p2 = p1 + rDir * (h2.t + 0.002);
    exitDir = refract(rDir, -h2.n, ior);
    if (length(exitDir) < 0.1) { return; }
    var len = 4.2;
    if (exitDir.y < -0.005) { len = min(len, -p2.y / exitDir.y); }
    segs[base + 2u] = BeamSeg(vec4f(p2, 0.72), vec4f(p2 + exitDir * len, width * 1.6), vec4f(col, 0.0));
    return;
  }
  var len = 4.5;
  if (exitDir.y < -0.005) { len = min(len, -p1.y / exitDir.y); }
  segs[base + 2u] = BeamSeg(vec4f(p1, 0.85), vec4f(p1 + exitDir * len, width * 1.7), vec4f(col, 0.0));
}
`;

export const spectralResolveHCode = opticalCommon + /* wgsl */ `
@group(0) @binding(0) var<uniform> u: SpecUniform;
@group(0) @binding(1) var<storage, read> floorR: array<u32>;
@group(0) @binding(2) var<storage, read> floorG: array<u32>;
@group(0) @binding(3) var<storage, read> floorB: array<u32>;
@group(0) @binding(4) var dst: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (i32(id.x) >= CAUSTIC_RES || i32(id.y) >= CAUSTIC_RES) { return; }
  let ix = i32(id.x);
  let iz = i32(id.y);
  let inv = 1.0 / (CAUSTIC_SCALE * max(1.0, u.flags.w));
  let weights = array<f32, 5>(1.0, 4.0, 6.0, 4.0, 1.0);
  var sum = vec3f(0.0);
  for (var k = -2; k <= 2; k++) {
    let sx = clamp(ix + k, 0, CAUSTIC_RES - 1);
    let idx = u32(iz * CAUSTIC_RES + sx);
    sum += vec3f(f32(floorR[idx]), f32(floorG[idx]), f32(floorB[idx])) * weights[k + 2];
  }
  let col = min((sum * (1.0 / 16.0)) * inv * 38.0, vec3f(18.0));
  textureStore(dst, id.xy, vec4f(col, 1.0));
}
`;

export const spectralResolveVCode = opticalCommon + /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (i32(id.x) >= CAUSTIC_RES || i32(id.y) >= CAUSTIC_RES) { return; }
  let ix = i32(id.x);
  let iz = i32(id.y);
  let weights = array<f32, 5>(1.0, 4.0, 6.0, 4.0, 1.0);
  var sum = vec3f(0.0);
  for (var k = -2; k <= 2; k++) {
    let sz = clamp(iz + k, 0, CAUSTIC_RES - 1);
    sum += textureLoad(src, vec2u(u32(ix), u32(sz)), 0).rgb * weights[k + 2];
  }
  textureStore(dst, id.xy, vec4f(sum * (1.0 / 16.0), 1.0));
}
`;

export const spectralRenderCode = opticalCommon + /* wgsl */ `
struct BeamSeg {
  a: vec4f,
  b: vec4f,
  col: vec4f,
}

@group(0) @binding(0) var<uniform> u: SpecUniform;
@group(0) @binding(1) var causticTex: texture_2d<f32>;
@group(0) @binding(2) var causticSampler: sampler;
@group(0) @binding(3) var<storage, read> segs: array<BeamSeg>;
@group(0) @binding(4) var dst: texture_storage_2d<rgba16float, write>;

fn readCaustic(pos: vec3f) -> vec3f {
  let uv = vec2f(pos.x / (2.0 * HALF_X) + 0.5, pos.z / (2.0 * HALF_Z) + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return vec3f(0.0);
  }
  return textureSampleLevel(causticTex, causticSampler, uv, 0.0).rgb;
}

fn shadeFloor(p: vec3f, rd: vec3f) -> vec3f {
  // Dark obsidian optical breadboard with fine grid, M6 mounting dots and brushed rim
  let gx = abs(fract(p.x * 2.0 + 0.5) - 0.5);
  let gz = abs(fract(p.z * 2.0 + 0.5) - 0.5);
  let line = 1.0 - smoothstep(0.0, 0.015, min(gx, gz));
  let hole = 1.0 - smoothstep(0.032, 0.052, length(vec2f(fract(p.x * 2.0) - 0.5, fract(p.z * 2.0) - 0.5)));

  let edgeX = smoothstep(HALF_X, HALF_X - 0.9, abs(p.x));
  let edgeZ = smoothstep(HALF_Z, HALF_Z - 0.7, abs(p.z));
  let edgeFade = edgeX * edgeZ;
  let bevel = (1.0 - smoothstep(0.0, 0.08, min(HALF_X - abs(p.x), HALF_Z - abs(p.z)))) * 0.025;
  var albedo = vec3f(0.007, 0.009, 0.015);
  albedo += vec3f(0.009, 0.013, 0.022) * line * 0.65;
  albedo *= (1.0 - hole * 0.6);

  // Subtle ambient contact shadow under the optic
  let rDist = length(p.xz);
  let ao = smoothstep(0.45, 1.55, rDist) * 0.65 + 0.35;
  let caust = readCaustic(p);
  let skyBounce = vec3f(0.004, 0.006, 0.012) * max(0.0, -rd.y + 0.25);
  let rim = pow(1.0 - clamp(-rd.y, 0.0, 1.0), 4.0) * vec3f(0.014, 0.019, 0.030);
  return (albedo * ao + caust + skyBounce) * edgeFade + (rim + vec3f(bevel)) * edgeFade;
}

fn traceGlassChannel(p0: vec3f, n0: vec3f, rd: vec3f, preset: u32, angle: f32, ior: f32) -> vec3f {
  let d1 = refract(rd, n0, 1.0 / ior);
  if (length(d1) < 0.1) { return vec3f(0.08); }
  let h1 = intersectOptic(p0 + d1 * 0.002, d1, preset, angle, false);
  if (!h1.ok) { return vec3f(0.0); }
  let p1 = p0 + d1 * (h1.t + 0.002);
  let d2 = refract(d1, -h1.n, ior);
  var outDir = d2;
  if (length(d2) < 0.1) {
    outDir = reflect(d1, -h1.n);
  }
  var bg = vec3f(0.012, 0.016, 0.030) + vec3f(0.035, 0.052, 0.088) * pow(max(0.0, outDir.y), 2.0);
  if (outDir.y < -0.005) {
    let tf = -p1.y / outDir.y;
    if (tf > 0.0) {
      let fp = p1 + outDir * tf;
      if (abs(fp.x) < HALF_X && abs(fp.z) < HALF_Z) {
        bg = shadeFloor(fp, outDir);
      }
    }
  }
  let l1 = normalize(vec3f(-0.45, 0.72, 0.52));
  let l2 = normalize(vec3f(0.68, 0.55, -0.48));
  bg += vec3f(1.8, 1.75, 1.65) * pow(max(0.0, dot(outDir, l1)), 56.0);
  bg += vec3f(0.65, 0.85, 1.35) * pow(max(0.0, dot(outDir, l2)), 28.0);
  return bg;
}

fn hitBeamAABB(ro: vec3f, rd: vec3f, bmin: vec3f, bmax: vec3f, maxT: f32) -> bool {
  let inv = 1.0 / select(rd, vec3f(1e-5), abs(rd) < vec3f(1e-5));
  let t0 = (bmin - ro) * inv;
  let t1 = (bmax - ro) * inv;
  let tmin = min(t0, t1);
  let tmax = max(t0, t1);
  let nearT = max(max(tmin.x, tmin.y), tmin.z);
  let farT = min(min(tmax.x, tmax.y), tmax.z);
  return farT >= max(0.0, nearT) && nearT <= maxT;
}

fn segDistGlow(ro: vec3f, rd: vec3f, maxT: f32, a: vec3f, b: vec3f, width: f32) -> f32 {
  let ba = b - a;
  let ba2 = max(1e-5, dot(ba, ba));
  let oa = ro - a;
  let db = dot(rd, ba);
  let denom = max(1e-4, ba2 - db * db);
  let s = clamp((dot(oa, ba) - dot(oa, rd) * db) / denom, 0.0, 1.0);
  let t = clamp(dot(a + ba * s - ro, rd), 0.0, maxT);
  let diff = (ro + rd * t) - (a + ba * s);
  let d2 = dot(diff, diff);
  let invW2 = 1.0 / (width * width);
  if (d2 * invW2 > 8.0) { return 0.0; }
  let falloff = exp(-d2 * invW2);
  let core = exp(-d2 * invW2 * 6.5);
  let endFade = smoothstep(0.0, 0.04, s) * (1.0 - smoothstep(0.76, 1.0, s) * 0.42);
  return (falloff * 0.34 + core * 0.88) * endFade;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) p: vec3u) {
  let w = u32(u.dims.x);
  let h = u32(u.dims.y);
  if (p.x >= w || p.y >= h) { return; }

  let ndc = vec2f((f32(p.x) + 0.5) / f32(w) * 2.0 - 1.0, 1.0 - (f32(p.y) + 0.5) / f32(h) * 2.0);
  let rd = normalize(u.camFwd.xyz + u.camRight.xyz * (ndc.x * u.camFwd.w * u.camRight.w) + u.camUp.xyz * (ndc.y * u.camFwd.w));
  let ro = u.camPos.xyz;
  let preset = u32(u.camPos.w);
  let angle = u.optics.x;

  // Darkroom ambient backdrop
  var col = mix(vec3f(0.004, 0.006, 0.013), vec3f(0.011, 0.015, 0.028), clamp(rd.y * 0.7 + 0.4, 0.0, 1.0));
  var maxT = 22.0;

  if (rd.y < -0.001) {
    let tf = -ro.y / rd.y;
    if (tf > 0.0 && tf < maxT) {
      let fp = ro + rd * tf;
      if (abs(fp.x) < HALF_X && abs(fp.z) < HALF_Z) {
        maxT = tf;
        col = shadeFloor(fp, rd);
      }
    }
  }

  // Primary optic glass rendering with RGB spectral dispersion sharing entry intersection
  let hGlass = intersectOptic(ro, rd, preset, angle, true);
  if (hGlass.ok && hGlass.t < maxT) {
    maxT = hGlass.t;
    let hp = ro + rd * hGlass.t;
    let n = hGlass.n;
    let F = fresnelDielectric(dot(-rd, n), 1.0, u.optics.z);
    let rDir = reflect(rd, n);
    let l1 = normalize(vec3f(-0.45, 0.72, 0.52));
    let l2 = normalize(vec3f(0.68, 0.55, -0.48));
    let refl = vec3f(0.015, 0.024, 0.044)
      + vec3f(2.2, 2.1, 1.9) * pow(max(0.0, dot(rDir, l1)), 96.0)
      + vec3f(0.65, 0.85, 1.35) * pow(max(0.0, dot(rDir, l2)), 48.0);

    let iorR = cauchyIOR(650.0, u.optics.z, u.optics.w, u.camUp.w);
    let iorG = cauchyIOR(532.0, u.optics.z, u.optics.w, u.camUp.w);
    let iorB = cauchyIOR(445.0, u.optics.z, u.optics.w, u.camUp.w);
    let refr = vec3f(
      traceGlassChannel(hp, n, rd, preset, angle, iorR).r,
      traceGlassChannel(hp, n, rd, preset, angle, iorG).g,
      traceGlassChannel(hp, n, rd, preset, angle, iorB).b,
    );
    let edge = pow(1.0 - max(0.0, dot(-rd, n)), 3.2);
    col = mix(refr, refl, clamp(F + 0.05, 0.0, 0.90)) + vec3f(0.45, 0.65, 0.95) * edge * 0.20;
  }

  // Analytic Tyndall volumetric spectral beams with AABB early reject and stride-2 sampling
  if (u.flags.x > 0.5 && hitBeamAABB(ro, rd, vec3f(-4.1, -0.1, -3.2), vec3f(4.6, 3.6, 3.2), maxT + 0.35)) {
    var beamGlow = vec3f(0.0);
    // Entry white collimated beam stored in slot 0
    let entry = segs[0u];
    if (entry.a.w > 0.001) {
      let g0 = segDistGlow(ro, rd, maxT + 0.2, entry.a.xyz, entry.b.xyz, entry.b.w);
      beamGlow += entry.col.rgb * (g0 * entry.a.w * 0.16);
    }
    // Sample every 2nd wavelength for continuous spectrum at half the ALU cost
    for (var i = 0u; i < ${BEAM_WAVELENGTHS}u; i += 2u) {
      let base = i * 3u;
      let s1 = segs[base + 1u];
      if (s1.a.w > 0.001) {
        let g1 = segDistGlow(ro, rd, maxT + 0.2, s1.a.xyz, s1.b.xyz, s1.b.w);
        beamGlow += s1.col.rgb * (g1 * s1.a.w * 0.26);
      }
      let s2 = segs[base + 2u];
      if (s2.a.w > 0.001) {
        let g2 = segDistGlow(ro, rd, maxT + 0.2, s2.a.xyz, s2.b.xyz, s2.b.w);
        beamGlow += s2.col.rgb * (g2 * s2.a.w * 0.27);
      }
    }
    col += beamGlow;
  }

  textureStore(dst, p.xy, vec4f(min(col, vec3f(14.0)), 1.0));
}
`;

export const spectralTonemapFrag = /* wgsl */ `
@group(0) @binding(0) var<uniform> u: SpecUniform;
@group(0) @binding(1) var hdr: texture_2d<f32>;
@group(0) @binding(2) var glowTex: texture_2d<f32>;
@group(0) @binding(3) var lin: sampler;

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let dims = vec2f(textureDimensions(hdr));
  let uv = pos.xy / dims;
  let base = textureLoad(hdr, vec2u(pos.xy), 0).rgb;
  let glare = textureSampleLevel(glowTex, lin, uv, 0.0).rgb;
  var col = (base + glare * 0.42) * u.dims.w;
  col = aces(col);
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

export interface SpectralRenderOptions {
  eye: readonly [number, number, number];
  fwd: readonly [number, number, number];
  right: readonly [number, number, number];
  up: readonly [number, number, number];
  fovTan: number;
  aspect: number;
  preset: SpectralPreset;
  dispersionScale: number;
  prismAngleDeg: number;
  beamAngleDeg: number;
  intensity: number;
  exposure: number;
  beam: boolean;
  resetAccum: boolean;
}

export function createSpectralRenderer(gpu: GPUContext) {
  const uniform = gpu.uniform('spectral uniform', Array(28).fill(0));
  const totalPixels = CAUSTIC_RES * CAUSTIC_RES;
  const floorR = gpu.buffer('spectral floor R', totalPixels * 4);
  const floorG = gpu.buffer('spectral floor G', totalPixels * 4);
  const floorB = gpu.buffer('spectral floor B', totalPixels * 4);
  const causticTemp = gpu.texture('spectral caustic temp', CAUSTIC_RES, CAUSTIC_RES, 'rgba16float');
  const causticTex = gpu.texture('spectral caustic filtered', CAUSTIC_RES, CAUSTIC_RES, 'rgba16float');
  const causticSampler = gpu.device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const segs = gpu.buffer('spectral beams', BEAM_WAVELENGTHS * 3 * 48);

  const clearPass = gpu.kernel('spectral · clear', spectralClearCode)(
    [floorR, floorG, floorB], Math.ceil(totalPixels / 256),
  );
  const photonPass = gpu.kernel('spectral · photons', spectralTracePhotonsCode)(
    [uniform, floorR, floorG, floorB], Math.ceil(PHOTON_COUNT / 128),
  );
  const beamPass = gpu.kernel('spectral · beams', spectralBeamsCode)(
    [uniform, segs], 1,
  );
  const resolveHPass = gpu.kernel('spectral · resolve H', spectralResolveHCode)(
    [uniform, floorR, floorG, floorB, causticTemp], CAUSTIC_RES / 8, CAUSTIC_RES / 8,
  );
  const resolveVPass = gpu.kernel('spectral · resolve V', spectralResolveVCode)(
    [causticTemp, causticTex], CAUSTIC_RES / 8, CAUSTIC_RES / 8,
  );
  const renderKernel = gpu.kernel('spectral · render', spectralRenderCode);
  const glow = bloom(gpu);
  const tonemap = gpu.screenPipeline('spectral · tonemap', opticalCommon + spectralTonemapFrag);

  let images: ReturnType<typeof glow> | undefined;
  let renderPass: ReturnType<typeof renderKernel> | undefined;
  let present: ReturnType<typeof tonemap> | undefined;
  let accumFrames = 0;
  let frameSeed = 1;
  const data = new Float32Array(28);

  function resize(width: number, height: number) {
    images?.dispose();
    images = glow(width, height);
    renderPass = renderKernel(
      [uniform, causticTex, causticSampler, segs, images.source],
      Math.ceil(width / 8),
      Math.ceil(height / 8),
    );
    present = tonemap([uniform, images.source, images.glow, images.linear]);
  }

  function render(opts: SpectralRenderOptions, width: number, height: number) {
    if (!images || !renderPass || !present) resize(width, height);
    if (opts.resetAccum) {
      accumFrames = 0;
    }
    const mat = OPTICAL_MATERIALS[opts.preset];
    const shouldAccum = accumFrames < 128;
    if (shouldAccum) accumFrames++;
    frameSeed = (frameSeed + 1) & 0xffff;

    data[0] = opts.eye[0];
    data[1] = opts.eye[1];
    data[2] = opts.eye[2];
    data[3] = opts.preset === 'prism' ? 0 : opts.preset === 'lens' ? 1 : 2;
    data[4] = opts.fwd[0];
    data[5] = opts.fwd[1];
    data[6] = opts.fwd[2];
    data[7] = opts.fovTan;
    data[8] = opts.right[0];
    data[9] = opts.right[1];
    data[10] = opts.right[2];
    data[11] = opts.aspect;
    data[12] = opts.up[0];
    data[13] = opts.up[1];
    data[14] = opts.up[2];
    data[15] = opts.dispersionScale;
    data[16] = (opts.prismAngleDeg * Math.PI) / 180;
    data[17] = (opts.beamAngleDeg * Math.PI) / 180;
    data[18] = mat.baseIor;
    data[19] = mat.dispersionB;
    data[20] = opts.beam ? 1 : 0;
    data[21] = opts.intensity;
    data[22] = frameSeed;
    data[23] = accumFrames;
    data[24] = width;
    data[25] = height;
    data[26] = BEAM_WAVELENGTHS;
    data[27] = opts.exposure;
    gpu.device.queue.writeBuffer(uniform, 0, data);

    const encoder = gpu.device.createCommandEncoder();
    const cpass = encoder.beginComputePass();
    if (opts.resetAccum) {
      clearPass(cpass);
      beamPass(cpass);
    }
    if (shouldAccum) {
      photonPass(cpass);
      resolveHPass(cpass);
      resolveVPass(cpass);
    }
    renderPass!(cpass);
    images!.dispatch(cpass);
    cpass.end();
    present!(encoder);
    gpu.device.queue.submit([encoder.finish()]);
  }

  return {
    resize,
    render,
    get accumFrames() { return accumFrames; },
    get converged() { return accumFrames >= 128; },
    dispose() {
      images?.dispose();
    },
  };
}
