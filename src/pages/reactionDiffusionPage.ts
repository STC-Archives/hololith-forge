import * as THREE from 'three/webgpu';
import GUI from 'lil-gui';
import {
  DEFAULT_REACTION_PARAMS,
  REACTION_PRESETS,
  type ReactionParams,
  type ReactionPresetKey,
} from '../reaction/types';
import { createReactionDiffusion } from '../reaction/createReactionDiffusion';
import type { PageInstance } from '../router/createRouter';

export async function mountReactionDiffusionPage(
  root: HTMLElement,
): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="rd-canvas-host"></div>
    <aside class="hud" aria-label="反应扩散状态面板">
      <div class="hud-header">
        <span class="badge" id="rd-backend-badge">INIT</span>
        <h1>Gray-Scott · Reaction-Diffusion</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">Grid</span><strong>512 × 512</strong></div>
        <div><span class="label">F / k</span><strong id="rd-fk">0.0545 / 0.062</strong></div>
        <div><span class="label">FPS</span><strong id="rd-fps">-</strong></div>
      </div>
      <p class="hud-hint">WebGPU Compute 求解 Gray-Scott 偏微分方程 · 按住鼠标左键在画布上直接涂抹播撒化学晶种</p>
    </aside>

    <section class="rubik-dock" aria-label="反应扩散相图预设">
      <div class="dock-row" id="rd-preset-bar"></div>
    </section>
  `;

  const container = root.querySelector<HTMLElement>('#rd-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#rd-backend-badge')!;
  const fkEl = root.querySelector<HTMLElement>('#rd-fk')!;
  const fpsEl = root.querySelector<HTMLElement>('#rd-fps')!;
  const presetBar = root.querySelector<HTMLElement>('#rd-preset-bar')!;

  const params: ReactionParams = { ...DEFAULT_REACTION_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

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

  const rd = createReactionDiffusion(params);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, rd.material);
  scene.add(quadMesh);

  // 初始化并预热 60 步，确保打开页面即看到初具雏形的有机分枝结构
  await renderer.computeAsync(rd.computeInit);
  for (let i = 0; i < 40; i++) {
    renderer.compute(rd.computeStepAtoB);
    renderer.compute(rd.computeStepBtoA);
  }

  const updateFkLabel = () => {
    fkEl.textContent = `${params.feed.toFixed(4)} / ${params.kill.toFixed(4)}`;
  };
  updateFkLabel();

  const applyPreset = (key: ReactionPresetKey) => {
    const p = REACTION_PRESETS[key];
    params.preset = key;
    params.feed = p.feed;
    params.kill = p.kill;
    rd.syncParams(params);
    updateFkLabel();
    presetBar.querySelectorAll<HTMLButtonElement>('button[data-rd-preset]').forEach((btn) => {
      btn.classList.toggle('primary', btn.dataset.rdPreset === key);
    });
  };

  (Object.keys(REACTION_PRESETS) as ReactionPresetKey[]).forEach((key) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `dock-btn${key === params.preset ? ' primary' : ''}`;
    btn.dataset.rdPreset = key;
    btn.textContent = REACTION_PRESETS[key].label.split(' ')[0];
    btn.addEventListener('click', () => applyPreset(key));
    presetBar.appendChild(btn);
  });

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'dock-btn accent';
  resetBtn.textContent = '重新播种';
  resetBtn.addEventListener('click', () => {
    void renderer.computeAsync(rd.computeInit);
  });
  presetBar.appendChild(resetBtn);

  // 鼠标画笔坐标映射（与片元纵横比居中映射保持一致）
  let painting = false;
  const updateBrushFromEvent = (e: PointerEvent, active: boolean) => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    const rawU = e.clientX / w;
    const rawV = 1 - e.clientY / h;
    let simU = (rawU - 0.5) * aspect + 0.5;
    simU = ((simU % 1) + 1) % 1;
    rd.setBrush(simU, rawV, active);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    painting = true;
    updateBrushFromEvent(e, true);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!painting) return;
    updateBrushFromEvent(e, true);
  };
  const onPointerUp = () => {
    painting = false;
    rd.setBrush(0.5, 0.5, false);
  };

  renderer.domElement.style.cursor = 'crosshair';
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  // lil-gui
  const gui = new GUI({ title: 'Gray-Scott PDE Lab', width: 280 });
  const sync = () => {
    rd.syncParams(params);
    updateFkLabel();
  };

  gui.add(params, 'feed', 0.01, 0.09, 0.0005).name('补给率 Feed (F)').listen().onChange(sync);
  gui.add(params, 'kill', 0.03, 0.075, 0.0005).name('消亡率 Kill (k)').listen().onChange(sync);
  gui.add(params, 'stepsPerFrame', 2, 24, 2).name('每帧 PDE 步数');
  gui.add(params, 'brushRadius', 0.012, 0.09, 0.002).name('画笔播种半径').onChange(sync);
  gui.add(params, 'reliefHeight', 1.0, 14.0, 0.2).name('3D 浮雕法线强度').onChange(sync);
  gui
    .add(params, 'palette', {
      '生物荧光 (Biocyber)': 'biocyber',
      '机械神教金 (Mechanicus)': 'mechanicus',
      '深海珊瑚 (Abyss)': 'abyss',
      '青瓷雕版 (Porcelain)': 'porcelain',
    })
    .name('浮雕配色')
    .onChange(sync);

  const onResize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    rd.setAspect(window.innerWidth / Math.max(1, window.innerHeight));
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;

    const pairs = Math.max(1, Math.floor(params.stepsPerFrame / 2));
    for (let i = 0; i < pairs; i++) {
      renderer.compute(rd.computeStepAtoB);
      renderer.compute(rd.computeStepBtoA);
    }

    renderer.render(scene, camera);

    frames++;
    const now = performance.now();
    if (now - lastMetric >= 400) {
      fpsEl.textContent = ((frames * 1000) / (now - lastMetric)).toFixed(0);
      frames = 0;
      lastMetric = now;
    }
  });

  return {
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      gui.destroy();
      quadGeo.dispose();
      rd.dispose();
      renderer.dispose();
    },
  };
}
