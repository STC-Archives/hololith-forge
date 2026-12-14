import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, length, mix, normalize, positionGeometry, smoothstep } from 'three/tsl';

// All three coordinates are dyadic fractions. Both faces sharing a cube
// edge run in the same positive axis direction, including during morphs.
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const faces = [
  [X, Y, Z], [X.clone().negate(), Z, Y],
  [Y, Z, X], [Y.clone().negate(), X, Z],
  [Z, X, Y], [Z.clone().negate(), Y, X],
];

export const GRID = 32;
export const MAX_DEPTH = 10;
export const MAX_HEIGHT = 0.027;
const STRIDE = 12;

export function patchGeometry() {
  const geometry = new THREE.InstancedBufferGeometry();
  const vertices: number[] = [], index: number[] = [];
  for (let y = 0; y <= GRID; y++) {
    for (let x = 0; x <= GRID; x++) {
      vertices.push(x, y, 0);
      if (x === GRID || y === GRID) continue;
      const a = y * (GRID + 1) + x, b = a + GRID + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(index);
  geometry.instanceCount = 0;
  return geometry;
}

/** One shared grid, one instance per visible quadtree leaf. */
export function createTiles() {
  const geometry = patchGeometry();
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(8192 * STRIDE), STRIDE);
  data.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('tileOrigin', new THREE.InterleavedBufferAttribute(data, 4, 0));
  geometry.setAttribute('tileU', new THREE.InterleavedBufferAttribute(data, 4, 4));
  geometry.setAttribute('tileV', new THREE.InterleavedBufferAttribute(data, 3, 8));
  const clip = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const eye = new THREE.Vector3(), pole = new THREE.Vector3();
  const bound = new THREE.Sphere(), center = bound.center;
  let horizon = 0, detail = 0, count = 0, deepest = 0;

  function visit(face: THREE.Vector3[], x: number, y: number, size: number, level: number) {
    const [axis, u, v] = face;
    const half = size / 2;
    center.copy(axis).addScaledVector(u, x + half).addScaledVector(v, y + half).normalize();
    // Normalising a point on a cube face cannot stretch distances. Add
    // relief to the frustum bound and allow peaks beyond the sea horizon.
    const extent = Math.SQRT1_2 * size;
    bound.radius = extent + MAX_HEIGHT;
    if (center.dot(pole) + extent < horizon || !frustum.intersectsSphere(bound)) return;

    if (level < MAX_DEPTH && center.distanceTo(eye) < size * detail + extent) {
      visit(face, x, y, half, level + 1);
      visit(face, x + half, y, half, level + 1);
      visit(face, x, y + half, half, level + 1);
      visit(face, x + half, y + half, half, level + 1);
      return;
    }
    const base = count * STRIDE;
    if (base >= data.array.length) throw new Error('Planet tile budget exceeded');
    center.copy(axis).addScaledVector(u, x).addScaledVector(v, y).toArray(data.array, base);
    data.array[base + 3] = size;
    u.toArray(data.array, base + 4);
    data.array[base + 7] = level;
    v.toArray(data.array, base + 8);
    count++;
    deepest = Math.max(deepest, level);
  }

  return {
    geometry,
    select(camera: THREE.PerspectiveCamera, split: number) {
      camera.updateMatrixWorld();
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(clip, camera.coordinateSystem);
      eye.copy(camera.position);
      pole.copy(eye).normalize();
      horizon = Math.cos(Math.acos(1 / eye.length()) + Math.acos(1 / (1 + MAX_HEIGHT)));
      detail = split;
      count = deepest = 0;
      for (const face of faces) visit(face, -1, -1, 2, 0);
      geometry.instanceCount = count;
      data.clearUpdateRanges();
      data.addUpdateRange(0, count * STRIDE);
      data.needsUpdate = true;
      return { count, deepest };
    },
  };
}

export function patchVertex(split: THREE.Node<'float'>) {
  const tile = attribute('tileOrigin', 'vec4');
  const u = attribute('tileU', 'vec4'), v = attribute('tileV', 'vec3');
  const ij = positionGeometry.xy;
  const direction = (grid: THREE.Node<'vec2'>) => normalize(tile.xyz.add(
    u.xyz.mul(grid.x).add(v.mul(grid.y)).mul(tile.w.div(GRID)),
  ));
  // The CPU splits a parent only while some point may be nearer than
  // 2 * split * size. Outside that radius its children are exactly the
  // parent lattice. The distance is shared across every patch boundary.
  const range = length(cameraPosition.sub(direction(ij))).div(tile.w.mul(split));
  const morph = smoothstep(1.52, 2, range);
  const grid = mix(ij, ij.mul(0.5).floor().mul(2), morph);
  return { direction: direction(grid), local: grid.div(float(GRID)), level: u.w };
}
