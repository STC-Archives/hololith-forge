import { createCompute, type ComputeContext, type GPUContext } from '../gpu/device';
import { sceneTarget } from '../gpu/target';
import {
  buildTerrainFields,
  CAPACITY_KC,
  DEPOSITION_KD,
  EROSION_KS,
  FLUX_DAMPING,
  GRID_SIZE,
  HEIGHT_SCALE,
  MAX_ERODE_STEP,
  MAX_SPEED,
  MIN_SLOPE,
  PIPE_GRAVITY,
  PRESET_CONFIGS,
  RAIN_UNIT,
  SIM_DT,
  slopeScaleForGrid,
  talusThreshold,
  WORLD_SIZE,
  type ErosionParams,
  type ErosionPreset,
} from './terrain';

const SIM_UNIFORM_HEADER = /* wgsl */ `
struct SimUniform {
  size: vec2u,
  dt: f32,
  slopeScale: f32,
  rainRate: f32,
  erosionStrength: f32,
  thermalRate: f32,
  evaporation: f32,
  talus: f32,
  openBoundary: f32,
  brushMode: f32,
  brushStrength: f32,
  brush: vec4f, // u, v, radius, active
};
`;

export const erosionFluxCode = /* wgsl */ `
${SIM_UNIFORM_HEADER}

@group(0) @binding(0) var<uniform> sim: SimUniform;
@group(0) @binding(1) var<storage, read> cells: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> flux: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> tflux: array<vec4f>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let nx = sim.size.x;
  let ny = sim.size.y;
  if (id.x >= nx || id.y >= ny) { return; }

  let k = id.y * nx + id.x;
  let c = cells[k];
  let h = c.x;
  let d = c.y;
  let H = h + d;

  let hasL = id.x > 0u;
  let hasR = id.x + 1u < nx;
  let hasT = id.y > 0u;
  let hasB = id.y + 1u < ny;

  let cL = cells[select(k, k - 1u, hasL)];
  let cR = cells[select(k, k + 1u, hasR)];
  let cT = cells[select(k, k - nx, hasT)];
  let cB = cells[select(k, k + nx, hasB)];

  let oldF = flux[k];
  let gdt = sim.dt * ${PIPE_GRAVITY.toFixed(4)};
  let damp = ${FLUX_DAMPING.toFixed(4)};

  var fL = select(0.0, max(0.0, oldF.x * damp + gdt * (H - (cL.x + cL.y))), hasL);
  var fR = select(0.0, max(0.0, oldF.y * damp + gdt * (H - (cR.x + cR.y))), hasR);
  var fT = select(0.0, max(0.0, oldF.z * damp + gdt * (H - (cT.x + cT.y))), hasT);
  var fB = select(0.0, max(0.0, oldF.w * damp + gdt * (H - (cB.x + cB.y))), hasB);

  let sumF = fL + fR + fT + fB;
  if (sumF > 1e-8) {
    let scale = min(0.99, d / (sumF * sim.dt));
    fL *= scale;
    fR *= scale;
    fT *= scale;
    fB *= scale;
  }
  flux[k] = vec4f(fL, fR, fT, fB);

  var tOut = vec4f(0.0);
  if (sim.thermalRate > 0.0) {
    let talus = sim.talus;
    let eL = select(0.0, max(0.0, h - cL.x - talus), hasL);
    let eR = select(0.0, max(0.0, h - cR.x - talus), hasR);
    let eT = select(0.0, max(0.0, h - cT.x - talus), hasT);
    let eB = select(0.0, max(0.0, h - cB.x - talus), hasB);
    let sumE = eL + eR + eT + eB;
    let maxE = max(max(eL, eR), max(eT, eB));
    if (sumE > 1e-7 && maxE > 0.0) {
      let transfer = min(0.45 * maxE, 0.5 * sim.thermalRate * sim.dt * maxE);
      let inv = transfer / sumE;
      tOut = vec4f(eL, eR, eT, eB) * inv;
    }
  }
  tflux[k] = tOut;
}
`;

export const erosionTransportCode = /* wgsl */ `
${SIM_UNIFORM_HEADER}

@group(0) @binding(0) var<uniform> sim: SimUniform;
@group(0) @binding(1) var<storage, read> cellsIn: array<vec4f>;
@group(0) @binding(2) var<storage, read> flux: array<vec4f>;
@group(0) @binding(3) var<storage, read> tflux: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> cellsOut: array<vec4f>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let nx = sim.size.x;
  let ny = sim.size.y;
  if (id.x >= nx || id.y >= ny) { return; }

  let k = id.y * nx + id.x;
  let c = cellsIn[k];
  let h = c.x;
  let d = c.y;
  let s = c.z;
  let qOld = c.w;

  let hasL = id.x > 0u;
  let hasR = id.x + 1u < nx;
  let hasT = id.y > 0u;
  let hasB = id.y + 1u < ny;

  let kL = select(k, k - 1u, hasL);
  let kR = select(k, k + 1u, hasR);
  let kT = select(k, k - nx, hasT);
  let kB = select(k, k + nx, hasB);

  let cL = cellsIn[kL];
  let cR = cellsIn[kR];
  let cT = cellsIn[kT];
  let cB = cellsIn[kB];

  let fSelf = flux[k];
  let fOut = fSelf.x + fSelf.y + fSelf.z + fSelf.w;
  let fLIn = select(0.0, flux[kL].y, hasL);
  let fRIn = select(0.0, flux[kR].x, hasR);
  let fTIn = select(0.0, flux[kT].w, hasT);
  let fBIn = select(0.0, flux[kB].z, hasB);
  let fIn = fLIn + fRIn + fTIn + fBIn;

  let d1 = max(0.0, d + sim.dt * (fIn - fOut));

  // Conservative upwind sediment transport strictly coupled to pipe water fluxes
  let sOut = select(0.0, s * ((fOut * sim.dt) / max(d, 1e-6)), d > 1e-6);
  let sInL = select(0.0, cL.z * ((fLIn * sim.dt) / max(cL.y, 1e-6)), hasL && cL.y > 1e-6);
  let sInR = select(0.0, cR.z * ((fRIn * sim.dt) / max(cR.y, 1e-6)), hasR && cR.y > 1e-6);
  let sInT = select(0.0, cT.z * ((fTIn * sim.dt) / max(cT.y, 1e-6)), hasT && cT.y > 1e-6);
  let sInB = select(0.0, cB.z * ((fBIn * sim.dt) / max(cB.y, 1e-6)), hasB && cB.y > 1e-6);
  let s1 = max(0.0, s + (sInL + sInR + sInT + sInB) - sOut);

  // Thermal talus bedrock transfer
  let tSelf = tflux[k];
  let tOut = tSelf.x + tSelf.y + tSelf.z + tSelf.w;
  let tIn = select(0.0, tflux[kL].y, hasL)
    + select(0.0, tflux[kR].x, hasR)
    + select(0.0, tflux[kT].w, hasT)
    + select(0.0, tflux[kB].z, hasB);
  let h1 = h + (tIn - tOut);

  // Horizontal velocity & speed
  let wx = 0.5 * ((fLIn - fSelf.x) + (fSelf.y - fRIn));
  let wy = 0.5 * ((fTIn - fSelf.z) + (fSelf.w - fBIn));
  let dAvg = 0.5 * (d + d1);
  var vx = 0.0;
  var vy = 0.0;
  if (dAvg > 1e-5) {
    vx = clamp(wx / dAvg, -${MAX_SPEED.toFixed(3)}, ${MAX_SPEED.toFixed(3)});
    vy = clamp(wy / dAvg, -${MAX_SPEED.toFixed(3)}, ${MAX_SPEED.toFixed(3)});
  }
  let speed = length(vec2f(vx, vy));

  // Central-difference bedrock slope
  let dhdx = (cR.x - cL.x) * 0.5 * sim.slopeScale;
  let dhdy = (cB.x - cT.x) * 0.5 * sim.slopeScale;
  let g2 = dhdx * dhdx + dhdy * dhdy;
  let sinAlpha = clamp(sqrt(g2 / (1.0 + g2)), ${MIN_SLOPE.toFixed(4)}, 1.0);

  let depthFactor = smoothstep(0.0, 0.008, d1) * (0.2 + 0.8 * exp(-d1 * 4.5));
  let capacity = ${CAPACITY_KC.toFixed(4)} * sim.erosionStrength * sinAlpha * speed * depthFactor;

  var h2 = h1;
  var s2 = s1;
  if (capacity > s1) {
    let erode = min(min(${EROSION_KS.toFixed(4)} * sim.dt * (capacity - s1), ${MAX_ERODE_STEP.toFixed(4)}), max(0.0, h1 - 0.005));
    h2 = h1 - erode;
    s2 = s1 + erode;
  } else {
    let deposit = min(${DEPOSITION_KD.toFixed(4)} * sim.dt * (s1 - capacity), s1);
    h2 = h1 + deposit;
    s2 = s1 - deposit;
  }

  // Evaporation with dry-out sediment settling
  var d2 = d1 * max(0.0, 1.0 - sim.evaporation * sim.dt);
  if (sim.evaporation > 0.0 && d2 < 1e-6) {
    h2 += s2;
    s2 = 0.0;
    d2 = 0.0;
  }

  // Uniform rainfall
  var d3 = d2 + sim.rainRate * ${RAIN_UNIT.toFixed(6)} * sim.dt;

  // Interactive terrain brush (rain / raise / carve)
  if (sim.brush.w > 0.5) {
    let uv = vec2f(f32(id.x) / f32(nx - 1u), f32(id.y) / f32(ny - 1u));
    let dp = uv - sim.brush.xy;
    let rad = max(0.015, sim.brush.z);
    let r2 = dot(dp, dp);
    if (r2 < rad * rad * 3.0) {
      let g = exp(-r2 / (rad * rad * 0.42));
      let mode = i32(round(sim.brushMode));
      if (mode == 1) {
        d3 += g * sim.brushStrength * 0.016;
      } else if (mode == 2) {
        h2 = min(0.98, h2 + g * sim.brushStrength * 0.0072);
      } else if (mode == 3) {
        h2 = max(0.02, h2 - g * sim.brushStrength * 0.0072);
        d3 += g * sim.brushStrength * 0.007;
      }
    }
  }

  // Open domain edge drainage so rivers exit the tectonic block cleanly
  if (sim.openBoundary > 0.5 && (id.x == 0u || id.x + 1u == nx || id.y == 0u || id.y + 1u == ny)) {
    d3 *= 0.25;
    s2 *= 0.25;
  }

  let instantFlow = clamp(speed * sqrt(d1 * 22.0), 0.0, 4.0);
  let qNew = mix(qOld, instantFlow, 0.14);
  cellsOut[k] = vec4f(h2, d3, s2, qNew);
}
`;

const DRAW_UNIFORM_HEADER = /* wgsl */ `
struct DrawUniform {
  vp: mat4x4f,
  invVp: mat4x4f,
  eye: vec4f,      // xyz = eye, w = time
  sunDir: vec4f,   // xyz = sunDir, w = heightScale
  grid: vec4f,     // x = nx, y = ny, z = worldSize, w = presetIdx
  flags: vec4f,    // x = viewMode, y = flowOverlay, z = 0, w = 0
  brushVis: vec4f, // x = u, y = v, z = radius, w = activeMode (>0 visible)
};
`;

const bgShaderCode = /* wgsl */ `
${DRAW_UNIFORM_HEADER}

@group(0) @binding(0) var<uniform> u: DrawUniform;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) ndc: vec2f,
};

@vertex
fn vertex(@builtin(vertex_index) i: u32) -> VsOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  let ndc = p * 2.0 - 1.0;
  var out: VsOut;
  out.clip = vec4f(ndc, 0.9999, 1.0);
  out.ndc = ndc;
  return out;
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let clipPos = vec4f(in.ndc, 1.0, 1.0);
  let worldFar = u.invVp * clipPos;
  let dir = normalize(worldFar.xyz / worldFar.w - u.eye.xyz);
  let sun = normalize(u.sunDir.xyz);

  let up = clamp(dir.y, -1.0, 1.0);
  let horizon = exp(-abs(up) * 5.2);
  let zenith = vec3f(0.042, 0.075, 0.145);
  let midSky = vec3f(0.115, 0.185, 0.285);
  let haze = vec3f(0.32, 0.42, 0.48);
  let groundDeep = vec3f(0.025, 0.038, 0.064);

  var col = select(
    mix(groundDeep, vec3f(0.065, 0.095, 0.145), smoothstep(-0.65, 0.0, up)),
    mix(midSky, zenith, smoothstep(0.0, 0.68, up)),
    up >= 0.0,
  );
  col = mix(col, haze, horizon * 0.42);

  let sunDot = max(dot(dir, sun), 0.0);
  col += vec3f(0.95, 0.78, 0.52) * pow(sunDot, 14.0) * 0.28;
  col += vec3f(1.0, 0.92, 0.76) * pow(sunDot, 220.0) * 0.85;

  return vec4f(pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
`;

const terrainShaderCode = /* wgsl */ `
${DRAW_UNIFORM_HEADER}

@group(0) @binding(0) var<uniform> u: DrawUniform;
@group(0) @binding(1) var<storage, read> cells: array<vec4f>;
@group(0) @binding(2) var<storage, read> initH: array<f32>;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
  @location(2) cellData: vec4f, // h, d, s, q
  @location(3) nBed: vec3f,
  @location(4) nWater: vec3f,
  @location(5) deltaShadow: vec2f, // x = delta (h - h0), y = shadow
};

fn gridIdx(ix: i32, iy: i32) -> u32 {
  let nx = i32(u.grid.x);
  let ny = i32(u.grid.y);
  let cx = u32(clamp(ix, 0, nx - 1));
  let cy = u32(clamp(iy, 0, ny - 1));
  return cy * u32(nx) + cx;
}

// Fast 7-tap nearest-cell heightfield shadow march in vertex shader (65K verts vs 3.6M pixels)
fn vertexShadow(ix: f32, iy: f32, hHere: f32, sun: vec3f) -> f32 {
  let nx = u.grid.x;
  let ny = u.grid.y;
  let cellsPerWorld = nx / u.grid.z;
  let stepCells = sun.xz * cellsPerWorld * 0.45;
  let stepH = (sun.y * 0.45) / u.sunDir.w;
  var px = ix;
  var py = iy;
  var hRay = hHere + 0.004;
  var occ = 1.0;
  for (var i = 1; i <= 7; i++) {
    px += stepCells.x;
    py += stepCells.y;
    hRay += stepH;
    if (px < 0.0 || px >= nx || py < 0.0 || py >= ny) { break; }
    let hs = cells[gridIdx(i32(px + 0.5), i32(py + 0.5))].x;
    let diff = hs - hRay;
    if (diff > 0.0) {
      occ = min(occ, 1.0 - smoothstep(0.0, 0.036, diff) * 0.68);
    }
  }
  return occ;
}

@vertex
fn vertex(@builtin(vertex_index) vid: u32) -> VsOut {
  let nx = u32(u.grid.x);
  let ny = u32(u.grid.y);
  let ix = i32(vid % nx);
  let iz = i32(vid / nx);
  let uv = vec2f(f32(ix) / f32(nx - 1u), f32(iz) / f32(ny - 1u));

  let c = cells[vid];
  let cL = cells[gridIdx(ix - 1, iz)];
  let cR = cells[gridIdx(ix + 1, iz)];
  let cT = cells[gridIdx(ix, iz - 1)];
  let cB = cells[gridIdx(ix, iz + 1)];

  let halfSize = u.grid.z * 0.5;
  let hScale = u.sunDir.w;
  let dxWorld = u.grid.z / u.grid.x;
  let y = (c.x + min(c.y, 0.35)) * hScale;
  let world = vec3f(uv.x * u.grid.z - halfSize, y, uv.y * u.grid.z - halfSize);

  let nBed = normalize(vec3f(
    (cL.x - cR.x) * hScale,
    2.0 * dxWorld,
    (cT.x - cB.x) * hScale,
  ));
  let surfL = cL.x + min(cL.y, 0.35);
  let surfR = cR.x + min(cR.y, 0.35);
  let surfT = cT.x + min(cT.y, 0.35);
  let surfB = cB.x + min(cB.y, 0.35);
  let nWater = normalize(vec3f(
    (surfL - surfR) * hScale,
    2.0 * dxWorld,
    (surfT - surfB) * hScale,
  ));

  let sun = normalize(u.sunDir.xyz);
  let shadow = vertexShadow(f32(ix), f32(iz), c.x, sun);

  var out: VsOut;
  out.clip = u.vp * vec4f(world, 1.0);
  out.world = world;
  out.uv = uv;
  out.cellData = c;
  out.nBed = nBed;
  out.nWater = nWater;
  out.deltaShadow = vec2f(c.x - initH[vid], shadow);
  return out;
}

fn hash21(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn noise2(p: vec2f) -> f32 {
  let i = floor(p);
  let f = smoothstep(vec2f(0.0), vec2f(1.0), fract(p));
  return mix(
    mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), f.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), f.x),
    f.y,
  );
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let h = in.cellData.x;
  let d = in.cellData.y;
  let s = in.cellData.z;
  let q = in.cellData.w;
  let delta = in.deltaShadow.x;
  let shadow = in.deltaShadow.y;

  let nBed = normalize(in.nBed);
  let rippleAmp = 0.018 * smoothstep(0.002, 0.015, d) * clamp(q * 0.45 + 0.25, 0.0, 1.2);
  let ripX = sin(in.uv.x * 165.0 + u.eye.w * 2.6) * cos(in.uv.y * 145.0 - u.eye.w * 2.1) * rippleAmp;
  let ripZ = cos(in.uv.x * 145.0 - u.eye.w * 2.2) * sin(in.uv.y * 165.0 + u.eye.w * 2.5) * rippleAmp;
  let nWater = normalize(in.nWater + vec3f(ripX, 0.0, ripZ));

  let sun = normalize(u.sunDir.xyz);
  let viewDir = normalize(u.eye.xyz - in.world);
  let slope = 1.0 - nBed.y;
  let mode = i32(round(u.flags.x));
  let presetIdx = i32(round(u.grid.w));

  let ndl = max(dot(nBed, sun), 0.0) * shadow;
  let hemi = mix(vec3f(0.08, 0.11, 0.16), vec3f(0.32, 0.44, 0.58), nBed.y * 0.5 + 0.5);
  let fill = max(dot(nBed, normalize(vec3f(-sun.x, 0.38, -sun.z))), 0.0) * vec3f(0.16, 0.24, 0.34);
  let sunCol = vec3f(1.48, 1.30, 1.06);

  // Procedural micro-detail & sedimentary strata
  let micro = noise2(in.uv * 72.0) * 0.58 + noise2(in.uv * 170.0) * 0.42;
  let strata = 0.5 + 0.5 * sin(h * 74.0 + micro * 1.4);
  let fineStrata = 0.5 + 0.5 * sin(h * 185.0 - micro * 0.9);
  let discharge = d * q;
  let wetness = smoothstep(0.0018, 0.0075, d);

  var col = vec3f(0.0);

  if (mode == 0) {
    // 地形地貌: Natural geomorphology with stratified rock, biomes, alluvial fans & translucent jewel-like water
    var rockDark = vec3f(0.16, 0.17, 0.20);
    var rockLight = vec3f(0.40, 0.39, 0.37);
    var grassLow = vec3f(0.14, 0.29, 0.16);
    var grassHigh = vec3f(0.26, 0.38, 0.20);
    var scree = vec3f(0.45, 0.40, 0.33);
    var snowCol = vec3f(0.84, 0.89, 0.94);

    if (presetIdx == 1) {
      // Caldera: volcanic basalt, sulfur-ochre rim, emerald moss
      rockDark = vec3f(0.10, 0.11, 0.14);
      rockLight = vec3f(0.30, 0.26, 0.23);
      grassLow = vec3f(0.11, 0.26, 0.16);
      grassHigh = vec3f(0.23, 0.33, 0.17);
      scree = vec3f(0.38, 0.31, 0.24);
      snowCol = vec3f(0.64, 0.60, 0.53);
    } else if (presetIdx == 2) {
      // Plateau: terracotta, ochre & pale sandstone loess bands
      rockDark = vec3f(0.38, 0.19, 0.12);
      rockLight = vec3f(0.70, 0.49, 0.31);
      grassLow = vec3f(0.38, 0.36, 0.20);
      grassHigh = vec3f(0.52, 0.42, 0.24);
      scree = vec3f(0.62, 0.46, 0.31);
      snowCol = vec3f(0.78, 0.66, 0.48);
    }

    var rock = mix(rockDark, rockLight, strata * 0.68 + fineStrata * 0.32);
    rock *= 0.86 + micro * 0.28;

    let meadowMask = smoothstep(0.32, 0.08, slope) * smoothstep(0.68, 0.24, h);
    let grass = mix(grassLow, grassHigh, smoothstep(0.10, 0.46, h) * 0.7 + micro * 0.3);
    var albedo = mix(rock, grass, meadowMask * select(0.84, 0.42, presetIdx == 2));

    // Alluvial deposits (h > h0) brighten into warm sand/silt; incised gullies expose darker bedrock
    let depositMask = smoothstep(0.0025, 0.028, delta);
    let erodeMask = smoothstep(-0.0025, -0.032, delta);
    albedo = mix(albedo, scree * (0.9 + micro * 0.2), depositMask * 0.72);
    albedo = mix(albedo, rockDark * 0.80, erodeMask * 0.44);

    // Alpine snowpack on high gentle peaks (less snow on plateau)
    if (presetIdx == 0) {
      let snowMask = smoothstep(0.50, 0.66, h + (micro - 0.5) * 0.07) * smoothstep(0.34, 0.12, slope);
      albedo = mix(albedo, snowCol, snowMask * 0.90);
    } else if (presetIdx == 1) {
      let rimAsh = smoothstep(0.64, 0.78, h) * smoothstep(0.40, 0.15, slope);
      albedo = mix(albedo, snowCol, rimAsh * 0.42);
    }

    // Wet darkened riverbanks & glossy wet stones along channels
    albedo *= mix(1.0, 0.52, wetness * 0.82);
    let bedHalf = normalize(sun + viewDir);
    let wetSpec = pow(max(dot(nBed, bedHalf), 0.0), 56.0) * wetness * 0.36 * shadow;
    let bedLit = albedo * (sunCol * ndl + hemi * 0.62 + fill) + sunCol * wetSpec;

    // Translucent water surface with Beer-Lambert depth absorption, realistic sky Fresnel & steep-rapids foam
    let waterVis = smoothstep(0.0026, 0.0085, d);
    if (waterVis > 0.001) {
      let absorb = select(vec3f(34.0, 14.0, 9.0), vec3f(28.0, 9.5, 8.0), presetIdx == 1);
      let trans = exp(-d * absorb);
      let shallowCol = select(vec3f(0.04, 0.25, 0.30), vec3f(0.03, 0.30, 0.32), presetIdx == 1);
      let deepCol = select(vec3f(0.010, 0.055, 0.125), vec3f(0.008, 0.085, 0.145), presetIdx == 1);
      let siltTint = vec3f(0.36, 0.30, 0.20);
      let turbidity = clamp(s * 22.0, 0.0, 0.45);
      let waterBody = mix(mix(deepCol, shallowCol, exp(-d * 20.0)), siltTint, turbidity);

      var waterCol = mix(waterBody * (0.48 + 0.72 * max(dot(nWater, sun), 0.0) * shadow), bedLit, trans);

      let wHalf = normalize(sun + viewDir);
      let wSpec = pow(max(dot(nWater, wHalf), 0.0), 160.0) * shadow * 0.95;
      let ndv = max(dot(nWater, viewDir), 0.0);
      let fresnel = 0.02 + 0.40 * pow(1.0 - ndv, 4.5);
      let refl = reflect(-viewDir, nWater);
      let skyRef = mix(vec3f(0.06, 0.12, 0.20), vec3f(0.20, 0.32, 0.44), clamp(refl.y * 0.8 + 0.2, 0.0, 1.0));
      waterCol = mix(waterCol, skyRef, fresnel);
      waterCol += sunCol * wSpec;

      // Whitewater foam restricted strictly to high-velocity steep mountain rapids
      let foam = smoothstep(0.016, 0.048, discharge) * smoothstep(0.12, 0.35, slope) * smoothstep(1.6, 2.8, q);
      waterCol = mix(waterCol, vec3f(0.72, 0.82, 0.86), clamp(foam * 0.55, 0.0, 0.62));
      col = mix(bedLit, waterCol, waterVis);
    } else {
      col = bedLit;
    }
  } else if (mode == 1) {
    // 流域径流: Dark crisp shaded relief with selective glowing watershed channels & lakes
    let relief = vec3f(0.075, 0.10, 0.14) * (0.40 + 0.95 * ndl + 0.28 * nBed.y);
    let streamSignal = smoothstep(0.0028, 0.018, d) * 0.85 + smoothstep(0.005, 0.032, discharge) * 0.95;
    let streamA = vec3f(0.03, 0.32, 0.46);
    let streamB = vec3f(0.20, 0.78, 0.62);
    let streamC = vec3f(0.78, 0.96, 0.94);
    let glow = mix(streamA, mix(streamB, streamC, smoothstep(0.65, 1.45, streamSignal)), smoothstep(0.08, 0.72, streamSignal));
    let mask = smoothstep(0.08, 0.42, streamSignal);
    col = mix(relief, glow * (0.85 + 0.30 * max(dot(nWater, sun), 0.0)), mask);
  } else if (mode == 2) {
    // 侵蚀沉积图: Divergence map of (h - h0)
    let shade = 0.36 + 0.75 * ndl + 0.24 * nBed.y;
    let neutral = vec3f(0.20, 0.22, 0.26) * shade;
    let t = clamp(delta * 42.0, -1.0, 1.0);
    let eroded = mix(neutral, vec3f(0.92, 0.30, 0.20) * (0.62 + 0.55 * ndl), smoothstep(0.04, 0.92, -t));
    let deposited = mix(neutral, vec3f(0.22, 0.82, 0.60) * (0.62 + 0.55 * ndl), smoothstep(0.04, 0.92, t));
    col = select(eroded, deposited, t >= 0.0);
    let wet = smoothstep(0.003, 0.018, d);
    col = mix(col, col + vec3f(0.05, 0.18, 0.26), wet * 0.45);
  } else {
    // 坡度等高线: Hypsometric elevation + slope steepness + crisp anti-aliased contours
    let elevLow = vec3f(0.09, 0.24, 0.23);
    let elevMid = vec3f(0.32, 0.50, 0.32);
    let elevHigh = vec3f(0.68, 0.56, 0.36);
    let elevPeak = vec3f(0.88, 0.88, 0.90);
    var hypso = mix(elevLow, elevMid, smoothstep(0.05, 0.35, h));
    hypso = mix(hypso, elevHigh, smoothstep(0.35, 0.66, h));
    hypso = mix(hypso, elevPeak, smoothstep(0.66, 0.86, h));
    let steepTint = mix(hypso, vec3f(0.54, 0.20, 0.18), smoothstep(0.18, 0.55, slope) * 0.58);
    col = steepTint * (0.40 + 0.78 * ndl + 0.24 * nBed.y);

    // Anti-aliased minor & major contour lines via fwidth(h)
    let fw = max(fwidth(h), 0.0008);
    let minorDist = abs(fract(h * 26.0 + 0.5) - 0.5) / (fw * 26.0);
    let majorDist = abs(fract(h * 6.5 + 0.5) - 0.5) / (fw * 6.5);
    let minorLine = 1.0 - smoothstep(0.5, 1.5, minorDist);
    let majorLine = 1.0 - smoothstep(0.7, 1.8, majorDist);
    col = mix(col, vec3f(0.05, 0.08, 0.12), minorLine * 0.36);
    col = mix(col, vec3f(0.88, 0.95, 0.92), majorLine * 0.72);
  }

  // Optional selective watershed flow-overlay veins on top of any mode
  if (u.flags.y > 0.5 && mode != 1) {
    let streamSignal = smoothstep(0.0028, 0.018, d) * 0.85 + smoothstep(0.005, 0.032, discharge) * 0.95;
    let vein = smoothstep(0.14, 0.92, streamSignal);
    let veinCol = mix(vec3f(0.18, 0.78, 0.68), vec3f(0.76, 0.96, 0.92), smoothstep(0.5, 1.0, vein));
    col = mix(col, veinCol, vein * 0.74);
  }

  // Interactive 3D brush ring projected onto terrain
  if (u.brushVis.w > 0.5) {
    let dist = length(in.uv - u.brushVis.xy);
    let rad = max(0.015, u.brushVis.z);
    let ring = 1.0 - smoothstep(0.0025, 0.007, abs(dist - rad));
    let fillRing = (1.0 - smoothstep(0.0, rad, dist)) * 0.14;
    let bMode = i32(round(u.brushVis.w));
    let ringCol = select(
      select(vec3f(0.98, 0.45, 0.34), vec3f(0.98, 0.78, 0.32), bMode == 2),
      vec3f(0.36, 0.92, 0.82),
      bMode == 1,
    );
    col = mix(col, ringCol, clamp(ring * 0.9 + fillRing, 0.0, 0.92));
  }

  // Atmospheric distance fog
  let distEye = length(in.world - u.eye.xyz);
  let fog = smoothstep(26.0, 70.0, distEye);
  let fogCol = vec3f(0.08, 0.13, 0.20);
  col = mix(col, fogCol, fog * 0.82);

  col = aces(col);
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

// Geological cross-section plinth walls wrapping the 4 edges of the heightfield
const skirtShaderCode = /* wgsl */ `
${DRAW_UNIFORM_HEADER}

@group(0) @binding(0) var<uniform> u: DrawUniform;
@group(0) @binding(1) var<storage, read> cells: array<vec4f>;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) topY: f32,
};

@vertex
fn vertex(@location(0) cellIdx: u32, @location(1) isBottom: f32, @location(2) normal: vec3f) -> VsOut {
  let nx = u32(u.grid.x);
  let ny = u32(u.grid.y);
  let ix = cellIdx % nx;
  let iz = cellIdx / nx;
  let uv = vec2f(f32(ix) / f32(nx - 1u), f32(iz) / f32(ny - 1u));
  let c = cells[cellIdx];
  let halfSize = u.grid.z * 0.5;
  let topY = (c.x + min(c.y, 0.35)) * u.sunDir.w;
  let y = mix(topY, -0.78, isBottom);
  let world = vec3f(uv.x * u.grid.z - halfSize, y, uv.y * u.grid.z - halfSize);

  var out: VsOut;
  out.clip = u.vp * vec4f(world, 1.0);
  out.world = world;
  out.normal = normal;
  out.topY = topY;
  return out;
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let sun = normalize(u.sunDir.xyz);
  let ndl = max(dot(normalize(in.normal), sun), 0.0);
  let presetIdx = i32(round(u.grid.w));

  let depthFromTop = max(0.0, in.topY - in.world.y);
  let band = 0.5 + 0.5 * sin(in.world.y * 9.5 + sin(in.world.x * 0.35 + in.world.z * 0.35) * 1.4);
  var baseA = vec3f(0.11, 0.13, 0.16);
  var baseB = vec3f(0.22, 0.24, 0.27);
  if (presetIdx == 1) {
    baseA = vec3f(0.09, 0.10, 0.12);
    baseB = vec3f(0.20, 0.18, 0.17);
  } else if (presetIdx == 2) {
    baseA = vec3f(0.26, 0.15, 0.10);
    baseB = vec3f(0.46, 0.31, 0.20);
  }
  var col = mix(baseA, baseB, band * 0.72);
  // Darken deeper bedrock mantle toward plinth base
  col *= mix(1.0, 0.42, smoothstep(0.0, 1.6, depthFromTop));
  col *= (0.36 + 0.78 * ndl);

  let distEye = length(in.world - u.eye.xyz);
  let fog = smoothstep(26.0, 70.0, distEye);
  col = mix(col, vec3f(0.10, 0.15, 0.22), fog * 0.82);
  col = aces(col);
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

function buildTerrainIndices(nx: number, ny: number): Uint32Array<ArrayBuffer> {
  const quads = (nx - 1) * (ny - 1);
  const indices = new Uint32Array(new ArrayBuffer(quads * 6 * 4));
  let o = 0;
  for (let z = 0; z < ny - 1; z++) {
    for (let x = 0; x < nx - 1; x++) {
      const a = z * nx + x;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      indices[o++] = a;
      indices[o++] = c;
      indices[o++] = b;
      indices[o++] = b;
      indices[o++] = c;
      indices[o++] = d;
    }
  }
  return indices;
}

// Build interleaved vertex buffer for the 4 geological cutaway walls:
// per vertex (20 bytes): u32 cellIdx, f32 isBottom, f32 nx, f32 ny, f32 nz
function buildSkirtVertices(nx: number, ny: number): { buffer: ArrayBuffer; vertexCount: number } {
  const segs = 2 * (nx - 1) + 2 * (ny - 1);
  const vertexCount = segs * 6;
  const buffer = new ArrayBuffer(vertexCount * 20);
  const u32 = new Uint32Array(buffer);
  const f32 = new Float32Array(buffer);
  let v = 0;

  const emitVert = (cellIdx: number, isBottom: number, n0: number, n1: number, n2: number) => {
    const base = v * 5;
    u32[base + 0] = cellIdx;
    f32[base + 1] = isBottom;
    f32[base + 2] = n0;
    f32[base + 3] = n1;
    f32[base + 4] = n2;
    v++;
  };

  // Emit outward-facing CCW quad from edge cell c0 -> c1
  const emitWall = (c0: number, c1: number, n0: number, n1: number, n2: number) => {
    emitVert(c0, 0, n0, n1, n2);
    emitVert(c0, 1, n0, n1, n2);
    emitVert(c1, 0, n0, n1, n2);
    emitVert(c1, 0, n0, n1, n2);
    emitVert(c0, 1, n0, n1, n2);
    emitVert(c1, 1, n0, n1, n2);
  };

  // South edge (z = ny - 1, normal +Z): left-to-right x -> x+1 gives outward +Z
  for (let x = 0; x < nx - 1; x++) {
    emitWall((ny - 1) * nx + x, (ny - 1) * nx + x + 1, 0, 0, 1);
  }
  // North edge (z = 0, normal -Z): right-to-left x+1 -> x gives outward -Z
  for (let x = 0; x < nx - 1; x++) {
    emitWall(x + 1, x, 0, 0, -1);
  }
  // East edge (x = nx - 1, normal +X): z+1 -> z gives outward +X
  for (let z = 0; z < ny - 1; z++) {
    emitWall((z + 1) * nx + (nx - 1), z * nx + (nx - 1), 1, 0, 0);
  }
  // West edge (x = 0, normal -X): z -> z+1 gives outward -X
  for (let z = 0; z < ny - 1; z++) {
    emitWall(z * nx, (z + 1) * nx, -1, 0, 0);
  }

  return { buffer, vertexCount };
}

export interface BrushInput {
  u: number;
  v: number;
  radius: number;
  mode: number;     // 0=none, 1=rain, 2=raise, 3=carve
  active: boolean;  // true while painting
  hover: boolean;   // true while hovering terrain in brush mode
}

export interface ErosionRenderInput {
  vp: ArrayLike<number>;
  invVp: ArrayLike<number>;
  eye: readonly [number, number, number];
  params: ErosionParams;
  brush: BrushInput;
  substeps: number;
  time: number;
}

export function createErosionSim(gpu: GPUContext, nx = GRID_SIZE, ny = GRID_SIZE) {
  const { device } = gpu;
  const local = createCompute(device);
  const target = sceneTarget(gpu, 1);
  const cells = nx * ny;
  const vec4Bytes = cells * 16;

  // Simulation storage buffers
  const simUniform = local.buffer('erosion sim uni', 64, GPUBufferUsage.UNIFORM);
  const cellsA = local.buffer('erosion cells A', vec4Bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const cellsB = local.buffer('erosion cells B', vec4Bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const fluxBuf = local.buffer('erosion flux', vec4Bytes, GPUBufferUsage.STORAGE);
  const tfluxBuf = local.buffer('erosion tflux', vec4Bytes, GPUBufferUsage.STORAGE);
  const initHBuf = local.buffer('erosion init H', cells * 4, GPUBufferUsage.STORAGE);

  // Render buffers
  const drawUniform = local.buffer('erosion draw uni', 208, GPUBufferUsage.UNIFORM);
  const indices = buildTerrainIndices(nx, ny);
  const indexBuffer = local.buffer('erosion terrain indices', indices.byteLength, GPUBufferUsage.INDEX);
  device.queue.writeBuffer(indexBuffer, 0, indices);

  const skirt = buildSkirtVertices(nx, ny);
  const skirtBuffer = local.buffer('erosion skirt verts', skirt.buffer.byteLength, GPUBufferUsage.VERTEX);
  device.queue.writeBuffer(skirtBuffer, 0, skirt.buffer);

  // Compute pipelines
  const fluxKernel = local.kernel('erosion · flux', erosionFluxCode);
  const transportKernel = local.kernel('erosion · transport', erosionTransportCode);
  const wgX = Math.ceil(nx / 16);
  const wgY = Math.ceil(ny / 16);

  const fluxFromA = fluxKernel([simUniform, cellsA, fluxBuf, tfluxBuf], wgX, wgY);
  const stepAB = transportKernel([simUniform, cellsA, fluxBuf, tfluxBuf, cellsB], wgX, wgY);
  const fluxFromB = fluxKernel([simUniform, cellsB, fluxBuf, tfluxBuf], wgX, wgY);
  const stepBA = transportKernel([simUniform, cellsB, fluxBuf, tfluxBuf, cellsA], wgX, wgY);

  // Render pipelines
  const bgPipeline = target.pipeline('erosion · sky', bgShaderCode, { depth: 'ignore' });
  const terrainPipeline = target.pipeline('erosion · terrain', terrainShaderCode, {
    depth: 'write',
    cullMode: 'back',
  });
  const skirtPipeline = target.pipeline('erosion · skirt', skirtShaderCode, {
    depth: 'write',
    cullMode: 'back',
    buffers: [{
      arrayStride: 20,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'uint32' },
        { shaderLocation: 1, offset: 4, format: 'float32' },
        { shaderLocation: 2, offset: 8, format: 'float32x3' },
      ],
    }],
  });

  const bgGroup = local.group(bgPipeline, [drawUniform]);
  const terrainGroupA = local.group(terrainPipeline, [drawUniform, cellsA, initHBuf]);
  const terrainGroupB = local.group(terrainPipeline, [drawUniform, cellsB, initHBuf]);
  const skirtGroupA = local.group(skirtPipeline, [drawUniform, cellsA]);
  const skirtGroupB = local.group(skirtPipeline, [drawUniform, cellsB]);

  // Pre-allocated CPU staging arrays (zero per-frame allocations)
  const simRaw = new ArrayBuffer(64);
  const simU32 = new Uint32Array(simRaw);
  const simF32 = new Float32Array(simRaw);
  const drawF32 = new Float32Array(52);
  const zeroVec4 = new Float32Array(cells * 4);
  const initCells = new Float32Array(cells * 4);
  const cpuHeight = new Float32Array(cells);

  const slopeScale = slopeScaleForGrid(nx);
  let parity = 0;
  let totalSteps = 0;
  let currentPreset: ErosionPreset = 'alpine';

  function writeSimUniform(params: ErosionParams, brush: BrushInput, substeps: number, openBoundary = 1) {
    const cfg = PRESET_CONFIGS[params.preset];
    simU32[0] = nx;
    simU32[1] = ny;
    simF32[2] = SIM_DT;
    simF32[3] = slopeScale;
    simF32[4] = params.raining ? params.rainRate : 0;
    simF32[5] = params.erosionStrength;
    simF32[6] = params.thermalRate;
    simF32[7] = params.evaporation;
    simF32[8] = talusThreshold(cfg.talusAngleDeg, nx);
    simF32[9] = openBoundary;
    simF32[10] = brush.mode;
    simF32[11] = substeps > 0 ? 1.0 / substeps : 1.0;
    simF32[12] = brush.u;
    simF32[13] = brush.v;
    simF32[14] = brush.radius;
    simF32[15] = brush.active && brush.mode > 0 ? 1 : 0;
    device.queue.writeBuffer(simUniform, 0, simRaw);
  }

  function reset(preset: ErosionPreset, params: ErosionParams) {
    currentPreset = preset;
    const fields = buildTerrainFields(preset, nx, ny);
    cpuHeight.set(fields.height);
    for (let k = 0; k < cells; k++) {
      const o = k * 4;
      initCells[o + 0] = fields.height[k];
      initCells[o + 1] = fields.water[k];
      initCells[o + 2] = 0;
      initCells[o + 3] = 0;
    }
    device.queue.writeBuffer(cellsA, 0, initCells);
    device.queue.writeBuffer(cellsB, 0, initCells);
    device.queue.writeBuffer(fluxBuf, 0, zeroVec4);
    device.queue.writeBuffer(tfluxBuf, 0, zeroVec4);
    device.queue.writeBuffer(initHBuf, 0, fields.height as Float32Array<ArrayBuffer>);
    parity = 0;
    totalSteps = 0;

    // Warmup in a single command encoder so frame 1 already shows incised streams & lakes
    const warmup = PRESET_CONFIGS[preset].warmupSteps;
    if (warmup > 0) {
      const warmupParams: ErosionParams = { ...params, preset, raining: true };
      const noBrush: BrushInput = { u: 0, v: 0, radius: params.brushRadius, mode: 0, active: false, hover: false };
      writeSimUniform(warmupParams, noBrush, 1, 1);
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      for (let s = 0; s < warmup; s++) {
        if (parity === 0) { fluxFromA(pass); stepAB(pass); }
        else { fluxFromB(pass); stepBA(pass); }
        parity = 1 - parity;
      }
      pass.end();
      device.queue.submit([enc.finish()]);
      totalSteps += warmup;
    }
  }

  // Keep CPU raycast heightfield roughly aligned when user raises or carves terrain
  function applyCpuBrush(u: number, v: number, radius: number, mode: number) {
    if (mode !== 2 && mode !== 3) return;
    const sign = mode === 2 ? 1 : -1;
    const radCells = Math.ceil(radius * nx * 1.8);
    const cx = Math.round(u * (nx - 1));
    const cy = Math.round(v * (ny - 1));
    const r2Denom = Math.max(1e-4, radius * radius * 0.42);
    for (let y = Math.max(0, cy - radCells); y <= Math.min(ny - 1, cy + radCells); y++) {
      const dv = y / (ny - 1) - v;
      for (let x = Math.max(0, cx - radCells); x <= Math.min(nx - 1, cx + radCells); x++) {
        const du = x / (nx - 1) - u;
        const r2 = du * du + dv * dv;
        if (r2 < radius * radius * 3.0) {
          const g = Math.exp(-r2 / r2Denom);
          const k = y * nx + x;
          cpuHeight[k] = Math.min(0.98, Math.max(0.02, cpuHeight[k] + sign * g * 0.0072));
        }
      }
    }
  }

  function stepAndRender(input: ErosionRenderInput) {
    const { vp, invVp, eye, params, brush, substeps, time } = input;
    const presetIdx = currentPreset === 'alpine' ? 0 : currentPreset === 'caldera' ? 1 : 2;

    if (substeps > 0) {
      writeSimUniform(params, brush, substeps, 1);
      if (brush.active) {
        applyCpuBrush(brush.u, brush.v, brush.radius, brush.mode);
      }
    }

    // Write draw uniform
    drawF32.set(vp, 0);
    drawF32.set(invVp, 16);
    drawF32[32] = eye[0];
    drawF32[33] = eye[1];
    drawF32[34] = eye[2];
    drawF32[35] = time;
    // Golden-hour directional sun tailored per preset
    if (presetIdx === 0) {
      drawF32[36] = 0.62; drawF32[37] = 0.56; drawF32[38] = 0.54;
    } else if (presetIdx === 1) {
      drawF32[36] = -0.54; drawF32[37] = 0.64; drawF32[38] = 0.54;
    } else {
      drawF32[36] = 0.72; drawF32[37] = 0.44; drawF32[38] = -0.53;
    }
    drawF32[39] = HEIGHT_SCALE;
    drawF32[40] = nx;
    drawF32[41] = ny;
    drawF32[42] = WORLD_SIZE;
    drawF32[43] = presetIdx;
    drawF32[44] = params.viewMode;
    drawF32[45] = params.flowOverlay ? 1 : 0;
    drawF32[46] = 0;
    drawF32[47] = 0;
    drawF32[48] = brush.u;
    drawF32[49] = brush.v;
    drawF32[50] = brush.radius;
    drawF32[51] = (brush.active || brush.hover) && brush.mode > 0 ? brush.mode : 0;
    device.queue.writeBuffer(drawUniform, 0, drawF32);

    const encoder = device.createCommandEncoder();
    if (substeps > 0) {
      const cpass = encoder.beginComputePass();
      for (let s = 0; s < substeps; s++) {
        if (parity === 0) { fluxFromA(cpass); stepAB(cpass); }
        else { fluxFromB(cpass); stepBA(cpass); }
        parity = 1 - parity;
      }
      cpass.end();
      totalSteps += substeps;
    }

    const rpass = target.begin(encoder);
    rpass.setPipeline(bgPipeline);
    rpass.setBindGroup(0, bgGroup);
    rpass.draw(3);

    rpass.setPipeline(terrainPipeline);
    rpass.setBindGroup(0, parity === 0 ? terrainGroupA : terrainGroupB);
    rpass.setIndexBuffer(indexBuffer, 'uint32');
    rpass.drawIndexed(indices.length);

    rpass.setPipeline(skirtPipeline);
    rpass.setBindGroup(0, parity === 0 ? skirtGroupA : skirtGroupB);
    rpass.setVertexBuffer(0, skirtBuffer);
    rpass.draw(skirt.vertexCount);
    rpass.end();

    device.queue.submit([encoder.finish()]);
  }

  return {
    nx,
    ny,
    cpuHeight,
    get totalSteps() { return totalSteps; },
    reset,
    stepAndRender,
    dispose() {
      target.dispose();
      local.dispose();
    },
  };
}

export function createTestErosionKernels(gpu: ComputeContext) {
  return {
    fluxKernel: gpu.kernel('test erosion flux', erosionFluxCode),
    transportKernel: gpu.kernel('test erosion transport', erosionTransportCode),
  };
}
