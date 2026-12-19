import {
  HEAD_CENTER,
  HEAD_RADIUS,
  POINTS_PER_STRAND,
  STRAND_COUNT,
  TOTAL_VERTICES,
  generateHairStrands,
} from '../src/hair/strands.ts';
import { hairSimCode } from '../src/hair/solver.ts';

export async function checkHair(gpu) {
  const { device } = gpu;
  const data = generateHairStrands('silk');
  const posBytes = TOTAL_VERTICES * 16;

  const simUniform = gpu.buffer('test hair uni', 80, GPUBufferUsage.UNIFORM);
  const positions = gpu.buffer('test hair pos', posBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const prevPositions = gpu.buffer('test hair prev', posBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const restLocal = gpu.buffer('test hair restLocal', posBytes);
  const rootFrames = gpu.buffer('test hair rootFrames', STRAND_COUNT * 32);
  const tangents = gpu.buffer('test hair tangents', posBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);

  device.queue.writeBuffer(positions, 0, data.positions);
  device.queue.writeBuffer(prevPositions, 0, data.prevPositions);
  device.queue.writeBuffer(restLocal, 0, data.restLocal);
  device.queue.writeBuffer(rootFrames, 0, data.rootFrames);

  const simPass = gpu.kernel('test hair xpbd', hairSimCode)(
    [simUniform, positions, prevPositions, restLocal, rootFrames, tangents],
    Math.ceil(STRAND_COUNT / 64),
  );

  // Run 16 frames with strong gravity, turbulent wind, and pointer comb impulse
  const steps = 16;
  const dt = 0.014;
  for (let s = 0; s < steps; s++) {
    const uData = new Float32Array([
      dt, 9.8, 0.55, 0.96,
      1.8, s * dt, 0, STRAND_COUNT,
      0.8, 0.25, 1.8, s < 4 ? 1.0 : 0.0,
      -0.4, -0.1, -0.91, 0.40,
      14.0, 6.0, -4.0, 0,
    ]);
    device.queue.writeBuffer(simUniform, 0, uData);
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    simPass(pass);
    pass.end();
    device.queue.submit([enc.finish()]);
  }

  const readPos = gpu.buffer('test hair pos read', posBytes, GPUBufferUsage.MAP_READ);
  const readTan = gpu.buffer('test hair tan read', posBytes, GPUBufferUsage.MAP_READ);
  const copyEnc = device.createCommandEncoder();
  copyEnc.copyBufferToBuffer(positions, 0, readPos, 0, posBytes);
  copyEnc.copyBufferToBuffer(tangents, 0, readTan, 0, posBytes);
  device.queue.submit([copyEnc.finish()]);

  await readPos.mapAsync(GPUMapMode.READ);
  await readTan.mapAsync(GPUMapMode.READ);
  const posArr = new Float32Array(readPos.getMappedRange());
  const tanArr = new Float32Array(readTan.getMappedRange());

  let invalid = 0;
  let maxRootDrift = 0;
  let maxRelLenErr = 0;
  let maxHeadPenetration = 0;
  let maxTipMotion = 0;
  let maxSpeed = 0;
  let bendDotSum = 0;
  let bendDotCount = 0;

  for (let s = 0; s < STRAND_COUNT; s++) {
    const base = s * POINTS_PER_STRAND;
    const r0 = base * 4;
    const rootDrift = Math.hypot(
      posArr[r0 + 0] - data.positions[r0 + 0],
      posArr[r0 + 1] - data.positions[r0 + 1],
      posArr[r0 + 2] - data.positions[r0 + 2],
    );
    if (rootDrift > maxRootDrift) maxRootDrift = rootDrift;

    for (let i = 0; i < POINTS_PER_STRAND; i++) {
      const o = (base + i) * 4;
      const x = posArr[o + 0];
      const y = posArr[o + 1];
      const z = posArr[o + 2];
      const tx = tanArr[o + 0];
      const ty = tanArr[o + 1];
      const tz = tanArr[o + 2];
      const spd = tanArr[o + 3];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) ||
          !Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz) || !Number.isFinite(spd)) {
        invalid++;
        continue;
      }
      if (spd > maxSpeed) maxSpeed = spd;

      const headDist = Math.hypot(x - HEAD_CENTER[0], y - HEAD_CENTER[1], z - HEAD_CENTER[2]);
      const pen = HEAD_RADIUS - headDist;
      if (pen > maxHeadPenetration) maxHeadPenetration = pen;

      if (i > 0) {
        const pPrev = (base + i - 1) * 4;
        const dx = x - posArr[pPrev + 0];
        const dy = y - posArr[pPrev + 1];
        const dz = z - posArr[pPrev + 2];
        const segLen = Math.hypot(dx, dy, dz);
        const restL = data.prevPositions[o + 3];
        const relErr = Math.abs(segLen - restL) / Math.max(1e-5, restL);
        if (relErr > maxRelLenErr) maxRelLenErr = relErr;

        if (i >= 2 && segLen > 1e-5) {
          const pPrev2 = (base + i - 2) * 4;
          const dx0 = posArr[pPrev + 0] - posArr[pPrev2 + 0];
          const dy0 = posArr[pPrev + 1] - posArr[pPrev2 + 1];
          const dz0 = posArr[pPrev + 2] - posArr[pPrev2 + 2];
          const len0 = Math.hypot(dx0, dy0, dz0);
          if (len0 > 1e-5) {
            bendDotSum += (dx * dx0 + dy * dy0 + dz * dz0) / (segLen * len0);
            bendDotCount++;
          }
        }
      }
      if (i === POINTS_PER_STRAND - 1) {
        const motion = Math.hypot(x - data.positions[o + 0], y - data.positions[o + 1], z - data.positions[o + 2]);
        if (motion > maxTipMotion) maxTipMotion = motion;
      }
    }
  }

  readPos.unmap();
  readTan.unmap();

  const avgBendCos = bendDotCount > 0 ? bendDotSum / bendDotCount : 1;
  if (invalid > 0) throw new Error(`弹性发丝 GPU 求解后出现 ${invalid} 个 NaN/Inf 顶点`);
  if (maxRootDrift > 1e-5) throw new Error(`发根未固定，最大漂移 ${maxRootDrift.toExponential(2)}`);
  if (maxRelLenErr > 0.02) throw new Error(`发丝段长约束超差，最大相对误差 ${(maxRelLenErr * 100).toFixed(2)}%`);
  if (maxHeadPenetration > 2e-3) throw new Error(`发丝穿透头部球体碰撞体，最大穿透 ${maxHeadPenetration.toFixed(4)}`);
  if (maxTipMotion < 0.01) throw new Error(`发丝在外力下未产生运动，最大尖端位移 ${maxTipMotion.toFixed(4)}`);
  if (avgBendCos < 0.85) throw new Error(`发丝出现异常折角抖动，平均段间余弦 ${avgBendCos.toFixed(3)}`);
  if (maxSpeed > 4.5) throw new Error(`发丝速度发散，最大速度 ${maxSpeed.toFixed(2)} m/s`);

  return `PASS · 弹性发丝 XPBD ${STRAND_COUNT} 根 (${TOTAL_VERTICES} 顶点)：发根漂移 ${maxRootDrift.toExponential(1)}，段长误差 ${(maxRelLenErr * 100).toFixed(3)}%，平滑度 ${avgBendCos.toFixed(3)}，无 NaN/Inf`;
}
