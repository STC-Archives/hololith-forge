import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  TANK_HALF_X,
  TANK_HALF_Y,
  TANK_HALF_Z,
  createFluidSystem,
} from '../fluid/createFluidSystem';
import { DEFAULT_FLUID_PARAMS, type FluidParams } from '../fluid/types';
import { defineDemo } from '../ui/demoPage';
import { bindPointerField } from '../ui/pointer';

export const mountFluidPage = defineDemo({
  title: '粒子流体', subtitle: 'SPH FLUID', settings: '流体调节',
  hint: '移动指针搅拌 · 拖动环视', exposure: 1.08, requiresGPU: true,
  minAspect: 1.36,
}, (ui, renderer) => {
  const params: FluidParams = { ...DEFAULT_FLUID_PARAMS };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040814');

  const camera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / window.innerHeight,
    0.1,
    120,
  );
  camera.position.set(0.8, 3.6, 12.6);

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
  ui.orbit(controls);

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.24, 0.35, 0.62);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  let fluid = createFluidSystem(params, ui.time);
  const start = () => {
    scene.add(fluid.sprite);
    renderer.compute(fluid.computeInit);
    ui.metric.textContent = fluid.count.toLocaleString('en-US');
    ui.caption.textContent = '液滴数量 · 每帧 2 子步';
  };
  start();
  bindPointerField(renderer.domElement, camera, ui.signal, (pos, active) => fluid.setPointer(pos, active), -0.3);
  const sync = () => {
    if (params.count !== fluid.count) {
      scene.remove(fluid.sprite);
      fluid.dispose();
      fluid = createFluidSystem(params, ui.time);
      start();
    }
    fluid.syncUniforms(params);
  };
  const fields = ui.panel.bind(params, sync);
  fields.presets('pointerMode', '指针作用', [
    ['vortex', '涡流', 'swirl'], ['push', '推开', 'repel'], ['pull', '吸引', 'attract'], ['off', '关闭', 'off'],
  ]);
  ui.panel.button('重新溃坝', () => renderer.compute(fluid.computeInit), 'wave', ui.panel.quick);
  fields.select('count', '液滴数量', [6000, 12000, 18000, 24000].map(n => [n, n.toLocaleString('en-US')]));
  fields.toggle('waveMaker', '启用造浪板');
  fields.range('waveSpeed', '造浪频率', 0.5, 4, 0.1);
  fields.range('waveAmplitude', '造浪行程', 0.2, 2.2, 0.05);
  fields.group('流体动力学');
  fields.range('gravity', '重力加速度', 0, 26, 0.5);
  fields.range('targetDensity', '目标密度', 4, 24, 0.5);
  fields.range('pressureStiffness', '压力刚度', 6, 50, 1);
  fields.range('nearPressure', '近距压力', 8, 70, 1);
  fields.range('viscosity', '流体黏度', 0, 1.5, 0.02);
  fields.range('dropletSize', '水滴尺寸', 0.16, 0.44, 0.01);
  fields.group('指针交互', false);
  fields.range('pointerRadius', '影响半径', 0.8, 4.5, 0.1);
  fields.range('pointerStrength', '搅拌力度', 10, 70, 1);

  return {
    defaults() {
      Object.assign(params, DEFAULT_FLUID_PARAMS, { pointerMode: params.pointerMode });
      sync();
    },
    render(dt) {
      wavePlate.visible = params.waveMaker;
      wavePlate.position.x = fluid.getWaveWallX(ui.time.value, params);
      if (dt > 0) {
        for (let i = 0; i < 2; i++) {
          renderer.compute([fluid.computeClearGrid, fluid.computeBuildGrid, fluid.computeDensity, fluid.computeIntegrate]);
        }
      }
      renderPipeline.render();
    },
    dispose() {
      renderPipeline.dispose();
      tankEdges.geometry.dispose();
      tankEdges.material.dispose();
      floorGrid.dispose();
      wavePlateGeo.dispose();
      wavePlateMat.dispose();
      fluid.dispose();
    },
  };
});
