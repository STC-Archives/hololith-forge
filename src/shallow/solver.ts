import { createCompute, type ComputeContext, type GPUContext } from '../gpu/device';
import { buildBathymetryField, stableTimeStep, type ShallowParams } from './bathymetry';

export const sweVelocityCode = `
struct SimUniform {
  size: vec2u,
  dt: f32,
  dx: f32,
  gravity: f32,
  damping: f32,
  frequency: f32,
  amplitude: f32,
  wavemaker: f32,
  openEdge: f32,
  viewMode: f32,
  _pad: f32,
  brush: vec4f,      // x, y, radius, strength
  screen: vec4f,     // canvasW, canvasH, contours, presetIdx
};

@group(0) @binding(0) var<uniform> sim: SimUniform;
@group(0) @binding(1) var<storage, read> bed: array<f32>;
@group(0) @binding(2) var<storage, read> eta: array<f32>;
@group(0) @binding(3) var<storage, read_write> velU: array<f32>;
@group(0) @binding(4) var<storage, read_write> velV: array<f32>;
@group(0) @binding(5) var<storage, read_write> state: array<f32>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let nx = sim.size.x;
  let ny = sim.size.y;
  if (id.x >= nx || id.y >= ny) { return; }
  if (id.x == 0u && id.y == 0u) {
    state[0] = state[0] + sim.dt;
  }
  let k = id.y * nx + id.x;

  // Absorbing sponge near open-ocean borders
  var edgeDamp = 0.0;
  if (sim.openEdge > 0.5) {
    let margin = 16.0;
    let dl = f32(id.x);
    let dr = f32(nx - 1u - id.x);
    let dtE = f32(id.y);
    let db = f32(ny - 1u - id.y);
    var distEdge = min(min(dr, dtE), db);
    if (sim.wavemaker < 0.5) { distEdge = min(distEdge, dl); }
    let s = clamp(1.0 - distEdge / margin, 0.0, 1.0);
    edgeDamp = s * s * 6.5;
  }

  let damp = max(0.0, 1.0 - (sim.damping + edgeDamp) * sim.dt);
  let gdt = (sim.gravity * sim.dt) / sim.dx;
  let maxVel = 0.65 * (sim.dx / max(sim.dt, 1e-5));

  if (id.x + 1u < nx) {
    let kr = k + 1u;
    if (bed[k] < -1e-4 && bed[kr] < -1e-4) {
      velU[k] = clamp(velU[k] * damp - gdt * (eta[kr] - eta[k]), -maxVel, maxVel);
    } else {
      velU[k] = 0.0;
    }
  } else {
    velU[k] = 0.0;
  }

  if (id.y + 1u < ny) {
    let kd = k + nx;
    if (bed[k] < -1e-4 && bed[kd] < -1e-4) {
      velV[k] = clamp(velV[k] * damp - gdt * (eta[kd] - eta[k]), -maxVel, maxVel);
    } else {
      velV[k] = 0.0;
    }
  } else {
    velV[k] = 0.0;
  }
}
`;

export const sweHeightCode = `
struct SimUniform {
  size: vec2u,
  dt: f32,
  dx: f32,
  gravity: f32,
  damping: f32,
  frequency: f32,
  amplitude: f32,
  wavemaker: f32,
  openEdge: f32,
  viewMode: f32,
  _pad: f32,
  brush: vec4f,
  screen: vec4f,
};

@group(0) @binding(0) var<uniform> sim: SimUniform;
@group(0) @binding(1) var<storage, read> bed: array<f32>;
@group(0) @binding(2) var<storage, read> etaIn: array<f32>;
@group(0) @binding(3) var<storage, read> velU: array<f32>;
@group(0) @binding(4) var<storage, read> velV: array<f32>;
@group(0) @binding(5) var<storage, read> state: array<f32>;
@group(0) @binding(6) var<storage, read_write> etaOut: array<f32>;

fn faceDepth(a: u32, b: u32) -> f32 {
  return max(0.0, 0.5 * (etaIn[a] + etaIn[b]) - max(bed[a], bed[b]));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let nx = sim.size.x;
  let ny = sim.size.y;
  if (id.x >= nx || id.y >= ny) { return; }
  let k = id.y * nx + id.x;

  if (bed[k] >= -1e-4) {
    etaOut[k] = 0.0;
    return;
  }

  let kr = select(k, k + 1u, id.x + 1u < nx);
  let kl = select(k, k - 1u, id.x > 0u);
  let kd = select(k, k + nx, id.y + 1u < ny);
  let ku = select(k, k - nx, id.y > 0u);
  let fxR = select(0.0, faceDepth(k, kr) * velU[k], id.x + 1u < nx);
  let fxL = select(0.0, faceDepth(kl, k) * velU[kl], id.x > 0u);
  let fyD = select(0.0, faceDepth(k, kd) * velV[k], id.y + 1u < ny);
  let fyU = select(0.0, faceDepth(ku, k) * velV[ku], id.y > 0u);

  var nextEta = etaIn[k] - (sim.dt / sim.dx) * (fxR - fxL + fyD - fyU);

  if (sim.openEdge > 0.5) {
    let margin = 16.0;
    let dl = f32(id.x);
    let dr = f32(nx - 1u - id.x);
    let dtE = f32(id.y);
    let db = f32(ny - 1u - id.y);
    var distEdge = min(min(dr, dtE), db);
    if (sim.wavemaker < 0.5) { distEdge = min(distEdge, dl); }
    let s = clamp(1.0 - distEdge / margin, 0.0, 1.0);
    nextEta *= max(0.0, 1.0 - s * s * 4.2 * sim.dt);
  }

  if (sim.wavemaker > 0.5 && id.x >= 2u && id.x <= 8u) {
    let edgeFade = smoothstep(0.0, 14.0, f32(id.y)) * smoothstep(0.0, 14.0, f32(ny - 1u - id.y));
    let xProfile = exp(-pow((f32(id.x) - 4.5) / 2.2, 2.0));
    let drive = sin(state[0] * sim.frequency * 6.2831853) * sim.amplitude * edgeFade;
    nextEta = mix(nextEta, drive, clamp(xProfile * 0.45, 0.0, 1.0));
  }

  if (sim.brush.w > 0.001) {
    let aspect = f32(nx) / f32(ny);
    let p = vec2f(((f32(id.x) + 0.5) / f32(nx) - sim.brush.x) * aspect,
                  ((f32(id.y) + 0.5) / f32(ny) - sim.brush.y));
    let r2 = dot(p, p);
    let rad = max(0.008, sim.brush.z);
    if (r2 < rad * rad * 6.25) {
      let g = exp(-r2 / (rad * rad));
      let wave = (1.0 - 0.65 * (r2 / (rad * rad))) * g;
      nextEta += wave * sim.brush.w * 0.06;
    }
  }

  let minEta = bed[k] * 0.95;
  etaOut[k] = clamp(nextEta, max(minEta, -0.65), 0.65);
}
`;

const displayFrag = `
struct SimUniform {
  size: vec2u,
  dt: f32,
  dx: f32,
  gravity: f32,
  damping: f32,
  frequency: f32,
  amplitude: f32,
  wavemaker: f32,
  openEdge: f32,
  viewMode: f32,
  _pad: f32,
  brush: vec4f,
  screen: vec4f,
};

@group(0) @binding(0) var<uniform> sim: SimUniform;
@group(0) @binding(1) var<storage, read> bed: array<f32>;
@group(0) @binding(2) var<storage, read> eta: array<f32>;
@group(0) @binding(3) var<storage, read> velU: array<f32>;
@group(0) @binding(4) var<storage, read> velV: array<f32>;

fn idx(x: i32, y: i32) -> u32 {
  let cx = u32(clamp(x, 0, i32(sim.size.x) - 1));
  let cy = u32(clamp(y, 0, i32(sim.size.y) - 1));
  return cy * sim.size.x + cx;
}

fn sampleField(uv: vec2f) -> vec4f {
  let p = uv * vec2f(f32(sim.size.x) - 1.0, f32(sim.size.y) - 1.0);
  let i0 = vec2i(floor(p));
  let f = fract(p);
  let k00 = idx(i0.x, i0.y);
  let k10 = idx(i0.x + 1, i0.y);
  let k01 = idx(i0.x, i0.y + 1);
  let k11 = idx(i0.x + 1, i0.y + 1);
  let b = mix(mix(bed[k00], bed[k10], f.x), mix(bed[k01], bed[k11], f.x), f.y);
  let e = mix(mix(eta[k00], eta[k10], f.x), mix(eta[k01], eta[k11], f.x), f.y);
  let u = mix(mix(velU[k00], velU[k10], f.x), mix(velU[k01], velU[k11], f.x), f.y);
  let v = mix(mix(velV[k00], velV[k10], f.x), mix(velV[k01], velV[k11], f.x), f.y);
  return vec4f(b, e, u, v);
}

fn hash21(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn valueNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = smoothstep(vec2f(0.0), vec2f(1.0), fract(p));
  return mix(
    mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), f.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), f.x),
    f.y,
  );
}

@fragment fn fragment(@builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  let canvasSize = max(sim.screen.xy, vec2f(1.0));
  let uv = clamp(fragPos.xy / canvasSize, vec2f(0.0), vec2f(1.0));
  let du = vec2f(1.0 / f32(sim.size.x), 0.0);
  let dv = vec2f(0.0, 1.0 / f32(sim.size.y));

  let c = sampleField(uv);
  let r = sampleField(uv + du);
  let l = sampleField(uv - du);
  let d = sampleField(uv + dv);
  let u = sampleField(uv - dv);

  let b = c.x;
  let e = c.y;
  let depth = max(0.0, e - b);
  let mode = i32(round(sim.viewMode));
  let showContours = sim.screen.z > 0.5;
  let isHarbor = sim.screen.w > 0.5 && sim.screen.w < 1.5;

  let dedx = (r.y - l.y) * 11.0;
  let dedy = (d.y - u.y) * 11.0;
  let waterN = normalize(vec3f(-dedx, -dedy, 1.0));

  let dbdx = (r.x - l.x) * 8.5;
  let dbdy = (d.x - u.x) * 8.5;
  let bedN = normalize(vec3f(-dbdx, -dbdy, 1.0));

  let sunDir = normalize(vec3f(-0.48, -0.56, 0.67));
  let viewDir = vec3f(0.0, 0.0, 1.0);

  let lap = (r.y + l.y + d.y + u.y - 4.0 * e);
  let causticFocus = clamp(1.0 - lap * (24.0 + 42.0 * clamp(depth, 0.08, 0.9)), 0.15, 2.8);
  let caustic = pow(clamp(causticFocus - 0.72, 0.0, 2.2), 1.6) * exp(-depth * 1.1);

  var col = vec3f(0.0);

  if (b >= -0.002) {
    let grain = valueNoise(uv * vec2f(f32(sim.size.x), f32(sim.size.y)) * 0.18) * 0.12;
    let elev = b + grain * 0.15;
    let ndl = max(0.0, dot(bedN, sunDir));
    let rim = smoothstep(0.0, 0.045, b);

    var albedo = vec3f(0.0);
    if (isHarbor && uv.x < 0.56) {
      albedo = mix(vec3f(0.30, 0.33, 0.36), vec3f(0.56, 0.58, 0.60), smoothstep(0.02, 0.25, elev));
    } else {
      let wetSand = vec3f(0.42, 0.37, 0.29);
      let drySand = vec3f(0.76, 0.69, 0.53);
      let moss = vec3f(0.24, 0.43, 0.27);
      let ridge = vec3f(0.30, 0.29, 0.32);
      albedo = mix(wetSand, drySand, smoothstep(0.0, 0.055, elev));
      albedo = mix(albedo, moss, smoothstep(0.06, 0.19, elev));
      albedo = mix(albedo, ridge, smoothstep(0.24, 0.46, elev));
    }
    col = albedo * (0.34 + 0.78 * ndl);
    let wetEdge = (1.0 - rim) * (0.45 + 0.55 * clamp(abs(e) * 14.0, 0.0, 1.0));
    col = mix(col, vec3f(0.82, 0.93, 0.96), wetEdge * 0.35);
  } else if (mode == 2) {
    let hNorm = clamp(e * 7.5, -1.0, 1.0);
    let neg = mix(vec3f(0.07, 0.18, 0.36), vec3f(0.18, 0.64, 0.96), clamp(-hNorm, 0.0, 1.0));
    let pos = mix(vec3f(0.07, 0.18, 0.36), vec3f(1.0, 0.68, 0.28), clamp(hNorm, 0.0, 1.0));
    col = select(neg, pos, hNorm >= 0.0);
    let depthBand = abs(fract(depth * 8.0) - 0.5);
    let isoLine = smoothstep(0.055, 0.015, depthBand);
    col = mix(col, vec3f(0.75, 0.97, 0.95), isoLine * 0.5);
  } else if (mode == 3) {
    let speed = length(vec2f(c.z, c.w));
    let t = clamp(speed * 5.2, 0.0, 1.0);
    col = vec3f(
      smoothstep(0.28, 0.92, t),
      smoothstep(0.04, 0.65, t) * (1.0 - 0.25 * smoothstep(0.75, 1.0, t)),
      0.16 + 0.72 * (1.0 - smoothstep(0.45, 0.98, t)),
    );
    col *= 0.8 + 0.35 * max(0.0, dot(waterN, sunDir));
  } else {
    let bedGrain = valueNoise(uv * vec2f(f32(sim.size.x), f32(sim.size.y)) * 0.14);
    let sandBed = mix(vec3f(0.64, 0.61, 0.49), vec3f(0.46, 0.54, 0.48), bedGrain * 0.5);
    let transmittance = exp(-depth * vec3f(3.6, 1.25, 0.72));
    let deepWater = vec3f(0.025, 0.105, 0.215);
    let shallowGlow = vec3f(0.06, 0.36, 0.44);
    let scatter = mix(deepWater, shallowGlow, exp(-depth * 1.8));
    let litBed = sandBed * (0.48 + 0.55 * max(0.0, dot(bedN, sunDir)) + caustic * select(1.05, 2.25, mode == 1));
    var water = mix(scatter, litBed, transmittance);

    let halfVec = normalize(sunDir + viewDir);
    let spec = pow(max(0.0, dot(waterN, halfVec)), 92.0);
    let fresnel = 0.04 + 0.55 * pow(1.0 - max(0.0, dot(waterN, viewDir)), 3.2);
    let skyReflect = mix(vec3f(0.18, 0.36, 0.54), vec3f(0.75, 0.88, 0.98), clamp(waterN.x * 0.5 + 0.55, 0.0, 1.0));
    water = mix(water, skyReflect, fresnel * 0.55);
    water += vec3f(1.0, 0.97, 0.88) * spec * 1.35;

    let slope = length(vec2f(dedx, dedy));
    let shoreFoam = smoothstep(0.085, 0.008, depth) * (0.45 + 0.55 * clamp(abs(e) * 16.0 + slope * 1.2, 0.0, 1.0));
    let crestFoam = smoothstep(0.42, 0.95, slope) * smoothstep(0.03, 0.16, e) * 0.55;
    water = mix(water, vec3f(0.88, 0.96, 0.99), clamp(shoreFoam * 0.65 + crestFoam, 0.0, 0.85));

    if (mode == 1) {
      water = water * 0.65 + vec3f(0.35, 0.92, 0.98) * caustic * 0.75;
    }
    col = water;
  }

  if (showContours && b < -0.002 && mode != 2) {
    let band = abs(fract(depth * 6.0) - 0.5);
    let line = smoothstep(0.045, 0.012, band);
    col = mix(col, vec3f(0.74, 0.98, 0.96), line * 0.44);
  }

  col = col / (1.0 + 0.18 * col);
  return vec4f(col, 1.0);
}
`;

export function shallowPipelines(gpu: GPUContext) {
  return {
    gpu,
    velKernel: gpu.kernel('swe · velocity', sweVelocityCode),
    etaKernel: gpu.kernel('swe · height', sweHeightCode),
    displayPipe: gpu.screenPipeline('swe · display', displayFrag),
  };
}

export type ShallowPipelines = ReturnType<typeof shallowPipelines>;

export function createShallowSim(
  pipelines: ShallowPipelines,
  nx: number,
  ny: number,
  params: ShallowParams,
) {
  const { gpu } = pipelines;
  const { device } = gpu;
  const local = createCompute(device);
  const cells = nx * ny;
  const bytes = cells * 4;

  const uniformBuf = local.buffer('swe uniform', 80, GPUBufferUsage.UNIFORM);
  const bedBuf = local.buffer('swe bathymetry', bytes, GPUBufferUsage.STORAGE);
  const etaA = local.buffer('swe eta A', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const etaB = local.buffer('swe eta B', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const velU = local.buffer('swe vel U', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const velV = local.buffer('swe vel V', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const stateBuf = local.buffer('swe clock state', 16, GPUBufferUsage.STORAGE);

  const wgX = Math.ceil(nx / 16);
  const wgY = Math.ceil(ny / 16);

  const velFromA = pipelines.velKernel([uniformBuf, bedBuf, etaA, velU, velV, stateBuf], wgX, wgY);
  const etaAtoB = pipelines.etaKernel([uniformBuf, bedBuf, etaA, velU, velV, stateBuf, etaB], wgX, wgY);
  const velFromB = pipelines.velKernel([uniformBuf, bedBuf, etaB, velU, velV, stateBuf], wgX, wgY);
  const etaBtoA = pipelines.etaKernel([uniformBuf, bedBuf, etaB, velU, velV, stateBuf, etaA], wgX, wgY);

  const showA = pipelines.displayPipe([uniformBuf, bedBuf, etaA, velU, velV]);
  const showB = pipelines.displayPipe([uniformBuf, bedBuf, etaB, velU, velV]);

  const raw = new ArrayBuffer(80);
  const u32 = new Uint32Array(raw);
  const f32 = new Float32Array(raw);

  const dx = 1 / Math.min(nx, ny);
  let parity = 0;
  const zero = new Float32Array(cells);
  const zeroState = new Float32Array(4);

  function writeUniform(
    dt: number,
    canvasW: number,
    canvasH: number,
    brush: { x: number; y: number; strength: number },
  ) {
    const presetIdx = params.preset === 'archipelago' ? 0 : params.preset === 'harbor' ? 1 : 2;
    u32[0] = nx;
    u32[1] = ny;
    f32[2] = dt;
    f32[3] = dx;
    f32[4] = params.gravity;
    f32[5] = params.damping;
    f32[6] = params.frequency;
    f32[7] = params.amplitude;
    f32[8] = params.wavemaker ? 1 : 0;
    f32[9] = 1;
    f32[10] = params.view;
    f32[11] = 0;
    f32[12] = brush.x;
    f32[13] = brush.y;
    f32[14] = params.brushRadius;
    f32[15] = brush.strength;
    f32[16] = canvasW;
    f32[17] = canvasH;
    f32[18] = params.contours ? 1 : 0;
    f32[19] = presetIdx;
    device.queue.writeBuffer(uniformBuf, 0, raw);
  }

  function updateBed() {
    const bed = buildBathymetryField(params.preset, nx, ny, params.depthScale);
    device.queue.writeBuffer(bedBuf, 0, bed as Float32Array<ArrayBuffer>);
  }

  function clearAndWarmup(canvasW: number, canvasH: number) {
    updateBed();
    device.queue.writeBuffer(etaA, 0, zero);
    device.queue.writeBuffer(etaB, 0, zero);
    device.queue.writeBuffer(velU, 0, zero);
    device.queue.writeBuffer(velV, 0, zero);
    device.queue.writeBuffer(stateBuf, 0, zeroState);
    parity = 0;

    const dt = stableTimeStep(dx, params.gravity, Math.max(0.5, params.depthScale) * 1.15);
    if (params.wavemaker) {
      // Single-submit GPU warmup so refracted swells already cross the islands on first frame!
      writeUniform(dt, canvasW, canvasH, { x: 0, y: 0, strength: 0 });
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      for (let s = 0; s < 420; s++) {
        if (parity === 0) { velFromA(pass); etaAtoB(pass); }
        else { velFromB(pass); etaBtoA(pass); }
        parity = 1 - parity;
      }
      pass.end();
      device.queue.submit([enc.finish()]);
    } else {
      // For atoll lagoon: inject a crisp ring pulse outside the channel, then let it propagate in
      writeUniform(dt, canvasW, canvasH, { x: 0.24, y: 0.5, strength: 2.2 });
      const enc1 = device.createCommandEncoder();
      const p1 = enc1.beginComputePass();
      for (let s = 0; s < 10; s++) {
        if (parity === 0) { velFromA(p1); etaAtoB(p1); }
        else { velFromB(p1); etaBtoA(p1); }
        parity = 1 - parity;
      }
      p1.end();
      device.queue.submit([enc1.finish()]);

      writeUniform(dt, canvasW, canvasH, { x: 0, y: 0, strength: 0 });
      const enc2 = device.createCommandEncoder();
      const p2 = enc2.beginComputePass();
      for (let s = 0; s < 120; s++) {
        if (parity === 0) { velFromA(p2); etaAtoB(p2); }
        else { velFromB(p2); etaBtoA(p2); }
        parity = 1 - parity;
      }
      p2.end();
      device.queue.submit([enc2.finish()]);
    }
  }

  function stepAndRender(
    substeps: number,
    canvasW: number,
    canvasH: number,
    brush: { x: number; y: number; strength: number },
  ) {
    const dt = stableTimeStep(dx, params.gravity, Math.max(0.5, params.depthScale) * 1.15);
    writeUniform(dt, canvasW, canvasH, brush);
    const encoder = device.createCommandEncoder();
    if (substeps > 0) {
      const cpass = encoder.beginComputePass();
      for (let s = 0; s < substeps; s++) {
        if (parity === 0) { velFromA(cpass); etaAtoB(cpass); }
        else { velFromB(cpass); etaBtoA(cpass); }
        parity = 1 - parity;
      }
      cpass.end();
    }
    if (parity === 0) showA(encoder);
    else showB(encoder);
    device.queue.submit([encoder.finish()]);
  }

  return {
    nx,
    ny,
    dx,
    updateBed,
    clearAndWarmup,
    stepAndRender,
    dispose: local.dispose,
  };
}

export function createTestShallowKernel(gpu: ComputeContext) {
  return {
    velKernel: gpu.kernel('test swe vel', sweVelocityCode),
    etaKernel: gpu.kernel('test swe eta', sweHeightCode),
  };
}
