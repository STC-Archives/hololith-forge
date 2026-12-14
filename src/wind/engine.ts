import type { WebGPURenderer } from 'three/webgpu';
import { createCompute, getGPU, type Dispatch } from '../gpu/device';
import { pingPong } from '../gpu/pingPong';
import { gridSize, makeBoundary, type Flow } from './domain';
import * as shader from './solverShaders';
import { composite } from './display';

// Resolution changes only replace the fields and their bind groups.
export function windPipelines(renderer: WebGPURenderer) {
  const {device,context,kernel,screenPipeline}=getGPU(renderer);
  return {
    device,context,
    sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }),
    transport: kernel('Velocity transport',shader.transport),
    divergence: kernel('MAC divergence',shader.divergence),
    jacobi: kernel('Pressure solve',shader.pressure),
    project: kernel('Pressure projection',shader.project),
    forward: kernel('Dye predictor',shader.predictDye),
    correct: kernel('Dye correction',shader.correctDye),
    display: screenPipeline('Wind tunnel',composite),
  };
}

export function createWind(pipelines: ReturnType<typeof windPipelines>, params: Flow, w: number, h: number) {
  const { device, context, sampler, transport, jacobi, forward, correct, display } = pipelines;
  const gpu = createCompute(device);
  const [nx,ny] = gridSize(w,h,params.resolution);
  const gx = nx/8, gy = ny/8;
  const batch = 32, stride = 28, bytes = stride*4;
  const data = new Float32Array(stride*batch);
  const uniform = gpu.buffer('Wind settings',bytes,GPUBufferUsage.UNIFORM);
  const sequence = gpu.buffer('Wind substeps',data.byteLength,GPUBufferUsage.COPY_SRC);
  const wall = gpu.buffer('Boundary field',nx*ny*4);
  const base = [uniform,wall];
  const tex = (label: string) => gpu.texture(label,nx,ny,'rgba16float',
    GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING);
  const velocity = tex('MAC velocity'), transient = tex('Tentative velocity');
  const dye = pingPong(i => tex('Dye '+i));
  const prediction = tex('Forward dye estimate');
  const cells = gpu.buffer('Divergence and boundary stencil',nx*ny*8);
  const pressure = pingPong(i => gpu.buffer('Pressure '+i,nx*ny*4));
  const divergence = pipelines.divergence([...base,transient,cells],gx,gy);
  const solve: Dispatch[] = [];
  for (let i=0; i<2; i++) {
    solve.push(jacobi([uniform,cells,pressure.read,pressure.write],nx*ny/64));
    pressure.swap();
  }
  const project = pipelines.project([...base,transient,pressure.read,velocity],gx,gy);
  const frames = [0,1].map(() => {
    const fields = [...base,velocity,sampler,dye.read];
    const frame = {
      advect: transport([...fields,transient],gx,gy),
      predict: forward([...fields,prediction],gx,gy),
      correct: correct([...fields,prediction,dye.write],gx,gy),
      display: display(fields),
    };
    dye.swap();
    return frame;
  });
  const distance = new Float32Array(nx*ny);
  let wallDirty = true;
  // Multiple pointer events may arrive before a single render.
  function boundary() { wallDirty = true; }
  const brush = { x: -1, y: -1, dx: 0, dy: 0 };
  let index = 0, time = 0, warm = 0;
  const speed = () => params.speed * Math.max(nx,ny) / 151;
  function prepare(dt: number, offset: number) {
    const c = parseInt(params.color.slice(1),16);
    data.set([
      nx,ny,context.canvas.width,context.canvas.height,
      time,speed(),params.curl,params.viscosity,
      brush.x*nx,brush.y*ny,brush.dx*nx,brush.dy*ny,
      params.brush*Math.min(nx,ny),Number(params.setup==='plume'),dt ? params.retention : 1,params.nozzle,
      (c>>16)/255, ((c>>8)&255)/255, (c&255)/255, params.view,
      params.x*nx,params.y*ny,+params.vectors,dt,
      // Bound the disk or the entire tilted foil plus the filter footprint.
      Math.min(nx,ny)*params.radius*(params.setup==='foil'?.28:.097)+2,0,0,0,
    ],offset);
    brush.dx = brush.dy = 0;
  }
  function step(encoder: GPUCommandEncoder, iterations: number) {
    const pass = encoder.beginComputePass();
    const frame = frames[index];
    if (iterations>0) {
      frame.advect(pass);
      divergence(pass);
      for (let j=0; j<iterations; j++) solve[j%2](pass);
      project(pass);
    }
    frame.predict(pass);
    frame.correct(pass);
    pass.end();
    index = 1-index;
  }
  function reset() {
    boundary();
    index = time = 0;
    brush.x = brush.y = -1;
    brush.dx = brush.dy = 0;
    const encoder = device.createCommandEncoder();
    encoder.clearBuffer(pressure.read);
    encoder.clearBuffer(pressure.write);
    for (const texture of [velocity,dye.read,dye.write]) {
      const r = texture===velocity && params.setup!=='plume' ? speed() : 0;
      encoder.beginRenderPass({ colorAttachments: [{
        view: texture.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [r,0,0,0],
      }] }).end();
    }
    device.queue.submit([encoder.finish()]);
    // Start with developed flow, including when reduced motion is enabled.
    warm = params.setup==='plume' ? 122 : Math.ceil(nx/speed())+20;
  }
  reset();
  return {
    nx,ny,brush,boundary,reset,
    hit(x:number,y:number) {
      return distance[Math.min(ny-1,Math.floor(y*ny))*nx+Math.min(nx-1,Math.floor(x*nx))]<2;
    },
    render(steps:number, stamp:boolean) {
      if (wallDirty) {
        makeBoundary(nx,ny,params,distance);
        device.queue.writeBuffer(wall,0,distance);
        wallDirty = false;
      }
      // Batch the developed-flow warm-up and fixed time steps. Each
      // dispatch still sees its own time and pointer impulse. In steady
      // state a single upload and submission cover simulation and display.
      const updates = warm+steps+(steps===0 && stamp ? 1 : 0);
      const count = Math.max(1,updates); // also present edits while paused
      for (let start=0; start<count; start+=batch) {
        const n=Math.min(count-start,batch);
        for (let i=0;i<n;i++) {
          const dt=start+i<warm+steps ? 1 : 0;
          time+=dt/60;
          prepare(dt,i*stride);
        }
        const encoder=device.createCommandEncoder();
        if (n<=1) device.queue.writeBuffer(uniform,0,data,0,stride);
        else device.queue.writeBuffer(sequence,0,data,0,n*stride);
        for (let i=0;i<n && updates>0;i++) {
          const j=start+i;
          if (n>1) encoder.copyBufferToBuffer(sequence,i*bytes,uniform,0,bytes);
          step(encoder,j<warm ? 12 : j<warm+steps ? params.iterations : 0);
        }
        if (start+n===count) frames[index].display(encoder);
        device.queue.submit([encoder.finish()]);
      }
      warm=0;
    },
    dispose: gpu.dispose,
  };
}
