import { buildBathymetryField, cpuShallowStep, stableTimeStep } from '../src/shallow/bathymetry.ts';
import { createTestShallowKernel } from '../src/shallow/solver.ts';

export async function checkShallowWater(gpu) {
  const { device } = gpu;
  const nx = 64, ny = 48, cells = nx * ny, bytes = cells * 4;
  const bed = buildBathymetryField('archipelago', nx, ny, 1.0);
  const eta0 = new Float32Array(cells);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (bed[k] < -0.05) {
        const dx = i - 16, dy = j - 24;
        eta0[k] = 0.14 * Math.exp(-(dx * dx + dy * dy) / 12);
      }
    }
  }

  const dx = 1 / Math.min(nx, ny);
  const dt = stableTimeStep(dx, 1.0, 1.0);

  // CPU reference for 4 closed-domain undamped steps
  let cpuEta = eta0.slice();
  let cpuU = new Float32Array(cells);
  let cpuV = new Float32Array(cells);
  for (let s = 0; s < 4; s++) {
    ({ eta: cpuEta, u: cpuU, v: cpuV } = cpuShallowStep(nx, ny, bed, cpuEta, cpuU, cpuV, dt, dx, 1.0, 0.0));
  }

  // GPU exact comparison with openEdge=0, wavemaker=0, damping=0
  const raw = new ArrayBuffer(80);
  const u32 = new Uint32Array(raw);
  const f32 = new Float32Array(raw);
  u32[0] = nx; u32[1] = ny;
  f32[2] = dt; f32[3] = dx;
  f32[4] = 1.0; f32[5] = 0.0;
  f32[6] = 6.0; f32[7] = 0.0;
  f32[8] = 0.0; f32[9] = 0.0; // wavemaker=0, openEdge=0

  const uniformBuf = gpu.buffer('test swe uni', 80, GPUBufferUsage.UNIFORM);
  const bedBuf = gpu.buffer('test swe bed', bytes, GPUBufferUsage.STORAGE);
  const etaA = gpu.buffer('test swe etaA', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const etaB = gpu.buffer('test swe etaB', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const velU = gpu.buffer('test swe u', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const velV = gpu.buffer('test swe v', bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const stateBuf = gpu.buffer('test swe state', 16, GPUBufferUsage.STORAGE);
  device.queue.writeBuffer(uniformBuf, 0, raw);
  device.queue.writeBuffer(bedBuf, 0, bed);
  device.queue.writeBuffer(etaA, 0, eta0);
  device.queue.writeBuffer(velU, 0, new Float32Array(cells));
  device.queue.writeBuffer(velV, 0, new Float32Array(cells));
  device.queue.writeBuffer(stateBuf, 0, new Float32Array(4));

  const { velKernel, etaKernel } = createTestShallowKernel(gpu);
  const wgX = Math.ceil(nx / 16), wgY = Math.ceil(ny / 16);
  const velA = velKernel([uniformBuf, bedBuf, etaA, velU, velV, stateBuf], wgX, wgY);
  const stepAB = etaKernel([uniformBuf, bedBuf, etaA, velU, velV, stateBuf, etaB], wgX, wgY);
  const velB = velKernel([uniformBuf, bedBuf, etaB, velU, velV, stateBuf], wgX, wgY);
  const stepBA = etaKernel([uniformBuf, bedBuf, etaB, velU, velV, stateBuf, etaA], wgX, wgY);

  const readEta = gpu.buffer('test swe read', bytes, GPUBufferUsage.MAP_READ);
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  for (let s = 0; s < 2; s++) {
    velA(pass); stepAB(pass);
    velB(pass); stepBA(pass);
  }
  pass.end();
  enc.copyBufferToBuffer(etaA, 0, readEta, 0, bytes);
  device.queue.submit([enc.finish()]);
  await readEta.mapAsync(GPUMapMode.READ);
  const gpuEta = new Float32Array(readEta.getMappedRange());

  let maxErr = 0, mass0 = 0, mass1 = 0;
  for (let k = 0; k < cells; k++) {
    mass0 += eta0[k];
    mass1 += gpuEta[k];
    maxErr = Math.max(maxErr, Math.abs(gpuEta[k] - cpuEta[k]));
    if (bed[k] >= -1e-4 && gpuEta[k] !== 0) {
      throw new Error(`干岛屿单元 ${k} 发生渗水: ${gpuEta[k]}`);
    }
  }
  readEta.unmap();
  if (maxErr > 1e-5) throw new Error(`浅水方程 GPU/CPU 最大误差超限: ${maxErr}`);
  if (Math.abs(mass1 - mass0) > 1e-4) throw new Error(`浅水方程质量不守恒: Δm=${Math.abs(mass1 - mass0)}`);
  return `PASS · 浅水方程 4 步 GPU/CPU 逐格误差 ${maxErr.toExponential(2)}，总水体质量守恒 Δm=${Math.abs(mass1 - mass0).toExponential(2)}`;
}
