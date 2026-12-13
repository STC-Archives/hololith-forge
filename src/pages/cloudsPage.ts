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
    <aside class="hud hud-rubik" aria-label="体积云状态面板">
      <div class="hud-header">
        <span class="badge" id="clouds-backend-badge">INIT</span>
        <h1>Volumetric Clouds · 3D Texture</h1>
      </div>
      <div class="hud-metrics hud-metrics-4">
        <div><span class="label">3D Volume</span><strong>96³ Worley</strong></div>
        <div><span class="label">March</span><strong>68 × 5</strong></div>
        <div><span class="label">FPS</span><strong id="clouds-fps">-</strong></div>
        <div><span class="label">Frame</span><strong id="clouds-ms">-</strong></div>
      </div>
      <p class="hud-hint">启动时由 Compute 烘焙 96³ 无缝 Worley 3D 体积纹理 · 硬件三线性插值 + Nubis 边缘雕蚀，全 Retina 清晰度高帧率步进</p>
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
    56,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  viewCamera.position.set(0, 0.35, 3.2);

  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  // 借助 3D 体积纹理硬件插值，直接开启完整 Retina 锐度 (dpr <= 2)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

  // 一次性 Compute Pass 烘焙 96³ 无缝 Worley 3D 体积纹理
  await renderer.computeAsync(clouds.volume.computeBake);
  if (disposed) {
    clouds.dispose();
    renderer.dispose();
    return { dispose: () => {} };
  }

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, clouds.material);
  scene.add(quadMesh);

  const controls = new OrbitControls(viewCamera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.target.set(0.35, 1.05, 0);
  controls.minPolarAngle = Math.PI * 0.28;
  controls.maxPolarAngle = Math.PI * 0.62;

  const gui = new GUI({ title: 'Volumetric Sky & Clouds', width: 286 });
  const sync = () => clouds.syncParams(params);

  const skyFolder = gui.addFolder('太阳与大气 (Atmosphere)');
  skyFolder.add(params, 'sunElevation', -6, 65, 0.5).name('太阳高度角 (°)').listen().onChange(sync);
  skyFolder.add(params, 'sunAzimuth', -180, 180, 1).name('太阳方位角 (°)').listen().onChange(sync);
  skyFolder.add(params, 'silverLining', 0.15, 0.92, 0.02).name('HG 银边散射 g').listen().onChange(sync);

  const cloudFolder = gui.addFolder('3D 体积云层 (Nubis Clouds)');
  cloudFolder.add(params, 'coverage', 0.2, 0.85, 0.01).name('云层覆盖率').listen().onChange(sync);
  cloudFolder.add(params, 'density', 0.4, 2.8, 0.05).name('云体密度').listen().onChange(sync);
  cloudFolder.add(params, 'detailErosion', 0.05, 0.68, 0.02).name('花椰菜边缘雕蚀').listen().onChange(sync);
  cloudFolder.add(params, 'absorption', 0.4, 2.8, 0.05).name('光吸收系数').listen().onChange(sync);
  cloudFolder.add(params, 'windSpeed', 0.0, 1.5, 0.02).name('高空风速').listen().onChange(sync);
  cloudFolder.add(controls, 'autoRotate').name('视角缓慢环视');

  const presets: Record<string, Partial<CloudsParams>> = {
    noon: {
      sunElevation: 46,
      sunAzimuth: 18,
      coverage: 0.48,
      density: 1.35,
      detailErosion: 0.38,
      absorption: 1.15,
      silverLining: 0.72,
    },
    golden: {
      sunElevation: 12,
      sunAzimuth: 20,
      coverage: 0.56,
      density: 1.55,
      detailErosion: 0.36,
      absorption: 1.45,
      silverLining: 0.78,
    },
    crimson: {
      sunElevation: 3.0,
      sunAzimuth: 10,
      coverage: 0.62,
      density: 1.75,
      detailErosion: 0.34,
      absorption: 1.7,
      silverLining: 0.84,
    },
    storm: {
      sunElevation: 16,
      sunAzimuth: -32,
      coverage: 0.76,
      density: 2.3,
      detailErosion: 0.3,
      absorption: 2.35,
      silverLining: 0.65,
    },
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
