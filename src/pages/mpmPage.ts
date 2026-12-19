import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import { PARTICLE_COUNT, type MpmPreset } from '../mpm/math';
import { createMpmSolver } from '../mpm/solver';

const presetMeta: Record<MpmPreset, {
  gravity: number;
  stiffness: number;
  friction: number;
  impactor: boolean;
  label: string;
}> = {
  snow: { gravity: 6.4, stiffness: 1.15, friction: 0.52, impactor: false, label: '积雪弹塑性' },
  sand: { gravity: 9.8, stiffness: 1.05, friction: 0.68, impactor: false, label: 'Drucker-Prager 干沙' },
  jelly: { gravity: 9.2, stiffness: 0.95, friction: 0.25, impactor: true, label: 'Fixed-Corotated 超弹性' },
};

function defaults(preset: MpmPreset) {
  const m = presetMeta[preset];
  return {
    preset,
    gravity: m.gravity,
    stiffness: m.stiffness,
    friction: m.friction,
    impactor: m.impactor,
    stressView: false,
    colorMode: 0,
    particleSize: 0.0175,
    substeps: 3,
  };
}

export default defineDemo({
  title: '物质点法',
  subtitle: 'MLS-MPM · SNOW / SAND',
  settings: '求解参数',
  requiresGPU: true,
  hint: '拖动环视 · 滚轮缩放 · 双击箱内施加冲击',
  antialias: false,
  pixelRatio: 1.5,
  minAspect: 1.0,
  resetLabel: '重置视角',
}, (ui, renderer) => {
  const params = defaults('snow');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const solver = createMpmSolver(gpu);
  solver.reset(params.preset);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 20);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.25;
  controls.maxDistance = 4.5;
  controls.maxPolarAngle = Math.PI * 0.49;

  function pose() {
    camera.position.set(1.18, 0.92, 1.85);
    controls.target.set(0, 0.36, 0);
    controls.update();
    controls.saveState();
  }
  pose();
  ui.orbit(controls);

  const vp = new THREE.Matrix4();
  const rightVec = new THREE.Vector3();
  const upVec = new THREE.Vector3();
  const pendingImpulse: [number, number] = [0, 0];

  function status() {
    ui.metric.textContent = `${PARTICLE_COUNT.toLocaleString('zh-CN')} 粒子`;
    ui.caption.textContent = `${presetMeta[params.preset].label} · 48×32×32 网格 · ${params.substeps} 子步`;
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      const next = params.preset;
      Object.assign(params, defaults(next));
      solver.reset(next);
    } else if (key === 'stressView') {
      params.colorMode = params.stressView ? 1 : 0;
    } else if (key === 'colorMode') {
      params.stressView = params.colorMode === 1;
    }
    status();
  });

  fields.presets('preset', '材料本构', [
    ['snow', '积雪崩塌', 'spark'],
    ['sand', '流沙沙丘', 'mountain'],
    ['jelly', '果冻弹跳', 'drops'],
  ]);
  fields.shortcut('impactor', '压锤撞击', 'orbit');
  fields.shortcut('stressView', '应力着色', 'fire');
  fields.range('gravity', '重力加速度', 0.0, 16.0, 0.2, ' m/s²');
  fields.range('stiffness', '材料刚度', 0.3, 2.0, 0.05, '×');
  fields.range('friction', '边界摩擦', 0.0, 1.0, 0.05);
  fields.range('particleSize', '粒子半径', 0.008, 0.028, 0.001, ' m');
  fields.range('substeps', '子步数量', 1, 4, 1);
  fields.select('colorMode', '着色视图', [
    [0, '物理材质'],
    [1, '应力与压实度'],
    [2, '速度热图'],
  ]);
  ui.panel.button('重新投放', () => {
    solver.reset(params.preset);
    status();
  }, 'reset');
  status();

  canvas.addEventListener('dblclick', () => {
    pendingImpulse[0] += (Math.random() - 0.5) * 1.4;
    pendingImpulse[1] += 2.2;
    ui.invalidate();
  }, { signal: ui.signal });

  return {
    defaults() {
      Object.assign(params, defaults(params.preset));
      status();
    },
    reset() {
      pose();
      status();
    },
    render(dt) {
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      rightVec.set(1, 0, 0).applyQuaternion(camera.quaternion);
      upVec.set(0, 1, 0).applyQuaternion(camera.quaternion);

      const impulse: [number, number] = [pendingImpulse[0], pendingImpulse[1]];
      pendingImpulse[0] = 0;
      pendingImpulse[1] = 0;

      solver.render({
        vp: vp.elements,
        right: [rightVec.x, rightVec.y, rightVec.z],
        up: [upVec.x, upVec.y, upVec.z],
        eye: [camera.position.x, camera.position.y, camera.position.z],
        preset: params.preset,
        gravity: params.gravity,
        stiffness: params.stiffness,
        friction: params.friction,
        impactor: params.impactor,
        colorMode: params.colorMode,
        particleSize: params.particleSize,
        substeps: params.substeps,
        dt: Math.min(0.016, Math.max(0.004, dt || 0.008)),
        impulse,
      }, dt > 0 || Math.abs(impulse[0]) > 0 || Math.abs(impulse[1]) > 0);
    },
    dispose() {
      solver.dispose();
      gpu.dispose();
    },
  };
});
