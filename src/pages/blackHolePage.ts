import { defineDemo } from '../ui/demoPage';
import { getGPU, type Dispatch } from '../gpu/device';
import { noiseTable } from '../gpu/noiseTable';
import { bloom } from '../gpu/bloom';
import { shadowAngle } from '../blackHole/orbit';
import { rayTable } from '../blackHole/trace';
import { renderDisk, updateDisk, finish } from '../blackHole/disk';

const presets={
  amber:{elevation:5.8,distance:36,outer:20,power:1.58,glare:.31,palette:0,fov:38},
  ion:{elevation:21,distance:39,outer:18,power:1.49,glare:.3,palette:1,fov:38},
  polar:{elevation:61,distance:45,outer:16,power:1.59,glare:.25,palette:2,fov:48},
};
type Preset = keyof typeof presets;
function defaults(preset:Preset) {
  return {
    preset,...presets[preset],azimuth:0,stars:1,speed:1,curved:true,shift:true,disk:true,
  };
}

export default defineDemo({
  title:'黑洞吸积盘',subtitle:'SCHWARZSCHILD',settings:'观测参数',requiresGPU:true,
  hint:'拖动环视 · 滚轮或双指缩放',antialias:false,pixelRatio:1.65,resetLabel:'重置视角',
},(ui,renderer)=>{
  const params=defaults('amber');
  const canvas=renderer.domElement;
  const gpu=getGPU(renderer);
  const settings=gpu.uniform('static observer',Array(16).fill(0));
  const noise=noiseTable(gpu);
  const orbits=rayTable(gpu,settings);
  const shade=gpu.kernel('bent rays and disk intersections',renderDisk);
  const animateDisk=gpu.kernel('advect cached disk intersections',updateDisk);
  const tonemap=gpu.screenPipeline('disk tonemapping',finish);
  const glow=bloom(gpu);
  const data=new Float32Array(16);
  let records:GPUTexture | undefined;
  let cached=false, cacheable=false;
  let images:ReturnType<typeof glow> | undefined;
  let sample:Dispatch, update:Dispatch, present:ReturnType<typeof gpu.screen>;
  let clock=0, lastDistance=0, lastCurve=false;
  const radians=Math.PI/180;
  function status() {
    ui.metric.textContent=`${params.elevation.toFixed(1)}° 仰角`;
    const size=shadowAngle(params.distance,params.curved).toFixed(1);
    ui.caption.textContent=`${params.distance} M · 阴影直径 ${size}°`;
  }
  function reset() {
    cached=false;
    const {elevation,fov,distance}=presets[params.preset];
    Object.assign(params,{azimuth:0,elevation,distance,fov});
    status();
  }
  const fields=ui.panel.bind(params,key=>{
    if (key==='preset') Object.assign(params,defaults(params.preset));
    if (!['palette','power','shift','speed','glare'].includes(key)) cached=false;
    status();
  });
  fields.presets('preset','吸积盘观测',[
    ['amber','金色薄盘','ring'],['ion','蓝焰','fire'],['polar','极区俯瞰','aerial'],
  ]);
  fields.shortcut('curved','透镜','orbit');
  fields.shortcut('shift','频移','wave');
  fields.range('elevation','观测仰角',1,89,.1,'°');
  fields.range('distance','观测距离',26,64,1,' M');
  fields.range('fov','基准视场',18,69,1,'°');
  fields.range('outer','盘面外半径',10,25,1,' M');
  fields.range('power','盘面亮度',.3,5,.01);
  fields.range('glare','镜头辉光',0,1.2,.01);
  fields.range('stars','星空亮度',0,2.4,.1);
  fields.range('speed','旋转速度',0,3,.1,'×');
  fields.select('palette','发光配色',[[0,'暖色辐射'],[1,'离子蓝'],[2,'频移伪彩']]);
  fields.toggle('disk','显示吸积盘');
  status();
  const pointers=new Map<number,{x:number,y:number}>();
  function span() {
    const [a,b]=pointers.values();
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  function zoom(factor:number) {
    cached=false;
    params.fov=Math.min(69,Math.max(18,params.fov*factor));
    ui.panel.refresh();
  }
  const {signal}=ui;
  canvas.style.touchAction='none';
  canvas.style.cursor='grab';
  canvas.addEventListener('pointerdown',e=>{
    if (e.button!==0 || pointers.size===2) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    canvas.style.cursor='grabbing';
  },{signal});
  canvas.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId);
    if (!p) return;
    if (pointers.size===2) {
      const before=span();
      p.x=e.clientX;
      p.y=e.clientY;
      if (before>3 && span()>3) zoom(before/span());
      return;
    }
    cached=false;
    params.azimuth-=(e.clientX-p.x)*Math.PI/canvas.clientWidth;
    params.elevation=Math.max(1,Math.min(89,params.elevation+(e.clientY-p.y)*100/canvas.clientHeight));
    p.x=e.clientX;
    p.y=e.clientY;
    status();
    ui.panel.refresh();
  },{signal});
  canvas.addEventListener('lostpointercapture',e=>{
    pointers.delete(e.pointerId);
    if (!pointers.size) canvas.style.cursor='grab';
  },{signal});
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    zoom(Math.exp(e.deltaY*(e.deltaMode===0?.00083:.023)));
  },{passive:false,signal});

  return {
    reset,
    defaults() {
      cached=false;
      Object.assign(params,defaults(params.preset));
      status();
    },
    resize() {
      const {width,height}=canvas;
      images?.dispose();
      images=glow(width,height);
      records?.destroy();
      // Limit auxiliary storage to 96 MiB, even on very large displays.
      cacheable=width*height*16<=96*1024*1024;
      cached=false;
      records=gpu.device.createTexture({
        label:'stationary disk intersections',size:cacheable?[width,height]:[1,1],format:'rgba32uint',
        usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.STORAGE_BINDING,
      });
      const bindings=[settings,orbits.path,orbits.fate,images.source,records,noise.texture,noise.sampler];
      const x=Math.ceil(width/8),y=Math.ceil(height/8);
      sample=shade(bindings,x,y);
      update=animateDisk(bindings,x,y);
      present=tonemap([settings,images.source,images.glow,images.linear]);
    },
    animate:()=>params.disk && params.speed>0,
    render(dt,dirty) {
      clock+=dt*params.speed*7;
      const {width,height}=canvas;
      const fov=Math.tan(.5*params.fov*radians)*Math.max(1,height*.99/width);
      // While sliders or a zoom gesture invalidate the camera every frame,
      // avoid writing a full hit texture that will never be used.
      const remember=cacheable && !pointers.size && params.disk && (cached || !dirty || lastDistance===0);
      data.set([
        params.distance,params.elevation*radians,params.azimuth,fov,
        width,height,clock,+params.curved,
        params.outer,params.power,+params.shift,params.palette,
        params.glare,params.stars,+params.disk,+remember,
      ]);
      gpu.device.queue.writeBuffer(settings,0,data);
      const encoder=gpu.device.createCommandEncoder();
      const pass=encoder.beginComputePass();
      noise.prepare(pass);
      if (lastDistance!==params.distance || lastCurve!==params.curved) {
        orbits.dispatch(pass);
        lastDistance=params.distance;
        lastCurve=params.curved;
      }
      if (cached) update(pass);
      else sample(pass);
      cached=remember;
      if (params.glare>0) images!.dispatch(pass);
      pass.end();
      present(encoder);
      gpu.device.queue.submit([encoder.finish()]);
    },
    dispose() {
      records?.destroy();
      images?.dispose();
      gpu.dispose();
    },
  };
});
