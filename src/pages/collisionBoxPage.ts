import * as THREE from 'three/webgpu';
import { mrt, normalView, output, pass, vec4 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { createBlocks } from '../collision/blocks';
import { createChamber } from '../collision/chamber';
import { defaults, HALF_BOX, SIZES, softCount, STEP } from '../collision/model';
import { createSolver } from '../collision/solver';

export const mountCollisionBoxPage = defineDemo({
  title: '碰撞箱', subtitle: 'XPBD COLLISIONS', settings: '碰撞调节',
  hint: '拖动环视 · 双击地面施加冲击', requiresGPU: true, minAspect: 1.06, pixelRatio: 1.6, exposure: 0.92,
}, (ui, renderer) => {
  const params = defaults('drop');
  const chamber = createChamber(renderer);
  const solver = createSolver(renderer, params);
  const blocks = createBlocks(solver.positions);
  chamber.scene.add(blocks.mesh);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(14.4, 15.1, 21.3);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 3.46, 0);
  controls.minDistance = 6;
  controls.maxDistance = 38;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.autoRotateSpeed = 0.55;
  ui.orbit(controls, params);

  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(chamber.scene, camera);
  scenePass.setMRT(mrt({ output, normal: normalView }));
  const occlusion = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
  occlusion.resolutionScale = 0.67;
  occlusion.radius.value = 0.86;
  occlusion.thickness.value = 1.2;
  const shade = occlusion.getTextureNode().r.mul(0.84).add(0.16);
  pipeline.outputNode = vec4(scenePass.getTextureNode().rgb.mul(shade), 1);

  let accumulator = 0;
  function refresh() {
    const count = params.size ** 3;
    blocks.mesh.count = count;
    blocks.strain.value = Number(params.strain);
    ui.metric.textContent = `${count} 个方块`;
    const soft = softCount(params);
    ui.caption.textContent = params.strain ? '蓝 → 红 · 形变增大' : `柔体 ${soft} · 刚体 ${count - soft}`;
  }
  function restart() {
    solver.reset();
    accumulator = 0;
    refresh();
  }
  function pulse(point?: THREE.Vector3) {
    solver.pulse(point);
    if (ui.paused) solver.step();
    ui.invalidate();
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'formation') Object.assign(params, defaults(params.formation), {
      size: params.size, strain: params.strain, autoRotate: params.autoRotate,
    });
    if (key === 'formation' || key === 'size' || key === 'softPercent') restart();
    else {
      solver.sync();
      refresh();
    }
  });
  fields.presets('formation', '投放方式', [
    ['drop', '混合堆叠', 'cube'], ['impact', '两侧对撞', 'attract'], ['float', '失重漂浮', 'orbit'],
  ]);
  ui.panel.button('重新投放', restart, 'reset', ui.panel.quick);
  ui.panel.button('冲击', () => pulse(), 'repel', ui.panel.quick);
  fields.select('size', '方块数量', SIZES.map(n => [n, String(n ** 3)]));
  fields.range('softPercent', '柔体占比', 0, 100, 5, '%');
  fields.range('gravity', '重力', 0, 30, 0.5);
  fields.range('softness', '柔软度', 0, 1, 0.05);
  fields.range('friction', '摩擦系数', 0, 1, 0.02);
  fields.range('bounce', '回弹系数', 0, 1, 0.02);
  fields.range('strength', '冲击强度', 0.2, 2, 0.1, '×');
  fields.range('speed', '时间倍率', 0.1, 1.5, 0.1, '×');
  fields.toggle('autoRotate', '自动环视');
  fields.group('求解与观察');
  fields.select('iterations', '约束迭代', [[3, '3 次'], [5, '5 次'], [8, '8 次']]);
  fields.toggle('strain', '显示形变');
  ui.panel.button('单步前进 · 10 ms', () => {
    ui.pause();
    accumulator = 0;
    solver.step();
  }, 'step');

  const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  renderer.domElement.addEventListener('dblclick', event => {
    const rect = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2,
    ), camera);
    const hit = ray.ray.intersectPlane(floor, new THREE.Vector3());
    if (hit && Math.max(Math.abs(hit.x), Math.abs(hit.z)) <= HALF_BOX) pulse(hit);
  }, { signal: ui.signal });

  refresh();
  return {
    defaults() {
      Object.assign(params, defaults(params.formation));
      restart();
    },
    render(dt) {
      accumulator = Math.min(0.08, accumulator + dt * params.speed);
      while (accumulator >= STEP) {
        solver.step();
        accumulator -= STEP;
      }
      pipeline.render();
    },
    dispose() {
      pipeline.dispose();
      occlusion.dispose();
      scenePass.dispose();
      blocks.dispose();
      solver.dispose();
      chamber.dispose();
    },
  };
});
