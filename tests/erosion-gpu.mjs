import {
  cpuErosionStep,
  createCpuErosionState,
  SIM_DT,
  slopeScaleForGrid,
  talusThreshold,
} from '../src/erosion/terrain.ts';
import { createTestErosionKernels } from '../src/erosion/solver.ts';

function writeSimUniform(buf, nx, ny, opts) {
  const u32 = new Uint32Array(buf);
  const f32 = new Float32Array(buf);
  u32[0] = nx;
  u32[1] = ny;
  f32[2] = SIM_DT;
  f32[3] = slopeScaleForGrid(nx);
  f32[4] = opts.rainRate;
  f32[5] = opts.erosionStrength;
  f32[6] = opts.thermalRate;
  f32[7] = opts.evaporation;
  f32[8] = talusThreshold(opts.talusAngleDeg ?? 38, nx);
  f32[9] = opts.openBoundary ? 1 : 0;
  f32[10] = 0;
  f32[11] = 1;
  f32[12] = 0;
  f32[13] = 0;
  f32[14] = 0.05;
  f32[15] = 0;
}

export async function checkErosion(gpu) {
  const { device } = gpu;
  const nx = 64;
  const ny = 64;
  const cells = nx * ny;
  const vec4Bytes = cells * 16;

  // Test 1: Closed-domain GPU vs CPU parity & exact mass conservation (8 steps)
  let cpu = createCpuErosionState('caldera', nx, ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const k = y * nx + x;
      const dx = x - 24;
      const dy = y - 26;
      cpu.water[k] += 0.09 * Math.exp(-(dx * dx + dy * dy) / 24);
    }
  }

  const initPacked = new Float32Array(cells * 4);
  let initialWater = 0;
  let initialSolid = 0;
  for (let k = 0; k < cells; k++) {
    initPacked[k * 4 + 0] = cpu.height[k];
    initPacked[k * 4 + 1] = cpu.water[k];
    initPacked[k * 4 + 2] = 0;
    initPacked[k * 4 + 3] = 0;
    initialWater += cpu.water[k];
    initialSolid += cpu.height[k];
  }

  const closedOpts = {
    rainRate: 0,
    erosionStrength: 1.35,
    thermalRate: 0.45,
    evaporation: 0,
    talusAngleDeg: 38,
    openBoundary: false,
  };
  for (let s = 0; s < 8; s++) {
    cpu = cpuErosionStep(cpu, closedOpts);
  }

  const uniBuf = gpu.buffer('test erosion uni', 64, GPUBufferUsage.UNIFORM);
  const cellsA = gpu.buffer('test erosion cellsA', vec4Bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const cellsB = gpu.buffer('test erosion cellsB', vec4Bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const fluxBuf = gpu.buffer('test erosion flux', vec4Bytes, GPUBufferUsage.STORAGE);
  const tfluxBuf = gpu.buffer('test erosion tflux', vec4Bytes, GPUBufferUsage.STORAGE);
  const readBuf = gpu.buffer('test erosion read', vec4Bytes, GPUBufferUsage.MAP_READ);

  const uniRaw = new ArrayBuffer(64);
  writeSimUniform(uniRaw, nx, ny, closedOpts);
  device.queue.writeBuffer(uniBuf, 0, uniRaw);
  device.queue.writeBuffer(cellsA, 0, initPacked);
  device.queue.writeBuffer(cellsB, 0, initPacked);
  device.queue.writeBuffer(fluxBuf, 0, new Float32Array(cells * 4));
  device.queue.writeBuffer(tfluxBuf, 0, new Float32Array(cells * 4));

  const { fluxKernel, transportKernel } = createTestErosionKernels(gpu);
  const wgX = Math.ceil(nx / 16);
  const wgY = Math.ceil(ny / 16);
  const fluxA = fluxKernel([uniBuf, cellsA, fluxBuf, tfluxBuf], wgX, wgY);
  const stepAB = transportKernel([uniBuf, cellsA, fluxBuf, tfluxBuf, cellsB], wgX, wgY);
  const fluxB = fluxKernel([uniBuf, cellsB, fluxBuf, tfluxBuf], wgX, wgY);
  const stepBA = transportKernel([uniBuf, cellsB, fluxBuf, tfluxBuf, cellsA], wgX, wgY);

  const enc1 = device.createCommandEncoder();
  const pass1 = enc1.beginComputePass();
  for (let s = 0; s < 4; s++) {
    fluxA(pass1); stepAB(pass1);
    fluxB(pass1); stepBA(pass1);
  }
  pass1.end();
  enc1.copyBufferToBuffer(cellsA, 0, readBuf, 0, vec4Bytes);
  device.queue.submit([enc1.finish()]);

  await readBuf.mapAsync(GPUMapMode.READ);
  const gpuClosed = new Float32Array(readBuf.getMappedRange());

  let maxErr = 0;
  let gpuWater = 0;
  let gpuSolid = 0;
  for (let k = 0; k < cells; k++) {
    const h = gpuClosed[k * 4 + 0];
    const d = gpuClosed[k * 4 + 1];
    const s = gpuClosed[k * 4 + 2];
    const q = gpuClosed[k * 4 + 3];
    if (!Number.isFinite(h) || !Number.isFinite(d) || !Number.isFinite(s) || !Number.isFinite(q)) {
      readBuf.unmap();
      throw new Error(`水力侵蚀闭合测试出现 NaN/Inf (cell ${k})`);
    }
    if (h < 0 || d < 0 || s < 0) {
      readBuf.unmap();
      throw new Error(`水力侵蚀闭合测试出现负值: h=${h}, d=${d}, s=${s}`);
    }
    gpuWater += d;
    gpuSolid += h + s;
    maxErr = Math.max(
      maxErr,
      Math.abs(h - cpu.height[k]),
      Math.abs(d - cpu.water[k]),
      Math.abs(s - cpu.sediment[k]),
    );
  }
  readBuf.unmap();

  const waterDrift = Math.abs(gpuWater - initialWater);
  const solidDrift = Math.abs(gpuSolid - initialSolid);
  if (maxErr > 2e-5) throw new Error(`水力侵蚀 GPU/CPU 逐格误差超限: ${maxErr}`);
  if (waterDrift > 1e-3) throw new Error(`水力侵蚀水量不守恒: ΔW=${waterDrift}`);
  if (solidDrift > 1e-3) throw new Error(`水力侵蚀泥沙+基岩质量不守恒: ΔM=${solidDrift}`);

  // Test 2: Active rainfall & visible terrain carving stability (40 steps on alpine)
  const alpine = createCpuErosionState('alpine', nx, ny);
  const alpinePacked = new Float32Array(cells * 4);
  for (let k = 0; k < cells; k++) {
    alpinePacked[k * 4 + 0] = alpine.height[k];
    alpinePacked[k * 4 + 1] = 0;
    alpinePacked[k * 4 + 2] = 0;
    alpinePacked[k * 4 + 3] = 0;
  }
  writeSimUniform(uniRaw, nx, ny, {
    rainRate: 1.6,
    erosionStrength: 1.9,
    thermalRate: 0.45,
    evaporation: 0.015,
    talusAngleDeg: 38,
    openBoundary: true,
  });
  device.queue.writeBuffer(uniBuf, 0, uniRaw);
  device.queue.writeBuffer(cellsA, 0, alpinePacked);
  device.queue.writeBuffer(cellsB, 0, alpinePacked);
  device.queue.writeBuffer(fluxBuf, 0, new Float32Array(cells * 4));
  device.queue.writeBuffer(tfluxBuf, 0, new Float32Array(cells * 4));

  const enc2 = device.createCommandEncoder();
  const pass2 = enc2.beginComputePass();
  for (let s = 0; s < 20; s++) {
    fluxA(pass2); stepAB(pass2);
    fluxB(pass2); stepBA(pass2);
  }
  pass2.end();
  enc2.copyBufferToBuffer(cellsA, 0, readBuf, 0, vec4Bytes);
  device.queue.submit([enc2.finish()]);

  await readBuf.mapAsync(GPUMapMode.READ);
  const gpuCarved = new Float32Array(readBuf.getMappedRange());

  let maxErode = 0;
  let maxDeposit = 0;
  let totalRunoff = 0;
  for (let k = 0; k < cells; k++) {
    const h = gpuCarved[k * 4 + 0];
    const d = gpuCarved[k * 4 + 1];
    const s = gpuCarved[k * 4 + 2];
    const q = gpuCarved[k * 4 + 3];
    if (!Number.isFinite(h) || !Number.isFinite(d) || !Number.isFinite(s) || !Number.isFinite(q)) {
      readBuf.unmap();
      throw new Error(`降雨侵蚀测试出现 NaN/Inf (cell ${k})`);
    }
    const delta = h - alpine.height[k];
    if (-delta > maxErode) maxErode = -delta;
    if (delta > maxDeposit) maxDeposit = delta;
    totalRunoff += d;
  }
  readBuf.unmap();

  if (maxErode < 1e-3) throw new Error(`未观测到明显河谷下切侵蚀: maxErode=${maxErode}`);
  if (maxDeposit < 5e-4) throw new Error(`未观测到下游沉积堆积: maxDeposit=${maxDeposit}`);
  if (totalRunoff <= 0) throw new Error(`未观测到地表径流累积: totalRunoff=${totalRunoff}`);

  return `PASS · 水力侵蚀 8 步 GPU/CPU 误差 ${maxErr.toExponential(2)}，水量 ΔW=${waterDrift.toExponential(2)} / 固相 ΔM=${solidDrift.toExponential(2)}，40 步最大下切 ${maxErode.toFixed(4)} / 沉积 ${maxDeposit.toFixed(4)}`;
}
