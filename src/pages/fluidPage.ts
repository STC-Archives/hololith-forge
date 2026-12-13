import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import {
  TANK_HALF_X,
  TANK_HALF_Y,
  TANK_HALF_Z,
  createFluidSystem,
  type FluidSystemHandle,
} from '../fluid/createFluidSystem';
import { DEFAULT_FLUID_PARAMS, type FluidParams } from '../fluid/types';
import type { PageInstance } from '../router/createRouter';

export async function mountFluidPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="fluid-canvas-host"></div>
    <aside class="hud" aria-label="SPH 粒子流体状态面板">
      <div class="hud-header">
        <span class="badge" id="fluid-backend-badge">INIT</span>
        <h1>WebGPU Compute · 3D SPH Fluid</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">Droplets</span><strong id="fluid-count">-</strong></div>
        <div><span class="label">Substeps</span><strong>2 / frame</strong></div>
        <div><span class="label">FPS</span><strong id="fluid-fps">-</strong></div>
      </div>
      <p class="hud-hint">Clavet 双密度 3D SPH 不可压缩粒子流体 + 空间哈希 · 移动鼠标在槽内搅拌流体</p>
    </aside>
  `;

  const container = root.querySelector<HTMLElement>('#fluid-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#fluid-backend-badge')!;
  const countEl = root.querySelector<HTMLElement>('#fluid-count')!;
  const fpsEl = root.querySelector<HTMLElement>('#fluid-fps')!;

  const params: FluidParams = { ...DEFAULT_FLUID_PARAMS };
  let disposed = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040814');

  const camera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / window.innerHeight,
    0.1,
    120,
  );
  camera.position.set(0.8, 3.6, 12.6);

  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    renderer.dispose();
    return { dispose: () => {} };
  }

  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  badgeEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL Fallback';
  badgeEl.classList.toggle('fallback', !isWebGPU);

  // 透明玻璃水槽边界框 + 左侧造浪挡板指示面
  const tankEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(
      new THREE.BoxGeometry(TANK_HALF_X * 2, TANK_HALF_Y * 2, TANK_HALF_Z * 2),
    ),
    new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.32 }),
  );
  scene.add(tankEdges);

  const floorGrid = new THREE.GridHelper(12, 16, '#1e3a5f', '#0f1f38');
  floorGrid.position.y = -TANK_HALF_Y - 0.04;
  scene.add(floorGrid);

  const wavePlateGeo = new THREE.PlaneGeometry(TANK_HALF_Z * 2, TANK_HALF_Y * 2);
  const wavePlateMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.09,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wavePlate = new THREE.Mesh(wavePlateGeo, wavePlateMat);
  wavePlate.rotation.y = Math.PI * 0.5;
  wavePlate.position.x = -TANK_HALF_X;
  scene.add(wavePlate);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 6.5;
  controls.maxDistance = 28;
  controls.target.set(0, -0.3, 0);

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.24, 0.35, 0.62);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  let fluid: FluidSystemHandle | null = null;

  const rebuildFluid = async () => {
    if (disposed) return;
    if (fluid) {
      scene.remove(fluid.sprite);
      fluid.dispose();
      fluid = null;
    }

    const next = createFluidSystem(params);
    scene.add(next.sprite);
    await renderer.computeAsync(next.computeInit);
    if (disposed) {
      scene.remove(next.sprite);
      next.dispose();
      return;
    }
    fluid = next;
    countEl.textContent = next.count.toLocaleString('en-US');
  };

  await rebuildFluid();

  // 3D 指针搅拌交互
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
    interactionPlane.setFromNormalAndCoplanarPoint(planeNormal, new THREE.Vector3(0, -0.3, 0));
    raycaster.setFromCamera(pointerNdc, camera);
    if (raycaster.ray.intersectPlane(interactionPlane, hitPoint)) {
      fluid?.setPointer(hitPoint, pointerInside);
    }
  };

  const onPointerLeave = () => {
    pointerInside = false;
    fluid?.setPointer(hitPoint, false);
  };

  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerleave', onPointerLeave);

  // lil-gui 控制面板
  const gui = new GUI({ title: 'WebGPU 3D SPH Fluid', width: 286 });
  const sync = () => fluid?.syncUniforms(params);

  const simFolder = gui.addFolder('流体规模与溃坝 (Simulation)');
  simFolder
    .add(params, 'count', {
      '6,000': 6_000,
      '12,000': 12_000,
      '18,000': 18_000,
      '24,000': 24_000,
    })
    .name('液滴粒子数')
    .onChange(() => {
      void rebuildFluid();
    });
  simFolder
    .add(
      {
        damBreak: () => {
          if (fluid) void renderer.computeAsync(fluid.computeInit);
        },
      },
      'damBreak',
    )
    .name('溃坝重置 (Dam Break)');
  simFolder.add(params, 'waveMaker').name('启用造浪动壁').onChange(sync);
  simFolder.add(params, 'waveSpeed', 0.5, 4.0, 0.1).name('造浪频率').onChange(sync);
  simFolder.add(params, 'waveAmplitude', 0.2, 2.2, 0.05).name('造浪行程').onChange(sync);

  const physFolder = gui.addFolder('SPH 物理参数 (Physics)');
  physFolder.add(params, 'gravity', 0.0, 26.0, 0.5).name('重力加速度').onChange(sync);
  physFolder.add(params, 'targetDensity', 4.0, 24.0, 0.5).name('目标密度 ρ₀').onChange(sync);
  physFolder.add(params, 'pressureStiffness', 6.0, 50.0, 1.0).name('压力刚度').onChange(sync);
  physFolder.add(params, 'nearPressure', 8.0, 70.0, 1.0).name('近距不可压缩').onChange(sync);
  physFolder.add(params, 'viscosity', 0.0, 1.5, 0.02).name('流体黏度').onChange(sync);
  physFolder.add(params, 'dropletSize', 0.16, 0.44, 0.01).name('水滴尺寸').onChange(sync);

  const interactFolder = gui.addFolder('指针搅拌 (Interaction)');
  interactFolder
    .add(params, 'pointerMode', {
      '涡流搅拌 (Vortex)': 'vortex',
      '推开水体 (Push)': 'push',
      '吸引汇聚 (Pull)': 'pull',
      '关闭 (Off)': 'off',
    })
    .name('鼠标作用')
    .onChange(sync);
  interactFolder.add(params, 'pointerRadius', 0.8, 4.5, 0.1).name('影响半径').onChange(sync);
  interactFolder.add(params, 'pointerStrength', 10.0, 70.0, 1.0).name('搅拌力度').onChange(sync);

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

    const elapsedSec = (performance.now() - startTime) / 1000;
    if (fluid) {
      wavePlate.visible = params.waveMaker;
      wavePlate.position.x = fluid.getWaveWallX(elapsedSec, params);

      // 每帧执行 2 次 SPH 子步迭代，大幅提升流体不可压缩性与稳定性
      for (let step = 0; step < 2; step++) {
        renderer.compute(fluid.computeClearGrid);
        renderer.compute(fluid.computeBuildGrid);
        renderer.compute(fluid.computeDensity);
        renderer.compute(fluid.computeIntegrate);
      }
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
      tankEdges.geometry.dispose();
      (tankEdges.material as THREE.Material).dispose();
      floorGrid.dispose();
      wavePlateGeo.dispose();
      wavePlateMat.dispose();
      if (fluid) {
        scene.remove(fluid.sprite);
        fluid.dispose();
        fluid = null;
      }
      renderer.dispose();
    },
  };
}
