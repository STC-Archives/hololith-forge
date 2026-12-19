import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { createBattleship } from '../battleship/createBattleship';
import { elevationCamera, elevations, renderSheet, type View } from '../battleship/views';
import concept from '../battleship/crown-of-ash.webp';
import '../battleship/battleship.css';

const defaults = { exposure: 1.1, lamps: 1, power: 1, clay: false, autoRotate: false };
const orbitHint = '拖动环视 · 滚轮缩放';

export const mountBattleshipPage = defineDemo({
  title: '烬冕号', subtitle: 'CROWN OF ASH', settings: '战舰调节',
  hint: orbitHint, exposure: defaults.exposure,
}, (ui, renderer) => {
  const params = { ...defaults };
  const choice: { view: View } = { view: 'orbit' };
  const camera = new THREE.PerspectiveCamera(21.6, 1, 0.15, 350);
  const ship = createBattleship(renderer, camera, ui.time);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.085;
  orbit.zoomToCursor = true;
  orbit.minDistance = 3;
  orbit.maxDistance = 185;
  orbit.rotateSpeed = 0.44;
  orbit.autoRotateSpeed = 0.33;
  camera.position.set(-51, 27, 71);
  ui.orbit(orbit, params);

  const sync = () => {
    renderer.toneMappingExposure = params.exposure;
    ship.lamps.value = params.lamps;
    ship.power.value = params.power;
    ship.clay.value = Number(params.clay);
    lamps.disabled = params.clay;
    power.disabled = params.clay || choice.view !== 'orbit';
  };
  const fields = ui.panel.bind(params, sync);
  fields.range('exposure', '曝光', 0.45, 2, 0.05);
  const lamps = fields.range('lamps', '舰灯亮度', 0, 2, 0.1);
  const power = fields.range('power', '尾焰强度', 0, 2, 0.1);
  fields.toggle('clay', '素模观察');
  const tour = fields.toggle('autoRotate', '自动环视');

  let projection: ReturnType<typeof elevationCamera> | undefined;
  let pan: OrbitControls<THREE.OrthographicCamera> | undefined;
  function selectView() {
    pan?.dispose();
    pan = undefined;
    const view = elevations.find(item => item.id === choice.view);
    orbit.enabled = !view;
    tour.disabled = Boolean(view);
    params.autoRotate = orbit.autoRotate = false;
    ui.view.dataset.projection = choice.view;
    sync();
    if (!view) {
      projection = undefined;
      ui.metric.textContent = `${(ship.bounds.getSize(new THREE.Vector3()).x / 10).toFixed(2)} km`;
      ui.caption.textContent = '战列舰 · 舰体全长';
      ui.hint.textContent = orbitHint;
      return;
    }
    projection = elevationCamera(view, ship.bounds);
    const size = renderer.getSize(new THREE.Vector2());
    projection.fit(size.x, size.y);
    pan = new OrbitControls(projection.camera, renderer.domElement);
    pan.target.copy(projection.center);
    pan.enableRotate = false;
    pan.mouseButtons.LEFT = THREE.MOUSE.PAN;
    pan.touches.ONE = THREE.TOUCH.PAN;
    pan.zoomToCursor = true;
    pan.minZoom = 0.55;
    pan.maxZoom = 12;
    pan.update();
    pan.addEventListener('change', ui.invalidate);
    ui.metric.textContent = view.label;
    ui.caption.textContent = `正交投影 · ${view.title}`;
    ui.hint.textContent = '拖动平移 · 滚轮缩放';
  }
  ui.panel.bind(choice, selectView).presets('view', '战舰视角', [
    ['orbit', '三维', 'orbit'], ...elevations.map(view => [view.id, view.label] as const),
  ]);
  selectView();

  const plate = document.createElement('dialog');
  plate.className = 'ship-plate';
  plate.setAttribute('aria-labelledby', 'ship-plate-title');
  plate.innerHTML = `
    <div><h2 id="ship-plate-title"></h2><a download></a><button type="button" autofocus>关闭</button></div>
    <img alt="">`;
  const image = plate.querySelector('img')!, download = plate.querySelector('a')!;
  const showPlate = (title: string, url: string, filename: string, label: string) => {
    plate.querySelector('h2')!.textContent = image.alt = title;
    image.src = download.href = url;
    download.download = filename;
    download.textContent = label;
    plate.showModal();
  };
  plate.querySelector('button')!.onclick = () => plate.close();
  plate.onkeydown = event => event.stopPropagation();
  plate.onclose = () => {
    image.removeAttribute('src');
    download.removeAttribute('href');
    ui.invalidate();
  };
  ui.view.append(plate);
  const reference = ui.panel.button('原画', () => {
    showPlate('烬冕号 · 设定原画', concept, 'crown-of-ash.webp', '下载原画');
  }, 'corners', ui.panel.quick);
  const sheet = ui.panel.button('六视图', () => {
    const url = renderSheet(renderer, ship.bounds, ship.render);
    showPlate('烬冕号 · 模型六视图', url, 'crown-of-ash-views.png', '下载 2K PNG');
  }, 'grid', ui.panel.quick);
  sheet.dataset.action = 'sheet';
  for (const button of [reference, sheet]) button.setAttribute('aria-haspopup', 'dialog');

  let portrait = false;
  const viewport = new THREE.Vector2();
  return {
    resize(width, height) {
      const limit = Math.sqrt(4_000_000 / (width * height));
      if (limit < renderer.getPixelRatio()) renderer.setPixelRatio(limit);
      viewport.set(width, height);
      projection?.fit(width, height);
      const narrow = width / height < 0.82;
      if (narrow !== portrait) {
        portrait = narrow;
        if (narrow) orbit.position0.set(-72, 47, 31);
        else orbit.position0.set(-51, 27, 71);
        orbit.reset();
      }
    },
    animate: () => !plate.open && (params.autoRotate || (!params.clay && choice.view === 'orbit' && params.power > 0)),
    render() {
      if (plate.open) return;
      if (!projection) ship.frame(camera, orbit.position0.length(), viewport.x, viewport.y);
      ship.render(projection?.camera);
    },
    reset() {
      choice.view = 'orbit';
      selectView();
    },
    defaults() {
      Object.assign(params, defaults);
      sync();
    },
    dispose() {
      pan?.dispose();
      ship.dispose();
    },
  };
});
