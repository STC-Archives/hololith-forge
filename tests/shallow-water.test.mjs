import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBathymetryField,
  cpuShallowStep,
  gridSize,
  sampleBathymetry,
  stableTimeStep,
  waveSpeed,
} from '../src/shallow/bathymetry.ts';

test('shallow water wave speed slows over submerged shoals (Snell refraction) and preserves CFL', () => {
  const deepC = waveSpeed(1.0, 1.0);
  const shoalC = waveSpeed(1.0, 0.11);
  assert.ok(deepC / shoalC > 2.9, `expected strong refraction index > 2.9, got ${deepC / shoalC}`);
  const dt = stableTimeStep(1 / 256, 1.0, 1.0);
  assert.ok(dt * deepC * Math.SQRT2 < 1 / 256, 'CFL condition must hold');

  // Verify central shoal in archipelago is submerged (< 0) while volcanic islands emerge (> 0)
  const shoalBed = sampleBathymetry('archipelago', 0.48, 0.5, 1.6, 1.0);
  const deepBed = sampleBathymetry('archipelago', 0.1, 0.1, 1.6, 1.0);
  const islandBed = sampleBathymetry('archipelago', 0.61, 0.28, 1.6, 1.0);
  assert.ok(shoalBed < 0 && shoalBed > deepBed, `shoal (${shoalBed}) must be shallower than deep ocean (${deepBed})`);
  assert.ok(islandBed > 0, `island peak (${islandBed}) must rise above water`);
});

test('harbor preset creates twin diffraction slits flanked by dry breakwater walls', () => {
  const wallX = 0.5 - 0.06 / 1.6;
  const slitNorth = sampleBathymetry('harbor', wallX, 0.5 - 0.135, 1.6, 1.0);
  const slitSouth = sampleBathymetry('harbor', wallX, 0.5 + 0.135, 1.6, 1.0);
  const centerWall = sampleBathymetry('harbor', wallX, 0.5, 1.6, 1.0);
  assert.ok(slitNorth < -0.1, 'north diffraction slit must be wet');
  assert.ok(slitSouth < -0.1, 'south diffraction slit must be wet');
  assert.ok(centerWall > 0.1, 'central breakwater barrier must be dry');
});

test('staggered shallow-water solver conserves total mass and blocks flux across dry islands', () => {
  const [nx, ny] = gridSize(128, 96, 64);
  const bed = buildBathymetryField('archipelago', nx, ny, 1.0);
  let eta = new Float32Array(nx * ny);
  let u = new Float32Array(nx * ny);
  let v = new Float32Array(nx * ny);

  // Place a localized water mound over wet deep ocean
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (bed[k] < -0.05) {
        const dx = i - nx * 0.25, dy = j - ny * 0.5;
        eta[k] = 0.12 * Math.exp(-(dx * dx + dy * dy) / 14);
      }
    }
  }

  const sum = (arr) => arr.reduce((acc, x) => acc + x, 0);
  const initialMass = sum(eta);
  const dx = 1 / Math.min(nx, ny);
  const dt = stableTimeStep(dx, 1.0, 1.0);

  for (let step = 0; step < 12; step++) {
    ({ eta, u, v } = cpuShallowStep(nx, ny, bed, eta, u, v, dt, dx, 1.0, 0.0));
  }
  const finalMass = sum(eta);
  assert.ok(Math.abs(finalMass - initialMass) < 1e-4, `mass drift ${Math.abs(finalMass - initialMass)}`);

  // Dry island cells must retain exact zero elevation and zero adjacent flux
  for (let k = 0; k < nx * ny; k++) {
    if (bed[k] >= -1e-4) {
      assert.equal(eta[k], 0);
      assert.equal(u[k], 0);
      assert.equal(v[k], 0);
    }
  }
});
