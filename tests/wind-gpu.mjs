import { divergence, pressure } from '../src/wind/solverShaders.ts';

// Compare one relaxed Jacobi update against direct neighbour lookups.
// A zero velocity field still exercises the inlet and both open outlets.
export async function checkPressure(gpu) {
  const w=24, h=16, n=w*h;
  const field=gpu.texture('zero velocity',w,h);
  const wall=gpu.buffer('test obstacle',n*4);
  const cells=gpu.buffer('cell stencil',n*8);
  const input=gpu.buffer('test pressure',n*4);
  const output=gpu.buffer('updated pressure',n*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
  const read=gpu.buffer('pressure readback',n*4,GPUBufferUsage.MAP_READ);
  const p=Float32Array.from({length:n},(_,i)=>Math.cos(i*.327));
  const d=Float32Array.from(p,(_,i)=>i%11===7 || i%23===2 ? -1 : 1);
  gpu.device.queue.writeBuffer(wall,0,d);
  gpu.device.queue.writeBuffer(input,0,p);
  const setup=gpu.kernel('test divergence',divergence);
  const relax=gpu.kernel('test pressure solve',pressure);
  for (const plume of [0,1]) {
    const params=Array(28).fill(0);
    params[0]=w; params[1]=h; params[5]=1; params[13]=plume;
    const u=gpu.uniform('test flow',params);
    const encoder=gpu.device.createCommandEncoder();
    const pass=encoder.beginComputePass();
    setup([u,wall,field,cells],w/8,h/8)(pass);
    relax([u,cells,input,output],n/64)(pass);
    pass.end();
    encoder.copyBufferToBuffer(output,0,read,0,n*4);
    gpu.device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const actual=new Float32Array(read.getMappedRange());
    for (let i=0;i<n;i++) {
      const x=i%w, y=Math.floor(i/w);
      const neighbour=(a,b)=>{
        if (plume ? b<0 : a>=w) return 0;
        const j=Math.min(h-1,Math.max(0,b))*w+Math.min(w-1,Math.max(0,a));
        return d[j]<0 ? p[i] : p[j];
      };
      const total=neighbour(x-1,y)+neighbour(x+1,y)+neighbour(x,y-1)+neighbour(x,y+1);
      const rhs=!plume && !x ? -1 : 0;
      const expected=d[i]<0 ? 0 : .16*p[i]+.21*(total-rhs);
      if (!(Math.abs(expected-actual[i])<1e-6)) throw new Error('压力投影边界错误 '+i);
    }
    read.unmap();
  }
  return '风洞与烟羽的出口、壁面及压力更新逐格比对通过';
}
