import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import {
  DEFAULT_CLOUDS_PARAMS,
  createVolumetricCloudsMaterial,
  type CloudsParams,
} from '../clouds/createVolumetricCloudsMaterial';
import type { PageInstance } from '../router/createRouter';

export async function mountCloudsPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="clouds-canvas-host"></div>
    <aside class="hud" aria-label="体积云状态面板">
      <div class="hud-header">
        <span class="badge" id="clouds-backend-badge">INIT</span>
        <h1>Volumetric Clouds · Sky Scattering</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">March</span><strong>30 × 3</strong></div>
        <div><span class="label">FPS</span><strong id="clouds-fps">-</strong></div>
        <div><span class="label">Frame</span><strong id="clouds-ms">-</strong></div>
      </div>
      <p class="hud-hint">纯 TSL Rayleigh/Mie 大气散射 + 4 倍频 3D FBM 体积云光线步进 · 拖动视角环望云海或切换天光预设</p>
    </aside>

    <section class="rubik-dock" aria-label="天光时辰预设">
      <div class="dock-row">
        <button type="button" class="dock-btn" data-sky="noon">正午晴空</button>
        <button type="button" class="dock-btn primary" data-sky="golden">黄金日落</button>
        <button type="button" class="dock-btn" data-sky="crimson">绯红暮光</button>
        <button type="button" class="dock-btn" data-sky="storm">暴风积云</button>
      </div>
    </section>
  `;

  const container = root.querySelector<HTMLElement>('#clouds-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#clouds-backend-badge')!;
  const fpsEl = root.querySelector<HTMLElement>('#clouds-fps')!;
  const msEl = root.querySelector<HTMLElement>('#clouds-ms')!;

  const params: CloudsParams = { ...DEFAULT_CLOUDS_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewCamera = new THREE.PerspectiveCamera(
    58,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  viewCamera.position.set(0, 0.35, 3.2);

  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    renderer.dispose();
    return { dispose: () => {} };
  }

  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  badgeEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL Fallback';
  badgeEl.classList.toggle('fallback', !isWebGPU);

  const clouds = createVolumetricCloudsMaterial(params);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, clouds.material);
  scene.add(quadMesh);

  const controls = new OrbitControls(viewCamera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.target.set(0.35, 0.95, 0);
  controls.minPolarAngle = Math.PI * 0.28;
  controls.maxPolarAngle = Math.PI * 0.62;

  const gui = new GUI({ title: 'Volumetric Sky & Clouds', width: 286 });
  const sync = () => clouds.syncParams(params);

  const skyFolder = gui.addFolder('太阳与大气 (Atmosphere)');
  skyFolder.add(params, 'sunElevation', -6, 65, 0.5).name('太阳高度角 (°)').listen().onChange(sync);
  skyFolder.add(params, 'sunAzimuth', -180, 180, 1).name('太阳方位角 (°)').listen().onChange(sync);
  skyFolder.add(params, 'silverLining', 0.15, 0.92, 0.02).name('HG 银边散射 g').listen().onChange(sync);

  const cloudFolder = gui.addFolder('体积云层 (Clouds)');
  cloudFolder.add(params, 'coverage', 0.15, 0.85, 0.01).name('云层覆盖率').listen().onChange(sync);
  cloudFolder.add(params, 'density', 0.35, 2.5, 0.05).name('云体密度').listen().onChange(sync);
  cloudFolder.add(params, 'absorption', 0.3, 2.5, 0.05).name('光吸收系数').listen().onChange(sync);
  cloudFolder.add(params, 'windSpeed', 0.0, 1.5, 0.02).name('高空风速').listen().onChange(sync);
  cloudFolder.add(controls, 'autoRotate').name('视角缓慢环视');

  const presets: Record<string, Partial<CloudsParams>> = {
    noon: { sunElevation: 48, sunAzimuth: 18, coverage: 0.46, density: 1.05, absorption: 0.9, silverLining: 0.68 },
    golden: { sunElevation: 14, sunAzimuth: 24, coverage: 0.54, density: 1.25, absorption: 1.15, silverLining: 0.74 },
    crimson: { sunElevation: 3.5, sunAzimuth: 12, coverage: 0.6, density: 1.45, absorption: 1.35, silverLining: 0.82 },
    storm: { sunElevation: 18, sunAzimuth: -35, coverage: 0.76, density: 2.05, absorption: 2.1, silverLining: 0.62 },
  };

  root.querySelectorAll<HTMLButtonElement>('button[data-sky]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sky ?? 'golden';
      Object.assign(params, presets[key]);
      sync();
      root.querySelectorAll<HTMLButtonElement>('button[data-sky]').forEach((b) => {
        b.classList.toggle('primary', b === btn);
      });
    });
  });

  const onResize = () => {
    viewCamera.aspect = window.innerWidth / window.innerHeight;
    viewCamera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;
    controls.update();
    clouds.syncCamera(viewCamera, window.innerWidth, window.innerHeight);
    renderer.render(scene, quadCamera);

    frames++;
    const now = performance.now();
    const elapsed = now - lastMetric;
    if (elapsed >= 400) {
      fpsEl.textContent = ((frames * 1000) / elapsed).toFixed(0);
      msEl.textContent = `${(elapsed / frames).toFixed(1)} ms`;
      frames = 0;
      lastMetric = now;
    }
  });

  return {
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      gui.destroy();
      controls.dispose();
      quadGeo.dispose();
      clouds.dispose();
      renderer.dispose();
    },
  };
}
