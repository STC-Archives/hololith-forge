import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createInkScene } from '../ink/createInkScene';
import { createInkPostProcess } from '../ink/createInkPostProcess';
import { createWashTexture } from '../ink/terrainMath';
import { DEFAULT_INK_PARAMS, INK_PALETTES, type InkParams, type InkThemeKey } from '../ink/types';
import type { DemoDefinition } from '../demos/registry';
import type { PageInstance } from '../router/createRouter';
import '../ink/ink.css';

const sliders = [
  ['brushStroke', '山石皴法', 1.2], ['mistDensity', '山间烟岚', 1.4],
  ['rippleStrength', '江面波纹', 1.4], ['windSpeed', '江风流速', 1.8],
  ['inkOutline', '焦墨勾线', 1.5], ['inkBleed', '洇墨晕染', 1], ['paperGrain', '宣纸肌理', 1],
] as const;

const icons = {
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  index: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  reset: '<path d="M3.8 10a8.2 8.2 0 1 1 1.4 7M3.8 4.4V10h5.6"/>',
  settings: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/>',
  pause: '<path stroke-width="3.4" d="M8.3 6v12m7.4-12v12"/>',
  play: '<path fill="currentColor" d="M7 5v14l12-7z"/>',
  hide: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  show: '<path d="M9 4v5H4m11-5v5h5M4 15h5v5m11-5h-5v5"/>',
};

function icon(key: keyof typeof icons) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`;
}

export async function mountInkLandscapePage(
  root: HTMLElement, demos: ReadonlyArray<Pick<DemoDefinition, 'path' | 'title' | 'number'>>,
): Promise<PageInstance> {
  const params = { ...DEFAULT_INK_PARAMS };
  const view = document.createElement('div');
  view.className = 'ink-view';
  view.dataset.theme = params.theme;
  view.innerHTML = `
    <div id="ink-canvas-host" class="stage-canvas"></div>
    <header class="ink-inscription">
      <a href="/" data-route="/" aria-label="返回全息锻炉" title="返回全息锻炉">${icon('back')}</a>
      <h1>烟雨行舟</h1>
      <span aria-hidden="true">山水</span>
    </header>
    <div class="ink-tools">
      <button data-action="pause" title="暂停动画" aria-label="暂停动画">${icon('pause')}</button>
      <button data-action="reset" title="重置视角" aria-label="重置视角">${icon('reset')}</button>
      <button data-action="settings" title="画卷调节" aria-label="画卷调节" aria-controls="ink-settings" aria-expanded="false">${icon('settings')}</button>
      <button popovertarget="ink-directory" title="实验目录" aria-label="实验目录">${icon('index')}</button>
      <button data-action="hide" title="沉浸观赏" aria-label="沉浸观赏">${icon('hide')}</button>
    </div>
    <nav id="ink-directory" popover aria-label="实验目录">
      <strong>实验目录</strong>
      ${demos.map(demo => `<a href="${demo.path}" data-route="${demo.path}"
        ${demo.path === location.pathname ? 'aria-current="page"' : ''}>
        <span>${demo.number}</span>${demo.title}</a>`).join('')}
    </nav>
    <aside id="ink-settings" aria-label="画卷调节" hidden>
      <div class="ink-panel-header"><strong>画卷调节</strong><button data-action="defaults">恢复默认</button></div>
      ${sliders.map(([id, label, max]) => `<label>${label}
        <input data-param="${id}" type="range" min="0" max="${max}" step="0.01" value="${params[id]}">
        <output>${params[id].toFixed(2)}</output>
      </label>`).join('')}
      <div class="ink-checks">
        <label><input type="checkbox" data-param="boatDrift" checked>孤舟缓行</label>
        <label><input type="checkbox" data-param="autoOrbit">自动巡游</label>
      </div>
      <div class="ink-stats"><span id="ink-backend"></span><span id="ink-performance"></span></div>
    </aside>
    <section class="ink-palettes" aria-label="水墨画风切换">
      ${Object.entries(INK_PALETTES).map(([theme, pal]) =>
        `<button data-ink-theme="${theme}" aria-pressed="${theme === params.theme}"><i aria-hidden="true"></i>${pal.label}</button>`,
      ).join('')}
    </section>
    <span class="ink-hint">拖动环视 · 滚轮缩放</span>
  `;
  root.replaceChildren(view);
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => view.querySelector<T>(selector)!;
  const host = get('#ink-canvas-host');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(39, 1, 0.28, 360);
  camera.position.set(0, 3.36, 30);

  const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.domElement.setAttribute('aria-label', '水墨山水，拖动环视，滚轮或双指缩放');
  host.appendChild(renderer.domElement);
  await renderer.init();
  if (!view.isConnected) {
    renderer.dispose();
    return { dispose() {} };
  }

  get('#ink-backend').textContent = renderer.backend instanceof THREE.WebGPUBackend ? 'WebGPU' : 'WebGL';
  const paper = createWashTexture();
  const world = createInkScene(params, paper);
  scene.add(world.group);
  const post = createInkPostProcess(renderer, scene, camera, params, paper);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.085;
  controls.enablePan = false;
  controls.rotateSpeed = 0.31;
  controls.zoomSpeed = 0.72;
  controls.minDistance = 10.5;
  controls.maxDistance = 25.5;
  controls.minPolarAngle = 1.31;
  controls.maxPolarAngle = 1.557;
  controls.target.set(0, 0.96, 8);
  controls.update();
  controls.saveState();

  let dirty = true;
  interface InkTransition {
    fromTheme: InkThemeKey;
    toTheme: InkThemeKey;
    elapsed: number;
    duration: number;
    originX: number;
    originY: number;
    maxRadius: number;
    seedX: number;
    seedY: number;
  }
  let transition: InkTransition | null = null;
  const computeMaxRadius = (originX: number, originY: number, aspect: number) =>
    Math.hypot(Math.max(originX, 1 - originX) * aspect, Math.max(originY, 1 - originY));

  const resize = () => {
    dirty = true;
    const w = Math.max(host.clientWidth, 1), h = Math.max(host.clientHeight, 1);
    const aspect = w / h;
    // Keep the orbit pivot down by the boat. This lens shift leaves space
    // above the peaks while still allowing close inspection at full zoom.
    camera.fov = 39 + THREE.MathUtils.clamp((1.2 - aspect) * 24, 0, 21);
    camera.setViewOffset(w, h, 0, -0.194 * h, w, h);
    controls.maxAzimuthAngle = Math.min(0.39, aspect * 0.25);
    controls.minAzimuthAngle = -controls.maxAzimuthAngle;
    world.fit(aspect);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(3100000 / (w * h))));
    renderer.setSize(w, h);
    post.setResolution(w, h);
    if (transition) {
      transition.maxRadius = computeMaxRadius(transition.originX, transition.originY, aspect);
    }
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  const pause = get('button[data-action="pause"]');
  const settings = get('button[data-action="settings"]');
  const hide = get('button[data-action="hide"]');
  const panel = get('#ink-settings');
  const directory = get('#ink-directory');
  directory.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') setPanel(false);
  });
  directory.onclick = () => directory.hidePopover();
  const controlsUI = view.querySelectorAll<HTMLInputElement>('input[data-param]');
  const themes = view.querySelectorAll<HTMLButtonElement>('[data-ink-theme]');
  const stats = get('#ink-performance');
  let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let immersive = false;
  function setIcon(button: HTMLElement, key: keyof typeof icons, label: string) {
    button.innerHTML = icon(key);
    button.title = label;
    button.setAttribute('aria-label', label);
  }
  function applyAll(syncChromeTheme = true) {
    world.syncParams(params);
    post.syncParams(params);
    if (syncChromeTheme) view.dataset.theme = params.theme;
    themes.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.inkTheme === params.theme)));
    controlsUI.forEach(input => {
      const value = params[input.dataset.param as keyof InkParams];
      if (typeof value === 'number') {
        input.value = String(value);
        input.nextElementSibling!.textContent = value.toFixed(2);
      } else if (typeof value === 'boolean') {
        input.checked = value;
      }
    });
    dirty = true;
  }
  function setPaused(value: boolean) {
    paused = value;
    setIcon(pause, paused ? 'play' : 'pause', paused ? '播放动画' : '暂停动画');
    dirty = true;
  }
  function setPanel(open: boolean) {
    panel.hidden = !open;
    settings.setAttribute('aria-expanded', String(open));
  }
  function immerse(active: boolean) {
    immersive = active;
    view.classList.toggle('immersive', active);
    setIcon(hide, active ? 'show' : 'hide', active ? '退出沉浸观赏' : '沉浸观赏');
    setPanel(false);
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (immersive) immerse(false);
      else setPanel(false);
    }
  }
  window.addEventListener('keydown', onKey);
  // Wheel and pinch events can complete a camera update between frames.
  controls.addEventListener('change', () => { dirty = true; });
  controls.addEventListener('start', () => {
    setPanel(false);
    if (params.autoOrbit) {
      params.autoOrbit = false;
      applyAll();
    }
  });
  themes.forEach(btn => btn.addEventListener('click', () => {
    const nextTheme = btn.dataset.inkTheme as InkThemeKey;
    if (nextTheme === params.theme && !transition) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      transition = null;
      params.theme = nextTheme;
      applyAll();
      return;
    }

    const fromTheme = transition
      ? (transition.elapsed / transition.duration >= 0.5 ? transition.toTheme : transition.fromTheme)
      : params.theme;
    if (nextTheme === fromTheme) {
      transition = null;
      params.theme = nextTheme;
      applyAll();
      return;
    }

    const hostRect = host.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const w = Math.max(hostRect.width, 1);
    const h = Math.max(hostRect.height, 1);
    const originX = THREE.MathUtils.clamp((btnRect.left + btnRect.width * 0.5 - hostRect.left) / w, 0.08, 0.92);
    const originY = THREE.MathUtils.clamp((btnRect.top + btnRect.height * 0.5 - hostRect.top) / h, 0.08, 0.92);

    params.theme = nextTheme;
    transition = {
      fromTheme,
      toTheme: nextTheme,
      elapsed: 0,
      duration: 1.55,
      originX,
      originY,
      maxRadius: computeMaxRadius(originX, originY, w / h),
      seedX: Math.random(),
      seedY: Math.random(),
    };
    applyAll(false);
  }));
  controlsUI.forEach(input => input.addEventListener('input', () => {
    const key = input.dataset.param as keyof InkParams;
    if (key === 'boatDrift' || key === 'autoOrbit') params[key] = input.checked;
    else if (key !== 'theme') params[key] = input.valueAsNumber;
    applyAll();
  }));
  get('[data-action="defaults"]').onclick = () => {
    Object.assign(params, DEFAULT_INK_PARAMS, { theme: params.theme });
    applyAll();
  };
  pause.onclick = () => setPaused(!paused);
  settings.onclick = () => setPanel(Boolean(panel.hidden));
  hide.onclick = () => immerse(!immersive);
  get('[data-action="reset"]').onclick = () => {
    params.autoOrbit = false;
    controls.autoRotate = false;
    // Consume any remaining drag inertia before restoring the saved view.
    controls.enableDamping = false;
    controls.update();
    controls.reset();
    controls.enableDamping = true;
    applyAll();
  };
  setPaused(paused);
  applyAll();

  let last = performance.now();
  let metricTime = last, frames = 0, tour = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    if (document.hidden) {
      last = metricTime = now;
      frames = 0;
      return;
    }
    const dt = Math.min((now - last) / 1000, 0.066);
    last = now;
    controls.autoRotate = params.autoOrbit && !paused;
    if (controls.autoRotate) {
      tour += dt;
      controls.autoRotateSpeed = Math.cos(tour * 0.15) * controls.maxAzimuthAngle * 1.08;
    }
    controls.update(dt);
    if (!paused || dirty || transition) {
      world.update(paused ? 0 : dt, params);
      if (transition) {
        transition.elapsed += dt;
        const t = Math.min(transition.elapsed / transition.duration, 1);
        if (t >= 0.48 && view.dataset.theme !== transition.toTheme) {
          view.dataset.theme = transition.toTheme;
        }
        if (t >= 1) {
          transition = null;
          view.dataset.theme = params.theme;
          world.applyTheme(params.theme);
          post.syncParams(params);
          post.render();
        } else {
          const ease = 1 - Math.pow(1 - t, 2.15);
          const front = THREE.MathUtils.lerp(-0.14, transition.maxRadius + 0.36, ease);
          const envelope = THREE.MathUtils.smoothstep(t, 0, 0.08) * (1 - THREE.MathUtils.smoothstep(t, 0.84, 1));
          post.renderTransition({
            fromTheme: transition.fromTheme,
            toTheme: transition.toTheme,
            front,
            envelope,
            originX: transition.originX,
            originY: transition.originY,
            seedX: transition.seedX,
            seedY: transition.seedY,
          }, world.applyTheme);
        }
      } else {
        post.render();
      }
      dirty = false;
      frames++;
    }
    const elapsed = now - metricTime;
    if (elapsed >= 650) {
      stats.textContent = paused ? '已暂停' : `${Math.round(frames * 1000 / elapsed)} FPS · ${(elapsed / frames).toFixed(1)} ms`;
      metricTime = now;
      frames = 0;
    }
  });
  return {
    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      window.removeEventListener('keydown', onKey);
      controls.dispose();
      post.dispose();
      world.dispose();
      paper.dispose();
      renderer.dispose();
    },
  };
}
