import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cauchyIOR,
  fresnelDielectric,
  OPTICAL_MATERIALS,
  prismDeviationAngle,
  snellRefract,
  wavelengthToLinearRGB,
} from '../src/spectral/optics.ts';

test('Cauchy dispersion strictly decreases with wavelength and collapses when scale is zero', () => {
  const { baseIor, dispersionB } = OPTICAL_MATERIALS.prism;
  const nViolet = cauchyIOR(400, baseIor, dispersionB, 1.0);
  const nGreen = cauchyIOR(532, baseIor, dispersionB, 1.0);
  const nRed = cauchyIOR(680, baseIor, dispersionB, 1.0);
  assert.ok(nViolet > nGreen && nGreen > nRed && nRed > baseIor);

  assert.equal(cauchyIOR(400, baseIor, dispersionB, 0), baseIor);
  assert.equal(cauchyIOR(680, baseIor, dispersionB, 0), baseIor);
});

test('Snell refraction and Fresnel satisfy total internal reflection and grazing limits', () => {
  const glassToAir = 1.5;
  const normal = [0, 1, 0];
  // Below critical angle (~41.8 deg): refracts
  const steep = [Math.sin(0.3), -Math.cos(0.3), 0];
  const r = snellRefract(steep, normal, glassToAir);
  assert.ok(r !== null);
  assert.ok(Math.abs(Math.hypot(r[0], r[1], r[2]) - 1) < 1e-12);
  // Above critical angle: TIR
  const shallow = [Math.sin(0.95), -Math.cos(0.95), 0];
  assert.equal(snellRefract(shallow, normal, glassToAir), null);
  assert.equal(fresnelDielectric(Math.cos(0.95), 1.5, 1.0), 1);

  // Normal incidence reflectance for n=1.5 is ((0.5/2.5)^2) = 0.04
  assert.ok(Math.abs(fresnelDielectric(1.0, 1.0, 1.5) - 0.04) < 1e-12);
});

test('CIE 1931 spectral fit gives dominant B/G/R primaries and prism deviates blue more than red', () => {
  const blue = wavelengthToLinearRGB(450);
  const green = wavelengthToLinearRGB(540);
  const red = wavelengthToLinearRGB(640);
  assert.ok(blue[2] > blue[0] && blue[2] > blue[1]);
  assert.ok(green[1] > green[0] && green[1] > green[2]);
  assert.ok(red[0] > red[1] && red[0] > red[2]);

  const apex = Math.PI / 3;
  const inc = (48 * Math.PI) / 180;
  const dBlue = prismDeviationAngle(apex, inc, cauchyIOR(430, 1.52, 0.026, 1.4));
  const dRed = prismDeviationAngle(apex, inc, cauchyIOR(660, 1.52, 0.026, 1.4));
  assert.ok(dBlue !== null && dRed !== null);
  assert.ok(dBlue > dRed, `expected blue deviation ${dBlue} > red ${dRed}`);
});
