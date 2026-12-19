import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import {
  SVO_PRESETS,
  SVO_VOXEL_CAPACITY,
  buildPresetOctree,
  type CarvePatch,
  type SvoPreset,
} from '../svo/octree';
import { createSvoRenderer, type SvoRenderOptions } from '../svo/renderer';

function defaults(preset: SvoPreset) {
  const p = SVO_PRESETS[preset];
  return {
    preset,
    shadows: true,
    carveMode: true,
    viewMode: 0,
    sunElevation: p.sunElevation,
    carveRadius: p.carveRadius,
    exposure: p.exposure,
    autoRotate: true,
  };
}

export default defineDemo({
  title: '体素八叉树',
  subtitle: 'SPARSE OCTREE',
  settings: '八叉树参数',
  requiresGPU: true,
  hint: '拖动环视 · 滚轮缩放 · 点击体素建筑实时凿刻',
  antialias: false,
  pixelRatio: 1.5,
  minAspect: 1.0,
  resetLabel: '重置视角',
}, (ui, renderer) => {
  const params = defaults('citadel');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);

  let octree = buildPresetOctree(params.preset);
  const undoStack: CarvePatch[] = [];
  const svo = createSvoRenderer(gpu, octree);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.52;
  controls.minDistance = 1.05;
  controls.maxDistance = 4.8;
  controls.maxPolarAngle = Math.PI * 0.82;

  function pose(preset: SvoPreset) {
    const p = SVO_PRESETS[preset];
    camera.position.set(p.eye[0], p.eye[1], p.eye[2]);
    controls.target.set(p.target[0], p.target[1], p.target[2]);
    controls.update();
    controls.saveState();
  }
  pose(params.preset);
  ui.orbit(controls, params);

  // Pre-allocated scratch vectors & render options (zero per-frame allocations)
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const eyeArr: [number, number, number] = [0, 0, 0];
  const fwdArr: [number, number, number] = [0, 0, -1];
  const rightArr: [number, number, number] = [1, 0, 0];
  const upArr: [number, number, number] = [0, 1, 0];
  const renderOpts: SvoRenderOptions = {
    eye: eyeArr,
    fwd: fwdArr,
    right: rightArr,
    up: upArr,
    fovTan: 0.38,
    aspect: 1,
    viewMode: 0,
    shadows: true,
    sunElevationDeg: params.sunElevation,
    exposure: params.exposure,
    time: 0,
  };

  let clock = 0;

  function status() {
    const voxK = (octree.voxelCount / 1000).toFixed(1);
    const nodeK = (octree.nodeCount / 1000).toFixed(1);
    const compPct = ((1 - octree.nodeCount / SVO_VOXEL_CAPACITY) * 100).toFixed(1);
    const carveSuffix = octree.carveCount > 0 ? ` · 已凿刻 ${octree.carveCount} 次` : '';
    ui.metric.textContent = `${voxK}K 体素`;
    ui.caption.textContent = `128³ SVO · ${nodeK}K 节点 · 压缩 ${compPct}%${carveSuffix}`;
  }

  function loadPreset(preset: SvoPreset) {
    octree = buildPresetOctree(preset);
    undoStack.length = 0;
    svo.uploadAll(octree);
    status();
  }

  function undoCarve() {
    const patch = undoStack.pop();
    if (!patch) return;
    const plan = octree.restorePatch(patch);
    svo.uploadPlan(octree, plan);
    status();
    ui.invalidate();
  }

  function rebuildPreset() {
    loadPreset(params.preset);
    ui.invalidate();
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      const next = params.preset;
      Object.assign(params, defaults(next));
      loadPreset(next);
      pose(next);
    } else if (key === 'carveMode') {
      canvas.style.cursor = params.carveMode ? 'crosshair' : 'grab';
    }
    status();
  });

  fields.presets('preset', '体素建筑', [
    ['citadel', '微雕哥特圣堡', 'mountain'],
    ['temple', '悬空千柱神庙', 'corners'],
    ['garden', '立体像素园林', 'aerial'],
  ]);
  fields.shortcut('shadows', '软阴影', 'dusk');
  fields.shortcut('carveMode', '点击凿刻', 'spark');
  fields.select('viewMode', '渲染视图', [
    [0, '物理光影'],
    [1, '八叉树步进热图'],
    [2, '层级深度'],
    [3, '法线与 AO'],
  ]);
  fields.range('sunElevation', '太阳仰角', 8, 80, 1, '°');
  fields.range('carveRadius', '凿刻半径', 3, 14, 1, ' vox');
  fields.range('exposure', '画面曝光', 0.6, 2.0, 0.05, '×');
  fields.toggle('autoRotate', '自动环视');
  ui.panel.button('撤销凿刻', undoCarve, 'undo');
  ui.panel.button('重建架构', rebuildPreset, 'reset');

  canvas.style.cursor = 'crosshair';
  status();

  // Click-to-carve interaction (short click carves; drag still orbits cleanly)
  const { signal } = ui;
  let downX = 0;
  let downY = 0;
  let downPointer = -1;

  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    downPointer = e.pointerId;
    downX = e.clientX;
    downY = e.clientY;
  }, { signal });

  canvas.addEventListener('pointerup', e => {
    if (e.pointerId !== downPointer || !params.carveMode) return;
    downPointer = -1;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((e.clientY - rect.top) / rect.height) * 2;

    camera.updateMatrixWorld();
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    right.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    const fovTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const aspect = rect.width / rect.height;

    const rdx = fwd.x + right.x * (ndcX * fovTan * aspect) + up.x * (ndcY * fovTan);
    const rdy = fwd.y + right.y * (ndcX * fovTan * aspect) + up.y * (ndcY * fovTan);
    const rdz = fwd.z + right.z * (ndcX * fovTan * aspect) + up.z * (ndcY * fovTan);
    const len = Math.hypot(rdx, rdy, rdz) || 1;

    const roVox: [number, number, number] = [
      (camera.position.x + 1) * 64,
      (camera.position.y + 1) * 64,
      (camera.position.z + 1) * 64,
    ];
    const rd: [number, number, number] = [rdx / len, rdy / len, rdz / len];

    const hit = octree.raycastSVO(roVox, rd);
    if (!hit) return;

    const carved = octree.carveSphere(hit.pos[0], hit.pos[1], hit.pos[2], params.carveRadius);
    if (carved.patch && carved.upload) {
      undoStack.push(carved.patch);
      if (undoStack.length > 64) undoStack.shift();
      svo.uploadPlan(octree, carved.upload);
      status();
      ui.invalidate();
    }
  }, { signal });

  return {
    animate: () => params.autoRotate,
    resize() {
      svo.resize(canvas.width, canvas.height);
    },
    defaults() {
      Object.assign(params, defaults(params.preset));
      canvas.style.cursor = params.carveMode ? 'crosshair' : 'grab';
      status();
    },
    reset() {
      pose(params.preset);
      status();
    },
    render(dt) {
      clock += dt;
      camera.updateMatrixWorld();
      fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      right.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
      up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

      eyeArr[0] = camera.position.x;
      eyeArr[1] = camera.position.y;
      eyeArr[2] = camera.position.z;
      fwdArr[0] = fwd.x; fwdArr[1] = fwd.y; fwdArr[2] = fwd.z;
      rightArr[0] = right.x; rightArr[1] = right.y; rightArr[2] = right.z;
      upArr[0] = up.x; upArr[1] = up.y; upArr[2] = up.z;

      renderOpts.fovTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      renderOpts.aspect = canvas.width / Math.max(1, canvas.height);
      renderOpts.viewMode = params.viewMode;
      renderOpts.shadows = params.shadows;
      renderOpts.sunElevationDeg = params.sunElevation;
      renderOpts.exposure = params.exposure;
      renderOpts.time = clock;

      svo.render(renderOpts, canvas.width, canvas.height);
    },
    dispose() {
      svo.dispose();
      gpu.dispose();
    },
  };
});
