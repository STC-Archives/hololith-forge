import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import {
  STRAND_COUNT,
  TOTAL_VERTICES,
  type HairPreset,
} from '../hair/strands';
import { createHairSolver } from '../hair/solver';

const presetMeta: Record<HairPreset, {
  windStrength: number;
  stiffness: number;
  gravity: number;
  damping: number;
  roughness: number;
  colorPalette: number;
  label: string;
}> = {
  silk: {
    windStrength: 0.68,
    stiffness: 0.44,
    gravity: 9.4,
    damping: 0.965,
    roughness: 0.22,
    colorPalette: 1,
    label: '流瀑丝绸长发',
  },
  curls: {
    windStrength: 0.90,
    stiffness: 0.78,
    gravity: 8.6,
    damping: 0.955,
    roughness: 0.26,
    colorPalette: 3,
    label: '弹性螺旋卷发',
  },
  plume: {
    windStrength: 1.45,
    stiffness: 0.62,
    gravity: 6.4,
    damping: 0.960,
    roughness: 0.20,
    colorPalette: 2,
    label: '飘逸银羽冠饰',
  },
};

function defaults(preset: HairPreset) {
  const m = presetMeta[preset];
  return {
    preset,
    wind: true,
    anisotropic: true,
    windStrength: m.windStrength,
    stiffness: m.stiffness,
    gravity: m.gravity,
    damping: m.damping,
    roughness: m.roughness,
    colorPalette: m.colorPalette,
    viewMode: 0,
    autoRotate: false,
  };
}

export default defineDemo({
  title: '弹性发丝',
  subtitle: 'XPBD RODS · MARSCHNER',
  settings: '发丝参数',
  requiresGPU: true,
  hint: '拖动环视 · 滑动光标拂风梳发 · 滚轮缩放',
  antialias: false,
  pixelRatio: 1.5,
  minAspect: 1.0,
  resetLabel: '重置视角',
}, (ui, renderer) => {
  const params = defaults('silk');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const solver = createHairSolver(gpu);
  solver.reset(params.preset);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 25);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.75;
  controls.minDistance = 1.40;
  controls.maxDistance = 5.2;
  controls.minPolarAngle = 0.22;
  controls.maxPolarAngle = Math.PI * 0.74;

  function pose() {
    camera.position.set(1.36, 0.30, 2.82);
    controls.target.set(0, 0.05, 0);
    controls.update();
    controls.saveState();
  }
  pose();
  ui.orbit(controls, params);

  const vp = new THREE.Matrix4();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const rightVec = new THREE.Vector3();
  const upVec = new THREE.Vector3();

  // Interactive pointer wind-comb state
  let lastPointerX = 0;
  let lastPointerY = 0;
  let hasLastPointer = false;
  const combOrigin: [number, number, number] = [0, 0, 2];
  const combDir: [number, number, number] = [0, 0, -1];
  const combVel: [number, number, number] = [0, 0, 0];
  let combStrength = 0;

  function status() {
    ui.metric.textContent = `${STRAND_COUNT.toLocaleString('zh-CN')} 发丝 · ${TOTAL_VERTICES.toLocaleString('zh-CN')} 顶点`;
    const shadeText = params.viewMode === 1
      ? '切线方向视图'
      : params.viewMode === 2
        ? '速度张力视图'
        : params.anisotropic
          ? 'Marschner R/TT/TRT 双高光'
          : '各向同性漫反射';
    ui.caption.textContent = `${presetMeta[params.preset].label} · ${shadeText} · XPBD 弹性杆`;
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      const next = params.preset;
      Object.assign(params, defaults(next));
      solver.reset(next);
    }
    status();
  });

  fields.presets('preset', '发束造型', [
    ['silk', '流瀑长发', 'wave'],
    ['curls', '波浪卷发', 'swirl'],
    ['plume', '飘逸羽冠', 'spark'],
  ]);
  fields.shortcut('wind', '湍流风场', 'gale');
  fields.shortcut('anisotropic', '各向异性', 'light');
  fields.range('windStrength', '风场强度', 0.0, 3.0, 0.05);
  fields.range('stiffness', '弹性刚度', 0.05, 1.0, 0.05);
  fields.range('gravity', '重力加速度', 0.0, 15.0, 0.2, ' m/s²');
  fields.range('damping', '运动阻尼', 0.90, 0.995, 0.005);
  fields.range('roughness', '表面粗糙度', 0.08, 0.55, 0.01);
  fields.select('colorPalette', '发色方案', [
    [0, '黑曜丝绸'],
    [1, '琥珀金棕'],
    [2, '银白霜发'],
    [3, '霓虹渐变'],
  ]);
  fields.select('viewMode', '着色视图', [
    [0, 'Marschner 双高光'],
    [1, '切线方向'],
    [2, '速度张力'],
  ]);
  fields.toggle('autoRotate', '自动环视');
  ui.panel.button('重置发束', () => {
    solver.reset(params.preset);
    status();
  }, 'reset');
  status();

  canvas.addEventListener('pointermove', (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (!hasLastPointer) {
      lastPointerX = x;
      lastPointerY = y;
      hasLastPointer = true;
      return;
    }
    const dx = x - lastPointerX;
    const dy = y - lastPointerY;
    lastPointerX = x;
    lastPointerY = y;

    // Only apply wind-comb swipe when hovering (or Shift+dragging) so OrbitControls drag stays pure
    if (e.buttons !== 0 && !e.shiftKey) return;
    const speedPx = Math.hypot(dx, dy);
    if (speedPx < 1.5) return;

    ndc.set((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);

    combOrigin[0] = raycaster.ray.origin.x;
    combOrigin[1] = raycaster.ray.origin.y;
    combOrigin[2] = raycaster.ray.origin.z;
    combDir[0] = raycaster.ray.direction.x;
    combDir[1] = raycaster.ray.direction.y;
    combDir[2] = raycaster.ray.direction.z;

    rightVec.set(1, 0, 0).applyQuaternion(camera.quaternion);
    upVec.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const scale = Math.min(28, speedPx * 0.65);
    const nx = dx / speedPx;
    const ny = -dy / speedPx;
    combVel[0] = (rightVec.x * nx + upVec.x * ny) * scale;
    combVel[1] = (rightVec.y * nx + upVec.y * ny) * scale;
    combVel[2] = (rightVec.z * nx + upVec.z * ny) * scale;
    combStrength = 1.0;
    ui.invalidate();
  }, { signal: ui.signal });

  canvas.addEventListener('pointerleave', () => {
    hasLastPointer = false;
  }, { signal: ui.signal });

  canvas.addEventListener('dblclick', () => {
    combOrigin[0] = camera.position.x;
    combOrigin[1] = camera.position.y;
    combOrigin[2] = camera.position.z;
    combDir[0] = -camera.position.x;
    combDir[1] = -camera.position.y;
    combDir[2] = -camera.position.z;
    const dl = Math.hypot(combDir[0], combDir[1], combDir[2]) || 1;
    combDir[0] /= dl; combDir[1] /= dl; combDir[2] /= dl;
    combVel[0] = 16;
    combVel[1] = 12;
    combVel[2] = -8;
    combStrength = 1.4;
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
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const pixelScale = (2 * Math.tan(fovRad * 0.5)) / Math.max(1, canvas.height);

      solver.render({
        vp: vp.elements,
        eye: [camera.position.x, camera.position.y, camera.position.z],
        pixelScale,
        preset: params.preset,
        windEnabled: params.wind,
        windStrength: params.windStrength,
        stiffness: params.stiffness,
        gravity: params.gravity,
        damping: params.damping,
        roughness: params.roughness,
        anisotropic: params.anisotropic,
        colorPalette: params.colorPalette,
        viewMode: params.viewMode,
        dt: Math.min(0.016, Math.max(0.004, dt || 0.012)),
        combRayOrigin: combOrigin,
        combRayDir: combDir,
        combVelocity: combVel,
        combStrength,
      }, dt > 0);

      combStrength *= 0.80;
      if (combStrength < 0.01) combStrength = 0;
    },
    dispose() {
      solver.dispose();
      gpu.dispose();
    },
  };
});
