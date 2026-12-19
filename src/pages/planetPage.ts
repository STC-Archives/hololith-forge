import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { icon } from '../ui/icons';
import { createSpace } from '../planet/atmosphere';
import { createLattice } from '../planet/field';
import { createSurface } from '../planet/surface';
import { createTiles } from '../planet/tiles';
import { createUniforms, defaults, WORLDS, type World } from '../planet/worlds';

const ORBIT = 3.72;
const LOW = 1.041;

export const mountPlanetPage = defineDemo({
  title: '行星地貌', subtitle: 'PLANET TERRAIN', settings: '行星调节',
  hint: '拖动环视 · 滚轮缩放 · 双击定位', minAspect: 0.96, exposure: 1.05, pixelRatio: 1.6,
}, (ui, renderer) => {
  const scene = new THREE.Scene();
  const noise = createLattice();
  const state = createUniforms();
  const tiles = createTiles();
  const surface = new THREE.Mesh(tiles.geometry, createSurface(state, noise.sample));
  surface.frustumCulled = false;
  const { dome, moon } = createSpace(state, noise.sample);
  scene.add(surface, dome, moon);

  // Orbit always targets the core. A second camera tilts toward the horizon
  // on descent, so a wheel or pinch still follows a predictable radial arc.
  const orbit = new THREE.PerspectiveCamera(40, 1, 0.0005, 64);
  orbit.position.set(0, 0.14, 1).setLength(ORBIT);
  const eye = orbit.clone();
  eye.coordinateSystem = renderer.coordinateSystem;
  const controls = new OrbitControls(orbit, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.085;
  controls.enablePan = false;
  controls.minDistance = 1.034;
  controls.maxDistance = 6.8;
  const params = defaults('pelagic');
  ui.orbit(controls, params);
  let flight: { from: THREE.Vector3; axis: THREE.Vector3; to: number; progress: number } | null = null;
  controls.addEventListener('start', () => { flight = null; });

  const fields = ui.panel.bind(params, key => {
    if (key === 'world') Object.assign(params, defaults(params.world), {
      autoRotate: params.autoRotate, boundaries: params.boundaries, detail: params.detail,
    });
    state.sync(params);
  });
  const symbols = { pelagic: 'wave', ochre: 'dusk', glacier: 'mountain', caldera: 'fire' } as const;
  fields.presets('world', '星球地貌', (Object.keys(WORLDS) as World[]).map(id =>
    [id, WORLDS[id].label, symbols[id]]));
  fields.range('relief', '地形起伏', 0, 1.8, 0.05, '×');
  fields.range('sea', '基准面', -0.3, 0.3, 0.01);
  fields.range('seed', '地形种子', 1, 99, 1);
  fields.range('density', '大气浓度', 0, 2, 0.05);
  fields.range('coverage', '云层覆盖', 0, 1, 0.01);
  fields.range('sunAngle', '太阳方位', -180, 180, 1, '°');
  fields.range('sunHeight', '太阳高度', -70, 70, 1, '°');
  fields.range('speed', '云层流速', 0, 3, 0.1, '×');
  fields.toggle('autoRotate', '自动环视');
  fields.group('地形细节');
  fields.select('detail', '细分精度', [[3, '流畅'], [5, '均衡'], [7, '精细']]);
  fields.toggle('boundaries', '显示分块');
  const tilt = (r: number) => (Math.asin(1 / r) - THREE.MathUtils.degToRad(eye.fov * 0.27))
    * (1 - THREE.MathUtils.smoothstep(r - 1, 0.06, 0.52));
  const travel = (to: number, axis = orbit.position.clone().normalize()) => {
    params.autoRotate = controls.autoRotate = false;
    if (ui.paused || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      orbit.position.copy(axis).setLength(to);
      flight = null;
    } else {
      flight = { from: orbit.position.clone(), axis, to, progress: 0 };
    }
    ui.panel.refresh();
  };
  const zoom = ui.panel.button('近地观察', () => {
    travel((flight?.to ?? orbit.position.length()) > 1.6 ? LOW : ORBIT);
  }, 'aerial', ui.panel.quick);
  const raycaster = new THREE.Raycaster(), sphere = new THREE.Sphere(new THREE.Vector3(), 1);
  renderer.domElement.addEventListener('dblclick', event => {
    const rect = renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      (event.clientX - rect.left) * 2 / rect.width - 1, 1 - (event.clientY - rect.top) * 2 / rect.height,
    );
    raycaster.setFromCamera(mouse, eye);
    const hit = raycaster.ray.intersectSphere(sphere, new THREE.Vector3());
    if (!hit) return;
    // Offset the orbit so the tilted view is centred on the selected site.
    const target = new THREE.Spherical().setFromVector3(hit);
    const pitch = tilt(LOW);
    target.phi += Math.asin(LOW * Math.sin(pitch)) - pitch;
    travel(LOW, new THREE.Vector3().setFromSpherical(target.makeSafe()));
  }, { signal: ui.signal });
  let inOrbit = true;
  state.sync(params);
  return {
    defaults() {
      Object.assign(params, defaults(params.world));
      state.sync(params);
    },
    reset() { flight = null; },
    animate: () => Boolean(flight) || params.autoRotate || (params.speed > 0 && params.coverage > 0),
    resize(w, h) {
      eye.fov = orbit.fov;
      eye.aspect = w / h;
      eye.updateProjectionMatrix();
      state.pixelAngle.value = 2 * Math.tan(THREE.MathUtils.degToRad(eye.fov * 0.5)) / (h * renderer.getPixelRatio());
    },
    render(dt) {
      if (flight) {
        flight.progress = Math.min(1, flight.progress + dt / 2.35);
        const t = THREE.MathUtils.smootherstep(flight.progress, 0, 1);
        const altitude = Math.exp(THREE.MathUtils.lerp(Math.log(flight.from.length() - 1), Math.log(flight.to - 1), t));
        orbit.position.copy(flight.from).normalize().lerp(flight.axis, t).setLength(1 + altitude);
        if (t >= 1) flight = null;
      }
      const radius = orbit.position.length();
      const distant = (flight?.to ?? radius) > 1.6;
      if (distant !== inOrbit) {
        inOrbit = distant;
        zoom.innerHTML = distant ? icon('aerial') + '近地观察' : icon('orbit') + '返回轨道';
      }
      const altitude = radius - 1;
      const rate = Math.min(1, altitude * 1.9);
      controls.rotateSpeed = rate * 0.59;
      controls.zoomSpeed = 2.7 * altitude / radius;
      controls.autoRotateSpeed = 0.22 * rate;
      eye.position.copy(orbit.position);
      eye.lookAt(0, 0, 0);
      eye.rotateX(tilt(radius));
      const { count, deepest } = tiles.select(eye, state.split.value);
      state.drift.value += dt * params.speed;
      state.time.value = ui.time.value;
      const height = `高度 ${Math.round(altitude * 6371).toLocaleString('en-US')} km`;
      const caption = `LOD ${deepest} · ${count} 个可见分块`;
      if (ui.metric.textContent !== height) ui.metric.textContent = height;
      if (ui.caption.textContent !== caption) ui.caption.textContent = caption;
      renderer.render(scene, eye);
    },
    dispose() {
      for (const mesh of [surface, dome, moon]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      noise.dispose();
    },
  };
});
