import type { GPUContext } from './device';

/** A depth-tested canvas pass shared by native WebGPU mesh renderers.
 * Rebuild attachments only when the drawing buffer changes size. */
export function sceneTarget({device, context, format}: GPUContext, count: 1 | 4 = 4) {
  let depth: GPUTexture | undefined, color: GPUTexture | undefined;
  const depthFormat = 'depth24plus';
  function dispose() {
    color?.destroy();
    depth?.destroy();
    color = depth = undefined;
  }
  function begin(encoder: GPUCommandEncoder) {
    const frame = context.getCurrentTexture();
    if (!depth || depth.width!==frame.width || depth.height!==frame.height) {
      dispose();
      const options = { size:[frame.width,frame.height], sampleCount:count, usage:GPUTextureUsage.RENDER_ATTACHMENT };
      depth = device.createTexture({...options,format:depthFormat});
      if (count>1) color = device.createTexture({...options,format});
    }
    return encoder.beginRenderPass({
      colorAttachments:[{
        view:(color??frame).createView(), resolveTarget:color ? frame.createView() : undefined,
        loadOp:'clear', storeOp:color ? 'discard' : 'store', clearValue:[0,0,0,1],
      }],
      depthStencilAttachment:{
        view:depth.createView(),depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'discard',
      },
    });
  }
  function pipeline(label:string, code:string, options:{
    depth?: 'write' | 'read' | 'ignore';
    blend?: GPUBlendState;
    buffers?: GPUVertexBufferLayout[];
    cullMode?: GPUCullMode;
  }={}) {
    const module = device.createShaderModule({label,code});
    const depthMode = options.depth ?? 'write';
    return device.createRenderPipeline({
      label,layout:'auto',
      vertex:{module,entryPoint:'vertex',buffers:options.buffers},
      fragment:{module,entryPoint:'fragment',targets:[{format,blend:options.blend}]},
      primitive:{topology:'triangle-list', cullMode:options.cullMode ?? 'none'},
      depthStencil:{
        format:depthFormat,depthWriteEnabled:depthMode==='write',
        depthCompare:depthMode==='ignore'?'always':'less-equal',
      },
      multisample:{count},
    });
  }
  return { begin,pipeline,dispose };
}
