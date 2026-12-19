import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import { defaults, gridSize } from '../shallow/bathymetry';
import { createShallowSim, shallowPipelines } from '../shallow/solver';

export default defineDemo({
  title: '浅水波纹',
  subtitle: 'SHALLOW WATER',
  settings: '水波参数',
  requiresGPU: true,
  hint: '点击或拖动水面造波 · 观察浅滩折射与防波堤绕射',
  resetLabel: '重置水面',
  antialias: false,
  pixelRatio: 1.5,
}, (ui, renderer) => {
  const params = defaults('archipelago');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const pipelines = shallowPipelines(gpu);
  canvas.style.touchAction = 'none';
  canvas.style.cursor = 'crosshair';

  let sim: ReturnType<typeof createShallowSim> | undefined;
  let accumulator = 0;
  let pointerDown = false;
  let brush = { x: 0.5, y: 0.5, strength: 0 };

  function status() {
    if (!sim) return;
    ui.metric.textContent = `${sim.nx} × ${sim.ny}`;
    ui.caption.textContent = params.wavemaker
      ? `左岸造波 ${params.frequency.toFixed(1)} Hz · c = √(gH)`
      : '自由造波 · 点击水面激发波纹';
  }

  function rebuild(force = false) {
    const [nx, ny] = gridSize(canvas.width, canvas.height, params.resolution);
    if (!force && sim && sim.nx === nx && sim.ny === ny) return;
    sim?.dispose();
    sim = createShallowSim(pipelines, nx, ny, params);
    sim.clearAndWarmup(canvas.width, canvas.height);
    accumulator = 0;
    status();
  }

  function reset() {
    if (!sim) return;
    sim.clearAndWarmup(canvas.width, canvas.height);
    accumulator = 0;
    status();
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      Object.assign(params, defaults(params.preset), { resolution: params.resolution });
      reset();
    } else if (key === 'resolution') {
      rebuild(true);
    } else if (key === 'depthScale') {
      sim?.updateBed();
    }
    status();
  });

  fields.presets('preset', '海域地貌', [
    ['archipelago', '群岛折射', 'mountain'],
    ['harbor', '双缝防波堤', 'grid'],
    ['atoll', '环形珊瑚礁', 'ring'],
  ]);
  fields.shortcut('wavemaker', '造波器', 'wave');
  fields.shortcut('contours', '等深线', 'aerial');
  fields.range('frequency', '波浪频率', 2.0, 12.0, 0.2, ' Hz');
  fields.range('amplitude', '造波振幅', 0.04, 0.28, 0.01);
  fields.range('gravity', '重力系数', 0.4, 2.0, 0.05, '×');
  fields.range('depthScale', '水深倍率', 0.55, 1.45, 0.05, '×');
  fields.range('damping', '阻尼耗散', 0.0, 0.25, 0.005);
  fields.range('brushRadius', '波纹半径', 0.015, 0.08, 0.005);
  fields.select('view', '观察模式', [
    [0, '真实海面'],
    [1, '折射焦散'],
    [2, '波高与等深线'],
    [3, '流速场'],
  ]);
  fields.select('resolution', '网格分辨率', [
    [256, '256'],
    [384, '384'],
    [512, '512'],
  ]);

  function pointerCoords(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height))),
    };
  }

  const { signal } = ui;
  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    pointerDown = true;
    const p = pointerCoords(e);
    brush = { x: p.x, y: p.y, strength: 1.8 };
    ui.invalidate();
  }, { signal });

  canvas.addEventListener('pointermove', e => {
    if (!e.isPrimary || !pointerDown) return;
    const p = pointerCoords(e);
    brush = { x: p.x, y: p.y, strength: 1.25 };
    ui.invalidate();
  }, { signal });

  const stop = () => {
    pointerDown = false;
    brush.strength = 0;
  };
  canvas.addEventListener('pointerup', stop, { signal });
  canvas.addEventListener('lostpointercapture', stop, { signal });

  return {
    reset,
    defaults() {
      Object.assign(params, defaults(params.preset));
      rebuild(false);
      sim?.updateBed();
      status();
    },
    resize() {
      rebuild(false);
    },
    render(dt, dirty) {
      if (!sim) rebuild(true);
      if (!sim) return false;
      const stepInterval = 1 / 60;
      let steps = 0;
      if (dt > 0) {
        accumulator = Math.min(accumulator + dt, stepInterval * 3);
        while (accumulator >= stepInterval) {
          accumulator -= stepInterval;
          steps += 6;
        }
      }
      if (steps === 0 && !dirty) return false;
      const activeBrush = pointerDown ? brush : { x: 0, y: 0, strength: 0 };
      sim.stepAndRender(steps, canvas.width, canvas.height, activeBrush);
      if (pointerDown) brush.strength = 0.9;
      return true;
    },
    dispose() {
      sim?.dispose();
      gpu.dispose();
    },
  };
});
