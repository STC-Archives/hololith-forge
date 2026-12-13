import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import GUI from 'lil-gui';
import {
  DEFAULT_CULLING_PARAMS,
  createIndirectCullingSystem,
  type CullingParams,
  type IndirectCullingHandle,
} from '../culling/createIndirectCullingSystem';
import type { PageInstance } from '../router/createRouter';

export async function mountCullingPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="culling-canvas-host"></div>
    <aside class="hud hud-rubik" aria-label="GPU 视锥剔除统计面板">
      <div class="hud-header">
        <span class="badge" id="cull-backend-badge">INIT</span>
        <h1>GPU Frustum Culling · Indirect Draw</h1>
      </div>
      <div class="hud-metrics hud-metrics-4">
        <div><span class="label">总实例</span><strong id="cull-total">-</strong></div>
        <div><span class="label">GPU 绘制</span><strong id="cull-visible" class="status-solved">-</strong></div>
        <div><span class="label">剔除率</span><strong id="cull-ratio" class="status-solving">-</strong></div>
        <div><span class="label">FPS</span><strong id="cull-fps">-</strong></div>
      </div>
      <p class="hud-hint">WebGPU Compute 写入 IndirectStorageBufferAttribute 驱动 drawIndexedIndirect · 上帝视角可直观看到仅视锥内晶柱被 GPU 绘制</p>
    </aside>

    <section class="rubik-dock" aria-label="剔除视角快捷栏">
      <div class="dock-row">
        <button type="button" class="dock-btn primary" id="btn-view-overview">上帝俯视验证视角</button>
        <button type="button" class="dock-btn" id="btn-view-cull">主视锥第一视角</button>
        <button type="button" class="dock-btn accent" id="btn-toggle-sweep">暂停视锥扫描</button>
        <button type="button" class="dock-btn" id="btn-toggle-cull">GPU 剔除: 开</button>
      </div>
    </section>
  `;

  const container = root.querySelector<HTMLElement>('#culling-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#cull-backend-badge')!;
  const totalEl = root.querySelector<HTMLElement>('#cull-total')!;
  const visibleEl = root.querySelector<HTMLElement>('#cull-visible')!;
  const ratioEl = root.querySelector<HTMLElement>('#cull-ratio')!;
  const fpsEl = root.querySelector<HTMLElement>('#cull-fps')!;

  const btnOverview = root.querySelector<HTMLButtonElement>('#btn-view-overview')!;
  const btnCullView = root.querySelector<HTMLButtonElement>('#btn-view-cull')!;
  const btnSweep = root.querySelector<HTMLButtonElement>('#btn-toggle-sweep')!;
  const btnCullToggle = root.querySelector<HTMLButtonElement>('#btn-toggle-cull')!;

  const params: CullingParams = { ...DEFAULT_CULLING_PARAMS };
  let disposed = false;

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
  overviewCamera.position.set(0, 92, 118);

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

  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    renderer.dispose();
    return { dispose: () => {} };
  }

  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  badgeEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL Fallback';
  badgeEl.classList.toggle('fallback', !isWebGPU);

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

  let system: IndirectCullingHandle | null = null;

  const rebuildSystem = async () => {
    if (disposed) return;
    if (system) {
      scene.remove(system.mesh);
      system.dispose();
      system = null;
    }

    const next = createIndirectCullingSystem(params);
    scene.add(next.mesh);
    await renderer.computeAsync(next.computeInit);
    if (disposed) {
      scene.remove(next.mesh);
      next.dispose();
      return;
    }
    system = next;
    totalEl.textContent = next.totalCount.toLocaleString('en-US');
  };

  await rebuildSystem();

  const syncDockButtons = () => {
    btnOverview.classList.toggle('primary', params.viewMode === 'overview');
    btnCullView.classList.toggle('primary', params.viewMode === 'cullCam');
    btnSweep.textContent = params.sweepFrustum ? '暂停视锥扫描' : '继续视锥扫描';
    btnCullToggle.textContent = params.cullingEnabled ? 'GPU 剔除: 开' : 'GPU 剔除: 关';
    overviewControls.enabled = params.viewMode === 'overview';
    frustumHelper.visible = params.viewMode === 'overview';
  };

  const syncFrustumShape = () => {
    cullCamera.fov = params.frustumFov;
    cullCamera.far = params.cullDistance;
    cullCamera.updateProjectionMatrix();
    frustumHelper.update();
  };

  btnOverview.addEventListener('click', () => {
    params.viewMode = 'overview';
    syncDockButtons();
  });
  btnCullView.addEventListener('click', () => {
    params.viewMode = 'cullCam';
    syncDockButtons();
  });
  btnSweep.addEventListener('click', () => {
    params.sweepFrustum = !params.sweepFrustum;
    syncDockButtons();
  });
  btnCullToggle.addEventListener('click', () => {
    params.cullingEnabled = !params.cullingEnabled;
    syncDockButtons();
  });

  syncDockButtons();
  syncFrustumShape();

  const gui = new GUI({ title: 'GPU Indirect Culling', width: 286 });
  gui
    .add(params, 'totalCount', {
      '16,384 (128²)': 16_384,
      '65,536 (256²)': 65_536,
      '100,000 (316²)': 100_000,
    })
    .name('场景总实例数')
    .onChange(() => {
      void rebuildSystem();
    });
  gui.add(params, 'cullingEnabled').name('启用 GPU 视锥剔除').listen().onChange(syncDockButtons);
  gui
    .add(params, 'frustumFov', 25, 85, 1)
    .name('裁剪视锥 FOV')
    .onChange(syncFrustumShape);
  gui
    .add(params, 'cullDistance', 35, 160, 2)
    .name('最大可见距离')
    .onChange(syncFrustumShape);
  gui.add(params, 'sweepFrustum').name('视锥自动扫描').listen().onChange(syncDockButtons);

  const onResize = () => {
    const aspect = window.innerWidth / window.innerHeight;
    overviewCamera.aspect = aspect;
    overviewCamera.updateProjectionMatrix();
    cullCamera.aspect = aspect;
    cullCamera.updateProjectionMatrix();
    frustumHelper.update();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();
  let lastReadback = performance.now();
  let readbackBusy = false;
  let sweepAngle = 0.55;
  let lastFrameTime = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;

    const now = performance.now();
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    if (params.sweepFrustum) {
      sweepAngle += dt * 0.42;
    }

    // 扫描视锥相机沿柔和轨道巡航并扫视整片晶柱原野
    const camX = Math.cos(sweepAngle * 0.5) * 26;
    const camZ = Math.sin(sweepAngle * 0.5) * 26;
    cullCamera.position.set(camX, 13.5, camZ);
    cullCamera.lookAt(
      camX + Math.cos(sweepAngle) * 55,
      2.0,
      camZ + Math.sin(sweepAngle) * 55,
    );
    cullCamera.updateMatrixWorld();

    if (params.viewMode === 'overview') {
      overviewControls.update();
      frustumHelper.update();
    }

    if (system) {
      system.updateFrustum(cullCamera, params);
      // 2-Pass GPU-Driven Frustum Culling -> 写入 drawIndexedIndirect 参数
      renderer.compute(system.computeResetIndirect);
      renderer.compute(system.computeCull);

      // 每 ~280ms 异步回读一次 20 字节的 Indirect 缓冲用于 HUD 展示实时剔除率（不阻塞渲染）
      if (!readbackBusy && now - lastReadback > 280) {
        readbackBusy = true;
        lastReadback = now;
        const targetSystem = system;
        renderer
          .getArrayBufferAsync(targetSystem.indirectAttr)
          .then((buf) => {
            if (disposed || targetSystem !== system) return;
            const visibleCount = new Uint32Array(buf)[1] ?? 0;
            const ratio = Math.max(0, (1 - visibleCount / targetSystem.totalCount) * 100);
            visibleEl.textContent = visibleCount.toLocaleString('en-US');
            ratioEl.textContent = `${ratio.toFixed(1)}%`;
          })
          .catch(() => {
            // 忽略非 WebGPU 回退或竞态读取错误
          })
          .finally(() => {
            readbackBusy = false;
          });
      }
    }

    const activeCamera = params.viewMode === 'overview' ? overviewCamera : cullCamera;
    renderer.render(scene, activeCamera);

    frames++;
    if (now - lastMetric >= 400) {
      fpsEl.textContent = ((frames * 1000) / (now - lastMetric)).toFixed(0);
      frames = 0;
      lastMetric = now;
    }
  });

  return {
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      gui.destroy();
      overviewControls.dispose();
      terrainGrid.dispose();
      frustumHelper.dispose();
      if (system) {
        scene.remove(system.mesh);
        system.dispose();
        system = null;
      }
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
