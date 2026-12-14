// Run with a Node version supporting built-in TypeScript stripping.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Frustum, MathUtils, Matrix4, PerspectiveCamera, Vector3, WebGPUCoordinateSystem } from 'three/webgpu';
import { createTiles, GRID, MAX_DEPTH } from '../src/planet/tiles.ts';

function view(axis, radius, aspect = 1.6, tilt = 0) {
  const camera = new PerspectiveCamera(aspect < 1 ? 74 : 40, aspect, 0.0005, 64);
  camera.coordinateSystem = WebGPUCoordinateSystem;
  camera.updateProjectionMatrix();
  camera.position.copy(axis).setLength(radius);
  camera.lookAt(0, 0, 0);
  camera.rotateX(tilt);
  return camera;
}

test('terrain refines on descent and stays within the instance buffer', () => {
  const tiles = createTiles();
  const axis = new Vector3(0, 0.14, 1);
  const far = tiles.select(view(axis, 3.72), 5);
  const near = tiles.select(view(axis, 1.041, 1.6, 1.07), 5);
  assert.ok(far.count > 0 && far.deepest <= 4);
  assert.ok(near.deepest >= 8 && near.deepest > far.deepest);
  for (const detail of [3, 5, 7]) {
    for (let i = 0; i < 60; i++) {
      axis.setFromSphericalCoords(1, i * 0.053, i * 1.38);
      const radius = 1.034 + 5.76 * (i / 60) ** 4;
      const result = tiles.select(view(axis, radius, i % 2 ? 0.46 : 2.4), detail);
      assert.ok(result.deepest <= MAX_DEPTH && result.count > 0);
      assert.ok(result.count <= tiles.geometry.attributes.tileOrigin.count);
    }
  }
  tiles.geometry.dispose();
});

// Evaluate only the edge vertices after CDLOD snapping. Every non-degenerate
// segment inside the camera's visible cap must have an exact opposite segment,
// including along cube-face seams and where coarse and fine leaves meet.
function checkSeams(camera, split) {
  const tiles = createTiles();
  const { count } = tiles.select(camera, split);
  const { tileOrigin, tileU, tileV } = tiles.geometry.attributes;
  const origin = new Vector3(), u = new Vector3(), v = new Vector3(), point = new Vector3();
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem,
  );
  const edges = new Set();
  let paired = 0;
  for (let i = 0; i < count; i++) {
    origin.fromBufferAttribute(tileOrigin, i);
    const size = tileOrigin.getW(i);
    u.fromBufferAttribute(tileU, i).multiplyScalar(size / GRID);
    v.fromBufferAttribute(tileV, i).multiplyScalar(size / GRID);
    function vertex(x, y) {
      point.copy(origin).addScaledVector(u, x).addScaledVector(v, y).normalize();
      const t = MathUtils.smoothstep(point.distanceTo(camera.position) / (size * split), 1.52, 2);
      point.copy(origin).addScaledVector(u, x - (x % 2) * t).addScaledVector(v, y - (y % 2) * t);
      return point.toArray().map(a => Math.round(a * 1e9)).join(',');
    }
    for (const side of [k => [k, 0], k => [GRID, k], k => [GRID - k, GRID], k => [0, GRID - k]]) {
      let prev = vertex(...side(0));
      for (let j = 1; j <= GRID; j++) {
        const next = vertex(...side(j));
        if (prev === next) continue;
        if (edges.delete(next + '/' + prev)) paired++;
        else edges.add(prev + '/' + next);
        prev = next;
      }
    }
  }
  assert.ok(paired > 0);
  for (const edge of edges) {
    const [a, b] = edge.split('/').map(key => new Vector3().fromArray(key.split(',').map(Number)));
    point.addVectors(a, b).normalize();
    assert.ok(!frustum.containsPoint(point) || point.dot(camera.position) < 1, `unpaired edge ${edge}`);
  }
  tiles.geometry.dispose();
}

test('visible edges match at face centres, joins, poles and corners', () => {
  for (const axis of [[0, 0, 1], [-1, 0, 1], [0, 1, 0], [1, -1, 1]]) {
    const dir = new Vector3(...axis);
    checkSeams(view(dir, 2.1), 5);
    checkSeams(view(dir, 1.08, 0.46, 0.65), 3);
    checkSeams(view(dir, 1.039, 1.6, 1.06), 5);
  }
});
