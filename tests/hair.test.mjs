import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLLIDERS,
  HEAD_CENTER,
  HEAD_RADIUS,
  POINTS_PER_STRAND,
  SEGMENTS_PER_STRAND,
  STRAND_COUNT,
  TOTAL_VERTICES,
  buildOrthonormalFrame,
  evaluateMarschner,
  generateHairStrands,
  parallelTransportFrame,
  projectBendingStep,
  projectDistanceConstraint,
  resolveSegmentCollider,
  resolveSphereCollision,
  vecDot,
  vecLen,
} from '../src/hair/strands.ts';

test('All hair presets initialize deterministic strands with pinned scalp roots and collider clearance', () => {
  for (const preset of ['silk', 'curls', 'plume']) {
    const a = generateHairStrands(preset);
    const b = generateHairStrands(preset);
    assert.equal(a.positions.length, TOTAL_VERTICES * 4);
    assert.equal(a.prevPositions.length, TOTAL_VERTICES * 4);
    assert.equal(a.restLocal.length, TOTAL_VERTICES * 4);
    assert.equal(a.rootFrames.length, STRAND_COUNT * 8);
    assert.equal(a.strandMeta.length, STRAND_COUNT * 4);

    // Deterministic reproducibility
    assert.equal(a.positions[0], b.positions[0]);
    assert.equal(a.positions[a.positions.length - 2], b.positions[b.positions.length - 2]);

    for (let s = 0; s < STRAND_COUNT; s++) {
      const base = s * POINTS_PER_STRAND;
      const r0 = base * 4;
      const rx = a.positions[r0];
      const ry = a.positions[r0 + 1];
      const rz = a.positions[r0 + 2];

      // Root pinned (invMass == 0) on scalp surface
      assert.equal(a.positions[r0 + 3], 0);
      const scalpDist = Math.hypot(rx - HEAD_CENTER[0], ry - HEAD_CENTER[1], rz - HEAD_CENTER[2]);
      assert.ok(Math.abs(scalpDist - (HEAD_RADIUS + 0.005)) < 1e-3, `${preset} root ${s} scalpDist=${scalpDist}`);

      // Verify Cosserat local-frame rest pose round-trip & collider clearance
      let frame = {
        t: [a.rootFrames[s * 8 + 0], a.rootFrames[s * 8 + 1], a.rootFrames[s * 8 + 2]],
        n: [a.rootFrames[s * 8 + 4], a.rootFrames[s * 8 + 5], a.rootFrames[s * 8 + 6]],
        b: [0, 0, 0],
      };
      frame.b = [
        frame.t[1] * frame.n[2] - frame.t[2] * frame.n[1],
        frame.t[2] * frame.n[0] - frame.t[0] * frame.n[2],
        frame.t[0] * frame.n[1] - frame.t[1] * frame.n[0],
      ];

      let recon = [rx, ry, rz];
      for (let i = 1; i < POINTS_PER_STRAND; i++) {
        const vi = (base + i) * 4;
        const px = a.positions[vi];
        const py = a.positions[vi + 1];
        const pz = a.positions[vi + 2];
        assert.ok(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz));
        assert.ok(a.positions[vi + 3] > 0, 'non-root vertex should have positive invMass');

        const pPrev = (base + i - 1) * 4;
        const segLen = Math.hypot(px - a.positions[pPrev], py - a.positions[pPrev + 1], pz - a.positions[pPrev + 2]);
        const restL = a.prevPositions[vi + 3];
        assert.ok(Math.abs(segLen - restL) < 1e-4, `${preset} restLen mismatch: ${segLen} vs ${restL}`);

        // Outside primary head collider
        const headDist = Math.hypot(px - HEAD_CENTER[0], py - HEAD_CENTER[1], pz - HEAD_CENTER[2]);
        assert.ok(headDist >= HEAD_RADIUS - 1e-4, `${preset} vertex penetrates head: ${headDist}`);

        // Local-frame reconstruction matches initial position
        const lx = a.restLocal[vi];
        const ly = a.restLocal[vi + 1];
        const lz = a.restLocal[vi + 2];
        const nextRecon = [
          recon[0] + frame.t[0] * lx + frame.n[0] * ly + frame.b[0] * lz,
          recon[1] + frame.t[1] * lx + frame.n[1] * ly + frame.b[1] * lz,
          recon[2] + frame.t[2] * lx + frame.n[2] * ly + frame.b[2] * lz,
        ];
        const err = Math.hypot(nextRecon[0] - px, nextRecon[1] - py, nextRecon[2] - pz);
        assert.ok(err < 1e-4, `${preset} frame reconstruction error ${err}`);
        frame = parallelTransportFrame(frame.t, frame.n, [
          nextRecon[0] - recon[0],
          nextRecon[1] - recon[1],
          nextRecon[2] - recon[2],
        ]);
        recon = nextRecon;
      }
    }
  }
});

test('XPBD distance constraint preserves rest length and keeps root strictly pinned', () => {
  const root = [0.2, 0.78, -0.1];
  const child = [0.2, 0.55, 0.05];
  const restLen = 0.095;

  const [newRoot, newChild] = projectDistanceConstraint(root, child, restLen, 0, 1);
  assert.deepEqual(newRoot, root);
  const dPinned = Math.hypot(newChild[0] - newRoot[0], newChild[1] - newRoot[1], newChild[2] - newRoot[2]);
  assert.ok(Math.abs(dPinned - restLen) < 1e-12);

  // Equal inverse masses split correction symmetrically
  const pA = [0, 0, 0];
  const pB = [0.3, 0, 0];
  const [nA, nB] = projectDistanceConstraint(pA, pB, 0.1, 1, 1);
  assert.ok(Math.abs(nA[0] - 0.1) < 1e-12);
  assert.ok(Math.abs(nB[0] - 0.2) < 1e-12);
  assert.ok(Math.abs(nB[0] - nA[0] - 0.1) < 1e-12);
});

test('Cosserat bending step and parallel transport preserve orthonormality and restore curvature', () => {
  let frame = buildOrthonormalFrame([0, -1, 0]);
  const dirs = [
    [0.3, -0.9, 0.2],
    [0.7, -0.5, 0.4],
    [0.1, 0.4, 0.9],
    [-0.6, 0.6, 0.5],
  ];
  for (const d of dirs) {
    frame = parallelTransportFrame(frame.t, frame.n, d);
    assert.ok(Math.abs(vecLen(frame.t) - 1) < 1e-6);
    assert.ok(Math.abs(vecLen(frame.n) - 1) < 1e-6);
    assert.ok(Math.abs(vecLen(frame.b) - 1) < 1e-6);
    assert.ok(Math.abs(vecDot(frame.t, frame.n)) < 1e-6);
    assert.ok(Math.abs(vecDot(frame.t, frame.b)) < 1e-6);
    assert.ok(Math.abs(vecDot(frame.n, frame.b)) < 1e-6);
  }

  const prev = [0, 0, 0];
  const localRest = [0.08, 0.04, 0.0];
  const bent = [0.09, -0.05, 0.02];
  const restoredHalf = projectBendingStep(prev, bent, frame.t, frame.n, frame.b, localRest, 0.5);
  const restoredFull = projectBendingStep(prev, bent, frame.t, frame.n, frame.b, localRest, 1.0);
  const distBefore = Math.hypot(bent[0] - restoredFull[0], bent[1] - restoredFull[1], bent[2] - restoredFull[2]);
  const distAfter = Math.hypot(
    restoredHalf[0] - restoredFull[0],
    restoredHalf[1] - restoredFull[1],
    restoredHalf[2] - restoredFull[2],
  );
  assert.ok(Math.abs(distAfter - distBefore * 0.5) < 1e-12);
});

test('Sphere and segment collider resolution keep vertices outside head while preserving rest length', () => {
  const c = COLLIDERS[0].center;
  const r = COLLIDERS[0].radius;
  const inside = [c[0] + 0.1, c[1] + 0.12, c[2] - 0.05];
  const pushed = resolveSphereCollision(inside, c, r);
  const dOut = Math.hypot(pushed[0] - c[0], pushed[1] - c[1], pushed[2] - c[2]);
  assert.ok(Math.abs(dOut - r) < 1e-9);

  // Segment starting on head surface attempting to penetrate inward
  const prev = [c[0], c[1] + r + 0.004, c[2]];
  const restLen = 0.08;
  const penetrating = [c[0] + 0.05, c[1] + r - 0.05, c[2]];
  const resolved = resolveSegmentCollider(prev, penetrating, restLen, c, r);
  const sphereDist = Math.hypot(resolved[0] - c[0], resolved[1] - c[1], resolved[2] - c[2]);
  const segDist = Math.hypot(resolved[0] - prev[0], resolved[1] - prev[1], resolved[2] - prev[2]);
  assert.ok(sphereDist >= r - 1e-6, `sphereDist ${sphereDist} < ${r}`);
  assert.ok(Math.abs(segDist - restLen) < 1e-3, `segDist ${segDist} vs ${restLen}`);
});

test('Marschner R/TT/TRT lobes have opposite cuticle shifts, correct azimuthal peaks, and bounded energy', () => {
  const T = [0, -1, 0]; // root -> tip pointing down
  const baseColor = [0.68, 0.34, 0.10]; // warm amber chestnut
  const roughness = 0.20;
  const shift = 0.085;

  // 1) Longitudinal sweep with phi = 0 (front-lit): verify R peaks near -shift and TRT peaks near +1.5*shift
  let bestRThetaH = 0;
  let maxR = -1;
  let bestTrtThetaH = 0;
  let maxTrt = -1;
  const thetaD = 0.18;
  for (let i = -80; i <= 80; i++) {
    const thetaH = (i / 80) * 0.9;
    const thetaI = thetaH - thetaD;
    const thetaR = thetaH + thetaD;
    const L = [0, -Math.sin(thetaI), Math.cos(thetaI)];
    const V = [0, -Math.sin(thetaR), Math.cos(thetaR)];
    const m = evaluateMarschner(T, L, V, baseColor, roughness, shift);

    assert.ok(m.r.every(v => Number.isFinite(v) && v >= 0 && v <= 2.0));
    assert.ok(m.tt.every(v => Number.isFinite(v) && v >= 0 && v <= 2.0));
    assert.ok(m.trt.every(v => Number.isFinite(v) && v >= 0 && v <= 2.0));

    if (m.r[0] > maxR) {
      maxR = m.r[0];
      bestRThetaH = thetaH;
    }
    if (m.trt[0] > maxTrt) {
      maxTrt = m.trt[0];
      bestTrtThetaH = thetaH;
    }
  }
  assert.ok(Math.abs(bestRThetaH - (-shift)) < 0.03, `R peak at ${bestRThetaH}, expected ${-shift}`);
  assert.ok(Math.abs(bestTrtThetaH - (1.5 * shift)) < 0.03, `TRT peak at ${bestTrtThetaH}, expected ${1.5 * shift}`);
  assert.ok(bestRThetaH < 0 && bestTrtThetaH > 0, 'R and TRT must shift to opposite sides of thetaH=0');

  // 2) Azimuthal sweep at thetaI = thetaR = 0: R peaks at phi = 0 (front), TT peaks at phi = PI (backlit)
  const front = evaluateMarschner(T, [0, 0, 1], [0, 0, 1], baseColor, roughness, shift);
  const side = evaluateMarschner(T, [1, 0, 0], [0, 0, 1], baseColor, roughness, shift);
  const back = evaluateMarschner(T, [0, 0, -1], [0, 0, 1], baseColor, roughness, shift);

  assert.ok(front.r[0] > side.r[0] && side.r[0] > back.r[0], 'R should peak at front reflection (phi=0)');
  assert.ok(back.tt[0] > side.tt[0] && back.tt[0] > front.tt[0] * 10, 'TT should peak strongly at backlighting (phi=PI)');

  // 3) Spectral coloration: R is achromatic dielectric, TRT is strongly hair-colored
  assert.equal(front.r[0], front.r[1]);
  assert.equal(front.r[1], front.r[2]);
  assert.ok(front.trt[0] > front.trt[1] && front.trt[1] > front.trt[2]);
  // Double absorption makes TRT red/blue ratio higher than baseColor red/blue ratio
  const baseRatio = baseColor[0] / baseColor[2];
  const trtRatio = front.trt[0] / front.trt[2];
  assert.ok(trtRatio > baseRatio * 1.4, `TRT should be more saturated than base (${trtRatio} vs ${baseRatio})`);

  // Verify segment count consistency
  assert.equal(SEGMENTS_PER_STRAND, POINTS_PER_STRAND - 1);
});
