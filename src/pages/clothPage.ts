import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import GUI from 'lil-gui';
import { createClothSystem } from '../cloth/createClothSystem';
import { DEFAULT_CLOTH_PARAMS, type ClothParams } from '../cloth/types';
import type { PageInstance } from '../router/createRouter';

export async function mountClothPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="cloth-canvas-host"></div>
    <aside class="hud" aria-label="GPU 布料状态面板">
      <div class="hud-header">
        <span class="badge" id="cloth-backend-badge">INIT</span>
        <h1>WebGPU Compute · PBD Cloth</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">Vertices</span><strong id="cloth-verts">1,296</strong></div>
        <div><span class="label">Solver</span><strong>36 iters</strong></div>
        <div><span class="label">FPS</span><strong id="cloth-fps">-</strong></div>
      </div>
      <p class="hud-hint">GPU Ping-Pong PBD 约束 + 实时法线重建 · 关闭球体自动运动后可移动鼠标直接推碰布料</p>
    </aside>
  `;

  const container = root.querySelector<HTMLElement>('#cloth-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#cloth-backend-badge')!;
  const vertsEl = root.querySelector<HTMLElement>('#cloth-verts')!;
  const fpsEl = root.querySelector<HTMLElement>('#cloth-fps')!;

  const params: ClothParams = { ...DEFAULT_CLOTH_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050814');

  const camera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / window.innerHeight,
    0.1,
    120,
  );
  camera.position.set(5.8, 1.4, 11.4);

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
  scene.environmentIntensity = 0.85;
  envRoom.dispose();

  const keyLight = new THREE.DirectionalLight('#fff7ed', 2.0);
  keyLight.position.set(7, 10, 8);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#38bdf8', 1.3);
  rimLight.position.set(-8, 4, -7);
  scene.add(rimLight);

  // 展台地面网格
  const floorGrid = new THREE.GridHelper(16, 24, '#1e3a5f', '#0d192e');
  floorGrid.position.y = -3.2;
  scene.add(floorGrid);

  // 3D 金属碰撞球体
  const sphereGeo = new THREE.SphereGeometry(1, 48, 32);
  const sphereMat = new THREE.MeshPhysicalNodeMaterial({
    color: new THREE.Color('#1e293b'),
    metalness: 0.88,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const colliderSphere = new THREE.Mesh(sphereGeo, sphereMat);
  colliderSphere.scale.setScalar(params.sphereRadius);
  scene.add(colliderSphere);

  // GPU 布料系统
  const cloth = createClothSystem(params);
  scene.add(cloth.mesh);
  vertsEl.textContent = cloth.vertexCount.toLocaleString('en-US');

  await renderer.computeAsync(cloth.computeInit);
  if (disposed) {
    cloth.dispose();
    renderer.dispose();
    return { dispose: () => {} };
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 4.2;
  controls.maxDistance = 22;
  controls.target.set(0, -0.2, 0);

  // 鼠标控制球体碰撞位置（关闭自动穿梭时）
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const targetSpherePos = new THREE.Vector3(0, -0.2, 0.5);
  const smoothSpherePos = new THREE.Vector3(0, -0.2, 0.5);

  const onPointerMove = (e: PointerEvent) => {
    if (params.sphereAutoOrbit || !params.sphereEnabled) return;
    pointerNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(dragPlane, hit)) {
      targetSpherePos.set(
        THREE.MathUtils.clamp(hit.x, -3.5, 3.5),
        THREE.MathUtils.clamp(hit.y, -2.0, 2.5),
        0.35,
      );
    }
  };
  renderer.domElement.addEventListener('pointermove', onPointerMove);

  const gui = new GUI({ title: 'WebGPU PBD Cloth', width: 286 });
  const sync = () => {
    cloth.syncUniforms(params);
    colliderSphere.visible = params.sphereEnabled;
    colliderSphere.scale.setScalar(params.sphereRadius);
  };

  const setupFolder = gui.addFolder('悬挂与重置 (Setup)');
  setupFolder
    .add(params, 'pinMode', {
      '顶部双角悬挂 (Corners)': 'corners',
      '顶部全边旗帜 (Top Edge)': 'topEdge',
      '四角吊床 (Four Corners)': 'fourCorners',
      '自由披覆球体 (Free Drop)': 'free',
    })
    .name('固定方式')
    .onChange(() => {
      sync();
      void renderer.computeAsync(cloth.computeInit);
    });
  setupFolder
    .add(
      {
        reset: () => {
          void renderer.computeAsync(cloth.computeInit);
        },
      },
      'reset',
    )
    .name('重置布料 (GPU Init)');

  const physFolder = gui.addFolder('织物动力学与风场 (Physics)');
  physFolder.add(params, 'gravity', 0.0, 22.0, 0.2).name('重力加速度').onChange(sync);
  physFolder.add(params, 'windStrength', 0.0, 18.0, 0.2).name('风力强度').onChange(sync);
  physFolder.add(params, 'windTurbulence', 0.0, 2.0, 0.05).name('阵风湍流').onChange(sync);
  physFolder.add(params, 'stiffness', 0.25, 0.98, 0.01).name('约束刚度').onChange(sync);

  const colliderFolder = gui.addFolder('3D 碰撞球体 (Collider)');
  colliderFolder.add(params, 'sphereEnabled').name('启用碰撞球').onChange(sync);
  colliderFolder.add(params, 'sphereAutoOrbit').name('球体自动穿梭');
  colliderFolder.add(params, 'sphereRadius', 0.6, 2.2, 0.05).name('球体半径').onChange(sync);

  const styleFolder = gui.addFolder('织物材质 (Material)');
  styleFolder.addColor(params, 'colorPrimary').name('主渐变色').onChange(sync);
  styleFolder.addColor(params, 'colorSecondary').name('副渐变色').onChange(sync);
  styleFolder.add(params, 'wireframe').name('线框拓扑视图').onChange(sync);

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();
  const startTime = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;
    controls.update();

    const t = (performance.now() - startTime) / 1000;
    if (params.sphereAutoOrbit) {
      if (params.pinMode === 'free' || params.pinMode === 'fourCorners') {
        targetSpherePos.set(Math.sin(t * 0.7) * 0.65, -0.35 + Math.cos(t * 1.1) * 0.35, Math.cos(t * 0.6) * 0.65);
      } else {
        targetSpherePos.set(Math.sin(t * 0.85) * 1.65, -0.25 + Math.cos(t * 1.2) * 0.65, Math.sin(t * 1.35) * 1.55);
      }
    }
    smoothSpherePos.lerp(targetSpherePos, 0.12);
    colliderSphere.position.copy(smoothSpherePos);
    cloth.setSpherePosition(smoothSpherePos);

    // Verlet 积分 + 18 轮 Ping-Pong (36 次 Jacobi 迭代，彻底消除弹性拉伸) + GPU 实时平滑法线重建
    renderer.compute(cloth.computeVerlet);
    for (let i = 0; i < 18; i++) {
      renderer.compute(cloth.computeSolveAtoB);
      renderer.compute(cloth.computeSolveBtoA);
    }
    renderer.compute(cloth.computeNormals);

    renderer.render(scene, camera);

    frames++;
    const now = performance.now();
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
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      gui.destroy();
      controls.dispose();
      floorGrid.dispose();
      sphereGeo.dispose();
      sphereMat.dispose();
      cloth.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
