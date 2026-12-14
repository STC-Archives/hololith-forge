import { Matrix4, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import { getGPU } from '../gpu/device';
import { sceneTarget } from '../gpu/target';
import { clusterCount, maxLights } from './frustum';
import { animate, clusterLists } from './binning';
import { architectureShader, sprites } from './shading';
import { temple } from './temple';

export interface Lighting {
  lights:number;
  radius:number;
  intensity:number;
  palette:number;
  view:number;
  mirror:boolean;
  glow:boolean;
}

export function clusteredRenderer(renderer:WebGPURenderer, camera:PerspectiveCamera,
  params:Lighting, update:(mean:number)=>void) {
  const gpu=getGPU(renderer);
  const {device,buffer,kernel,group,format}=gpu;
  const {vertices,indices,seeds,floorEnd}=temple();
  const positions=buffer('temple vertices',vertices.byteLength,GPUBufferUsage.VERTEX);
  const elements=buffer('temple triangles',indices.byteLength,GPUBufferUsage.INDEX);
  const initial=buffer('lantern paths',seeds.byteLength);
  device.queue.writeBuffer(positions,0,vertices);
  device.queue.writeBuffer(elements,0,indices);
  device.queue.writeBuffer(initial,0,seeds);
  const lamps=buffer('world space lamps',maxLights*32);
  const spheres=buffer('view space spheres',maxLights*16);
  const views=[0,1].map(()=>gpu.uniform('cluster view',Array(48).fill(0)));
  const transform=kernel('move lights',animate);
  const move=views.map(view=>transform([view,initial,lamps,spheres],Math.ceil(maxLights/128)));
  const lists=clusterLists(gpu,views,spheres);

  const layout:GPUVertexBufferLayout={
    arrayStride:40,attributes:[
      {shaderLocation:0,offset:0,format:'float32x3'},
      {shaderLocation:1,offset:12,format:'float32x3'},
      {shaderLocation:2,offset:24,format:'float32x4'},
    ],
  };
  const add:GPUBlendComponent={srcFactor:'one',dstFactor:'one',operation:'add'};
  const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
  function passFor(index:number) {
    const target=sceneTarget(gpu,index===0?4:1);
    // Reflection reverses winding. Keep the plane out of its own mirror
    // without a fragment discard that would disable early depth testing.
    const first=index===1?floorEnd:0;
    const solid=target.pipeline('clustered forward',architectureShader(index===1),{
      buffers:[layout],cullMode:index===1?'front':'back',
    });
    const glow=target.pipeline('lamp halos',sprites,{depth:'read',blend:{color:add,alpha:add}});
    const glowGroup=group(glow,[views[index],lamps]);
    const bindings=[views[index],lamps,lists.counts,lists.offsets,lists.ids];
    let surface:GPUBindGroup;
    return {
      bind(reflection?:GPUTexture) {
        surface=group(solid,reflection?[...bindings,reflection,sampler]:bindings);
      },
      run(encoder:GPUCommandEncoder,output?:GPUTexture) {
        const pass=encoder.beginComputePass();
        move[index](pass);
        lists.dispatch(pass,index);
        pass.end();

        const draw=target.begin(encoder,output);
        draw.setPipeline(solid);
        draw.setBindGroup(0,surface);
        draw.setVertexBuffer(0,positions);
        draw.setIndexBuffer(elements,'uint32');
        draw.drawIndexed(indices.length-first,1,first);
        if (params.glow && !params.view) {
          draw.setPipeline(glow);
          draw.setBindGroup(0,glowGroup);
          draw.draw(6,params.lights);
        }
        draw.end();
      },
      dispose:target.dispose,
    };
  }
  const mainPass=passFor(0), mirrorPass=passFor(1);
  mirrorPass.bind();
  let reflection:GPUTexture|undefined;
  const reflected=new Matrix4().makeScale(1,-1,1);
  const view=new Matrix4(), vp=new Matrix4();
  const readback=buffer('list size',4,GPUBufferUsage.MAP_READ);
  let reading=false, disposed=false, last=-Infinity;
  const frame=new Float32Array(48);
  function upload(index:number,width:number,height:number,t:number) {
    const p=camera.projectionMatrix;
    view.copy(camera.matrixWorldInverse);
    if (index===1) view.multiply(reflected);
    vp.multiplyMatrices(p,view);
    const {x,y,z}=camera.position;
    vp.toArray(frame);
    view.toArray(frame,16);
    frame.set([
      x,index===1?-y:y,z,t,p.elements[0],p.elements[5],camera.near,camera.far,
      width,height,params.lights,params.palette,params.radius,params.intensity,params.view,+params.mirror,
    ],32);
    device.queue.writeBuffer(views[index],0,frame);
  }

  return {
    render(t:number,paused:boolean) {
      camera.updateMatrixWorld();
      const {width,height}=renderer.domElement;
      const rw=Math.max(1,width>>1),rh=Math.max(1,height>>1);
      if (!reflection || reflection.width!==rw || reflection.height!==rh) {
        reflection?.destroy();
        reflection=device.createTexture({
          label:'half-resolution planar reflection',format,size:[rw,rh],
          usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT,
        });
        mainPass.bind(reflection);
      }
      const encoder=device.createCommandEncoder();
      // The reflected and main cameras share scratch space. Consume the
      // mirror lists before the next culling dispatch overwrites them.
      if (params.mirror && !params.view) {
        upload(1,rw,rh,t);
        mirrorPass.run(encoder,reflection);
      }
      upload(0,width,height,t);
      mainPass.run(encoder);
      const now=performance.now();
      const inspect=!reading && (paused || now-last>420);
      if (inspect) encoder.copyBufferToBuffer(lists.total,0,readback,0,4);
      device.queue.submit([encoder.finish()]);
      if (inspect) {
        last=now;
        reading=true;
        readback.mapAsync(GPUMapMode.READ).then(()=>{
          if (disposed) return;
          update(new Uint32Array(readback.getMappedRange())[0]/clusterCount);
          readback.unmap();
        }).catch(error=>{if (!disposed) console.error(error);})
          .finally(()=>{reading=false;});
      }
    },
    dispose() {
      disposed=true;
      mainPass.dispose();
      mirrorPass.dispose();
      reflection?.destroy();
      gpu.dispose();
    },
  };
}
