import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import GUI from 'lil-gui';
import { createBoidsSystem, type BoidsSystemHandle } from '../boids/createBoidsSystem';
import { DEFAULT_BOIDS_PARAMS, type BoidsParams } from '../boids/types';
import type { PageInstance } from '../router/createRouter';

export async function mountBoidsPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="boids-canvas-host"></div>
    <aside class="hud" aria-label="Boids 群集状态面板">
      <div class="hud-header">
        <span class="badge" id="boids-backend-badge">INIT</span>
        <h1>GPU Spatial Hash · Boids 3D</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">Boids</span><strong id="boids-count">-</strong></div>
        <div><span class="label">Hash Cells</span><strong id="boids-cells">5,600</strong></div>
        <div><span class="label">FPS</span><strong id="boids-fps">-</strong></div>
      </div>
      <p class="hud-hint">WebGPU 原子操作 O(N) 3D 空间哈希邻域搜索 · 移动鼠标触发 3D 捕食者惊散或食饵聚集</p>
    </aside>
  `;

  const container = root.querySelector<HTMLElement>('#boids-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#boids-backend-badge')!;
  const countEl = root.querySelector<HTMLElement>('#boids-count')!;
  const cellsEl = root.querySelector<HTMLElement>('#boids-cells')!;
  const fpsEl = root.querySelector<HTMLElement>('#boids-fps')!;

  const params: BoidsParams = { ...DEFAULT_BOIDS_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040712');

  const camera = new THREE.PerspectiveCamera(
    52,
    window.innerWidth / window.innerHeight,
    0.1,
    180,
  );
  camera.position.set(0, 7.5, 22);

  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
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
  scene.environmentIntensity = 0.42;
  envRoom.dispose();

  const keyLight = new THREE.DirectionalLight('#bae6fd', 1.15);
  keyLight.position.set(12, 18, 10);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#818cf8', 0.9);
  rimLight.position.set(-14, -8, -12);
  scene.add(rimLight);

  // 柔和的空间边界线框，便于观察 3D 群集立体空间感
  const boundsWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(27, 18.4, 27)),
    new THREE.LineBasicMaterial({ color: '#1e3a5f', transparent: true, opacity: 0.22 }),
  );
  scene.add(boundsWire);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 7;
  controls.maxDistance = 46;
  controls.autoRotate = params.autoRotate;
  controls.autoRotateSpeed = 0.35;

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.22, 0.38, 0.78);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  let boids: BoidsSystemHandle | null = null;

  const rebuildBoids = async () => {
    if (disposed) return;
    if (boids) {
      scene.remove(boids.mesh);
      boids.dispose();
      boids = null;
    }

    const next = createBoidsSystem(params);
    scene.add(next.mesh);
    await renderer.computeAsync(next.computeInit);
    if (disposed) {
      scene.remove(next.mesh);
      next.dispose();
      return;
    }
    boids = next;
    countEl.textContent = next.count.toLocaleString('en-US');
    cellsEl.textContent = next.totalCells.toLocaleString('en-US');
  };

  await rebuildBoids();

  // 3D 鼠标射线交互（投射到过原点且面向相机的平面）
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const interactionPlane = new THREE.Plane();
  const planeNormal = new THREE.Vector3();
  const hitPoint = new THREE.Vector3();
  let pointerInside = false;

  const onPointerMove = (e: PointerEvent) => {
    pointerInside = true;
    pointerNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    camera.getWorldDirection(planeNormal);
    interactionPlane.setFromNormalAndCoplanarPoint(planeNormal, new THREE.Vector3(0, 0, 0));
    raycaster.setFromCamera(pointerNdc, camera);
    if (raycaster.ray.intersectPlane(interactionPlane, hitPoint)) {
      boids?.setPointer(hitPoint, pointerInside);
    }
  };

  const onPointerLeave = () => {
    pointerInside = false;
    boids?.setPointer(hitPoint, false);
  };

  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerleave', onPointerLeave);

  // lil-gui 控制面板
  const gui = new GUI({ title: 'Boids Spatial Hash Controls', width: 286 });
  const sync = () => boids?.syncUniforms(params);

  const scaleFolder = gui.addFolder('群集规模 (Flock)');
  scaleFolder
    .add(params, 'count', {
      '4,000': 4_000,
      '8,000': 8_000,
      '12,000': 12_000,
      '20,000': 20_000,
      '32,000': 32_000,
    })
    .name('个体数量')
    .onChange(() => {
      void rebuildBoids();
    });
  scaleFolder.add(params, 'boidScale', 0.1, 0.35, 0.01).name('个体尺寸').onChange(sync);
  scaleFolder
    .add(
      {
        reset: () => {
          if (boids) void renderer.computeAsync(boids.computeInit);
        },
      },
      'reset',
    )
    .name('重置群集 (GPU Init)');

  const ruleFolder = gui.addFolder('Reynolds 三大法则');
  ruleFolder.add(params, 'perceptionRadius', 0.6, 2.8, 0.05).name('感知半径').onChange(sync);
  ruleFolder.add(params, 'separationRadius', 0.25, 1.4, 0.03).name('排斥半径').onChange(sync);
  ruleFolder.add(params, 'separationWeight', 0.2, 5.0, 0.05).name('分离权重 (Sep)').onChange(sync);
  ruleFolder.add(params, 'alignmentWeight', 0.0, 4.0, 0.05).name('对齐权重 (Ali)').onChange(sync);
  ruleFolder.add(params, 'cohesionWeight', 0.0, 4.0, 0.05).name('凝聚权重 (Coh)').onChange(sync);
  ruleFolder.add(params, 'maxSpeed', 3.0, 12.0, 0.2).name('最大速度').onChange(sync);

  const interactFolder = gui.addFolder('3D 捕食者/食饵交互');
  interactFolder
    .add(params, 'pointerBehavior', {
      '捕食者惊散 (Predator)': 'predator',
      '食饵吸引 (Food)': 'food',
      '关闭 (Off)': 'off',
    })
    .name('鼠标行为')
    .onChange(sync);
  interactFolder.add(params, 'pointerRadius', 1.5, 9.0, 0.2).name('影响半径').onChange(sync);
  interactFolder.add(params, 'pointerStrength', 5.0, 50.0, 1.0).name('作用力度').onChange(sync);
  interactFolder.add(controls, 'autoRotate').name('相机自动环绕');

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  let frames = 0;
  let lastMetric = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;
    controls.update();

    if (boids) {
      // 3-Pass GPU Spatial Hashing Pipeline
      renderer.compute(boids.computeClearGrid);
      renderer.compute(boids.computeBuildGrid);
      renderer.compute(boids.computeUpdate);
    }

    renderPipeline.render();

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
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      gui.destroy();
      controls.dispose();
      renderPipeline.dispose();
      boundsWire.geometry.dispose();
      (boundsWire.material as THREE.Material).dispose();
      if (boids) {
        scene.remove(boids.mesh);
        boids.dispose();
        boids = null;
      }
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
