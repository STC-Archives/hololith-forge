import { defineDemo } from '../ui/demoPage';
import { getGPU, type Dispatch } from '../gpu/device';
import { noiseTable } from '../gpu/noiseTable';
import { bloom } from '../gpu/bloom';
import { defaults, limbPathFactor, presetValues, type AuroraPreset } from '../aurora/atmosphere';
import { auroraComputeCode, auroraCurtainCode, auroraTonemapFrag, CURTAIN_SIZE } from '../aurora/shader';

export default defineDemo({
  title: '极光辉光',
  subtitle: 'VOLUMETRIC AURORA',
  settings: '极光参数',
  requiresGPU: true,
  hint: '拖动环视夜空 · 滚轮或双指缩放',
  resetLabel: '重置视角',
  antialias: false,
  pixelRatio: 1.5,
}, (ui, renderer) => {
  const params = defaults('substorm');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const settings = gpu.uniform('aurora params', Array(16).fill(0));
  const noise = noiseTable(gpu);
  const curtainMap = gpu.texture('aurora curtain field', CURTAIN_SIZE, CURTAIN_SIZE, 'rgba16float');
  const curtainSampler = gpu.device.createSampler({
    minFilter: 'linear', magFilter: 'linear',
    addressModeU: 'mirror-repeat', addressModeV: 'mirror-repeat',
  });
  const bakeCurtain = gpu.kernel('aurora · curtain field', auroraCurtainCode)(
    [settings, curtainMap, noise.texture, noise.sampler],
    CURTAIN_SIZE / 8,
    CURTAIN_SIZE / 8,
  );
  const trace = gpu.kernel('aurora · volumetric', auroraComputeCode);
  const tonemap = gpu.screenPipeline('aurora · tonemap', auroraTonemapFrag);
  const glow = bloom(gpu);

  const data = new Float32Array(16);
  let images: ReturnType<typeof glow> | undefined;
  let renderSky: Dispatch | undefined;
  let present: ReturnType<typeof gpu.screen> | undefined;
  let clock = 0;
  const rad = Math.PI / 180;

  function status() {
    const limb = limbPathFactor(Math.sin(Math.max(0.02, params.elevation * rad)));
    ui.metric.textContent = `${params.elevation.toFixed(0)}° 仰角`;
    ui.caption.textContent = `${params.steps} 步体积积分 · 光程 ${limb.toFixed(1)}×`;
  }

  function reset() {
    const { elevation, azimuth, fov } = presetValues[params.preset];
    Object.assign(params, { elevation, azimuth, fov });
    status();
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') Object.assign(params, defaults(params.preset));
    status();
  });

  fields.presets('preset', '极光观测', [
    ['substorm', '极光亚暴', 'spark'],
    ['corona', '天顶冕状', 'clear'],
    ['airglow', '高空辉光', 'moon'],
  ]);
  fields.shortcut('airglow', '高空辉光', 'wave');
  fields.shortcut('reflection', '湖面倒影', 'aerial');
  fields.range('intensity', '极光亮度', 0.2, 2.6, 0.05);
  fields.range('activity', '磁暴强度', 0.2, 2.0, 0.05);
  fields.range('speed', '飘动速度', 0.0, 2.5, 0.05, '×');
  fields.range('curtains', '帘幕密度', 0.4, 1.8, 0.05);
  fields.range('airglowPower', '辉光强度', 0.0, 2.4, 0.05);
  fields.range('glare', '镜头辉光', 0.0, 0.9, 0.02);
  fields.range('stars', '星空亮度', 0.0, 2.0, 0.1);
  fields.range('steps', '积分步数', 20, 64, 4);
  fields.select('palette', '光谱配色', [
    [0, '经典氧氮光谱'],
    [1, '极地碧青'],
    [2, '紫红磁暴'],
  ]);
  status();

  // Pointer look-around + pinch/wheel FOV zoom
  const pointers = new Map<number, { x: number; y: number }>();
  const span = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const zoom = (factor: number) => {
    params.fov = Math.min(82, Math.max(28, params.fov * factor));
    ui.panel.refresh();
  };

  const { signal } = ui;
  canvas.style.touchAction = 'none';
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || pointers.size === 2) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.style.cursor = 'grabbing';
  }, { signal });

  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (pointers.size === 2) {
      const before = span();
      p.x = e.clientX;
      p.y = e.clientY;
      if (before > 3 && span() > 3) zoom(before / span());
      return;
    }
    params.azimuth -= ((e.clientX - p.x) * Math.PI) / canvas.clientWidth;
    params.elevation = Math.max(-8, Math.min(84, params.elevation + ((e.clientY - p.y) * 95) / canvas.clientHeight));
    p.x = e.clientX;
    p.y = e.clientY;
    status();
    ui.panel.refresh();
  }, { signal });

  canvas.addEventListener('lostpointercapture', e => {
    pointers.delete(e.pointerId);
    if (!pointers.size) canvas.style.cursor = 'grab';
  }, { signal });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * (e.deltaMode === 0 ? 0.0008 : 0.02)));
  }, { passive: false, signal });

  return {
    reset,
    defaults() {
      Object.assign(params, defaults(params.preset as AuroraPreset));
      status();
    },
    resize() {
      const { width, height } = canvas;
      images?.dispose();
      images = glow(width, height);
      renderSky = trace(
        [settings, images.source, curtainMap, curtainSampler, noise.texture, noise.sampler],
        Math.ceil(width / 8),
        Math.ceil(height / 8),
      );
      present = tonemap([settings, images.source, images.glow, images.linear]);
    },
    animate: () => params.speed > 0,
    render(dt) {
      clock += dt * params.speed;
      const { width, height } = canvas;
      const fovTan = Math.tan(0.5 * params.fov * rad) * Math.max(1, (height * 0.9) / width);
      data.set([
        params.azimuth, params.elevation * rad, fovTan, clock,
        width, height, params.steps, params.palette,
        params.intensity, params.activity, params.curtains, params.stars,
        +params.airglow, params.airglowPower, +params.reflection, params.glare,
      ]);
      gpu.device.queue.writeBuffer(settings, 0, data);

      const encoder = gpu.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      noise.prepare(pass);
      bakeCurtain(pass);
      renderSky!(pass);
      if (params.glare > 0) images!.dispatch(pass);
      pass.end();
      present!(encoder);
      gpu.device.queue.submit([encoder.finish()]);
    },
    dispose() {
      images?.dispose();
      gpu.dispose();
    },
  };
});
