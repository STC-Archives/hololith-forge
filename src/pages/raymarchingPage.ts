import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  DEFAULT_RAYMARCH_PARAMS,
  createRaymarchMaterial,
  type RaymarchParams,
} from '../raymarching/createRaymarchMaterial';
import { defineDemo } from '../ui/demoPage';

export const mountRaymarchingPage = defineDemo({
  title: '光线步进', subtitle: 'SDF RAYMARCHING', settings: '曲面调节',
  hint: '拖动环视 · 滚轮缩放', antialias: false, exposure: 1.05, pixelRatio: 1.75,
  minAspect: 1.1,
}, (ui, renderer) => {
  const params: RaymarchParams = { ...DEFAULT_RAYMARCH_PARAMS };

  // 正交相机渲染全屏 Quad；独立的透视相机驱动 OrbitControls 并把射线基底传入 TSL 着色器
  const scene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewCamera = new THREE.PerspectiveCamera(
    45,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  viewCamera.position.set(0.4, 1.35, 5.2);

  const raymarch = createRaymarchMaterial(params, ui.time);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, raymarch.material);
  scene.add(quadMesh);

  const controls = new OrbitControls(viewCamera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.enablePan = false;
  controls.minDistance = 2.8;
  controls.maxDistance = 12.0;
  controls.target.set(0, -0.1, 0);
  controls.autoRotateSpeed = 0.55;

  ui.orbit(controls, params);
  ui.metric.textContent = '96 步';
  ui.caption.textContent = '单条射线步进上限';
  const fields = ui.panel.bind(params, () => raymarch.syncParams(params));
  fields.presets('sceneMode', '曲面场景', [
    ['metaballs', '液态融球', 'drops'], ['gyroid', '极小曲面', 'grid'], ['csg', '布尔雕刻', 'cube'],
  ]);
  fields.range('smoothK', '平滑融合', 0.05, 1.2, 0.01);
  fields.range('animSpeed', '变化速度', 0, 2, 0.05, '×');
  fields.range('iridescence', '薄膜干涉', 0, 1, 0.01);
  fields.range('shadowSoftness', '阴影锐度', 2, 24, 0.5);
  fields.range('aoStrength', '环境遮蔽', 0, 1.5, 0.05);
  fields.range('glowIntensity', '体积辉光', 0, 1.4, 0.01);
  fields.toggle('autoRotate', '自动环视');

  return {
    defaults() {
      Object.assign(params, DEFAULT_RAYMARCH_PARAMS, { sceneMode: params.sceneMode });
      raymarch.syncParams(params);
    },
    animate: () => params.animSpeed > 0 || params.autoRotate,
    render() {
      raymarch.syncCamera(viewCamera, window.innerWidth, window.innerHeight);
      renderer.render(scene, quadCamera);
    },
    dispose() {
      quadGeo.dispose();
      raymarch.dispose();
    },
  };
});
