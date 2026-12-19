export type MpmPreset = 'snow' | 'sand' | 'jelly';

export const GRID_X = 48;
export const GRID_Y = 32;
export const GRID_Z = 32;
export const GRID_CELLS = GRID_X * GRID_Y * GRID_Z;
export const GRID_DX = 1 / 32;
export const GRID_INV_DX = 32;
export const WORLD_X = GRID_X * GRID_DX; // 1.5
export const WORLD_Y = GRID_Y * GRID_DX; // 1.0
export const WORLD_Z = GRID_Z * GRID_DX; // 1.0
export const PARTICLE_COUNT = 16384;
export const FIXED_SCALE = 16384;

/** Quadratic B-spline weights for fractional offset fx in [0.5, 1.5] relative to base node. */
export function bsplineWeights(fx: number): [number, number, number] {
  const w0 = 0.5 * (1.5 - fx) * (1.5 - fx);
  const w1 = 0.75 - (fx - 1.0) * (fx - 1.0);
  const w2 = 0.5 * (fx - 0.5) * (fx - 0.5);
  return [w0, w1, w2];
}

export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

export function mat3Mul(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9) as Mat3;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3 + 0] * b[0 * 3 + c] +
        a[r * 3 + 1] * b[1 * 3 + c] +
        a[r * 3 + 2] * b[2 * 3 + c];
    }
  }
  return out;
}

export function mat3Transpose(a: Mat3): Mat3 {
  return [
    a[0], a[3], a[6],
    a[1], a[4], a[7],
    a[2], a[5], a[8],
  ];
}

export function mat3Det(a: Mat3): number {
  return (
    a[0] * (a[4] * a[8] - a[5] * a[7]) -
    a[1] * (a[3] * a[8] - a[5] * a[6]) +
    a[2] * (a[3] * a[7] - a[4] * a[6])
  );
}

/** Symmetric 3x3 Jacobi rotation + polar/SVD decomposition matching the WGSL kernel. */
export function svd3x3(F: Mat3): { U: Mat3; sigma: [number, number, number]; V: Mat3 } {
  const S = mat3Mul(mat3Transpose(F), F);
  let V: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const a: Mat3 = [...S];

  const jacobi = (p: number, q: number) => {
    const apq = a[p * 3 + q];
    if (Math.abs(apq) < 1e-10) return;
    const app = a[p * 3 + p];
    const aqq = a[q * 3 + q];
    const tau = (aqq - app) / (2 * apq);
    const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    for (let k = 0; k < 3; k++) {
      if (k === p || k === q) continue;
      const akp = a[k * 3 + p];
      const akq = a[k * 3 + q];
      a[k * 3 + p] = a[p * 3 + k] = c * akp - s * akq;
      a[k * 3 + q] = a[q * 3 + k] = s * akp + c * akq;
    }
    a[p * 3 + p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    a[q * 3 + q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    a[p * 3 + q] = a[q * 3 + p] = 0;

    for (let k = 0; k < 3; k++) {
      const vkp = V[k * 3 + p];
      const vkq = V[k * 3 + q];
      V[k * 3 + p] = c * vkp - s * vkq;
      V[k * 3 + q] = s * vkp + c * vkq;
    }
  };

  for (let sweep = 0; sweep < 5; sweep++) {
    jacobi(0, 1);
    jacobi(0, 2);
    jacobi(1, 2);
  }

  const sigma: [number, number, number] = [
    Math.sqrt(Math.max(1e-6, a[0])),
    Math.sqrt(Math.max(1e-6, a[4])),
    Math.sqrt(Math.max(1e-6, a[8])),
  ];

  const FV = mat3Mul(F, V);
  const U: Mat3 = [
    FV[0] / sigma[0], FV[1] / sigma[1], FV[2] / sigma[2],
    FV[3] / sigma[0], FV[4] / sigma[1], FV[5] / sigma[2],
    FV[6] / sigma[0], FV[7] / sigma[1], FV[8] / sigma[2],
  ];

  // Ensure proper rotation (det(U) >= 0) by flipping smallest singular mode if inverted.
  if (mat3Det(U) < 0) {
    let minIdx = 0;
    if (sigma[1] < sigma[minIdx]) minIdx = 1;
    if (sigma[2] < sigma[minIdx]) minIdx = 2;
    sigma[minIdx] = -sigma[minIdx];
    for (let r = 0; r < 3; r++) U[r * 3 + minIdx] = -U[r * 3 + minIdx];
  }
  return { U, sigma, V };
}

/** Stomakhin (2013) snow plasticity clamp on singular values. */
export function clampSnowSingularValues(
  sigma: readonly [number, number, number],
  thetaC = 0.025,
  thetaS = 0.0075,
): { clamped: [number, number, number]; jpRatio: number } {
  const minS = 1 - thetaC;
  const maxS = 1 + thetaS;
  const clamped: [number, number, number] = [
    Math.min(maxS, Math.max(minS, sigma[0])),
    Math.min(maxS, Math.max(minS, sigma[1])),
    Math.min(maxS, Math.max(minS, sigma[2])),
  ];
  let jpRatio = 1;
  for (let i = 0; i < 3; i++) jpRatio *= sigma[i] / clamped[i];
  return { clamped, jpRatio };
}

/** Drucker-Prager dry sand yield-cone projection in logarithmic strain space. */
export function projectSandSingularValues(
  sigma: readonly [number, number, number],
  frictionDeg = 32,
): { projected: [number, number, number]; yielded: boolean } {
  const phi = (frictionDeg * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const alpha = Math.sqrt(2 / 3) * ((2 * sinPhi) / (3 - sinPhi));

  const eps = [
    Math.log(Math.max(0.05, Math.abs(sigma[0]))),
    Math.log(Math.max(0.05, Math.abs(sigma[1]))),
    Math.log(Math.max(0.05, Math.abs(sigma[2]))),
  ];
  const tr = eps[0] + eps[1] + eps[2];
  if (tr >= 0) {
    // Under tension: dry sand separates with zero cohesion.
    return { projected: [1, 1, 1], yielded: true };
  }
  const mean = tr / 3;
  const dev = [eps[0] - mean, eps[1] - mean, eps[2] - mean];
  const devNorm = Math.hypot(dev[0], dev[1], dev[2]);
  const f = devNorm + alpha * tr;
  if (f <= 0 || devNorm < 1e-8) {
    return { projected: [Math.abs(sigma[0]), Math.abs(sigma[1]), Math.abs(sigma[2])], yielded: false };
  }
  const scale = (devNorm - f) / devNorm;
  const newEps = [
    mean + dev[0] * scale,
    mean + dev[1] * scale,
    mean + dev[2] * scale,
  ];
  return {
    projected: [Math.exp(newEps[0]), Math.exp(newEps[1]), Math.exp(newEps[2])],
    yielded: true,
  };
}

/** Compute deterministic initial particle positions & velocities for each preset. */
export function generateMpmParticles(preset: MpmPreset): { posJp: Float32Array; velAux: Float32Array } {
  const posJp = new Float32Array(PARTICLE_COUNT * 4);
  const velAux = new Float32Array(PARTICLE_COUNT * 4);
  let seed = preset === 'snow' ? 1337 : preset === 'sand' ? 4242 : 7777;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    let x = 0.75, y = 0.5, z = 0.5;
    let vx = 0, vy = 0, vz = 0;
    if (preset === 'snow') {
      // One sculpted snow mound + two larger snowballs colliding obliquely above it
      const bank = i < PARTICLE_COUNT * 0.24;
      if (bank) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 0.34;
        x = 0.75 + Math.cos(a) * r * 1.15;
        y = 0.09 + (1 - r / 0.36) * 0.20 + rand() * 0.06;
        z = 0.5 + Math.sin(a) * r * 0.9;
      } else {
        const left = i % 2 === 0;
        const u = rand(), v = rand(), w = rand();
        const r = Math.cbrt(u) * 0.22;
        const theta = Math.acos(2 * v - 1);
        const phi = w * Math.PI * 2;
        x = (left ? 0.44 : 1.06) + r * Math.sin(theta) * Math.cos(phi);
        y = (left ? 0.52 : 0.62) + r * Math.cos(theta);
        z = (left ? 0.47 : 0.53) + r * Math.sin(theta) * Math.sin(phi);
        vx = left ? 0.95 : -0.95;
        vy = left ? 0.12 : -0.10;
      }
    } else if (preset === 'sand') {
      // Elevated granular sand column pouring into a natural conical repose pile
      const r = Math.sqrt(rand()) * 0.16;
      const phi = rand() * Math.PI * 2;
      x = 0.75 + r * Math.cos(phi);
      y = 0.24 + rand() * 0.64;
      z = 0.5 + r * Math.sin(phi);
      vx = (rand() - 0.5) * 0.08;
      vz = (rand() - 0.5) * 0.08;
    } else {
      // Three bouncy elastic jelly cubes stacked with offsets
      const idx = i % 3;
      const size = 0.24;
      const ox = idx === 0 ? 0.50 : idx === 1 ? 0.75 : 1.00;
      const oy = idx === 0 ? 0.42 : idx === 1 ? 0.74 : 0.50;
      const oz = idx === 0 ? 0.48 : idx === 1 ? 0.52 : 0.49;
      x = ox + (rand() - 0.5) * size;
      y = oy + (rand() - 0.5) * size;
      z = oz + (rand() - 0.5) * size;
      vx = idx === 0 ? 0.55 : idx === 2 ? -0.55 : 0;
    }

    posJp[i * 4 + 0] = x;
    posJp[i * 4 + 1] = y;
    posJp[i * 4 + 2] = z;
    posJp[i * 4 + 3] = 1.0; // Jp (plastic volume ratio)

    velAux[i * 4 + 0] = vx;
    velAux[i * 4 + 1] = vy;
    velAux[i * 4 + 2] = vz;
    velAux[i * 4 + 3] = 0.0; // strain energy / shear metric
  }

  return { posJp, velAux };
}
