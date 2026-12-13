import * as THREE from 'three/webgpu';
import { abs, hash, instanceIndex, mix, positionLocal, sin, vec3 } from 'three/tsl';
import { buildLandscape, randomStream, type TreeSite } from './terrainMath';
import { createInkMaterials } from './inkMaterials';
import { createSampan } from './sampan';
import { createPagoda } from './pagoda';
import { createGrassGeometry, createPineGeometry } from './pines';
import type { InkParams, InkThemeKey } from './types';

function createFlock(materials: ReturnType<typeof createInkMaterials>) {
  // Bent wings, a tapered body and a narrow tail. Only the outer primaries
  // flex during the upstroke. Offsetting the phase lets each bird glide.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, -0.24, 0, 0.045, 0, -0.056, 0, 0.21, 0.056, 0, 0.21,
    -0.32, 0.16, -0.04, -0.33, 0.12, 0.094, -0.69, 0.035, 0.17,
    0.32, 0.16, -0.04, 0.33, 0.12, 0.094, 0.69, 0.035, 0.17,
  ], 3));
  geo.setIndex([0, 2, 1, 0, 1, 3, 1, 2, 3, 1, 4, 5, 2, 1, 5, 4, 6, 5, 1, 7, 8, 3, 1, 8, 7, 9, 8]);
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const phase = hash(instanceIndex.add(4)).mul(18);
  const flap = sin(materials.clock.mul(4.1).add(phase)).mul(0.4)
    .mul(sin(materials.clock.mul(0.71).add(phase)).mul(0.46).add(0.54));
  mat.positionNode = vec3(positionLocal.x, positionLocal.y.add(abs(positionLocal.x).mul(flap)), positionLocal.z);
  mat.colorNode = mix(materials.ink, materials.mid, 0.51);
  const places = [
    [0, 0, 0], [-1.7, 0.4, -1.23], [-3, 0.64, -2.3], [-4.4, 1.09, -3.5],
    [1.4, 0.15, -1.5], [2.72, 0.49, -2.3], [4.6, 0.85, -4.4],
    [-6.7, 0.64, -5.5], [-7.9, 0.97, -7.7],
  ];
  const birds = new THREE.InstancedMesh(geo, mat, places.length);
  const dummy = new THREE.Object3D();
  places.forEach(([x, y, z], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.y = -0.46 + 0.26 * Math.sin(i * 83);
    dummy.scale.setScalar(0.96 + 0.21 * Math.cos(i * 19));
    dummy.updateMatrix();
    birds.setMatrixAt(i, dummy.matrix);
  });
  return birds;
}

export function createInkScene(params: InkParams, paper: THREE.Texture) {
  const group = new THREE.Group();
  const land = new THREE.Group();
  group.add(land);
  const materials = createInkMaterials(params, paper);
  const { geometry, trees, hero, grass } = buildLandscape();
  const terrain = new THREE.Mesh(geometry, materials.terrainMat);
  land.add(terrain);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(238, 36, 18), materials.skyMat);
  sky.renderOrder = 1;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(350, 310), materials.waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.z = -62;
  water.add(materials.mirror.target);
  group.add(sky, water);

  const rng = randomStream(284);
  const forest: THREE.InstancedMesh[] = [];
  const dummy = new THREE.Object3D();
  function plant(sites: TreeSite[], detail: 'hero' | 'grove' | 'distant' | 'grass') {
    const geo = detail === 'grass' ? createGrassGeometry() : createPineGeometry(detail === 'hero' ? 43 : 189, detail);
    const mat = detail === 'grass' ? materials.grassMat : materials.pineMat;
    const mesh = new THREE.InstancedMesh(geo, mat, sites.length);
    sites.forEach(({ x, y, z, size }, i) => {
      dummy.position.set(x, y, z);
      if (detail === 'hero') {
        dummy.rotation.set(0, 0.12, 0.04);
        dummy.scale.setScalar(size);
      } else {
        dummy.rotation.set(0, rng() * Math.PI * 2, (rng() - 0.5) * 0.32);
        dummy.scale.set(size * (0.61 + rng() * 0.43), size, size);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    forest.push(mesh);
    land.add(mesh);
  }
  plant([hero], 'hero');
  plant(trees.filter(t => t.z > -13 && t.size > 0.8), 'grove');
  plant(grass, 'grass');
  plant(trees.filter(t => t.z <= -13 || t.size <= 0.8), 'distant');

  const pagoda = createPagoda();
  pagoda.group.rotation.y = 0.22;
  pagoda.group.position.set(10.94, 2.47, -8);
  pagoda.group.scale.setScalar(0.66);
  const sampan = createSampan();
  const birds = createFlock(materials);
  group.add(pagoda.group, sampan.group, birds);

  let width = 1;
  let seconds = 0;
  let travel = 0;
  const applyTheme = (theme: InkThemeKey) => {
    const night = theme === 'moonlit';
    materials.applyTheme(theme);
    pagoda.update(night);
    sampan.update(seconds, night);
  };
  const syncParams = (next: InkParams) => {
    materials.syncParams(next);
    pagoda.update(next.theme === 'moonlit');
  };
  const update = (dt: number, current: InkParams) => {
    seconds += dt;
    materials.clock.value = seconds;
    materials.wind.value += dt * current.windSpeed;
    if (current.boatDrift) travel += dt * 0.054;
    const x = 0.65 + Math.sin(travel) * 1.37;
    const z = 8 + 0.56 * Math.cos(travel);
    sampan.group.position.set(x * width, 0.023 * Math.sin(seconds * 1.6), z);
    sampan.group.rotation.set(0.018 * Math.sin(seconds * 1.12), -0.23 + 0.09 * Math.sin(travel),
      0.012 * Math.cos(seconds * 1.55));
    sampan.update(seconds, current.theme === 'moonlit');
    materials.boat.value.copy(sampan.group.position);
    sampan.group.localToWorld(materials.lamp.value.copy(sampan.lantern));

    birds.position.set(width * (-2.2 + 4.7 * Math.sin(seconds * 0.085)),
      11.3 + 0.86 * Math.sin(seconds * 0.13), -24 + 3.1 * Math.cos(seconds * 0.085));
  };
  syncParams(params);
  update(0, params);

  return {
    group, applyTheme, syncParams, update,
    fit(aspect: number) {
      // Recompose as a vertical scroll on tall screens. Keep the boat, sun and
      // landmark proportional even when the valley narrows.
      width = THREE.MathUtils.clamp(aspect / 1.43, 0.42, 1.24);
      land.scale.x = width;
      pagoda.group.position.x = 10.94 * width;
      pagoda.group.scale.setScalar(0.66 * Math.min(1, width ** 0.34));
      sampan.group.scale.setScalar(1.05 * Math.min(1, width ** 0.32));
      materials.sunX.value = 0.091 * width;
      birds.scale.setScalar(Math.min(1, width ** 0.55));
    },
    dispose() {
      for (const mesh of forest) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      sky.geometry.dispose();
      geometry.dispose();
      water.geometry.dispose();
      birds.geometry.dispose();
      birds.material.dispose();
      birds.dispose();
      pagoda.dispose();
      sampan.dispose();
      materials.dispose();
    },
  };
}
