import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTerrainFields,
  cpuErosionStep,
  createCpuErosionState,
  defaults,
  HEIGHT_SCALE,
  PRESET_CONFIGS,
  raycastHeightfield,
  sampleInitialTerrain,
  sampleSlope,
  slopeScaleForGrid,
  talusThreshold,
} from '../src/erosion/terrain.ts';

test('all three geomorphological presets generate distinct, valid, deterministic fields', () => {
  const presets = ['alpine', 'caldera', 'plateau'];
  for (const preset of presets) {
    const cfg = PRESET_CONFIGS[preset];
    const p = defaults(preset);
    assert.equal(p.preset, preset);
    assert.ok(cfg.label.length > 0);

    const a = buildTerrainFields(preset, 64, 64);
    const b = buildTerrainFields(preset, 64, 64);
    assert.ok(a.minHeight >= 0 && a.maxHeight <= 1.0, `${preset} height out of [0,1]`);
    assert.ok(a.maxHeight - a.minHeight > 0.35, `${preset} relief too flat: ${a.maxHeight - a.minHeight}`);
    for (let k = 0; k < a.height.length; k++) {
      assert.equal(a.height[k], b.height[k], `${preset} must be deterministic`);
      assert.ok(Number.isFinite(a.height[k]) && Number.isFinite(a.water[k]));
    }
  }

  // Caldera must have a central bowl lower than its surrounding rim and seeded crater lake water
  const center = sampleInitialTerrain('caldera', 0.5, 0.5);
  const rim = sampleInitialTerrain('caldera', 0.5 + 0.17, 0.5);
  assert.ok(rim.height > center.height + 0.08, `caldera rim (${rim.height}) must rise above crater floor (${center.height})`);
  assert.ok(center.water > 0.02, `caldera crater must hold initial lake water, got ${center.water}`);
});

test('central-difference slope and talus threshold match physical ramp geometry', () => {
  const nx = 32;
  const ny = 32;
  const slopeScale = slopeScaleForGrid(nx);
  const ramp = new Float32Array(nx * ny);
  // Construct exact 45-degree ramp in world space: dh/dx_cell = 1 / slopeScale
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      ramp[y * nx + x] = 0.2 + x / slopeScale;
    }
  }
  const s = sampleSlope(ramp, nx, ny, 16, 16, slopeScale);
  assert.ok(Math.abs(s.dhdx - 1.0) < 1e-4, `expected dhdx=1.0, got ${s.dhdx}`);
  assert.ok(Math.abs(s.dhdy) < 1e-6, `expected dhdy=0, got ${s.dhdy}`);
  assert.ok(Math.abs(s.sinAlpha - Math.SQRT1_2) < 1e-4, `expected sin(45°), got ${s.sinAlpha}`);

  const flat = new Float32Array(nx * ny).fill(0.5);
  const sf = sampleSlope(flat, nx, ny, 16, 16, slopeScale);
  assert.ok(sf.sinAlpha > 0 && sf.sinAlpha <= 0.02, 'flat terrain must clamp to positive MIN_SLOPE');

  const t45 = talusThreshold(45, nx);
  assert.ok(Math.abs(t45 - 1 / slopeScale) < 1e-6, 'talus threshold at 45° must equal 1/slopeScale');
});

test('closed-domain hydraulic + thermal erosion strictly conserves water and solid mass (bedrock + sediment)', () => {
  const nx = 48;
  const ny = 48;
  let state = createCpuErosionState('caldera', nx, ny);
  // Add an extra localized water mound on the slope so strong runoff occurs
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const k = y * nx + x;
      const dx = x - 18;
      const dy = y - 20;
      state.water[k] += 0.08 * Math.exp(-(dx * dx + dy * dy) / 22);
    }
  }

  const sum = (arr) => arr.reduce((acc, v) => acc + v, 0);
  const initialWater = sum(state.water);
  const initialSolid = sum(state.height) + sum(state.sediment);

  for (let s = 0; s < 20; s++) {
    state = cpuErosionStep(state, {
      rainRate: 0,
      evaporation: 0,
      erosionStrength: 1.4,
      thermalRate: 0.5,
      openBoundary: false,
    });
  }

  const finalWater = sum(state.water);
  const finalSolid = sum(state.height) + sum(state.sediment);
  const finalSediment = sum(state.sediment);

  assert.ok(Math.abs(finalWater - initialWater) < 1e-4, `water conservation drift: ${Math.abs(finalWater - initialWater)}`);
  assert.ok(Math.abs(finalSolid - initialSolid) < 1e-4, `solid mass conservation drift: ${Math.abs(finalSolid - initialSolid)}`);
  assert.ok(finalSediment > 1e-4, `expected active sediment mobilization, got ${finalSediment}`);

  for (let k = 0; k < nx * ny; k++) {
    assert.ok(Number.isFinite(state.height[k]) && state.height[k] >= 0);
    assert.ok(Number.isFinite(state.water[k]) && state.water[k] >= 0);
    assert.ok(Number.isFinite(state.sediment[k]) && state.sediment[k] >= 0);
  }
});

test('thermal talus relaxation smooths supercritical cliffs while conserving bedrock volume', () => {
  const nx = 32;
  const ny = 32;
  let state = createCpuErosionState('alpine', nx, ny);
  state.water.fill(0);
  state.sediment.fill(0);
  // Build a sharp vertical cliff step exceeding the angle of repose
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      state.height[y * nx + x] = x < nx / 2 ? 0.8 : 0.2;
    }
  }
  const initialVol = state.height.reduce((a, b) => a + b, 0);
  const initialCliffJump = state.height[16 * nx + 15] - state.height[16 * nx + 16];

  for (let s = 0; s < 30; s++) {
    state = cpuErosionStep(state, {
      rainRate: 0,
      evaporation: 0,
      erosionStrength: 0,
      thermalRate: 0.9,
      talusAngleDeg: 35,
      openBoundary: false,
    });
  }

  const finalVol = state.height.reduce((a, b) => a + b, 0);
  const finalCliffJump = state.height[16 * nx + 15] - state.height[16 * nx + 16];
  assert.ok(Math.abs(finalVol - initialVol) < 1e-4, `thermal slippage volume drift: ${Math.abs(finalVol - initialVol)}`);
  assert.ok(finalCliffJump < initialCliffJump * 0.75, `cliff failed to relax: ${initialCliffJump} -> ${finalCliffJump}`);
});

test('raycastHeightfield intersects 3D terrain accurately', () => {
  const field = buildTerrainFields('alpine', 64, 64);
  const hit = raycastHeightfield([0, 12, 0], [0, -1, 0], field.height, 64, 64);
  assert.ok(hit !== null, 'vertical ray over terrain center must hit');
  assert.ok(Math.abs(hit.u - 0.5) < 0.02 && Math.abs(hit.v - 0.5) < 0.02);
  const centerSample = sampleInitialTerrain('alpine', 0.5, 0.5).height * HEIGHT_SCALE;
  assert.ok(Math.abs(hit.y - centerSample) < 0.2, `hit height ${hit.y} deviated from ${centerSample}`);
});
