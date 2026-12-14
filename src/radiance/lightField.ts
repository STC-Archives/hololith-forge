import type { WebGPURenderer } from 'three/webgpu';
import { getGPU } from '../gpu/device';
import { jumpFlood } from '../gpu/jumpFlood';
import { pingPong } from '../gpu/pingPong';
import { cascadeLayout } from './layout';
import { compose, trace } from './shaders';

export function createLightField(renderer: WebGPURenderer, art: HTMLCanvasElement) {
  const gpu = getGPU(renderer);
  const { width, height } = art;
  const { device } = gpu;
  const mask = gpu.texture('Light canvas', width, height, 'rgba8unorm',
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT);
  const { nearest, update } = jumpFlood(gpu, mask);
  const params = gpu.uniform('Light field settings', new Array(12).fill(0));
  const history = gpu.texture('Secondary light', width / 2, height / 2, 'rgba16float',
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT);
  const levels = cascadeLayout(width, height).reverse();
  const atlas = pingPong(i => gpu.texture('Radiance ' + i, width / 2, height / 2, 'rgba16float',
    GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC));
  const run = gpu.kernel('Radiance cascades', trace);
  const passes = levels.map(({ side, near, far }, i) => {
    const info = gpu.uniform('Interval ' + i, [side, near, far, Number(i === 0)]);
    const dispatch = run([params, mask, nearest, atlas.read, history, atlas.write, info],
      width / 16, height / 16);
    atlas.swap();
    return dispatch;
  });
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const draw = gpu.screen('Radiance composite', compose, [params, mask, nearest, atlas.read, sampler]);
  let dirty = true;
  return {
    invalidate() { dirty = true; },
    render(settings: number[], paused: boolean) {
      const { queue } = device;
      const encoder = device.createCommandEncoder();
      queue.writeBuffer(params, 0, new Float32Array(settings));
      if (dirty) {
        queue.copyExternalImageToTexture({ source: art }, { texture: mask }, [width, height]);
        const pass = encoder.beginComputePass();
        update(pass);
        pass.end();
      }
      if (dirty || paused) {
        encoder.beginRenderPass({ colorAttachments: [{
          view: history.createView(), loadOp: 'clear', storeOp: 'store',
        }] }).end();
      }
      // The previous near field feeds a diffuse bounce. While paused,
      // evaluate that bounce immediately, so editing never needs playback.
      for (let i = 0; i < (paused ? 2 : 1); i++) {
        const pass = encoder.beginComputePass();
        for (const dispatch of passes) dispatch(pass);
        pass.end();
        encoder.copyTextureToTexture({ texture: atlas.read }, { texture: history }, [width / 2, height / 2]);
      }
      draw(encoder);
      queue.submit([encoder.finish()]);
      dirty = false;
    },
    dispose: gpu.dispose,
  };
}
