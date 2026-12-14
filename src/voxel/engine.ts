import { Matrix4, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import { getGPU } from '../gpu/device';
import { pingPong } from '../gpu/pingPong';
import { prefixSum } from '../gpu/prefixSum';
import { sceneTarget } from '../gpu/target';
import { cubeTable, trefoil } from './cubes';
import { cells, seed, pick, sculpt } from './field';
import { classify, emit } from './mesh';
import { noiseTable } from '../gpu/noiseTable';
import { surface, plinth } from './shade';

export type Preset = 'knot' | 'gyroid' | 'rabbit';
export function defaults(preset: Preset) {
  return {
    preset, tool:0, radius:.15, strength:1, wire:false, orbit:false, autoRotate:true,
    material:{knot:0,gyroid:1,rabbit:2}[preset],
  };
}
export type Stroke = { x:number; y:number; visible:boolean; phase:0|1|2; subtract:boolean };

export function createSculptor(renderer:WebGPURenderer, camera:PerspectiveCamera,
  params:ReturnType<typeof defaults>, count:(triangles:number)=>void, invalidate:()=>void) {
  const gpu=getGPU(renderer);
  const {device,buffer,kernel,group} = gpu;
  const target=sceneTarget(gpu);
  const n=cells**3, samples=(cells+1)**3;
  const span=Math.ceil((cells+1)/4), blocks=Math.ceil(cells/4);
  const write=gpu.uniform('sculpt · camera and brush',Array(48).fill(0));
  const table=buffer('marching cubes cases',256*16);
  const curve=trefoil(96);
  const spine=buffer('trefoil spine',curve.byteLength);
  device.queue.writeBuffer(table,0,cubeTable());
  device.queue.writeBuffer(spine,0,curve);

  const storage=GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
  const field=pingPong(i=>buffer('clay '+i,samples*4,storage));
  const hit=buffer('brush contact',32);
  const cases=buffer('cell codes',n*4);
  const counts=buffer('vertex counts',n*4);
  const refs=buffer('compact edge indices',n*15*4,GPUBufferUsage.STORAGE|GPUBufferUsage.INDEX);
  const draw=buffer('draw arguments',20,GPUBufferUsage.STORAGE|GPUBufferUsage.INDIRECT);
  const make=kernel('seed volume',seed);
  const contact=kernel('intersect cursor',pick);
  const edit=kernel('capsule brush',sculpt);
  const code=kernel('classify cells',classify);
  const scan=prefixSum(gpu,counts);
  const pack=kernel('emit references',emit)([cases,table,scan.offsets,scan.total,refs,draw],Math.ceil(n/128));
  // The case table winds toward negative density, inside the sealed mesh.
  const noise=noiseTable(gpu);
  const object=target.pipeline('sculpture',surface,{cullMode:'front'});
  const backdrop=target.pipeline('turntable',plinth,{depth:'ignore'});
  const background=group(backdrop,[write]);
  const volume=pingPong(()=>{
    const source=field.read, dest=field.write;
    field.swap();
    return {
      source,
      seed:make([write,spine,source],span,span,span),
      pick:contact([write,source,hit],1),
      edit:edit([write,source,hit,dest],span,span,span),
      classify:code([source,table,cases,counts],blocks,blocks,blocks),
      surface:group(object,[write,source,refs,hit,noise.texture,noise.sampler]),
    };
  });

  const vp=new Matrix4(), inv=new Matrix4();
  const data=new Float32Array(48);
  const snapshots:GPUBuffer[]=[];
  let history=0, undo=0, reset=true, disposed=false;
  const readback=buffer('triangle counter',4,GPUBufferUsage.MAP_READ);
  let counting=false, countDirty=false, revision=0;
  function report() {
    counting=true;
    const version=revision;
    readback.mapAsync(GPUMapMode.READ).then(()=>{
      if (disposed) return;
      if (!reset && version===revision) count(new Uint32Array(readback.getMappedRange())[0]/3);
      readback.unmap();
    }).catch(error=>{if (!disposed) console.error(error);})
      .finally(()=>{ counting=false; if (countDirty && !disposed) invalidate(); });
  }
  return {
    get canUndo() { return history>undo; },
    reset() { reset=true; history=undo=0; },
    undo() { if (history>undo) undo++; },
    render(stroke:Stroke) {
      camera.updateMatrixWorld();
      vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      inv.copy(vp).invert();
      const canvas=renderer.domElement;
      vp.toArray(data);
      inv.toArray(data,16);
      camera.position.toArray(data,32);
      data.set([
        1,stroke.x,stroke.y,params.radius,params.strength,
        params.material,+params.wire,stroke.subtract ? 1 : params.tool,+stroke.visible,
        ['knot','gyroid','rabbit'].indexOf(params.preset),stroke.phase,canvas.width,canvas.height,
      ],35);
      device.queue.writeBuffer(write,0,data);
      const encoder=device.createCommandEncoder();
      const changed=reset || undo>0 || stroke.phase>0;
      if (reset) {
        const init=encoder.beginComputePass();
        noise.prepare(init);
        volume.read.seed(init);
        init.end();
        reset=false;
      }
      if (undo>0) {
        history-=undo;
        undo=0;
        encoder.copyBufferToBuffer(snapshots[history],0,volume.read.source,0,samples*4);
      }
      if (stroke.phase===1) {
        if (history===8) {
          snapshots.push(snapshots.shift()!);
          history--;
        }
        snapshots[history] ??= buffer('stroke snapshot',samples*4,GPUBufferUsage.COPY_SRC);
        encoder.copyBufferToBuffer(volume.read.source,0,snapshots[history++],0,samples*4);
      }
      if (stroke.visible || changed) {
        const pass=encoder.beginComputePass();
        if (stroke.visible || stroke.phase) volume.read.pick(pass);
        if (stroke.phase) {
          volume.read.edit(pass);
          volume.swap();
        }
        if (changed) {
          volume.read.classify(pass);
          scan.dispatch(pass);
          pack(pass);
          revision++;
          countDirty=true;
        }
        pass.end();
      }
      const sample=countDirty && !counting;
      if (sample) encoder.copyBufferToBuffer(scan.total,0,readback,0,4);
      const render=target.begin(encoder);
      render.setPipeline(backdrop);
      render.setBindGroup(0,background);
      render.draw(3);
      render.setPipeline(object);
      render.setBindGroup(0,volume.read.surface);
      if (params.wire) render.drawIndirect(draw,0);
      else {
        render.setIndexBuffer(refs,'uint32');
        render.drawIndexedIndirect(draw,0);
      }
      render.end();
      device.queue.submit([encoder.finish()]);
      if (sample) {
        countDirty=false;
        report();
      }
    },
    dispose() {
      disposed=true;
      target.dispose();
      gpu.dispose();
    },
  };
}
