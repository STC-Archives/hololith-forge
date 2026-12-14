import * as THREE from 'three/webgpu';
import {
  attribute, bumpMap, float, mix, mrt, normalView, output, pass, texture, triplanarTexture, uniform, vec3, vec4,
} from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { makeNoise } from '../ocean/noise';
import { Plates } from './geometry';
import { buildProw } from './prow';
import { buildHull } from './hull';
import { buildCathedral } from './cathedral';
import { buildStern } from './stern';
import { createSpace } from './space';
import { orbitFraming } from './views';

function platingMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#232323';
  ctx.fillRect(0, 0, 1024, 1024);
  let seed = 739;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let y = 0; y < 1024; y += 128) {
    for (let x = 0; x < 1024;) {
      const w = Math.min(1024 - x, 64 * (2 + Math.floor(random() * 4)));
      const grey = 157 + Math.floor(random() * 57);
      ctx.fillStyle = `rgb(${grey},${grey},${grey})`;
      ctx.fillRect(x + 3, y + 3, w - 3, 125);
      ctx.fillStyle = '#eee';
      ctx.fillRect(x + 3, y + 3, w - 3, 2);
      for (let i = 9; i < w; i += 21) {
        ctx.fillStyle = '#353535';
        ctx.fillRect(x + i, y + 8, 4, 4);
        ctx.fillStyle = '#ddd';
        ctx.fillRect(x + i, y + 11, 3, 1);
      }
      x += w;
    }
  }
  for (let i = 0; i < 55000; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff65' : '#17171771';
    ctx.fillRect(random() * 1024, random() * 1024, 1 + random() ** 6 * 16, random() * 3);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export function createBattleship(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, time: THREE.Node<'float'>) {
  const scene = new THREE.Scene();
  const core = new Plates(), port = new Plates();
  buildHull(core, port);
  buildProw(core, port);
  buildStern(core, port);
  buildCathedral(core, port);

  const noise = makeNoise(), panels = platingMap();
  const lamps = uniform(1), clay = uniform(0);
  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const alloy = attribute('alloy', 'vec4');
  const seams = triplanarTexture(texture(panels), null, null, float(0.096)).r;
  const patina = triplanarTexture(texture(noise), null, null, float(0.23));
  const finish = seams.mul(1.33).add(patina.r.mul(0.99)).add(patina.a.mul(0.41)).sub(0.84).max(0.12);
  material.colorNode = mix(alloy.rgb.mul(finish).mul(alloy.w.step(0)), vec3(0.48, 0.47, 0.45), clay);
  material.roughnessNode = patina.r.mul(0.48).add(0.24);
  material.metalnessNode = alloy.w.max(0).mul(clay.oneMinus());
  material.normalNode = bumpMap(seams.add(patina.r.mul(0.56)), float(0.57));
  material.emissiveNode = alloy.rgb.mul(alloy.w.negate().max(0)).mul(lamps).mul(clay.oneMinus());

  const spine = new THREE.Mesh(core.geometry(), material);
  const portSide = new THREE.Mesh(port.geometry(), material);
  const starboard = portSide.clone();
  starboard.scale.z = -1;
  const model = new THREE.Group();
  for (const mesh of [spine, portSide, starboard]) {
    mesh.castShadow = mesh.receiveShadow = true;
    model.add(mesh);
  }
  const bounds = new THREE.Box3().setFromObject(model);
  const space = createSpace(noise, time);
  scene.add(model, space.exhaust);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  room.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = 0.26;
  const key = new THREE.DirectionalLight('#ffe3c1', 3.05);
  key.position.set(-56, 53, 27);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  key.castShadow = true;
  key.shadow.mapSize.set(3072, 3072);
  Object.assign(key.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 26, far: 117 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.025;
  key.shadow.bias = -0.00012;
  // Only the eye and the plasma move; the light-space silhouette is constant.
  key.shadow.autoUpdate = false;
  key.shadow.needsUpdate = true;
  const rim = new THREE.DirectionalLight('#bddaff', 2.45);
  rim.position.set(16, 31, -42);
  const bounce = new THREE.DirectionalLight('#bdd5ff', 1.05);
  bounce.position.set(10, -32, 12);
  scene.add(key, rim, bounce, new THREE.HemisphereLight('#e6efff', '#8c8087', 0.42));

  const pipeline = new THREE.RenderPipeline(renderer);
  const modelPass = pass(scene, camera);
  const color = modelPass.getTextureNode();
  const glow = bloom(color, 0.25, 0.33, 1.38);
  const gpu = renderer.backend instanceof THREE.WebGPUBackend;
  if (gpu) modelPass.setMRT(mrt({ output, normal: normalView }));
  const shadows = gpu ? ao(modelPass.getTextureNode('depth'), modelPass.getTextureNode('normal'), camera) : null;
  if (shadows) {
    shadows.radius.value = 0.91;
    shadows.thickness.value = 1.18;
    shadows.resolutionScale = 0.75;
    shadows.samples.value = 12;
  }
  const shaded = shadows ? color.rgb.mul(shadows.getTextureNode().r.mul(0.84).add(0.16)) : color.rgb;
  pipeline.outputNode = vec4(space.backdrop.mul(color.a.oneMinus()).add(shaded).add(glow.rgb), 1);

  return {
    bounds, lamps, clay, power: space.power, frame: orbitFraming([spine.geometry, portSide.geometry]),
    render(projection?: THREE.OrthographicCamera) {
      space.exhaust.visible = !projection && !clay.value;
      bounce.intensity = projection ? 2 : 1.05;
      if (projection) {
        renderer.render(scene, projection);
      } else {
        space.update(camera);
        pipeline.render();
      }
    },
    dispose() {
      pipeline.dispose();
      modelPass.dispose();
      shadows?.dispose();
      glow.dispose();
      space.dispose();
      spine.geometry.dispose();
      portSide.geometry.dispose();
      material.dispose();
      noise.dispose();
      panels.dispose();
      key.shadow.dispose();
      env.dispose();
      pmrem.dispose();
    },
  };
}
