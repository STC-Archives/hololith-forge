import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMeshletScene,
  evaluateMeshletCulling,
  extractFrustumPlanes,
  MAX_MESHLET_TRIANGLES,
  MAX_MESHLET_VERTICES,
} from '../src/meshlets/builder.ts';

test('Meshlet builders enforce vertex and triangle limits across presets', () => {
  for (const preset of ['archway', 'monolith', 'terrace']) {
    const scene = buildMeshletScene(preset);
    assert.ok(scene.meshlets.length > 30, `${preset} should produce many meshlets`);
    assert.ok(scene.lodCounts[0] > 0 && scene.lodCounts[1] > 0 && scene.lodCounts[2] > 0);
    assert.ok(scene.lodTriangles[0] > scene.lodTriangles[1]);
    assert.ok(scene.lodTriangles[1] > scene.lodTriangles[2]);

    for (const m of scene.meshlets) {
      assert.ok(m.triCount >= 1 && m.triCount <= MAX_MESHLET_TRIANGLES);
      const unique = new Set();
      for (let i = 0; i < m.triCount * 3; i++) {
        unique.add(scene.indices[m.indexOffset + i]);
      }
      assert.ok(unique.size <= MAX_MESHLET_VERTICES, `meshlet vertex count ${unique.size} exceeds ${MAX_MESHLET_VERTICES}`);
      assert.ok(m.bound.radius > 0 && Number.isFinite(m.bound.radius));
      assert.ok(m.selfError < m.parentError);
      const axisLen = Math.hypot(m.cone.ax, m.cone.ay, m.cone.az);
      assert.ok(Math.abs(axisLen - 1) < 1e-4);
    }
  }
});

test('Normal cones never falsely cull front-facing triangles from outside bounding sphere', () => {
  const scene = buildMeshletScene('archway');
  const tested = scene.meshlets.filter(m => m.cone.cutoff < 1.5).slice(0, 60);
  assert.ok(tested.length > 10, 'expected cullable normal-cone meshlets');

  for (const m of tested) {
    // Check every triangle face normal against the cone cutoff
    const minCos = Math.sqrt(Math.max(0, 1 - m.cone.cutoff * m.cone.cutoff));
    for (let t = 0; t < m.triCount; t++) {
      const i0 = scene.indices[m.indexOffset + t * 3] * 8;
      const i1 = scene.indices[m.indexOffset + t * 3 + 1] * 8;
      const i2 = scene.indices[m.indexOffset + t * 3 + 2] * 8;
      const e1x = scene.vertices[i1] - scene.vertices[i0];
      const e1y = scene.vertices[i1 + 1] - scene.vertices[i0 + 1];
      const e1z = scene.vertices[i1 + 2] - scene.vertices[i0 + 2];
      const e2x = scene.vertices[i2] - scene.vertices[i0];
      const e2y = scene.vertices[i2 + 1] - scene.vertices[i0 + 1];
      const e2z = scene.vertices[i2 + 2] - scene.vertices[i0 + 2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz);
      const d = (nx * m.cone.ax + ny * m.cone.ay + nz * m.cone.az) / nl;
      assert.ok(d >= minCos - 1e-4, `triangle normal dot ${d} violated cone minCos ${minCos}`);
    }
  }
});

test('Frustum culling and LOD cut reduce active triangles at distance', () => {
  const scene = buildMeshletScene('monolith');
  const planes = extractFrustumPlanes([
    1.2, 0, 0, 0,
    0, 1.8, 0, 0,
    0, 0, -1.02, -1,
    0, 0, -1.0, 0,
  ]);
  assert.equal(planes.length, 6);
  const near = evaluateMeshletCulling(scene.meshlets, {
    planes, eye: [0, 4, 8], projScale: 700, errorThreshold: 2.2,
    autoLod: true, fixedLod: 0, backfaceCull: false, frustumCull: false,
  });
  const far = evaluateMeshletCulling(scene.meshlets, {
    planes, eye: [0, 4, 65], projScale: 700, errorThreshold: 2.2,
    autoLod: true, fixedLod: 0, backfaceCull: false, frustumCull: false,
  });
  assert.ok(far.visibleTriangles < near.visibleTriangles, 'far LOD cut must render fewer triangles');
});
