import { cascadeLayout } from '../src/radiance/layout.ts';
import { trace } from '../src/radiance/shaders.ts';
import { jumpFlood } from '../src/gpu/jumpFlood.ts';

// Compare every half-float channel against a full march for the same orb.
// Nonuniform lighting makes incorrect indirect coordinates observable.
export async function checkRays(gpu) {
  const { device } = gpu;
  const width=896, height=128, stride=4*width;
  function input(label,w,h,occupied) {
    const tex=gpu.texture(label,w,h,'rgba8unorm',GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST);
    const colors=Uint8Array.from({length:w*h*4},(_,i)=>{
      const x=(i>>2)%w, y=Math.floor((i>>2)/w);
      return i%4===3 ? occupied(x,y)*255 : (i*29+x*17+y*11)%256;
    });
    device.queue.writeTexture({texture:tex},colors,{bytesPerRow:w*4},[w,h]);
    return tex;
  }
  const art=input('Stripes',width,height,(x,y)=>x%47<4 || (x+y)%73===0);
  const field=jumpFlood(gpu,art);
  const lights=input('Lighting',width/2,height/2,()=>true);
  const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
  const kernel=gpu.kernel('Ray cache comparison',trace);
  const levels=cascadeLayout(width,height).reverse();
  const bytes=stride*height/2;
  const orb=[[-10000,0],[8,12],[89,62],[96,65],[889,120],[-10000,0]];
  const out=gpu.texture('Intervals',width/2,height/2,'rgba16float',
    GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.COPY_SRC);
  const read=gpu.buffer('Ray results',bytes*levels.length*orb.length*2,GPUBufferUsage.MAP_READ);
  const paths=levels.map(()=>gpu.buffer('Cached hits',stride*height));
  const cold=gpu.buffer('Uncached hits',stride*height);
  const encoder=device.createCommandEncoder();
  const seed=encoder.beginComputePass();
  field.update(seed);
  seed.end();
  let offset=0;
  for (const [frame,[x,y]] of orb.entries()) {
    for (const [i,{side,near,far}] of levels.entries()) {
      const level=gpu.uniform('Level',[side,near,far,Number(i===0)]);
      for (const cache of [paths[i],cold]) {
        const settings=gpu.uniform('Scene',[width,height,0,1,x,y,7,.6,1,0,0,Number(!frame||cache===cold)]);
        const pass=encoder.beginComputePass();
        kernel([settings,art,field.nearest,lights,lights,out,level,sampler,cache],width/16,height/16)(pass);
        pass.end();
        encoder.copyTextureToBuffer({texture:out},{buffer:read,offset,bytesPerRow:stride},[width/2,height/2]);
        offset+=bytes;
      }
    }
  }
  device.queue.submit([encoder.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const data=new Uint16Array(read.getMappedRange());
  let changed=false;
  const channels=bytes/Uint16Array.BYTES_PER_ELEMENT;
  for (let j=0;j<data.length;j+=2*channels) {
    for (let k=j;k<j+channels;k++) {
      if (data[k]!==data[k+channels]) throw new Error('光球移动后射线缓存与完整追踪不符，通道 '+k);
      if (k>=2*channels*levels.length && data[k]!==data[k-2*channels*levels.length]) changed=true;
    }
  }
  read.unmap();
  if (!changed) throw new Error('光球移动未改变光照');
  return 'PASS · 5 级辉光缓存与完整追踪逐通道一致，覆盖光球移入、移动和移出';
}
