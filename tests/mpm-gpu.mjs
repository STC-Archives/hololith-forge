import {
  FIXED_SCALE,
  GRID_CELLS,
  GRID_X,
  GRID_Y,
  GRID_Z,
  PARTICLE_COUNT,
  generateMpmParticles,
} from '../src/mpm/math.ts';
import { mpmClearCode, mpmG2PCode, mpmGridUpdateCode, mpmP2GCode } from '../src/mpm/solver.ts';

export async function checkMpm(gpu) {
  const { device } = gpu;
  const uni = gpu.buffer('test mpm uni', 64, GPUBufferUsage.UNIFORM);
  const particles = gpu.buffer('test mpm particles', PARTICLE_COUNT * 8 * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const gridData = gpu.buffer('test mpm grid interleaved', GRID_CELLS * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const gridVel = gpu.buffer('test mpm vel', GRID_CELLS * 16);

  const { posJp, velAux } = generateMpmParticles('snow');
  const init = new Float32Array(PARTICLE_COUNT * 32);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const b = i * 32;
    init.set([posJp[i * 4], posJp[i * 4 + 1], posJp[i * 4 + 2], 1], b);
    init.set([velAux[i * 4], velAux[i * 4 + 1], velAux[i * 4 + 2], 0], b + 4);
    init[b + 20] = 1; init[b + 25] = 1; init[b + 30] = 1;
  }
  device.queue.writeBuffer(particles, 0, init);

  const uData = new Float32Array([
    0.002, 9.8, 1.0, 0,
    0.75, -1, 0.5, 0,
    0, 0, 0, 0.4,
    PARTICLE_COUNT, 0, 0, 0,
  ]);
  device.queue.writeBuffer(uni, 0, uData);

  const clearPass = gpu.kernel('test mpm clear', mpmClearCode)([gridData], Math.ceil(GRID_CELLS / 256));
  const p2gPass = gpu.kernel('test mpm p2g', mpmP2GCode)([uni, particles, gridData], Math.ceil(PARTICLE_COUNT / 128));
  const gridPass = gpu.kernel('test mpm grid', mpmGridUpdateCode)([uni, gridData, gridVel], GRID_X / 4, GRID_Y / 4, GRID_Z / 4);
  const g2pPass = gpu.kernel('test mpm g2p', mpmG2PCode)([uni, particles, gridVel], Math.ceil(PARTICLE_COUNT / 128));

  const readGrid = gpu.buffer('test mpm grid read', GRID_CELLS * 16, GPUBufferUsage.MAP_READ);
  const readParticles = gpu.buffer('test mpm p read', PARTICLE_COUNT * 8 * 16, GPUBufferUsage.MAP_READ);

  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  clearPass(pass);
  p2gPass(pass);
  gridPass(pass);
  g2pPass(pass);
  pass.end();
  enc.copyBufferToBuffer(gridData, 0, readGrid, 0, GRID_CELLS * 16);
  enc.copyBufferToBuffer(particles, 0, readParticles, 0, PARTICLE_COUNT * 8 * 16);
  device.queue.submit([enc.finish()]);

  await readGrid.mapAsync(GPUMapMode.READ);
  await readParticles.mapAsync(GPUMapMode.READ);
  const gridArr = new Int32Array(readGrid.getMappedRange());
  let totalMass = 0;
  for (let i = 0; i < GRID_CELLS; i++) totalMass += gridArr[i * 4];
  totalMass /= FIXED_SCALE;

  const pArr = new Float32Array(readParticles.getMappedRange());
  let invalid = 0;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const b = i * 32;
    if (!Number.isFinite(pArr[b]) || !Number.isFinite(pArr[b + 1]) || !Number.isFinite(pArr[b + 2]) ||
        !Number.isFinite(pArr[b + 4]) || !Number.isFinite(pArr[b + 5]) || !Number.isFinite(pArr[b + 6])) {
      invalid++;
    }
  }
  readGrid.unmap();
  readParticles.unmap();

  const relErr = Math.abs(totalMass - PARTICLE_COUNT) / PARTICLE_COUNT;
  if (invalid > 0) throw new Error(`MPM 单步后出现 ${invalid} 个非法粒子值`);
  if (relErr > 0.005) throw new Error(`MPM P2G 质量不守恒: ${totalMass.toFixed(1)} vs ${PARTICLE_COUNT}`);
  return `PASS · MLS-MPM P2G 质量守恒误差 ${(relErr * 100).toFixed(4)}%，${PARTICLE_COUNT} 粒子无 NaN/Inf`;
}
