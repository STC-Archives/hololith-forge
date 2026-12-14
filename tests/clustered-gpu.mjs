import { grid, near, far, intersects, clusterCount } from '../src/clustered/frustum.ts';
import { clusterLists } from '../src/clustered/binning.ts';

// Compare every GPU list against the reference sphere tests. Include
// empty tiles, lights behind the eye and a non-multiple of 32.
export async function checkClusters(gpu) {
  const n=67, sx=1.125, sy=2;
  const lights=new Float32Array(n*4);
  for (let i=0;i<n;i++) {
    lights.set([8*Math.sin(i*1.13),6*Math.cos(i*.74),i*.41-3,.29+(i%7)*.27],4*i);
  }
  const refs=[];
  const bounds=new Uint32Array(clusterCount+1);
  for (let j=0;j<clusterCount;j++) {
    const x=j%grid.x, y=Math.floor(j/grid.x)%grid.y, z=Math.floor(j/(grid.x*grid.y));
    for(let i=0;i<n;i++) {
      const a=4*i;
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
  const bytes=Math.floor((refs.length+clusterCount)/2)*4;
  const readback=gpu.buffer('lists readback',bounds.byteLength+bytes,GPUBufferUsage.MAP_READ);
  encoder.copyBufferToBuffer(lists.offsets,0,readback,0,clusterCount*4);
  encoder.copyBufferToBuffer(lists.total,0,readback,clusterCount*4,4);
  encoder.copyBufferToBuffer(lists.ids,0,readback,bounds.byteLength,bytes);
  gpu.device.queue.submit([encoder.finish()]);
  await readback.mapAsync(GPUMapMode.READ);
  const values=new Uint32Array(readback.getMappedRange());
  if (!bounds.every((b,i)=>values[i]===b)) throw new Error('分簇地址与 CPU 结果不符');
  for (let j=0;j<clusterCount;j++) {
    const start=bounds.length+Math.floor((bounds[j]+j)/2);
    for(let i=0;i<bounds[j+1]-bounds[j];i++) {
      const pair=values[start+(i>>1)];
      if (((pair>>>((i%2)*16))&0xffff)!==refs[bounds[j]+i]) {
        throw new Error(`第 ${j} 簇的第 ${i} 项光源编号与 CPU 结果不符`);
      }
    }
  }
  readback.unmap();
  return `${clusterCount} 个分簇的 ${refs.length} 项光源索引与 CPU 一致`;
}
