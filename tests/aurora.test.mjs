import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AURORA_BASE_KM,
  AURORA_TOP_KM,
  EARTH_RADIUS_KM,
  limbPathFactor,
  shellDistance,
  spectralWeights,
} from '../src/aurora/atmosphere.ts';

test('spherical atmospheric shell intersection matches exact zenith altitude and exhibits van Rhijn limb brightening', () => {
  const zenithBase = shellDistance(1, AURORA_BASE_KM);
  const zenithTop = shellDistance(1, AURORA_TOP_KM);
  assert.ok(Math.abs(zenithBase - AURORA_BASE_KM) < 1e-6);
  assert.ok(Math.abs(zenithTop - AURORA_TOP_KM) < 1e-6);

  // Horizon tangent distance sqrt(2*R*h + h^2)
  const horizonBase = shellDistance(0, AURORA_BASE_KM);
  const exactHorizon = Math.sqrt(2 * EARTH_RADIUS_KM * AURORA_BASE_KM + AURORA_BASE_KM ** 2);
  assert.ok(Math.abs(horizonBase - exactHorizon) < 1e-6);

  // Limb path factor increases monotonically toward the horizon
  const fZenith = limbPathFactor(1);
  const fMid = limbPathFactor(0.35);
  const fLow = limbPathFactor(0.08);
  assert.ok(Math.abs(fZenith - 1) < 1e-6);
  assert.ok(fMid > fZenith && fLow > fMid * 1.5, `expected strong limb brightening: ${fZenith}, ${fMid}, ${fLow}`);
});

test('auroral emission transitions stack vertically by altitude (N2+ < O 557.7 nm < O 630.0 nm)', () => {
  // Collisional quenching suppresses emission below 92 km
  const low = spectralWeights(88);
  assert.equal(low.n2, 0);
  assert.equal(low.oGreen, 0);
  assert.equal(low.oRed, 0);

  const skirt = spectralWeights(102);
  const main = spectralWeights(124);
  const canopy = spectralWeights(218);

  assert.ok(skirt.n2 > main.n2 && main.n2 > canopy.n2, 'N2+ should peak at the lower skirt');
  assert.ok(main.oGreen > skirt.oGreen && main.oGreen > canopy.oGreen, 'O 557.7 nm should peak in the main green curtain');
  assert.ok(canopy.oRed > main.oRed && main.oRed > skirt.oRed, 'O 630.0 nm should peak in the upper red canopy');
});
