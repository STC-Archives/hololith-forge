export const SVO_DEPTH = 7;
export const SVO_SIZE = 1 << SVO_DEPTH; // 128
export const SVO_VOXEL_CAPACITY = SVO_SIZE * SVO_SIZE * SVO_SIZE; // 2,097,152

const BRICK_DEPTH = 2;
const BRICK_GRID = 1 << BRICK_DEPTH; // 4
const BRICK_SIZE = SVO_SIZE >> BRICK_DEPTH; // 32
const BRICK_COUNT = BRICK_GRID * BRICK_GRID * BRICK_GRID; // 64
const TOP_HEADER_NODES = 1 + 8 + BRICK_COUNT; // 73
const BRICK_SLACK = 256;

export type SvoPreset = 'citadel' | 'temple' | 'garden';

export interface SvoPresetMeta {
  readonly label: string;
  readonly subtitle: string;
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly sunElevation: number;
  readonly exposure: number;
  readonly carveRadius: number;
}

export const SVO_PRESETS: Record<SvoPreset, SvoPresetMeta> = {
  citadel: {
    label: '微雕哥特圣堡',
    subtitle: 'Gothic Micro-Citadel',
    eye: [1.82, 1.06, 1.86],
    target: [0.0, 0.06, 0.0],
    sunElevation: 34,
    exposure: 0.98,
    carveRadius: 8,
  },
  temple: {
    label: '悬空千柱神庙',
    subtitle: 'Floating Colonnade Temple',
    eye: [1.62, 0.72, 1.66],
    target: [0.0, 0.04, 0.0],
    sunElevation: 28,
    exposure: 0.96,
    carveRadius: 8,
  },
  garden: {
    label: '立体像素园林',
    subtitle: 'Stepped Voxel Garden',
    eye: [1.54, 0.92, 1.56],
    target: [0.0, -0.06, 0.0],
    sunElevation: 38,
    exposure: 1.0,
    carveRadius: 7,
  },
};

export const VoxelMat = {
  Air: 0,
  Sandstone: 1,
  Marble: 2,
  Basalt: 3,
  Gold: 4,
  Foliage: 5,
  Timber: 6,
  Terracotta: 7,
  AmberLantern: 8,
  CyanCrystal: 9,
  Water: 10,
  MossStone: 11,
  Blossom: 12,
} as const;

export interface MaterialSpec {
  readonly name: string;
  readonly rgb: readonly [number, number, number];
  readonly roughness: number;
  readonly metallic: number;
  readonly emissive: number;
}

export const VOXEL_MATERIALS: readonly MaterialSpec[] = [
  { name: 'Air', rgb: [0, 0, 0], roughness: 1, metallic: 0, emissive: 0 },
  { name: 'Sandstone', rgb: [0.84, 0.71, 0.54], roughness: 0.84, metallic: 0.0, emissive: 0 },
  { name: 'Marble', rgb: [0.91, 0.88, 0.83], roughness: 0.55, metallic: 0.0, emissive: 0 },
  { name: 'Basalt', rgb: [0.24, 0.27, 0.34], roughness: 0.78, metallic: 0.05, emissive: 0 },
  { name: 'Gold', rgb: [0.94, 0.73, 0.30], roughness: 0.24, metallic: 0.92, emissive: 0 },
  { name: 'Foliage', rgb: [0.24, 0.57, 0.37], roughness: 0.88, metallic: 0.0, emissive: 0 },
  { name: 'Timber', rgb: [0.49, 0.30, 0.20], roughness: 0.76, metallic: 0.0, emissive: 0 },
  { name: 'Terracotta', rgb: [0.74, 0.30, 0.22], roughness: 0.72, metallic: 0.0, emissive: 0 },
  { name: 'AmberLantern', rgb: [1.0, 0.66, 0.24], roughness: 0.20, metallic: 0.0, emissive: 4.4 },
  { name: 'CyanCrystal', rgb: [0.28, 0.88, 1.0], roughness: 0.16, metallic: 0.1, emissive: 4.0 },
  { name: 'Water', rgb: [0.16, 0.45, 0.56], roughness: 0.10, metallic: 0.15, emissive: 0 },
  { name: 'MossStone', rgb: [0.44, 0.52, 0.37], roughness: 0.88, metallic: 0.0, emissive: 0 },
  { name: 'Blossom', rgb: [0.93, 0.62, 0.72], roughness: 0.85, metallic: 0.0, emissive: 0 },
];

// ---------------------------------------------------------------------------
// 32-bit SVO Node Packing
//   Internal node: bits 0..7 = childMask (1..255), bits 8..31 = firstChild (24b)
//   Solid leaf:    bits 0..7 = 0, bits 8..11 = matId (1..15),
//                  bits 12..17 = r6, bits 18..23 = g6, bits 24..29 = b6,
//                  bits 30..31 = flags (2b)
//   Empty root:    0u
// ---------------------------------------------------------------------------

export function packInternalNode(childMask: number, firstChild: number): number {
  return (((firstChild & 0x00ffffff) << 8) | (childMask & 0xff)) >>> 0;
}

export function packLeafNode(
  matId: number,
  r6: number,
  g6: number,
  b6: number,
  flags = 0,
): number {
  if (matId <= 0) return 0;
  return (
    ((matId & 0xf) << 8) |
    ((r6 & 0x3f) << 12) |
    ((g6 & 0x3f) << 18) |
    ((b6 & 0x3f) << 24) |
    ((flags & 0x3) << 30)
  ) >>> 0;
}

export function packMaterialLeaf(matId: number, tint = 1.0, flags = 0): number {
  if (matId <= 0) return 0;
  const spec = VOXEL_MATERIALS[matId] ?? VOXEL_MATERIALS[1];
  const r6 = Math.max(0, Math.min(63, Math.round(spec.rgb[0] * tint * 63)));
  const g6 = Math.max(0, Math.min(63, Math.round(spec.rgb[1] * tint * 63)));
  const b6 = Math.max(0, Math.min(63, Math.round(spec.rgb[2] * tint * 63)));
  return packLeafNode(matId, r6, g6, b6, flags);
}

export function unpackChildMask(node: number): number {
  return node & 0xff;
}

export function unpackFirstChild(node: number): number {
  return node >>> 8;
}

export function isInternalNode(node: number): boolean {
  return (node & 0xff) !== 0;
}

export function isLeafNode(node: number): boolean {
  return node !== 0 && (node & 0xff) === 0;
}

export function unpackLeaf(node: number) {
  return {
    matId: (node >>> 8) & 0xf,
    r: ((node >>> 12) & 0x3f) / 63,
    g: ((node >>> 18) & 0x3f) / 63,
    b: ((node >>> 24) & 0x3f) / 63,
    flags: (node >>> 30) & 0x3,
  };
}

function popcount8(mask: number): number {
  let v = mask & 0xff;
  v = v - ((v >>> 1) & 0x55);
  v = (v & 0x33) + ((v >>> 2) & 0x33);
  return ((v + (v >>> 4)) & 0x0f);
}

export interface SVOUploadRange {
  offset: number;
  length: number;
}

export interface SVOUploadPlan {
  fullUpload: boolean;
  ranges: SVOUploadRange[];
  bufferLength: number;
}

export interface CarvePatch {
  readonly indices: Uint32Array;
  readonly previous: Uint32Array;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly radius: number;
}

export interface SVOHit {
  t: number;
  pos: [number, number, number];
  voxel: [number, number, number];
  normal: [number, number, number];
  leaf: number;
  matId: number;
  depth: number;
  steps: number;
}

interface BrickRecord {
  root: number; // 0 = empty, leaf u32 = homogeneous solid, internal = childMask in low 8b (firstChild ignored)
  local: Uint32Array; // descendant nodes (depths 3..7), 0-based local indices
  localLen: number;
  offset: number; // offset inside SparseVoxelOctree.nodes
  capacity: number; // allocated capacity inside SparseVoxelOctree.nodes
  internalCount: number;
  leafCount: number;
}

// ---------------------------------------------------------------------------
// Sparse Voxel Octree (128³ depth-7 compacted flat u32 array + 64-brick updates)
// ---------------------------------------------------------------------------

export class SparseVoxelOctree {
  readonly size = SVO_SIZE;
  readonly depth = SVO_DEPTH;
  readonly voxels: Uint32Array;

  nodes: Uint32Array;
  bufferLength = TOP_HEADER_NODES;
  nodeCount = 1;
  voxelCount = 0;
  internalCount = 0;
  leafCount = 0;
  carveCount = 0;

  private readonly bricks: BrickRecord[] = [];
  // Scratch array for building one 32³ brick (max nodes in 32³ is < 38k; reuse across builds)
  private readonly scratch = new Uint32Array(42000);
  private scratchLen = 0;
  private scratchInternal = 0;
  private scratchLeaf = 0;

  constructor(voxels?: Uint32Array) {
    this.voxels = voxels ? new Uint32Array(voxels) : new Uint32Array(SVO_VOXEL_CAPACITY);
    this.nodes = new Uint32Array(4096);
    for (let i = 0; i < BRICK_COUNT; i++) {
      this.bricks.push({
        root: 0,
        local: new Uint32Array(0),
        localLen: 0,
        offset: 0,
        capacity: 0,
        internalCount: 0,
        leafCount: 0,
      });
    }
    this.rebuildAll();
  }

  getVoxel(x: number, y: number, z: number): number {
    if (x < 0 || x >= SVO_SIZE || y < 0 || y >= SVO_SIZE || z < 0 || z >= SVO_SIZE) return 0;
    return this.voxels[(z << 14) | (y << 7) | x];
  }

  /** Point query directly through the compacted flat GPU SVO node array. */
  querySVO(x: number, y: number, z: number): { leaf: number; depth: number } {
    if (x < 0 || x >= SVO_SIZE || y < 0 || y >= SVO_SIZE || z < 0 || z >= SVO_SIZE) {
      return { leaf: 0, depth: 0 };
    }
    let node = this.nodes[0];
    if (node === 0) return { leaf: 0, depth: 0 };
    if ((node & 0xff) === 0) return { leaf: node, depth: 0 };

    for (let d = 0; d < SVO_DEPTH; d++) {
      const bit = (SVO_DEPTH - 1) - d;
      const oct = (((x >>> bit) & 1) | (((y >>> bit) & 1) << 1) | (((z >>> bit) & 1) << 2));
      const mask = node & 0xff;
      if ((mask & (1 << oct)) === 0) {
        return { leaf: 0, depth: d + 1 };
      }
      const childOffset = popcount8(mask & ((1 << oct) - 1));
      node = this.nodes[(node >>> 8) + childOffset];
      if ((node & 0xff) === 0) {
        return { leaf: node, depth: d + 1 };
      }
    }
    return { leaf: node, depth: SVO_DEPTH };
  }

  rebuildAll(): SVOUploadPlan {
    let count = 0;
    const v = this.voxels;
    for (let i = 0; i < v.length; i++) {
      if (v[i] !== 0) count++;
    }
    this.voxelCount = count;

    for (let bz = 0; bz < BRICK_GRID; bz++) {
      for (let by = 0; by < BRICK_GRID; by++) {
        for (let bx = 0; bx < BRICK_GRID; bx++) {
          this.buildBrick(bx, by, bz);
        }
      }
    }
    return this.packAllBricks();
  }

  /** Carve a spherical crater in voxel coordinates [0..127] and incrementally update SVO. */
  carveSphere(cx: number, cy: number, cz: number, radius: number): {
    removed: number;
    patch: CarvePatch | null;
    upload: SVOUploadPlan | null;
  } {
    const r = Math.max(1, radius);
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(SVO_SIZE - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(SVO_SIZE - 1, Math.ceil(cy + r));
    const z0 = Math.max(0, Math.floor(cz - r));
    const z1 = Math.min(SVO_SIZE - 1, Math.ceil(cz + r));

    const savedIdx: number[] = [];
    const savedVal: number[] = [];
    const dirtyBricks = new Set<number>();
    const v = this.voxels;

    for (let z = z0; z <= z1; z++) {
      const dz = z + 0.5 - cz;
      const dz2 = dz * dz;
      const zOff = z << 14;
      const bz = z >>> 5;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cy;
        const dyz2 = dz2 + dy * dy;
        if (dyz2 > r2) continue;
        const yzOff = zOff | (y << 7);
        const by = y >>> 5;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx;
          if (dx * dx + dyz2 <= r2) {
            const idx = yzOff | x;
            const prev = v[idx];
            if (prev !== 0) {
              savedIdx.push(idx);
              savedVal.push(prev);
              v[idx] = 0;
              dirtyBricks.add((bz << 4) | (by << 2) | (x >>> 5));
            }
          }
        }
      }
    }

    if (savedIdx.length === 0) {
      return { removed: 0, patch: null, upload: null };
    }

    this.voxelCount -= savedIdx.length;
    this.carveCount++;
    const upload = this.updateDirtyBricks(dirtyBricks);
    const patch: CarvePatch = {
      indices: Uint32Array.from(savedIdx),
      previous: Uint32Array.from(savedVal),
      cx, cy, cz, radius: r,
    };
    return { removed: savedIdx.length, patch, upload };
  }

  /** Restore a previously carved patch and incrementally update affected SVO bricks. */
  restorePatch(patch: CarvePatch): SVOUploadPlan {
    const dirtyBricks = new Set<number>();
    const v = this.voxels;
    const { indices, previous } = patch;
    let restored = 0;
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (v[idx] === 0 && previous[i] !== 0) restored++;
      v[idx] = previous[i];
      const x = idx & 0x7f;
      const y = (idx >>> 7) & 0x7f;
      const z = (idx >>> 14) & 0x7f;
      dirtyBricks.add(((z >>> 5) << 4) | ((y >>> 5) << 2) | (x >>> 5));
    }
    this.voxelCount += restored;
    this.carveCount = Math.max(0, this.carveCount - 1);
    return this.updateDirtyBricks(dirtyBricks);
  }

  private buildBrick(bx: number, by: number, bz: number) {
    const bIdx = (bz << 4) | (by << 2) | bx;
    const brick = this.bricks[bIdx];
    this.scratchLen = 0;
    this.scratchInternal = 0;
    this.scratchLeaf = 0;

    const root = this.buildSubtree(bx * BRICK_SIZE, by * BRICK_SIZE, bz * BRICK_SIZE, BRICK_SIZE);
    brick.root = root;
    brick.localLen = this.scratchLen;
    brick.internalCount = this.scratchInternal;
    brick.leafCount = this.scratchLeaf;
    if (this.scratchLen === 0) {
      brick.local = new Uint32Array(0);
    } else {
      brick.local = this.scratch.slice(0, this.scratchLen);
    }
  }

  private buildSubtree(x0: number, y0: number, z0: number, size: number): number {
    if (size === 1) {
      const leaf = this.voxels[(z0 << 14) | (y0 << 7) | x0];
      if (leaf !== 0) this.scratchLeaf++;
      return leaf;
    }

    const half = size >>> 1;
    // Fast check if 2x2x2 leaf block
    if (half === 1) {
      const v = this.voxels;
      const c0 = v[(z0 << 14) | (y0 << 7) | x0];
      const c1 = v[(z0 << 14) | (y0 << 7) | (x0 + 1)];
      const c2 = v[(z0 << 14) | ((y0 + 1) << 7) | x0];
      const c3 = v[(z0 << 14) | ((y0 + 1) << 7) | (x0 + 1)];
      const c4 = v[((z0 + 1) << 14) | (y0 << 7) | x0];
      const c5 = v[((z0 + 1) << 14) | (y0 << 7) | (x0 + 1)];
      const c6 = v[((z0 + 1) << 14) | ((y0 + 1) << 7) | x0];
      const c7 = v[((z0 + 1) << 14) | ((y0 + 1) << 7) | (x0 + 1)];

      if ((c0 | c1 | c2 | c3 | c4 | c5 | c6 | c7) === 0) return 0;
      if (c0 !== 0 && c0 === c1 && c0 === c2 && c0 === c3 && c0 === c4 && c0 === c5 && c0 === c6 && c0 === c7) {
        this.scratchLeaf++;
        return c0;
      }

      let mask = 0;
      const firstChild = this.scratchLen;
      if (c0 !== 0) { mask |= 1; this.scratch[this.scratchLen++] = c0; this.scratchLeaf++; }
      if (c1 !== 0) { mask |= 2; this.scratch[this.scratchLen++] = c1; this.scratchLeaf++; }
      if (c2 !== 0) { mask |= 4; this.scratch[this.scratchLen++] = c2; this.scratchLeaf++; }
      if (c3 !== 0) { mask |= 8; this.scratch[this.scratchLen++] = c3; this.scratchLeaf++; }
      if (c4 !== 0) { mask |= 16; this.scratch[this.scratchLen++] = c4; this.scratchLeaf++; }
      if (c5 !== 0) { mask |= 32; this.scratch[this.scratchLen++] = c5; this.scratchLeaf++; }
      if (c6 !== 0) { mask |= 64; this.scratch[this.scratchLen++] = c6; this.scratchLeaf++; }
      if (c7 !== 0) { mask |= 128; this.scratch[this.scratchLen++] = c7; this.scratchLeaf++; }
      this.scratchInternal++;
      return packInternalNode(mask, firstChild);
    }

    const c0 = this.buildSubtree(x0, y0, z0, half);
    const c1 = this.buildSubtree(x0 + half, y0, z0, half);
    const c2 = this.buildSubtree(x0, y0 + half, z0, half);
    const c3 = this.buildSubtree(x0 + half, y0 + half, z0, half);
    const c4 = this.buildSubtree(x0, y0, z0 + half, half);
    const c5 = this.buildSubtree(x0 + half, y0, z0 + half, half);
    const c6 = this.buildSubtree(x0, y0 + half, z0 + half, half);
    const c7 = this.buildSubtree(x0 + half, y0 + half, z0 + half, half);

    if ((c0 | c1 | c2 | c3 | c4 | c5 | c6 | c7) === 0) return 0;

    // Homogeneous solid-leaf pruning: collapse 8 identical leaves into 1 parent leaf!
    if (
      (c0 & 0xff) === 0 && c0 !== 0 &&
      c0 === c1 && c0 === c2 && c0 === c3 && c0 === c4 && c0 === c5 && c0 === c6 && c0 === c7
    ) {
      this.scratchLeaf -= 7;
      return c0;
    }

    let mask = 0;
    const firstChild = this.scratchLen;
    if (c0 !== 0) { mask |= 1; this.scratch[this.scratchLen++] = c0; }
    if (c1 !== 0) { mask |= 2; this.scratch[this.scratchLen++] = c1; }
    if (c2 !== 0) { mask |= 4; this.scratch[this.scratchLen++] = c2; }
    if (c3 !== 0) { mask |= 8; this.scratch[this.scratchLen++] = c3; }
    if (c4 !== 0) { mask |= 16; this.scratch[this.scratchLen++] = c4; }
    if (c5 !== 0) { mask |= 32; this.scratch[this.scratchLen++] = c5; }
    if (c6 !== 0) { mask |= 64; this.scratch[this.scratchLen++] = c6; }
    if (c7 !== 0) { mask |= 128; this.scratch[this.scratchLen++] = c7; }
    this.scratchInternal++;
    return packInternalNode(mask, firstChild);
  }

  private relocateBrickIntoNodes(brick: BrickRecord) {
    const dst = this.nodes;
    const src = brick.local;
    const len = brick.localLen;
    const base = brick.offset;
    for (let i = 0; i < len; i++) {
      const val = src[i];
      if ((val & 0xff) !== 0) {
        dst[base + i] = (((((val >>> 8) + base) & 0x00ffffff) << 8) | (val & 0xff)) >>> 0;
      } else {
        dst[base + i] = val;
      }
    }
  }

  private packAllBricks(): SVOUploadPlan {
    let cursor = TOP_HEADER_NODES;
    for (let i = 0; i < BRICK_COUNT; i++) {
      const b = this.bricks[i];
      if (b.localLen > 0) {
        b.offset = cursor;
        b.capacity = b.localLen + BRICK_SLACK;
        cursor += b.capacity;
      } else {
        b.offset = 0;
        b.capacity = 0;
      }
    }

    if (this.nodes.length < cursor) {
      let nextCap = Math.max(4096, this.nodes.length);
      while (nextCap < cursor) nextCap *= 2;
      this.nodes = new Uint32Array(nextCap);
    }

    for (let i = 0; i < BRICK_COUNT; i++) {
      const b = this.bricks[i];
      if (b.localLen > 0) {
        this.relocateBrickIntoNodes(b);
      }
    }

    this.bufferLength = cursor;
    this.rebuildTopLevels();
    return {
      fullUpload: true,
      ranges: [{ offset: 0, length: this.bufferLength }],
      bufferLength: this.bufferLength,
    };
  }

  private updateDirtyBricks(dirtyBricks: Set<number>): SVOUploadPlan {
    let needsRepack = false;
    for (const bIdx of dirtyBricks) {
      const bx = bIdx & 3;
      const by = (bIdx >>> 2) & 3;
      const bz = (bIdx >>> 4) & 3;
      this.buildBrick(bx, by, bz);
      const b = this.bricks[bIdx];
      if (b.localLen > b.capacity) {
        needsRepack = true;
      }
    }

    if (needsRepack) {
      return this.packAllBricks();
    }

    const ranges: SVOUploadRange[] = [{ offset: 0, length: TOP_HEADER_NODES }];
    for (const bIdx of dirtyBricks) {
      const b = this.bricks[bIdx];
      if (b.localLen > 0) {
        this.relocateBrickIntoNodes(b);
        ranges.push({ offset: b.offset, length: b.localLen });
      }
    }
    this.rebuildTopLevels();
    return {
      fullUpload: false,
      ranges,
      bufferLength: this.bufferLength,
    };
  }

  private rebuildTopLevels() {
    const nodes = this.nodes;
    nodes.fill(0, 0, TOP_HEADER_NODES);

    // Depth-1 nodes (8 octants of root)
    const d1Vals = new Uint32Array(8);
    const d1Children: number[][] = Array.from({ length: 8 }, () => []);
    const d1Masks = new Uint8Array(8);

    let totalInternal = 0;
    let totalLeaf = 0;

    for (let o1 = 0; o1 < 8; o1++) {
      const bx0 = (o1 & 1) << 1;
      const by0 = ((o1 >>> 1) & 1) << 1;
      const bz0 = ((o1 >>> 2) & 1) << 1;

      const cVals = new Uint32Array(8);
      for (let o2 = 0; o2 < 8; o2++) {
        const bx = bx0 | (o2 & 1);
        const by = by0 | ((o2 >>> 1) & 1);
        const bz = bz0 | ((o2 >>> 2) & 1);
        const b = this.bricks[(bz << 4) | (by << 2) | bx];
        if (b.root === 0) {
          cVals[o2] = 0;
        } else if ((b.root & 0xff) === 0) {
          cVals[o2] = b.root;
        } else {
          // Relocate brick root's depth-3 firstChild = b.offset + (b.root >>> 8)
          const firstChild = b.offset + (b.root >>> 8);
          cVals[o2] = packInternalNode(b.root & 0xff, firstChild);
        }
      }

      const any = cVals[0] | cVals[1] | cVals[2] | cVals[3] | cVals[4] | cVals[5] | cVals[6] | cVals[7];
      if (any === 0) {
        d1Vals[o1] = 0;
        continue;
      }

      // Collapse homogeneous solid depth-1 octant
      const first = cVals[0];
      if (
        (first & 0xff) === 0 && first !== 0 &&
        cVals[1] === first && cVals[2] === first && cVals[3] === first &&
        cVals[4] === first && cVals[5] === first && cVals[6] === first && cVals[7] === first
      ) {
        d1Vals[o1] = first;
        continue;
      }

      let m1 = 0;
      for (let o2 = 0; o2 < 8; o2++) {
        if (cVals[o2] !== 0) {
          m1 |= 1 << o2;
          d1Children[o1].push(cVals[o2]);
          const bx = bx0 | (o2 & 1);
          const by = by0 | ((o2 >>> 1) & 1);
          const bz = bz0 | ((o2 >>> 2) & 1);
          const b = this.bricks[(bz << 4) | (by << 2) | bx];
          totalInternal += b.internalCount;
          totalLeaf += b.leafCount;
        }
      }
      d1Masks[o1] = m1;
      d1Vals[o1] = 1; // placeholder for internal
    }

    // Check root empty / homogeneous
    const anyRoot = d1Vals[0] | d1Vals[1] | d1Vals[2] | d1Vals[3] | d1Vals[4] | d1Vals[5] | d1Vals[6] | d1Vals[7];
    if (anyRoot === 0) {
      nodes[0] = 0;
      this.internalCount = 0;
      this.leafCount = 0;
      this.nodeCount = 1;
      return;
    }

    const r0 = d1Vals[0];
    if (
      r0 !== 1 && (r0 & 0xff) === 0 && r0 !== 0 &&
      d1Vals[1] === r0 && d1Vals[2] === r0 && d1Vals[3] === r0 &&
      d1Vals[4] === r0 && d1Vals[5] === r0 && d1Vals[6] === r0 && d1Vals[7] === r0
    ) {
      nodes[0] = r0;
      this.internalCount = 0;
      this.leafCount = 1;
      this.nodeCount = 1;
      return;
    }

    let rootMask = 0;
    const d1Slots: number[] = [];
    for (let o1 = 0; o1 < 8; o1++) {
      if (d1Vals[o1] !== 0) {
        rootMask |= 1 << o1;
        d1Slots.push(o1);
      }
    }

    nodes[0] = packInternalNode(rootMask, 1);
    totalInternal++;

    let d2Cursor = 1 + d1Slots.length;
    for (let i = 0; i < d1Slots.length; i++) {
      const o1 = d1Slots[i];
      if (d1Vals[o1] === 1) {
        const children = d1Children[o1];
        nodes[1 + i] = packInternalNode(d1Masks[o1], d2Cursor);
        totalInternal++;
        for (let k = 0; k < children.length; k++) {
          nodes[d2Cursor++] = children[k];
        }
      } else {
        nodes[1 + i] = d1Vals[o1];
        totalLeaf++;
      }
    }

    this.internalCount = totalInternal;
    this.leafCount = totalLeaf;
    this.nodeCount = totalInternal + totalLeaf;
  }

  /**
   * Hierarchical parametric SVO raycast in voxel coordinates [0..128]³.
   * Mirrors the exact WGSL GPU traversal algorithm for CPU carving & unit verification.
   */
  raycastSVO(
    origRo: readonly [number, number, number],
    origRd: readonly [number, number, number],
    maxSteps = 220,
  ): SVOHit | null {
    const nodes = this.nodes;
    const rootNode = nodes[0];
    if (rootNode === 0) return null;

    let rox = origRo[0], roy = origRo[1], roz = origRo[2];
    let rdx = origRd[0], rdy = origRd[1], rdz = origRd[2];
    let octMask = 0;
    if (rdx < 0) { rox = SVO_SIZE - rox; rdx = -rdx; octMask |= 1; }
    if (rdy < 0) { roy = SVO_SIZE - roy; rdy = -rdy; octMask |= 2; }
    if (rdz < 0) { roz = SVO_SIZE - roz; rdz = -rdz; octMask |= 4; }

    const invDx = 1 / Math.max(rdx, 1e-7);
    const invDy = 1 / Math.max(rdy, 1e-7);
    const invDz = 1 / Math.max(rdz, 1e-7);

    const rt0x = (0 - rox) * invDx, rt0y = (0 - roy) * invDy, rt0z = (0 - roz) * invDz;
    const rt1x = (SVO_SIZE - rox) * invDx, rt1y = (SVO_SIZE - roy) * invDy, rt1z = (SVO_SIZE - roz) * invDz;
    const rEnter = Math.max(Math.max(rt0x, rt0y), rt0z);
    const rExit = Math.min(Math.min(rt1x, rt1y), rt1z);
    if (rExit <= Math.max(rEnter, 0)) return null;

    // Root is a single homogeneous leaf covering [0..128]³
    if ((rootNode & 0xff) === 0) {
      const tHit = Math.max(rEnter, 0);
      const normal = computeEntryNormal(rt0x, rt0y, rt0z, octMask);
      const px = origRo[0] + origRd[0] * tHit;
      const py = origRo[1] + origRd[1] * tHit;
      const pz = origRo[2] + origRd[2] * tHit;
      return {
        t: tHit,
        pos: [px, py, pz],
        voxel: [
          clampInt(Math.floor(px - normal[0] * 0.01), 0, SVO_SIZE - 1),
          clampInt(Math.floor(py - normal[1] * 0.01), 0, SVO_SIZE - 1),
          clampInt(Math.floor(pz - normal[2] * 0.01), 0, SVO_SIZE - 1),
        ],
        normal,
        leaf: rootNode,
        matId: (rootNode >>> 8) & 0xf,
        depth: 0,
        steps: 1,
      };
    }

    // Compact 7-level stack
    const stNode = new Uint32Array(SVO_DEPTH);
    const stPos = new Uint32Array(SVO_DEPTH);
    const stDepth = new Uint8Array(SVO_DEPTH);
    const stChild = new Uint8Array(SVO_DEPTH);
    let sp = 0;

    let nodeIdx = 0;
    let px = 0, py = 0, pz = 0;
    let depth = 0;
    let size = SVO_SIZE;
    let half = size >>> 1;

    // Initial child octant for root
    const rtmX = (half - rox) * invDx;
    const rtmY = (half - roy) * invDy;
    const rtmZ = (half - roz) * invDz;
    const t0Start = Math.max(rEnter, 0);
    let child =
      (t0Start >= rtmX ? 1 : 0) |
      (t0Start >= rtmY ? 2 : 0) |
      (t0Start >= rtmZ ? 4 : 0);

    let steps = 0;
    while (steps < maxSteps) {
      steps++;
      const node = nodes[nodeIdx];
      const mask = node & 0xff;
      half = SVO_SIZE >>> (depth + 1);

      const cx = px + ((child & 1) ? half : 0);
      const cy = py + ((child & 2) ? half : 0);
      const cz = pz + ((child & 4) ? half : 0);

      const ct0x = (cx - rox) * invDx;
      const ct0y = (cy - roy) * invDy;
      const ct0z = (cz - roz) * invDz;
      const ct1x = (cx + half - rox) * invDx;
      const ct1y = (cy + half - roy) * invDy;
      const ct1z = (cz + half - roz) * invDz;

      const cEnter = Math.max(Math.max(ct0x, ct0y), ct0z);
      const cExit = Math.min(Math.min(ct1x, ct1y), ct1z);

      // Next sibling octant along earliest exit plane
      let nextChild = 8;
      if (ct1x <= ct1y && ct1x <= ct1z) {
        nextChild = (child & 1) === 0 ? (child | 1) : 8;
      } else if (ct1y <= ct1z) {
        nextChild = (child & 2) === 0 ? (child | 2) : 8;
      } else {
        nextChild = (child & 4) === 0 ? (child | 4) : 8;
      }

      if (cExit > Math.max(cEnter, 0)) {
        const realOct = child ^ octMask;
        if ((mask & (1 << realOct)) !== 0) {
          const childIdx = (node >>> 8) + popcount8(mask & ((1 << realOct) - 1));
          const childNode = nodes[childIdx];

          if ((childNode & 0xff) === 0) {
            const tHit = Math.max(cEnter, 0);
            const normal = computeEntryNormal(ct0x, ct0y, ct0z, octMask);
            const hx = origRo[0] + origRd[0] * tHit;
            const hy = origRo[1] + origRd[1] * tHit;
            const hz = origRo[2] + origRd[2] * tHit;
            const rx = (octMask & 1) ? (SVO_SIZE - cx - half) : cx;
            const ry = (octMask & 2) ? (SVO_SIZE - cy - half) : cy;
            const rz = (octMask & 4) ? (SVO_SIZE - cz - half) : cz;
            return {
              t: tHit,
              pos: [hx, hy, hz],
              voxel: [
                clampInt(Math.floor(hx - normal[0] * 0.01), rx, rx + half - 1),
                clampInt(Math.floor(hy - normal[1] * 0.01), ry, ry + half - 1),
                clampInt(Math.floor(hz - normal[2] * 0.01), rz, rz + half - 1),
              ],
              normal,
              leaf: childNode,
              matId: (childNode >>> 8) & 0xf,
              depth: depth + 1,
              steps,
            };
          }

          // Descend into internal child (tail-call skip push when nextChild === 8)
          if (nextChild < 8) {
            stNode[sp] = nodeIdx;
            stPos[sp] = px | (py << 8) | (pz << 16);
            stDepth[sp] = depth;
            stChild[sp] = nextChild;
            sp++;
          }
          nodeIdx = childIdx;
          px = cx; py = cy; pz = cz;
          depth++;
          const qHalf = half >>> 1;
          const tStart = Math.max(cEnter, 0);
          const tmX = (cx + qHalf - rox) * invDx;
          const tmY = (cy + qHalf - roy) * invDy;
          const tmZ = (cz + qHalf - roz) * invDz;
          child =
            (tStart >= tmX ? 1 : 0) |
            (tStart >= tmY ? 2 : 0) |
            (tStart >= tmZ ? 4 : 0);
          continue;
        }
      }

      if (nextChild < 8) {
        child = nextChild;
      } else if (sp > 0) {
        sp--;
        nodeIdx = stNode[sp];
        const packedPos = stPos[sp];
        px = packedPos & 0xff;
        py = (packedPos >>> 8) & 0xff;
        pz = (packedPos >>> 16) & 0xff;
        depth = stDepth[sp];
        child = stChild[sp];
      } else {
        return null;
      }
    }

    return null;
  }

  /** Reference brute-force 3D grid DDA (Amanatides & Woo) for unit test cross-checks. */
  raycastGridDDA(
    ro: readonly [number, number, number],
    rd: readonly [number, number, number],
  ): SVOHit | null {
    const invX = Math.abs(rd[0]) > 1e-8 ? 1 / rd[0] : (rd[0] < 0 ? -1e8 : 1e8);
    const invY = Math.abs(rd[1]) > 1e-8 ? 1 / rd[1] : (rd[1] < 0 ? -1e8 : 1e8);
    const invZ = Math.abs(rd[2]) > 1e-8 ? 1 / rd[2] : (rd[2] < 0 ? -1e8 : 1e8);

    const t0x = (0 - ro[0]) * invX, t1x = (SVO_SIZE - ro[0]) * invX;
    const t0y = (0 - ro[1]) * invY, t1y = (SVO_SIZE - ro[1]) * invY;
    const t0z = (0 - ro[2]) * invZ, t1z = (SVO_SIZE - ro[2]) * invZ;

    const tMinX = Math.min(t0x, t1x), tMaxX = Math.max(t0x, t1x);
    const tMinY = Math.min(t0y, t1y), tMaxY = Math.max(t0y, t1y);
    const tMinZ = Math.min(t0z, t1z), tMaxZ = Math.max(t0z, t1z);

    const tEnter = Math.max(Math.max(tMinX, tMinY), tMinZ);
    const tExit = Math.min(Math.min(tMaxX, tMaxY), tMaxZ);
    if (tExit <= Math.max(tEnter, 0)) return null;

    const tStart = Math.max(tEnter, 0);
    const startX = ro[0] + rd[0] * (tStart + 1e-4);
    const startY = ro[1] + rd[1] * (tStart + 1e-4);
    const startZ = ro[2] + rd[2] * (tStart + 1e-4);

    let ix = clampInt(Math.floor(startX), 0, SVO_SIZE - 1);
    let iy = clampInt(Math.floor(startY), 0, SVO_SIZE - 1);
    let iz = clampInt(Math.floor(startZ), 0, SVO_SIZE - 1);

    const stepX = rd[0] >= 0 ? 1 : -1;
    const stepY = rd[1] >= 0 ? 1 : -1;
    const stepZ = rd[2] >= 0 ? 1 : -1;

    const tDeltaX = Math.abs(invX);
    const tDeltaY = Math.abs(invY);
    const tDeltaZ = Math.abs(invZ);

    let tMaxAx = ((ix + (stepX > 0 ? 1 : 0)) - ro[0]) * invX;
    let tMaxAy = ((iy + (stepY > 0 ? 1 : 0)) - ro[1]) * invY;
    let tMaxAz = ((iz + (stepZ > 0 ? 1 : 0)) - ro[2]) * invZ;

    let nx = 0, ny = 0, nz = 0;
    if (tMinX >= tMinY && tMinX >= tMinZ) nx = -stepX;
    else if (tMinY >= tMinZ) ny = -stepY;
    else nz = -stepZ;

    let tCur = tStart;
    for (let step = 1; step <= SVO_SIZE * 3 + 4; step++) {
      const leaf = this.getVoxel(ix, iy, iz);
      if (leaf !== 0) {
        return {
          t: tCur,
          pos: [ro[0] + rd[0] * tCur, ro[1] + rd[1] * tCur, ro[2] + rd[2] * tCur],
          voxel: [ix, iy, iz],
          normal: [nx, ny, nz],
          leaf,
          matId: (leaf >>> 8) & 0xf,
          depth: SVO_DEPTH,
          steps: step,
        };
      }
      if (tMaxAx <= tMaxAy && tMaxAx <= tMaxAz) {
        tCur = tMaxAx;
        tMaxAx += tDeltaX;
        ix += stepX;
        nx = -stepX; ny = 0; nz = 0;
        if (ix < 0 || ix >= SVO_SIZE) break;
      } else if (tMaxAy <= tMaxAz) {
        tCur = tMaxAy;
        tMaxAy += tDeltaY;
        iy += stepY;
        nx = 0; ny = -stepY; nz = 0;
        if (iy < 0 || iy >= SVO_SIZE) break;
      } else {
        tCur = tMaxAz;
        tMaxAz += tDeltaZ;
        iz += stepZ;
        nx = 0; ny = 0; nz = -stepZ;
        if (iz < 0 || iz >= SVO_SIZE) break;
      }
    }
    return null;
  }
}

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function computeEntryNormal(
  t0x: number,
  t0y: number,
  t0z: number,
  octMask: number,
): [number, number, number] {
  if (t0x >= t0y && t0x >= t0z) {
    return [(octMask & 1) ? 1 : -1, 0, 0];
  }
  if (t0y >= t0z) {
    return [0, (octMask & 2) ? 1 : -1, 0];
  }
  return [0, 0, (octMask & 4) ? 1 : -1];
}

// ---------------------------------------------------------------------------
// Procedural 128³ Micro-Voxel Architectural Preset Builders
// ---------------------------------------------------------------------------

class VoxelSculptor {
  readonly grid = new Uint32Array(SVO_VOXEL_CAPACITY);

  set(x: number, y: number, z: number, leaf: number) {
    if (x < 0 || x >= SVO_SIZE || y < 0 || y >= SVO_SIZE || z < 0 || z >= SVO_SIZE) return;
    this.grid[(z << 14) | (y << 7) | x] = leaf;
  }

  get(x: number, y: number, z: number): number {
    if (x < 0 || x >= SVO_SIZE || y < 0 || y >= SVO_SIZE || z < 0 || z >= SVO_SIZE) return 0;
    return this.grid[(z << 14) | (y << 7) | x];
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, leaf: number) {
    const ax = Math.max(0, Math.floor(Math.min(x0, x1)));
    const bx = Math.min(SVO_SIZE - 1, Math.floor(Math.max(x0, x1)));
    const ay = Math.max(0, Math.floor(Math.min(y0, y1)));
    const by = Math.min(SVO_SIZE - 1, Math.floor(Math.max(y0, y1)));
    const az = Math.max(0, Math.floor(Math.min(z0, z1)));
    const bz = Math.min(SVO_SIZE - 1, Math.floor(Math.max(z0, z1)));
    const g = this.grid;
    for (let z = az; z <= bz; z++) {
      const zo = z << 14;
      for (let y = ay; y <= by; y++) {
        const yzo = zo | (y << 7);
        for (let x = ax; x <= bx; x++) g[yzo | x] = leaf;
      }
    }
  }

  /** Striped ashlar masonry box — coarse vertical bands keep homogeneous SVO pruning strong. */
  masonryBox(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    leafA: number, leafB: number, bandHeight = 4,
  ) {
    const ax = Math.max(0, Math.floor(Math.min(x0, x1)));
    const bx = Math.min(SVO_SIZE - 1, Math.floor(Math.max(x0, x1)));
    const ay = Math.max(0, Math.floor(Math.min(y0, y1)));
    const by = Math.min(SVO_SIZE - 1, Math.floor(Math.max(y0, y1)));
    const az = Math.max(0, Math.floor(Math.min(z0, z1)));
    const bz = Math.min(SVO_SIZE - 1, Math.floor(Math.max(z0, z1)));
    const g = this.grid;
    for (let y = ay; y <= by; y++) {
      const leaf = (Math.floor(y / bandHeight) & 1) === 0 ? leafA : leafB;
      const yo = y << 7;
      for (let z = az; z <= bz; z++) {
        const yzo = (z << 14) | yo;
        for (let x = ax; x <= bx; x++) g[yzo | x] = leaf;
      }
    }
  }

  cylinder(cx: number, y0: number, y1: number, cz: number, radius: number, leaf: number) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(SVO_SIZE - 1, Math.ceil(cx + radius));
    const z0 = Math.max(0, Math.floor(cz - radius));
    const z1 = Math.min(SVO_SIZE - 1, Math.ceil(cz + radius));
    const ay = Math.max(0, Math.floor(Math.min(y0, y1)));
    const by = Math.min(SVO_SIZE - 1, Math.floor(Math.max(y0, y1)));
    const g = this.grid;
    for (let z = z0; z <= z1; z++) {
      const dz = z + 0.5 - cz;
      const dz2 = dz * dz;
      const zo = z << 14;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        if (dx * dx + dz2 <= r2) {
          for (let y = ay; y <= by; y++) g[zo | (y << 7) | x] = leaf;
        }
      }
    }
  }

  cone(cx: number, y0: number, y1: number, cz: number, rBottom: number, rTop: number, leaf: number) {
    const ay = Math.max(0, Math.floor(Math.min(y0, y1)));
    const by = Math.min(SVO_SIZE - 1, Math.floor(Math.max(y0, y1)));
    const h = Math.max(1, by - ay);
    for (let y = ay; y <= by; y++) {
      const t = (y - ay) / h;
      const r = rBottom + (rTop - rBottom) * t;
      if (r < 0.4) {
        this.set(Math.round(cx), y, Math.round(cz), leaf);
      } else {
        this.cylinder(cx, y, y, cz, r, leaf);
      }
    }
  }

  sphere(cx: number, cy: number, cz: number, radius: number, leaf: number) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(SVO_SIZE - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(SVO_SIZE - 1, Math.ceil(cy + radius));
    const z0 = Math.max(0, Math.floor(cz - radius));
    const z1 = Math.min(SVO_SIZE - 1, Math.ceil(cz + radius));
    const g = this.grid;
    for (let z = z0; z <= z1; z++) {
      const dz = z + 0.5 - cz;
      const dz2 = dz * dz;
      const zo = z << 14;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cy;
        const dyz2 = dz2 + dy * dy;
        if (dyz2 > r2) continue;
        const yzo = zo | (y << 7);
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx;
          if (dx * dx + dyz2 <= r2) g[yzo | x] = leaf;
        }
      }
    }
  }

  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, leaf: number) {
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(SVO_SIZE - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(SVO_SIZE - 1, Math.ceil(cy + ry));
    const z0 = Math.max(0, Math.floor(cz - rz));
    const z1 = Math.min(SVO_SIZE - 1, Math.ceil(cz + rz));
    const g = this.grid;
    for (let z = z0; z <= z1; z++) {
      const nz = (z + 0.5 - cz) / rz;
      const nz2 = nz * nz;
      const zo = z << 14;
      for (let y = y0; y <= y1; y++) {
        const ny = (y + 0.5 - cy) / ry;
        const nyz2 = nz2 + ny * ny;
        if (nyz2 > 1) continue;
        const yzo = zo | (y << 7);
        for (let x = x0; x <= x1; x++) {
          const nx = (x + 0.5 - cx) / rx;
          if (nx * nx + nyz2 <= 1) g[yzo | x] = leaf;
        }
      }
    }
  }

  /** Carve a pointed Gothic arch opening along Z (through X-Y plane) or along X (through Z-Y plane). */
  carvePointedArch(
    axis: 'x' | 'z',
    centerAlong: number,
    yBase: number,
    spanHalf: number,
    springHeight: number,
    archRise: number,
    t0: number,
    t1: number,
  ) {
    const a0 = Math.max(0, Math.floor(Math.min(t0, t1)));
    const a1 = Math.min(SVO_SIZE - 1, Math.floor(Math.max(t0, t1)));
    const yTop = Math.floor(yBase + springHeight + archRise);
    for (let y = Math.max(0, Math.floor(yBase)); y <= Math.min(SVO_SIZE - 1, yTop); y++) {
      let halfW = spanHalf;
      if (y > yBase + springHeight) {
        const u = (y - (yBase + springHeight)) / Math.max(1, archRise);
        // Pointed Gothic profile
        halfW = spanHalf * Math.pow(Math.max(0, 1 - u * u), 0.72) * (1 - 0.15 * u);
      }
      const w = Math.floor(halfW);
      if (w < 0) continue;
      for (let s = -w; s <= w; s++) {
        for (let d = a0; d <= a1; d++) {
          if (axis === 'z') this.set(Math.round(centerAlong + s), y, d, 0);
          else this.set(d, y, Math.round(centerAlong + s), 0);
        }
      }
    }
  }
}

function buildCitadel(): Uint32Array {
  const s = new VoxelSculptor();
  const sand = packMaterialLeaf(VoxelMat.Sandstone, 1.0);
  const sandDark = packMaterialLeaf(VoxelMat.Sandstone, 0.88);
  const marble = packMaterialLeaf(VoxelMat.Marble, 1.0);
  const basalt = packMaterialLeaf(VoxelMat.Basalt, 1.0);
  const basaltHi = packMaterialLeaf(VoxelMat.Basalt, 1.18);
  const gold = packMaterialLeaf(VoxelMat.Gold, 1.0);
  const lantern = packMaterialLeaf(VoxelMat.AmberLantern, 1.0);
  const crystal = packMaterialLeaf(VoxelMat.CyanCrystal, 1.0);
  const roof = packMaterialLeaf(VoxelMat.Terracotta, 0.92);
  const water = packMaterialLeaf(VoxelMat.Water, 0.95);
  const moss = packMaterialLeaf(VoxelMat.MossStone, 1.0);

  // 1. Fortified island bastion plinth & sunken moat
  s.box(8, 0, 8, 119, 4, 119, basalt);
  s.box(12, 5, 12, 115, 7, 115, water);
  s.masonryBox(16, 4, 16, 111, 16, 111, basalt, basaltHi, 4);
  // Chamfered corners on bastion + sandstone terrace deck
  s.masonryBox(20, 14, 20, 107, 19, 107, sandDark, sand, 3);
  s.box(22, 19, 22, 105, 19, 105, marble);

  // Four ceremonial entrance bridges over the moat
  for (const [x0, z0, x1, z1] of [
    [56, 8, 71, 20], [56, 107, 71, 119], [8, 56, 20, 71], [107, 56, 119, 71],
  ]) {
    s.box(x0, 5, z0, x1, 15, z1, sandDark);
    s.box(x0 + 2, 16, z0, x1 - 2, 16, z1, marble);
    // Bridge parapets & lanterns
    if (x1 - x0 < z1 - z0) {
      s.box(x0, 16, z0, x0 + 1, 19, z1, sand);
      s.box(x1 - 1, 16, z0, x1, 19, z1, sand);
      s.set(x0, 20, z0 + 2, lantern);
      s.set(x1, 20, z0 + 2, lantern);
      s.set(x0, 20, z1 - 2, lantern);
      s.set(x1, 20, z1 - 2, lantern);
    } else {
      s.box(x0, 16, z0, x1, 19, z0 + 1, sand);
      s.box(x0, 16, z1 - 1, x1, 19, z1, sand);
      s.set(x0 + 2, 20, z0, lantern);
      s.set(x0 + 2, 20, z1, lantern);
      s.set(x1 - 2, 20, z0, lantern);
      s.set(x1 - 2, 20, z1, lantern);
    }
  }
  // Carve water tunnels under the bridges
  s.carvePointedArch('x', 14, 7, 3, 2, 4, 54, 73);
  s.carvePointedArch('x', 113, 7, 3, 2, 4, 54, 73);
  s.carvePointedArch('z', 14, 7, 3, 2, 4, 54, 73);
  s.carvePointedArch('z', 113, 7, 3, 2, 4, 54, 73);

  // 2. Outer curtain walls with crenellations & corner watchtowers
  s.masonryBox(20, 19, 20, 107, 34, 24, sand, sandDark, 4);
  s.masonryBox(20, 19, 103, 107, 34, 107, sand, sandDark, 4);
  s.masonryBox(20, 19, 20, 24, 34, 107, sand, sandDark, 4);
  s.masonryBox(103, 19, 20, 107, 34, 107, sand, sandDark, 4);
  // Wall arches for grand entry gateways
  s.carvePointedArch('z', 64, 20, 5, 5, 7, 19, 25);
  s.carvePointedArch('z', 64, 20, 5, 5, 7, 102, 108);
  s.carvePointedArch('x', 64, 20, 5, 5, 7, 19, 25);
  s.carvePointedArch('x', 64, 20, 5, 5, 7, 102, 108);
  // Battlement merlons
  for (let i = 24; i <= 102; i += 4) {
    s.box(i, 35, 20, i + 1, 37, 21, marble);
    s.box(i, 35, 106, i + 1, 37, 107, marble);
    s.box(20, 35, i, 21, 37, i + 1, marble);
    s.box(106, 35, i, 107, 37, i + 1, marble);
  }
  // 4 outer corner watch-turrets
  for (const [tx, tz] of [[22, 22], [105, 22], [22, 105], [105, 105]]) {
    s.cylinder(tx, 16, 48, tz, 6.2, sand);
    s.cylinder(tx, 46, 49, tz, 7.0, basalt);
    s.cone(tx, 50, 66, tz, 7.0, 0.5, roof);
    s.cylinder(tx, 66, 70, tz, 0.8, gold);
    // Lantern slits
    s.box(tx - 1, 40, tz - 6, tx + 1, 44, tz + 6, 0);
    s.box(tx - 6, 40, tz - 1, tx + 6, 44, tz + 1, 0);
    s.box(tx - 1, 41, tz - 1, tx + 1, 43, tz + 1, lantern);
  }

  // 3. Central Gothic Cathedral Nave (cruciform plan)
  // Main north-south & east-west crossing wings
  s.masonryBox(44, 20, 34, 83, 66, 93, sand, sandDark, 4);
  s.masonryBox(34, 20, 44, 93, 66, 83, sand, sandDark, 4);
  // Hollow out vaulted interior nave so light passes through windows & arches!
  s.box(49, 21, 39, 78, 60, 88, 0);
  s.box(39, 21, 49, 88, 60, 78, 0);
  // Interior glowing sanctuary altar
  s.cylinder(64, 20, 28, 64, 5.5, marble);
  s.cylinder(64, 28, 36, 64, 2.0, gold);
  s.sphere(64, 39, 64, 3.0, crystal);

  // Tall Gothic lancet windows along all 4 cathedral walls
  for (const offset of [-12, 0, 12]) {
    s.carvePointedArch('z', 64 + offset, 26, 3, 14, 8, 33, 41);
    s.carvePointedArch('z', 64 + offset, 26, 3, 14, 8, 86, 94);
    s.carvePointedArch('x', 64 + offset, 26, 3, 14, 8, 33, 41);
    s.carvePointedArch('x', 64 + offset, 26, 3, 14, 8, 86, 94);
  }
  // Ornate Rose Windows on the 4 facades (y = 54) with glowing stained glass core
  for (const [wx, wz, alongZ] of [[64, 34, true], [64, 93, true], [34, 64, false], [93, 64, false]] as const) {
    for (let dy = -6; dy <= 6; dy++) {
      for (let du = -6; du <= 6; du++) {
        const d2 = dy * dy + du * du;
        if (d2 <= 36) {
          const isSpoke = (Math.abs(dy) <= 0 || Math.abs(du) <= 0 || Math.abs(Math.abs(dy) - Math.abs(du)) <= 0);
          const isRim = d2 >= 26;
          const vox = isRim ? marble : (isSpoke ? gold : (d2 <= 10 ? lantern : 0));
          for (let thick = 0; thick <= 4; thick++) {
            const x = alongZ ? wx + du : (wx < 64 ? wx + thick : wx - thick);
            const z = alongZ ? (wz < 64 ? wz + thick : wz - thick) : wz + du;
            if (thick === 2 || vox === 0 || isRim) s.set(x, 54 + dy, z, vox);
          }
        }
      }
    }
  }

  // Pitched dark-slate & gilded cathedral roof ridges
  for (let h = 0; h < 14; h++) {
    s.box(44 + h, 67 + h, 34, 83 - h, 67 + h, 93, h % 3 === 0 ? basaltHi : basalt);
    s.box(34, 67 + h, 44 + h, 93, 67 + h, 83 - h, h % 3 === 0 ? basaltHi : basalt);
  }
  s.box(63, 81, 35, 64, 82, 92, gold);
  s.box(35, 81, 63, 92, 82, 64, gold);

  // 4. Flying Buttresses arching dramatically from outer piers to upper nave
  for (const signX of [-1, 1]) {
    for (const zPos of [46, 56, 71, 81]) {
      const pierX = 64 + signX * 34;
      s.box(pierX - 2, 20, zPos - 2, pierX + 2, 56, zPos + 2, sandDark);
      s.cone(pierX, 57, 65, zPos, 2.4, 0.4, marble);
      // Curved flying arch ribs
      for (let step = 0; step <= 16; step++) {
        const t = step / 16;
        const ax = Math.round(pierX - signX * t * 14);
        const ay1 = Math.round(44 + Math.sin(t * Math.PI * 0.5) * 16);
        const ay2 = Math.round(32 + Math.sin(t * Math.PI * 0.5) * 14);
        s.box(ax - 1, ay1, zPos - 1, ax + 1, ay1 + 2, zPos + 1, marble);
        s.box(ax - 1, ay2, zPos - 1, ax + 1, ay2 + 2, zPos + 1, sand);
      }
    }
  }

  // 5. Four Inner Bell Towers flanking the central spire
  for (const [bx, bz] of [[44, 44], [83, 44], [44, 83], [83, 83]]) {
    s.masonryBox(bx - 5, 20, bz - 5, bx + 5, 88, bz + 5, sand, marble, 5);
    // Open belfry arches at y = 70..84
    s.box(bx - 3, 70, bz - 6, bx + 3, 83, bz + 6, 0);
    s.box(bx - 6, 70, bz - 3, bx + 6, 83, bz + 3, 0);
    // Glowing golden brazier inside each belfry
    s.box(bx - 1, 72, bz - 1, bx + 1, 78, bz + 1, lantern);
    s.box(bx - 6, 87, bz - 6, bx + 6, 89, bz + 6, gold);
    // Slender Gothic spire
    s.cone(bx, 90, 114, bz, 5.4, 0.4, basalt);
    s.cylinder(bx, 114, 120, bz, 0.7, gold);
  }

  // 6. Grand Central Crossing Tower & Gilded Lantern Spire (reaches y = 126!)
  s.masonryBox(55, 64, 55, 72, 96, 72, marble, sand, 4);
  s.box(58, 72, 54, 69, 91, 73, 0);
  s.box(54, 72, 58, 73, 91, 69, 0);
  // Central glowing lantern column
  s.cylinder(64, 73, 92, 64, 2.8, lantern);
  s.box(54, 95, 54, 73, 98, 73, gold);
  // Crown spire
  s.cone(64, 99, 122, 64, 7.6, 0.5, gold);
  s.cylinder(64, 121, 126, 64, 0.8, crystal);

  // Subtle moss patches along moat stone base
  for (let i = 20; i <= 106; i += 9) {
    s.box(i, 15, 16, i + 3, 17, 17, moss);
    s.box(16, 15, i, 17, 17, i + 3, moss);
  }

  return s.grid;
}

function buildTemple(): Uint32Array {
  const s = new VoxelSculptor();
  const marble = packMaterialLeaf(VoxelMat.Marble, 1.0);
  const marbleWarm = packMaterialLeaf(VoxelMat.Marble, 0.92);
  const sand = packMaterialLeaf(VoxelMat.Sandstone, 1.0);
  const basalt = packMaterialLeaf(VoxelMat.Basalt, 1.0);
  const basaltDk = packMaterialLeaf(VoxelMat.Basalt, 0.78);
  const gold = packMaterialLeaf(VoxelMat.Gold, 1.0);
  const lantern = packMaterialLeaf(VoxelMat.AmberLantern, 1.0);
  const cyan = packMaterialLeaf(VoxelMat.CyanCrystal, 1.0);
  const water = packMaterialLeaf(VoxelMat.Water, 1.0);

  // 1. Floating Jagged Basalt Island Underside (dramatic empty space below y = 32!)
  for (let z = 14; z <= 113; z++) {
    for (let x = 14; x <= 113; x++) {
      const dx = x - 64, dz = z - 64;
      const dist = Math.hypot(dx, dz);
      const octDist = Math.max(Math.abs(dx), Math.abs(dz), (Math.abs(dx) + Math.abs(dz)) * 0.72);
      if (octDist <= 47) {
        // Sculpted terraced underside with crystal stalactite spikes
        const ridge = Math.sin(x * 0.27) * Math.cos(z * 0.27) * 5.5 + Math.cos(dist * 0.35) * 3.5;
        const taper = Math.max(0, 1 - octDist / 48);
        const bottomY = Math.max(8, Math.round(31 - taper * 21 - ridge * taper));
        for (let y = bottomY; y <= 32; y++) {
          const isConduit = (Math.abs(dx) <= 1 || Math.abs(dz) <= 1) && y <= bottomY + 2 && dist > 10 && dist < 40;
          s.set(x, y, z, isConduit ? cyan : (y < 24 ? basaltDk : basalt));
        }
      }
    }
  }
  // Glowing levitation crystal core dangling beneath the island!
  s.cone(64, 2, 16, 64, 0.5, 5.5, cyan);
  s.cylinder(64, 14, 18, 64, 7.5, gold);

  // 2. Grand Stepped Marble Stylobate Platform (y = 33..41)
  s.box(20, 33, 20, 107, 35, 107, sand);
  s.box(24, 36, 24, 103, 38, 103, marbleWarm);
  s.box(28, 39, 28, 99, 41, 99, marble);
  // Central reflecting sanctuary pool with cyan runelight channels
  s.box(46, 39, 46, 81, 41, 81, water);
  s.box(45, 41, 45, 82, 41, 45, gold);
  s.box(45, 41, 82, 82, 41, 82, gold);
  s.box(45, 41, 45, 45, 41, 82, gold);
  s.box(82, 41, 45, 82, 41, 82, gold);
  // 4 water channels radiating outward
  s.box(62, 40, 29, 65, 41, 46, water);
  s.box(62, 40, 81, 65, 41, 98, water);
  s.box(29, 40, 62, 46, 41, 65, water);
  s.box(81, 40, 62, 98, 41, 65, water);

  // 3. Peristyle Colonnade (36 fluted marble pillars casting dramatic stripe shadows!)
  const colPositions: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const p = 30 + i * 9.7;
    colPositions.push([p, 30], [p, 97]);
    if (i > 0 && i < 7) colPositions.push([30, p], [97, p]);
  }
  // Inner sanctuary circle of 12 tall columns
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    colPositions.push([64 + Math.cos(a) * 23, 64 + Math.sin(a) * 23]);
  }
  for (const [cx, cz] of colPositions) {
    const rx = Math.round(cx), rz = Math.round(cz);
    // Base plinth
    s.box(rx - 2, 42, rz - 2, rx + 2, 44, rz + 2, sand);
    // Column shaft
    s.cylinder(rx, 45, 72, rz, 1.8, marble);
    // Gilded capital
    s.box(rx - 2, 72, rz - 2, rx + 2, 74, rz + 2, gold);
  }

  // 4. Open Coffered Entablature & Pediment Ring (y = 75..82)
  s.masonryBox(27, 75, 27, 100, 81, 33, marble, marbleWarm, 2);
  s.masonryBox(27, 75, 94, 100, 81, 100, marble, marbleWarm, 2);
  s.masonryBox(27, 75, 27, 33, 81, 100, marble, marbleWarm, 2);
  s.masonryBox(94, 75, 27, 100, 81, 100, marble, marbleWarm, 2);
  // Gilded frieze & cornice
  s.box(26, 78, 26, 101, 79, 27, gold);
  s.box(26, 78, 100, 101, 79, 101, gold);
  s.box(26, 78, 26, 27, 79, 101, gold);
  s.box(100, 78, 26, 101, 79, 101, gold);

  // Inner circular ring beam with open skylight oculus
  for (let z = 36; z <= 92; z++) {
    for (let x = 36; x <= 92; x++) {
      const r = Math.hypot(x - 64, z - 64);
      if (r >= 19.5 && r <= 26.5) {
        for (let y = 75; y <= 80; y++) s.set(x, y, z, y === 78 ? gold : marble);
      }
    }
  }

  // Warm braziers on the 4 corners & pool islands
  for (const [bx, bz] of [[37, 37], [90, 37], [37, 90], [90, 90], [50, 50], [77, 50], [50, 77], [77, 77]]) {
    s.cylinder(bx, 42, 47, bz, 1.8, basalt);
    s.box(bx - 1, 48, bz - 1, bx + 1, 50, bz + 1, lantern);
  }

  // 5. Floating Upper Sanctuary Crown & Golden Astrolabe (y = 88..122, hovering!)
  // 4 floating obelisk pylons around corners
  for (const [ox, oz] of [[15, 15], [112, 15], [15, 112], [112, 112]]) {
    s.cone(ox, 54, 62, oz, 0.5, 3.8, basalt);
    s.box(ox - 3, 62, oz - 3, ox + 3, 86, oz + 3, marbleWarm);
    s.cone(ox, 87, 96, oz, 3.4, 0.5, gold);
    s.box(ox - 1, 72, oz - 4, ox + 1, 79, oz + 4, cyan);
    s.box(ox - 4, 72, oz - 1, ox + 4, 79, oz + 1, cyan);
  }

  // Floating celestial ring & golden astrolabe sphere suspended above the oculus
  for (let a = 0; a < 96; a++) {
    const th = (a / 96) * Math.PI * 2;
    // Horizontal tilted golden halo 1
    const rx1 = 64 + Math.cos(th) * 18;
    const ry1 = 101 + Math.sin(th) * 6;
    const rz1 = 64 + Math.sin(th) * 17;
    s.sphere(rx1, ry1, rz1, 1.3, gold);
    // Orthogonal tilted ring 2
    const rx2 = 64 + Math.cos(th) * 14;
    const ry2 = 101 - Math.cos(th) * 7;
    const rz2 = 64 + Math.sin(th) * 15;
    s.sphere(rx2, ry2, rz2, 1.2, marble);
  }
  // Radiant core sun-orb inside the astrolabe
  s.sphere(64, 101, 64, 6.2, lantern);
  s.sphere(64, 101, 64, 3.6, cyan);
  // Floating central pedestal in the reflecting pool below
  s.cylinder(64, 41, 52, 64, 6.0, marble);
  s.cylinder(64, 52, 55, 64, 4.0, gold);
  s.sphere(64, 60, 64, 3.2, cyan);

  return s.grid;
}

function buildGarden(): Uint32Array {
  const s = new VoxelSculptor();
  const sand = packMaterialLeaf(VoxelMat.Sandstone, 0.96);
  const marble = packMaterialLeaf(VoxelMat.Marble, 0.98);
  const basalt = packMaterialLeaf(VoxelMat.Basalt, 1.0);
  const slateRoof = packMaterialLeaf(VoxelMat.Basalt, 0.82);
  const moss = packMaterialLeaf(VoxelMat.MossStone, 1.0);
  const mossHi = packMaterialLeaf(VoxelMat.MossStone, 1.15);
  const timber = packMaterialLeaf(VoxelMat.Timber, 1.0);
  const red = packMaterialLeaf(VoxelMat.Terracotta, 1.0);
  const gold = packMaterialLeaf(VoxelMat.Gold, 1.0);
  const water = packMaterialLeaf(VoxelMat.Water, 1.0);
  const waterDeep = packMaterialLeaf(VoxelMat.Water, 0.72);
  const foliage = packMaterialLeaf(VoxelMat.Foliage, 1.0);
  const foliageHi = packMaterialLeaf(VoxelMat.Foliage, 1.18);
  const blossom = packMaterialLeaf(VoxelMat.Blossom, 1.0);
  const blossomHi = packMaterialLeaf(VoxelMat.Blossom, 1.12);
  const lantern = packMaterialLeaf(VoxelMat.AmberLantern, 1.0);
  const cyan = packMaterialLeaf(VoxelMat.CyanCrystal, 0.95);

  // 1. Stone Garden Base Basin & Winding Koi Pond
  s.box(8, 0, 8, 119, 6, 119, basalt);
  s.box(10, 7, 10, 117, 11, 117, sand);
  // Carve winding tranquil pond in front-right quadrant
  for (let z = 14; z <= 112; z++) {
    for (let x = 14; x <= 112; x++) {
      const wave = Math.sin(x * 0.065) * 14 + Math.cos(z * 0.055) * 12;
      const inPond = (x + z * 0.75 + wave > 96) && x < 112 && z < 112 && (x > 22 && z > 22);
      if (inPond) {
        const deep = (x + z * 0.75 + wave > 106);
        for (let y = 7; y <= 10; y++) s.set(x, y, z, deep ? waterDeep : water);
        s.set(x, 11, z, 0);
      }
    }
  }
  // Stepping stones across the shallow cove
  for (const [sx, sz] of [[38, 86], [44, 92], [51, 95], [58, 92], [65, 88]]) {
    s.cylinder(sx, 7, 11, sz, 2.6, marble);
  }

  // 2. Sculpted Karst Mountain Rockery & Cascading Waterfall (back-left)
  const peaks: [number, number, number, number, number][] = [
    [32, 34, 18, 42, 16],
    [48, 28, 16, 36, 15],
    [24, 52, 14, 30, 14],
    [42, 46, 14, 24, 14],
    [66, 26, 15, 28, 12],
  ];
  for (const [px, pz, rx, ry, rz] of peaks) {
    s.ellipsoid(px, 12, pz, rx, ry, rz, moss);
    s.ellipsoid(px + 2, 12 + ry * 0.45, pz - 1, rx * 0.65, ry * 0.55, rz * 0.65, mossHi);
  }
  // Carve dramatic rockery grotto arch
  s.carvePointedArch('z', 42, 11, 5, 4, 7, 36, 56);
  // Cascading glowing waterfall pouring from the karst cliff into the pond
  for (let y = 11; y <= 40; y++) {
    const t = (40 - y) / 29;
    const zCur = Math.round(40 + t * 14);
    s.box(36, y, zCur, 42, y, zCur + 2, y % 5 === 0 ? cyan : water);
  }
  s.sphere(39, 11, 55, 4.0, cyan);

  // 3. Classical Three-Tier Upturned-Eave Pagoda Pavilion (elevated island at x=76, z=54)
  s.box(56, 7, 34, 96, 15, 74, sand);
  s.box(58, 16, 36, 94, 17, 72, marble);
  // Helper for pagoda tier with upturned flying eaves & corner lanterns
  const buildTier = (cx: number, cz: number, yBase: number, halfW: number, wallH: number, roofW: number) => {
    // Corner red-lacquer timber pillars & recessed lattice core
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        s.box(cx + sx * halfW - 1, yBase, cz + sz * halfW - 1, cx + sx * halfW + 1, yBase + wallH, cz + sz * halfW + 1, red);
      }
    }
    // Mid-span columns
    s.box(cx - 1, yBase, cz - halfW, cx + 1, yBase + wallH, cz - halfW, timber);
    s.box(cx - 1, yBase, cz + halfW, cx + 1, yBase + wallH, cz + halfW, timber);
    s.box(cx - halfW, yBase, cz - 1, cx - halfW, yBase + wallH, cz + 1, timber);
    s.box(cx + halfW, yBase, cz - 1, cx + halfW, yBase + wallH, cz + 1, timber);
    // Warm glowing interior paper screen core
    s.box(cx - halfW + 4, yBase + 2, cz - halfW + 4, cx + halfW - 4, yBase + wallH - 2, cz + halfW - 4, lantern);
    // Wooden floor & timber veranda balustrade
    s.box(cx - halfW - 2, yBase, cz - halfW - 2, cx + halfW + 2, yBase + 1, cz + halfW + 2, timber);
    // Sweeping upturned slate roof
    const roofBase = yBase + wallH;
    for (let h = 0; h <= 7; h++) {
      const span = Math.max(2, roofW - Math.floor(h * 1.45));
      for (let dz = -span; dz <= span; dz++) {
        for (let dx = -span; dx <= span; dx++) {
          const edgeDist = Math.max(Math.abs(dx), Math.abs(dz));
          const cornerLift = (h <= 2 && Math.abs(dx) >= span - 3 && Math.abs(dz) >= span - 3) ? 2 : 0;
          if (edgeDist >= span - 2 || h >= 5) {
            const isRidge = Math.abs(Math.abs(dx) - Math.abs(dz)) <= 0 && h >= 1;
            s.set(cx + dx, roofBase + h + cornerLift, cz + dz, isRidge ? gold : slateRoof);
          }
        }
      }
    }
    // Hanging amber lanterns under all 4 upturned eave corners!
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = cx + sx * (roofW - 1);
        const lz = cz + sz * (roofW - 1);
        s.box(lx, roofBase - 3, lz, lx, roofBase - 1, lz, lantern);
      }
    }
  };

  buildTier(76, 54, 18, 14, 15, 20);
  buildTier(76, 54, 41, 11, 13, 16);
  buildTier(76, 54, 62, 8, 11, 13);
  // Gilded pagoda spire finial
  s.cone(76, 80, 96, 54, 2.2, 0.5, gold);
  s.sphere(76, 98, 54, 1.8, lantern);

  // 4. Zig-Zag Timber Bridge over the Koi Pond
  s.box(72, 11, 74, 80, 12, 96, timber);
  s.box(80, 11, 88, 104, 12, 96, timber);
  // Bridge support stilts & red railings with lantern posts
  for (const [px, pz] of [[72, 78], [80, 78], [72, 95], [80, 95], [92, 88], [92, 96], [103, 88], [103, 96]]) {
    s.box(px, 7, pz, px, 15, pz, red);
    s.set(px, 16, pz, lantern);
  }
  s.box(72, 14, 74, 72, 14, 96, red);
  s.box(80, 14, 74, 80, 14, 88, red);
  s.box(80, 14, 88, 104, 14, 88, red);
  s.box(72, 14, 96, 104, 14, 96, red);

  // 5. Iconic Whitewashed Courtyard Wall with Circular Moon Gate (月洞门)
  s.box(14, 12, 14, 113, 28, 17, marble);
  s.box(14, 29, 13, 113, 30, 18, slateRoof);
  s.box(14, 12, 14, 17, 28, 96, marble);
  s.box(13, 29, 14, 18, 30, 96, slateRoof);
  // Front-left moon gate pavilion wall
  s.box(14, 12, 94, 52, 30, 97, marble);
  s.box(13, 31, 93, 53, 32, 98, slateRoof);
  // Carve circular Moon Gate centered at (33, 21, 95)
  for (let y = 13; y <= 29; y++) {
    for (let x = 25; x <= 41; x++) {
      const d2 = (x - 33) * (x - 33) + (y - 21) * (y - 21);
      if (d2 <= 52) {
        s.box(x, y, 93, x, y, 98, 0);
      } else if (d2 <= 64) {
        s.box(x, y, 94, x, y, 97, timber);
      }
    }
  }

  // 6. Sculpted Bonsai Pines & Sakura Blossom Trees
  const buildTree = (tx: number, ty: number, tz: number, h: number, leafA: number, leafB: number) => {
    // Twisting trunk
    for (let i = 0; i <= h; i++) {
      const ox = Math.round(Math.sin(i * 0.22) * 2.2);
      const oz = Math.round(Math.cos(i * 0.18) * 1.8);
      const r = i < h * 0.4 ? 1.8 : 1.1;
      s.cylinder(tx + ox, ty + i, ty + i, tz + oz, r, timber);
    }
    const topX = tx + Math.round(Math.sin(h * 0.22) * 2.2);
    const topZ = tz + Math.round(Math.cos(h * 0.18) * 1.8);
    // Layered cloud-like foliage pads
    const clusters: [number, number, number, number, number, number][] = [
      [topX, ty + h + 2, topZ, 8.5, 4.2, 8.5],
      [topX - 6, ty + h - 3, topZ + 4, 6.5, 3.2, 6.5],
      [topX + 6, ty + h - 2, topZ - 4, 6.8, 3.4, 6.2],
      [topX + 2, ty + h + 5, topZ + 1, 5.2, 2.8, 5.2],
    ];
    for (let k = 0; k < clusters.length; k++) {
      const [cx, cy, cz, rx, ry, rz] = clusters[k];
      s.ellipsoid(cx, cy, cz, rx, ry, rz, k % 2 === 0 ? leafA : leafB);
    }
  };

  buildTree(26, 36, 30, 18, foliage, foliageHi);
  buildTree(102, 12, 30, 22, blossom, blossomHi);
  buildTree(24, 12, 74, 19, blossom, blossomHi);
  buildTree(104, 12, 76, 17, foliage, foliageHi);

  return s.grid;
}

export function buildPresetOctree(preset: SvoPreset): SparseVoxelOctree {
  const voxels =
    preset === 'citadel' ? buildCitadel()
      : preset === 'temple' ? buildTemple()
        : buildGarden();
  return new SparseVoxelOctree(voxels);
}

export function createEmptyOctree(): SparseVoxelOctree {
  return new SparseVoxelOctree();
}

export function buildOctreeFromVoxels(voxels: Uint32Array): SparseVoxelOctree {
  return new SparseVoxelOctree(voxels);
}
