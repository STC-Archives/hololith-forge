import { noise2D } from '../src/gpu/noise.ts';
import { cachedNoise, noiseTable } from '../src/gpu/noiseTable.ts';

// Cover signed coordinates, half-cell interpolation and both sides of the
// table boundary. Use the same device for the analytic reference hash.
export async function checkNoise(gpu) {
  const table=noiseTable(gpu);
  const count=4096, bytes=count*4;
  const result=gpu.buffer('Noise samples',bytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
  const read=gpu.buffer('Noise comparison',bytes*2,GPUBufferUsage.MAP_READ);
  const encoder=gpu.device.createCommandEncoder();
  const test=`
    @group(0) @binding(0) var<storage,read_write> samples:array<f32>;
    @compute @workgroup_size(64)
    fn main(@builtin(global_invocation_id) id:vec3u) {
      let i=id.x;
      let p=vec2f(f32(i)*.25-256.5,f32(i*83u%2611u)*.25-239.75);
      samples[i]=noise2(p);
    }
  `;
  for (const cached of [false,true]) {
    const code=cached ? cachedNoise(1) : noise2D;
    const bindings=cached ? [result,table.texture,table.sampler] : [result];
    const pass=encoder.beginComputePass();
    if (cached) table.prepare(pass);
    gpu.kernel('Noise comparison',code+test)(bindings,count/64)(pass);
    pass.end();
    encoder.copyBufferToBuffer(result,0,read,cached?bytes:0,bytes);
  }
  gpu.device.queue.submit([encoder.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const a=new Float32Array(read.getMappedRange());
  let worst=0;
  for (let i=0;i<count;i++) worst=Math.max(worst,Math.abs(a[i]-a[i+count]));
  read.unmap();
  if (!(worst<.00001)) throw new Error('噪声格点采样误差 '+worst);
  return count+' 个噪声采样点与直接计算一致，最大误差 '+worst.toExponential(2);
}
