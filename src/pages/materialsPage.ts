import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js';
import GUI from 'lil-gui';
import {
  MATERIAL_PRESET_LIST,
  createMaterialStudioBundle,
  type MaterialPresetId,
} from '../materials/presets';
import type { PageInstance } from '../router/createRouter';

type LayoutMode = 'gallery' | 'hero';
type GeometryKind = 'sphere' | 'torusKnot' | 'teapot' | 'roundedBox';

export async function mountMaterialsPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="materials-canvas-host"></div>
    <aside class="hud hud-rubik" aria-label="TSL 材质工坊面板">
      <div class="hud-header">
        <span class="badge" id="mat-backend-badge">INIT</span>
        <h1>TSL Procedural PBR Studio</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">材质数</span><strong>6 组 TSL</strong></div>
        <div><span class="label">贴图数</span><strong>0 外部图</strong></div>
        <div><span class="label">FPS</span><strong id="mat-fps">-</strong></div>
      </div>
      <div class="mat-active-info" id="mat-active-info">
        <strong id="mat-active-name">6 球材质对比矩阵</strong>
        <p id="mat-active-desc">点击任意材质球或在底部快速切换，可切入单模型精览（支持犹他茶壶 / 扭结环面）。</p>
        <code id="mat-active-formula">RoomEnvironment IBL + TSL MeshPhysicalNodeMaterial</code>
      </div>
    </aside>

    <section class="rubik-dock mat-dock" aria-label="材质快捷切换栏">
      <div class="dock-row" id="mat-pill-bar"></div>
    </section>
  `;

  const container = root.querySelector<HTMLElement>('#materials-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#mat-backend-badge')!;
  const fpsEl = root.querySelector<HTMLElement>('#mat-fps')!;
  const activeNameEl = root.querySelector<HTMLElement>('#mat-active-name')!;
  const activeDescEl = root.querySelector<HTMLElement>('#mat-active-desc')!;
  const activeFormulaEl = root.querySelector<HTMLElement>('#mat-active-formula')!;
  const pillBar = root.querySelector<HTMLElement>('#mat-pill-bar')!;

  let disposed = false;

  const params = {
    layout: 'gallery' as LayoutMode,
    activePreset: 'iridescent-pearl' as MaterialPresetId,
    geometry: 'sphere' as GeometryKind,
    patternScale: 1.0,
    roughnessBias: 0.0,
    emissiveGain: 1.0,
    animSpeed: 1.0,
    exposure: 1.12,
    autoRotateLight: true,
    spinMeshes: true,
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050814');

  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  camera.position.set(0, 2.8, 9.4);

  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = params.exposure;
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
  scene.environmentIntensity = 0.95;
  envRoom.dispose();

  const keyLight = new THREE.DirectionalLight('#fff7ed', 2.2);
  keyLight.position.set(6, 9, 7);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#38bdf8', 1.4);
  rimLight.position.set(-7, 4, -6);
  scene.add(rimLight);

  const warmBounce = new THREE.PointLight('#f59e0b', 1.2, 24);
  warmBounce.position.set(4, -2, -5);
  scene.add(warmBounce);

  const floorGrid = new THREE.GridHelper(22, 32, '#1e3a5f', '#0d192e');
  floorGrid.position.y = -2.25;
  scene.add(floorGrid);

  const bundle = createMaterialStudioBundle();

  // 4 种经典图形学测试几何体
  const geometries: Record<GeometryKind, THREE.BufferGeometry> = {
    sphere: new THREE.SphereGeometry(1.05, 64, 48),
    torusKnot: new THREE.TorusKnotGeometry(0.76, 0.28, 180, 32),
    teapot: new TeapotGeometry(0.84, 14, true, true, true, false, true),
    roundedBox: new RoundedBoxGeometry(1.62, 1.62, 1.62, 6, 0.24),
  };

  // --- 6 球对比矩阵组 ---
  const galleryGroup = new THREE.Group();
  const galleryMeshes: Array<{ mesh: THREE.Mesh; presetId: MaterialPresetId }> = [];
  const positions: Array<[number, number, number]> = [
    [-3.1, 1.15, 0],
    [0, 1.15, 0],
    [3.1, 1.15, 0],
    [-3.1, -1.15, 0],
    [0, -1.15, 0],
    [3.1, -1.15, 0],
  ];

  MATERIAL_PRESET_LIST.forEach((meta, i) => {
    const mesh = new THREE.Mesh(geometries.sphere, bundle.materials[meta.id]);
    mesh.position.set(...positions[i]);
    mesh.scale.setScalar(0.88);
    galleryGroup.add(mesh);
    galleryMeshes.push({ mesh, presetId: meta.id });
  });
  scene.add(galleryGroup);

  // --- 单球精览 Hero 组 ---
  const heroGroup = new THREE.Group();
  const heroMesh = new THREE.Mesh(geometries.sphere, bundle.materials[params.activePreset]);
  heroMesh.scale.setScalar(1.38);
  heroMesh.position.y = 0.05;
  heroGroup.add(heroMesh);
  heroGroup.visible = false;
  scene.add(heroGroup);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 3.2;
  controls.maxDistance = 18;
  controls.target.set(0, 0, 0);

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.26, 0.42, 0.72);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  const updateInfoAndButtons = () => {
    const meta = MATERIAL_PRESET_LIST.find((m) => m.id === params.activePreset) ?? MATERIAL_PRESET_LIST[0];
    if (params.layout === 'gallery') {
      activeNameEl.textContent = `6 球对比矩阵 · 当前高亮：${meta.name}`;
    } else {
      activeNameEl.textContent = `${meta.name} (${meta.english})`;
    }
    activeDescEl.textContent = meta.summary;
    activeFormulaEl.textContent = meta.formula;

    pillBar.querySelectorAll<HTMLButtonElement>('button[data-preset]').forEach((btn) => {
      const isSelected = btn.dataset.preset === params.activePreset && params.layout === 'hero';
      btn.classList.toggle('primary', isSelected);
    });
    const galleryBtn = pillBar.querySelector<HTMLButtonElement>('button[data-layout="gallery"]');
    if (galleryBtn) {
      galleryBtn.classList.toggle('primary', params.layout === 'gallery');
    }
  };

  const syncScene = () => {
    bundle.uniforms.uScale.value = params.patternScale;
    bundle.uniforms.uRoughnessBias.value = params.roughnessBias;
    bundle.uniforms.uEmissiveGain.value = params.emissiveGain;
    bundle.uniforms.uAnimSpeed.value = params.animSpeed;
    renderer.toneMappingExposure = params.exposure;

    const geo = geometries[params.geometry];
    heroMesh.geometry = geo;
    heroMesh.material = bundle.materials[params.activePreset];
    galleryMeshes.forEach(({ mesh }) => {
      mesh.geometry = geo;
    });

    galleryGroup.visible = params.layout === 'gallery';
    heroGroup.visible = params.layout === 'hero';
    updateInfoAndButtons();
  };

  // 构建底部快捷材质切换条
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'dock-btn primary';
  allBtn.dataset.layout = 'gallery';
  allBtn.textContent = '6 球对比';
  allBtn.addEventListener('click', () => {
    params.layout = 'gallery';
    syncScene();
  });
  pillBar.appendChild(allBtn);

  MATERIAL_PRESET_LIST.forEach((meta) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dock-btn';
    btn.dataset.preset = meta.id;
    btn.textContent = meta.shortLabel;
    btn.addEventListener('click', () => {
      params.activePreset = meta.id;
      params.layout = 'hero';
      syncScene();
    });
    pillBar.appendChild(btn);
  });

  syncScene();

  // 点击 6 球矩阵中任意一个球直接进入单球精览
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downX = 0;
  let downY = 0;

  const onPointerDown = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (params.layout !== 'gallery') return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
    pointerNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(
      galleryMeshes.map((g) => g.mesh),
      false,
    );
    if (hits.length > 0) {
      const hitObj = hits[0].object;
      const found = galleryMeshes.find((g) => g.mesh === hitObj);
      if (found) {
        params.activePreset = found.presetId;
        params.layout = 'hero';
        syncScene();
      }
    }
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  // lil-gui 控制面板
  const gui = new GUI({ title: 'TSL PBR Material Studio', width: 286 });
  gui
    .add(params, 'layout', {
      '6 球对比矩阵 (Gallery)': 'gallery',
      '单模型精览 (Hero)': 'hero',
    })
    .name('展示模式')
    .listen()
    .onChange(syncScene);
  gui
    .add(params, 'geometry', {
      '标准材质球 (Sphere)': 'sphere',
      '扭结环面 (Torus Knot)': 'torusKnot',
      '犹他茶壶 (Utah Teapot)': 'teapot',
      '圆角方体 (Rounded Box)': 'roundedBox',
    })
    .name('测试几何体')
    .onChange(syncScene);

  const shaderFolder = gui.addFolder('TSL 程序化参数 (Shader)');
  shaderFolder.add(params, 'patternScale', 0.4, 2.5, 0.05).name('纹理缩放频率').onChange(syncScene);
  shaderFolder.add(params, 'roughnessBias', -0.25, 0.45, 0.01).name('粗糙度偏移').onChange(syncScene);
  shaderFolder.add(params, 'emissiveGain', 0.0, 2.2, 0.05).name('自发光增益').onChange(syncScene);
  shaderFolder.add(params, 'animSpeed', 0.0, 2.5, 0.05).name('动态速度').onChange(syncScene);

  const lightFolder = gui.addFolder('棚拍光照 (Studio Lighting)');
  lightFolder.add(params, 'exposure', 0.6, 1.8, 0.02).name('色调映射曝光').onChange(syncScene);
  lightFolder.add(params, 'autoRotateLight').name('主光环绕旋转');
  lightFolder.add(params, 'spinMeshes').name('模型缓慢自转');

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
    if (params.autoRotateLight) {
      keyLight.position.set(Math.cos(t * 0.55) * 9, 7.5, Math.sin(t * 0.55) * 9);
    }
    if (params.spinMeshes) {
      heroMesh.rotation.y = t * 0.35;
      galleryMeshes.forEach(({ mesh }, idx) => {
        mesh.rotation.y = t * 0.32 + idx * 0.5;
      });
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
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      gui.destroy();
      controls.dispose();
      renderPipeline.dispose();
      floorGrid.dispose();
      Object.values(geometries).forEach((g) => g.dispose());
      bundle.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
