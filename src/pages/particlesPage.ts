import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createParticleSystem } from '../particles/createParticleSystem';
import {
  DEFAULT_PARTICLE_PARAMS,
  type ParticleParams,
} from '../particles/types';
import { defineDemo } from '../ui/demoPage';
import { bindPointerField } from '../ui/pointer';

export const mountParticlesPage = defineDemo({
  title: '粒子流场', subtitle: 'PARTICLE FIELD', settings: '粒子调节',
  hint: '移动指针扰动粒子 · 拖动环视', exposure: 1.1,
  minAspect: 1.07,
}, (ui, renderer) => {
  const defaults = { ...DEFAULT_PARTICLE_PARAMS, autoRotate: true };
  const params: ParticleParams & { autoRotate: boolean } = { ...defaults };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#04060d');

  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    120,
  );
  camera.position.set(0, 2.8, 13.5);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 2.2;
  controls.maxDistance = 30;
  ui.orbit(controls, params);
  controls.autoRotateSpeed = 0.35;

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(
    scenePassColor,
    params.bloomStrength,
    params.bloomRadius,
    params.bloomThreshold,
  );

  const updatePipelineOutput = () => {
    renderPipeline.outputNode = params.bloomEnabled
      ? scenePassColor.add(bloomPass)
      : scenePassColor;
    renderPipeline.needsUpdate = true;
  };
  updatePipelineOutput();

  let particles = createParticleSystem(params, ui.time);
  const start = () => {
    scene.add(particles.sprite);
    renderer.compute(particles.computeInit);
    ui.metric.textContent = particles.count.toLocaleString('en-US');
    ui.caption.textContent = '粒子数量';
  };
  start();
  bindPointerField(renderer.domElement, camera, ui.signal, (pos, active) => particles.setPointer(pos, active));

  const sync = (key?: keyof typeof params) => {
    if (params.count !== particles.count) {
      scene.remove(particles.sprite);
      particles.dispose();
      particles = createParticleSystem(params, ui.time);
      start();
    }
    particles.syncUniforms(params);
    if (key === 'bloomEnabled' || !key) updatePipelineOutput();
    bloomPass.strength.value = params.bloomStrength;
    bloomPass.radius.value = params.bloomRadius;
  };
  const fields = ui.panel.bind(params, sync);
  fields.presets('fieldMode', '力场模式', [
    ['curl', '旋度流场', 'swirl'], ['galaxy', '螺旋星系', 'orbit'], ['torus', '环形磁流', 'ring'],
  ]);
  ui.panel.button('重置分布', () => renderer.compute(particles.computeInit), 'reset', ui.panel.quick);
  fields.select('count', '粒子数量', [50000, 200000, 300000, 500000, 1000000]
    .map(n => [n, n.toLocaleString('en-US')]));
  fields.range('fieldStrength', '力场强度', 0.2, 8, 0.05);
  fields.range('noiseScale', '噪声频率', 0.08, 1.2, 0.01);
  fields.range('flowSpeed', '演进速度', 0, 0.8, 0.01);
  fields.range('centerGravity', '向心约束', 0, 3, 0.02);
  fields.range('damping', '速度阻尼', 0.88, 0.995, 0.001);
  fields.range('timeScale', '时间倍率', 0, 2.5, 0.05, '×');
  fields.toggle('autoRotate', '自动环视');
  fields.group('指针交互');
  fields.select('pointerMode', '指针作用', [['attract', '吸引'], ['repel', '排斥'], ['off', '关闭']]);
  fields.range('pointerRadius', '作用半径', 0.8, 6, 0.1);
  fields.range('pointerStrength', '作用力度', 2, 40, 0.5);
  fields.group('着色与辉光', false);
  fields.range('particleSize', '粒子尺寸', 0.012, 0.12, 0.002);
  fields.color('colorSlow', '低速颜色');
  fields.color('colorMid', '中速颜色');
  fields.color('colorFast', '高速颜色');
  fields.toggle('bloomEnabled', '启用辉光');
  fields.range('bloomStrength', '辉光强度', 0, 1.6, 0.02);
  fields.range('bloomRadius', '辉光半径', 0, 1, 0.01);

  return {
    defaults() {
      Object.assign(params, defaults, { fieldMode: params.fieldMode });
      sync();
    },
    render(dt) {
      if (dt > 0) renderer.compute(particles.computeUpdate);
      renderPipeline.render();
    },
    dispose() {
      renderPipeline.dispose();
      particles.dispose();
    },
  };
});
