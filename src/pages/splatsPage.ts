import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import { generateExhibit, SPLAT_COUNT, type ExhibitId } from '../splats/exhibits';
import { createSplatRenderer } from '../splats/pipeline';

interface ExhibitPreset {
  scale: number;
  opacity: number;
  cutoff: number;
  bg: readonly [number, number, number];
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
}

const presets: Record<ExhibitId, ExhibitPreset> = {
  armillary: {
    scale: 1.0, opacity: 1.0, cutoff: 2.8,
    bg: [0.06, 0.07, 0.14], eye: [3.2, 1.35, 3.85], target: [0, -0.05, 0],
  },
  bonsai: {
    scale: 1.0, opacity: 1.0, cutoff: 2.75,
    bg: [0.05, 0.10, 0.11], eye: [2.85, 1.05, 3.65], target: [-0.08, 0.08, 0],
  },
  coral: {
    scale: 1.05, opacity: 1.0, cutoff: 2.85,
    bg: [0.03, 0.09, 0.15], eye: [2.75, 0.92, 3.95], target: [0, -0.08, 0],
  },
};

function defaults(preset: ExhibitId) {
  const { scale, opacity, cutoff } = presets[preset];
  return {
    preset,
    scale,
    opacity,
    cutoff,
    sorted: true,
    anisotropic: true,
    viewMode: 0,
    autoRotate: true,
  };
}

export default defineDemo({
  title: '高斯泼溅',
  subtitle: '3DGS · EWA',
  settings: '泼溅参数',
  requiresGPU: true,
  hint: '拖动环视 · 滚轮缩放 · 切换排序与各向异性对比',
  antialias: false,
  pixelRatio: 1.5,
  minAspect: 1.05,
  resetLabel: '重置视角',
}, (ui, renderer) => {
  const params = defaults('armillary');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const splats = createSplatRenderer(gpu);
  const cache = new Map<ExhibitId, Float32Array>();

  const camera = new THREE.PerspectiveCamera(40, 1, 0.15, 50);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.72;
  controls.minDistance = 1.9;
  controls.maxDistance = 9.5;
  controls.maxPolarAngle = Math.PI * 0.82;
  controls.minPolarAngle = Math.PI * 0.1;

  function pose(preset: ExhibitId) {
    const p = presets[preset];
    camera.position.set(p.eye[0], p.eye[1], p.eye[2]);
    controls.target.set(p.target[0], p.target[1], p.target[2]);
    controls.update();
    controls.saveState();
  }
  pose(params.preset);
  ui.orbit(controls, params);

  function loadExhibit(id: ExhibitId) {
    let data = cache.get(id);
    if (!data) {
      data = generateExhibit(id);
      cache.set(id, data);
    }
    splats.upload(data);
  }
  loadExhibit(params.preset);

  function status() {
    ui.metric.textContent = SPLAT_COUNT.toLocaleString('zh-CN') + ' 高斯';
    ui.caption.textContent = `${params.sorted ? '深度排序开' : '未排序'} · ${params.anisotropic ? '各向异性椭圆' : '各向同性球面'}`;
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      const next = params.preset;
      Object.assign(params, defaults(next));
      loadExhibit(next);
      pose(next);
    }
    status();
  });

  fields.presets('preset', '画廊展品', [
    ['armillary', '青铜浑天仪', 'orbit'],
    ['bonsai', '琉璃盆景', 'spark'],
    ['coral', '幽海珊瑚礁', 'wave'],
  ]);
  fields.shortcut('sorted', '透明排序', 'aerial');
  fields.shortcut('anisotropic', '各向异性', 'ring');
  fields.range('scale', '泼溅尺度', 0.4, 2.2, 0.05, '×');
  fields.range('opacity', '不透明度', 0.25, 1.5, 0.05, '×');
  fields.range('cutoff', '截断半径', 1.6, 3.4, 0.05, 'σ');
  fields.select('viewMode', '显示模式', [
    [0, '常规着色'],
    [1, '椭圆轮廓'],
    [2, '深度分层'],
  ]);
  fields.toggle('autoRotate', '自动环视');
  status();

  return {
    animate: () => params.autoRotate,
    defaults() {
      Object.assign(params, defaults(params.preset));
      status();
    },
    reset() {
      pose(params.preset);
      status();
    },
    render() {
      camera.updateMatrixWorld();
      const { width, height } = canvas;
      const preset = presets[params.preset];
      splats.render(
        camera.matrixWorldInverse.elements,
        [camera.position.x, camera.position.y, camera.position.z],
        width,
        height,
        camera.fov,
        {
          scale: params.scale,
          opacity: params.opacity,
          cutoff: params.cutoff,
          anisotropic: params.anisotropic,
          sorted: params.sorted,
          viewMode: params.viewMode,
          bg: preset.bg,
        },
      );
    },
    dispose() {
      gpu.dispose();
    },
  };
});
