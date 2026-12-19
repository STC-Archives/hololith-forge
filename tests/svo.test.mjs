import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SVO_DEPTH,
  SVO_SIZE,
  SVO_VOXEL_CAPACITY,
  VoxelMat,
  buildOctreeFromVoxels,
  buildPresetOctree,
  createEmptyOctree,
  isInternalNode,
  isLeafNode,
  packInternalNode,
  packLeafNode,
  packMaterialLeaf,
  unpackChildMask,
  unpackFirstChild,
  unpackLeaf,
} from '../src/svo/octree.ts';

test('SVO 32-bit node packing separates internal child masks from solid leaf payloads', () => {
  const internal = packInternalNode(0b1010_0101, 123456);
  assert.equal(isInternalNode(internal), true);
  assert.equal(isLeafNode(internal), false);
  assert.equal(unpackChildMask(internal), 0b1010_0101);
  assert.equal(unpackFirstChild(internal), 123456);

  // High firstChild index near 24-bit limit stays unsigned
  const highInternal = packInternalNode(0xff, 0x00fffffe);
  assert.equal(unpackChildMask(highInternal), 0xff);
  assert.equal(unpackFirstChild(highInternal), 0x00fffffe);

  const leaf = packLeafNode(VoxelMat.Gold, 60, 46, 19, 2);
  assert.equal(isInternalNode(leaf), false);
  assert.equal(isLeafNode(leaf), true);
  assert.equal(unpackChildMask(leaf), 0);
  const decoded = unpackLeaf(leaf);
  assert.equal(decoded.matId, VoxelMat.Gold);
  assert.ok(Math.abs(decoded.r - 60 / 63) < 1e-6);
  assert.ok(Math.abs(decoded.g - 46 / 63) < 1e-6);
  assert.ok(Math.abs(decoded.b - 19 / 63) < 1e-6);
  assert.equal(decoded.flags, 2);
});

test('Empty, homogeneous solid, and single-voxel octrees compress to exact theoretical node counts', () => {
  // Empty octree
  const empty = createEmptyOctree();
  assert.equal(empty.voxelCount, 0);
  assert.equal(empty.nodes[0], 0);
  assert.equal(empty.querySVO(64, 64, 64).leaf, 0);
  assert.equal(empty.raycastSVO([-10, 64, 64], [1, 0, 0]), null);

  // Fully homogeneous 128³ solid volume collapses to 1 single root leaf!
  const solidLeaf = packMaterialLeaf(VoxelMat.Sandstone);
  const fullGrid = new Uint32Array(SVO_VOXEL_CAPACITY).fill(solidLeaf);
  const full = buildOctreeFromVoxels(fullGrid);
  assert.equal(full.voxelCount, SVO_VOXEL_CAPACITY);
  assert.equal(full.nodeCount, 1);
  assert.equal(full.nodes[0], solidLeaf);
  const qFull = full.querySVO(17, 99, 42);
  assert.equal(qFull.leaf, solidLeaf);
  assert.equal(qFull.depth, 0);

  // Single voxel at (37, 81, 105) produces exactly 1 leaf + 7 internal nodes along depth-7 path
  const singleGrid = new Uint32Array(SVO_VOXEL_CAPACITY);
  const lantern = packMaterialLeaf(VoxelMat.AmberLantern);
  singleGrid[(105 << 14) | (81 << 7) | 37] = lantern;
  const single = buildOctreeFromVoxels(singleGrid);
  assert.equal(single.voxelCount, 1);
  assert.equal(single.nodeCount, SVO_DEPTH + 1);
  assert.equal(single.internalCount, SVO_DEPTH);
  assert.equal(single.leafCount, 1);
  const qHit = single.querySVO(37, 81, 105);
  assert.equal(qHit.leaf, lantern);
  assert.equal(qHit.depth, SVO_DEPTH);
  assert.equal(single.querySVO(36, 81, 105).leaf, 0);
});

test('All 3 architectural presets build compact SVOs and point queries match dense grid', () => {
  for (const preset of ['citadel', 'temple', 'garden']) {
    const octree = buildPresetOctree(preset);
    assert.ok(octree.voxelCount > 50_000, `${preset} voxelCount=${octree.voxelCount} too small`);
    assert.ok(octree.nodeCount < octree.voxelCount, `${preset} should compress nodes (${octree.nodeCount}) below voxels (${octree.voxelCount})`);
    assert.ok(octree.nodeCount < 500_000, `${preset} nodeCount=${octree.nodeCount} too large`);

    // Verify 2,000 pseudo-random voxel coordinates match 100% between dense grid & packed SVO
    let seed = 0x1234567;
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed & 0x7f;
    };
    for (let i = 0; i < 2000; i++) {
      const x = next(), y = next(), z = next();
      const expected = octree.getVoxel(x, y, z);
      const actual = octree.querySVO(x, y, z).leaf;
      assert.equal(actual, expected, `${preset} mismatch at (${x},${y},${z})`);
    }
  }
});

test('CPU hierarchical SVO raycast agrees with brute-force 3D grid DDA across angled and axis rays', () => {
  const octree = buildPresetOctree('citadel');
  const rays = [
    // Diagonal camera rays from all 8 octants looking toward center (64, 52, 64)
    [[165, 110, 170], [-101, -58, -106]],
    [[-45, 105, 165], [109, -53, -101]],
    [[175, 95, -40], [-111, -43, 104]],
    [[-38, 120, -42], [102, -68, 106]],
    // Low grazing rays and high top-down rays
    [[64, 180, 64.3], [0.02, -1, -0.015]],
    [[-20, 42.3, 64.23], [1, 0.01, -0.02]],
    [[150, 74.7, 44.3], [-1, 0, 0]],
    // Ray starting inside empty air inside the bounding box
    [[10, 80, 10], [0.7, -0.35, 0.62]],
    // Miss ray skimming above the spire
    [[-20, 132, 64], [1, 0.05, 0]],
  ];

  // Add 40 pseudo-random rays aimed across the volume
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let i = 0; i < 40; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = 0.25 + rand() * 1.1;
    const r = 130;
    const ro = [64 + Math.cos(theta) * Math.sin(phi) * r, 50 + Math.cos(phi) * r, 64 + Math.sin(theta) * Math.sin(phi) * r];
    const tx = 20 + rand() * 88;
    const ty = 10 + rand() * 96;
    const tz = 20 + rand() * 88;
    rays.push([ro, [tx - ro[0], ty - ro[1], tz - ro[2]]]);
  }

  let hits = 0;
  for (const [ro, rawRd] of rays) {
    const len = Math.hypot(rawRd[0], rawRd[1], rawRd[2]);
    const rd = [rawRd[0] / len, rawRd[1] / len, rawRd[2] / len];
    const svoHit = octree.raycastSVO(ro, rd);
    const ddaHit = octree.raycastGridDDA(ro, rd);

    assert.equal(Boolean(svoHit), Boolean(ddaHit), `hit/miss disagreement for ro=${ro} rd=${rd}`);
    if (svoHit && ddaHit) {
      hits++;
      assert.deepEqual(svoHit.voxel, ddaHit.voxel, `voxel mismatch for ro=${ro}`);
      assert.deepEqual(svoHit.normal, ddaHit.normal, `normal mismatch for ro=${ro}`);
      assert.equal(svoHit.leaf, ddaHit.leaf, `leaf mismatch for ro=${ro}`);
      assert.ok(Math.abs(svoHit.t - ddaHit.t) < 1e-3, `t mismatch svo=${svoHit.t} dda=${ddaHit.t}`);
    }
  }
  assert.ok(hits >= 30, `expected at least 30 hits, got ${hits}`);
});

test('Spherical voxel carving incrementally updates SVO nodes and undo restores exact state', () => {
  const octree = buildPresetOctree('temple');
  const initialVoxels = octree.voxelCount;
  const initialNodes = octree.nodeCount;

  // Raycast to find a solid surface voxel on the temple platform/colonnade
  const ro = [165, 85, 165];
  const rdLen = Math.hypot(-101, -35, -101);
  const rd = [-101 / rdLen, -35 / rdLen, -101 / rdLen];
  const hitBefore = octree.raycastSVO(ro, rd);
  assert.ok(hitBefore, 'initial temple ray should hit');

  const [cx, cy, cz] = hitBefore.pos;
  const carved = octree.carveSphere(cx, cy, cz, 8);
  assert.ok(carved.removed > 100, `expected crater to remove >100 voxels, got ${carved.removed}`);
  assert.ok(carved.patch && carved.upload);
  assert.equal(octree.voxelCount, initialVoxels - carved.removed);
  assert.ok(carved.upload.ranges.length >= 1);

  // Center of carved crater is now empty in both dense grid and packed SVO
  const vox = hitBefore.voxel;
  assert.equal(octree.getVoxel(vox[0], vox[1], vox[2]), 0);
  assert.equal(octree.querySVO(vox[0], vox[1], vox[2]).leaf, 0);

  // Raycast after carve agrees with DDA and travels deeper (or misses)
  const hitAfter = octree.raycastSVO(ro, rd);
  const ddaAfter = octree.raycastGridDDA(ro, rd);
  assert.equal(Boolean(hitAfter), Boolean(ddaAfter));
  if (hitAfter && ddaAfter) {
    assert.ok(hitAfter.t > hitBefore.t + 1.0, 'carved crater should let ray pass deeper');
    assert.deepEqual(hitAfter.voxel, ddaAfter.voxel);
    assert.deepEqual(hitAfter.normal, ddaAfter.normal);
  }

  // Undo restores exact voxel count, node count, and raycast hit
  const restoreUpload = octree.restorePatch(carved.patch);
  assert.ok(restoreUpload.ranges.length >= 1);
  assert.equal(octree.voxelCount, initialVoxels);
  assert.equal(octree.nodeCount, initialNodes);
  const hitRestored = octree.raycastSVO(ro, rd);
  assert.ok(hitRestored);
  assert.deepEqual(hitRestored.voxel, hitBefore.voxel);
  assert.equal(hitRestored.leaf, hitBefore.leaf);
});
