import { BEAM_WAVELENGTHS, CAUSTIC_RES, PHOTON_COUNT } from '../src/spectral/optics.ts';
import { spectralBeamsCode, spectralClearCode, spectralTracePhotonsCode } from '../src/spectral/pipeline.ts';

export async function checkSpectral(gpu) {
  const { device } = gpu;
  const uni = gpu.buffer('test spectral uni', 112, GPUBufferUsage.UNIFORM);
  const segs = gpu.buffer('test spectral segs', BEAM_WAVELENGTHS * 3 * 48, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const totalPixels = CAUSTIC_RES * CAUSTIC_RES;
  const floorR = gpu.buffer('test sp R', totalPixels * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const floorG = gpu.buffer('test sp G', totalPixels * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const floorB = gpu.buffer('test sp B', totalPixels * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);

  const readSegs = gpu.buffer('test sp segs read', BEAM_WAVELENGTHS * 3 * 48, GPUBufferUsage.MAP_READ);
  const readR = gpu.buffer('test sp R read', totalPixels * 4, GPUBufferUsage.MAP_READ);
  const readB = gpu.buffer('test sp B read', totalPixels * 4, GPUBufferUsage.MAP_READ);

  const clearPass = gpu.kernel('test sp clear', spectralClearCode)([floorR, floorG, floorB], Math.ceil(totalPixels / 256));
  const beamPass = gpu.kernel('test sp beams', spectralBeamsCode)([uni, segs], 1);
  const photonPass = gpu.kernel('test sp photons', spectralTracePhotonsCode)([uni, floorR, floorG, floorB], Math.ceil(PHOTON_COUNT / 128));

  async function run(dispScale) {
    const data = new Float32Array(28);
    data[3] = 0; // prism
    data[15] = dispScale;
    data[16] = 0; // prismAngleDeg = 0
    data[17] = (-20 * Math.PI) / 180; // minimum-deviation incidence angle
    data[18] = 1.52;
    data[19] = 0.026;
    data[20] = 1;
    data[21] = 1.35;
    data[22] = 7;
    data[23] = 1;
    device.queue.writeBuffer(uni, 0, data);

    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    clearPass(pass);
    beamPass(pass);
    photonPass(pass);
    pass.end();
    enc.copyBufferToBuffer(segs, 0, readSegs, 0, segs.size);
    enc.copyBufferToBuffer(floorR, 0, readR, 0, floorR.size);
    enc.copyBufferToBuffer(floorB, 0, readB, 0, floorB.size);
    device.queue.submit([enc.finish()]);

    await Promise.all([readSegs.mapAsync(GPUMapMode.READ), readR.mapAsync(GPUMapMode.READ), readB.mapAsync(GPUMapMode.READ)]);
    const segArr = new Float32Array(readSegs.getMappedRange());
    // Compare exit direction (segment 2) of shortest vs longest wavelength
    const exitDir = (i) => {
      const base = (i * 3 + 2) * 12;
      const dx = segArr[base + 4] - segArr[base + 0];
      const dy = segArr[base + 5] - segArr[base + 1];
      const dz = segArr[base + 6] - segArr[base + 2];
      const l = Math.hypot(dx, dy, dz) || 1;
      return [dx / l, dy / l, dz / l];
    };
    const d0 = exitDir(0);
    const dLast = exitDir(BEAM_WAVELENGTHS - 1);
    const spread = Math.hypot(d0[0] - dLast[0], d0[1] - dLast[1], d0[2] - dLast[2]);

    const rArr = new Uint32Array(readR.getMappedRange());
    const bArr = new Uint32Array(readB.getMappedRange());
    let sumR = 0, sumB = 0;
    for (let i = 0; i < totalPixels; i++) {
      sumR += rArr[i];
      sumB += bArr[i];
    }
    readSegs.unmap();
    readR.unmap();
    readB.unmap();
    return { spread, sumR, sumB };
  }

  const mono = await run(0);
  const disp = await run(1.5);
  if (mono.spread > 1e-4) throw new Error(`单色模式下出射光谱仍有分离: ${mono.spread}`);
  if (!(disp.spread > 0.04)) throw new Error(`色散模式下棱镜未分离光谱: ${disp.spread}`);
  if (!(disp.sumR > 0 && disp.sumB > 0)) throw new Error(`光子焦散累积为空: R=${disp.sumR}, B=${disp.sumB}`);
  return `PASS · 光谱棱镜单色角差 ${mono.spread.toFixed(5)}，色散展开 ${disp.spread.toFixed(3)}，焦散光子 R=${disp.sumR} B=${disp.sumB}`;
}
