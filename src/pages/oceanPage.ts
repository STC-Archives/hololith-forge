import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { DemoDefinition } from '../demos/registry';
import type { PageInstance } from '../router/createRouter';
import { icon, oceanInterface, sliders } from '../ocean/interface';
import { DEFAULT_WEATHER, WEATHER, heightRange, type WeatherKey, type OceanParams } from '../ocean/weather';
import '../ocean/ocean.css';

export async function mountOceanPage(root: HTMLElement, demos: readonly DemoDefinition[]): Promise<PageInstance> {
  const view = document.createElement('div');
  view.className = 'ocean-view';
  view.innerHTML = oceanInterface(demos);
  root.replaceChildren(view);
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => view.querySelector<T>(selector)!;
  const action = (name: string) => get<HTMLButtonElement>(`[data-action="${name}"]`);
  const host = get('.stage-canvas');
  const status = get('.sea-loading');
  const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '频谱海洋，拖动环视，滚轮或双指缩放');
  host.append(canvas);

  let world: ReturnType<typeof import('../ocean/createOcean').createOcean>;
  try {
    const [{ createOcean }] = await Promise.all([import('../ocean/createOcean'), renderer.init()]);
    if (!view.isConnected) {
      renderer.dispose();
      return { dispose() {} };
    }
    world = createOcean(renderer);
  } catch (error) {
    status.textContent = '海面初始化失败，请检查浏览器的图形加速设置。';
    console.error('Ocean initialization failed', error);
    // Three awaits init() again inside dispose() if initialization failed.
    void renderer.dispose().catch(() => {});
    return { dispose() {} };
  }

  const camera = new THREE.PerspectiveCamera(48, 1, 0.12, 5000);
  const controls = new OrbitControls(camera, canvas);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const home = new THREE.Vector3(0, 5.65, 42);
  const overhead = new THREE.Vector3(0, 16, 9);
  camera.position.copy(home);
  controls.enableDamping = !reduced.matches;
  controls.dampingFactor = 0.09;
  controls.rotateSpeed = 0.44;
  controls.zoomSpeed = 0.8;
  controls.maxPolarAngle = Math.PI / 2 - 0.045;
  controls.minPolarAngle = 0.035;
  controls.minDistance = 6;
  controls.maxDistance = 125;
  controls.enablePan = false;
  controls.update();

  const settings = action('settings'), panel = get('#sea-settings'), directory = get('#sea-directory');
  const pause = action('pause'), hide = action('hide'), aerial = action('aerial');
  const presets = view.querySelectorAll<HTMLButtonElement>('[data-sea]');
  const layers = view.querySelectorAll<HTMLButtonElement>('[data-layer]');
  let key = DEFAULT_WEATHER;
  const target: OceanParams = { ...WEATHER[key].params };
  const params = { ...target };
  let dirty = true, paused = reduced.matches, immersive = false;
  let transition = 0;
  let move: { from: THREE.Vector3; to: THREE.Vector3; elapsed: number } | null = null;
  let last = performance.now(), metricTime = last, frames = 0;
  const inputs = sliders.map(([key, , , , step, unit]) => {
    const input = get<HTMLInputElement>(`[data-param="${key}"]`);
    const output = input.nextElementSibling as HTMLOutputElement;
    input.oninput = () => {
      params[key] = target[key] = input.valueAsNumber;
      refresh();
    };
    return () => {
      input.value = String(target[key]);
      output.value = target[key].toFixed(step === 1 ? 0 : step === 0.1 ? 1 : 2) + unit;
    };
  });
  const fps = get('#sea-fps'), needle = get('#sea-needle');
  const scale = get('#sea-height-scale');
  function syncScale() {
    const limit = heightRange(params.speed).toFixed(2);
    scale.firstElementChild!.textContent = '−' + limit + ' m';
    scale.lastElementChild!.textContent = '+' + limit + ' m';
  }
  get('#sea-backend').textContent = `${world.gpu ? 'WebGPU' : 'WebGL2 · CPU'} · 3 × ${world.size}²`;

  function refresh() {
    presets.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.sea === key)));
    layers.forEach(btn => btn.setAttribute('aria-pressed', String(Number(btn.dataset.layer) === world.layer.value)));
    scale.hidden = world.layer.value !== 1;
    if (!scale.hidden) syncScale();
    inputs.forEach(sync => sync());
    get('#sea-speed').textContent = target.speed.toFixed(1);
    get('#sea-direction').textContent = `风向 ${target.direction}°`;
    dirty = true;
  }
  function setWeather(next: WeatherKey) {
    key = next;
    Object.assign(target, WEATHER[key].params);
    transition = paused || reduced.matches ? 0 : 1;
    if (!transition) Object.assign(params, target);
    world.layer.value = 0;
    refresh();
  }
  function setPanel(open: boolean) {
    settings.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  }
  function setPaused(next: boolean) {
    paused = next;
    pause.title = paused ? '继续模拟' : '暂停模拟';
    pause.setAttribute('aria-label', pause.title);
    pause.innerHTML = icon(paused ? 'play' : 'pause');
    if (paused && transition > 0) {
      transition = 0;
      Object.assign(params, target);
      if (!scale.hidden) syncScale();
      dirty = true;
    }
    frames = 0;
    metricTime = last = performance.now();
    fps.textContent = paused ? '已暂停' : '… FPS';
  }
  function immerse(active: boolean) {
    setPanel(false);
    if (directory.matches(':popover-open')) directory.hidePopover();
    immersive = active;
    view.classList.toggle('immersive', active);
    hide.title = active ? '退出沉浸观赏' : '沉浸观赏';
    hide.setAttribute('aria-label', hide.title);
    hide.innerHTML = icon(active ? 'show' : 'hide');
  }
  function flyTo(destination: THREE.Vector3) {
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = !reduced.matches;
    move = { from: camera.position.clone().sub(controls.target), to: destination, elapsed: reduced.matches ? 1 : 0 };
    dirty = true;
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (immersive) immerse(false);
      else setPanel(false);
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLAnchorElement || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.code === 'KeyH') immerse(!immersive);
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      setPaused(!paused);
    }
  }
  window.addEventListener('keydown', onKey);
  controls.addEventListener('change', () => { dirty = true; });
  controls.addEventListener('start', () => { move = null; setPanel(false); });
  pause.onclick = () => setPaused(!paused);
  hide.onclick = () => immerse(!immersive);
  settings.onclick = () => setPanel(Boolean(panel.hidden));
  directory.onbeforetoggle = event => { if (event.newState === 'open') setPanel(false); };
  directory.onclick = () => directory.hidePopover();
  action('reset').onclick = () => flyTo(home);
  action('defaults').onclick = () => setWeather(key);
  aerial.onclick = () => flyTo(controls.getPolarAngle() < 0.91 ? home : overhead);
  presets.forEach(btn => { btn.onclick = () => setWeather(btn.dataset.sea as WeatherKey); });
  layers.forEach(btn => {
    btn.onclick = () => { world.layer.value = Number(btn.dataset.layer); refresh(); };
  });
  setPaused(paused);
  refresh();

  const resize = () => {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    camera.aspect = w / h;
    camera.fov = 48 + THREE.MathUtils.clamp((1.18 - camera.aspect) * 17, 0, 15);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt((world.gpu ? 3800000 : 1800000) / (w * h))));
    renderer.setSize(w, h);
    dirty = true;
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  const tick = () => {
    const now = performance.now();
    const delta = Math.min((now - last) * 0.001, 0.066);
    last = now;
    if (document.hidden) {
      metricTime = now;
      frames = 0;
      return;
    }
    const blend = transition > delta ? 1 - Math.exp(-delta * 6) : 1;
    if (transition > 0) {
      transition = Math.max(0, transition - delta);
      for (const [k] of sliders) params[k] = THREE.MathUtils.lerp(params[k], target[k], blend);
      if (transition === 0) Object.assign(params, target);
      if (!scale.hidden) syncScale();
      dirty = true;
    }
    if (move) {
      move.elapsed += delta * 1.38;
      camera.position.lerpVectors(move.from, move.to, THREE.MathUtils.smoothstep(move.elapsed, 0, 1)).add(controls.target);
      if (move.elapsed >= 1) move = null;
    }
    controls.update(delta);
    if (paused && !dirty) return;

    // Raise both eye and pivot together at low angles, especially in a gale.
    const lift = Math.max(0, 0.85 + 0.024 * params.speed ** 2 - (camera.position.y - controls.target.y));
    camera.position.y += lift - controls.target.y;
    controls.target.y = lift;
    const above = controls.getPolarAngle() < 0.91;
    if (aerial.dataset.above !== String(above)) {
      aerial.dataset.above = String(above);
      aerial.innerHTML = above ? icon('surface') + '回到海面' : icon('aerial') + '俯瞰海面';
    }
    const bearing = params.direction + THREE.MathUtils.radToDeg(controls.getAzimuthalAngle());
    const rotation = `rotate(${bearing.toFixed(2)})`;
    if (needle.getAttribute('transform') !== rotation) needle.setAttribute('transform', rotation);
    world.render(camera, key, params, paused ? 0 : delta * params.rate, blend);
    if (!status.hidden) status.hidden = true;
    dirty = false;
    frames++;
    if (now - metricTime >= 600) {
      if (!paused) fps.textContent = Math.round(frames * 1000 / (now - metricTime)) + ' FPS';
      metricTime = now;
      frames = 0;
    }
  };
  const onDeviceLost = renderer.onDeviceLost.bind(renderer);
  renderer.onDeviceLost = info => {
    if (!view.isConnected) return;
    onDeviceLost(info);
    renderer.setAnimationLoop(null);
    status.hidden = false;
    status.textContent = '图形设备已断开，请重新进入实验。';
  };
  renderer.setAnimationLoop(tick);
  return {
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener('keydown', onKey);
      observer.disconnect();
      controls.dispose();
      world.dispose();
      renderer.dispose();
    },
  };
}
