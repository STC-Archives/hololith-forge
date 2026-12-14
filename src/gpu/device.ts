/// <reference types="@webgpu/types" />
import type { WebGPURenderer } from 'three/webgpu';

export type Binding = GPUBuffer | GPUTexture | GPUTextureView | GPUSampler;
export type Dispatch = (pass: GPUComputePassEncoder) => void;

/** Reuse the device, canvas, sizing and lifetime of the Three.js demo shell. */
export function getGPU(renderer: WebGPURenderer) {
  const context = renderer.getContext() as GPUCanvasContext;
  const config = context.getConfiguration();
  if (!config) throw new Error('WebGPU canvas is not configured');
  const { device, format } = config;
  const resources = createCompute(device);
  const { group } = resources;
  function screenPipeline(label: string, fragment: string) {
    const module = device.createShaderModule({ label, code: fullscreen + fragment });
    const pipeline = device.createRenderPipeline({
      label, layout: 'auto', vertex: { module, entryPoint: 'vertex' },
      fragment: { module, entryPoint: 'fragment', targets: [{ format }] },
    });
    return (bindings: readonly Binding[]) => {
      const bound = group(pipeline, bindings);
      return (encoder: GPUCommandEncoder) => {
        const pass = encoder.beginRenderPass({ colorAttachments: [{
          view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
        }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bound);
        pass.draw(3);
        pass.end();
      };
    };
  }
  function screen(label: string, fragment: string, bindings: readonly Binding[]) {
    return screenPipeline(label, fragment)(bindings);
  }
  return { ...resources, context, format, screen, screenPipeline };
}

export type ComputeContext = ReturnType<typeof createCompute>;

export function createCompute(device: GPUDevice) {
  const resources: (GPUBuffer | GPUTexture)[] = [];

  function buffer(label: string, bytes: number, usage: GPUBufferUsageFlags = GPUBufferUsage.STORAGE) {
    const b = device.createBuffer({ label, size: bytes, usage: usage | GPUBufferUsage.COPY_DST });
    resources.push(b);
    return b;
  }
  function uniform(label: string, values: readonly number[]) {
    const b = buffer(label, Math.ceil(values.length / 4) * 16, GPUBufferUsage.UNIFORM);
    device.queue.writeBuffer(b, 0, new Float32Array(values));
    return b;
  }
  function texture(label: string, width: number, height: number, format: GPUTextureFormat = 'rgba16float',
    usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING) {
    const image = device.createTexture({ label, size: [width, height], format, usage });
    resources.push(image);
    return image;
  }
  function group(pipeline: GPUPipelineBase, bindings: readonly Binding[]) {
    return device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: bindings.map((item, binding) => ({
        binding,
        resource: item instanceof GPUBuffer ? { buffer: item }
          : item instanceof GPUTexture ? item.createView() : item,
      })),
    });
  }
  // Bind once per ping-pong direction, never allocate a descriptor per frame.
  function kernel(label: string, code: string, entryPoint = 'main') {
    const module = device.createShaderModule({ label, code });
    const pipeline = device.createComputePipeline({ label, layout: 'auto', compute: { module, entryPoint } });
    return (bindings: readonly Binding[], x: number, y = 1, z = 1): Dispatch => {
      const bound = group(pipeline, bindings);
      return pass => {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bound);
        pass.dispatchWorkgroups(x, y, z);
      };
    };
  }
  return {
    device, buffer, uniform, texture, group, kernel,
    dispose() {
      for (const resource of resources) resource.destroy();
      resources.length = 0;
    },
  };
}

export type GPUContext = ReturnType<typeof getGPU>;

export const fullscreen = `
@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
`;
