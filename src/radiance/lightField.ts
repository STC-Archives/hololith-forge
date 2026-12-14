import type { WebGPURenderer } from 'three/webgpu';
import { getGPU } from '../gpu/device';
import { jumpFlood } from '../gpu/jumpFlood';
import { cascadeLayout, feedbackSteps } from './layout';
import { compose, filterLight, trace } from './shaders';

interface Lighting {
  power:number; bounce:number; exposure:number;
  moving:boolean; haze:boolean; debug:number;
}

export function createLightField(renderer: WebGPURenderer, art: HTMLCanvasElement) {
  const gpu = getGPU(renderer);
  const { width, height } = art;
  const { device } = gpu;
  const mask = gpu.texture('Light canvas', width, height, 'rgba8unorm',
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT);
  const { nearest, update } = jumpFlood(gpu, mask);
  const params = gpu.uniform('Light field settings', new Array(12).fill(0));
  const values = new Float32Array(12);
  const sampler = device.createSampler({ minFilter:'linear', magFilter:'linear' });
  const levels = cascadeLayout(width,height).reverse().map(({side,near,far},i)=>
    gpu.uniform('Interval '+i,[side,near,far,Number(i===0)]));
  const paths = levels.map(()=>gpu.buffer('Ray hit and influence bound',width*height*4));
  const run = gpu.kernel('Radiance cascades',trace);
  const filter = gpu.kernel('Diffuse light and mist',filterLight);
  const filtered = gpu.texture('Light and mist',width,height);
  const draw = gpu.screen('Radiance composite',compose,[params,mask,nearest,filtered,sampler]);

  // Keep the previous near field read-only throughout the cascade. Alternate
  // the other two atlases so the last write is next frame's history directly.
  const scratch = gpu.texture('Far intervals',width/2,height/2);
  const history = [0,1].map(i=>gpu.texture('Near field '+i,width/2,height/2,'rgba16float',
    GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT));
  const frames = history.map((previous,index)=>{
    const next=history[1-index];
    const passes=levels.map((level,i)=>{
      const toNear=(levels.length-i)%2===1;
      return run([params,mask,nearest,toNear?scratch:next,previous,toNear?next:scratch,level,sampler,paths[i]],
        width/16,height/16);
    });
    return {
      passes,
      filter:filter([params,previous,sampler,filtered],width/8,height/8),
    };
  });
  let dirty = true, changed = true, pending = 0, current = 0;

  return {
    invalidate() { dirty = changed = true; },
    relight() { changed = true; },
    settling() { return changed || pending>0; },
    render(state:Lighting, time:number, x:number, y:number, radius:number, paused:boolean) {
      const { queue } = device;
      const { width:w, height:h } = renderer.domElement;
      const encoder = device.createCommandEncoder();
      values.set([
        w,h,state.haze ? time : 0,state.power,
        state.moving ? x : -10000,y,radius,state.bounce,
        state.exposure,state.debug,+state.haze,+changed,
      ]);
      queue.writeBuffer(params,0,values);
      if (dirty) {
        queue.copyExternalImageToTexture({ source:art },{ texture:mask },[width,height]);
        const pass = encoder.beginComputePass();
        update(pass);
        pass.end();
        dirty=false;
      }
      // The distance visualisation depends on the mask and orb only.
      if (state.debug!==2) {
        if (changed) {
          encoder.beginRenderPass({ colorAttachments:[{
            view:history[current].createView(),loadOp:'clear',storeOp:'store',
          }] }).end();
          pending=feedbackSteps(state.bounce);
          changed=false;
        }
        const pass=encoder.beginComputePass();
        const steps=paused ? Math.min(2,pending) : Number(state.moving || pending>0);
        for (let i=0;i<steps;i++) {
          for (const dispatch of frames[current].passes) dispatch(pass);
          current=1-current;
        }
        pending=Math.max(0,pending-steps);
        frames[current].filter(pass);
        pass.end();
      } else if (state.moving) {
        changed=true;
      }
      draw(encoder);
      queue.submit([encoder.finish()]);
    },
    dispose:gpu.dispose,
  };
}
