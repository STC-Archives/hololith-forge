import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import {
  DEFAULT_PATHTRACER_PARAMS,
  PATHTRACER_RESOLUTIONS,
  createPathTracer,
  type PathTracerHandle,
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
        <div><span class="label">分辨率</span><strong id="pt-res">1280×800</strong></div>
        <div><span class="label">累积 SPP</span><strong id="pt-spp" class="status-solved">0</strong></div>
        <div><span class="label">采样策略</span><strong id="pt-mode">NEE 开</strong></div>
        <div><span class="label">FPS</span><strong id="pt-fps">-</strong></div>
      </div>
      <p class="hud-hint">高清 Compute 蒙特卡洛路径追踪 + NEE 直接面光源重要性采样 · 拖动相机重采样，静止 1~2 秒即可收敛出丝滑软阴影与焦散</p>
    </aside>

    <section class="rubik-dock" aria-label="路径追踪快捷控制">
      <div class="dock-row">
        <button type="button" class="dock-btn primary" id="btn-pt-nee">NEE 直接采样: 开</button>
        <button type="button" class="dock-btn" data-pt-res="fast">960×600</button>
        <button type="button" class="dock-btn primary" data-pt-res="hd">1280×800 高清</button>
        <button type="button" class="dock-btn" data-pt-res="ultra">1600×1000 超清</button>
      </div>
    </section>
  `;

  const container = root.querySelector<HTMLElement>('#pt-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#pt-backend-badge')!;
  const resEl = root.querySelector<HTMLElement>('#pt-res')!;
  const sppEl = root.querySelector<HTMLElement>('#pt-spp')!;
  const modeEl = root.querySelector<HTMLElement>('#pt-mode')!;
  const fpsEl = root.querySelector<HTMLElement>('#pt-fps')!;
  const btnNee = root.querySelector<HTMLButtonElement>('#btn-pt-nee')!;

  const params: PathTracerParams = { ...DEFAULT_PATHTRACER_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewCamera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    100,
  );
  viewCamera.position.set(0.15, 0.08, 5.55);

  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo);
  scene.add(quadMesh);

  let pt: PathTracerHandle | null = null;
  let sppCount = 0;
  let frameCounter = 0;
  let needsReset = false;

  const requestReset = () => {
    needsReset = true;
  };

  const syncButtonsUI = () => {
    btnNee.textContent = params.useNEE ? 'NEE 直接采样: 开' : 'NEE 直接采样: 关 (朴素)';
    btnNee.classList.toggle('primary', params.useNEE);
    modeEl.textContent = params.useNEE ? 'NEE 开' : '朴素 MC';

    root.querySelectorAll<HTMLButtonElement>('button[data-pt-res]').forEach((btn) => {
      btn.classList.toggle('primary', btn.dataset.ptRes === params.resolution);
    });
  };

  const rebuildPathTracer = async () => {
    if (disposed) return;
    if (pt) {
      pt.dispose();
      pt = null;
    }

    const next = createPathTracer(params);
    quadMesh.material = next.material;
    await renderer.computeAsync(next.computeReset);
    if (disposed) {
      next.dispose();
      return;
    }
    pt = next;
    sppCount = 0;
    needsReset = false;
    resEl.textContent = `${next.width}×${next.height}`;
    syncButtonsUI();
  };

  await rebuildPathTracer();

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
  controls.update();

  controls.addEventListener('change', requestReset);

  btnNee.addEventListener('click', () => {
    params.useNEE = !params.useNEE;
    pt?.syncParams(params);
    syncButtonsUI();
    requestReset();
  });

  root.querySelectorAll<HTMLButtonElement>('button[data-pt-res]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.ptRes as PathTracerParams['resolution'];
      if (key === params.resolution) return;
      params.resolution = key;
      void rebuildPathTracer();
    });
  });

  // lil-gui 控制面板
  const gui = new GUI({ title: 'Monte Carlo Path Tracer', width: 286 });
  const syncAndReset = () => {
    pt?.syncParams(params);
    syncButtonsUI();
    requestReset();
  };

  gui
    .add(params, 'resolution', {
      [PATHTRACER_RESOLUTIONS.fast.label]: 'fast',
      [PATHTRACER_RESOLUTIONS.hd.label]: 'hd',
      [PATHTRACER_RESOLUTIONS.ultra.label]: 'ultra',
    })
    .name('追踪分辨率')
    .listen()
    .onChange(() => {
      void rebuildPathTracer();
    });
  gui.add(params, 'useNEE').name('NEE 直接光源采样').listen().onChange(syncAndReset);
  gui.add(params, 'maxBounces', 2, 8, 1).name('最大弹射次数').onChange(syncAndReset);
  gui.add(params, 'lightIntensity', 4.0, 26.0, 0.5).name('顶灯面光源亮度').onChange(syncAndReset);
  gui.add(params, 'orbIntensity', 0.0, 14.0, 0.5).name('青蓝能源球亮度').onChange(syncAndReset);
  gui.add(params, 'metalRoughness', 0.0, 0.45, 0.01).name('金球表面粗糙度').onChange(syncAndReset);
  gui.add(params, 'glassIOR', 1.05, 2.2, 0.02).name('玻璃球折射率 IOR').onChange(syncAndReset);
  gui
    .add(params, 'exposure', 0.4, 2.0, 0.05)
    .name('HDR 曝光（实时）')
    .onChange(() => pt?.syncParams(params));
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
    requestReset();
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed || !pt) return;

    if (needsReset) {
      renderer.compute(pt.computeReset);
      sppCount = 0;
      needsReset = false;
    }

    const viewportAspect = window.innerWidth / Math.max(1, window.innerHeight);
    pt.syncCamera(viewCamera, viewportAspect);

    // 1280×800 / 1600×1000 下每帧 1~2 SPP，配合 NEE 瞬间低噪收敛
    const samplesPerFrame = params.resolution === 'ultra' ? 1 : 2;
    for (let s = 0; s < samplesPerFrame; s++) {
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
      pt?.dispose();
      renderer.dispose();
    },
  };
}
