import { covariance3D, depthSortKey, projectGaussian2D } from '../src/splats/math.ts';
import { createRadixSort16 } from '../src/splats/radixSort.ts';
import { projectShader } from '../src/splats/pipeline.ts';

export async function checkSplats(gpu) {
  const { device } = gpu;
  const count = 4096;

  // 1. Verify GPU 16-bit radix sort preserves exact ascending order and stability.
  const keysIn = Uint32Array.from({ length: count }, (_, i) => ((i * 2654435761) >>> 16) & 0xffff);
  const valsIn = Uint32Array.from({ length: count }, (_, i) => i);
  const keysBuf = gpu.buffer('test keys', count * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const valsBuf = gpu.buffer('test vals', count * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  device.queue.writeBuffer(keysBuf, 0, keysIn);
  device.queue.writeBuffer(valsBuf, 0, valsIn);

  const sorter = createRadixSort16(gpu, count, keysBuf, valsBuf);
  const readK = gpu.buffer('read keys', count * 4, GPUBufferUsage.MAP_READ);
  const readV = gpu.buffer('read vals', count * 4, GPUBufferUsage.MAP_READ);
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  sorter.dispatch(pass);
  pass.end();
  enc.copyBufferToBuffer(keysBuf, 0, readK, 0, count * 4);
  enc.copyBufferToBuffer(valsBuf, 0, readV, 0, count * 4);
  device.queue.submit([enc.finish()]);
  await Promise.all([readK.mapAsync(GPUMapMode.READ), readV.mapAsync(GPUMapMode.READ)]);
  const gotK = new Uint32Array(readK.getMappedRange());
  const gotV = new Uint32Array(readV.getMappedRange());

  const expected = Array.from({ length: count }, (_, i) => i).sort((a, b) => (keysIn[a] - keysIn[b]) || (a - b));
  for (let i = 0; i < count; i++) {
    if (gotK[i] !== keysIn[expected[i]] || gotV[i] !== expected[i]) {
      throw new Error(`GPU 基数排序第 ${i} 项不一致: 期望 (${keysIn[expected[i]]}, ${expected[i]})，实际 (${gotK[i]}, ${gotV[i]})`);
    }
  }
  readK.unmap();
  readV.unmap();

  // 2. Verify GPU EWA 3D->2D projection & depth sort key against CPU math.
  const nProj = 16;
  const splatData = new Float32Array(nProj * 16);
  for (let i = 0; i < nProj; i++) {
    const o = i * 16;
    const angle = i * 0.41;
    splatData[o + 0] = Math.cos(angle) * 0.8;
    splatData[o + 1] = Math.sin(angle * 1.3) * 0.5;
    splatData[o + 2] = (i - 8) * 0.12;
    splatData[o + 3] = 0.85;
    splatData[o + 4] = 0.7; splatData[o + 5] = 0.5; splatData[o + 6] = 0.3; splatData[o + 7] = 0.5;
    splatData[o + 8] = 0.08; splatData[o + 9] = 0.03; splatData[o + 10] = 0.006; splatData[o + 11] = 0;
    const qa = i * 0.25;
    splatData[o + 12] = Math.sin(qa) * 0.6;
    splatData[o + 13] = Math.sin(qa) * 0.8;
    splatData[o + 14] = 0;
    splatData[o + 15] = Math.cos(qa);
  }
  const view = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, -4.5, 1,
  ]);
  const width = 1280, height = 800, fx = 860, fy = 860;
  const params = new Float32Array(32);
  params.set(view, 0);
  params.set([width, height, fx, fy, 0, 0, 4.5, 1, 1, 2.8, 1, 0, 0, 0, 0, 1], 16);

  const pBuf = gpu.buffer('proj params', 128, GPUBufferUsage.UNIFORM);
  const sBuf = gpu.buffer('proj splats', splatData.byteLength, GPUBufferUsage.STORAGE);
  const outBuf = gpu.buffer('proj out', nProj * 48, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const kBuf = gpu.buffer('proj keys', nProj * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const vBuf = gpu.buffer('proj vals', nProj * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  device.queue.writeBuffer(pBuf, 0, params);
  device.queue.writeBuffer(sBuf, 0, splatData);

  const kernel = gpu.kernel('test splat project', projectShader);
  const run = kernel([pBuf, sBuf, outBuf, kBuf, vBuf], 1);
  const readOut = gpu.buffer('read proj', nProj * 48, GPUBufferUsage.MAP_READ);
  const readPK = gpu.buffer('read pkeys', nProj * 4, GPUBufferUsage.MAP_READ);
  const enc2 = device.createCommandEncoder();
  const p2 = enc2.beginComputePass();
  run(p2);
  p2.end();
  enc2.copyBufferToBuffer(outBuf, 0, readOut, 0, nProj * 48);
  enc2.copyBufferToBuffer(kBuf, 0, readPK, 0, nProj * 4);
  device.queue.submit([enc2.finish()]);
  await Promise.all([readOut.mapAsync(GPUMapMode.READ), readPK.mapAsync(GPUMapMode.READ)]);
  const projF32 = new Float32Array(readOut.getMappedRange());
  const projK = new Uint32Array(readPK.getMappedRange());

  let maxAxisErr = 0;
  for (let i = 0; i < nProj; i++) {
    const o = i * 16;
    const cov = covariance3D(
      splatData[o + 12], splatData[o + 13], splatData[o + 14], splatData[o + 15],
      splatData[o + 8], splatData[o + 9], splatData[o + 10], true,
    );
    const cpu = projectGaussian2D(
      splatData[o], splatData[o + 1], splatData[o + 2], cov, view, fx, fy, width, height,
    );
    const po = i * 12;
    const gx = projF32[po + 4] * width * 0.5;
    const gy = projF32[po + 5] * height * 0.5;
    const cpuLen = Math.hypot(cpu.axisAX, cpu.axisAY);
    const gpuLen = Math.hypot(gx, gy);
    maxAxisErr = Math.max(maxAxisErr, Math.abs(cpuLen - gpuLen));
    const expectedKey = depthSortKey(cpu.depth);
    if (Math.abs(projK[i] - expectedKey) > 1) {
      throw new Error(`高斯深度键不一致: 期望 ${expectedKey}，实际 ${projK[i]}`);
    }
  }
  readOut.unmap();
  readPK.unmap();
  if (maxAxisErr > 0.02) throw new Error(`高斯二维主轴投影误差过大: ${maxAxisErr.toFixed(4)} px`);
  return `PASS · 高斯泼溅 16 位 GPU 基数排序 (${count} 项稳定一致) 与 EWA 投影最大误差 ${maxAxisErr.toFixed(4)} px`;
}
