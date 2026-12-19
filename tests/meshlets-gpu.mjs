import { buildMeshletScene, evaluateMeshletCulling, extractFrustumPlanes } from '../src/meshlets/builder.ts';
import { meshletCullCode } from '../src/meshlets/pipeline.ts';

export async function checkMeshlets(gpu) {
  const { device } = gpu;
  const scene = buildMeshletScene('archway');
  const count = scene.meshlets.length;

  // Orthographic-like view-projection covering the scene from front-right
  const vp = [
    0.1, 0, 0, 0,
    0, 0.14, 0, 0,
    0, 0, -0.025, 0,
    0, -0.45, 0.5, 1,
  ];
  const planes = extractFrustumPlanes(vp);
  const eye = [12, 6, 18];
  const projScale = 640;
  const errorThreshold = 2.4;

  const expected = evaluateMeshletCulling(scene.meshlets, {
    planes, eye, projScale, errorThreshold,
    autoLod: true, fixedLod: 0, frustumCull: true, backfaceCull: true,
  });

  const uni = gpu.buffer('test meshlet uni', 144, GPUBufferUsage.UNIFORM);
  const uData = new Float32Array(36);
  for (let i = 0; i < 6; i++) {
    uData[i * 4 + 0] = planes[i].nx;
    uData[i * 4 + 1] = planes[i].ny;
    uData[i * 4 + 2] = planes[i].nz;
    uData[i * 4 + 3] = planes[i].d;
  }
  uData.set([eye[0], eye[1], eye[2], projScale, errorThreshold, 1, 0, 1, 1, count, 0, 0], 24);
  device.queue.writeBuffer(uni, 0, uData);

  const descBuf = gpu.buffer('test meshlet desc', scene.descriptors.byteLength);
  device.queue.writeBuffer(descBuf, 0, scene.descriptors);
  const flagsBuf = gpu.buffer('test meshlet flags', count * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const statsBuf = gpu.buffer('test meshlet stats', 32, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  device.queue.writeBuffer(statsBuf, 0, new Uint32Array(8));

  const readFlags = gpu.buffer('test meshlet flags read', count * 4, GPUBufferUsage.MAP_READ);
  const readStats = gpu.buffer('test meshlet stats read', 32, GPUBufferUsage.MAP_READ);

  const dispatch = gpu.kernel('test meshlet cull', meshletCullCode)(
    [uni, descBuf, flagsBuf, statsBuf], Math.ceil(count / 64),
  );
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  dispatch(pass);
  pass.end();
  enc.copyBufferToBuffer(flagsBuf, 0, readFlags, 0, count * 4);
  enc.copyBufferToBuffer(statsBuf, 0, readStats, 0, 32);
  device.queue.submit([enc.finish()]);

  await readFlags.mapAsync(GPUMapMode.READ);
  await readStats.mapAsync(GPUMapMode.READ);
  const gpuFlags = new Uint32Array(readFlags.getMappedRange());
  const gpuStats = new Uint32Array(readStats.getMappedRange());
  let mismatches = 0;
  for (let i = 0; i < count; i++) {
    if (gpuFlags[i] !== expected.flags[i]) mismatches++;
  }
  const summary = `可见 ${gpuStats[0]} 簇 / ${gpuStats[6]} 面，背面剔除 ${gpuStats[5]}，视锥剔除 ${gpuStats[4]}`;
  readFlags.unmap();
  readStats.unmap();

  if (mismatches > 1) {
    throw new Error(`GPU 与 CPU Meshlet 剔除存在 ${mismatches} 处差异（${summary}）`);
  }
  return `PASS · Meshlet 剔除与 LOD 割集与 CPU 一致（差异 ${mismatches}/${count}，${summary}）`;
}
