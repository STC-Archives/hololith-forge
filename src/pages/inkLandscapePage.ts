import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import { createInkScene } from '../ink/createInkScene';
import { createInkPostProcess } from '../ink/createInkPostProcess';
import {
  DEFAULT_INK_PARAMS,
  INK_PALETTES,
  type InkParams,
  type InkThemeKey,
} from '../ink/types';
import type { PageInstance } from '../router/createRouter';

export async function mountInkLandscapePage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="ink-canvas-host"></div>

    <aside class="hud" aria-label="水墨山水状态面板">
      <div class="hud-header">
        <span class="badge" id="ink-backend-badge">INIT</span>
        <h1>水墨山水 · 烟雨行舟</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">画风</span><strong id="ink-theme-label">传统水墨</strong></div>
        <div><span class="label">FPS</span><strong id="ink-fps">-</strong></div>
        <div><span class="label">Frame</span><strong id="ink-ms">-</strong></div>
      </div>
      <p class="hud-hint">TSL 皴法峰峦 + 实时水下焦散江水 + 深度毛笔勾线与生宣纸后处理 · 拖动视角漫游烟雨山峡</p>
    </aside>

    <div class="ink-seal" aria-hidden="true" title="全息锻炉 · 水墨山水印">
      <span class="seal-col">山水</span>
      <span class="seal-col">全息</span>
    </div>

    <section class="rubik-dock" aria-label="水墨画风切换">
      <div class="dock-row" id="ink-theme-bar">
        <button type="button" class="dock-btn primary" data-ink-theme="classic">传统水墨</button>
        <button type="button" class="dock-btn" data-ink-theme="bluegreen">青绿山水</button>
        <button type="button" class="dock-btn" data-ink-theme="moonlit">月夜寒江</button>
      </div>
    </section>
  `;

  const container = root.querySelector<HTMLElement>('#ink-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#ink-backend-badge')!;
  const themeLabelEl = root.querySelector<HTMLElement>('#ink-theme-label')!;
  const fpsEl = root.querySelector<HTMLElement>('#ink-fps')!;
  const msEl = root.querySelector<HTMLElement>('#ink-ms')!;
  const themeBar = root.querySelector<HTMLElement>('#ink-theme-bar')!;

  const params: InkParams = { ...DEFAULT_INK_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(INK_PALETTES[params.theme].paperSky);

  const camera = new THREE.PerspectiveCamera(
    44,
    window.innerWidth / window.innerHeight,
    0.5,
    240,
  );
  // 经典宋元山水“高远+深远”全景机位：左右双崖夹岸、曲江孤舟、层峦主峰与谷口朱砂红日一览无余
  camera.position.set(0.4, 7.2, 37.5);

  const renderer = new THREE.WebGPURenderer({
    antialias: true,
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

  const inkScene = createInkScene(params);
  scene.add(inkScene.group);

  const post = createInkPostProcess(renderer, scene, camera, params);
  post.setResolution(window.innerWidth, window.innerHeight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.045;
  controls.enablePan = true;
  controls.minDistance = 12;
  controls.maxDistance = 68;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minPolarAngle = Math.PI * 0.16;
  controls.target.set(0.0, 6.2, -16);
  controls.update();

  const applyAll = () => {
    const pal = INK_PALETTES[params.theme];
    scene.background = new THREE.Color(pal.paperSky);
    inkScene.syncParams(params);
    post.syncParams(params);
    themeLabelEl.textContent = pal.label.split(' ')[0];
    themeBar.querySelectorAll<HTMLButtonElement>('button[data-ink-theme]').forEach((btn) => {
      btn.classList.toggle('primary', btn.dataset.inkTheme === params.theme);
    });
  };

  themeBar.querySelectorAll<HTMLButtonElement>('button[data-ink-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      params.theme = btn.dataset.inkTheme as InkThemeKey;
      applyAll();
    });
  });

  // lil-gui 控制面板
  const gui = new GUI({ title: '水墨山水 · Ink Post-FX', width: 286 });
  gui
    .add(params, 'theme', {
      '传统水墨 (Pure Ink)': 'classic',
      '青绿山水 (千里江山)': 'bluegreen',
      '月夜寒江 (Moonlit)': 'moonlit',
    })
    .name('画卷设色')
    .listen()
    .onChange(applyAll);

  const postFolder = gui.addFolder('水墨后处理 (Screen-Space Ink)');
  postFolder.add(params, 'inkOutline', 0.0, 1.5, 0.02).name('焦墨勾线强度').onChange(applyAll);
  postFolder.add(params, 'inkBleed', 0.0, 1.0, 0.02).name('宣纸洇墨晕染').onChange(applyAll);
  postFolder.add(params, 'paperGrain', 0.0, 1.0, 0.02).name('生宣纸纤维肌理').onChange(applyAll);

  const sceneFolder = gui.addFolder('山水笔触与自然 (Landscape)');
  sceneFolder.add(params, 'brushStroke', 0.0, 1.2, 0.02).name('山体皴法笔触').onChange(applyAll);
  sceneFolder.add(params, 'mistDensity', 0.0, 1.4, 0.02).name('山腰留白烟岚').onChange(applyAll);
  sceneFolder.add(params, 'causticStrength', 0.0, 1.4, 0.02).name('江水焦散波纹').onChange(applyAll);
  sceneFolder.add(params, 'windSpeed', 0.0, 1.8, 0.05).name('江风流雾速度').onChange(applyAll);
  sceneFolder.add(params, 'boatDrift').name('孤舟顺流缓行');
  sceneFolder.add(controls, 'autoRotate').name('画卷缓缓环游');

  applyAll();

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setResolution(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();
  const startTime = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;
    controls.update();

    const elapsedSec = (performance.now() - startTime) / 1000;
    inkScene.update(elapsedSec, params);
    post.renderPipeline.render();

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
      post.dispose();
      inkScene.dispose();
      renderer.dispose();
    },
  };
}
