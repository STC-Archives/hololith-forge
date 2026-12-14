import { rayTable } from '../src/blackHole/trace.ts';
import { columns, impactAt, traceRay } from '../src/blackHole/orbit.ts';

export async function checkOrbits(gpu) {
  const settings=gpu.uniform('test observer',Array(16).fill(0));
  const table=rayTable(gpu,settings);
  const out=gpu.buffer('ray check',columns*8,GPUBufferUsage.MAP_READ);
  let maxAngleError=0;
  for (const curved of [true,false]) {
    const distance=38;
    gpu.device.queue.writeBuffer(settings,0,new Float32Array([distance,0,0,0,0,0,0,+curved]));
    const encoder=gpu.device.createCommandEncoder();
    const pass=encoder.beginComputePass();
    table.dispatch(pass);
    pass.end();
    encoder.copyBufferToBuffer(table.fate,0,out,0,columns*8);
    gpu.device.queue.submit([encoder.finish()]);
    await out.mapAsync(GPUMapMode.READ);
    const data=new Float32Array(out.getMappedRange());
    for(let i=100;i<columns;i+=73) {
      const b=impactAt(i,distance,curved);
      const ref=traceRay(b,distance,curved);
      if (ref.captured===Boolean(data[i*2+1])) throw new Error('光线逃逸判定不一致 '+i);
      maxAngleError=Math.max(maxAngleError,Math.abs(data[i*2]-ref.angle));
    }
    out.unmap();
  }
  if (!(maxAngleError<.003)) throw new Error('射线终点角度误差 '+maxAngleError);
  return '弯曲及直线光路与双精度参考解一致，最大终点角度误差 '+maxAngleError.toExponential(2)+' rad';
}
