import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createClothSystem } from '../cloth/createClothSystem';
import { DEFAULT_CLOTH_PARAMS, type ClothParams } from '../cloth/types';
import { defineDemo } from '../ui/demoPage';

export const mountClothPage = defineDemo({
  title: '织物模拟', subtitle: 'PBD CLOTH', settings: '织物调节',
  hint: '拖动环视 · 滚轮缩放', exposure: 1.12, requiresGPU: true,
  minAspect: 0.78,
}, (ui, renderer) => {
  const params: ClothParams = { ...DEFAULT_CLOTH_PARAMS };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050814');

  const camera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / window.innerHeight,
    0.1,
    120,
  );
  camera.position.set(5.8, 1.4, 11.4);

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
  const cloth = createClothSystem(params, ui.time);
  scene.add(cloth.mesh);
  ui.metric.textContent = cloth.vertexCount.toLocaleString('en-US') + ' 质点';
  ui.caption.textContent = '36 × 36 · 每帧 36 次约束迭代';

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 4.2;
  controls.maxDistance = 22;
  controls.target.set(0, -0.2, 0);
  ui.orbit(controls);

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
  renderer.domElement.addEventListener('pointermove', onPointerMove, { signal: ui.signal });

  const resetCloth = () => renderer.compute([cloth.computeInit, cloth.computeNormals]);
  const sync = (key?: keyof ClothParams) => {
    cloth.syncUniforms(params);
    colliderSphere.visible = params.sphereEnabled;
    colliderSphere.scale.setScalar(params.sphereRadius);
    ui.hint.textContent = params.sphereEnabled && !params.sphereAutoOrbit
      ? '移动指针控制碰撞球' : '拖动环视 · 滚轮缩放';
    if (key === 'pinMode') resetCloth();
  };
  const fields = ui.panel.bind(params, sync);
  fields.presets('pinMode', '固定方式', [
    ['corners', '双角悬挂', 'corners'], ['topEdge', '顶部固定', 'edge'],
    ['fourCorners', '四角吊床', 'hide'], ['free', '自由披覆', 'free'],
  ]);
  ui.panel.button('重置织物', resetCloth, 'reset', ui.panel.quick);
  fields.range('gravity', '重力加速度', 0, 22, 0.2);
  fields.range('windStrength', '风力强度', 0, 18, 0.1);
  fields.range('windTurbulence', '阵风湍流', 0, 2, 0.05);
  fields.range('stiffness', '约束刚度', 0.25, 0.98, 0.01);
  fields.group('碰撞球');
  fields.toggle('sphereEnabled', '启用碰撞球');
  fields.toggle('sphereAutoOrbit', '球体自动穿梭');
  fields.range('sphereRadius', '球体半径', 0.6, 2.2, 0.05);
  fields.group('织物材质');
  fields.color('colorPrimary', '主渐变色');
  fields.color('colorSecondary', '副渐变色');
  fields.toggle('wireframe', '显示线框');

  resetCloth();
  colliderSphere.position.copy(smoothSpherePos);
  return {
    defaults() {
      Object.assign(params, DEFAULT_CLOTH_PARAMS, { pinMode: params.pinMode });
      sync();
    },
    render(dt) {
      if (dt > 0) {
        const t = ui.time.value;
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
      }
      renderer.render(scene, camera);
    },
    dispose() {
      floorGrid.dispose();
      sphereGeo.dispose();
      sphereMat.dispose();
      cloth.dispose();
      envRT.dispose();
      pmrem.dispose();
    },
  };
});
