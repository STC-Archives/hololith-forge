import { type GPUContext } from '../gpu/device';
import { bloom } from '../gpu/bloom';
import { SVO_SIZE, type SparseVoxelOctree, type SVOUploadPlan } from './octree';

export const SVO_UNIFORM_FLOATS = 24;

export const svoCommonCode = /* wgsl */ `
const SVO_SIZE_F: f32 = ${SVO_SIZE}.0;
const SVO_SIZE_I: i32 = ${SVO_SIZE};
const SVO_SIZE_U: u32 = ${SVO_SIZE}u;
const MAX_PRIMARY_STEPS: u32 = 112u;

struct SvoUniform {
  camPos: vec4f,   // xyz = world camera eye (box is [-1, 1]^3), w = viewMode (0..3)
  camFwd: vec4f,   // xyz = forward, w = fovTan
  camRight: vec4f, // xyz = right, w = aspect
  camUp: vec4f,    // xyz = up, w = shadowsEnabled (0 or 1)
  sunDir: vec4f,   // xyz = normalized sun dir, w = sunElevationRad
  dims: vec4f,     // x = width, y = height, z = exposure, w = time
}
`;

export const svoRaytraceCode = svoCommonCode + /* wgsl */ `
@group(0) @binding(0) var<uniform> u: SvoUniform;
@group(0) @binding(1) var<storage, read> nodes: array<u32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;

struct SvoHit {
  hit: bool,
  t: f32,
  normal: vec3f,
  vox: vec3i,
  leaf: u32,
  depth: u32,
  steps: u32,
}

fn entryNormal(t0: vec3f, octMask: u32) -> vec3f {
  if (t0.x >= t0.y && t0.x >= t0.z) {
    return vec3f(select(-1.0, 1.0, (octMask & 1u) != 0u), 0.0, 0.0);
  }
  if (t0.y >= t0.z) {
    return vec3f(0.0, select(-1.0, 1.0, (octMask & 2u) != 0u), 0.0);
  }
  return vec3f(0.0, 0.0, select(-1.0, 1.0, (octMask & 4u) != 0u));
}

fn traceSVO(origRo: vec3f, origRd: vec3f) -> SvoHit {
  var ro = origRo;
  var rd = origRd;
  var octMask = 0u;
  if (rd.x < 0.0) { ro.x = SVO_SIZE_F - ro.x; rd.x = -rd.x; octMask |= 1u; }
  if (rd.y < 0.0) { ro.y = SVO_SIZE_F - ro.y; rd.y = -rd.y; octMask |= 2u; }
  if (rd.z < 0.0) { ro.z = SVO_SIZE_F - ro.z; rd.z = -rd.z; octMask |= 4u; }

  let invD = 1.0 / max(rd, vec3f(1e-7));
  let negRoInvD = -ro * invD;
  let rt0 = negRoInvD;
  let rt1 = vec3f(SVO_SIZE_F) * invD + negRoInvD;
  let rEnter = max(max(rt0.x, rt0.y), rt0.z);
  let rExit = min(min(rt1.x, rt1.y), rt1.z);
  if (rExit <= max(rEnter, 0.0)) {
    return SvoHit(false, 0.0, vec3f(0.0), vec3i(0), 0u, 0u, 1u);
  }

  let rootNode = nodes[0u];
  if (rootNode == 0u) {
    return SvoHit(false, 0.0, vec3f(0.0), vec3i(0), 0u, 0u, 1u);
  }
  if ((rootNode & 0xffu) == 0u) {
    let tHit = max(rEnter, 0.0);
    let n = entryNormal(rt0, octMask);
    let hp = origRo + origRd * tHit;
    let vox = clamp(vec3i(floor(hp - n * 0.01)), vec3i(0), vec3i(SVO_SIZE_I - 1));
    return SvoHit(true, tHit, n, vox, rootNode, 0u, 1u);
  }

  var sn0 = 0u; var sn1 = 0u; var sn2 = 0u; var sn3 = 0u; var sn4 = 0u; var sn5 = 0u;
  var sm0 = 0u; var sm1 = 0u; var sm2 = 0u; var sm3 = 0u; var sm4 = 0u; var sm5 = 0u;
  var sp = 0u;

  var curNode = rootNode;
  var px = 0u;
  var py = 0u;
  var pz = 0u;
  var depth = 0u;

  let rtm = vec3f(64.0) * invD + negRoInvD;
  let t0Start = max(rEnter, 0.0);
  var child =
    select(0u, 1u, t0Start >= rtm.x) |
    select(0u, 2u, t0Start >= rtm.y) |
    select(0u, 4u, t0Start >= rtm.z);

  var steps = 0u;
  loop {
    if (steps >= MAX_PRIMARY_STEPS) { break; }
    steps += 1u;

    let mask = curNode & 0xffu;
    let halfSize = SVO_SIZE_U >> (depth + 1u);

    let cx = px + select(0u, halfSize, (child & 1u) != 0u);
    let cy = py + select(0u, halfSize, (child & 2u) != 0u);
    let cz = pz + select(0u, halfSize, (child & 4u) != 0u);

    let halfF = f32(halfSize);
    let ct0 = vec3f(f32(cx), f32(cy), f32(cz)) * invD + negRoInvD;
    let ct1 = ct0 + invD * halfF;
    let cEnter = max(max(ct0.x, ct0.y), ct0.z);
    let cExit = min(min(ct1.x, ct1.y), ct1.z);

    var nextChild = 8u;
    if (ct1.x <= ct1.y && ct1.x <= ct1.z) {
      nextChild = select(8u, child | 1u, (child & 1u) == 0u);
    } else if (ct1.y <= ct1.z) {
      nextChild = select(8u, child | 2u, (child & 2u) == 0u);
    } else {
      nextChild = select(8u, child | 4u, (child & 4u) == 0u);
    }

    if (cExit > max(cEnter, 0.0)) {
      let realOct = child ^ octMask;
      if ((mask & (1u << realOct)) != 0u) {
        let childIdx = (curNode >> 8u) + countOneBits(mask & ((1u << realOct) - 1u));
        let childNode = nodes[childIdx];

        if ((childNode & 0xffu) == 0u) {
          let tHit = max(cEnter, 0.0);
          let n = entryNormal(ct0, octMask);
          let hp = origRo + origRd * tHit;
          let rx = i32(select(cx, SVO_SIZE_U - cx - halfSize, (octMask & 1u) != 0u));
          let ry = i32(select(cy, SVO_SIZE_U - cy - halfSize, (octMask & 2u) != 0u));
          let rz = i32(select(cz, SVO_SIZE_U - cz - halfSize, (octMask & 4u) != 0u));
          let vMin = vec3i(rx, ry, rz);
          let vMax = vMin + vec3i(i32(halfSize) - 1);
          let vox = clamp(vec3i(floor(hp - n * 0.01)), vMin, vMax);
          return SvoHit(true, tHit, n, vox, childNode, depth + 1u, steps);
        }

        // Tail-call optimization: scalar register stack avoids Metal private-array spills
        if (nextChild < 8u) {
          let fm = px | (py << 8u) | (pz << 16u) | ((depth & 7u) << 24u) | ((nextChild & 7u) << 27u);
          switch (sp) {
            case 0u: { sn0 = curNode; sm0 = fm; }
            case 1u: { sn1 = curNode; sm1 = fm; }
            case 2u: { sn2 = curNode; sm2 = fm; }
            case 3u: { sn3 = curNode; sm3 = fm; }
            case 4u: { sn4 = curNode; sm4 = fm; }
            default: { sn5 = curNode; sm5 = fm; }
          }
          sp += 1u;
        }
        curNode = childNode;
        px = cx;
        py = cy;
        pz = cz;
        depth += 1u;

        let tStart = max(cEnter, 0.0);
        let tm = ct0 + invD * (halfF * 0.5);
        child =
          select(0u, 1u, tStart >= tm.x) |
          select(0u, 2u, tStart >= tm.y) |
          select(0u, 4u, tStart >= tm.z);
        continue;
      }
    }

    if (nextChild < 8u) {
      child = nextChild;
    } else if (sp > 0u) {
      sp -= 1u;
      var fm = 0u;
      switch (sp) {
        case 0u: { curNode = sn0; fm = sm0; }
        case 1u: { curNode = sn1; fm = sm1; }
        case 2u: { curNode = sn2; fm = sm2; }
        case 3u: { curNode = sn3; fm = sm3; }
        case 4u: { curNode = sn4; fm = sm4; }
        default: { curNode = sn5; fm = sm5; }
      }
      px = fm & 0xffu;
      py = (fm >> 8u) & 0xffu;
      pz = (fm >> 16u) & 0xffu;
      depth = (fm >> 24u) & 7u;
      child = (fm >> 27u) & 7u;
    } else {
      break;
    }
  }

  return SvoHit(false, 0.0, vec3f(0.0), vec3i(0), 0u, 0u, steps);
}

fn isSolidSVO(p: vec3i) -> f32 {
  if (any(p < vec3i(0)) || any(p >= vec3i(SVO_SIZE_I))) {
    return 0.0;
  }
  var node = nodes[0u];
  if (node == 0u) { return 0.0; }
  if ((node & 0xffu) == 0u) { return 1.0; }

  let ux = u32(p.x);
  let uy = u32(p.y);
  let uz = u32(p.z);
  for (var d = 0u; d < 7u; d += 1u) {
    let shift = 6u - d;
    let oct = ((ux >> shift) & 1u) | (((uy >> shift) & 1u) << 1u) | (((uz >> shift) & 1u) << 2u);
    let mask = node & 0xffu;
    if ((mask & (1u << oct)) == 0u) {
      return 0.0;
    }
    let idx = (node >> 8u) + countOneBits(mask & ((1u << oct) - 1u));
    node = nodes[idx];
    if ((node & 0xffu) == 0u) {
      return 1.0;
    }
  }
  return 1.0;
}

// Returns vec2f(occupancy [0..1], cellSize for empty-space skipping)
fn sampleConeSVO(p: vec3i, targetDepth: u32) -> vec2f {
  if (any(p < vec3i(0)) || any(p >= vec3i(SVO_SIZE_I))) {
    return vec2f(0.0, 16.0);
  }
  var node = nodes[0u];
  if (node == 0u) { return vec2f(0.0, 128.0); }
  if ((node & 0xffu) == 0u) { return vec2f(1.0, 1.0); }

  let ux = u32(p.x);
  let uy = u32(p.y);
  let uz = u32(p.z);
  for (var d = 0u; d < targetDepth; d += 1u) {
    let shift = 6u - d;
    let oct = ((ux >> shift) & 1u) | (((uy >> shift) & 1u) << 1u) | (((uz >> shift) & 1u) << 2u);
    let mask = node & 0xffu;
    if ((mask & (1u << oct)) == 0u) {
      return vec2f(0.0, f32(SVO_SIZE_U >> (d + 1u)));
    }
    let idx = (node >> 8u) + countOneBits(mask & ((1u << oct) - 1u));
    node = nodes[idx];
    if ((node & 0xffu) == 0u) {
      return vec2f(1.0, 1.0);
    }
  }
  // At targetDepth on an internal node: 8-bit childMask gives exact sub-octant occupancy!
  let occ = f32(countOneBits(node & 0xffu)) * 0.125;
  return vec2f(occ, f32(SVO_SIZE_U >> targetDepth));
}

fn traceSoftShadow(origin: vec3f, sunDir: vec3f) -> f32 {
  var vis = 1.0;
  var t = 0.72;
  for (var i = 0u; i < 14u; i += 1u) {
    let q = origin + sunDir * t;
    if (any(q < vec3f(0.0)) || any(q >= vec3f(SVO_SIZE_F))) {
      break;
    }
    var targetDepth = 4u;
    if (t < 2.2) {
      targetDepth = 7u;
    } else if (t < 6.0) {
      targetDepth = 6u;
    } else if (t < 15.0) {
      targetDepth = 5u;
    }
    let s = sampleConeSVO(vec3i(floor(q)), targetDepth);
    if (s.x > 0.0) {
      let hardness = select(1.05, 1.20, targetDepth >= 6u);
      vis *= clamp(1.0 - s.x * hardness, 0.0, 1.0);
      if (vis < 0.02) {
        return 0.0;
      }
      t += max(1.05 + t * 0.055, f32(SVO_SIZE_U >> targetDepth) * 0.72);
    } else {
      // Empty-space skipping across vacant octree nodes
      t += max(1.15 + t * 0.065, s.y * 0.72);
    }
  }
  return smoothstep(0.02, 0.98, vis);
}

// Register-lean 5-tap smooth voxel AO (4 orthogonal edges + C0-continuous nearest quadrant corner)
fn computeVoxelAO(vox: vec3i, n: vec3f, hitPos: vec3f) -> f32 {
  let base = vox + vec3i(round(n));
  if (any(base < vec3i(0)) || any(base >= vec3i(SVO_SIZE_I))) {
    return 1.0;
  }

  var uAxis = vec3i(1, 0, 0);
  var vAxis = vec3i(0, 0, 1);
  var fu = 0.5;
  var fv = 0.5;

  if (abs(n.x) > 0.5) {
    uAxis = vec3i(0, 1, 0);
    vAxis = vec3i(0, 0, 1);
    fu = clamp(hitPos.y - f32(vox.y), 0.0, 1.0);
    fv = clamp(hitPos.z - f32(vox.z), 0.0, 1.0);
  } else if (abs(n.y) > 0.5) {
    uAxis = vec3i(1, 0, 0);
    vAxis = vec3i(0, 0, 1);
    fu = clamp(hitPos.x - f32(vox.x), 0.0, 1.0);
    fv = clamp(hitPos.z - f32(vox.z), 0.0, 1.0);
  } else {
    uAxis = vec3i(1, 0, 0);
    vAxis = vec3i(0, 1, 0);
    fu = clamp(hitPos.x - f32(vox.x), 0.0, 1.0);
    fv = clamp(hitPos.y - f32(vox.y), 0.0, 1.0);
  }

  let sL = isSolidSVO(base - uAxis);
  let sR = isSolidSVO(base + uAxis);
  let sD = isSolidSVO(base - vAxis);
  let sU = isSolidSVO(base + vAxis);

  let du = select(-1, 1, fu >= 0.5);
  let dv = select(-1, 1, fv >= 0.5);
  let su = select(sL, sR, fu >= 0.5);
  let sv = select(sD, sU, fv >= 0.5);
  let cNear = isSolidSVO(base + uAxis * du + vAxis * dv);

  let eu = mix(sL, sR, fu);
  let ev = mix(sD, sU, fv);
  let wC = abs(2.0 * fu - 1.0) * abs(2.0 * fv - 1.0);
  let cornerOcc = select(cNear * 0.22, 0.26, su > 0.5 && sv > 0.5);
  return clamp(1.0 - (eu + ev) * 0.24 - cornerOcc * wC, 0.26, 1.0);
}

fn skyColor(rd: vec3f, sunDir: vec3f, sunElev: f32) -> vec3f {
  let golden = clamp(1.0 - (sunElev - 0.14) / 0.52, 0.0, 1.0);
  let zenith = mix(vec3f(0.028, 0.058, 0.135), vec3f(0.028, 0.040, 0.095), golden);
  let horizon = mix(vec3f(0.18, 0.27, 0.40), vec3f(0.46, 0.25, 0.16), golden);
  let nadir = mix(vec3f(0.016, 0.022, 0.038), vec3f(0.028, 0.018, 0.026), golden);

  var col = vec3f(0.0);
  if (rd.y >= 0.0) {
    let t = pow(clamp(rd.y, 0.0, 1.0), 0.52);
    col = mix(horizon, zenith, t);
  } else {
    let t = pow(clamp(-rd.y, 0.0, 1.0), 0.45);
    col = mix(horizon * 0.68, nadir, t);
  }

  // Solar aureole & subtle crisp sun disc
  let sunCos = max(dot(rd, sunDir), 0.0);
  let sunTint = mix(vec3f(1.0, 0.94, 0.84), vec3f(1.0, 0.60, 0.28), golden);
  col += sunTint * (pow(sunCos, 12.0) * 0.24 + pow(sunCos, 180.0) * 1.35);
  return col;
}

fn stepHeatmapColor(steps: u32) -> vec3f {
  let t = clamp(f32(steps) / 88.0, 0.0, 1.0);
  // Perceptually smooth Inferno-like thermal ramp
  let c0 = vec3f(0.02, 0.03, 0.11);
  let c1 = vec3f(0.10, 0.28, 0.48);
  let c2 = vec3f(0.18, 0.62, 0.52);
  let c3 = vec3f(0.95, 0.64, 0.18);
  let c4 = vec3f(1.00, 0.94, 0.68);
  if (t < 0.25) { return mix(c0, c1, t * 4.0); }
  if (t < 0.50) { return mix(c1, c2, (t - 0.25) * 4.0); }
  if (t < 0.78) { return mix(c2, c3, (t - 0.50) / 0.28); }
  return mix(c3, c4, (t - 0.78) / 0.22);
}

fn depthPaletteColor(depth: u32) -> vec3f {
  switch (depth) {
    case 0u, 1u, 2u: { return vec3f(0.15, 0.45, 0.88); }
    case 3u: { return vec3f(0.12, 0.68, 0.85); }
    case 4u: { return vec3f(0.20, 0.78, 0.56); }
    case 5u: { return vec3f(0.68, 0.82, 0.28); }
    case 6u: { return vec3f(0.96, 0.66, 0.26); }
    default: { return vec3f(1.00, 0.48, 0.32); } // Depth 7 micro-voxels (#ff9f68 family)
  }
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) p: vec3u) {
  let w = u32(u.dims.x);
  let h = u32(u.dims.y);
  if (p.x >= w || p.y >= h) { return; }

  let ndc = vec2f(
    (f32(p.x) + 0.5) / f32(w) * 2.0 - 1.0,
    1.0 - (f32(p.y) + 0.5) / f32(h) * 2.0,
  );
  let rd = normalize(
    u.camFwd.xyz +
    u.camRight.xyz * (ndc.x * u.camFwd.w * u.camRight.w) +
    u.camUp.xyz * (ndc.y * u.camFwd.w)
  );
  let roVox = (u.camPos.xyz + vec3f(1.0)) * 64.0;
  let viewMode = u32(u.camPos.w + 0.5);
  let sunDir = normalize(u.sunDir.xyz);
  let sunElev = u.sunDir.w;

  let hit = traceSVO(roVox, rd);

  // View Mode 1: Octree Traversal Step Count Heatmap
  if (viewMode == 1u) {
    var col = stepHeatmapColor(hit.steps);
    if (!hit.hit) {
      col *= 0.62;
    } else {
      let shade = 0.78 + 0.22 * max(dot(hit.normal, sunDir), 0.0);
      col *= shade;
    }
    textureStore(dst, p.xy, vec4f(col, 1.0));
    return;
  }

  let sky = skyColor(rd, sunDir, sunElev);
  if (!hit.hit) {
    if (viewMode == 2u || viewMode == 3u) {
      textureStore(dst, p.xy, vec4f(sky * 0.45, 1.0));
    } else {
      textureStore(dst, p.xy, vec4f(sky, 1.0));
    }
    return;
  }

  let hitPos = roVox + rd * hit.t;

  // Early-out for emissive materials in physical mode (skips AO & shadow queries)
  let matId = (hit.leaf >> 8u) & 0xfu;
  if (viewMode == 0u) {
    if (matId == 8u) {
      textureStore(dst, p.xy, vec4f(4.6, 2.35, 0.72, 1.0));
      return;
    }
    if (matId == 9u) {
      textureStore(dst, p.xy, vec4f(0.68, 3.35, 4.55, 1.0));
      return;
    }
  }

  let ao = computeVoxelAO(hit.vox, hit.normal, hitPos);

  // View Mode 2: SVO Hierarchy Depth Visualization
  if (viewMode == 2u) {
    let base = depthPaletteColor(hit.depth);
    let ndl = 0.62 + 0.38 * max(dot(hit.normal, sunDir), 0.0);
    let col = base * ndl * (0.45 + 0.55 * ao);
    textureStore(dst, p.xy, vec4f(col, 1.0));
    return;
  }

  // View Mode 3: Face Normals + Smooth Bilinear Voxel AO
  if (viewMode == 3u) {
    let nCol = hit.normal * 0.40 + vec3f(0.54);
    let col = nCol * pow(ao, 1.35);
    textureStore(dst, p.xy, vec4f(col, 1.0));
    return;
  }

  // View Mode 0: Physical Lighting + SVO Cone Soft Shadows + Bilinear Voxel AO + HDR Emissive
  let albedo = vec3f(
    f32((hit.leaf >> 12u) & 0x3fu) * (1.0 / 63.0),
    f32((hit.leaf >> 18u) & 0x3fu) * (1.0 / 63.0),
    f32((hit.leaf >> 24u) & 0x3fu) * (1.0 / 63.0),
  );

  var n = hit.normal;
  // Subtle micro-voxel face grain & bevel fade at close range
  let fPos = abs(fract(hitPos) - 0.5);
  let bevel = 1.0 - smoothstep(0.45, 0.50, max(max(fPos.x, fPos.y), fPos.z)) * (0.14 / (1.0 + hit.t * 0.03));

  // Water ripple normal perturbation (mat 10)
  let isWater = matId == 10u;
  let isGold = matId == 4u;
  if (isWater && n.y > 0.5) {
    let ripX = sin(hitPos.x * 1.45 + u.dims.w * 1.8) * 0.035;
    let ripZ = cos(hitPos.z * 1.35 - u.dims.w * 1.5) * 0.035;
    n = normalize(vec3f(ripX, 1.0, ripZ));
  }

  let golden = clamp(1.0 - (sunElev - 0.14) / 0.52, 0.0, 1.0);
  let sunColor = mix(vec3f(1.38, 1.29, 1.14), vec3f(1.68, 1.02, 0.58), golden);
  let skyAmbient = mix(vec3f(0.24, 0.34, 0.52), vec3f(0.32, 0.27, 0.36), golden);
  let bounceAmbient = vec3f(0.18, 0.14, 0.11);

  let ndl = max(dot(n, sunDir), 0.0);
  var shadow = 1.0;
  if (u.camUp.w > 0.5 && ndl > 0.001) {
    shadow = traceSoftShadow(hitPos + hit.normal * 0.24, sunDir);
  }

  let hemi = n.y * 0.5 + 0.5;
  let ambient = mix(bounceAmbient, skyAmbient, hemi) * ao;
  let direct = sunColor * (ndl * shadow);

  // Specular & Fresnel highlights for gilded bronze, water, and polished marble
  let vDir = -rd;
  let halfVec = normalize(sunDir + vDir);
  let ndh = max(dot(n, halfVec), 0.0);
  let ndv = max(dot(n, vDir), 0.0);
  let fresnel = pow(1.0 - ndv, 4.0);

  var col = albedo * bevel * (ambient * 0.78 + direct * 0.92);

  if (isGold) {
    let spec = pow(ndh, 36.0) * shadow * 1.45;
    let reflSky = skyColor(reflect(rd, n), sunDir, sunElev);
    col = albedo * (ambient * 0.45 + direct * 0.65) + albedo * sunColor * spec + albedo * reflSky * (0.28 + 0.45 * fresnel) * ao;
  } else if (isWater) {
    let reflSky = skyColor(reflect(rd, n), sunDir, sunElev);
    let spec = pow(ndh, 96.0) * shadow * 2.2;
    col = mix(col * 0.65, reflSky * 1.15, clamp(0.22 + 0.65 * fresnel, 0.0, 0.88)) + sunColor * spec;
  } else {
    let roughSpec = select(0.05, 0.18, matId == 2u); // Marble gets gentle sheen
    col += sunColor * (pow(ndh, 24.0) * roughSpec * shadow) + skyAmbient * (fresnel * 0.12 * ao);
  }

  // Subtle aerial haze blending distant voxel silhouettes into the horizon
  let fog = 1.0 - exp(-hit.t * 0.0014);
  col = mix(col, sky, fog * 0.32);

  textureStore(dst, p.xy, vec4f(min(col, vec3f(12.0)), 1.0));
}
`;

export const svoTonemapFrag = svoCommonCode + /* wgsl */ `
@group(0) @binding(0) var<uniform> u: SvoUniform;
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
  let viewMode = u32(u.camPos.w + 0.5);
  var col = base;
  if (viewMode == 0u) {
    let glare = max(textureSampleLevel(glowTex, lin, uv, 0.0).rgb - vec3f(0.40), vec3f(0.0));
    col = aces((base + glare * 0.46) * u.dims.z);
  } else {
    col = clamp(base, vec3f(0.0), vec3f(1.0));
  }
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

export interface SvoRenderOptions {
  eye: readonly [number, number, number];
  fwd: readonly [number, number, number];
  right: readonly [number, number, number];
  up: readonly [number, number, number];
  fovTan: number;
  aspect: number;
  viewMode: number;
  shadows: boolean;
  sunElevationDeg: number;
  exposure: number;
  time: number;
}

const INITIAL_NODE_CAPACITY = 524_288; // 2 MB storage buffer (comfortably holds all presets + carving headroom)

export function createSvoRenderer(gpu: GPUContext, initialOctree: SparseVoxelOctree) {
  const { device } = gpu;
  const uniformBuf = gpu.uniform('svo uniform', Array(SVO_UNIFORM_FLOATS).fill(0));
  const traceKernel = gpu.kernel('svo · raytrace', svoRaytraceCode);
  const glow = bloom(gpu);
  const tonemap = gpu.screenPipeline('svo · tonemap', svoTonemapFrag);

  let nodeCapacity = Math.max(INITIAL_NODE_CAPACITY, initialOctree.bufferLength);
  let nodeBuf = device.createBuffer({
    label: 'svo nodes',
    size: nodeCapacity * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });

  let images: ReturnType<typeof glow> | undefined;
  let tracePass: ReturnType<typeof traceKernel> | undefined;
  let present: ReturnType<typeof tonemap> | undefined;
  let curWidth = 0;
  let curHeight = 0;

  // Pre-allocated uniform upload buffer (zero per-frame allocations)
  const uData = new Float32Array(SVO_UNIFORM_FLOATS);

  function rebuildTraceBindGroup() {
    if (!images || curWidth <= 0 || curHeight <= 0) return;
    tracePass = traceKernel(
      [uniformBuf, nodeBuf, images.source],
      Math.ceil(curWidth / 8),
      Math.ceil(curHeight / 8),
    );
  }

  function ensureCapacity(requiredNodes: number) {
    if (requiredNodes <= nodeCapacity) return false;
    while (nodeCapacity < requiredNodes) nodeCapacity *= 2;
    nodeBuf.destroy();
    nodeBuf = device.createBuffer({
      label: 'svo nodes',
      size: nodeCapacity * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    rebuildTraceBindGroup();
    return true;
  }

  function uploadAll(octree: SparseVoxelOctree) {
    ensureCapacity(octree.bufferLength);
    device.queue.writeBuffer(nodeBuf, 0, octree.nodes, 0, octree.bufferLength);
  }

  /** Incrementally upload only dirty SVO node byte ranges after voxel carving/undo. */
  function uploadPlan(octree: SparseVoxelOctree, plan: SVOUploadPlan) {
    const resized = ensureCapacity(octree.bufferLength);
    if (resized || plan.fullUpload) {
      device.queue.writeBuffer(nodeBuf, 0, octree.nodes, 0, octree.bufferLength);
      return;
    }
    for (let i = 0; i < plan.ranges.length; i++) {
      const r = plan.ranges[i];
      if (r.length > 0) {
        device.queue.writeBuffer(nodeBuf, r.offset * 4, octree.nodes, r.offset, r.length);
      }
    }
  }

  function resize(width: number, height: number) {
    if (width === curWidth && height === curHeight && images) return;
    curWidth = width;
    curHeight = height;
    images?.dispose();
    images = glow(width, height);
    rebuildTraceBindGroup();
    present = tonemap([uniformBuf, images.source, images.glow, images.linear]);
  }

  function render(opts: SvoRenderOptions, width: number, height: number) {
    if (!images || !tracePass || !present || width !== curWidth || height !== curHeight) {
      resize(width, height);
    }

    const elev = (opts.sunElevationDeg * Math.PI) / 180;
    const azim = 0.22; // Cross-raking architectural sun azimuth for crisp shadow relief
    const cosE = Math.cos(elev);
    const sunX = Math.cos(azim) * cosE;
    const sunY = Math.sin(elev);
    const sunZ = Math.sin(azim) * cosE;

    uData[0] = opts.eye[0];
    uData[1] = opts.eye[1];
    uData[2] = opts.eye[2];
    uData[3] = opts.viewMode;

    uData[4] = opts.fwd[0];
    uData[5] = opts.fwd[1];
    uData[6] = opts.fwd[2];
    uData[7] = opts.fovTan;

    uData[8] = opts.right[0];
    uData[9] = opts.right[1];
    uData[10] = opts.right[2];
    uData[11] = opts.aspect;

    uData[12] = opts.up[0];
    uData[13] = opts.up[1];
    uData[14] = opts.up[2];
    uData[15] = opts.shadows ? 1 : 0;

    uData[16] = sunX;
    uData[17] = sunY;
    uData[18] = sunZ;
    uData[19] = elev;

    uData[20] = width;
    uData[21] = height;
    uData[22] = opts.exposure;
    uData[23] = opts.time;

    device.queue.writeBuffer(uniformBuf, 0, uData);

    const encoder = device.createCommandEncoder();
    const cpass = encoder.beginComputePass();
    tracePass!(cpass);
    if (opts.viewMode === 0) {
      images!.dispatch(cpass);
    }
    cpass.end();
    present!(encoder);
    device.queue.submit([encoder.finish()]);
  }

  uploadAll(initialOctree);

  return {
    resize,
    uploadAll,
    uploadPlan,
    render,
    dispose() {
      images?.dispose();
      nodeBuf.destroy();
    },
  };
}
