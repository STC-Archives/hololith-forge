import {
  SVO_VOXEL_CAPACITY,
  VoxelMat,
  buildOctreeFromVoxels,
  packMaterialLeaf,
} from '../src/svo/octree.ts';
import { SVO_UNIFORM_FLOATS, svoRaytraceCode } from '../src/svo/renderer.ts';

function decodeF16(h) {
  const s = (h >> 15) ? -1 : 1;
  const e = (h >> 10) & 31;
  const m = h & 1023;
  if (e === 31) return NaN;
  if (e === 0) return s * Math.pow(2, -14) * (m / 1024);
  return s * Math.pow(2, e - 15) * (1 + m / 1024);
}

export async function checkSvo(gpu) {
  const { device } = gpu;
  const width = 32, height = 32;

  // Deterministic 128³ test scene: sunlit sandstone floor + overhanging shadow canopy
  const grid = new Uint32Array(SVO_VOXEL_CAPACITY);
  const sand = packMaterialLeaf(VoxelMat.Sandstone, 1.0);
  for (let z = 20; z <= 108; z++) {
    for (let y = 20; y <= 26; y++) {
      for (let x = 20; x <= 108; x++) {
        grid[(z << 14) | (y << 7) | x] = sand;
      }
    }
  }
  // Overhang positioned along +X/+Y sun ray above the floor center (64, 26, 64)
  for (let z = 44; z <= 84; z++) {
    for (let y = 52; y <= 60; y++) {
      for (let x = 72; x <= 104; x++) {
        grid[(z << 14) | (y << 7) | x] = sand;
      }
    }
  }

  const octree = buildOctreeFromVoxels(grid);
  const uni = gpu.buffer('test svo uni', SVO_UNIFORM_FLOATS * 4, GPUBufferUsage.UNIFORM);
  const nodeBuf = gpu.buffer(
    'test svo nodes',
    Math.max(65536, octree.bufferLength + 16384) * 4,
    GPUBufferUsage.STORAGE,
  );
  device.queue.writeBuffer(nodeBuf, 0, octree.nodes, 0, octree.bufferLength);

  const outTex = device.createTexture({
    label: 'test svo hdr',
    size: [width, height],
    format: 'rgba16float',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
  });
  const readBuf = gpu.buffer('test svo read', 256 * height, GPUBufferUsage.MAP_READ);
  const dispatch = gpu.kernel('test svo trace', svoRaytraceCode)(
    [uni, nodeBuf, outTex],
    width / 8,
    height / 8,
  );

  // Camera at voxel (24, 54, 64) -> world (-0.625, -0.15625, 0) looking at floor (64, 26, 64) -> (0, -0.59375, 0)
  const eye = [-0.625, -0.15625, 0.0];
  const rawFwd = [0.625, -0.4375, 0.0];
  const fLen = Math.hypot(rawFwd[0], rawFwd[1], rawFwd[2]);
  const fwd = rawFwd.map(v => v / fLen);
  // right = normalize(cross(fwd, up))
  const right = [0.0, 0.0, 1.0];
  const up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];
  const sunRaw = [0.68, 0.73, 0.0];
  const sLen = Math.hypot(sunRaw[0], sunRaw[1], sunRaw[2]);
  const sun = sunRaw.map(v => v / sLen);

  async function renderFrame(viewMode, shadows) {
    const data = new Float32Array(SVO_UNIFORM_FLOATS);
    data.set([
      eye[0], eye[1], eye[2], viewMode,
      fwd[0], fwd[1], fwd[2], 0.42,
      right[0], right[1], right[2], 1.0,
      up[0], up[1], up[2], shadows ? 1 : 0,
      sun[0], sun[1], sun[2], Math.asin(sun[1]),
      width, height, 1.15, 0.0,
    ]);
    device.queue.writeBuffer(uni, 0, data);

    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    dispatch(pass);
    pass.end();
    enc.copyTextureToBuffer({ texture: outTex }, { buffer: readBuf, bytesPerRow: 256 }, [width, height]);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const u16 = new Uint16Array(readBuf.getMappedRange());

    const pixels = new Float32Array(width * height * 3);
    for (let y = 0; y < height; y++) {
      const row = y * 128;
      for (let x = 0; x < width; x++) {
        const r = decodeF16(u16[row + x * 4 + 0]);
        const g = decodeF16(u16[row + x * 4 + 1]);
        const b = decodeF16(u16[row + x * 4 + 2]);
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || r < 0 || g < 0 || b < 0) {
          readBuf.unmap();
          outTex.destroy();
          throw new Error(`SVO 光线追踪出现非法像素 (${r}, ${g}, ${b})`);
        }
        const i = (y * width + x) * 3;
        pixels[i] = r;
        pixels[i + 1] = g;
        pixels[i + 2] = b;
      }
    }
    readBuf.unmap();
    return pixels;
  }

  const centerPatchMean = (px) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = 13; y <= 18; y++) {
      for (let x = 13; x <= 18; x++) {
        const i = (y * width + x) * 3;
        r += px[i]; g += px[i + 1]; b += px[i + 2];
        n++;
      }
    }
    return { r: r / n, g: g / n, b: b / n, lum: (r + g + b) / (n * 3) };
  };

  // 1. Verify Normal+AO mode hits the +Y floor face cleanly (green > red & blue)
  const normalPx = await renderFrame(3, false);
  const nCenter = centerPatchMean(normalPx);
  if (!(nCenter.g > nCenter.r + 0.25 && nCenter.g > nCenter.b + 0.25)) {
    outTex.destroy();
    throw new Error(`SVO 中心射线未命中 +Y 顶面: rgb=(${nCenter.r.toFixed(3)}, ${nCenter.g.toFixed(3)}, ${nCenter.b.toFixed(3)})`);
  }

  // 2. Verify soft shadow toggle reduces luminance under the overhang
  const unshadowed = centerPatchMean(await renderFrame(0, false));
  const shadowed = centerPatchMean(await renderFrame(0, true));
  if (!(unshadowed.lum > shadowed.lum * 1.4)) {
    outTex.destroy();
    throw new Error(`SVO 软阴影开关未显著影响亮度: unshadowed=${unshadowed.lum.toFixed(4)} shadowed=${shadowed.lum.toFixed(4)}`);
  }

  // 3. Verify step-count heatmap stays bounded and valid
  const heatPx = await renderFrame(1, false);
  let maxHeat = 0;
  for (let i = 0; i < heatPx.length; i++) {
    if (heatPx[i] > maxHeat) maxHeat = heatPx[i];
  }
  if (!(maxHeat > 0.05 && maxHeat <= 1.05)) {
    outTex.destroy();
    throw new Error(`SVO 步进热图值越界: max=${maxHeat.toFixed(4)}`);
  }

  // 4. Carve a crater right through the center floor slab and incrementally upload dirty SVO ranges
  const carved = octree.carveSphere(64, 24, 64, 12);
  if (!carved.upload || carved.removed === 0) {
    outTex.destroy();
    throw new Error('SVO 测试凿刻未移除体素');
  }
  if (carved.upload.fullUpload) {
    device.queue.writeBuffer(nodeBuf, 0, octree.nodes, 0, octree.bufferLength);
  } else {
    for (const r of carved.upload.ranges) {
      if (r.length > 0) {
        device.queue.writeBuffer(nodeBuf, r.offset * 4, octree.nodes, r.offset, r.length);
      }
    }
  }
  const afterCarveNormal = centerPatchMean(await renderFrame(3, false));
  outTex.destroy();

  // After blasting through the 7-voxel thick floor, center rays pass through into sky (much darker than +Y normal)
  if (!(afterCarveNormal.g < nCenter.g - 0.35)) {
    throw new Error(`SVO 增量凿刻未穿透底板: beforeG=${nCenter.g.toFixed(3)} afterG=${afterCarveNormal.g.toFixed(3)}`);
  }

  return `PASS · SVO 命中 +Y 法线 (${nCenter.g.toFixed(2)})，软阴影 ${unshadowed.lum.toFixed(3)} → ${shadowed.lum.toFixed(3)}，步进热图峰值 ${maxHeat.toFixed(2)}，增量凿刻穿透生效`;
}
