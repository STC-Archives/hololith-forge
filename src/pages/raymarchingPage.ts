import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import {
  DEFAULT_RAYMARCH_PARAMS,
  createRaymarchMaterial,
  type RaymarchParams,
} from '../raymarching/createRaymarchMaterial';
import type { PageInstance } from '../router/createRouter';

export async function mountRaymarchingPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="raymarch-canvas-host"></div>
    <aside class="hud" aria-label="Raymarching 状态面板">
      <div class="hud-header">
        <span class="badge" id="raymarch-backend-badge">INIT</span>
        <h1>TSL Raymarching · 3D SDF</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">Steps</span><strong>96 max</strong></div>
        <div><span class="label">FPS</span><strong id="raymarch-fps">-</strong></div>
        <div><span class="label">Frame</span><strong id="raymarch-ms">-</strong></div>
      </div>
      <p class="hud-hint">纯 TSL 全屏光线步进（零三角网格）· 含多项式平滑融合、半影软阴影、SDF AO 与薄膜干涉</p>
    </aside>
  `;

  const container = root.querySelector<HTMLElement>('#raymarch-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#raymarch-backend-badge')!;
  const fpsEl = root.querySelector<HTMLElement>('#raymarch-fps')!;
  const msEl = root.querySelector<HTMLElement>('#raymarch-ms')!;

  const params: RaymarchParams = { ...DEFAULT_RAYMARCH_PARAMS };
  let disposed = false;

  // 正交相机渲染全屏 Quad；独立的透视相机驱动 OrbitControls 并把射线基底传入 TSL 着色器
  const scene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewCamera = new THREE.PerspectiveCamera(
    45,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  viewCamera.position.set(0.4, 1.35, 5.2);

  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    renderer.dispose();
    return { dispose: () => {} };
  }

  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  badgeEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL Fallback';
  badgeEl.classList.toggle('fallback', !isWebGPU);

  const raymarch = createRaymarchMaterial(params);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, raymarch.material);
  scene.add(quadMesh);

  const controls = new OrbitControls(viewCamera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.enablePan = false;
  controls.minDistance = 2.8;
  controls.maxDistance = 12.0;
  controls.target.set(0, -0.1, 0);
  controls.autoRotate = params.autoRotate;
  controls.autoRotateSpeed = 0.55;

  const gui = new GUI({ title: 'TSL SDF Raymarching', width: 280 });
  const sync = () => raymarch.syncParams(params);

  gui
    .add(params, 'sceneMode', {
      '液态平滑融球 (Metaballs)': 'metaballs',
      '极小曲面晶格 (Gyroid)': 'gyroid',
      '布尔雕刻魔盒 (Boolean CSG)': 'csg',
    })
    .name('SDF 场景')
    .onChange(sync);
  gui.add(params, 'smoothK', 0.05, 1.2, 0.02).name('平滑融合系数 k').onChange(sync);
  gui.add(params, 'animSpeed', 0.0, 2.0, 0.05).name('形态动画速度').onChange(sync);
  gui.add(params, 'iridescence', 0.0, 1.0, 0.02).name('薄膜干涉强度').onChange(sync);
  gui.add(params, 'shadowSoftness', 2.0, 24.0, 0.5).name('软阴影锐度').onChange(sync);
  gui.add(params, 'aoStrength', 0.0, 1.5, 0.05).name('SDF AO 强度').onChange(sync);
  gui.add(params, 'glowIntensity', 0.0, 1.4, 0.02).name('体积辉光强度').onChange(sync);
  gui.add(controls, 'autoRotate').name('自动环绕观察');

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
    raymarch.syncCamera(viewCamera, window.innerWidth, window.innerHeight);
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
      raymarch.dispose();
      renderer.dispose();
    },
  };
}
