import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createBoidsSystem } from '../boids/createBoidsSystem';
import { DEFAULT_BOIDS_PARAMS, type BoidsParams } from '../boids/types';
import { defineDemo } from '../ui/demoPage';
import { bindPointerField } from '../ui/pointer';

export const mountBoidsPage = defineDemo({
  title: '群集飞行', subtitle: 'BOIDS', settings: '群集调节',
  hint: '移动指针影响群集 · 拖动环视', exposure: 1.1, requiresGPU: true,
  minAspect: 1.27,
}, (ui, renderer) => {
  const params: BoidsParams = { ...DEFAULT_BOIDS_PARAMS };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040712');

  const camera = new THREE.PerspectiveCamera(
    52,
    window.innerWidth / window.innerHeight,
    0.1,
    180,
  );
  camera.position.set(0, 7.5, 22);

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
  ui.orbit(controls, params);
  controls.autoRotateSpeed = 0.35;

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.22, 0.38, 0.78);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  let boids = createBoidsSystem(params, ui.time);
  const start = () => {
    scene.add(boids.mesh);
    renderer.compute(boids.computeInit);
    ui.metric.textContent = boids.count.toLocaleString('en-US') + ' 只';
    ui.caption.textContent = boids.totalCells.toLocaleString('en-US') + ' 个空间网格';
  };
  start();
  bindPointerField(renderer.domElement, camera, ui.signal, (pos, active) => boids.setPointer(pos, active));
  const sync = () => {
    if (boids.count !== params.count) {
      scene.remove(boids.mesh);
      boids.dispose();
      boids = createBoidsSystem(params, ui.time);
      start();
    }
    boids.syncUniforms(params);
  };
  const fields = ui.panel.bind(params, sync);
  fields.presets('pointerBehavior', '指针行为', [
    ['predator', '捕食者惊散', 'repel'], ['food', '食饵吸引', 'attract'], ['off', '关闭干预', 'off'],
  ]);
  ui.panel.button('重置群集', () => renderer.compute(boids.computeInit), 'reset', ui.panel.quick);
  fields.select('count', '个体数量', [4000, 8000, 12000, 20000, 32000].map(n => [n, n.toLocaleString('en-US')]));
  fields.range('boidScale', '个体尺寸', 0.1, 0.35, 0.005);
  fields.range('maxSpeed', '最大速度', 3, 12, 0.2);
  fields.toggle('autoRotate', '自动环视');
  fields.group('群集规则');
  fields.range('perceptionRadius', '感知半径', 0.6, 2.8, 0.05);
  fields.range('separationRadius', '排斥半径', 0.25, 1.4, 0.01);
  fields.range('separationWeight', '分离权重', 0.2, 5, 0.05);
  fields.range('alignmentWeight', '对齐权重', 0, 4, 0.05);
  fields.range('cohesionWeight', '凝聚权重', 0, 4, 0.05);
  fields.group('指针交互');
  fields.range('pointerRadius', '影响半径', 1.5, 9, 0.1);
  fields.range('pointerStrength', '作用力度', 5, 50, 1);

  return {
    defaults() {
      Object.assign(params, DEFAULT_BOIDS_PARAMS, { pointerBehavior: params.pointerBehavior });
      sync();
    },
    render(dt) {
      if (dt > 0) renderer.compute([boids.computeClearGrid, boids.computeBuildGrid, boids.computeUpdate]);
      renderPipeline.render();
    },
    dispose() {
      renderPipeline.dispose();
      boundsWire.geometry.dispose();
      boundsWire.material.dispose();
      boids.dispose();
      envRT.dispose();
      pmrem.dispose();
    },
  };
});
