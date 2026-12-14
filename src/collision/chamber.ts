import * as THREE from 'three/webgpu';
import {
  abs, color, float, fwidth, length, max, min, mix, positionWorld, screenUV, smoothstep, vec2,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CEILING, HALF_BOX } from './model';

const WIDTH = 2 * HALF_BOX;

export function createChamber(renderer: THREE.WebGPURenderer) {
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.035);
  room.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = 0.37;
  const vignette = length(screenUV.sub(vec2(0.49, 0.39)).mul(vec2(1.38, 1)));
  scene.backgroundNode = mix(color('#193148'), color('#040917'), smoothstep(0.05, 0.83, vignette));

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const key = new THREE.DirectionalLight('#fff2d9', 3.4);
  key.position.set(-6, 16, 7);
  key.target.position.set(0, 3.5, 0);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(2048);
  key.shadow.camera = new THREE.OrthographicCamera(-9, 9, 9, -9, 2, 31);
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.022;
  key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight('#74dfff', 1.35);
  rim.position.set(3, 5, -9);
  const fill = new THREE.DirectionalLight('#97bcff', 0.39);
  fill.position.set(6, 3, 6);
  scene.add(key, key.target, rim, fill);

  const objects = new THREE.Group();
  scene.add(objects);
  const plate = (width: number, height: number, y: number, bevel: number, tint: string) => {
    const base = new THREE.Mesh(
      new RoundedBoxGeometry(width, height, width, 3, bevel),
      new THREE.MeshStandardMaterial({ color: tint, roughness: 0.28, metalness: 0.79 }),
    );
    base.position.y = y;
    objects.add(base);
    return base;
  };
  plate(WIDTH + 0.24, 0.34, -0.4, 0.12, '#344561');
  plate(WIDTH + 0.12, 0.12, -0.23, 0.04, '#51cddd');
  plate(WIDTH + 0.4, 0.21, -0.12, 0.075, '#3c556b');

  const floor = new THREE.MeshStandardNodeMaterial();
  const uv = positionWorld.xz;
  const grid = abs(uv.mul(1.25).add(0.5).fract().sub(0.5)).div(fwidth(uv).mul(1.25).max(0.0001));
  const line = smoothstep(0.25, 1.2, min(grid.x, grid.y)).oneMinus();
  const boundary = float(HALF_BOX).sub(max(abs(uv.x), abs(uv.y)));
  const edge = smoothstep(0.008, 0.024, abs(boundary.sub(0.08))).oneMinus();
  const ticks = smoothstep(0.02, 0.11, abs(uv.x.add(uv.y).mul(4).fract().sub(0.5))).oneMinus()
    .mul(smoothstep(0.12, 0.24, boundary).oneMinus());
  floor.colorNode = mix(color('#102333'), color('#508697'), line.mul(0.44));
  floor.emissiveNode = color('#7dfff5').mul(edge.add(ticks).mul(0.82));
  floor.roughness = 0.39;
  floor.metalness = 0.38;
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, WIDTH), floor);
  deck.rotateX(-Math.PI / 2);
  deck.receiveShadow = true;
  objects.add(deck);

  // Only the far panes tint the scene. Front-facing walls stay clear when
  // the camera orbits or moves into the chamber.
  const glass = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, color: '#62ced8',
  });
  const h = positionWorld.y;
  glass.opacityNode = h.mul(-1.4).exp().mul(0.12).add(0.027);
  const box = new THREE.BoxGeometry(WIDTH, CEILING, WIDTH);
  // The floor has its own material. Keep the glass clear of the deck so
  // the depth test never alternates between coplanar surfaces.
  const outline = new THREE.EdgesGeometry(box);
  const indices = box.getIndex()!.array;
  box.setIndex([...indices.slice(0, 12), ...indices.slice(24)]);
  const sides = new THREE.Mesh(box, glass);
  sides.position.y = CEILING / 2;
  const wire = new THREE.LineSegments(outline,
    new THREE.LineBasicMaterial({ color: '#85edf5', transparent: true, opacity: 0.19, depthWrite: false }));
  wire.position.copy(sides.position);
  objects.add(sides, wire);

  const supports: number[] = [];
  for (const x of [-HALF_BOX, HALF_BOX]) {
    for (const z of [-HALF_BOX, HALF_BOX]) {
      for (const y of [0, CEILING]) {
        supports.push(x, y, z, x, y + (y ? -0.28 : 0.28), z);
        supports.push(x, y, z, x * 0.92, y, z, x, y, z, x, y, z * 0.92);
      }
    }
  }
  const marks: number[] = [];
  for (let y = 0.5; y < CEILING; y += 0.5) {
    const width = y % 1 ? 0.07 : 0.17;
    for (const x of [-HALF_BOX, HALF_BOX]) {
      for (const z of [-HALF_BOX, HALF_BOX]) {
        marks.push(x, y, z, x - Math.sign(x) * width, y, z);
        marks.push(x, y, z, x, y, z - Math.sign(z) * width);
      }
    }
  }
  const scale = new THREE.BufferGeometry();
  scale.setAttribute('position', new THREE.Float32BufferAttribute(marks, 3));
  objects.add(new THREE.LineSegments(scale,
    new THREE.LineBasicMaterial({ color: '#88dbe2', transparent: true, opacity: 0.32, depthWrite: false })));

  const corners = new THREE.BufferGeometry();
  corners.setAttribute('position', new THREE.Float32BufferAttribute(supports, 3));
  objects.add(new THREE.LineSegments(corners, new THREE.LineBasicMaterial({ color: '#c2fffa' })));

  return {
    scene,
    dispose() {
      objects.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          object.material.dispose();
        }
      });
      key.dispose();
      env.dispose();
      pmrem.dispose();
    },
  };
}
