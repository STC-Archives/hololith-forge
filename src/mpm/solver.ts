import { type GPUContext } from '../gpu/device';
import { sceneTarget } from '../gpu/target';
import {
  FIXED_SCALE,
  GRID_CELLS,
  GRID_DX,
  GRID_INV_DX,
  GRID_X,
  GRID_Y,
  GRID_Z,
  PARTICLE_COUNT,
  WORLD_X,
  WORLD_Y,
  WORLD_Z,
  generateMpmParticles,
  type MpmPreset,
} from './math';

const mpmCommon = /* wgsl */ `
const GRID_X: i32 = ${GRID_X};
const GRID_Y: i32 = ${GRID_Y};
const GRID_Z: i32 = ${GRID_Z};
const GRID_CELLS: u32 = ${GRID_CELLS}u;
const DX: f32 = ${GRID_DX};
const INV_DX: f32 = ${GRID_INV_DX}.0;
const FIXED: f32 = ${FIXED_SCALE}.0;

struct MpmUniform {
  step: vec4f,      // x = dt, y = gravity, z = stiffness, w = material (0 snow, 1 sand, 2 jelly)
  impactor: vec4f,  // xyz = sphere center, w = radius (<= 0 disables)
  impVel: vec4f,    // xyz = sphere velocity, w = friction
  extra: vec4f,     // x = count, y = time, z = impulseX, w = impulseY
}

struct Particle {
  posJp: vec4f,   // xyz = pos, w = Jp
  velAux: vec4f,  // xyz = vel, w = display strain
  c0: vec4f,
  c1: vec4f,
  c2: vec4f,
  f0: vec4f,
  f1: vec4f,
  f2: vec4f,
}

fn cellIndex(ix: i32, iy: i32, iz: i32) -> u32 {
  return u32((iz * GRID_Y + iy) * GRID_X + ix);
}

fn getC(p: Particle) -> mat3x3f {
  return mat3x3f(p.c0.xyz, p.c1.xyz, p.c2.xyz);
}

fn getF(p: Particle) -> mat3x3f {
  return mat3x3f(p.f0.xyz, p.f1.xyz, p.f2.xyz);
}

fn det3(m: mat3x3f) -> f32 {
  return dot(m[0], cross(m[1], m[2]));
}

fn frobNorm(m: mat3x3f) -> f32 {
  return sqrt(dot(m[0], m[0]) + dot(m[1], m[1]) + dot(m[2], m[2]));
}

fn svd3(F: mat3x3f) -> array<mat3x3f, 3> {
  // Returns [U, diag(sigma), V]
  let Ft = transpose(F);
  var a = Ft * F;
  var V = mat3x3f(
    vec3f(1.0, 0.0, 0.0),
    vec3f(0.0, 1.0, 0.0),
    vec3f(0.0, 0.0, 1.0),
  );
  for (var sweep = 0u; sweep < 3u; sweep++) {
    if (abs(a[1][0]) + abs(a[2][0]) + abs(a[2][1]) < 1e-6) { break; }
    for (var pair = 0u; pair < 3u; pair++) {
      let p = select(0u, 1u, pair == 2u);
      let q = select(select(2u, 1u, pair == 0u), 2u, pair == 2u);
      let apq = a[q][p];
      if (abs(apq) < 1e-8) { continue; }
      let app = a[p][p];
      let aqq = a[q][q];
      let tau = (aqq - app) / (2.0 * apq);
      let sgn = select(-1.0, 1.0, tau >= 0.0);
      let t = sgn / (abs(tau) + sqrt(1.0 + tau * tau));
      let c = 1.0 / sqrt(1.0 + t * t);
      let s = t * c;

      for (var k = 0u; k < 3u; k++) {
        if (k == p || k == q) { continue; }
        let akp = a[p][k];
        let akq = a[q][k];
        a[p][k] = c * akp - s * akq;
        a[k][p] = a[p][k];
        a[q][k] = s * akp + c * akq;
        a[k][q] = a[q][k];
      }
      a[p][p] = c * c * app - 2.0 * s * c * apq + s * s * aqq;
      a[q][q] = s * s * app + 2.0 * s * c * apq + c * c * aqq;
      a[q][p] = 0.0;
      a[p][q] = 0.0;

      for (var k = 0u; k < 3u; k++) {
        let vkp = V[p][k];
        let vkq = V[q][k];
        V[p][k] = c * vkp - s * vkq;
        V[q][k] = s * vkp + c * vkq;
      }
    }
  }
  var s0 = sqrt(max(1e-5, a[0][0]));
  var s1 = sqrt(max(1e-5, a[1][1]));
  var s2 = sqrt(max(1e-5, a[2][2]));
  let FV = F * V;
  var U = mat3x3f(FV[0] / s0, FV[1] / s1, FV[2] / s2);
  if (det3(U) < 0.0) {
    if (s0 <= s1 && s0 <= s2) { s0 = -s0; U[0] = -U[0]; }
    else if (s1 <= s2) { s1 = -s1; U[1] = -U[1]; }
    else { s2 = -s2; U[2] = -U[2]; }
  }
  let Sig = mat3x3f(
    vec3f(s0, 0.0, 0.0),
    vec3f(0.0, s1, 0.0),
    vec3f(0.0, 0.0, s2),
  );
  return array<mat3x3f, 3>(U, Sig, V);
}
`;

export const mpmClearCode = mpmCommon + /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> gridData: array<atomic<i32>>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= GRID_CELLS) { return; }
  let b = i * 4u;
  atomicStore(&gridData[b + 0u], 0);
  atomicStore(&gridData[b + 1u], 0);
  atomicStore(&gridData[b + 2u], 0);
  atomicStore(&gridData[b + 3u], 0);
}
`;

export const mpmP2GCode = mpmCommon + /* wgsl */ `
@group(0) @binding(0) var<uniform> u: MpmUniform;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> gridData: array<atomic<i32>>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let idx = id.x;
  if (idx >= u32(u.extra.x)) { return; }
  var p = particles[idx];
  let dt = u.step.x;
  let stiff = u.step.z;
  let matKind = u32(u.step.w);
  let pVol = 0.0000085;
  let pMass = 1.0;

  let xp = p.posJp.xyz * INV_DX;
  let base = vec3i(floor(xp - vec3f(0.5)));
  let fx = xp - vec3f(base);
  let w0 = 0.5 * (1.5 - fx) * (1.5 - fx);
  let w1 = 0.75 - (fx - 1.0) * (fx - 1.0);
  let w2 = 0.5 * (fx - 0.5) * (fx - 0.5);
  let w = array<vec3f, 3>(w0, w1, w2);

  let F = getF(p);
  let svd = svd3(F);
  let U = svd[0];
  let V = svd[2];
  let R = U * transpose(V);
  var sig = vec3f(svd[1][0][0], svd[1][1][1], svd[1][2][2]);
  var jp = p.posJp.w;
  var strainVis = 0.0;

  var E = 62000.0 * stiff;
  var nu = 0.22;
  var mu = E / (2.0 * (1.0 + nu));
  var lam = E * nu / ((1.0 + nu) * (1.0 - 2.0 * nu));
  var stressMat = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));

  if (matKind == 0u) {
    // Snow: hardening elastoplasticity (Stomakhin 2013)
    let h = clamp(exp(8.0 * (1.0 - jp)), 0.35, 10.0);
    mu *= h;
    lam *= h;
    let J = clamp(sig.x * sig.y * sig.z, 0.3, 2.2);
    let P = 2.0 * mu * (F - R) * transpose(F) + (lam * (J - 1.0) * J) * mat3x3f(vec3f(1,0,0), vec3f(0,1,0), vec3f(0,0,1));
    stressMat = (-dt * 4.0 * INV_DX * INV_DX * pVol) * P;
    strainVis = clamp((1.0 - jp) * 3.8 + frobNorm(F - R) * 1.4, 0.0, 1.0);
  } else if (matKind == 1u) {
    // Dry sand: Drucker-Prager isotropic stress from log strain
    let e0 = 48000.0 * stiff;
    let muS = e0 / (2.0 * (1.0 + 0.28));
    let lamS = e0 * 0.28 / ((1.0 + 0.28) * (1.0 - 0.56));
    let eps = log(clamp(abs(sig), vec3f(0.25), vec3f(2.0)));
    let tr = eps.x + eps.y + eps.z;
    let invS = vec3f(1.0) / clamp(abs(sig), vec3f(0.25), vec3f(2.0));
    let diag = (2.0 * muS * eps + vec3f(lamS * tr)) * invS;
    let D = mat3x3f(vec3f(diag.x, 0.0, 0.0), vec3f(0.0, diag.y, 0.0), vec3f(0.0, 0.0, diag.z));
    let P = U * D * transpose(V) * transpose(F);
    stressMat = (-dt * 4.0 * INV_DX * INV_DX * pVol) * P;
    strainVis = clamp(length(eps - vec3f(tr / 3.0)) * 5.0 + abs(tr) * 2.5, 0.0, 1.0);
  } else {
    // Elastic jelly: Neo-Hookean / Fixed corotated
    E = 36000.0 * stiff;
    nu = 0.32;
    mu = E / (2.0 * (1.0 + nu));
    lam = E * nu / ((1.0 + nu) * (1.0 - 2.0 * nu));
    let J = clamp(det3(F), 0.3, 2.6);
    let P = 2.0 * mu * (F - R) * transpose(F) + (lam * (J - 1.0) * J) * mat3x3f(vec3f(1,0,0), vec3f(0,1,0), vec3f(0,0,1));
    stressMat = (-dt * 4.0 * INV_DX * INV_DX * pVol) * P;
    strainVis = clamp(frobNorm(F - R) * 2.1, 0.0, 1.0);
  }

  // Guard against extreme stress spikes on coarse substeps
  stressMat[0] = clamp(stressMat[0], vec3f(-18.0), vec3f(18.0));
  stressMat[1] = clamp(stressMat[1], vec3f(-18.0), vec3f(18.0));
  stressMat[2] = clamp(stressMat[2], vec3f(-18.0), vec3f(18.0));

  p.velAux.w = mix(p.velAux.w, strainVis, 0.25);
  particles[idx] = p;

  let affine = stressMat + pMass * getC(p);
  let vp = p.velAux.xyz;

  for (var i = 0; i < 3; i++) {
    let gx = base.x + i;
    if (gx < 0 || gx >= GRID_X) { continue; }
    for (var j = 0; j < 3; j++) {
      let gy = base.y + j;
      if (gy < 0 || gy >= GRID_Y) { continue; }
      for (var k = 0; k < 3; k++) {
        let gz = base.z + k;
        if (gz < 0 || gz >= GRID_Z) { continue; }
        let weight = w[i].x * w[j].y * w[k].z;
        if (weight < 1e-5) { continue; }
        let dpos = (vec3f(f32(i), f32(j), f32(k)) - fx) * DX;
        let mom = clamp(weight * (pMass * vp + affine * dpos), vec3f(-12.0), vec3f(12.0));
        let b = cellIndex(gx, gy, gz) * 4u;
        atomicAdd(&gridData[b + 0u], i32(round(weight * pMass * FIXED)));
        atomicAdd(&gridData[b + 1u], i32(round(mom.x * FIXED)));
        atomicAdd(&gridData[b + 2u], i32(round(mom.y * FIXED)));
        atomicAdd(&gridData[b + 3u], i32(round(mom.z * FIXED)));
      }
    }
  }
}
`;

export const mpmGridUpdateCode = mpmCommon + /* wgsl */ `
@group(0) @binding(0) var<uniform> u: MpmUniform;
@group(0) @binding(1) var<storage, read_write> gridData: array<atomic<i32>>;
@group(0) @binding(2) var<storage, read_write> gridVel: array<vec4f>;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let ix = i32(id.x);
  let iy = i32(id.y);
  let iz = i32(id.z);
  if (ix >= GRID_X || iy >= GRID_Y || iz >= GRID_Z) { return; }
  let ci = cellIndex(ix, iy, iz);
  let b = ci * 4u;
  let mInt = atomicLoad(&gridData[b + 0u]);
  if (mInt <= 0) {
    gridVel[ci] = vec4f(0.0);
    return;
  }
  let mass = f32(mInt) / FIXED;
  var vel = vec3f(
    f32(atomicLoad(&gridData[b + 1u])) / FIXED,
    f32(atomicLoad(&gridData[b + 2u])) / FIXED,
    f32(atomicLoad(&gridData[b + 3u])) / FIXED,
  ) / mass;

  let dt = u.step.x;
  vel.y -= u.step.y * dt;

  // Interactive impactor sphere collider
  let pos = vec3f(f32(ix), f32(iy), f32(iz)) * DX;
  if (u.impactor.w > 0.0) {
    let diff = pos - u.impactor.xyz;
    let dist = length(diff);
    let r = u.impactor.w + DX * 0.65;
    if (dist < r) {
      let n = normalize(diff + vec3f(0.0, 1e-5, 0.0));
      let rel = vel - u.impVel.xyz;
      let vn = dot(rel, n);
      if (vn < 0.0) {
        let vt = rel - n * vn;
        let fric = max(0.0, 1.0 - u.impVel.w * abs(vn) / (length(vt) + 1e-5));
        vel = u.impVel.xyz + vt * fric;
      }
    }
  }

  // Box boundary with Coulomb-style friction
  let pad = 2;
  let fr = u.impVel.w;
  if (ix < pad && vel.x < 0.0) { vel.x = 0.0; vel.y *= 1.0 - fr * 0.25; vel.z *= 1.0 - fr * 0.25; }
  if (ix > GRID_X - 1 - pad && vel.x > 0.0) { vel.x = 0.0; vel.y *= 1.0 - fr * 0.25; vel.z *= 1.0 - fr * 0.25; }
  if (iy < pad && vel.y < 0.0) { vel.y = 0.0; vel.x *= 1.0 - fr * 0.5; vel.z *= 1.0 - fr * 0.5; }
  if (iy > GRID_Y - 1 - pad && vel.y > 0.0) { vel.y = 0.0; }
  if (iz < pad && vel.z < 0.0) { vel.z = 0.0; vel.x *= 1.0 - fr * 0.25; vel.y *= 1.0 - fr * 0.25; }
  if (iz > GRID_Z - 1 - pad && vel.z > 0.0) { vel.z = 0.0; vel.x *= 1.0 - fr * 0.25; vel.y *= 1.0 - fr * 0.25; }

  vel = clamp(vel, vec3f(-8.0), vec3f(8.0));
  gridVel[ci] = vec4f(vel, mass);
}
`;

export const mpmG2PCode = mpmCommon + /* wgsl */ `
@group(0) @binding(0) var<uniform> u: MpmUniform;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> gridVel: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let idx = id.x;
  if (idx >= u32(u.extra.x)) { return; }
  var p = particles[idx];
  let dt = u.step.x;
  let matKind = u32(u.step.w);

  let xp = p.posJp.xyz * INV_DX;
  let base = vec3i(floor(xp - vec3f(0.5)));
  let fx = xp - vec3f(base);
  let w0 = 0.5 * (1.5 - fx) * (1.5 - fx);
  let w1 = 0.75 - (fx - 1.0) * (fx - 1.0);
  let w2 = 0.5 * (fx - 0.5) * (fx - 0.5);
  let w = array<vec3f, 3>(w0, w1, w2);

  var newV = vec3f(0.0);
  var newC = mat3x3f(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  for (var i = 0; i < 3; i++) {
    let gx = base.x + i;
    if (gx < 0 || gx >= GRID_X) { continue; }
    for (var j = 0; j < 3; j++) {
      let gy = base.y + j;
      if (gy < 0 || gy >= GRID_Y) { continue; }
      for (var k = 0; k < 3; k++) {
        let gz = base.z + k;
        if (gz < 0 || gz >= GRID_Z) { continue; }
        let weight = w[i].x * w[j].y * w[k].z;
        let gv = gridVel[cellIndex(gx, gy, gz)].xyz;
        let dpos = (vec3f(f32(i), f32(j), f32(k)) - fx) * DX;
        newV += weight * gv;
        let s = (4.0 * INV_DX * INV_DX * weight);
        newC[0] += gv * (dpos.x * s);
        newC[1] += gv * (dpos.y * s);
        newC[2] += gv * (dpos.z * s);
      }
    }
  }

  var pos = p.posJp.xyz + newV * dt;
  // Soft impulse kick from user interaction
  if (abs(u.extra.z) > 0.001 || abs(u.extra.w) > 0.001) {
    newV.x += u.extra.z;
    newV.y += u.extra.w;
  }

  pos = clamp(pos, vec3f(DX * 2.2), vec3f(${WORLD_X} - DX * 2.2, ${WORLD_Y} - DX * 2.2, ${WORLD_Z} - DX * 2.2));

  // Deformation gradient update F = (I + dt * C) * F
  let I3 = mat3x3f(vec3f(1,0,0), vec3f(0,1,0), vec3f(0,0,1));
  var F = (I3 + dt * newC) * getF(p);
  var jp = p.posJp.w;

  if (matKind == 0u) {
    // Snow plasticity projection
    let svd = svd3(F);
    let sig = vec3f(svd[1][0][0], svd[1][1][1], svd[1][2][2]);
    let cs = clamp(sig, vec3f(1.0 - 0.025), vec3f(1.0 + 0.0075));
    let oldJ = max(0.05, sig.x * sig.y * sig.z);
    let newJ = max(0.05, cs.x * cs.y * cs.z);
    jp = clamp(jp * (oldJ / newJ), 0.55, 2.2);
    let Sig = mat3x3f(vec3f(cs.x,0,0), vec3f(0,cs.y,0), vec3f(0,0,cs.z));
    F = svd[0] * Sig * transpose(svd[2]);
  } else if (matKind == 1u) {
    // Sand Drucker-Prager projection
    let svd = svd3(F);
    let sig = vec3f(svd[1][0][0], svd[1][1][1], svd[1][2][2]);
    let eps = log(clamp(abs(sig), vec3f(0.1), vec3f(2.5)));
    let tr = eps.x + eps.y + eps.z;
    var proj = vec3f(1.0);
    if (tr < 0.0) {
      let mean = tr / 3.0;
      let dev = eps - vec3f(mean);
      let devNorm = length(dev);
      let alpha = 0.36;
      let yieldF = devNorm + alpha * tr;
      if (yieldF <= 0.0 || devNorm < 1e-6) {
        proj = clamp(abs(sig), vec3f(0.25), vec3f(2.0));
      } else {
        let sc = (devNorm - yieldF) / devNorm;
        proj = clamp(exp(vec3f(mean) + dev * sc), vec3f(0.25), vec3f(2.0));
      }
    }
    let Sig = mat3x3f(vec3f(proj.x,0,0), vec3f(0,proj.y,0), vec3f(0,0,proj.z));
    F = svd[0] * Sig * transpose(svd[2]);
  } else {
    // Elastic jelly: guard against degenerate inversion only
    let j = det3(F);
    if (j < 0.25 || j > 3.2 || !(j == j)) {
      F = I3;
    }
  }

  p.posJp = vec4f(pos, jp);
  p.velAux = vec4f(newV, p.velAux.w);
  p.c0 = vec4f(newC[0], 0.0);
  p.c1 = vec4f(newC[1], 0.0);
  p.c2 = vec4f(newC[2], 0.0);
  p.f0 = vec4f(F[0], 0.0);
  p.f1 = vec4f(F[1], 0.0);
  p.f2 = vec4f(F[2], 0.0);
  particles[idx] = p;
}
`;

const particleRenderCode = /* wgsl */ `
struct RenderUniform {
  vp: mat4x4f,
  right: vec4f,
  up: vec4f,
  eye: vec4f,
  params: vec4f, // x = radius, y = material (0 snow, 1 sand, 2 jelly), z = colorMode (0 material, 1 stress, 2 speed), w = 0
}

struct Particle {
  posJp: vec4f,
  velAux: vec4f,
  c0: vec4f,
  c1: vec4f,
  c2: vec4f,
  f0: vec4f,
  f1: vec4f,
  f2: vec4f,
}

@group(0) @binding(0) var<uniform> u: RenderUniform;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) local: vec2f,
  @location(1) world: vec3f,
  @location(2) @interpolate(flat) aux: f32,
  @location(3) @interpolate(flat) speed: f32,
  @location(4) @interpolate(flat) jp: f32,
  @location(5) @interpolate(flat) pid: u32,
}

@vertex
fn vertex(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
  let corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  let p = particles[iid];
  let c = corners[vid];
  let center = p.posJp.xyz - vec3f(${WORLD_X * 0.5}, 0.0, ${WORLD_Z * 0.5});
  let r = u.params.x;
  let world = center + (u.right.xyz * c.x + u.up.xyz * c.y) * r;
  var out: VsOut;
  out.clip = u.vp * vec4f(world, 1.0);
  out.local = c;
  out.world = center;
  out.aux = p.velAux.w;
  out.speed = length(p.velAux.xyz);
  out.jp = p.posJp.w;
  out.pid = iid;
  return out;
}

fn heatRamp(t: f32) -> vec3f {
  let x = clamp(t, 0.0, 1.0);
  let a = vec3f(0.14, 0.34, 0.88);
  let b = vec3f(0.16, 0.86, 0.78);
  let c = vec3f(0.98, 0.84, 0.24);
  let d = vec3f(0.98, 0.28, 0.24);
  if (x < 0.33) { return mix(a, b, x / 0.33); }
  if (x < 0.66) { return mix(b, c, (x - 0.33) / 0.33); }
  return mix(c, d, (x - 0.66) / 0.34);
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let r2 = dot(in.local, in.local);
  if (r2 > 1.0) { discard; }
  let z = sqrt(1.0 - r2);
  let viewDir = normalize(u.eye.xyz - in.world);
  let right = normalize(u.right.xyz);
  let up = normalize(u.up.xyz);
  let n = normalize(right * in.local.x + up * in.local.y + viewDir * z);

  let light = normalize(vec3f(0.55, 0.82, 0.38));
  let fillLight = normalize(vec3f(-0.65, 0.32, -0.52));
  let ndl = max(dot(n, light), 0.0);
  let ndf = max(dot(n, fillLight), 0.0);
  let ndv = max(dot(n, viewDir), 0.0);
  let halfV = normalize(light + viewDir);
  let spec = pow(max(dot(n, halfV), 0.0), select(32.0, 76.0, u.params.y > 1.5));
  let rim = pow(1.0 - ndv, 2.8);

  let jitter = fract(f32(in.pid) * 0.6180339887) - 0.5;
  var base = vec3f(0.90, 0.94, 0.99);
  var sss = vec3f(0.0);
  if (u.params.y < 0.5) {
    // Snow: crisp cool alabaster with packed ice-blue subsurface tint & snow glint
    let packed = clamp((1.0 - in.jp) * 2.8, 0.0, 1.0);
    base = mix(vec3f(0.93, 0.96, 1.0), vec3f(0.50, 0.74, 0.98), packed) + vec3f(jitter * 0.04);
    sss = vec3f(0.28, 0.48, 0.78) * pow(1.0 - ndv, 2.0) * 0.26;
  } else if (u.params.y < 1.5) {
    // Sand: warm golden ochre grains with tactile tone variance
    base = mix(vec3f(0.88, 0.70, 0.42), vec3f(0.68, 0.48, 0.26), in.aux * 0.65) + vec3f(jitter * 0.11);
  } else {
    // Jelly: translucent jewel cyan / coral / amber blocks
    let group = in.pid % 3u;
    if (group == 0u) { base = vec3f(0.20, 0.88, 0.88); }
    else if (group == 1u) { base = vec3f(0.98, 0.44, 0.66); }
    else { base = vec3f(0.98, 0.76, 0.22); }
    sss = base * (0.28 * pow(1.0 - ndv, 1.8));
  }

  let mode = u32(u.params.z);
  if (mode == 1u) {
    base = heatRamp(in.aux);
    sss = vec3f(0.0);
  } else if (mode == 2u) {
    base = heatRamp(in.speed * 0.42);
    sss = vec3f(0.0);
  }

  let floorAO = smoothstep(0.02, 0.28, in.world.y) * 0.36 + 0.64;
  let hemi = mix(vec3f(0.14, 0.18, 0.26), vec3f(0.46, 0.56, 0.70), n.y * 0.5 + 0.5);
  var col = base * (hemi + vec3f(1.30, 1.22, 1.10) * ndl * 0.94 + vec3f(0.26, 0.38, 0.54) * ndf) * floorAO
    + sss
    + vec3f(0.96, 0.99, 1.0) * spec * select(0.28, 0.82, u.params.y > 1.5)
    + vec3f(0.50, 0.76, 1.0) * rim * select(0.24, 0.42, u.params.y > 1.5);
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

const sphereRenderCode = /* wgsl */ `
struct SphereUniform {
  vp: mat4x4f,
  centerR: vec4f,
  eye: vec4f,
}
@group(0) @binding(0) var<uniform> u: SphereUniform;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) world: vec3f,
}

@vertex
fn vertex(@location(0) pos: vec3f) -> VsOut {
  var o: VsOut;
  let w = u.centerR.xyz + pos * u.centerR.w;
  o.world = w;
  o.normal = normalize(pos);
  o.clip = u.vp * vec4f(w, 1.0);
  return o;
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let v = normalize(u.eye.xyz - in.world);
  let l = normalize(vec3f(0.55, 0.82, 0.38));
  let h = normalize(l + v);
  let ndl = max(dot(n, l), 0.0);
  let spec = pow(max(dot(n, h), 0.0), 72.0);
  let rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  let base = vec3f(0.76, 0.80, 0.88);
  let hemi = mix(vec3f(0.08, 0.10, 0.15), vec3f(0.32, 0.42, 0.56), n.y * 0.5 + 0.5);
  var col = base * (hemi + vec3f(0.95, 0.92, 0.88) * ndl) * 0.55 + vec3f(1.0) * spec * 1.1 + vec3f(0.42, 0.72, 1.0) * rim * 0.45;
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

const lineCode = /* wgsl */ `
@group(0) @binding(0) var<uniform> vp: mat4x4f;
struct VsOut { @builtin(position) clip: vec4f, @location(0) col: vec4f }
@vertex fn vertex(@location(0) pos: vec3f, @location(1) col: vec4f) -> VsOut {
  var o: VsOut; o.clip = vp * vec4f(pos, 1.0); o.col = col; return o;
}
@fragment fn fragment(in: VsOut) -> @location(0) vec4f { return in.col; }
`;

const bgCode = /* wgsl */ `
@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.9999, 1.0);
}
@fragment fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let y = clamp(pos.y / 900.0, 0.0, 1.0);
  return vec4f(mix(vec3f(0.030, 0.044, 0.078), vec3f(0.062, 0.088, 0.132), y), 1.0);
}
`;

function buildBoxAndFloor(): Float32Array {
  const verts: number[] = [];
  const push = (a: [number, number, number], b: [number, number, number], r: number, g: number, bl: number, al: number) => {
    verts.push(a[0], a[1], a[2], r, g, bl, al, b[0], b[1], b[2], r, g, bl, al);
  };
  const hx = WORLD_X * 0.5 - GRID_DX * 1.6;
  const hz = WORLD_Z * 0.5 - GRID_DX * 1.6;
  const y0 = GRID_DX * 1.6;
  const y1 = WORLD_Y - GRID_DX * 1.6;

  // Floor grid
  for (let i = -5; i <= 5; i++) {
    const x = (i / 5) * hx;
    const z = (i / 5) * hz;
    const c = i === 0 ? 0.34 : 0.22;
    push([x, y0, -hz], [x, y0, hz], c, c * 1.25, c * 1.6, 0.45);
    push([-hx, y0, z], [hx, y0, z], c, c * 1.25, c * 1.6, 0.45);
  }
  // Box edges
  const corners: [number, number, number][] = [
    [-hx, y0, -hz], [hx, y0, -hz], [hx, y0, hz], [-hx, y0, hz],
    [-hx, y1, -hz], [hx, y1, -hz], [hx, y1, hz], [-hx, y1, hz],
  ];
  const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  for (const [i, j] of edges) {
    push(corners[i], corners[j], 0.48, 0.78, 0.98, 0.52);
  }
  return new Float32Array(verts);
}

function buildIcosphere(lat = 12, lon = 20): Float32Array {
  const out: number[] = [];
  const pt = (i: number, j: number): [number, number, number] => {
    const th = (i / lat) * Math.PI;
    const ph = (j / lon) * Math.PI * 2;
    return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
  };
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      out.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  return new Float32Array(out);
}

export interface MpmRenderOptions {
  vp: ArrayLike<number>;
  right: readonly [number, number, number];
  up: readonly [number, number, number];
  eye: readonly [number, number, number];
  preset: MpmPreset;
  gravity: number;
  stiffness: number;
  friction: number;
  impactor: boolean;
  colorMode: number;
  particleSize: number;
  substeps: number;
  dt: number;
  impulse?: readonly [number, number];
}

export function createMpmSolver(gpu: GPUContext) {
  const target = sceneTarget(gpu, 4);
  const simUniforms = [0, 1, 2, 3].map(i => gpu.uniform(`mpm uniform ${i}`, Array(16).fill(0)));
  const renderUniform = gpu.uniform('mpm render uniform', Array(32).fill(0));
  const sphereUniform = gpu.uniform('mpm sphere uniform', Array(24).fill(0));
  const lineUniform = gpu.uniform('mpm line uniform', Array(16).fill(0));

  const particles = gpu.buffer('mpm particles', PARTICLE_COUNT * 8 * 16);
  const gridData = gpu.buffer('mpm grid interleaved', GRID_CELLS * 16);
  const gridVel = gpu.buffer('mpm vel', GRID_CELLS * 16);

  const boxVerts = buildBoxAndFloor();
  const boxBuf = gpu.buffer('mpm box', boxVerts.byteLength, GPUBufferUsage.VERTEX);
  gpu.device.queue.writeBuffer(boxBuf, 0, boxVerts);

  const sphereVerts = buildIcosphere();
  const sphereBuf = gpu.buffer('mpm sphere', sphereVerts.byteLength, GPUBufferUsage.VERTEX);
  gpu.device.queue.writeBuffer(sphereBuf, 0, sphereVerts);

  const clearPass = gpu.kernel('mpm · clear', mpmClearCode)([gridData], Math.ceil(GRID_CELLS / 256));
  const p2gKernel = gpu.kernel('mpm · p2g', mpmP2GCode);
  const gridKernel = gpu.kernel('mpm · grid', mpmGridUpdateCode);
  const g2pKernel = gpu.kernel('mpm · g2p', mpmG2PCode);
  const substepPasses = simUniforms.map(u => ({
    p2g: p2gKernel([u, particles, gridData], Math.ceil(PARTICLE_COUNT / 128)),
    grid: gridKernel([u, gridData, gridVel], GRID_X / 4, GRID_Y / 4, GRID_Z / 4),
    g2p: g2pKernel([u, particles, gridVel], Math.ceil(PARTICLE_COUNT / 128)),
  }));

  const bgPipeline = target.pipeline('mpm · bg', bgCode, { depth: 'ignore' });
  const drawParticles = target.pipeline('mpm · particles', particleRenderCode, { depth: 'write' });
  const spherePipeline = target.pipeline('mpm · sphere', sphereRenderCode, {
    depth: 'write',
    buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }],
  });
  const lineModule = gpu.device.createShaderModule({ label: 'mpm · lines', code: lineCode });
  const linePipeline = gpu.device.createRenderPipeline({
    label: 'mpm · lines',
    layout: 'auto',
    vertex: {
      module: lineModule,
      entryPoint: 'vertex',
      buffers: [{
        arrayStride: 28,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x4' },
        ],
      }],
    },
    fragment: {
      module: lineModule,
      entryPoint: 'fragment',
      targets: [{
        format: gpu.format,
        blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        },
      }],
    },
    primitive: { topology: 'line-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
    multisample: { count: 4 },
  });

  const particleGroup = gpu.group(drawParticles, [renderUniform, particles]);
  const sphereGroup = gpu.group(spherePipeline, [sphereUniform]);
  const lineGroup = gpu.group(linePipeline, [lineUniform]);

  const initialData = new Float32Array(PARTICLE_COUNT * 32);
  let simTime = 0;

  function reset(preset: MpmPreset) {
    const { posJp, velAux } = generateMpmParticles(preset);
    initialData.fill(0);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const b = i * 32;
      initialData[b + 0] = posJp[i * 4 + 0];
      initialData[b + 1] = posJp[i * 4 + 1];
      initialData[b + 2] = posJp[i * 4 + 2];
      initialData[b + 3] = posJp[i * 4 + 3];
      initialData[b + 4] = velAux[i * 4 + 0];
      initialData[b + 5] = velAux[i * 4 + 1];
      initialData[b + 6] = velAux[i * 4 + 2];
      initialData[b + 7] = velAux[i * 4 + 3];
      // F = Identity
      initialData[b + 20] = 1;
      initialData[b + 25] = 1;
      initialData[b + 30] = 1;
    }
    gpu.device.queue.writeBuffer(particles, 0, initialData);
    simTime = 0;
  }

  const simData = new Float32Array(16);
  const renderData = new Float32Array(32);
  const sphereData = new Float32Array(24);

  function impactorState(enabled: boolean, t: number) {
    if (!enabled) return { pos: [0.75, -1, 0.5] as const, vel: [0, 0, 0] as const, radius: 0 };
    const omega = 1.65;
    const x = 0.75 + Math.sin(t * omega) * 0.42;
    const vx = Math.cos(t * omega) * 0.42 * omega;
    const y = 0.28 + Math.abs(Math.sin(t * omega * 0.5)) * 0.14;
    const z = 0.5 + Math.sin(t * omega * 0.5) * 0.12;
    return { pos: [x, y, z] as const, vel: [vx, 0, 0] as const, radius: 0.105 };
  }

  function stepAndRender(opts: MpmRenderOptions, stepSim: boolean) {
    const matKind = opts.preset === 'snow' ? 0 : opts.preset === 'sand' ? 1 : 2;
    const encoder = gpu.device.createCommandEncoder();

    if (stepSim) {
      const steps = Math.max(1, Math.min(4, opts.substeps));
      const subDt = Math.min(0.0028, Math.max(0.0008, opts.dt / steps));
      const cpass = encoder.beginComputePass();
      for (let s = 0; s < steps; s++) {
        simTime += subDt;
        const imp = impactorState(opts.impactor, simTime);
        simData[0] = subDt;
        simData[1] = opts.gravity;
        simData[2] = opts.stiffness;
        simData[3] = matKind;
        simData[4] = imp.pos[0];
        simData[5] = imp.pos[1];
        simData[6] = imp.pos[2];
        simData[7] = imp.radius;
        simData[8] = imp.vel[0];
        simData[9] = imp.vel[1];
        simData[10] = imp.vel[2];
        simData[11] = opts.friction;
        simData[12] = PARTICLE_COUNT;
        simData[13] = simTime;
        simData[14] = s === 0 ? (opts.impulse?.[0] ?? 0) : 0;
        simData[15] = s === 0 ? (opts.impulse?.[1] ?? 0) : 0;
        gpu.device.queue.writeBuffer(simUniforms[s], 0, simData);

        const sub = substepPasses[s];
        clearPass(cpass);
        sub.p2g(cpass);
        sub.grid(cpass);
        sub.g2p(cpass);
      }
      cpass.end();
    }

    const imp = impactorState(opts.impactor, simTime);
    renderData.set(opts.vp, 0);
    renderData[16] = opts.right[0];
    renderData[17] = opts.right[1];
    renderData[18] = opts.right[2];
    renderData[19] = 0;
    renderData[20] = opts.up[0];
    renderData[21] = opts.up[1];
    renderData[22] = opts.up[2];
    renderData[23] = 0;
    renderData[24] = opts.eye[0];
    renderData[25] = opts.eye[1];
    renderData[26] = opts.eye[2];
    renderData[27] = 0;
    renderData[28] = opts.particleSize;
    renderData[29] = matKind;
    renderData[30] = opts.colorMode;
    renderData[31] = 0;
    gpu.device.queue.writeBuffer(renderUniform, 0, renderData);
    gpu.device.queue.writeBuffer(lineUniform, 0, new Float32Array(opts.vp));

    sphereData.set(opts.vp, 0);
    sphereData[16] = imp.pos[0] - WORLD_X * 0.5;
    sphereData[17] = imp.pos[1];
    sphereData[18] = imp.pos[2] - WORLD_Z * 0.5;
    sphereData[19] = imp.radius;
    sphereData[20] = opts.eye[0];
    sphereData[21] = opts.eye[1];
    sphereData[22] = opts.eye[2];
    sphereData[23] = 0;
    gpu.device.queue.writeBuffer(sphereUniform, 0, sphereData);

    const rpass = target.begin(encoder);
    rpass.setPipeline(bgPipeline);
    rpass.draw(3);

    rpass.setPipeline(linePipeline);
    rpass.setBindGroup(0, lineGroup);
    rpass.setVertexBuffer(0, boxBuf);
    rpass.draw(boxVerts.length / 7);

    rpass.setPipeline(drawParticles);
    rpass.setBindGroup(0, particleGroup);
    rpass.draw(6, PARTICLE_COUNT);

    if (opts.impactor) {
      rpass.setPipeline(spherePipeline);
      rpass.setBindGroup(0, sphereGroup);
      rpass.setVertexBuffer(0, sphereBuf);
      rpass.draw(sphereVerts.length / 3);
    }
    rpass.end();

    gpu.device.queue.submit([encoder.finish()]);
  }

  return {
    reset,
    render: stepAndRender,
    dispose() {
      target.dispose();
    },
  };
}
