import { type GPUContext } from '../gpu/device';
import { sceneTarget } from '../gpu/target';
import {
  COLLIDERS,
  FLOOR_Y,
  HEAD_CENTER,
  HEAD_RADIUS,
  POINTS_PER_STRAND,
  SEGMENTS_PER_STRAND,
  STRAND_COUNT,
  TOTAL_VERTICES,
  generateHairStrands,
  type HairPreset,
} from './strands';

const colliderWgsl = COLLIDERS.map(
  c => `  vec4f(${c.center[0].toFixed(4)}, ${c.center[1].toFixed(4)}, ${c.center[2].toFixed(4)}, ${c.radius.toFixed(4)})`,
).join(',\n');

export const hairSimCode = /* wgsl */ `
const POINTS: u32 = ${POINTS_PER_STRAND}u;
const SEGMENTS: u32 = ${SEGMENTS_PER_STRAND}u;
const FLOOR_Y: f32 = ${FLOOR_Y.toFixed(4)};

const COLLIDERS = array<vec4f, ${COLLIDERS.length}>(
${colliderWgsl}
);

struct SimUniform {
  step: vec4f,      // x = dt, y = gravity, z = stiffness, w = damping
  wind: vec4f,      // x = windStrength, y = time, z = presetKind (0 silk, 1 curls, 2 plume), w = strandCount
  combPos: vec4f,   // xyz = pointer ray origin, w = comb strength
  combDir: vec4f,   // xyz = pointer ray unit dir, w = comb radius
  combVel: vec4f,   // xyz = pointer 3D impulse velocity, w = gust boost
}

@group(0) @binding(0) var<uniform> u: SimUniform;
@group(0) @binding(1) var<storage, read_write> positions: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> prevPositions: array<vec4f>;
@group(0) @binding(3) var<storage, read> restLocal: array<vec4f>;
@group(0) @binding(4) var<storage, read> rootFrames: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> tangents: array<vec4f>;

fn safeNorm(v: vec3f, fallback: vec3f) -> vec3f {
  let l = length(v);
  if (l < 1e-6) { return fallback; }
  return v / l;
}

fn transportNormal(tOld: vec3f, nOld: vec3f, tNew: vec3f) -> vec3f {
  let c = clamp(dot(tOld, tNew), -1.0, 1.0);
  var n = nOld;
  if (c < 0.99999) {
    let axis = cross(tOld, tNew);
    let s = length(axis);
    if (s > 1e-5) {
      let k = axis / s;
      n = n * c + cross(k, n) * s + k * dot(k, n) * (1.0 - c);
    } else if (c < 0.0) {
      n = -n;
    }
  }
  return safeNorm(n - tNew * dot(n, tNew), nOld);
}

fn resolveSegmentSphere(prevPos: vec3f, currPos: vec3f, restLen: f32, col: vec4f) -> vec3f {
  let diff = currPos - col.xyz;
  let dist = length(diff);
  if (dist >= col.w) { return currPos; }
  let n = safeNorm(diff, vec3f(0.0, 1.0, 0.0));
  let q = col.xyz + n * col.w;
  let v = q - prevPos;
  let vn = min(0.0, dot(v, n));
  let vOut = v - n * vn;
  let oLen = length(vOut);
  if (oLen > 1e-5) {
    let p = prevPos + (vOut / oLen) * restLen;
    let d2 = p - col.xyz;
    let l2 = length(d2);
    if (l2 < col.w) {
      return col.xyz + safeNorm(d2, n) * col.w;
    }
    return p;
  }
  return q;
}

fn windField(pos: vec3f, t: f32, strength: f32, strandHash: f32) -> vec3f {
  if (strength <= 0.0001) { return vec3f(0.0); }
  let mainDir = vec3f(0.84, 0.10, -0.53);
  let gust = 0.68 + 0.34 * sin(t * 1.18) + 0.24 * sin(t * 2.55 + 1.3) + 0.14 * cos(t * 4.1);
  let q = pos * 2.85 - mainDir * (t * 2.45);
  let turb = vec3f(
    sin(q.y * 1.5 + q.z * 1.2 + t * 1.7) + 0.38 * cos(q.x * 2.2 - t * 2.4 + strandHash),
    0.42 * sin(q.x * 1.7 + q.z * 1.4 - t * 1.9) + 0.22 * cos(q.y * 2.4 + t * 1.5),
    cos(q.x * 1.4 - q.y * 1.6 + t * 1.8) + 0.38 * sin(q.z * 2.1 + t * 2.2 - strandHash),
  );
  return (mainDir * (2.55 * gust) + turb * 1.05) * strength;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sid = id.x;
  if (sid >= u32(u.wind.w)) { return; }

  let base = sid * POINTS;
  let dt = u.step.x;
  let grav = u.step.y;
  let stiff = u.step.z;
  let damp = u.step.w;
  let windStr = u.wind.x;
  let simTime = u.wind.y;
  let presetKind = u.wind.z;

  // Keep entire strand in thread-private registers during all XPBD iterations
  var p: array<vec3f, ${POINTS_PER_STRAND}>;
  var prev: array<vec3f, ${POINTS_PER_STRAND}>;
  var oldPos: array<vec3f, ${POINTS_PER_STRAND}>;
  var pPred: array<vec3f, ${POINTS_PER_STRAND}>;
  var restL: array<f32, ${POINTS_PER_STRAND}>;
  var restLoc: array<vec3f, ${POINTS_PER_STRAND}>;
  var hitCol: array<f32, ${POINTS_PER_STRAND}>;

  for (var i = 0u; i < POINTS; i++) {
    let v = positions[base + i];
    let pv = prevPositions[base + i];
    let rl = restLocal[base + i];
    p[i] = v.xyz;
    prev[i] = pv.xyz;
    oldPos[i] = v.xyz;
    pPred[i] = v.xyz;
    restL[i] = pv.w;
    restLoc[i] = rl.xyz;
    hitCol[i] = 0.0;
  }

  let rootPos = p[0];
  let rootT = rootFrames[sid * 2u].xyz;
  let rootN = rootFrames[sid * 2u + 1u].xyz;
  // Subtle phase jitter (<= 0.16 rad) preserves spatially coherent silky ribbons without tip frizz
  let strandHash = (fract(f32(sid) * 0.6180339887) - 0.5) * 0.16;
  let gravScale = select(1.0, 0.48, presetKind > 1.5);
  let dt2 = dt * dt;

  // 1) External forces & Verlet integration
  for (var i = 1u; i < POINTS; i++) {
    let uNorm = f32(i) / f32(SEGMENTS);
    let oldP = p[i];
    var vel = (oldP - prev[i]) * damp;
    let maxStep = 0.036;
    let vLen = length(vel);
    if (vLen > maxStep) {
      vel = vel * (maxStep / vLen);
    }

    var acc = vec3f(0.0, -grav * gravScale, 0.0);
    let windWeight = smoothstep(0.0, 0.28, uNorm) * (0.36 + 0.72 * uNorm);
    acc += windField(oldP, simTime, windStr, strandHash) * windWeight;

    // Interactive pointer wind-comb impulse along camera ray
    if (u.combPos.w > 0.001) {
      let rel = oldP - u.combPos.xyz;
      let proj = max(0.0, dot(rel, u.combDir.xyz));
      let closest = u.combPos.xyz + u.combDir.xyz * proj;
      let dist = length(oldP - closest);
      let w = max(0.0, 1.0 - dist / max(0.08, u.combDir.w));
      let influence = w * w * (0.32 + 0.85 * uNorm) * u.combPos.w;
      acc += u.combVel.xyz * influence;
    }

    let nextP = oldP + vel + acc * dt2;
    p[i] = nextP;
    pPred[i] = nextP;
  }

  // 2) Single-pass Cosserat local-frame elastic bending restoration (applied once per step to prevent chain whipping)
  {
    p[0] = rootPos;
    var ft = rootT;
    var fn_ = rootN;
    var fb = cross(ft, fn_);

    for (var i = 1u; i < POINTS; i++) {
      let uNorm = f32(i) / f32(SEGMENTS);
      let invU = 1.0 - uNorm;

      var profile: f32;
      if (presetKind < 0.5) {
        // Silk: firm scalp lift, sleek soft cascade without tip whipping
        profile = 0.03 + 0.26 * invU * invU;
      } else if (presetKind < 1.5) {
        // Curls: smooth resilient helical spring memory along full strand
        profile = 0.16 + 0.26 * invU;
      } else {
        // Plume: sweeping buoyant arch support
        profile = 0.09 + 0.34 * invU;
      }
      let bendAlpha = clamp(stiff * profile, 0.0, 0.44);
      let bendTarget = p[i - 1u] + ft * restLoc[i].x + fn_ * restLoc[i].y + fb * restLoc[i].z;
      p[i] = mix(p[i], bendTarget, bendAlpha);

      let tNew = safeNorm(p[i] - p[i - 1u], ft);
      fn_ = transportNormal(ft, fn_, tNew);
      ft = tNew;
      fb = cross(ft, fn_);
    }
  }

  // 3) Register-resident XPBD distance + anti-kink curvature limiter + smooth collider loop
  let minCos = select(0.76, 0.44, presetKind > 0.5 && presetKind < 1.5);
  for (var iter = 0u; iter < 3u; iter++) {
    p[0] = rootPos;

    for (var i = 1u; i < POINTS; i++) {
      // Follow-The-Leader / sequential XPBD inextensible stretch projection
      let diff = p[i] - p[i - 1u];
      let dir = safeNorm(diff, rootT);
      p[i] = p[i - 1u] + dir * restL[i];

      // Anti-kink angle limiter: prevents high-frequency zigzag folding under collisions/wind
      if (i >= 2u) {
        let prevDir = safeNorm(p[i - 1u] - p[i - 2u], rootT);
        let curDir = safeNorm(p[i] - p[i - 1u], prevDir);
        let cosAng = dot(prevDir, curDir);
        if (cosAng < minCos) {
          let blend = clamp((minCos - cosAng) * 0.72, 0.0, 0.65);
          let smoothDir = safeNorm(mix(curDir, prevDir, blend), prevDir);
          p[i] = p[i - 1u] + smoothDir * restL[i];
        }
      }

      // Resolve smooth colliders (bust -> neck -> jaw -> head last; constant indices for strict WGSL)
      let beforeCol = p[i];
      p[i] = resolveSegmentSphere(p[i - 1u], p[i], restL[i], COLLIDERS[3]);
      p[i] = resolveSegmentSphere(p[i - 1u], p[i], restL[i], COLLIDERS[2]);
      p[i] = resolveSegmentSphere(p[i - 1u], p[i], restL[i], COLLIDERS[1]);
      p[i] = resolveSegmentSphere(p[i - 1u], p[i], restL[i], COLLIDERS[0]);
      if (length(p[i] - beforeCol) > 1e-4) {
        hitCol[i] = 1.0;
      }

      if (p[i].y < FLOOR_Y) {
        p[i].y = FLOOR_Y;
        let fDir = safeNorm(p[i] - p[i - 1u], rootT);
        p[i] = p[i - 1u] + fDir * restL[i];
        p[i].y = max(p[i].y, FLOOR_Y);
        hitCol[i] = 1.0;
      }
    }
  }

  // 4) Mueller FTL velocity correction + collision friction damping so strands glide smoothly
  p[0] = rootPos;
  prev[0] = rootPos;
  for (var i = 1u; i < POINTS; i++) {
    var disp = p[i] - oldPos[i];
    if (i < SEGMENTS) {
      let childCorr = p[i + 1u] - pPred[i + 1u];
      disp -= childCorr * 0.34;
    }
    if (hitCol[i] > 0.5) {
      disp *= 0.38;
    }
    let dLen = length(disp);
    let maxVelStep = 0.026;
    if (dLen > maxVelStep) {
      disp = disp * (maxVelStep / dLen);
    }
    prev[i] = p[i] - disp;
  }

  // 5) Finalize root pin, compute smooth tangents + speed, and write back once
  let invDt = 1.0 / max(dt, 0.001);
  for (var i = 0u; i < POINTS; i++) {
    var pos = p[i];
    if (!(pos.x == pos.x) || !(pos.y == pos.y) || !(pos.z == pos.z)) {
      pos = rootPos;
    }
    var tang: vec3f;
    if (i == 0u) {
      tang = safeNorm(p[1] - p[0], rootT);
    } else if (i == SEGMENTS) {
      tang = safeNorm(p[SEGMENTS] - p[SEGMENTS - 1u], rootT);
    } else {
      tang = safeNorm(p[i + 1u] - p[i - 1u], rootT);
    }
    let spd = min(8.0, length(pos - prev[i]) * invDt);

    positions[base + i] = vec4f(pos, select(1.0, 0.0, i == 0u));
    prevPositions[base + i] = vec4f(prev[i], restL[i]);
    tangents[base + i] = vec4f(tang, spd);
  }
}
`;

const hairRenderCode = /* wgsl */ `
const POINTS: u32 = ${POINTS_PER_STRAND}u;
const SEGMENTS: u32 = ${SEGMENTS_PER_STRAND}u;
const HEAD_CENTER = vec3f(${HEAD_CENTER[0].toFixed(4)}, ${HEAD_CENTER[1].toFixed(4)}, ${HEAD_CENTER[2].toFixed(4)});
const HEAD_RADIUS: f32 = ${HEAD_RADIUS.toFixed(4)};

struct RenderUniform {
  vp: mat4x4f,
  eye: vec4f,      // xyz = camera world pos, w = pixelScale (2*tan(fov/2)/height)
  shading: vec4f,  // x = roughness, y = anisotropic (0/1), z = colorPalette (0..3), w = viewMode (0..2)
  extra: vec4f,    // x = time, y = baseHalfWidth, z = presetKind, w = 0
}

@group(0) @binding(0) var<uniform> u: RenderUniform;
@group(0) @binding(1) var<storage, read> positions: array<vec4f>;
@group(0) @binding(2) var<storage, read> tangents: array<vec4f>;
@group(0) @binding(3) var<storage, read> strandMeta: array<vec4f>;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) tangent: vec3f,
  @location(2) across: f32,
  @location(3) uCoord: f32,
  @location(4) speed: f32,
  @location(5) @interpolate(flat) jitter: f32,
  @location(6) @interpolate(flat) layer: f32,
  @location(7) coverage: f32,
}

@vertex
fn vertex(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
  let nodeIdx = vid >> 1u;
  let side = f32(vid & 1u) * 2.0 - 1.0;
  let idx = iid * POINTS + nodeIdx;

  let pos = positions[idx].xyz;
  let tanSpd = tangents[idx];
  let tang = normalize(tanSpd.xyz + vec3f(0.0, -1e-5, 0.0));
  let sMeta = strandMeta[iid];
  let uCoord = f32(nodeIdx) / f32(SEGMENTS);

  let viewDir = normalize(u.eye.xyz - pos);
  var right = cross(viewDir, tang);
  let rLen = length(right);
  if (rLen < 1e-4) {
    right = normalize(cross(vec3f(0.0, 1.0, 0.0), tang + vec3f(1e-4, 0.0, 0.0)));
  } else {
    right = right / rLen;
  }

  let clipCenter = u.vp * vec4f(pos, 1.0);
  // Root-to-tip ribbon taper + screen-space subpixel AA width clamp
  let taper = mix(1.06, 0.28, uCoord * uCoord);
  let physW = u.extra.y * sMeta.y * taper;
  let minPixelW = max(0.0, clipCenter.w) * u.eye.w * 0.62;
  let finalW = max(physW, minPixelW);
  let coverage = clamp(physW / max(finalW, 1e-6), 0.38, 1.0);

  let world = pos + right * (side * finalW);

  var out: VsOut;
  out.clip = u.vp * vec4f(world, 1.0);
  out.world = world;
  out.tangent = tang;
  out.across = side;
  out.uCoord = uCoord;
  out.speed = tanSpd.w;
  out.jitter = sMeta.x;
  out.layer = sMeta.w;
  out.coverage = coverage;
  return out;
}

fn gaussianLobe(x: f32, beta: f32) -> f32 {
  let b = max(0.03, beta);
  return exp(-0.5 * x * x / (b * b)) / (2.50662827 * b);
}

fn fresnelHair(cosTheta: f32) -> f32 {
  let r0 = 0.04652; // ((1.55 - 1) / (1.55 + 1))^2
  let x = clamp(1.0 - max(0.0, cosTheta), 0.0, 1.0);
  let x2 = x * x;
  return r0 + (1.0 - r0) * x2 * x2 * x;
}

fn headShadow(pos: vec3f, lDir: vec3f) -> f32 {
  // Smooth analytic soft shadow cast by the head collider onto hair behind it
  let oc = pos - HEAD_CENTER;
  let b = dot(oc, lDir);
  if (b >= 0.0) { return 1.0; }
  let perp2 = dot(oc, oc) - b * b;
  let r = HEAD_RADIUS * 0.96;
  return smoothstep(r * r * 0.72, r * r * 1.24, perp2);
}

fn marschnerLight(
  T: vec3f,
  L: vec3f,
  thetaR: f32,
  vPerp: vec3f,
  baseCol: vec3f,
  rough: f32,
  lightCol: vec3f,
  shadow: f32,
  aniso: bool,
) -> vec3f {
  let sinTi = clamp(dot(L, T), -0.999, 0.999);
  let sinTL = sqrt(max(0.0, 1.0 - sinTi * sinTi));

  if (!aniso) {
    // Plain isotropic cylindrical Lambert diffuse for A/B comparison
    let diff = (0.12 + 0.76 * sinTL) / 3.14159265;
    return baseCol * lightCol * diff * (0.28 + 0.72 * shadow);
  }

  let thetaI = asin(sinTi);
  let thetaH = 0.5 * (thetaI + thetaR);
  let thetaD = 0.5 * (thetaR - thetaI);
  let cosThetaD = max(0.08, cos(thetaD));

  let lPerp = L - T * sinTi;
  let lPerpLen = max(1e-5, length(lPerp));
  let cosPhi = clamp(dot(lPerp, vPerp) / lPerpLen, -1.0, 1.0);
  let phi = acos(cosPhi);

  // Cuticle tilt shifts R toward root (-alpha) and TT/TRT toward tip (+0.5a, +1.5a)
  let shift = 0.085;
  let mR = gaussianLobe(thetaH + shift, max(0.06, rough));
  let mTT = gaussianLobe(thetaH - 0.5 * shift, max(0.05, rough * 0.55));
  let mTRT = gaussianLobe(thetaH - 1.5 * shift, max(0.10, rough * 1.9));

  let cosHalfPhi = sqrt(max(0.0, 0.5 + 0.5 * cosPhi));
  let fR = fresnelHair(cosThetaD * cosHalfPhi);
  let fInt = fresnelHair(cosThetaD);
  let tr = max(0.0, 1.0 - fInt);

  let nR = 0.25 * cosHalfPhi;
  let phiBack = 3.14159265 - phi;
  let nTT = 0.44 * exp(-0.5 * phiBack * phiBack / (0.48 * 0.48));
  let phiGlint = phi - 0.66;
  let nTRT = 0.16 + 0.28 * exp(-0.5 * phiGlint * phiGlint / (0.34 * 0.34));

  let safeBase = clamp(baseCol, vec3f(0.018), vec3f(0.98));
  let pathLen = min(2.6, 0.85 / cosThetaD);
  let absTT = pow(safeBase, vec3f(pathLen));
  let absTRT = absTT * absTT;

  let norm = 1.0 / (cosThetaD * cosThetaD + 0.28);

  // R (primary dielectric highlight), TT (backlit transmission), TRT (colored secondary highlight)
  let R = vec3f(min(1.8, fR * mR * nR * norm * 1.35));
  let TT = absTT * min(1.6, tr * tr * mTT * nTT * norm * 1.15);
  let TRT = absTRT * min(1.6, tr * tr * (0.28 + fInt) * mTRT * nTRT * norm * 1.75);

  // Multiple-scattering hair body diffuse
  let diff = safeBase * ((0.16 + 0.60 * sinTL) / 3.14159265);

  let directShadow = 0.22 + 0.78 * shadow;
  let ttShadow = 0.45 + 0.55 * shadow;
  return lightCol * ((R + TRT + diff) * directShadow + TT * ttShadow);
}

fn paletteColor(palette: u32, uCoord: f32, jitter: f32) -> vec3f {
  var rootCol: vec3f;
  var tipCol: vec3f;
  if (palette == 0u) {
    // 黑曜丝绸 (Obsidian Silk)
    rootCol = vec3f(0.036, 0.034, 0.056);
    tipCol = vec3f(0.115, 0.105, 0.165);
  } else if (palette == 1u) {
    // 琥珀金棕 (Amber Chestnut)
    rootCol = vec3f(0.16, 0.062, 0.022);
    tipCol = vec3f(0.68, 0.36, 0.11);
  } else if (palette == 2u) {
    // 银白霜发 (Frost Silver)
    rootCol = vec3f(0.36, 0.39, 0.48);
    tipCol = vec3f(0.86, 0.90, 0.98);
  } else {
    // 霓虹渐变 (Neon Orchid -> Cyan)
    let mid = mix(vec3f(0.24, 0.11, 0.56), vec3f(0.77, 0.64, 1.00), smoothstep(0.0, 0.55, uCoord));
    let tip = mix(vec3f(0.20, 0.86, 0.98), vec3f(0.98, 0.40, 0.80), jitter * 0.5 + 0.5);
    let col = mix(mid, tip, smoothstep(0.42, 1.0, uCoord));
    return clamp(col * (1.0 + jitter * 0.10), vec3f(0.02), vec3f(0.98));
  }
  let base = mix(rootCol, tipCol, smoothstep(0.08, 0.96, uCoord));
  // Subtle per-strand melanin & warm/cool hue variation
  let tint = vec3f(1.0 + jitter * 0.11, 1.0 + jitter * 0.04, 1.0 - jitter * 0.08);
  return clamp(base * tint, vec3f(0.02), vec3f(0.98));
}

fn heatRamp(t: f32) -> vec3f {
  let x = clamp(t, 0.0, 1.0);
  let a = vec3f(0.11, 0.24, 0.72);
  let b = vec3f(0.14, 0.84, 0.82);
  let c = vec3f(0.98, 0.80, 0.22);
  let d = vec3f(0.98, 0.28, 0.54);
  if (x < 0.33) { return mix(a, b, x / 0.33); }
  if (x < 0.66) { return mix(b, c, (x - 0.33) / 0.33); }
  return mix(c, d, (x - 0.66) / 0.34);
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let T = normalize(in.tangent);
  let V = normalize(u.eye.xyz - in.world);
  let viewMode = u32(u.shading.w + 0.5);
  let cyl = sqrt(max(0.14, 1.0 - in.across * in.across));

  if (viewMode == 1u) {
    // Tangent direction visualization
    let tCol = (T * 0.5 + vec3f(0.5)) * (0.68 + 0.32 * cyl);
    return vec4f(tCol, 1.0);
  }
  // Velocity & elastic tension heat ramp (scaled cleanly to realistic silky speeds)
  if (viewMode == 2u) {
    let ramp = heatRamp(in.speed * 0.48 + abs(in.jitter) * 0.03) * (0.62 + 0.38 * cyl);
    return vec4f(ramp, 1.0);
  }

  let palette = u32(u.shading.z + 0.5);
  let baseCol = paletteColor(palette, in.uCoord, in.jitter);
  let rough = clamp(u.shading.x + in.jitter * 0.025, 0.06, 0.60);
  let aniso = u.shading.y > 0.5;

  // Hoist view longitudinal & azimuthal projection once per fragment
  let sinTr = clamp(dot(V, T), -0.999, 0.999);
  let thetaR = asin(sinTr);
  let vPerpRaw = V - T * sinTr;
  let vPerp = vPerpRaw / max(1e-5, length(vPerpRaw));

  // 3-point studio lighting: full Marschner R/TT/TRT on Key + Rim, fast cylindrical diffuse on Fill
  let keyDir = normalize(vec3f(0.62, 0.68, 0.44));
  let rimDir = normalize(vec3f(-0.46, 0.48, -0.78));
  let fillDir = normalize(vec3f(-0.78, 0.14, 0.58));

  let shKey = headShadow(in.world, keyDir);
  let shRim = headShadow(in.world, rimDir);
  let fillSin = sqrt(max(0.0, 1.0 - dot(fillDir, T) * dot(fillDir, T)));

  var col = vec3f(0.0);
  col += marschnerLight(T, keyDir, thetaR, vPerp, baseCol, rough, vec3f(1.58, 1.46, 1.34), shKey, aniso);
  col += marschnerLight(T, rimDir, thetaR, vPerp, baseCol, rough * 0.92, vec3f(1.30, 1.14, 1.54), shRim, aniso);
  col += baseCol * vec3f(0.42, 0.48, 0.68) * ((0.16 + 0.62 * fillSin) / 3.14159265);

  // Volume self-occlusion: deeper roots & inner skull layer sit in rich soft ambient shadow
  let radial = smoothstep(HEAD_RADIUS - 0.01, HEAD_RADIUS + 0.24, length(in.world - HEAD_CENTER));
  let rootAO = mix(0.42, 1.0, smoothstep(0.0, 0.32, in.uCoord));
  let layerAO = mix(0.68, 1.05, clamp(in.layer * 0.65 + radial * 0.45, 0.0, 1.0));
  let hemi = mix(vec3f(0.05, 0.055, 0.09), vec3f(0.18, 0.17, 0.26), T.y * 0.5 + 0.5);

  col = (col + baseCol * hemi * 0.95) * rootAO * layerAO * mix(0.74, 1.04, cyl) * mix(0.84, 1.0, in.coverage);

  // Subtle translucent edge halo on silhouette tips when anisotropic mode is active
  if (aniso) {
    let rimSil = pow(1.0 - abs(dot(T, V)), 2.0) * smoothstep(0.35, 1.0, in.uCoord);
    col += baseCol * vec3f(0.24, 0.20, 0.36) * rimSil * 0.25;
  }

  // ACES Filmic tone mapping + sRGB encoding
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

const bustRenderCode = /* wgsl */ `
struct BustUniform {
  vp: mat4x4f,
  eye: vec4f,
  accent: vec4f,
}
@group(0) @binding(0) var<uniform> u: BustUniform;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) world: vec3f,
}

@vertex
fn vertex(@location(0) pos: vec3f, @location(1) norm: vec3f) -> VsOut {
  var o: VsOut;
  o.world = pos;
  o.normal = norm;
  o.clip = u.vp * vec4f(pos, 1.0);
  return o;
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let v = normalize(u.eye.xyz - in.world);
  let keyDir = normalize(vec3f(0.62, 0.68, 0.44));
  let rimDir = normalize(vec3f(-0.46, 0.48, -0.78));
  let fillDir = normalize(vec3f(-0.78, 0.14, 0.58));

  let ndl = max(dot(n, keyDir), 0.0);
  let ndr = max(dot(n, rimDir), 0.0);
  let ndf = max(dot(n, fillDir), 0.0);
  let ndv = max(dot(n, v), 0.0);

  let hKey = normalize(keyDir + v);
  let spec = pow(max(dot(n, hKey), 0.0), 34.0);
  let fresnel = pow(1.0 - ndv, 3.2);

  // Matte sculpted obsidian porcelain with subtle warm skin-slate undertone on face
  let faceZone = smoothstep(0.05, 0.45, in.world.z) * smoothstep(-0.12, 0.50, in.world.y);
  let scalpAO = 1.0 - 0.36 * smoothstep(0.18, 0.62, in.world.y) * smoothstep(0.32, -0.18, in.world.z);
  let base = mix(vec3f(0.085, 0.090, 0.118), vec3f(0.135, 0.132, 0.155), faceZone) * scalpAO;
  let hemi = mix(vec3f(0.04, 0.045, 0.07), vec3f(0.18, 0.19, 0.26), n.y * 0.5 + 0.5);

  var col = base * (hemi + vec3f(1.22, 1.15, 1.06) * ndl + vec3f(0.30, 0.36, 0.50) * ndf);
  col += vec3f(0.45, 0.44, 0.52) * spec * 0.18;
  col += u.accent.rgb * (fresnel * 0.34 + ndr * 0.14);

  // Subtle carved plinth collar ring at base of bust
  let baseFade = smoothstep(-1.14, -0.94, in.world.y);
  col *= (0.45 + 0.55 * baseFade);

  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

const bgCode = /* wgsl */ `
struct BgOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vertex(@builtin(vertex_index) i: u32) -> BgOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: BgOut;
  o.clip = vec4f(p * 2.0 - 1.0, 0.9999, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}

@fragment fn fragment(in: BgOut) -> @location(0) vec4f {
  let d = length((in.uv - vec2f(0.5, 0.44)) * vec2f(1.25, 1.0));
  let glow = exp(-d * d * 3.2);
  let topCol = vec3f(0.030, 0.032, 0.058);
  let botCol = vec3f(0.064, 0.056, 0.104);
  let base = mix(topCol, botCol, clamp(in.uv.y, 0.0, 1.0));
  let col = base + vec3f(0.062, 0.046, 0.112) * glow;
  return vec4f(col, 1.0);
}
`;

/**
 * Evaluate the smooth-min sculpted mannequin bust SDF (inset cleanly inside COLLIDERS
 * so hair drapes over the bust without visual penetration).
 */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function bustSdf(x: number, y: number, z: number): number {
  // Cranium (slightly ovoid, inset 0.012 inside HEAD_RADIUS)
  const hx = x / 0.395;
  const hy = (y - 0.365) / 0.405;
  const hz = z / 0.402;
  const dHead = (Math.hypot(hx, hy, hz) - 1.0) * 0.395;

  // Sculpted jaw & chin (inset cleanly inside jaw collider)
  const jx = x / 0.232;
  const jy = (y - 0.13) / 0.240;
  const jz = (z - 0.10) / 0.240;
  const dJaw = (Math.hypot(jx, jy, jz) - 1.0) * 0.232;

  // Subtle nose bridge accent on +Z face
  const nx = x / 0.050;
  const ny = (y - 0.28) / 0.112;
  const nz = (z - 0.372) / 0.060;
  const dNose = (Math.hypot(nx, ny, nz) - 1.0) * 0.050;

  // Slender sculpted neck
  const neckY = Math.max(-0.34, Math.min(0.06, y));
  const dNeck = Math.hypot(x, y - neckY, z + 0.022) - 0.168;

  // Shoulders / museum bust torso (inset cleanly inside bust collider)
  const bx = x / 0.495;
  const by = (y + 0.74) / 0.465;
  const bz = (z + 0.02) / 0.34;
  const dBust = (Math.hypot(bx, by, bz) - 1.0) * 0.40;

  let d = smin(dHead, dJaw, 0.12);
  d = smin(d, dNose, 0.045);
  d = smin(d, dNeck, 0.11);
  d = smin(d, dBust, 0.18);
  return Math.max(d, -1.10 - y);
}

function bustNormal(x: number, y: number, z: number): [number, number, number] {
  const e = 0.0025;
  const gx = bustSdf(x + e, y, z) - bustSdf(x - e, y, z);
  const gy = bustSdf(x, y + e, z) - bustSdf(x, y - e, z);
  const gz = bustSdf(x, y, z + e) - bustSdf(x, y, z - e);
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

/**
 * Ray-march a clean closed spherical parameter grid onto the mannequin bust SDF
 * to produce a smooth, watertight, low-poly sculptural bust mesh (position + normal).
 */
function buildSculptedBustMesh(lat = 44, lon = 56): Float32Array {
  const pivotY = -0.14;
  const gridPos: [number, number, number][][] = [];
  const gridNorm: [number, number, number][][] = [];

  for (let i = 0; i <= lat; i++) {
    const rowP: [number, number, number][] = [];
    const rowN: [number, number, number][] = [];
    const v = i / lat;
    // Map latitude from top pole (+Y) down to bottom plinth (-Y)
    const theta = 0.02 + v * (Math.PI - 0.04);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let j = 0; j <= lon; j++) {
      const phi = (j / lon) * Math.PI * 2;
      const dx = sinT * Math.sin(phi);
      const dy = cosT;
      const dz = sinT * Math.cos(phi);

      // Sphere-trace inward from outer bounding sphere r = 1.35 onto bustSdf = 0
      let r = 1.35;
      for (let step = 0; step < 36; step++) {
        const px = dx * r;
        const py = pivotY + dy * r;
        const pz = dz * r;
        const d = bustSdf(px, py, pz);
        r -= d * 0.78;
        if (Math.abs(d) < 0.0005 || r < 0.05) break;
      }
      const px = dx * r;
      const py = Math.max(-1.10, pivotY + dy * r);
      const pz = dz * r;
      rowP.push([px, py, pz]);
      rowN.push(bustNormal(px, py, pz));
    }
    gridPos.push(rowP);
    gridNorm.push(rowN);
  }

  const out: number[] = [];
  const push = (p: [number, number, number], n: [number, number, number]) => {
    out.push(p[0], p[1], p[2], n[0], n[1], n[2]);
  };
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const p00 = gridPos[i][j], n00 = gridNorm[i][j];
      const p10 = gridPos[i + 1][j], n10 = gridNorm[i + 1][j];
      const p11 = gridPos[i + 1][j + 1], n11 = gridNorm[i + 1][j + 1];
      const p01 = gridPos[i][j + 1], n01 = gridNorm[i][j + 1];
      push(p00, n00); push(p10, n10); push(p11, n11);
      push(p00, n00); push(p11, n11); push(p01, n01);
    }
  }
  return new Float32Array(out);
}

function buildRibbonIndices(): Uint16Array {
  const idx = new Uint16Array(SEGMENTS_PER_STRAND * 6);
  for (let s = 0; s < SEGMENTS_PER_STRAND; s++) {
    const v0 = s * 2;
    const v1 = v0 + 1;
    const v2 = v0 + 2;
    const v3 = v0 + 3;
    const o = s * 6;
    idx[o + 0] = v0;
    idx[o + 1] = v1;
    idx[o + 2] = v3;
    idx[o + 3] = v0;
    idx[o + 4] = v3;
    idx[o + 5] = v2;
  }
  return idx;
}

export interface HairRenderOptions {
  vp: ArrayLike<number>;
  eye: readonly [number, number, number];
  pixelScale: number;
  preset: HairPreset;
  windEnabled: boolean;
  windStrength: number;
  stiffness: number;
  gravity: number;
  damping: number;
  roughness: number;
  anisotropic: boolean;
  colorPalette: number;
  viewMode: number;
  dt: number;
  combRayOrigin?: readonly [number, number, number];
  combRayDir?: readonly [number, number, number];
  combVelocity?: readonly [number, number, number];
  combStrength?: number;
}

export function createHairSolver(gpu: GPUContext) {
  // 1x target at 1.5x DPR (2400x1500) + subpixel ribbon width AA keeps GPU P50 < 1.5 ms
  const target = sceneTarget(gpu, 1);

  const simUniform = gpu.uniform('hair sim uniform', Array(20).fill(0));
  const renderUniform = gpu.uniform('hair render uniform', Array(28).fill(0));
  const bustUniform = gpu.uniform('hair bust uniform', Array(24).fill(0));

  const positionsBuf = gpu.buffer('hair positions', TOTAL_VERTICES * 16);
  const prevPosBuf = gpu.buffer('hair prevPositions', TOTAL_VERTICES * 16);
  const restLocalBuf = gpu.buffer('hair restLocal', TOTAL_VERTICES * 16);
  const rootFramesBuf = gpu.buffer('hair rootFrames', STRAND_COUNT * 32);
  const strandMetaBuf = gpu.buffer('hair strandMeta', STRAND_COUNT * 16);
  const tangentsBuf = gpu.buffer('hair tangents', TOTAL_VERTICES * 16);

  const ribbonIdx = buildRibbonIndices();
  // Ensure 4-byte aligned size for WebGPU writeBuffer
  const ribbonIdxPadded = new Uint16Array(Math.ceil(ribbonIdx.length / 2) * 2);
  ribbonIdxPadded.set(ribbonIdx);
  const ribbonIndexBuf = gpu.buffer('hair ribbon indices', ribbonIdxPadded.byteLength, GPUBufferUsage.INDEX);
  gpu.device.queue.writeBuffer(ribbonIndexBuf, 0, ribbonIdxPadded);

  const bustVerts = buildSculptedBustMesh();
  const bustBuf = gpu.buffer('hair bust mesh', bustVerts.byteLength, GPUBufferUsage.VERTEX);
  gpu.device.queue.writeBuffer(bustBuf, 0, bustVerts);
  const bustVertCount = bustVerts.length / 6;

  const simDispatch = gpu.kernel('hair · xpbd sim', hairSimCode)(
    [simUniform, positionsBuf, prevPosBuf, restLocalBuf, rootFramesBuf, tangentsBuf],
    Math.ceil(STRAND_COUNT / 64),
  );

  const bgPipeline = target.pipeline('hair · bg', bgCode, { depth: 'ignore' });
  const bustPipeline = target.pipeline('hair · bust', bustRenderCode, {
    depth: 'write',
    cullMode: 'back',
    buffers: [{
      arrayStride: 24,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
      ],
    }],
  });
  const hairPipeline = target.pipeline('hair · ribbons', hairRenderCode, {
    depth: 'write',
    cullMode: 'none',
  });

  const bustGroup = gpu.group(bustPipeline, [bustUniform]);
  const hairGroup = gpu.group(hairPipeline, [renderUniform, positionsBuf, tangentsBuf, strandMetaBuf]);

  const simData = new Float32Array(20);
  const renderData = new Float32Array(28);
  const bustData = new Float32Array(24);
  const initialTangents = new Float32Array(TOTAL_VERTICES * 4);
  let simTime = 0;

  function reset(preset: HairPreset) {
    const data = generateHairStrands(preset);
    // Pre-populate smooth initial tangents so even frame 0 (or paused frame) renders cleanly
    for (let s = 0; s < STRAND_COUNT; s++) {
      const base = s * POINTS_PER_STRAND;
      for (let i = 0; i < POINTS_PER_STRAND; i++) {
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(POINTS_PER_STRAND - 1, i + 1);
        const a = (base + i0) * 4;
        const b = (base + i1) * 4;
        const dx = data.positions[b + 0] - data.positions[a + 0];
        const dy = data.positions[b + 1] - data.positions[a + 1];
        const dz = data.positions[b + 2] - data.positions[a + 2];
        const l = Math.hypot(dx, dy, dz) || 1;
        const o = (base + i) * 4;
        initialTangents[o + 0] = dx / l;
        initialTangents[o + 1] = dy / l;
        initialTangents[o + 2] = dz / l;
        initialTangents[o + 3] = 0;
      }
    }
    gpu.device.queue.writeBuffer(positionsBuf, 0, data.positions);
    gpu.device.queue.writeBuffer(prevPosBuf, 0, data.prevPositions);
    gpu.device.queue.writeBuffer(restLocalBuf, 0, data.restLocal);
    gpu.device.queue.writeBuffer(rootFramesBuf, 0, data.rootFrames);
    gpu.device.queue.writeBuffer(strandMetaBuf, 0, data.strandMeta);
    gpu.device.queue.writeBuffer(tangentsBuf, 0, initialTangents);
    simTime = 0;
  }

  function render(opts: HairRenderOptions, stepSim: boolean) {
    const presetKind = opts.preset === 'silk' ? 0 : opts.preset === 'curls' ? 1 : 2;
    const encoder = gpu.device.createCommandEncoder();

    if (stepSim) {
      const dt = Math.min(0.016, Math.max(0.004, opts.dt || 0.012));
      simTime += dt;

      simData[0] = dt;
      simData[1] = opts.gravity;
      simData[2] = opts.stiffness;
      simData[3] = opts.damping;
      simData[4] = opts.windEnabled ? opts.windStrength : 0;
      simData[5] = simTime;
      simData[6] = presetKind;
      simData[7] = STRAND_COUNT;

      const ro = opts.combRayOrigin;
      const rd = opts.combRayDir;
      const cv = opts.combVelocity;
      simData[8] = ro ? ro[0] : 0;
      simData[9] = ro ? ro[1] : 0;
      simData[10] = ro ? ro[2] : 0;
      simData[11] = opts.combStrength ?? 0;
      simData[12] = rd ? rd[0] : 0;
      simData[13] = rd ? rd[1] : 0;
      simData[14] = rd ? rd[2] : -1;
      simData[15] = 0.34;
      simData[16] = cv ? cv[0] : 0;
      simData[17] = cv ? cv[1] : 0;
      simData[18] = cv ? cv[2] : 0;
      simData[19] = 0;
      gpu.device.queue.writeBuffer(simUniform, 0, simData);

      const cpass = encoder.beginComputePass();
      simDispatch(cpass);
      cpass.end();
    }

    renderData.set(opts.vp, 0);
    renderData[16] = opts.eye[0];
    renderData[17] = opts.eye[1];
    renderData[18] = opts.eye[2];
    renderData[19] = opts.pixelScale;
    renderData[20] = opts.roughness;
    renderData[21] = opts.anisotropic ? 1 : 0;
    renderData[22] = opts.colorPalette;
    renderData[23] = opts.viewMode;
    renderData[24] = simTime;
    renderData[25] = presetKind === 2 ? 0.0068 : 0.0052;
    renderData[26] = presetKind;
    renderData[27] = 0;
    gpu.device.queue.writeBuffer(renderUniform, 0, renderData);

    bustData.set(opts.vp, 0);
    bustData[16] = opts.eye[0];
    bustData[17] = opts.eye[1];
    bustData[18] = opts.eye[2];
    bustData[19] = 0;
    bustData[20] = 0.77;
    bustData[21] = 0.64;
    bustData[22] = 1.0;
    bustData[23] = 1.0;
    gpu.device.queue.writeBuffer(bustUniform, 0, bustData);

    const rpass = target.begin(encoder);
    rpass.setPipeline(bgPipeline);
    rpass.draw(3);

    rpass.setPipeline(bustPipeline);
    rpass.setBindGroup(0, bustGroup);
    rpass.setVertexBuffer(0, bustBuf);
    rpass.draw(bustVertCount);

    rpass.setPipeline(hairPipeline);
    rpass.setBindGroup(0, hairGroup);
    rpass.setIndexBuffer(ribbonIndexBuf, 'uint16');
    rpass.drawIndexed(ribbonIdx.length, STRAND_COUNT);
    rpass.end();

    gpu.device.queue.submit([encoder.finish()]);
  }

  return {
    reset,
    render,
    dispose() {
      target.dispose();
    },
  };
}
