import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import {
  DEFAULT_PATHTRACER_PARAMS,
  PT_HEIGHT,
  PT_WIDTH,
  createPathTracer,
  type PathTracerParams,
} from '../pathtracer/createPathTracer';
import type { PageInstance } from '../router/createRouter';

export async function mountPathTracerPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="pt-canvas-host"></div>
    <aside class="hud hud-rubik" aria-label="路径追踪状态面板">
      <div class="hud-header">
        <span class="badge" id="pt-backend-badge">INIT</span>
        <h1>WebGPU Compute · Path Tracer</h1>
      </div>
      <div class="hud-metrics hud-metrics-4">
        <div><span class="label">分辨率</span><strong>${PT_WIDTH}×${PT_HEIGHT}</strong></div>
        <div><span class="label">累积 SPP</span><strong id="pt-spp" class="status-solved">0</strong></div>
        <div><span class="label">弹射深度</span><strong id="pt-bounces">6</strong></div>
        <div><span class="label">FPS</span><strong id="pt-fps">-</strong></div>
      </div>
      <p class="hud-hint">蒙特卡洛全局光照（Cornell Box 红/青溢色 + 黄金反射 + 物理折射玻璃）· 拖动相机自动重采样，静止 2 秒收敛至照片级画面</p>
    </aside>
  `;

  const container = root.querySelector<HTMLElement>('#pt-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#pt-backend-badge')!;
  const sppEl = root.querySelector<HTMLElement>('#pt-spp')!;
  const bouncesEl = root.querySelector<HTMLElement>('#pt-bounces')!;
  const fpsEl = root.querySelector<HTMLElement>('#pt-fps')!;

  const params: PathTracerParams = { ...DEFAULT_PATHTRACER_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewCamera = new THREE.PerspectiveCamera(46, PT_WIDTH / PT_HEIGHT, 0.1, 100);
  viewCamera.position.set(0.15, 0.08, 5.55);

  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    renderer.dispose();
    return { dispose: () => {} };
  }

  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  badgeEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL Fallback';
  badgeEl.classList.toggle('fallback', !isWebGPU);

  const pt = createPathTracer(params);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, pt.material);
  scene.add(quadMesh);

  await renderer.computeAsync(pt.computeReset);

  const controls = new OrbitControls(viewCamera, renderer.domElement);
  controls.enableDamping = false; // 关闭阻尼让松手后立刻开始静止收敛
  controls.enablePan = false;
  controls.minDistance = 3.2;
  controls.maxDistance = 8.5;
  controls.minAzimuthAngle = -Math.PI * 0.28;
  controls.maxAzimuthAngle = Math.PI * 0.28;
  controls.minPolarAngle = Math.PI * 0.34;
  controls.maxPolarAngle = Math.PI * 0.64;
  controls.target.set(0, -0.25, -0.35);
  controls.update();

  let sppCount = 0;
  let frameCounter = 0;
  let needsReset = false;

  const requestReset = () => {
    needsReset = true;
  };

  controls.addEventListener('change', requestReset);

  // lil-gui 控制面板
  const gui = new GUI({ title: 'Monte Carlo Path Tracer', width: 286 });
  const syncAndReset = () => {
    pt.syncParams(params);
    bouncesEl.textContent = String(params.maxBounces);
    requestReset();
  };

  gui.add(params, 'maxBounces', 2, 8, 1).name('最大弹射次数').onChange(syncAndReset);
  gui.add(params, 'lightIntensity', 4.0, 26.0, 0.5).name('顶灯面光源亮度').onChange(syncAndReset);
  gui.add(params, 'orbIntensity', 0.0, 16.0, 0.5).name('青蓝能源球亮度').onChange(syncAndReset);
  gui.add(params, 'metalRoughness', 0.0, 0.45, 0.01).name('金球表面粗糙度').onChange(syncAndReset);
  gui.add(params, 'glassIOR', 1.05, 2.2, 0.02).name('玻璃球折射率 IOR').onChange(syncAndReset);
  gui
    .add(params, 'exposure', 0.4, 2.0, 0.05)
    .name('HDR 曝光（实时）')
    .onChange(() => pt.syncParams(params));
  gui
    .add(
      {
        resetSamples: () => requestReset(),
      },
      'resetSamples',
    )
    .name('重置累积采样');

  const onResize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;

    if (needsReset) {
      renderer.compute(pt.computeReset);
      sppCount = 0;
      needsReset = false;
    }

    pt.syncCamera(viewCamera);

    // 每帧执行 2 次蒙特卡洛路径采样，加速渐进收敛
    for (let s = 0; s < 2; s++) {
      frameCounter++;
      sppCount++;
      pt.setFrameIndex(frameCounter);
      renderer.compute(pt.computeTrace);
    }

    renderer.render(scene, quadCamera);

    frames++;
    const now = performance.now();
    if (now - lastMetric >= 300) {
      fpsEl.textContent = ((frames * 1000) / (now - lastMetric)).toFixed(0);
      sppEl.textContent = String(sppCount);
      frames = 0;
      lastMetric = now;
    }
  });

  return {
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('change', requestReset);
      gui.destroy();
      controls.dispose();
      quadGeo.dispose();
      pt.dispose();
      renderer.dispose();
    },
  };
}
