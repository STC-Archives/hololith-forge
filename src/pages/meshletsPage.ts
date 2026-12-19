import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import { buildMeshletScene, type MeshletPreset, type MeshletSceneData } from '../meshlets/builder';
import { createMeshletRenderer, type MeshletStats } from '../meshlets/pipeline';

const presets: Record<MeshletPreset, {
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
  errorThreshold: number;
  viewMode: number;
}> = {
  archway: { eye: [14.5, 8.2, 16.5], target: [0, 3.2, 0], errorThreshold: 2.6, viewMode: 1 },
  monolith: { eye: [13.5, 7.6, 15.0], target: [0, 4.6, 0], errorThreshold: 2.4, viewMode: 0 },
  terrace: { eye: [15.5, 9.2, 16.0], target: [0, 2.8, 0], errorThreshold: 2.8, viewMode: 2 },
};

function defaults(preset: MeshletPreset) {
  const p = presets[preset];
  return {
    preset,
    autoLod: true,
    fixedLod: 0,
    errorThreshold: p.errorThreshold,
    frustumCull: true,
    backfaceCull: true,
    observer: false,
    viewMode: p.viewMode,
    wireframe: false,
    autoRotate: true,
  };
}

export default defineDemo({
  title: '虚拟几何体',
  subtitle: 'MESHLETS · LOD CULLING',
  settings: '集群参数',
  requiresGPU: true,
  hint: '拖动环视 · 滚轮缩放 · 冻结视锥切换上帝视角',
  antialias: false,
  pixelRatio: 1.5,
  minAspect: 1.0,
  resetLabel: '重置视角',
}, (ui, renderer) => {
  const params = defaults('archway');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const meshlets = createMeshletRenderer(gpu);
  const cache = new Map<MeshletPreset, MeshletSceneData>();

  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 110);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const frozenCamera = new THREE.PerspectiveCamera(42, 1, 0.5, 65);
  frozenCamera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const frozenVp = new THREE.Matrix4();
  const frozenInvVp = new THREE.Matrix4();
  const viewVp = new THREE.Matrix4();
  const frozenEye: [number, number, number] = [0, 0, 0];

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.55;
  controls.minDistance = 6;
  controls.maxDistance = 42;
  controls.maxPolarAngle = Math.PI * 0.49;

  function pose(preset: MeshletPreset) {
    const p = presets[preset];
    camera.position.set(p.eye[0], p.eye[1], p.eye[2]);
    controls.target.set(p.target[0], p.target[1], p.target[2]);
    controls.update();
    controls.saveState();
  }
  pose(params.preset);
  ui.orbit(controls, params);

  let currentScene: MeshletSceneData | undefined;
  let lastStats: MeshletStats | undefined;

  function updateMetric() {
    if (!currentScene) return;
    if (!lastStats) {
      ui.metric.textContent = `${currentScene.meshlets.length} 簇`;
      ui.caption.textContent = `LOD0 ${currentScene.lodTriangles[0].toLocaleString('zh-CN')} 面 · 准备中`;
      return;
    }
    ui.metric.textContent = `${lastStats.visibleMeshlets} 簇 · ${lastStats.visibleTriangles.toLocaleString('zh-CN')} 面`;
    ui.caption.textContent = `视锥剔除 ${lastStats.frustumCulled} · 背面剔除 ${lastStats.backfaceCulled} · L0/1/2: ${lastStats.lod0}/${lastStats.lod1}/${lastStats.lod2}`;
  }

  function loadPreset(preset: MeshletPreset) {
    let data = cache.get(preset);
    if (!data) {
      data = buildMeshletScene(preset);
      cache.set(preset, data);
    }
    currentScene = data;
    lastStats = undefined;
    meshlets.upload(data);
    updateMetric();
  }
  loadPreset(params.preset);

  function captureFrozenCamera() {
    camera.updateMatrixWorld();
    frozenCamera.fov = camera.fov * 0.78;
    frozenCamera.aspect = camera.aspect;
    frozenCamera.near = 0.8;
    frozenCamera.far = 26;
    frozenCamera.position.copy(camera.position);
    frozenCamera.quaternion.copy(camera.quaternion);
    frozenCamera.updateMatrixWorld();
    frozenCamera.updateProjectionMatrix();
    frozenVp.multiplyMatrices(frozenCamera.projectionMatrix, frozenCamera.matrixWorldInverse);
    frozenInvVp.copy(frozenVp).invert();
    frozenEye[0] = frozenCamera.position.x;
    frozenEye[1] = frozenCamera.position.y;
    frozenEye[2] = frozenCamera.position.z;
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      const next = params.preset;
      Object.assign(params, defaults(next));
      loadPreset(next);
      pose(next);
    } else if (key === 'observer') {
      if (params.observer) {
        captureFrozenCamera();
        // Pull observer up and sideways to inspect the frozen frustum cleanly
        camera.position.set(frozenEye[0] + 10, frozenEye[1] + 11, frozenEye[2] + 9);
        controls.target.set(0, 2.8, 0);
        controls.update();
      } else {
        camera.position.set(frozenEye[0], frozenEye[1], frozenEye[2]);
        controls.update();
      }
    }
    updateMetric();
  });

  fields.presets('preset', '几何场景', [
    ['archway', '锻炉穹廊', 'edge'],
    ['monolith', '螺旋方尖碑', 'mountain'],
    ['terrace', '浮空阶台', 'aerial'],
  ]);
  fields.shortcut('backfaceCull', '背面剔除', 'corners');
  fields.shortcut('observer', '冻结视锥', 'camera');
  fields.toggle('autoLod', '自动 LOD');
  fields.range('errorThreshold', '误差阈值', 0.4, 8.0, 0.2, ' px');
  fields.select('fixedLod', '固定层级', [
    [0, 'LOD 0（高模）'],
    [1, 'LOD 1（中模）'],
    [2, 'LOD 2（粗模）'],
  ]);
  fields.toggle('frustumCull', '视锥剔除');
  fields.select('viewMode', '着色模式', [
    [0, '锻炉 PBR'],
    [1, 'Meshlet 簇染色'],
    [2, 'LOD 层级色'],
    [3, '法线锥朝向'],
  ]);
  fields.toggle('wireframe', '三角网格');
  fields.toggle('autoRotate', '自动环视');

  let clock = 0;

  return {
    animate: () => params.autoRotate,
    defaults() {
      Object.assign(params, defaults(params.preset));
      updateMetric();
    },
    reset() {
      params.observer = false;
      pose(params.preset);
      updateMetric();
    },
    render(dt) {
      clock += dt;
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      viewVp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const cullVp = params.observer ? frozenVp.elements : viewVp.elements;
      const cullEye: [number, number, number] = params.observer
        ? frozenEye
        : [camera.position.x, camera.position.y, camera.position.z];
      const fovRad = THREE.MathUtils.degToRad(params.observer ? frozenCamera.fov : camera.fov);
      const projScale = (canvas.height * 0.5) / Math.tan(fovRad * 0.5);

      meshlets.render({
        viewVp: viewVp.elements,
        viewEye: [camera.position.x, camera.position.y, camera.position.z],
        cullVp,
        cullEye,
        projScale,
        errorThreshold: params.errorThreshold,
        autoLod: params.autoLod,
        fixedLod: params.fixedLod,
        frustumCull: params.frustumCull,
        backfaceCull: params.backfaceCull,
        viewMode: params.viewMode,
        wireframe: params.wireframe,
        showFrustum: params.observer,
        invCullVp: params.observer ? frozenInvVp.elements : undefined,
        time: clock,
      }, stats => {
        lastStats = stats;
        updateMetric();
      });
    },
    dispose() {
      meshlets.dispose();
      gpu.dispose();
    },
  };
});
