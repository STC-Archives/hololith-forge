import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js';
import {
  MATERIAL_PRESET_LIST,
  createMaterialStudioBundle,
  type MaterialPresetId,
} from '../materials/presets';
import { defineDemo } from '../ui/demoPage';

type LayoutMode = 'gallery' | 'hero';
type GeometryKind = 'sphere' | 'torusKnot' | 'teapot' | 'roundedBox';

export const mountMaterialsPage = defineDemo({
  title: '材质工坊', subtitle: 'PBR STUDIO', settings: '材质调节',
  hint: '点击模型精览 · 拖动环视', exposure: 1.12,
}, (ui, renderer) => {
  const defaults = {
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

  const params = { ...defaults };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050814');

  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  camera.position.set(0, 2.8, 9.4);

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

  const bundle = createMaterialStudioBundle(ui.time);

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
  ui.orbit(controls);

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.26, 0.42, 0.72);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  const info = document.createElement('div');
  info.className = 'material-note';
  info.innerHTML = '<strong></strong><p></p><code></code>';
  const choice: { preset: 'gallery' | MaterialPresetId } = { preset: 'gallery' };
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
    const all = galleryGroup.visible;
    choice.preset = all ? 'gallery' : params.activePreset;
    const meta = MATERIAL_PRESET_LIST.find(preset => preset.id === params.activePreset)!;
    ui.hint.textContent = all ? '点击模型精览 · 拖动环视' : '拖动环视 · 滚轮缩放';
    ui.metric.textContent = all ? '6 组材质' : meta.shortLabel;
    ui.caption.textContent = 'TSL 程序化 · 零贴图';
    info.querySelector('strong')!.textContent = all ? '材质对比' : meta.name;
    info.querySelector('p')!.textContent = all ? '点选模型查看材质细节和着色参数。' : meta.summary;
    info.querySelector('code')!.textContent = all ? 'RoomEnvironment IBL · TSL PBR' : meta.formula;
  };

  const swatches = ui.panel.bind(choice, () => {
    if (choice.preset === 'gallery') params.layout = 'gallery';
    else {
      params.activePreset = choice.preset;
      params.layout = 'hero';
    }
    syncScene();
  });
  const names = ['钛金', '极光', '翠玉', '熔岩', '碳纤', '棱镜'];
  swatches.presets('preset', '材质切换', [
    ['gallery', '全部', 'index'],
    ...MATERIAL_PRESET_LIST.map((meta, i) => [meta.id, names[i]] as const),
  ]);
  const fields = ui.panel.bind(params, syncScene);
  fields.select('layout', '展示模式', [['gallery', '六组对比'], ['hero', '单模型精览']]);
  fields.select('geometry', '模型', [
    ['sphere', '标准材质球'], ['torusKnot', '扭结环面'], ['teapot', '犹他茶壶'], ['roundedBox', '圆角方体'],
  ]);
  fields.range('patternScale', '纹理频率', 0.4, 2.5, 0.05);
  fields.range('roughnessBias', '粗糙度偏移', -0.25, 0.45, 0.01);
  fields.range('emissiveGain', '自发光增益', 0, 2.2, 0.05);
  fields.range('animSpeed', '动画速度', 0, 2.5, 0.05, '×');
  fields.range('exposure', '曝光', 0.6, 1.8, 0.02);
  fields.toggle('autoRotateLight', '主光环绕');
  fields.toggle('spinMeshes', '模型自转');
  ui.panel.body.append(info);
  syncScene();

  // Frame all six samples in the area beside (or below) the open settings.
  // A shifted projection leaves the camera orbit and the user's zoom intact.
  const panel = ui.view.querySelector<HTMLElement>('#lab-settings')!;
  const fitGallery = () => {
    const { width, height } = renderer.domElement.getBoundingClientRect();
    if (!width || !height) return;
    const rect = panel.getBoundingClientRect();
    const below = !panel.hidden && height > width && rect.left < width * 0.46 && rect.bottom < height * 0.6;
    const top = below ? rect.bottom + 8 : rect.top;
    const bottom = panel.hidden ? 0 : height - ui.metric.getBoundingClientRect().top + 8;
    const areaWidth = panel.hidden || below ? width : rect.left - 10;
    const areaHeight = Math.max(1, height - top - bottom);
    const narrow = areaWidth / areaHeight < 1.07;
    galleryMeshes.forEach(({ mesh }, i) => {
      if (narrow) mesh.position.set(i % 2 * 2.35 - 1.175, (1 - Math.floor(i / 2)) * 2.2, 0);
      else mesh.position.set(...positions[i]);
    });
    const fit = Math.max((narrow ? 2.6 : 4.75) / areaWidth, (narrow ? 3.6 : 2.6) / areaHeight);
    camera.fov = Math.max(42, THREE.MathUtils.radToDeg(2 * Math.atan(fit * height / 8.4)));
    if (panel.hidden) camera.clearViewOffset();
    else camera.setViewOffset(width, height, (width - areaWidth) / 2, (bottom - top) / 2, width, height);
    ui.invalidate();
  };
  const observer = new ResizeObserver(fitGallery);
  observer.observe(panel);

  // Hit-test before the next frame can recenter the gallery after a panel dismissal.
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let pick: { id: MaterialPresetId; pointer: number; x: number; y: number } | undefined;
  const onPointerDown = (e: PointerEvent) => {
    pick = undefined;
    if (params.layout !== 'gallery' || e.button !== 0 || !e.isPrimary) return;
    pointerNdc.set(e.clientX / window.innerWidth * 2 - 1, 1 - e.clientY / window.innerHeight * 2);
    raycaster.setFromCamera(pointerNdc, camera);
    const [hit] = raycaster.intersectObjects(galleryGroup.children, false);
    const sample = galleryMeshes.find(g => g.mesh === hit?.object);
    if (sample) pick = { id: sample.presetId, pointer: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    if (pick?.pointer !== e.pointerId || Math.hypot(e.clientX - pick.x, e.clientY - pick.y) > 6) return;
    params.activePreset = pick.id;
    pick = undefined;
    params.layout = 'hero';
    syncScene();
    ui.panel.refresh();
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown, { signal: ui.signal });
  renderer.domElement.addEventListener('pointerup', onPointerUp, { signal: ui.signal });

  let lightAngle = 0, rotation = 0;
  return {
    defaults() {
      Object.assign(params, defaults, { layout: params.layout, activePreset: params.activePreset });
      syncScene();
    },
    resize: fitGallery,
    animate: () => params.autoRotateLight || params.spinMeshes || params.animSpeed > 0,
    render(dt) {
      if (params.autoRotateLight) {
        lightAngle += dt * 0.55;
        keyLight.position.set(Math.cos(lightAngle) * 9, 7.5, Math.sin(lightAngle) * 9);
      }
      if (params.spinMeshes) {
        rotation += dt;
        heroMesh.rotation.y = rotation * 0.35;
        galleryMeshes.forEach(({ mesh }, idx) => { mesh.rotation.y = rotation * 0.32 + idx * 0.5; });
      }
      renderPipeline.render();
    },
    dispose() {
      observer.disconnect();
      renderPipeline.dispose();
      floorGrid.dispose();
      Object.values(geometries).forEach((g) => g.dispose());
      bundle.dispose();
      envRT.dispose();
      pmrem.dispose();
    },
  };
});
