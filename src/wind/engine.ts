import type { WebGPURenderer } from 'three/webgpu';
import { getGPU, type Dispatch } from '../gpu/device';
import { pingPong } from '../gpu/pingPong';
import { gridSize, makeBoundary, type Flow } from './domain';
import * as shader from './solverShaders';
import { composite } from './display';

export function createWind(renderer: WebGPURenderer, params: Flow, w: number, h: number) {
  const gpu = getGPU(renderer);
  const { device, context } = gpu;
  const [nx,ny] = gridSize(w,h,params.resolution);
  const gx = nx/8, gy = ny/8;
  const uniform = gpu.uniform('Wind settings', new Array(24).fill(0));
  const wall = gpu.buffer('Boundary field',nx*ny*4);
  const base = [uniform,wall];
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const tex = (label: string) => gpu.texture(label,nx,ny,'rgba16float',
    GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING);
  const velocity = tex('MAC velocity'), transient = tex('Tentative velocity');
  const dye = pingPong(i => tex('Dye '+i));
  const prediction = tex('Forward dye estimate');
  const rhs = gpu.buffer('Divergence',nx*ny*4);
  const pressure = pingPong(i => gpu.buffer('Pressure '+i,nx*ny*4));
  const transport = gpu.kernel('Velocity transport',shader.transport);
  const divergence = gpu.kernel('MAC divergence',shader.divergence)([...base,transient,rhs],gx,gy);
  const jacobi = gpu.kernel('Pressure solve',shader.pressure);
  const solve: Dispatch[] = [];
  for (let i=0; i<2; i++) {
    solve.push(jacobi([...base,rhs,pressure.read,pressure.write],gx,gy));
    pressure.swap();
  }
  const project = gpu.kernel('Pressure projection',shader.project)([...base,transient,pressure.read,velocity],gx,gy);
  const forward = gpu.kernel('Dye predictor',shader.predictDye);
  const correct = gpu.kernel('Dye correction',shader.correctDye);
  const frames = [0,1].map(() => {
    const fields = [...base,velocity,sampler,dye.read];
    const frame = {
      advect: transport([...fields,transient],gx,gy),
      predict: forward([...fields,prediction],gx,gy),
      correct: correct([...fields,prediction,dye.write],gx,gy),
      display: gpu.screen('Wind tunnel',composite,fields),
    };
    dye.swap();
    return frame;
  });
  let distance: Float32Array;
  function boundary() {
    distance = makeBoundary(nx,ny,params);
    device.queue.writeBuffer(wall,0,distance.buffer as ArrayBuffer);
  }
  const brush = { x: -1, y: -1, dx: 0, dy: 0 };
  let index = 0, time = 0, warm = 0;
  const speed = () => params.speed * Math.max(nx,ny) / 151;
  function write(dt: number) {
    const c = parseInt(params.color.slice(1),16);
    const data = [
      nx,ny,context.canvas.width,context.canvas.height,
      time,speed(),params.curl,params.viscosity,
      brush.x*nx,brush.y*ny,brush.dx*nx,brush.dy*ny,
      params.brush*Math.min(nx,ny),Number(params.setup==='plume'),dt ? params.retention : 1,params.nozzle,
      (c>>16)/255, ((c>>8)&255)/255, (c&255)/255, params.view,
      params.x*nx,params.y*ny,+params.vectors,dt,
    ];
    device.queue.writeBuffer(uniform,0,new Float32Array(data));
  }
  function step(dt: number, iterations: number) {
    time += dt/60;
    write(dt);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    const frame = frames[index];
    if (dt>0) {
      frame.advect(pass);
      divergence(pass);
      for (let j=0; j<iterations; j++) solve[j%2](pass);
      project(pass);
    }
    frame.predict(pass);
    frame.correct(pass);
    pass.end();
    device.queue.submit([encoder.finish()]);
    index = 1-index;
    brush.dx = brush.dy = 0;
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
      return distance[Math.floor(y*ny)*nx+Math.floor(x*nx)]<2;
    },
    render(steps:number, stamp:boolean) {
      for (; warm>0; warm--) step(1,12);
      for (let i=0; i<steps; i++) step(1,params.iterations);
      if (steps===0 && stamp) step(0,0);
      write(0);
      const encoder = device.createCommandEncoder();
      frames[index].display(encoder);
      device.queue.submit([encoder.finish()]);
    },
    dispose: gpu.dispose,
  };
}
