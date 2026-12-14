import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  DEFAULT_CULLING_PARAMS,
  createIndirectCullingSystem,
  type CullingParams,
} from '../culling/createIndirectCullingSystem';
import { defineDemo } from '../ui/demoPage';

export const mountCullingPage = defineDemo({
  title: '视锥剔除', subtitle: 'INDIRECT DRAW', settings: '视锥调节',
  hint: '拖动环视 · 滚轮缩放', exposure: 1.12, requiresGPU: true,
  minAspect: 1.26,
}, (ui, renderer) => {
  const params: CullingParams = { ...DEFAULT_CULLING_PARAMS };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040712');
  scene.fog = new THREE.FogExp2('#040712', 0.0042);

  // 相机 A: 上帝俯视观察相机（用于俯瞰整个 6.5 万~10 万晶柱地形与视锥切片）
  const overviewCamera = new THREE.PerspectiveCamera(
    48,
    window.innerWidth / window.innerHeight,
    0.5,
    600,
  );
  overviewCamera.position.set(0, 198, 125);

  // 相机 B: 被执行 GPU 视锥剔除的目标相机
  const cullCamera = new THREE.PerspectiveCamera(
    params.frustumFov,
    window.innerWidth / window.innerHeight,
    1.0,
    params.cullDistance,
  );
  cullCamera.position.set(0, 12, 0);

  const frustumHelper = new THREE.CameraHelper(cullCamera);
  scene.add(frustumHelper);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRoom = new RoomEnvironment();
  const envRT = pmrem.fromScene(envRoom, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.55;
  envRoom.dispose();

  const keyLight = new THREE.DirectionalLight('#e0f2fe', 1.8);
  keyLight.position.set(45, 85, 50);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#818cf8', 1.0);
  rimLight.position.set(-60, 40, -50);
  scene.add(rimLight);

  // 底层参考网格帮助感受 210×210 的超大场景尺度
  const terrainGrid = new THREE.GridHelper(220, 44, '#1e3a5f', '#0c182c');
  terrainGrid.position.y = -7.8;
  scene.add(terrainGrid);

  const overviewControls = new OrbitControls(overviewCamera, renderer.domElement);
  overviewControls.enableDamping = true;
  overviewControls.dampingFactor = 0.05;
  overviewControls.maxDistance = 300;
  overviewControls.minDistance = 24;
  overviewControls.target.set(0, 0, 0);

  ui.orbit(overviewControls);
  let system = createIndirectCullingSystem(params, ui.time);
  let sweepAngle = 0.55;
  let lastReadback = -Infinity, reading = false;
  const start = () => {
    scene.add(system.mesh);
    renderer.compute(system.computeInit);
    ui.metric.textContent = '计算中…';
    ui.caption.textContent = '可见实例 / 总实例';
  };
  start();
  const sync = () => {
    if (params.totalCount !== system.totalCount) {
      scene.remove(system.mesh);
      system.dispose();
      system = createIndirectCullingSystem(params, ui.time);
      start();
    }
    lastReadback = -Infinity;
    overviewControls.enabled = params.viewMode === 'overview';
    frustumHelper.visible = overviewControls.enabled;
    ui.hint.textContent = overviewControls.enabled ? '拖动环视 · 滚轮缩放' : '当前画面来自扫描相机';
    cullCamera.fov = params.frustumFov;
    cullCamera.far = params.cullDistance;
    cullCamera.updateProjectionMatrix();
  };
  const fields = ui.panel.bind(params, sync);
  fields.presets('viewMode', '观察视角', [
    ['overview', '俯瞰全景', 'aerial'], ['cullCam', '扫描相机', 'camera'],
  ]);
  fields.shortcut('cullingEnabled', 'GPU 剔除', 'cube');
  fields.shortcut('sweepFrustum', '自动扫描', 'orbit');
  fields.select('totalCount', '实例数量', [16384, 65536, 100000].map(n => [n, n.toLocaleString('en-US')]));
  fields.range('frustumFov', '视锥角度', 25, 85, 1, '°');
  fields.range('cullDistance', '可见距离', 35, 160, 1);
  fields.toggle('cullingEnabled', 'GPU 视锥剔除');
  fields.toggle('sweepFrustum', '视锥自动扫描');
  sync();

  // Read only the five indirect draw arguments. An old read may complete
  // after a size change or navigation, so never apply it to the new scene.
  const readStats = () => {
    const now = performance.now();
    if (reading || (!ui.paused && now - lastReadback < 280)) return;
    reading = true;
    lastReadback = now;
    const source = system;
    renderer.getArrayBufferAsync(source.indirectAttr).then(buffer => {
      if (ui.signal.aborted || source !== system) return;
      const visible = new Uint32Array(buffer)[1];
      const percent = Math.max(0, 1 - visible / source.totalCount) * 100;
      ui.metric.textContent = `剔除 ${percent.toFixed(1)}%`;
      ui.caption.textContent = `可见 ${visible.toLocaleString('en-US')} / ${source.totalCount.toLocaleString('en-US')}`;
    }).catch(() => {
      if (!ui.signal.aborted && source === system) ui.metric.textContent = '统计暂不可用';
    }).finally(() => {
      reading = false;
      if (lastReadback === -Infinity) ui.invalidate();
    });
  };
  return {
    defaults() {
      Object.assign(params, DEFAULT_CULLING_PARAMS, { viewMode: params.viewMode });
      sync();
    },
    reset() {
      params.viewMode = 'overview';
      sweepAngle = 0.55;
      sync();
    },
    resize(w, h) {
      cullCamera.aspect = w / h;
      cullCamera.updateProjectionMatrix();
    },
    render(dt) {
      if (params.sweepFrustum) sweepAngle += dt * 0.42;
      const x = Math.cos(sweepAngle * 0.5) * 26;
      const z = Math.sin(sweepAngle * 0.5) * 26;
      cullCamera.position.set(x, 13.5, z);
      cullCamera.lookAt(x + Math.cos(sweepAngle) * 55, 2, z + Math.sin(sweepAngle) * 55);
      cullCamera.updateMatrixWorld();
      if (frustumHelper.visible) frustumHelper.update();
      system.updateFrustum(cullCamera, params);
      renderer.compute([system.computeResetIndirect, system.computeCull]);
      readStats();
      renderer.render(scene, frustumHelper.visible ? overviewCamera : cullCamera);
    },
    dispose() {
      terrainGrid.dispose();
      frustumHelper.dispose();
      system.dispose();
      envRT.dispose();
      pmrem.dispose();
    },
  };
});
