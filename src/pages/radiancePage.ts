import { defineDemo } from '../ui/demoPage';
import { artScale, drawScene, paintStroke, type Setting, type Stroke, type Tool } from '../radiance/artwork';
import { createLightField } from '../radiance/lightField';
import { mapSize } from '../radiance/layout';

const defaults = (setting: Setting) => ({
  setting, tool: 'lamp' as Tool, size: 18, color: '#ff6d32',
  power: 1.4, bounce: 0.68, exposure: 1.35, haze: setting !== 'bench',
  moving: setting !== 'bench', debug: 0, resolution: 768,
});

export default defineDemo({
  title: '辉光沙盒', subtitle: 'RADIANCE CASCADES', settings: '光照调节', requiresGPU: true,
  hint: '拖动画笔 · 右键擦除', resetLabel: '重置画布', antialias: false, pixelRatio: 1.6,
}, (ui, renderer) => {
  const params = defaults('temple');
  const art = document.createElement('canvas');
  const ctx = art.getContext('2d')!;
  const canvas = renderer.domElement;
  canvas.style.cursor = 'crosshair';
  canvas.style.touchAction = 'none';
  const strokes: Stroke[] = [];
  let blank = false, active: Stroke | null = null;
  let light: ReturnType<typeof createLightField> | undefined;
  function repaint() {
    ctx.clearRect(0,0,art.width,art.height);
    if (!blank) drawScene(ctx, params.setting);
    for (const stroke of strokes) paintStroke(ctx, stroke);
    light?.invalidate();
    ui.invalidate();
  }
  function reset() {
    strokes.length = 0;
    active = null;
    blank = false;
    params.moving = params.setting !== 'bench';
    repaint();
  }
  function resize() {
    const [w,h] = mapSize(canvas.width, canvas.height, params.resolution);
    if (art.width === w && art.height === h && light) return;
    light?.dispose();
    art.width = w;
    art.height = h;
    light = createLightField(renderer, art);
    ui.metric.textContent = '5 级辐射场';
    ui.caption.textContent = `${w} × ${h} · JFA`;
    repaint();
  }

  const tools = { lamp: '光笔', solid: '墙体', erase: '擦除' };
  const labels = Object.keys(tools) as Tool[];
  const brush = ui.panel.button('光笔', () => {
    params.tool = labels[(labels.indexOf(params.tool)+1) % labels.length];
    updateBrush();
  }, 'light', ui.panel.quick);
  function updateBrush() {
    brush.lastChild!.textContent = tools[params.tool];
    brush.title = '切换画笔 · 当前' + tools[params.tool];
  }
  ui.panel.button('撤销', () => { strokes.pop(); repaint(); }, 'undo', ui.panel.quick);
  const fields = ui.panel.bind(params, key => {
    if (key === 'setting') {
      Object.assign(params, defaults(params.setting), { resolution: params.resolution });
      reset();
    }
    if (key === 'resolution') resize();
    if (key==='moving' || key==='power' || key==='bounce') light?.relight();
    updateBrush();
  });
  fields.presets('setting', '光照场景', [
    ['temple','日轮遗迹','ring'], ['neon','霓虹街巷','grid'], ['bench','光学台','light'],
  ]);
  fields.select('tool', '画笔', labels.map(k => [k, tools[k]]));
  fields.color('color', '光源颜色');
  fields.range('size', '笔刷大小', 3, 72, 1);
  fields.range('power', '发光强度', 0.1, 4, 0.05);
  fields.range('bounce', '漫反射', 0, 1, 0.02);
  fields.range('exposure', '曝光', 0.1, 3, 0.05);
  fields.toggle('moving', '游动光球');
  fields.toggle('haze', '雾与微尘');
  fields.group('场的分解');
  fields.select('debug','观察层', [[0,'完整画面'], [1,'辐射场'], [2,'距离场']]);
  fields.select('resolution', '长边像素', [[512,'512'], [768,'768'], [896,'896']]);
  ui.panel.button('清空画布', () => {
    blank = true;
    params.moving = false;
    strokes.length = 0;
    active = null;
    repaint();
  }, 'off');

  function mark(event: PointerEvent) {
    if (!active) return;
    const rect = canvas.getBoundingClientRect();
    const point: [number,number] = [(event.clientX-rect.left)/rect.width, (event.clientY-rect.top)/rect.height];
    active.points.push(point);
    paintStroke(ctx, { ...active, points: active.points.slice(-2) });
    light?.invalidate();
    ui.invalidate();
  }
  const { signal } = ui;
  canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal });
  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    active = { tool: e.button===2 ? 'erase' : params.tool, color: params.color, size: params.size, points: [] };
    strokes.push(active);
    mark(e);
  }, { signal });
  canvas.addEventListener('pointermove', e => { if (e.isPrimary) mark(e); }, { signal });
  canvas.addEventListener('lostpointercapture', () => { active = null; }, { signal });
  return {
    resize, reset,
    defaults() {
      Object.assign(params, defaults(params.setting));
      updateBrush();
      resize();
      light?.relight();
    },
    animate:()=>params.moving || (params.debug!==2 &&
      ((params.debug===0 && params.haze) || Boolean(light?.settling()))),
    render() {
      const t = ui.time.value;
      const scale = artScale(art.width, art.height, params.setting);
      const x = art.width/2 + Math.sin(t*0.59)*162*scale;
      const y = art.height/2 + (45+Math.cos(t*1.8)*21)*scale;
      light?.render(params,t,x,y,7*scale,ui.paused);
    },
    dispose() { light?.dispose(); },
  };
});
