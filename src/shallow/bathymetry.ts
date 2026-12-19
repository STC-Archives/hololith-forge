export type ShallowPreset = 'archipelago' | 'harbor' | 'atoll';

export interface ShallowParams {
  preset: ShallowPreset;
  wavemaker: boolean;
  contours: boolean;
  frequency: number;
  amplitude: number;
  gravity: number;
  damping: number;
  depthScale: number;
  brushRadius: number;
  view: number;
  resolution: number;
}

const presetConfig: Record<ShallowPreset, Pick<ShallowParams, 'wavemaker' | 'frequency' | 'amplitude' | 'depthScale' | 'damping'>> = {
  archipelago: { wavemaker: true, frequency: 6.8, amplitude: 0.14, depthScale: 1.0, damping: 0.06 },
  harbor: { wavemaker: true, frequency: 8.2, amplitude: 0.16, depthScale: 0.95, damping: 0.05 },
  atoll: { wavemaker: false, frequency: 6.0, amplitude: 0.15, depthScale: 1.05, damping: 0.04 },
};

export function defaults(preset: ShallowPreset): ShallowParams {
  return {
    preset,
    ...presetConfig[preset],
    contours: false,
    gravity: 1.0,
    brushRadius: 0.032,
    view: 0,
    resolution: 384,
  };
}

/** Match canvas aspect ratio with an 8-aligned grid for clean workgroup dispatch. */
export function gridSize(width: number, height: number, longEdge: number): [number, number] {
  const aspect = Math.max(0.45, Math.min(2.4, width / Math.max(1, height)));
  const align = (v: number) => Math.max(64, Math.round(v / 8) * 8);
  return aspect >= 1
    ? [align(longEdge), align(longEdge / aspect)]
    : [align(longEdge * aspect), align(longEdge)];
}

/** Shallow-water gravity wave phase speed c = sqrt(g * H). */
export function waveSpeed(gravity: number, depth: number): number {
  return Math.sqrt(Math.max(0, gravity * depth));
}

/** Stable explicit CFL step for staggered 2D SWE: dt <= dx / (sqrt(2) * c_max). */
export function stableTimeStep(dx: number, gravity: number, maxDepth: number, safety = 0.42): number {
  const c = waveSpeed(gravity, maxDepth);
  return c > 1e-6 ? (safety * dx) / (Math.SQRT2 * c) : 0.01;
}

/**
 * Evaluate analytical bathymetry b(u, v) in normalized coordinates:
 * u in [0, 1] left-to-right, v in [0, 1] top-to-bottom.
 * Values < 0 are submerged seabed (depth H0 = -b); values >= 0 are dry islands/breakwaters.
 */
export function sampleBathymetry(
  preset: ShallowPreset,
  u: number,
  v: number,
  aspect: number,
  depthScale = 1.0,
): number {
  // Convert to aspect-corrected centered coordinates: x in [-0.5*aspect, 0.5*aspect], y in [-0.5, 0.5]
  const x = (u - 0.5) * aspect;
  const y = v - 0.5;
  const d2 = (cx: number, cy: number) => (x - cx) * (x - cx) + (y - cy) * (y - cy);

  if (preset === 'archipelago') {
    // Deep ocean basin (-1.0) with a central circular submerged shoal (optical lens for wave refraction!)
    // and two steep volcanic islands flanking it.
    let b = -1.0 * depthScale;
    // Submerged refracting shoal (peaking at -0.11 so waves slow down ~3x and focus behind it!)
    const shoal = Math.exp(-d2(-0.04, 0.0) / 0.048);
    b += shoal * 0.89 * depthScale;
    // Northern volcanic island with sandy apron
    const islA = Math.exp(-d2(0.18, -0.22) / 0.0155) * 1.48;
    // Southern volcanic island + twin peak
    const islB = Math.exp(-d2(0.24, 0.21) / 0.013) * 1.42 + Math.exp(-d2(0.32, 0.14) / 0.0065) * 0.92;
    // Smaller eastern skerry
    const islC = Math.exp(-d2(-0.26, 0.24) / 0.006) * 1.24;
    // Organic coastal undulation
    const ripple = 0.03 * Math.sin(x * 16 + y * 11) * Math.cos(x * 9 - y * 15);
    return Math.min(0.65, b + (islA + islB + islC) * depthScale + ripple * (islA + islB > 0.25 ? 1 : 0.2));
  }

  if (preset === 'harbor') {
    // Gently sloping coastal shelf: deeper on left (-1.0), shallower inside harbor bay (-0.42)
    const shelf = -0.98 + 0.54 * (1 / (1 + Math.exp(-(x - 0.02) * 8)));
    let b = shelf * depthScale;
    // Curved breakwater wall near x = -0.06 with two clean diffraction slits at y = ±0.135
    const wallX = -0.06 + 0.08 * y * y;
    const distWall = Math.abs(x - wallX);
    const slit1 = Math.abs(y + 0.135) < 0.042;
    const slit2 = Math.abs(y - 0.135) < 0.042;
    const inWallSpan = Math.abs(y) < 0.44;
    if (inWallSpan && !slit1 && !slit2) {
      const ridge = Math.max(0, 1 - distWall / 0.032);
      if (ridge > 0) {
        b = Math.max(b, -0.15 + ridge * 0.52);
      }
    }
    // Rounded pier heads framing the two slits
    const heads: readonly [number, number][] = [
      [-0.06, -0.185], [-0.06, -0.085],
      [-0.06, 0.085], [-0.06, 0.185],
    ];
    for (const [hx, hy] of heads) {
      const h = Math.exp(-d2(hx, hy) / 0.00055) * 0.58;
      if (h > 0.18) b = Math.max(b, -0.12 + h);
    }
    // Inner harbor rocky islet to show secondary scattering of interference fringes
    const islet = Math.exp(-d2(0.32, 0.02) / 0.0068) * 1.25 * depthScale;
    return Math.min(0.6, b + islet);
  }

  // 'atoll': Circular coral atoll with shallow turquoise reef ring, narrow channel, central lagoon
  const r = Math.hypot(x, y);
  const angle = Math.atan2(y, x);
  const ringR = 0.255 + 0.018 * Math.sin(angle * 3 + 0.5) + 0.01 * Math.cos(angle * 5);
  const distRing = r - ringR;
  // Deep outer ocean (-1.0), medium central lagoon (-0.52), shallow coral reef ring
  const inLagoon = 1 / (1 + Math.exp((r - ringR) * 28));
  let b = (-1.0 + 0.48 * inLagoon) * depthScale;
  // Channel opening on the left (angle near PI or -PI) so waves enter the lagoon
  const channelGap = Math.exp(-Math.pow(Math.sin(angle * 0.5 - Math.PI * 0.5), 2) / 0.022);
  const ringProfile = Math.exp(-(distRing * distRing) / 0.0032);
  // Coral islands rising along three arcs of the atoll ring
  const arcMask = (1 - channelGap) * (0.62 + 0.55 * Math.max(0, Math.sin(angle * 3 - 0.8)));
  b += ringProfile * (0.86 + 0.52 * arcMask) * depthScale * (1 - 0.78 * channelGap);
  // Central coral pinnacle inside lagoon
  const pinnacle = Math.exp(-d2(0.02, -0.01) / 0.0028) * 0.72 * depthScale;
  return Math.min(0.62, b + pinnacle);
}

/** Build the static bathymetry grid for upload to GPU. */
export function buildBathymetryField(
  preset: ShallowPreset,
  nx: number,
  ny: number,
  depthScale = 1.0,
): Float32Array {
  const aspect = nx / ny;
  const bed = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const v = (j + 0.5) / ny;
    for (let i = 0; i < nx; i++) {
      const u = (i + 0.5) / nx;
      bed[j * nx + i] = sampleBathymetry(preset, u, v, aspect, depthScale);
    }
  }
  return bed;
}

/**
 * Exact CPU reference step of the staggered 2D SWE (used by tests to verify
 * GPU mass conservation, wave propagation speed, and dry-island zero-flux boundary).
 */
export function cpuShallowStep(
  nx: number, ny: number,
  bed: Float32Array,
  eta: Float32Array,
  u: Float32Array,
  v: Float32Array,
  dt: number, dx: number, gravity: number, damping: number,
) {
  const nextU = new Float32Array(nx * ny);
  const nextV = new Float32Array(nx * ny);
  const nextEta = new Float32Array(nx * ny);
  const damp = Math.max(0, 1 - damping * dt);
  const gdt = (gravity * dt) / dx;
  const hdt = dt / dx;

  // 1. Velocity update on staggered right (u) & bottom (v) faces
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (i + 1 < nx) {
        const kr = k + 1;
        if (bed[k] < -1e-4 && bed[kr] < -1e-4) {
          nextU[k] = u[k] * damp - gdt * (eta[kr] - eta[k]);
        }
      }
      if (j + 1 < ny) {
        const kd = k + nx;
        if (bed[k] < -1e-4 && bed[kd] < -1e-4) {
          nextV[k] = v[k] * damp - gdt * (eta[kd] - eta[k]);
        }
      }
    }
  }

  // 2. Conservative flux divergence height update
  const faceDepth = (a: number, b: number) =>
    Math.max(0, 0.5 * (eta[a] + eta[b]) - Math.max(bed[a], bed[b]));

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (bed[k] >= -1e-4) {
        nextEta[k] = 0;
        continue;
      }
      const fxR = i + 1 < nx ? faceDepth(k, k + 1) * nextU[k] : 0;
      const fxL = i > 0 ? faceDepth(k - 1, k) * nextU[k - 1] : 0;
      const fyD = j + 1 < ny ? faceDepth(k, k + nx) * nextV[k] : 0;
      const fyU = j > 0 ? faceDepth(k - nx, k) * nextV[k - nx] : 0;
      nextEta[k] = eta[k] - hdt * (fxR - fxL + fyD - fyU);
    }
  }
  return { eta: nextEta, u: nextU, v: nextV };
}
