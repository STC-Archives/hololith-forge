import { defineDemo } from '../ui/demoPage';
import { defaults, gridSize } from '../wind/domain';
import { createWind, windPipelines } from '../wind/engine';

export default defineDemo({
  title: '彩烟风洞', subtitle: 'NAVIER–STOKES', settings: '流场调节', requiresGPU: true,
  hint: '拖动障碍物 · 划动注入彩烟', resetLabel: '重置流场', antialias: false, pixelRatio: 1.6,
}, (ui,renderer) => {
  const params = defaults('vortex');
  const canvas = renderer.domElement;
  const pipelines = windPipelines(renderer);
  canvas.style.touchAction = 'none';
  let wind: ReturnType<typeof createWind> | undefined;
  let accumulator = 0, stamp = false;
  function caption() {
    if (!wind) return;
    radius.disabled = params.setup === 'plume';
    angle.disabled = params.setup !== 'foil';
    ui.metric.textContent = `${wind.nx} × ${wind.ny}`;
    ui.caption.textContent = `交错网格 · ${params.iterations} 次投影迭代`;
    ui.hint.textContent = params.setup === 'plume' ? '在烟羽中划动注入彩烟' : '拖动障碍物 · 划动注入彩烟';
  }
  function resize() {
    const [nx,ny] = gridSize(canvas.width,canvas.height,params.resolution);
    if (wind && wind.nx===nx && wind.ny===ny) return;
    wind?.dispose();
    wind = createWind(pipelines,params,canvas.width,canvas.height);
    caption();
  }
  function reset() {
    const { x,y } = defaults(params.setup);
    Object.assign(params,{ x,y });
    accumulator = 0;
    wind?.reset();
    caption();
  }
  const fields = ui.panel.bind(params, key => {
    if (key==='setup') {
      Object.assign(params,defaults(params.setup), { resolution: params.resolution });
      reset();
    }
    if (key==='resolution') resize();
    if (key==='angle' || key==='radius') wind?.boundary();
    caption();
  });
  fields.presets('setup','风洞实验',[
    ['vortex','卡门涡街','swirl'], ['foil','翼型绕流','free'], ['plume','浮升烟羽','fire'],
  ]);
  fields.range('speed','流入速度',0.3,1.5,0.05,'×');
  fields.range('curl','涡量增强',0,0.45,0.01);
  fields.range('viscosity','黏度',0,0.1,0.002);
  fields.range('retention','烟雾留存',0.96,1,0.001);
  fields.range('nozzle','喷口宽度',0.25,3,0.05,'×');
  const radius = fields.range('radius','障碍尺寸',0.45,1.65,0.05,'×');
  const angle = fields.range('angle','翼型倾角',-45,45,1,'°');
  fields.color('color','注入颜色');
  fields.range('brush','笔刷半径',0.02,0.18,0.01);
  fields.group('流场分析');
  fields.select('view','观察层',[[0,'彩色烟羽'],[1,'涡量'],[2,'压力'],[3,'速度大小']]);
  fields.select('resolution','长边网格',[[384,'384'],[576,'576'],[768,'768']]);
  fields.select('iterations','压力迭代',[[12,'12 次'],[24,'24 次'],[40,'40 次']]);
  fields.shortcut('vectors','速度箭头','gale');

  let drag: { solid: boolean; x: number; y: number } | null = null;
  function position(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX-r.left)/r.width, y: (e.clientY-r.top)/r.height };
  }
  function move(e: PointerEvent) {
    if (!e.isPrimary || !wind) return;
    const {x,y} = position(e);
    if (!drag) {
      canvas.style.cursor = wind.hit(x,y) ? 'grab' : 'crosshair';
      return;
    }
    if (drag.solid) {
      params.x = Math.min(0.92,Math.max(0.08,params.x+x-drag.x));
      params.y = Math.min(0.91,Math.max(0.09,params.y+y-drag.y));
      wind.boundary();
    } else {
      Object.assign(wind.brush,{ x,y,dx:x-drag.x,dy:y-drag.y });
      stamp = true;
    }
    Object.assign(drag,{x,y});
    ui.invalidate();
  }
  const { signal } = ui;
  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary || !wind) return;
    const {x,y} = position(e);
    drag = { x,y,solid:wind.hit(x,y) };
    canvas.setPointerCapture(e.pointerId);
    move(e);
  }, {signal});
  canvas.addEventListener('pointermove', move, {signal});
  canvas.addEventListener('lostpointercapture', () => { drag=null; }, {signal});
  return {
    reset, resize,
    defaults() {
      Object.assign(params, defaults(params.setup));
      resize();
      reset();
    },
    render(dt,dirty) {
      accumulator = Math.min(3,accumulator+dt*60);
      // Keep a half-step of slack around 60 Hz so that scheduler jitter
      // can't alternate a dropped frame with a double simulation step.
      const steps = dt>0 && accumulator>=.5 ? Math.max(1,Math.floor(accumulator)) : 0;
      accumulator -= steps;
      if (!dirty && !steps && !stamp) return false;
      wind?.render(steps,stamp);
      stamp = false;
      if (!drag && wind) wind.brush.x = -1;
    },
    dispose() { wind?.dispose(); },
  };
});
