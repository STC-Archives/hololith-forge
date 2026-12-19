import { chromium } from 'playwright-core';
import { preview } from 'vite';

const routes = [
  'particles', 'raymarching', 'clouds', 'pathtracer', 'ocean', 'planet', 'collision-box',
  'radiance-cascades', 'wind-tunnel', 'walker', 'voxel-sculpt', 'clustered-lights', 'black-hole',
  'gaussian-splats', 'shallow-water', 'aurora',
  'meshlets', 'mpm', 'spectral-caustics',
  'erosion', 'svo', 'hair',
];

// Run only in the isolated benchmark page. Collect timestamps once after
// the measurement, without a readback or GPU fence inside the frame loop.
async function profile(frames) {
  const canvas = document.querySelector('.stage-canvas canvas');
  const device = canvas.getContext('webgpu')?.getConfiguration()?.device;
  if (!device) throw new Error('性能测试需要 WebGPU');
  const capacity = 4096;
  const querySet = device.features.has('timestamp-query')
    ? device.createQuerySet({ type:'timestamp', count:capacity }) : null;
  const passes = [];
  const active = new Set();
  let frame = -1, submissions = 0, dispatches = 0, draws = 0, fullFrame = frames;
  const restore = [];
  function observe(klass, name, handler) {
    const proto = klass.prototype;
    const original = proto[name];
    restore.push(() => { proto[name] = original; });
    proto[name] = function (...args) {
      if (frame>=0) handler(args);
      return original.apply(this,args);
    };
  }
  const raf = () => new Promise(requestAnimationFrame);
  try {
    if (querySet) {
      for (const method of ['beginComputePass','beginRenderPass']) {
        observe(GPUCommandEncoder,method,args=>{
          const i=passes.length*2;
          if (args[0]?.timestampWrites) return;
          if (i+2>capacity) { fullFrame = Math.min(fullFrame, frame); return; }
          passes.push(frame);
          args[0]={ ...args[0], timestampWrites:{
            querySet, beginningOfPassWriteIndex:i, endOfPassWriteIndex:i+1,
          } };
        });
      }
    }
    observe(GPUQueue,'submit',()=>{ submissions++; });
    observe(GPUComputePassEncoder,'dispatchWorkgroups',()=>{ dispatches++; });
    for (const method of ['draw','drawIndexed','drawIndirect','drawIndexedIndirect']) {
      observe(GPURenderPassEncoder,method,()=>{ draws++; active.add(frame); });
    }
    await device.queue.onSubmittedWorkDone();
    const start = await raf();
    let end;
    for (frame=0;frame<frames;frame++) end=await raf();
    frame=-1;
    if (!active.size) throw new Error('未观察到渲染帧');
    const mean = value => +(value/active.size).toFixed(2);
    const row = {
      canvas:`${canvas.width}×${canvas.height}`, fps:+(active.size*1000/(end-start)).toFixed(1),
      submits:mean(submissions), draws:mean(draws), dispatches:mean(dispatches),
    };
    if (!querySet) return row;
    const size = passes.length*16;
    const resolve = device.createBuffer({ size, usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC });
    const read = device.createBuffer({ size, usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST });
    const encoder = device.createCommandEncoder();
    encoder.resolveQuerySet(querySet,0,passes.length*2,resolve,0);
    encoder.copyBufferToBuffer(resolve,0,read,0,size);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const timestamps = new BigUint64Array(read.getMappedRange());
    const sums = new Float64Array(frames);
    passes.forEach((tick,i)=>{
      sums[tick]+=Number(timestamps[i*2+1]-timestamps[i*2])/1e6;
    });
    read.unmap();
    read.destroy();
    resolve.destroy();
    const sorted = Array.from(active).filter(tick => tick < fullFrame).map(tick => sums[tick]).sort((a,b)=>a-b);
    if (!sorted.length) return row;
    const percentile = p => +sorted[Math.floor(p*sorted.length)].toFixed(2);
    return { ...row, 'GPU P50 ms':percentile(.5), 'GPU P95 ms':percentile(.95) };
  } finally {
    for (const undo of restore) undo();
    querySet?.destroy();
  }
}

const server = await preview({ preview:{host:'127.0.0.1',port:0,open:false}, logLevel:'error' });
let browser;
try {
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath:process.env.CHROME_PATH } : {channel:'chrome'});
  const results = [];
  for (const route of routes) {
    const page=await browser.newPage({
      viewport:{width:1600,height:1000},deviceScaleFactor:1.5,reducedMotion:'no-preference',
    });
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',message=>{
      if (message.type()==='error' || /GPUValidationError|invalid (shader|bind group)/i.test(message.text())) {
        errors.push(message.text());
      }
    });
    await page.goto(server.resolvedUrls.local[0]+route);
    await page.locator('.stage-canvas canvas').waitFor();
    await page.locator('.lab-loading, .sea-loading').waitFor({state:'hidden',timeout:15000});
    await page.waitForTimeout(1320);
    results.push({ route, ...await page.evaluate(profile,150) });
    if (errors.length) throw new Error(route+' '+errors[0]);
    await page.close();
  }
  console.table(results);
} finally {
  await browser?.close();
  await server.close();
}
