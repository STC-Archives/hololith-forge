import { grid, near, far, intersects, clusterCount } from '../src/clustered/frustum.ts';
import { clusterLists } from '../src/clustered/binning.ts';

// Compare every GPU list against the six CPU half-space tests. Include
// empty tiles, lights behind the eye and a non-multiple of 32.
export async function checkClusters(gpu) {
  const n=67, sx=1.125, sy=2;
  const lights=new Float32Array(n*12);
  for (let i=0;i<n;i++) {
    lights.set([8*Math.sin(i*1.13),6*Math.cos(i*.74),i*.41-3,.29+(i%7)*.27],12*i+8);
  }
  const refs=[];
  const bounds=new Uint32Array(clusterCount+1);
  for (let j=0;j<clusterCount;j++) {
    const x=j%grid.x, y=Math.floor(j/grid.x)%grid.y, z=Math.floor(j/(grid.x*grid.y));
    for(let i=0;i<n;i++) {
      const a=12*i+8;
      if (intersects(x,y,z,sx,sy,lights[a],lights[a+1],lights[a+2],lights[a+3])) refs.push(i);
    }
    bounds[j+1]=refs.length;
  }
  const camera=gpu.uniform('cluster camera',[...Array(36).fill(0),sx,sy,near,far,1280,720,n,0,1,1,0,1]);
  const lamps=gpu.buffer('cluster lamps',lights.byteLength);
  gpu.device.queue.writeBuffer(lamps,0,lights);
  const lists=clusterLists(gpu,[camera],lamps);
  const encoder=gpu.device.createCommandEncoder();
  const pass=encoder.beginComputePass();
  lists.dispatch(pass);
  pass.end();
  const readback=gpu.buffer('lists readback',bounds.byteLength+refs.length*4,GPUBufferUsage.MAP_READ);
  encoder.copyBufferToBuffer(lists.offsets,0,readback,0,clusterCount*4);
  encoder.copyBufferToBuffer(lists.total,0,readback,clusterCount*4,4);
  encoder.copyBufferToBuffer(lists.ids,0,readback,bounds.byteLength,refs.length*4);
  gpu.device.queue.submit([encoder.finish()]);
  await readback.mapAsync(GPUMapMode.READ);
  const values=new Uint32Array(readback.getMappedRange());
  if (!bounds.every((b,i)=>values[i]===b)) throw new Error('分簇地址与 CPU 结果不符');
  if (!refs.every((id,j)=>values[bounds.length+j]===id)) throw new Error('分簇光源编号与 CPU 结果不符');
  readback.unmap();
  return `${clusterCount} 个分簇的 ${refs.length} 项光源索引与 CPU 一致`;
}
