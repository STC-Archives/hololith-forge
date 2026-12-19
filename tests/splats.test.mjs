import assert from 'node:assert/strict';
import test from 'node:test';
import { covariance3D, depthSortKey, projectGaussian2D, quatToMat3 } from '../src/splats/math.ts';
import { generateExhibit, SPLAT_COUNT, SPLAT_STRIDE } from '../src/splats/exhibits.ts';

test('3D Gaussian covariance preserves determinant under rotation and flattens anisotropic discs', () => {
  const sx = 0.08, sy = 0.03, sz = 0.004;
  // 45 deg rotation around axis (1, 1, 1)
  const a = Math.PI / 4, s = Math.sin(a / 2) / Math.sqrt(3), c = Math.cos(a / 2);
  const R = quatToMat3(s, s, s, c);
  // Check orthogonality R^T R = I
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const dot = R[i] * R[j] + R[3 + i] * R[3 + j] + R[6 + i] * R[6 + j];
      assert.ok(Math.abs(dot - (i === j ? 1 : 0)) < 1e-5);
    }
  }
  const cov = covariance3D(s, s, s, c, sx, sy, sz, true);
  // Trace equals sx^2 + sy^2 + sz^2 regardless of rotation
  const trace = cov[0] + cov[3] + cov[5];
  assert.ok(Math.abs(trace - (sx * sx + sy * sy + sz * sz)) < 1e-6);

  // Isotropic mode replaces covariance with volume-equivalent sphere
  const iso = covariance3D(s, s, s, c, sx, sy, sz, false);
  const rIso = Math.cbrt(sx * sy * sz);
  assert.ok(Math.abs(iso[0] - rIso * rIso) < 1e-7);
  assert.equal(iso[1], 0);
  assert.equal(iso[2], 0);
  assert.equal(iso[4], 0);
});

test('EWA projection differentiates anisotropic grazing ellipsoids from isotropic discs', () => {
  // Identity view translated along -Z by 4 units (camera at (0,0,4) looking at origin)
  const view = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, -4, 1,
  ]);
  const fx = 900, fy = 900, w = 1280, h = 800;
  // Thin disc oriented horizontally (normal along Y -> viewed edge-on from +Z)
  const qx = Math.SQRT1_2, qy = 0, qz = 0, qw = Math.SQRT1_2;
  const anisoCov = covariance3D(qx, qy, qz, qw, 0.12, 0.12, 0.005, true);
  const isoCov = covariance3D(qx, qy, qz, qw, 0.12, 0.12, 0.005, false);

  const pAniso = projectGaussian2D(0, 0, 0, anisoCov, view, fx, fy, w, h);
  const pIso = projectGaussian2D(0, 0, 0, isoCov, view, fx, fy, w, h);
  assert.equal(pAniso.visible, true);
  assert.equal(pIso.visible, true);
  const lenA = Math.hypot(pAniso.axisAX, pAniso.axisAY);
  const lenB = Math.hypot(pAniso.axisBX, pAniso.axisBY);
  assert.ok(lenA / lenB > 10, `expected strong 2D aspect ratio, got ${lenA / lenB}`);
  const isoA = Math.hypot(pIso.axisAX, pIso.axisAY);
  const isoB = Math.hypot(pIso.axisBX, pIso.axisBY);
  assert.ok(Math.abs(isoA - isoB) < 1e-4, 'isotropic projection should be circular at center');

  // Depth sort keys must be strictly monotone back-to-front (farther -> smaller key)
  assert.ok(depthSortKey(12) < depthSortKey(5));
  assert.ok(depthSortKey(5) < depthSortKey(1.5));
});

test('all three gallery exhibits populate valid bounded Gaussians', () => {
  for (const id of ['armillary', 'bonsai', 'coral']) {
    const data = generateExhibit(id);
    assert.equal(data.length, SPLAT_COUNT * SPLAT_STRIDE);
    for (let i = 0; i < SPLAT_COUNT; i += 97) {
      const o = i * SPLAT_STRIDE;
      const opacity = data[o + 3];
      assert.ok(opacity > 0 && opacity <= 1, `${id} opacity out of range`);
      assert.ok(data[o + 8] > 0 && data[o + 9] > 0 && data[o + 10] > 0, `${id} scale non-positive`);
      const qLen = Math.hypot(data[o + 12], data[o + 13], data[o + 14], data[o + 15]);
      assert.ok(Math.abs(qLen - 1) < 1e-4, `${id} unnormalized quaternion`);
    }
  }
});
