import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { DemoMount } from '../demos/registry';
import { ControlPanel } from './controls';
import { icon } from './icons';
import { bindToolbar, toolbar } from './toolbar';
import './demo.css';

interface PageOptions {
  title: string;
  subtitle: string;
  settings: string;
  hint: string;
  resetLabel?: string;
  antialias?: boolean;
  pixelRatio?: number;
  minAspect?: number;
  exposure?: number;
  requiresGPU?: boolean;
}

interface Scene {
  /** Return false if a fixed-step renderer has no new frame to present. */
  render: (dt: number, dirty: boolean) => void | boolean;
  defaults: () => void;
  dispose: () => void;
  resize?: (width: number, height: number) => void;
  reset?: () => void;
  pause?: (paused: boolean) => void;
  /** Static scenes can skip GPU work until an input or camera change. */
  animate?: () => boolean;
}

class DemoStage {
  readonly time = uniform(0);
  readonly events = new AbortController();
  readonly signal = this.events.signal;
  readonly panel: ControlPanel;
  readonly metric: HTMLElement;
  readonly caption: HTMLElement;
  readonly hint: HTMLElement;
  private camera?: OrbitControls;
  private motion?: { autoRotate: boolean };
  private tools?: ReturnType<typeof bindToolbar>;
  private dirty = true;

  constructor(readonly view: HTMLElement) {
    this.metric = view.querySelector('.lab-metric strong')!;
    this.caption = view.querySelector('.lab-metric span')!;
    this.hint = view.querySelector('.lab-hint')!;
    this.panel = new ControlPanel(
      view.querySelector('.lab-fields')!, view.querySelector('.lab-presets')!,
      view.querySelector('.lab-quick')!, this.invalidate,
    );
  }

  invalidate = () => { this.dirty = true; };

  orbit(controls: OrbitControls, motion?: { autoRotate: boolean }) {
    this.camera = controls;
    this.motion = motion;
    controls.autoRotate = false;
    controls.update();
    controls.saveState();
    controls.addEventListener('change', this.invalidate);
    controls.addEventListener('start', () => {
      if (motion?.autoRotate) {
        motion.autoRotate = false;
        controls.autoRotate = false;
        this.panel.refresh();
      }
    });
  }

  get paused() { return this.tools?.paused ?? false; }
  pause() { this.tools?.setPaused(true); }
  resume() { if (this.paused) this.tools?.setPaused(false); }

  start(renderer: THREE.WebGPURenderer, scene: Scene, options: PageOptions) {
    const controls = this.camera;
    const camera = controls?.object;
    const baseFov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 0;
    const damping = controls?.enableDamping ?? false;
    const loading = this.view.querySelector<HTMLElement>('.lab-loading')!;
    const host = this.view.querySelector<HTMLElement>('.stage-canvas')!;
    let last = performance.now();

    const tools = this.tools = bindToolbar(this.view, {
      onPause: paused => {
        if (controls) {
          controls.autoRotate = false;
          controls.enableDamping = !paused && damping;
        }
        last = performance.now();
        scene.pause?.(paused);
        this.invalidate();
      },
      onReset: () => {
        if (this.motion) this.motion.autoRotate = false;
        if (controls) {
          controls.autoRotate = false;
          controls.enableDamping = false;
          controls.update();
          controls.reset();
          controls.enableDamping = !this.paused && damping;
        }
        scene.reset?.();
        this.panel.refresh();
      },
      onDefaults: () => { scene.defaults(); this.panel.refresh(); },
    });
    this.panel.refresh();

    let previousW = 0, previousH = 0, previousRatio = 0;
    const resize = () => {
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      const ratio = Math.min(devicePixelRatio, options.pixelRatio ?? 2);
      // ResizeObserver also delivers the initial size. Reallocating the
      // same framebuffer here would repeat resource creation and warm-up.
      if (w === previousW && h === previousH && ratio === previousRatio) return;
      previousW = w;
      previousH = h;
      previousRatio = ratio;
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = w / h;
        // Preserve a minimum horizontal field on narrow screens without
        // changing the orbit radius or the user's zoom.
        const scale = Math.max(1, (options.minAspect ?? 0) / camera.aspect);
        camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov / 2)) * scale));
        camera.updateProjectionMatrix();
      }
      renderer.setDrawingBufferSize(w, h, ratio);
      scene.resize?.(w, h);
      this.invalidate();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const tick = () => {
      const now = performance.now();
      const delta = Math.min((now - last) / 1000, 0.066);
      last = now;
      if (document.hidden) return;
      if (controls?.enabled) {
        controls.autoRotate = !this.paused && Boolean(this.motion?.autoRotate);
        controls.update(delta);
      }
      if (!this.dirty && (this.paused || (scene.animate && !scene.animate()))) {
        tools.frame(now, false);
        return;
      }
      const dt = this.paused ? 0 : delta;
      this.time.value += dt;
      const dirty = this.dirty;
      this.dirty = false;
      const rendered = scene.render(dt, dirty) !== false;
      if (rendered && !loading.hidden) loading.hidden = true;
      tools.frame(now, rendered);
    };
    renderer.onDeviceLost = () => {
      if (!this.view.isConnected) return;
      renderer.setAnimationLoop(null);
      loading.hidden = false;
      loading.textContent = '图形设备已断开，请重新进入实验。';
    };
    renderer.setAnimationLoop(tick);
    return {
      dispose: () => {
        renderer.setAnimationLoop(null);
        observer.disconnect();
        this.tools?.dispose();
        this.events.abort();
        controls?.dispose();
        scene.dispose();
        renderer.dispose();
      },
    };
  }
}

/** Shared viewport, navigation and simulation clock for the lab experiments. */
export function defineDemo(
  options: PageOptions, init: (ui: DemoStage, renderer: THREE.WebGPURenderer) => Scene,
): DemoMount {
  return async (root, demos, current) => {
    const view = document.createElement('div');
    view.className = 'lab-view';
    view.dataset.demo = current.id;
    view.style.setProperty('--lab-accent', current.accent);
    view.innerHTML = `
      <div class="stage-canvas"></div>
      <div class="lab-loading lab-glass" role="status">正在加载${options.title}…</div>
      <header class="lab-title">
        <a href="/" data-route="/" class="lab-glass" aria-label="返回全息锻炉" title="返回全息锻炉">${icon('back')}</a>
        <div><h1>${options.title}</h1><span>STC-${current.number} &nbsp;/&nbsp; ${options.subtitle}</span></div>
      </header>
      ${toolbar('lab', demos, options.settings, options.resetLabel, 'lab-glass')}
      <aside id="lab-settings" class="lab-glass" aria-label="${options.settings}" hidden>
        <div class="lab-heading"><h2>${options.settings}</h2><button type="button" data-action="defaults">恢复默认</button></div>
        <div class="lab-fields"></div>
        <div class="lab-stats"><span class="lab-backend"></span><span class="lab-fps" data-frame-stats></span></div>
      </aside>
      <div class="lab-metric"><strong></strong><span></span></div>
      <section class="lab-presets lab-glass" aria-label="快捷操作"></section>
      <div class="lab-actions"><div class="lab-quick"></div><span class="lab-hint">${options.hint}</span></div>`;
    root.replaceChildren(view);

    const renderer = new THREE.WebGPURenderer({
      antialias: options.antialias ?? true, powerPreference: 'high-performance',
    });
    if (options.exposure !== undefined) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = options.exposure;
    }
    const host = view.querySelector<HTMLElement>('.stage-canvas')!;
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-label', `${options.title}，${options.hint}`);
    canvas.tabIndex = 0;
    host.append(canvas);
    const ui = new DemoStage(view);
    const unavailable = (message: string) => {
      ui.events.abort();
      void renderer.dispose().catch(() => {});
      view.querySelector('.lab-loading')!.textContent = message;
      view.querySelector<HTMLElement>('.lab-actions')!.hidden = true;
      for (const button of view.querySelectorAll<HTMLButtonElement>('.lab-tools button:not([data-action="index"])')) {
        button.disabled = true;
      }
      return { dispose() {} };
    };
    try {
      await renderer.init();
      if (!view.isConnected) {
        renderer.dispose();
        return { dispose() {} };
      }
      const gpu = renderer.backend instanceof THREE.WebGPUBackend;
      if (!gpu && options.requiresGPU) {
        return unavailable('此实验需要 WebGPU，请在支持 WebGPU 的浏览器中开启图形加速。');
      }
      view.querySelector('.lab-backend')!.textContent = gpu ? 'WebGPU' : 'WebGL2';
      const scene = init(ui, renderer);
      return ui.start(renderer, scene, options);
    } catch (error) {
      console.error('Demo initialization failed', current.id, error);
      return unavailable('图形初始化失败，请检查浏览器的图形加速设置。');
    }
  };
}
