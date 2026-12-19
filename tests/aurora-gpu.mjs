import { noiseTable } from '../src/gpu/noiseTable.ts';
import { auroraComputeCode, auroraCurtainCode, CURTAIN_SIZE } from '../src/aurora/shader.ts';

export async function checkAurora(gpu) {
  const { device } = gpu;
  const width = 32, height = 32;
  const noise = noiseTable(gpu);
  const uni = gpu.buffer('test aurora uni', 64, GPUBufferUsage.UNIFORM);
  const curtainMap = gpu.texture('test aurora curtain', CURTAIN_SIZE, CURTAIN_SIZE, 'rgba16float');
  const curtainSampler = device.createSampler({
    minFilter: 'linear', magFilter: 'linear',
    addressModeU: 'mirror-repeat', addressModeV: 'mirror-repeat',
  });
  const outTex = device.createTexture({
    label: 'test aurora hdr',
    size: [width, height],
    format: 'rgba16float',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
  });
  const readBuf = gpu.buffer('test aurora read', 256 * height, GPUBufferUsage.MAP_READ);
  const bake = gpu.kernel('test aurora curtain bake', auroraCurtainCode)(
    [uni, curtainMap, noise.texture, noise.sampler],
    CURTAIN_SIZE / 8,
    CURTAIN_SIZE / 8,
  );
  const dispatch = gpu.kernel('test aurora vol', auroraComputeCode)(
    [uni, outTex, curtainMap, curtainSampler, noise.texture, noise.sampler],
    width / 8,
    height / 8,
  );

  async function sampleMean(airglowOn, intensity) {
    const data = new Float32Array([
      0, 0.28, 0.52, 1.5,
      width, height, 32, 0,
      intensity, 1.1, 1.0, 0.0,
      airglowOn ? 1 : 0, 1.2, 1, 0,
    ]);
    device.queue.writeBuffer(uni, 0, data);
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    noise.prepare(pass);
    bake(pass);
    dispatch(pass);
    pass.end();
    enc.copyTextureToBuffer({ texture: outTex }, { buffer: readBuf, bytesPerRow: 256 }, [width, height]);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const u16 = new Uint16Array(readBuf.getMappedRange());
    const f16 = (h) => {
      const s = (h >> 15) ? -1 : 1;
      const e = (h >> 10) & 31;
      const m = h & 1023;
      if (e === 31) return NaN;
      if (e === 0) return s * Math.pow(2, -14) * (m / 1024);
      return s * Math.pow(2, e - 15) * (1 + m / 1024);
    };
    let sum = 0;
    for (let y = 0; y < height; y++) {
      const row = y * 128;
      for (let x = 0; x < width; x++) {
        const r = f16(u16[row + x * 4 + 0]);
        const g = f16(u16[row + x * 4 + 1]);
        const b = f16(u16[row + x * 4 + 2]);
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || r < 0 || g < 0 || b < 0) {
          readBuf.unmap();
          outTex.destroy();
          throw new Error(`极光体积积分出现非法像素值 (${r}, ${g}, ${b})`);
        }
        sum += r + g + b;
      }
    }
    readBuf.unmap();
    return sum / (width * height * 3);
  }

  const baseMean = await sampleMean(false, 1.0);
  const brightMean = await sampleMean(false, 2.0);
  const airglowMean = await sampleMean(true, 1.0);
  outTex.destroy();

  if (!(brightMean > baseMean * 1.45)) {
    throw new Error(`极光亮度增益未生效: ${baseMean.toFixed(4)} -> ${brightMean.toFixed(4)}`);
  }
  if (!(airglowMean > baseMean + 0.004)) {
    throw new Error(`高空辉光层未生效: ${baseMean.toFixed(4)} -> ${airglowMean.toFixed(4)}`);
  }
  return `PASS · 极光体积积分无非法值，亮度响应 ${baseMean.toFixed(3)} → ${brightMean.toFixed(3)}，高空辉光增量 +${(airglowMean - baseMean).toFixed(3)}`;
}
