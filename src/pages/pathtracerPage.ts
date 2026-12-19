import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  DEFAULT_PATHTRACER_PARAMS,
  PATHTRACER_RESOLUTIONS,
  createPathTracer,
  type PathTracerParams,
} from '../pathtracer/createPathTracer';
import { defineDemo } from '../ui/demoPage';

export const mountPathTracerPage = defineDemo({
  title: '路径追踪', subtitle: 'PATH TRACER', settings: '采样调节',
  hint: '拖动环视 · 静止后累积采样', antialias: false, requiresGPU: true,
  minAspect: 0.98,
}, (ui, renderer) => {
  const params: PathTracerParams = { ...DEFAULT_PATHTRACER_PARAMS };

  const scene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewCamera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    100,
  );
  viewCamera.position.set(0.15, 0.08, 5.55);

  let pt = createPathTracer(params);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pt.material);
  scene.add(quad);
  let samples = 0, frame = 0, needsReset = true;
  const requestReset = () => { needsReset = true; };

  const controls = new OrbitControls(viewCamera, renderer.domElement);
  controls.enableDamping = false;
  controls.enablePan = false;
  controls.minDistance = 3.2;
  controls.maxDistance = 8.5;
  controls.minAzimuthAngle = -Math.PI * 0.28;
  controls.maxAzimuthAngle = Math.PI * 0.28;
  controls.minPolarAngle = Math.PI * 0.34;
  controls.maxPolarAngle = Math.PI * 0.64;
  controls.target.set(0, -0.25, -0.35);
  ui.orbit(controls);

  controls.addEventListener('change', requestReset);

  const sync = (key?: keyof PathTracerParams) => {
    if (PATHTRACER_RESOLUTIONS[params.resolution].width !== pt.width) {
      pt.dispose();
      pt = createPathTracer(params);
      quad.material = pt.material;
    }
    pt.syncParams(params);
    ui.caption.textContent = `${pt.width} × ${pt.height} · ${params.useNEE ? 'NEE 采样' : '朴素采样'}`;
    if (key !== 'exposure') requestReset();
  };
  const fields = ui.panel.bind(params, sync);
  fields.presets('resolution', '追踪分辨率', [
    ['fast', '960 × 600'], ['hd', '1280 × 800'], ['ultra', '1600 × 1000'],
  ]);
  fields.shortcut('useNEE', 'NEE 直接采样', 'light');
  fields.toggle('useNEE', 'NEE 直接光源采样');
  fields.range('maxBounces', '最大弹射', 2, 8, 1);
  fields.range('lightIntensity', '顶灯亮度', 4, 26, 0.5);
  fields.range('orbIntensity', '能量球亮度', 0, 14, 0.5);
  fields.range('metalRoughness', '金球粗糙度', 0, 0.45, 0.01);
  fields.range('glassIOR', '玻璃折射率', 1.05, 2.2, 0.01);
  fields.range('exposure', '曝光', 0.4, 2, 0.05);
  ui.panel.button('重新累积采样', requestReset, 'reset');
  sync();
  return {
    defaults() {
      Object.assign(params, DEFAULT_PATHTRACER_PARAMS, { resolution: params.resolution });
      sync();
    },
    resize: requestReset,
    animate: () => needsReset || samples < 4096,
    render(dt) {
      if (needsReset) {
        renderer.compute(pt.computeReset);
        samples = 0;
        needsReset = false;
      }
      // A new camera or scene gets a single preview batch while paused.
      // Changing only exposure reuses the existing radiance buffer.
      if (dt > 0 || samples === 0) {
        pt.syncCamera(viewCamera, viewCamera.aspect);
        const batch = dt === 0 ? 12 : params.resolution === 'ultra' ? 1 : 2;
        for (let i = 0; i < batch; i++) {
          pt.setFrameIndex(++frame);
          renderer.compute(pt.computeTrace);
          samples++;
        }
        ui.metric.textContent = `${samples} SPP`;
      }
      renderer.render(scene, quadCamera);
    },
    dispose() {
      controls.removeEventListener('change', requestReset);
      quad.geometry.dispose();
      pt.dispose();
    },
  };
});
