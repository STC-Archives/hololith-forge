export type ErosionPreset = 'alpine' | 'caldera' | 'plateau';

export interface ErosionParams {
  preset: ErosionPreset;
  raining: boolean;
  flowOverlay: boolean;
  rainRate: number;
  erosionStrength: number;
  thermalRate: number;
  evaporation: number;
  substeps: number;
  brushMode: number; // 0: orbit (Shift rain), 1: rain, 2: raise, 3: carve
  brushRadius: number;
  viewMode: number; // 0: terrain, 1: runoff, 2: erosion/deposition, 3: slope/contours
  autoRotate: boolean;
}

export interface PresetConfig {
  label: string;
  subtitle: string;
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
  rainRate: number;
  erosionStrength: number;
  thermalRate: number;
  evaporation: number;
  talusAngleDeg: number;
  warmupSteps: number;
}

export const GRID_SIZE = 256;
export const WORLD_SIZE = 20.0;
export const HEIGHT_SCALE = 6.2;
export const SIM_DT = 0.08;
export const PIPE_GRAVITY = 18.0;
export const FLUX_DAMPING = 0.92;
export const CAPACITY_KC = 0.014;
export const EROSION_KS = 0.26;
export const DEPOSITION_KD = 0.34;
export const MAX_ERODE_STEP = 0.004;
export const MIN_SLOPE = 0.015;
export const MAX_SPEED = 5.5;
export const RAIN_UNIT = 0.00058;

export const PRESET_CONFIGS: Record<ErosionPreset, PresetConfig> = {
  alpine: {
    label: '冰川峰脊',
    subtitle: '高山冰川峰脊与山前冲积扇',
    eye: [14.2, 10.6, 15.8],
    target: [0, 1.8, 0],
    rainRate: 1.05,
    erosionStrength: 1.15,
    thermalRate: 0.35,
    evaporation: 0.022,
    talusAngleDeg: 39,
    warmupSteps: 96,
  },
  caldera: {
    label: '火山破口',
    subtitle: '火山口堰塞湖与溢流切谷',
    eye: [13.4, 11.4, 14.8],
    target: [0, 1.9, 0],
    rainRate: 1.15,
    erosionStrength: 1.3,
    thermalRate: 0.42,
    evaporation: 0.018,
    talusAngleDeg: 37,
    warmupSteps: 84,
  },
  plateau: {
    label: '黄土峡谷',
    subtitle: '层状台地与树枝状深切河谷',
    eye: [14.8, 10.2, 14.4],
    target: [0, 1.9, 0],
    rainRate: 0.95,
    erosionStrength: 1.45,
    thermalRate: 0.52,
    evaporation: 0.026,
    talusAngleDeg: 35,
    warmupSteps: 108,
  },
};

export function defaults(preset: ErosionPreset): ErosionParams {
  const cfg = PRESET_CONFIGS[preset];
  return {
    preset,
    raining: true,
    flowOverlay: false,
    rainRate: cfg.rainRate,
    erosionStrength: cfg.erosionStrength,
    thermalRate: cfg.thermalRate,
    evaporation: cfg.evaporation,
    substeps: 4,
    brushMode: 0,
    brushRadius: 0.075,
    viewMode: 0,
    autoRotate: true,
  };
}

export function slopeScaleForGrid(nx: number): number {
  return HEIGHT_SCALE / (WORLD_SIZE / nx);
}

export function talusThreshold(angleDeg: number, nx: number): number {
  const rad = (angleDeg * Math.PI) / 180;
  return Math.tan(rad) / slopeScaleForGrid(nx);
}

// Deterministic 2D hash & smooth value noise (matches WGSL style cleanly)
function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function fbm(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + o * 17);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

function ridged(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let weight = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = valueNoise2D(x * freq, y * freq, seed + o * 31);
    let signal = 1 - Math.abs(n * 2 - 1);
    signal = signal * signal * weight;
    weight = Math.min(1, Math.max(0.15, signal * 1.6));
    sum += signal * amp;
    norm += amp;
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum / norm;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Evaluate procedural bedrock height h in [0, 1] and initial water depth d >= 0
 * for normalized coordinates u, v in [0, 1].
 */
export function sampleInitialTerrain(preset: ErosionPreset, u: number, v: number): { height: number; water: number } {
  const x = u * 2 - 1;
  const y = v * 2 - 1;
  const r = Math.hypot(x, y);
  const edgeFade = 1 - smoothstep(0.76, 1.04, Math.max(Math.abs(x), Math.abs(y)));

  if (preset === 'alpine') {
    // Domain-warped glacial mountain massif with sharp radiating peaks & broad piedmont basin
    const wx = (fbm(u * 3.1 + 1.2, v * 3.1 + 0.7, 3, 11) - 0.5) * 0.26;
    const wy = (fbm(u * 3.1 + 5.4, v * 3.1 + 2.9, 3, 23) - 0.5) * 0.26;
    const ridgeMain = ridged((u + wx) * 3.5, (v + wy) * 3.5, 5, 101);
    const detail = fbm(u * 9.5, v * 9.5, 4, 157);

    // Three distinct pyramidal alpine peaks (use max/soft-blend so overlapping Gaussians never clip flat)
    const p1 = Math.exp(-((x + 0.28) ** 2 + (y + 0.24) ** 2) / 0.16) * 0.60;
    const p2 = Math.exp(-((x - 0.24) ** 2 + (y + 0.30) ** 2) / 0.13) * 0.49;
    const p3 = Math.exp(-((x + 0.34) ** 2 + (y - 0.24) ** 2) / 0.14) * 0.44;
    const peaks = Math.max(p1, p2, p3) + 0.22 * (p1 + p2 + p3 - Math.max(p1, p2, p3));
    const ridgeSpine = Math.exp(-((x + y + 0.34) ** 2) / 0.18) * 0.14;

    // Gentle valley tilt toward the southeast alluvial plain
    const basinTilt = clamp(0.13 - 0.09 * x - 0.08 * y, 0.02, 0.22);
    let h = basinTilt + (peaks + ridgeSpine) * (0.56 + 0.52 * ridgeMain) + detail * 0.065;
    h = 0.04 + h * (0.35 + 0.65 * edgeFade);
    return { height: clamp(h, 0.03, 0.96), water: 0 };
  }

  if (preset === 'caldera') {
    // Stratovolcano cone with central crater lake & southeast spillway breach
    const angle = Math.atan2(y, x);
    const warp = (fbm(u * 4.5, v * 4.5, 4, 211) - 0.5) * 0.11;
    const rc = r + warp;
    const rimRadius = 0.34;
    const cone = Math.exp(-(rc * rc) / 0.34) * 0.78;
    const craterCarve = Math.exp(-(rc * rc) / (rimRadius * rimRadius * 0.58)) * 0.56;
    const rimRing = Math.exp(-((rc - rimRadius) ** 2) / 0.015) * 0.24;

    // Prominent breach notch around angle ~ 0.65 rad (SE) so lake spills out and carves a gorge
    const breachDiff = Math.atan2(Math.sin(angle - 0.68), Math.cos(angle - 0.68));
    const breach = Math.exp(-(breachDiff * breachDiff) / 0.085) * smoothstep(0.14, 0.34, rc) * (1 - smoothstep(0.45, 0.78, rc));

    const radialFlutes = ridged(u * 5.2 + 2.1, v * 5.2 + 3.4, 4, 263) * 0.14 * smoothstep(0.22, 0.7, rc);
    const fine = fbm(u * 10.5, v * 10.5, 3, 293) * 0.045;

    let h = 0.07 + cone + rimRing - craterCarve - breach * 0.24 + radialFlutes + fine;
    h = 0.04 + (h - 0.04) * (0.28 + 0.72 * edgeFade);
    h = clamp(h, 0.03, 0.95);

    // Seed emerald crater lake inside the caldera bowl up to the breach sill level
    const lakeSurface = 0.52;
    const inCrater = 1 - smoothstep(rimRadius * 0.72, rimRadius * 1.04, rc);
    const water = inCrater > 0.01 ? Math.max(0, (lakeSurface - h) * inCrater * 0.85) : 0;
    return { height: h, water };
  }

  // 'plateau' — Terraced Loess Plateau & Incised Badlands Canyons
  const wx = (fbm(u * 2.8 + 4.0, v * 2.8 + 1.5, 3, 311) - 0.5) * 0.24;
  const wy = (fbm(u * 2.8 + 0.8, v * 2.8 + 6.2, 3, 337) - 0.5) * 0.24;
  const baseMesa = fbm((u + wx) * 2.9, (v + wy) * 2.9, 4, 353);

  // Sinuous tectonic main canyon cutting diagonally across the plateau
  const meander = 0.24 * Math.sin(x * 3.1 + 0.4) + 0.12 * Math.cos(x * 5.7);
  const canyonDist = Math.abs(y - meander);
  const mainCanyon = 1 - smoothstep(0.05, 0.26, canyonDist);

  // Secondary tributary fracture
  const tribDist = Math.abs(x - 0.14 * Math.sin(y * 4.2) + 0.12);
  const tribCanyon = (1 - smoothstep(0.03, 0.17, tribDist)) * smoothstep(-0.1, 0.35, y - meander);

  const rawMesa = 0.56 + (baseMesa - 0.45) * 0.52 - mainCanyon * 0.44 - tribCanyon * 0.24;
  // Quantize softly into horizontal sedimentary bench strata (terraces)
  const bands = 4.5;
  const sBand = rawMesa * bands;
  const terraced = (Math.floor(sBand) + smoothstep(0.16, 0.84, sBand - Math.floor(sBand))) / bands;
  const microRills = ridged(u * 7.8, v * 7.8, 4, 389) * 0.075;

  let h = terraced * 0.88 + rawMesa * 0.12 + microRills;
  h = 0.05 + (h - 0.05) * (0.32 + 0.68 * edgeFade);
  return { height: clamp(h, 0.03, 0.94), water: 0 };
}

export interface TerrainFieldData {
  nx: number;
  ny: number;
  height: Float32Array;
  water: Float32Array;
  minHeight: number;
  maxHeight: number;
}

export function buildTerrainFields(preset: ErosionPreset, nx = GRID_SIZE, ny = GRID_SIZE): TerrainFieldData {
  const cells = nx * ny;
  const height = new Float32Array(cells);
  const water = new Float32Array(cells);
  let minHeight = Infinity;
  let maxHeight = -Infinity;

  for (let j = 0; j < ny; j++) {
    const v = j / Math.max(1, ny - 1);
    for (let i = 0; i < nx; i++) {
      const u = i / Math.max(1, nx - 1);
      const k = j * nx + i;
      const sample = sampleInitialTerrain(preset, u, v);
      height[k] = sample.height;
      water[k] = sample.water;
      if (sample.height < minHeight) minHeight = sample.height;
      if (sample.height > maxHeight) maxHeight = sample.height;
    }
  }
  return { nx, ny, height, water, minHeight, maxHeight };
}

/** Central-difference terrain gradient & sin(alpha) matching GPU compute shader. */
export function sampleSlope(
  height: Float32Array,
  nx: number,
  ny: number,
  x: number,
  y: number,
  slopeScale: number,
): { dhdx: number; dhdy: number; sinAlpha: number } {
  const xm = Math.max(0, x - 1);
  const xp = Math.min(nx - 1, x + 1);
  const ym = Math.max(0, y - 1);
  const yp = Math.min(ny - 1, y + 1);
  const dhdx = (height[y * nx + xp] - height[y * nx + xm]) * 0.5 * slopeScale;
  const dhdy = (height[yp * nx + x] - height[ym * nx + x]) * 0.5 * slopeScale;
  const g2 = dhdx * dhdx + dhdy * dhdy;
  const sinAlpha = clamp(Math.sqrt(g2 / (1 + g2)), MIN_SLOPE, 1.0);
  return { dhdx, dhdy, sinAlpha };
}

export interface CpuErosionState {
  nx: number;
  ny: number;
  height: Float32Array;
  water: Float32Array;
  sediment: Float32Array;
  flow: Float32Array;
  flux: Float32Array;   // 4 floats per cell: L, R, T, B
  tflux: Float32Array;  // 4 floats per cell: L, R, T, B
}

export interface CpuStepOptions {
  dt?: number;
  rainRate?: number;
  erosionStrength?: number;
  thermalRate?: number;
  evaporation?: number;
  talusAngleDeg?: number;
  openBoundary?: boolean;
}

export function createCpuErosionState(preset: ErosionPreset, nx: number, ny: number): CpuErosionState {
  const data = buildTerrainFields(preset, nx, ny);
  const cells = nx * ny;
  return {
    nx,
    ny,
    height: data.height,
    water: data.water,
    sediment: new Float32Array(cells),
    flow: new Float32Array(cells),
    flux: new Float32Array(cells * 4),
    tflux: new Float32Array(cells * 4),
  };
}

/**
 * Exact CPU reference matching the 2-kernel GPU hydraulic + thermal erosion solver.
 * Used for deterministic unit tests and GPU/CPU numerical parity checks.
 */
export function cpuErosionStep(state: CpuErosionState, opts: CpuStepOptions = {}): CpuErosionState {
  const { nx, ny, height, water, sediment, flow, flux } = state;
  const dt = opts.dt ?? SIM_DT;
  const rainRate = opts.rainRate ?? 0;
  const erosionStrength = opts.erosionStrength ?? 1.0;
  const thermalRate = opts.thermalRate ?? 0.35;
  const evaporation = opts.evaporation ?? 0.02;
  const openBoundary = opts.openBoundary ?? false;
  const slopeScale = slopeScaleForGrid(nx);
  const talus = talusThreshold(opts.talusAngleDeg ?? 38, nx);

  const cells = nx * ny;
  const nextFlux = new Float32Array(cells * 4);
  const nextTflux = new Float32Array(cells * 4);

  // Stage 1: Compute pipe water outflow fluxes and thermal talus outflow fluxes
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const k = y * nx + x;
      const o = k * 4;
      const h = height[k];
      const d = water[k];
      const H = h + d;

      const hasL = x > 0;
      const hasR = x + 1 < nx;
      const hasT = y > 0;
      const hasB = y + 1 < ny;

      const kL = hasL ? k - 1 : k;
      const kR = hasR ? k + 1 : k;
      const kT = hasT ? k - nx : k;
      const kB = hasB ? k + nx : k;

      let fL = hasL ? Math.max(0, flux[o + 0] * FLUX_DAMPING + dt * PIPE_GRAVITY * (H - (height[kL] + water[kL]))) : 0;
      let fR = hasR ? Math.max(0, flux[o + 1] * FLUX_DAMPING + dt * PIPE_GRAVITY * (H - (height[kR] + water[kR]))) : 0;
      let fT = hasT ? Math.max(0, flux[o + 2] * FLUX_DAMPING + dt * PIPE_GRAVITY * (H - (height[kT] + water[kT]))) : 0;
      let fB = hasB ? Math.max(0, flux[o + 3] * FLUX_DAMPING + dt * PIPE_GRAVITY * (H - (height[kB] + water[kB]))) : 0;

      const sumF = fL + fR + fT + fB;
      if (sumF > 1e-8) {
        const scale = Math.min(0.99, d / (sumF * dt));
        fL *= scale;
        fR *= scale;
        fT *= scale;
        fB *= scale;
      }
      nextFlux[o + 0] = fL;
      nextFlux[o + 1] = fR;
      nextFlux[o + 2] = fT;
      nextFlux[o + 3] = fB;

      // Thermal talus slippage
      let tL = 0, tR = 0, tT = 0, tB = 0;
      if (thermalRate > 0) {
        const eL = hasL ? Math.max(0, h - height[kL] - talus) : 0;
        const eR = hasR ? Math.max(0, h - height[kR] - talus) : 0;
        const eT = hasT ? Math.max(0, h - height[kT] - talus) : 0;
        const eB = hasB ? Math.max(0, h - height[kB] - talus) : 0;
        const sumE = eL + eR + eT + eB;
        const maxE = Math.max(eL, eR, eT, eB);
        if (sumE > 1e-7 && maxE > 0) {
          const transfer = Math.min(0.45 * maxE, 0.5 * thermalRate * dt * maxE);
          const inv = transfer / sumE;
          tL = eL * inv;
          tR = eR * inv;
          tT = eT * inv;
          tB = eB * inv;
        }
      }
      nextTflux[o + 0] = tL;
      nextTflux[o + 1] = tR;
      nextTflux[o + 2] = tT;
      nextTflux[o + 3] = tB;
    }
  }

  // Stage 2: Update water, conservative upwind sediment transport, thermal bedrock, erosion/deposition, evaporation & rain
  const nextHeight = new Float32Array(cells);
  const nextWater = new Float32Array(cells);
  const nextSediment = new Float32Array(cells);
  const nextFlow = new Float32Array(cells);

  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const k = y * nx + x;
      const o = k * 4;
      const h = height[k];
      const d = water[k];
      const s = sediment[k];

      const hasL = x > 0;
      const hasR = x + 1 < nx;
      const hasT = y > 0;
      const hasB = y + 1 < ny;

      const kL = hasL ? k - 1 : k;
      const kR = hasR ? k + 1 : k;
      const kT = hasT ? k - nx : k;
      const kB = hasB ? k + nx : k;

      const fLOut = nextFlux[o + 0];
      const fROut = nextFlux[o + 1];
      const fTOut = nextFlux[o + 2];
      const fBOut = nextFlux[o + 3];
      const fOut = fLOut + fROut + fTOut + fBOut;

      const fLIn = hasL ? nextFlux[kL * 4 + 1] : 0;
      const fRIn = hasR ? nextFlux[kR * 4 + 0] : 0;
      const fTIn = hasT ? nextFlux[kT * 4 + 3] : 0;
      const fBIn = hasB ? nextFlux[kB * 4 + 2] : 0;
      const fIn = fLIn + fRIn + fTIn + fBIn;

      const d1 = Math.max(0, d + dt * (fIn - fOut));

      // Conservative upwind sediment flux carried by pipe water
      const sOut = d > 1e-6 ? s * ((fOut * dt) / d) : 0;
      const sInL = hasL && water[kL] > 1e-6 ? sediment[kL] * ((fLIn * dt) / water[kL]) : 0;
      const sInR = hasR && water[kR] > 1e-6 ? sediment[kR] * ((fRIn * dt) / water[kR]) : 0;
      const sInT = hasT && water[kT] > 1e-6 ? sediment[kT] * ((fTIn * dt) / water[kT]) : 0;
      const sInB = hasB && water[kB] > 1e-6 ? sediment[kB] * ((fBIn * dt) / water[kB]) : 0;
      const s1 = Math.max(0, s + (sInL + sInR + sInT + sInB) - sOut);

      // Thermal talus mass transfer
      const tOut = nextTflux[o + 0] + nextTflux[o + 1] + nextTflux[o + 2] + nextTflux[o + 3];
      const tIn = (hasL ? nextTflux[kL * 4 + 1] : 0)
        + (hasR ? nextTflux[kR * 4 + 0] : 0)
        + (hasT ? nextTflux[kT * 4 + 3] : 0)
        + (hasB ? nextTflux[kB * 4 + 2] : 0);
      const h1 = h + (tIn - tOut);

      // Velocity from symmetric pipe flux average
      const wx = 0.5 * ((fLIn - fLOut) + (fROut - fRIn));
      const wy = 0.5 * ((fTIn - fTOut) + (fBOut - fBIn));
      const dAvg = 0.5 * (d + d1);
      let vx = 0;
      let vy = 0;
      if (dAvg > 1e-5) {
        vx = clamp(wx / dAvg, -MAX_SPEED, MAX_SPEED);
        vy = clamp(wy / dAvg, -MAX_SPEED, MAX_SPEED);
      }
      const speed = Math.hypot(vx, vy);

      // Stream-power transport capacity & erosion/deposition
      const { sinAlpha } = sampleSlope(height, nx, ny, x, y, slopeScale);
      const depthFactor = smoothstep(0, 0.008, d1) * (0.2 + 0.8 * Math.exp(-d1 * 4.5));
      const capacity = CAPACITY_KC * erosionStrength * sinAlpha * speed * depthFactor;

      let h2 = h1;
      let s2 = s1;
      if (capacity > s1) {
        const erode = Math.min(EROSION_KS * dt * (capacity - s1), MAX_ERODE_STEP, Math.max(0, h1 - 0.005));
        h2 = h1 - erode;
        s2 = s1 + erode;
      } else {
        const deposit = Math.min(DEPOSITION_KD * dt * (s1 - capacity), s1);
        h2 = h1 + deposit;
        s2 = s1 - deposit;
      }

      // Evaporation & dry-out sediment settling
      let d2 = d1 * Math.max(0, 1 - evaporation * dt);
      if (evaporation > 0 && d2 < 1e-6) {
        h2 += s2;
        s2 = 0;
        d2 = 0;
      }

      // Rainfall
      let d3 = d2 + rainRate * RAIN_UNIT * dt;

      // Optional open domain border drainage
      if (openBoundary && (x === 0 || x === nx - 1 || y === 0 || y === ny - 1)) {
        d3 *= 0.25;
        s2 *= 0.25;
      }

      const instantFlow = clamp(speed * Math.sqrt(d1 * 22.0), 0, 4.0);
      nextHeight[k] = h2;
      nextWater[k] = d3;
      nextSediment[k] = s2;
      nextFlow[k] = flow[k] * 0.86 + instantFlow * 0.14;
    }
  }

  return {
    nx,
    ny,
    height: nextHeight,
    water: nextWater,
    sediment: nextSediment,
    flow: nextFlow,
    flux: nextFlux,
    tflux: nextTflux,
  };
}

/**
 * Ray-march a world-space ray against the CPU heightfield to obtain UV coordinates in [0, 1]^2.
 */
export function raycastHeightfield(
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  height: Float32Array,
  nx: number,
  ny: number,
): { u: number; v: number; x: number; y: number; z: number } | null {
  const half = WORLD_SIZE * 0.5;
  // Intersect ray with terrain AABB [-half, half] x [0, HEIGHT_SCALE * 1.1] x [-half, half]
  let tMin = 0.05;
  let tMax = 120.0;
  const bounds: [number, number, number, number][] = [
    [origin[0], dir[0], -half, half],
    [origin[1], dir[1], -0.2, HEIGHT_SCALE * 1.15],
    [origin[2], dir[2], -half, half],
  ];
  for (const [o, d, lo, hi] of bounds) {
    if (Math.abs(d) < 1e-7) {
      if (o < lo || o > hi) return null;
    } else {
      let t0 = (lo - o) / d;
      let t1 = (hi - o) / d;
      if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
      tMin = Math.max(tMin, t0);
      tMax = Math.min(tMax, t1);
      if (tMin > tMax) return null;
    }
  }

  const sampleWorldY = (wx: number, wz: number) => {
    const u = clamp((wx + half) / WORLD_SIZE, 0, 1);
    const v = clamp((wz + half) / WORLD_SIZE, 0, 1);
    const fx = u * (nx - 1);
    const fy = v * (ny - 1);
    const x0 = Math.min(nx - 2, Math.floor(fx));
    const y0 = Math.min(ny - 2, Math.floor(fy));
    const tx = fx - x0;
    const ty = fy - y0;
    const k = y0 * nx + x0;
    const h0 = height[k] * (1 - tx) + height[k + 1] * tx;
    const h1 = height[k + nx] * (1 - tx) + height[k + nx + 1] * tx;
    return (h0 * (1 - ty) + h1 * ty) * HEIGHT_SCALE;
  };

  const steps = 64;
  const dt = (tMax - tMin) / steps;
  let prevT = tMin;
  let prevDiff = (origin[1] + dir[1] * prevT) - sampleWorldY(origin[0] + dir[0] * prevT, origin[2] + dir[2] * prevT);

  for (let s = 1; s <= steps; s++) {
    const t = tMin + dt * s;
    const px = origin[0] + dir[0] * t;
    const py = origin[1] + dir[1] * t;
    const pz = origin[2] + dir[2] * t;
    const diff = py - sampleWorldY(px, pz);
    if (diff <= 0 && prevDiff >= 0) {
      let lo = prevT;
      let hi = t;
      for (let b = 0; b < 6; b++) {
        const mid = 0.5 * (lo + hi);
        const mx = origin[0] + dir[0] * mid;
        const my = origin[1] + dir[1] * mid;
        const mz = origin[2] + dir[2] * mid;
        if (my - sampleWorldY(mx, mz) <= 0) hi = mid;
        else lo = mid;
      }
      const hitT = 0.5 * (lo + hi);
      const hx = origin[0] + dir[0] * hitT;
      const hy = origin[1] + dir[1] * hitT;
      const hz = origin[2] + dir[2] * hitT;
      const u = clamp((hx + half) / WORLD_SIZE, 0, 1);
      const v = clamp((hz + half) / WORLD_SIZE, 0, 1);
      return { u, v, x: hx, y: hy, z: hz };
    }
    prevT = t;
    prevDiff = diff;
  }
  return null;
}
