export type HairPreset = 'silk' | 'curls' | 'plume';

export const STRAND_COUNT = 5120;
export const POINTS_PER_STRAND = 16;
export const SEGMENTS_PER_STRAND = POINTS_PER_STRAND - 1;
export const TOTAL_VERTICES = STRAND_COUNT * POINTS_PER_STRAND;
export const TOTAL_SEGMENTS = STRAND_COUNT * SEGMENTS_PER_STRAND;

export type Vec3 = [number, number, number];

export interface ColliderSphere {
  readonly center: readonly [number, number, number];
  readonly radius: number;
}

export const HEAD_CENTER: readonly [number, number, number] = [0, 0.36, 0];
export const HEAD_RADIUS = 0.42;

export const COLLIDERS: readonly ColliderSphere[] = [
  { center: HEAD_CENTER, radius: HEAD_RADIUS },
  { center: [0, 0.13, 0.10], radius: 0.25 },
  { center: [0, -0.15, -0.02], radius: 0.19 },
  { center: [0, -0.72, -0.02], radius: 0.52 },
];

export const FLOOR_Y = -1.16;

export interface HairStrandBuffers {
  /** vec4f per vertex: xyz = position, w = invMass (0 at root, >0 along strand) */
  positions: Float32Array;
  /** vec4f per vertex: xyz = prevPosition, w = segment rest length from i-1 -> i */
  prevPositions: Float32Array;
  /** vec4f per vertex: xyz = rest edge vector in previous parallel-transport frame, w = normalized u in [0, 1] */
  restLocal: Float32Array;
  /** 2 * vec4f per strand: [t0.xyz, 0, n0.xyz, 0] */
  rootFrames: Float32Array;
  /** vec4f per strand: x = hue/melanin jitter [-1,1], y = width scale, z = clump phase, w = outer layer factor [0,1] */
  strandMeta: Float32Array;
}

export interface MarschnerResult {
  r: Vec3;
  tt: Vec3;
  trt: Vec3;
  diffuse: Vec3;
  total: Vec3;
  thetaH: number;
  phi: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function vecDot(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vecLen(a: readonly number[]): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vecNormalize(a: readonly number[], fallback: Vec3 = [0, 1, 0]): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (len < 1e-8) return [fallback[0], fallback[1], fallback[2]];
  return [a[0] / len, a[1] / len, a[2] / len];
}

export function vecCross(a: readonly number[], b: readonly number[]): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function buildOrthonormalFrame(tangent: readonly number[]): { t: Vec3; n: Vec3; b: Vec3 } {
  const t = vecNormalize(tangent, [0, -1, 0]);
  const up: Vec3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const b = vecNormalize(vecCross(t, up), [1, 0, 0]);
  const n = vecNormalize(vecCross(b, t), [0, 0, 1]);
  return { t, n, b };
}

/**
 * Parallel-transport orthonormal frame (tOld, nOld) onto new unit tangent tNew
 * via minimal Rodrigues rotation.
 */
export function parallelTransportFrame(
  tOld: readonly number[],
  nOld: readonly number[],
  tNewRaw: readonly number[],
): { t: Vec3; n: Vec3; b: Vec3 } {
  const t0 = vecNormalize(tOld, [0, -1, 0]);
  const t1 = vecNormalize(tNewRaw, t0);
  const c = Math.max(-1, Math.min(1, vecDot(t0, t1)));
  let n: Vec3 = [nOld[0], nOld[1], nOld[2]];

  if (c < 0.999999) {
    const axis = vecCross(t0, t1);
    const s = vecLen(axis);
    if (s > 1e-6) {
      const k: Vec3 = [axis[0] / s, axis[1] / s, axis[2] / s];
      const kxn = vecCross(k, n);
      const kdn = vecDot(k, n);
      const oneMinusC = 1 - c;
      n = [
        n[0] * c + kxn[0] * s + k[0] * kdn * oneMinusC,
        n[1] * c + kxn[1] * s + k[1] * kdn * oneMinusC,
        n[2] * c + kxn[2] * s + k[2] * kdn * oneMinusC,
      ];
    } else if (c < 0) {
      // 180-degree flip: reflect n across a perpendicular axis
      n = [-n[0], -n[1], -n[2]];
    }
  }

  // Gram-Schmidt re-orthonormalize
  const proj = vecDot(n, t1);
  n = vecNormalize([n[0] - t1[0] * proj, n[1] - t1[1] * proj, n[2] - t1[2] * proj]);
  const b = vecNormalize(vecCross(t1, n));
  return { t: t1, n, b };
}

/**
 * XPBD distance constraint projection between two vertices with inverse masses w0, w1.
 * Keeps root pinned when w0 === 0.
 */
export function projectDistanceConstraint(
  p0: readonly number[],
  p1: readonly number[],
  restLen: number,
  invMass0: number,
  invMass1: number,
): [Vec3, Vec3] {
  const wSum = invMass0 + invMass1;
  if (wSum <= 1e-12) {
    return [[p0[0], p0[1], p0[2]], [p1[0], p1[1], p1[2]]];
  }
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-8) {
    return [
      [p0[0], p0[1], p0[2]],
      [p0[0], p0[1] - restLen, p0[2]],
    ];
  }
  const diff = (dist - restLen) / dist;
  const s0 = (invMass0 / wSum) * diff;
  const s1 = (invMass1 / wSum) * diff;
  return [
    [p0[0] + dx * s0, p0[1] + dy * s0, p0[2] + dz * s0],
    [p1[0] - dx * s1, p1[1] - dy * s1, p1[2] - dz * s1],
  ];
}

/**
 * Cosserat / local-frame elastic bending restoration toward rest pose expressed
 * in the previous segment's Bishop frame (frameT, frameN, frameB).
 */
export function projectBendingStep(
  prevPos: readonly number[],
  currPos: readonly number[],
  frameT: readonly number[],
  frameN: readonly number[],
  frameB: readonly number[],
  localRest: readonly number[],
  stiffness: number,
): Vec3 {
  const alpha = Math.max(0, Math.min(1, stiffness));
  const tx = prevPos[0] + frameT[0] * localRest[0] + frameN[0] * localRest[1] + frameB[0] * localRest[2];
  const ty = prevPos[1] + frameT[1] * localRest[0] + frameN[1] * localRest[1] + frameB[1] * localRest[2];
  const tz = prevPos[2] + frameT[2] * localRest[0] + frameN[2] * localRest[1] + frameB[2] * localRest[2];
  return [
    currPos[0] + (tx - currPos[0]) * alpha,
    currPos[1] + (ty - currPos[1]) * alpha,
    currPos[2] + (tz - currPos[2]) * alpha,
  ];
}

/** Push a point outside a sphere collider if penetrating. */
export function resolveSphereCollision(
  pos: readonly number[],
  center: readonly number[],
  radius: number,
): Vec3 {
  const dx = pos[0] - center[0];
  const dy = pos[1] - center[1];
  const dz = pos[2] - center[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= radius) return [pos[0], pos[1], pos[2]];
  if (dist < 1e-7) return [center[0], center[1] + radius, center[2]];
  const scale = radius / dist;
  return [center[0] + dx * scale, center[1] + dy * scale, center[2] + dz * scale];
}

/**
 * Resolve sphere collision while simultaneously preserving segment length `restLen`
 * from `prevPos` (sliding tangentially along the sphere exterior).
 */
export function resolveSegmentCollider(
  prevPos: readonly number[],
  currPos: readonly number[],
  restLen: number,
  center: readonly number[],
  radius: number,
): Vec3 {
  const dx = currPos[0] - center[0];
  const dy = currPos[1] - center[1];
  const dz = currPos[2] - center[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= radius) return [currPos[0], currPos[1], currPos[2]];

  const n = vecNormalize([dx, dy, dz], [0, 1, 0]);
  const q: Vec3 = [center[0] + n[0] * radius, center[1] + n[1] * radius, center[2] + n[2] * radius];
  const vx = q[0] - prevPos[0];
  const vy = q[1] - prevPos[1];
  const vz = q[2] - prevPos[2];
  const vn = vx * n[0] + vy * n[1] + vz * n[2];
  const push = Math.min(0, vn);
  const ox = vx - n[0] * push;
  const oy = vy - n[1] * push;
  const oz = vz - n[2] * push;
  const oLen = Math.hypot(ox, oy, oz);
  if (oLen > 1e-6) {
    const p: Vec3 = [
      prevPos[0] + (ox / oLen) * restLen,
      prevPos[1] + (oy / oLen) * restLen,
      prevPos[2] + (oz / oLen) * restLen,
    ];
    return resolveSphereCollision(p, center, radius);
  }
  return q;
}

function gaussianLobe(x: number, beta: number): number {
  const b = Math.max(0.03, beta);
  const v = b * b;
  return Math.exp((-0.5 * x * x) / v) / (Math.sqrt(2 * Math.PI) * b);
}

function schlickFresnel(cosTheta: number, ior = 1.55): number {
  const r0 = ((ior - 1) / (ior + 1)) ** 2;
  const x = Math.max(0, Math.min(1, 1 - Math.max(0, cosTheta)));
  const x2 = x * x;
  return r0 + (1 - r0) * x2 * x2 * x;
}

/**
 * Marschner (2003) / d'Eon (2011) dual-specular hair scattering model (R, TT, TRT + diffuse).
 *
 * Cuticle scales tilt toward the tip, shifting the primary reflection lobe (R) toward the root
 * (`alphaR = -cuticleShift`) and shifting transmission (TT) and internal reflection (TRT)
 * toward the tip (`alphaTT = +0.5 * cuticleShift`, `alphaTRT = +1.5 * cuticleShift`).
 */
export function evaluateMarschner(
  tangentRaw: readonly number[],
  lightRaw: readonly number[],
  viewRaw: readonly number[],
  baseColor: readonly [number, number, number],
  roughness = 0.24,
  cuticleShift = 0.085,
): MarschnerResult {
  const T = vecNormalize(tangentRaw, [0, -1, 0]);
  const L = vecNormalize(lightRaw, [0, 1, 0]);
  const V = vecNormalize(viewRaw, [0, 0, 1]);

  const sinThetaI = Math.max(-0.9999, Math.min(0.9999, vecDot(L, T)));
  const sinThetaR = Math.max(-0.9999, Math.min(0.9999, vecDot(V, T)));
  const thetaI = Math.asin(sinThetaI);
  const thetaR = Math.asin(sinThetaR);
  const thetaH = 0.5 * (thetaI + thetaR);
  const thetaD = 0.5 * (thetaR - thetaI);
  const cosThetaD = Math.max(0.08, Math.cos(thetaD));

  // Azimuthal projection onto normal plane perpendicular to T
  const lPerp: Vec3 = [L[0] - T[0] * sinThetaI, L[1] - T[1] * sinThetaI, L[2] - T[2] * sinThetaI];
  const vPerp: Vec3 = [V[0] - T[0] * sinThetaR, V[1] - T[1] * sinThetaR, V[2] - T[2] * sinThetaR];
  const perpDenom = Math.max(1e-5, vecLen(lPerp) * vecLen(vPerp));
  const cosPhi = Math.max(-1, Math.min(1, vecDot(lPerp, vPerp) / perpDenom));
  const phi = Math.acos(cosPhi);

  // Longitudinal scattering M_p (normalized Gaussians shifted by cuticle tilt)
  const betaR = Math.max(0.06, roughness);
  const betaTT = Math.max(0.05, roughness * 0.55);
  const betaTRT = Math.max(0.10, roughness * 1.9);

  const alphaR = -cuticleShift;
  const alphaTT = 0.5 * cuticleShift;
  const alphaTRT = 1.5 * cuticleShift;

  const mR = gaussianLobe(thetaH - alphaR, betaR);
  const mTT = gaussianLobe(thetaH - alphaTT, betaTT);
  const mTRT = gaussianLobe(thetaH - alphaTRT, betaTRT);

  // Fresnel & Beer-Lambert internal melanin absorption
  const cosHalfPhi = Math.sqrt(Math.max(0, 0.5 + 0.5 * cosPhi));
  const fR = schlickFresnel(cosThetaD * cosHalfPhi, 1.55);
  const fInternal = schlickFresnel(cosThetaD, 1.55);
  const transmit = Math.max(0, 1 - fInternal);

  // Azimuthal scattering N_p
  const nR = 0.25 * cosHalfPhi;
  // TT peaks sharply at backlighting (phi = PI)
  const phiBack = Math.PI - phi;
  const nTT = 0.42 * Math.exp((-0.5 * phiBack * phiBack) / (0.48 * 0.48));
  // TRT base + caustic glint peak near phi ~ 38 deg
  const phiGlint = phi - 0.66;
  const nTRT = 0.16 + 0.26 * Math.exp((-0.5 * phiGlint * phiGlint) / (0.34 * 0.34));

  // Energy-bounded Beer-Lambert absorption through hair cross-section
  const safeBase: Vec3 = [
    Math.max(0.015, Math.min(0.98, baseColor[0])),
    Math.max(0.015, Math.min(0.98, baseColor[1])),
    Math.max(0.015, Math.min(0.98, baseColor[2])),
  ];
  const pathLen = Math.min(2.6, 0.85 / cosThetaD);
  const absTT: Vec3 = [
    Math.pow(safeBase[0], pathLen),
    Math.pow(safeBase[1], pathLen),
    Math.pow(safeBase[2], pathLen),
  ];
  const absTRT: Vec3 = [
    absTT[0] * absTT[0],
    absTT[1] * absTT[1],
    absTT[2] * absTT[2],
  ];

  // Normalize by cos^2(thetaD) damped to avoid grazing blow-ups
  const norm = 1 / (cosThetaD * cosThetaD + 0.28);

  // Primary reflection R: achromatic dielectric highlight
  const rScalar = Math.min(1.8, fR * mR * nR * norm * 1.15);
  const r: Vec3 = [rScalar, rScalar, rScalar];

  // Transmission TT: forward backlit glow tinted by single absorption
  const ttScalar = Math.min(1.6, transmit * transmit * mTT * nTT * norm * 0.95);
  const tt: Vec3 = [ttScalar * absTT[0], ttScalar * absTT[1], ttScalar * absTT[2]];

  // Secondary internal reflection TRT: deeply hair-colored shifted highlight
  const trtScalar = Math.min(1.6, transmit * transmit * (0.28 + fInternal) * mTRT * nTRT * norm * 1.45);
  const trt: Vec3 = [trtScalar * absTRT[0], trtScalar * absTRT[1], trtScalar * absTRT[2]];

  // Multiple-scattering Kajiya-Kay diffuse base
  const sinTL = Math.sqrt(Math.max(0, 1 - sinThetaI * sinThetaI));
  const diffFactor = (0.14 + 0.58 * sinTL) / Math.PI;
  const diffuse: Vec3 = [
    safeBase[0] * diffFactor,
    safeBase[1] * diffFactor,
    safeBase[2] * diffFactor,
  ];

  const total: Vec3 = [
    r[0] + tt[0] + trt[0] + diffuse[0],
    r[1] + tt[1] + trt[1] + diffuse[1],
    r[2] + tt[2] + trt[2] + diffuse[2],
  ];

  return { r, tt, trt, diffuse, total, thetaH, phi };
}

function pushOutOfAllColliders(pos: Vec3, prevPos: Vec3 | null, restLen: number): Vec3 {
  let p: Vec3 = [pos[0], pos[1], pos[2]];
  // Push out from bust -> neck -> jaw -> head with generous drape margin so strands glide smoothly
  for (let c = COLLIDERS.length - 1; c >= 0; c--) {
    const col = COLLIDERS[c];
    const margin = c === 0 ? 0.012 : 0.026;
    const r = col.radius + margin;
    p = prevPos
      ? resolveSegmentCollider(prevPos, p, restLen, col.center, r)
      : resolveSphereCollision(p, col.center, r);
  }
  if (p[1] < FLOOR_Y) p[1] = FLOOR_Y;
  return p;
}

/**
 * Sample a root position on the mannequin scalp (unit normal on head sphere)
 * while leaving the front face opening cleanly visible.
 */
function sampleScalpDirection(preset: HairPreset, idx: number, rand: () => number): {
  dir: Vec3;
  layer: number;
  clumpId: number;
} {
  const goldenAngle = 2.399963229728653;

  if (preset === 'plume') {
    // Dramatic imperial crest + flowing halo crown along the sagittal arc
    const t = (idx + rand()) / STRAND_COUNT;
    const isHalo = idx % 5 === 0;
    let theta: number;
    let phi: number;
    if (!isHalo) {
      // Sweeping crest from brow ridge over crown down to nape
      const s = Math.pow(t, 0.92);
      const spread = (rand() - 0.5) * (0.42 + 0.35 * Math.sin(s * Math.PI));
      const arch = -0.28 + s * 2.05;
      const dx = Math.sin(spread) * 0.82;
      const dy = Math.cos(arch) * Math.cos(spread * 0.7);
      const dz = -Math.sin(arch) * Math.cos(spread * 0.7);
      const dir = vecNormalize([dx, dy, dz]);
      const clumpId = Math.floor(s * 64) % 64;
      return { dir, layer: 1 - Math.abs(spread) * 1.4, clumpId };
    } else {
      // Side temple sweeps framing the crest
      theta = 0.25 + rand() * 0.95;
      const side = idx % 2 === 0 ? 1 : -1;
      phi = Math.PI * 0.5 + side * (0.45 + rand() * 1.15);
      // Rotate so +Z is face front: phi = 0 is +Z, phi = PI is -Z
      const dx = Math.sin(theta) * Math.sin(phi);
      const dy = Math.cos(theta);
      const dz = -Math.sin(theta) * Math.cos(phi);
      return { dir: vecNormalize([dx, dy, dz]), layer: 0.45 + 0.5 * rand(), clumpId: Math.floor(rand() * 64) };
    }
  }

  // Full scalp cap for 'silk' and 'curls': rejection-sampled Fibonacci + jitter
  // Coordinate system: +Y up, +Z face front, -Z back of head
  for (let attempt = 0; attempt < 24; attempt++) {
    const u = (idx + attempt * 0.37 + rand() * 0.65) / STRAND_COUNT;
    const cosTheta = 1.0 - (u % 1) * 1.56; // cosTheta in [-0.56, 1.0] (top crown to nape)
    const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
    const phi = (idx * goldenAngle + attempt * 1.73 + (rand() - 0.5) * 0.14) % (Math.PI * 2);

    const x = sinTheta * Math.sin(phi);
    const y = cosTheta;
    const z = sinTheta * Math.cos(phi); // +Z = front face

    // Cut out the face opening cleanly (natural hairline across forehead + cheeks + ears)
    const hairlineY = 0.34 - 0.16 * Math.abs(x) + 0.10 * x * x;
    if (z > 0.14 && y < hairlineY) continue;
    // Also trim very low front throat
    if (y < -0.34 && z > -0.25) continue;

    const dir = vecNormalize([x, y, z]);
    const layer = Math.max(0, Math.min(1, (y + 0.45) / 1.45));
    const clumpId = Math.abs(Math.floor((Math.atan2(x, -z) + Math.PI) * 18) + Math.floor((y + 1) * 12)) % 144;
    return { dir, layer, clumpId };
  }

  // Guaranteed fallback on upper back crown
  const phi = idx * goldenAngle;
  const dir = vecNormalize([0.4 * Math.sin(phi), 0.72, -0.56 - 0.2 * Math.cos(phi)]);
  return { dir, layer: 0.85, clumpId: idx % 144 };
}

/**
 * Deterministically generate 6,144 elastic hair strands (86,016 vertices) for the given preset,
 * computing exact Cosserat parallel-transport rest-pose offsets and collider-safe initial geometry.
 */
export function generateHairStrands(preset: HairPreset): HairStrandBuffers {
  const seed = preset === 'silk' ? 0x31a5f1 : preset === 'curls' ? 0x31c0e7 : 0x31b902;
  const rand = mulberry32(seed);

  const positions = new Float32Array(TOTAL_VERTICES * 4);
  const prevPositions = new Float32Array(TOTAL_VERTICES * 4);
  const restLocal = new Float32Array(TOTAL_VERTICES * 4);
  const rootFrames = new Float32Array(STRAND_COUNT * 8);
  const strandMeta = new Float32Array(STRAND_COUNT * 4);

  // Pre-generate clump properties so nearby strands share coherent wave/curl phases
  const clumpCount = 144;
  const clumpPhase = new Float32Array(clumpCount);
  const clumpLenBias = new Float32Array(clumpCount);
  const clumpLift = new Float32Array(clumpCount);
  for (let c = 0; c < clumpCount; c++) {
    clumpPhase[c] = rand() * Math.PI * 2;
    clumpLenBias[c] = (rand() - 0.5) * 0.16;
    clumpLift[c] = (rand() - 0.5) * 0.14;
  }

  const pts: Vec3[] = Array.from({ length: POINTS_PER_STRAND }, () => [0, 0, 0]);
  const segLens = new Float32Array(POINTS_PER_STRAND);

  for (let s = 0; s < STRAND_COUNT; s++) {
    const { dir, layer, clumpId } = sampleScalpDirection(preset, s, rand);
    const scalpR = HEAD_RADIUS + 0.005;
    const root: Vec3 = [
      HEAD_CENTER[0] + dir[0] * scalpR,
      HEAD_CENTER[1] + dir[1] * scalpR,
      HEAD_CENTER[2] + dir[2] * scalpR,
    ];
    pts[0] = root;

    const cPhase = clumpPhase[clumpId] + (rand() - 0.5) * 0.45;
    const cBias = clumpLenBias[clumpId];
    const hueJitter = (rand() - 0.5) * 2.0;
    const widthScale = 0.78 + rand() * 0.48;

    strandMeta[s * 4 + 0] = hueJitter;
    strandMeta[s * 4 + 1] = widthScale;
    strandMeta[s * 4 + 2] = cPhase;
    strandMeta[s * 4 + 3] = layer;

    // Determine total strand length per preset
    let totalLen: number;
    if (preset === 'silk') {
      // Layered long cascade: shorter framing bangs on sides, lush waterfall down back
      const backWeight = Math.max(0, Math.min(1, (-dir[2] + 0.65) / 1.55));
      totalLen = 0.86 + backWeight * 0.40 + layer * 0.10 + cBias + (rand() - 0.5) * 0.08;
    } else if (preset === 'curls') {
      // Graceful flowing spiral ringlets with smooth curvature
      const backWeight = Math.max(0, Math.min(1, (-dir[2] + 0.75) / 1.65));
      totalLen = 0.90 + backWeight * 0.32 + cBias + (rand() - 0.5) * 0.10;
    } else {
      // Sweeping dramatic feathered plume with clean silhouette headroom
      const crestCenter = Math.max(0, 1 - Math.abs(dir[0]) * 1.8);
      totalLen = 0.78 + crestCenter * 0.36 + layer * 0.10 + (rand() - 0.5) * 0.08;
    }

    const baseSegLen = totalLen / SEGMENTS_PER_STRAND;
    segLens[0] = totalLen;

    // Compute initial drape guide direction tangent to scalp + preset styling
    const sideDir: Vec3 = vecNormalize([dir[0], 0, dir[2] - 0.12], [0, 0, -1]);
    const tangentAround = vecNormalize(vecCross([0, 1, 0], dir), [1, 0, 0]);
    const scalpDown = vecNormalize(vecCross(dir, tangentAround), [0, -1, 0]);
    const downDir: Vec3 = scalpDown[1] <= 0 ? scalpDown : [-scalpDown[0], -scalpDown[1], -scalpDown[2]];

    // Build initial rest-pose polyline
    let cur = root;
    // Lower spiral frequency (1.35..1.65 turns over 15 segments => ~10 segments/turn) for silky smooth curls
    const curlTurns = preset === 'curls' ? 1.35 + (s % 4) * 0.08 : 0.55;
    const curlRadius = preset === 'curls' ? 0.044 + 0.014 * (0.5 + 0.5 * Math.sin(cPhase)) : 0.0;
    const curlDir = (clumpId % 2 === 0 ? 1 : -1);

    for (let i = 1; i < POINTS_PER_STRAND; i++) {
      const u = i / SEGMENTS_PER_STRAND;
      const segLen = baseSegLen * (0.92 + 0.16 * u);
      segLens[i] = segLen;

      let stepDir: Vec3;
      if (preset === 'silk') {
        // Gentle root lift smoothly arcing outward over shoulders into a sleek draped cascade
        const lift = Math.max(0, 1 - u * 2.6) * (0.64 + clumpLift[clumpId]);
        const drape = 0.22 + u * 0.96;
        const wave = Math.sin(u * 3.4 + cPhase) * 0.07 * u;
        const sx = dir[0] * (lift + 0.22 * (1 - u * 0.6)) + downDir[0] * 0.48 * (1 - u * 0.4) + sideDir[0] * 0.18 * (1 - u * 0.5) + tangentAround[0] * wave;
        const sy = dir[1] * lift - 0.92 * drape + downDir[1] * 0.32 * (1 - u);
        const sz = dir[2] * (lift + 0.22 * (1 - u * 0.6)) + downDir[2] * 0.48 * (1 - u * 0.4) - 0.20 * (1 - u * 0.4) + tangentAround[2] * wave;
        stepDir = vecNormalize([sx, sy, sz], [0, -1, 0]);
      } else if (preset === 'curls') {
        // Smooth Hollywood helical wave around draped guide axis
        const lift = Math.max(0, 1 - u * 2.2) * 0.82;
        const axis = vecNormalize([
          dir[0] * (lift + 0.30 * (1 - u * 0.5)) + downDir[0] * 0.32,
          dir[1] * lift - 0.92 * (0.26 + u * 0.92),
          dir[2] * (lift + 0.30 * (1 - u * 0.5)) - 0.18,
        ], [0, -1, 0]);
        const axisFrame = buildOrthonormalFrame(axis);
        const angle = cPhase + curlDir * u * curlTurns * Math.PI * 2;
        const coilAmp = curlRadius * (0.28 + 0.82 * Math.sin(Math.min(1, u * 1.1) * Math.PI * 0.72));
        const dAngle = curlDir * (curlTurns * Math.PI * 2) / SEGMENTS_PER_STRAND;
        const hx = -Math.sin(angle) * dAngle * coilAmp;
        const hz = Math.cos(angle) * dAngle * coilAmp;
        const tangentVec: Vec3 = [
          axis[0] * segLen + axisFrame.n[0] * hx + axisFrame.b[0] * hz,
          axis[1] * segLen + axisFrame.n[1] * hx + axisFrame.b[1] * hz,
          axis[2] * segLen + axisFrame.n[2] * hx + axisFrame.b[2] * hz,
        ];
        stepDir = vecNormalize(tangentVec, axis);
      } else {
        // Plume: graceful sweeping crest arching gently upward and flowing backward
        const archUp = Math.max(-0.62, 0.72 - u * 1.48);
        const sweepBack = 0.70 + u * 0.74;
        const fanX = dir[0] * (0.68 + 0.30 * u) + Math.sin(cPhase + u * 2.1) * 0.09 * u;
        const sy = dir[1] * 0.45 + archUp;
        const sz = dir[2] * 0.40 - sweepBack;
        stepDir = vecNormalize([fanX, sy, sz], [0, 0.1, -1]);
      }

      const rawNext: Vec3 = [
        cur[0] + stepDir[0] * segLen,
        cur[1] + stepDir[1] * segLen,
        cur[2] + stepDir[2] * segLen,
      ];
      // Push out of all colliders while preserving exact segment length!
      const safeNext = pushOutOfAllColliders(rawNext, cur, segLen);
      // Record exact post-projection segment length so rest pose has zero initial stretch error
      const actualLen = vecLen([safeNext[0] - cur[0], safeNext[1] - cur[1], safeNext[2] - cur[2]]);
      segLens[i] = Math.max(0.02, actualLen);
      pts[i] = safeNext;
      cur = safeNext;
    }

    // Compute root Bishop frame (t0, n0, b0) aligned with first segment
    const firstEdge: Vec3 = [
      pts[1][0] - pts[0][0],
      pts[1][1] - pts[0][1],
      pts[1][2] - pts[0][2],
    ];
    let frame = buildOrthonormalFrame(firstEdge);
    rootFrames[s * 8 + 0] = frame.t[0];
    rootFrames[s * 8 + 1] = frame.t[1];
    rootFrames[s * 8 + 2] = frame.t[2];
    rootFrames[s * 8 + 3] = 0;
    rootFrames[s * 8 + 4] = frame.n[0];
    rootFrames[s * 8 + 5] = frame.n[1];
    rootFrames[s * 8 + 6] = frame.n[2];
    rootFrames[s * 8 + 7] = 0;

    // Encode each rest edge in the previous segment's parallel-transport frame
    for (let i = 0; i < POINTS_PER_STRAND; i++) {
      const vIdx = (s * POINTS_PER_STRAND + i) * 4;
      const p = pts[i];
      const u = i / SEGMENTS_PER_STRAND;

      positions[vIdx + 0] = p[0];
      positions[vIdx + 1] = p[1];
      positions[vIdx + 2] = p[2];
      // Root pinned (invMass = 0); slight mass taper toward tips improves stability
      positions[vIdx + 3] = i === 0 ? 0.0 : 1.0;

      prevPositions[vIdx + 0] = p[0];
      prevPositions[vIdx + 1] = p[1];
      prevPositions[vIdx + 2] = p[2];
      prevPositions[vIdx + 3] = segLens[i];

      if (i === 0) {
        restLocal[vIdx + 0] = 0;
        restLocal[vIdx + 1] = 0;
        restLocal[vIdx + 2] = 0;
        restLocal[vIdx + 3] = 0;
      } else {
        const edge: Vec3 = [
          pts[i][0] - pts[i - 1][0],
          pts[i][1] - pts[i - 1][1],
          pts[i][2] - pts[i - 1][2],
        ];
        restLocal[vIdx + 0] = vecDot(edge, frame.t);
        restLocal[vIdx + 1] = vecDot(edge, frame.n);
        restLocal[vIdx + 2] = vecDot(edge, frame.b);
        restLocal[vIdx + 3] = u;
        frame = parallelTransportFrame(frame.t, frame.n, edge);
      }
    }
  }

  return { positions, prevPositions, restLocal, rootFrames, strandMeta };
}
