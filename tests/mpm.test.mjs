import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bsplineWeights,
  clampSnowSingularValues,
  generateMpmParticles,
  mat3Mul,
  mat3Transpose,
  PARTICLE_COUNT,
  projectSandSingularValues,
  svd3x3,
  WORLD_X,
  WORLD_Y,
  WORLD_Z,
} from '../src/mpm/math.ts';

test('Quadratic B-spline weights satisfy partition of unity and linear reproduction', () => {
  for (let i = 0; i <= 20; i++) {
    const fx = 0.5 + (i / 20);
    const [w0, w1, w2] = bsplineWeights(fx);
    assert.ok(w0 >= 0 && w1 >= 0 && w2 >= 0);
    assert.ok(Math.abs(w0 + w1 + w2 - 1) < 1e-12);
    // First moment equals fx (exact linear reproduction)
    assert.ok(Math.abs(0 * w0 + 1 * w1 + 2 * w2 - fx) < 1e-12);
  }
});

test('3x3 Jacobi SVD accurately reconstructs deformation gradient with proper rotation U', () => {
  const F = [
    1.18, 0.24, -0.09,
    -0.15, 0.86, 0.21,
    0.07, -0.19, 1.09,
  ];
  const { U, sigma, V } = svd3x3(F);
  const S = [sigma[0], 0, 0, 0, sigma[1], 0, 0, 0, sigma[2]];
  const recon = mat3Mul(mat3Mul(U, S), mat3Transpose(V));
  for (let i = 0; i < 9; i++) {
    assert.ok(Math.abs(recon[i] - F[i]) < 1e-4, `entry ${i}: ${recon[i]} vs ${F[i]}`);
  }
  const UtU = mat3Mul(mat3Transpose(U), U);
  const VtV = mat3Mul(mat3Transpose(V), V);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const target = r === c ? 1 : 0;
      assert.ok(Math.abs(UtU[r * 3 + c] - target) < 1e-4);
      assert.ok(Math.abs(VtV[r * 3 + c] - target) < 1e-4);
    }
  }
});

test('Snow hardening clamp and sand Drucker-Prager projection preserve physical bounds', () => {
  const snow = clampSnowSingularValues([0.85, 1.0, 1.12], 0.025, 0.0075);
  assert.ok(snow.clamped[0] >= 0.975 - 1e-9);
  assert.ok(snow.clamped[2] <= 1.0075 + 1e-9);
  assert.ok(snow.jpRatio > 0.9 && snow.jpRatio < 1.1);

  const tensionSand = projectSandSingularValues([1.15, 1.1, 1.05]);
  assert.equal(tensionSand.yielded, true);
  assert.deepEqual(tensionSand.projected, [1, 1, 1]);

  const shearSand = projectSandSingularValues([0.65, 0.95, 1.02], 32);
  assert.equal(shearSand.yielded, true);
  assert.ok(shearSand.projected.every(v => v > 0 && Number.isFinite(v)));
});

test('All MPM presets stay strictly inside simulation box bounds', () => {
  for (const preset of ['snow', 'sand', 'jelly']) {
    const { posJp } = generateMpmParticles(preset);
    assert.equal(posJp.length, PARTICLE_COUNT * 4);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const x = posJp[i * 4];
      const y = posJp[i * 4 + 1];
      const z = posJp[i * 4 + 2];
      assert.ok(x > 0.05 && x < WORLD_X - 0.05);
      assert.ok(y > 0.05 && y < WORLD_Y - 0.05);
      assert.ok(z > 0.05 && z < WORLD_Z - 0.05);
    }
  }
});
