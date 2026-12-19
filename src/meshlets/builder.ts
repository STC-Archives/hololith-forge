export type MeshletPreset = 'archway' | 'monolith' | 'terrace';

export const MAX_MESHLET_VERTICES = 64;
export const MAX_MESHLET_TRIANGLES = 124;

export interface MeshletBounds {
  cx: number;
  cy: number;
  cz: number;
  radius: number;
}

export interface MeshletCone {
  ax: number;
  ay: number;
  az: number;
  /** sin(halfAngle) of normal cone; >= 1.5 means normal cone culling is disabled. */
  cutoff: number;
}

export interface MeshletDescriptor {
  bound: MeshletBounds;
  cone: MeshletCone;
  indexOffset: number;
  triCount: number;
  lodLevel: number;
  groupId: number;
  selfError: number;
  parentError: number;
  hueSeed: number;
  material: number;
}

export interface MeshletSceneData {
  preset: MeshletPreset;
  /** Packed as 8 floats per vertex: px, py, pz, u, nx, ny, nz, v */
  vertices: Float32Array;
  /** Global vertex indices grouped by meshlet (3 per triangle). */
  indices: Uint32Array;
  /** Packed as 16 floats (4 vec4) per meshlet for GPU upload. */
  descriptors: Float32Array;
  meshlets: MeshletDescriptor[];
  lodCounts: [number, number, number];
  lodTriangles: [number, number, number];
  totalTriangles: number;
}

export interface Plane {
  nx: number;
  ny: number;
  nz: number;
  d: number;
}

interface RawTri {
  a: number;
  b: number;
  c: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
}

interface MeshBuilder {
  pos: number[];
  norm: number[];
  uv: number[];
  idx: number[];
  mat: number;
}

function makeBuilder(mat = 0): MeshBuilder {
  return { pos: [], norm: [], uv: [], idx: [], mat };
}

function pushVertex(b: MeshBuilder, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) {
  const l = Math.hypot(nx, ny, nz) || 1;
  b.pos.push(x, y, z);
  b.norm.push(nx / l, ny / l, nz / l);
  b.uv.push(u, v);
  return b.pos.length / 3 - 1;
}

function pushTri(b: MeshBuilder, a: number, c0: number, c1: number) {
  b.idx.push(a, c0, c1);
}

/** Add a closed Lathe/surface-of-revolution patch along a profile. */
function addLathe(
  b: MeshBuilder,
  profile: readonly [number, number][],
  radialSegs: number,
  ox = 0,
  oy = 0,
  oz = 0,
  twist = 0,
  fluteCount = 0,
  fluteAmp = 0,
  axisYScale = 1,
) {
  const rings = profile.length;
  const start = b.pos.length / 3;
  for (let r = 0; r < rings; r++) {
    const [radBase, yBase] = profile[r];
    const [rp, yp] = profile[Math.max(0, r - 1)];
    const [rn, yn] = profile[Math.min(rings - 1, r + 1)];
    const dy = (yn - yp) * axisYScale;
    const dr = rn - rp;
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2 + yBase * twist;
      const flute = fluteCount > 0 ? Math.sin(theta * fluteCount) * fluteAmp : 0;
      const rad = Math.max(0.002, radBase + flute);
      const ca = Math.cos(theta);
      const sa = Math.sin(theta);
      const nx = ca * dy;
      const ny = -dr;
      const nz = sa * dy;
      pushVertex(b, ox + ca * rad, oy + yBase * axisYScale, oz + sa * rad, nx, ny, nz, u, r / Math.max(1, rings - 1));
    }
  }
  const stride = radialSegs + 1;
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const i0 = start + r * stride + s;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      pushTri(b, i0, i2, i1);
      pushTri(b, i1, i2, i3);
    }
  }
}

/** Add a curved torus-like arch segment oriented in the XY plane. */
function addArch(
  b: MeshBuilder,
  majorR: number,
  minorR: number,
  arcSegs: number,
  tubeSegs: number,
  startAng: number,
  endAng: number,
  ox = 0,
  oy = 0,
  oz = 0,
  ridge = 0,
) {
  const start = b.pos.length / 3;
  for (let i = 0; i <= arcSegs; i++) {
    const t = i / arcSegs;
    const a = startAng + (endAng - startAng) * t;
    const cx = Math.cos(a) * majorR;
    const cy = Math.sin(a) * majorR;
    const rx = Math.cos(a);
    const ry = Math.sin(a);
    for (let j = 0; j <= tubeSegs; j++) {
      const u = j / tubeSegs;
      const phi = u * Math.PI * 2;
      const rr = minorR * (1 + ridge * Math.cos(phi * 4));
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const nx = rx * cp;
      const ny = ry * cp;
      const nz = sp;
      pushVertex(b, ox + cx + nx * rr, oy + cy + ny * rr, oz + nz * rr, nx, ny, nz, t * 4, u);
    }
  }
  const stride = tubeSegs + 1;
  for (let i = 0; i < arcSegs; i++) {
    for (let j = 0; j < tubeSegs; j++) {
      const i0 = start + i * stride + j;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      pushTri(b, i0, i2, i1);
      pushTri(b, i1, i2, i3);
    }
  }
}

/** Add a full ring oriented in the XZ plane with optional rotation around X/Z. */
function addTiltedRing(
  b: MeshBuilder,
  majorR: number,
  minorR: number,
  majorSegs: number,
  minorSegs: number,
  ox: number,
  oy: number,
  oz: number,
  tiltX: number,
  tiltZ: number,
) {
  const cx0 = Math.cos(tiltX), sx0 = Math.sin(tiltX);
  const cz0 = Math.cos(tiltZ), sz0 = Math.sin(tiltZ);
  const rot = (x: number, y: number, z: number): [number, number, number] => {
    const y1 = y * cx0 - z * sx0;
    const z1 = y * sx0 + z * cx0;
    const x2 = x * cz0 - y1 * sz0;
    const y2 = x * sz0 + y1 * cz0;
    return [x2, y2, z1];
  };
  const start = b.pos.length / 3;
  for (let i = 0; i <= majorSegs; i++) {
    const u = i / majorSegs;
    const theta = u * Math.PI * 2;
    const ct = Math.cos(theta), st = Math.sin(theta);
    for (let j = 0; j <= minorSegs; j++) {
      const v = j / minorSegs;
      const phi = v * Math.PI * 2;
      const cp = Math.cos(phi), sp = Math.sin(phi);
      const lx = (majorR + minorR * cp) * ct;
      const ly = minorR * sp;
      const lz = (majorR + minorR * cp) * st;
      const [px, py, pz] = rot(lx, ly, lz);
      const [nx, ny, nz] = rot(cp * ct, sp, cp * st);
      pushVertex(b, ox + px, oy + py, oz + pz, nx, ny, nz, u * 4, v);
    }
  }
  const stride = minorSegs + 1;
  for (let i = 0; i < majorSegs; i++) {
    for (let j = 0; j < minorSegs; j++) {
      const i0 = start + i * stride + j;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      pushTri(b, i0, i1, i2);
      pushTri(b, i1, i3, i2);
    }
  }
}

/** Add a sculpted UV sphere / dome with optional displacement. */
function addSculptSphere(
  b: MeshBuilder,
  radius: number,
  latSegs: number,
  lonSegs: number,
  ox: number,
  oy: number,
  oz: number,
  dispAmp = 0,
  freq = 3,
  hemi = false,
) {
  const start = b.pos.length / 3;
  const maxTheta = hemi ? Math.PI * 0.52 : Math.PI;
  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs;
    const theta = v * maxTheta;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      const phi = u * Math.PI * 2;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      const disp = dispAmp > 0 ? Math.sin(phi * freq + theta * 2) * Math.cos(theta * freq) * dispAmp : 0;
      const r = radius + disp;
      const nx = st * cp;
      const ny = ct;
      const nz = st * sp;
      pushVertex(b, ox + nx * r, oy + ny * r, oz + nz * r, nx, ny, nz, u * 2, v);
    }
  }
  const stride = lonSegs + 1;
  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const i0 = start + i * stride + j;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      pushTri(b, i0, i1, i2);
      pushTri(b, i1, i3, i2);
    }
  }
}

function addBox(
  b: MeshBuilder,
  w: number,
  h: number,
  d: number,
  segs: number,
  ox: number,
  oy: number,
  oz: number,
) {
  const faces: { n: [number, number, number]; u: [number, number, number]; v: [number, number, number]; sx: number; sy: number; sz: number }[] = [
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], sx: w, sy: d, sz: h },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], sx: w, sy: d, sz: h },
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], sx: d, sy: h, sz: w },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], sx: d, sy: h, sz: w },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], sx: w, sy: h, sz: d },
    { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], sx: w, sy: h, sz: d },
  ];
  for (const f of faces) {
    const start = b.pos.length / 3;
    for (let j = 0; j <= segs; j++) {
      const ty = j / segs;
      const py = (ty - 0.5) * f.sy;
      for (let i = 0; i <= segs; i++) {
        const tx = i / segs;
        const px = (tx - 0.5) * f.sx;
        const x = ox + f.n[0] * f.sz * 0.5 + f.u[0] * px + f.v[0] * py;
        const y = oy + f.n[1] * f.sz * 0.5 + f.u[1] * px + f.v[1] * py;
        const z = oz + f.n[2] * f.sz * 0.5 + f.u[2] * px + f.v[2] * py;
        pushVertex(b, x, y, z, f.n[0], f.n[1], f.n[2], tx, ty);
      }
    }
    const stride = segs + 1;
    for (let j = 0; j < segs; j++) {
      for (let i = 0; i < segs; i++) {
        const i0 = start + j * stride + i;
        const i1 = i0 + 1;
        const i2 = i0 + stride;
        const i3 = i2 + 1;
        pushTri(b, i0, i1, i2);
        pushTri(b, i1, i3, i2);
      }
    }
  }
}

/** Partition a single MeshBuilder into spatially coherent meshlets <= 64 verts & <= 124 tris. */
function clusterBuilder(
  b: MeshBuilder,
  vertexBase: number,
  lodLevel: number,
  groupId: number,
  selfError: number,
  parentError: number,
  seedOffset: number,
  outIndices: number[],
  outMeshlets: MeshletDescriptor[],
) {
  const triCountAll = Math.floor(b.idx.length / 3);
  if (triCountAll === 0) return;

  const tris: RawTri[] = [];
  for (let t = 0; t < triCountAll; t++) {
    const a = b.idx[t * 3];
    const c0 = b.idx[t * 3 + 1];
    const c1 = b.idx[t * 3 + 2];
    const ax = b.pos[a * 3], ay = b.pos[a * 3 + 1], az = b.pos[a * 3 + 2];
    const bx = b.pos[c0 * 3], by = b.pos[c0 * 3 + 1], bz = b.pos[c0 * 3 + 2];
    const cx = b.pos[c1 * 3], cy = b.pos[c1 * 3 + 1], cz = b.pos[c1 * 3 + 2];
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-7) continue;
    nx /= nl; ny /= nl; nz /= nl;
    tris.push({
      a, b: c0, c: c1,
      cx: (ax + bx + cx) / 3,
      cy: (ay + by + cy) / 3,
      cz: (az + bz + cz) / 3,
      nx, ny, nz,
    });
  }
  if (!tris.length) return;

  // Spatial Morton-like sort for tight bounding spheres & narrow normal cones.
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const t of tris) {
    if (t.cx < minX) minX = t.cx; if (t.cx > maxX) maxX = t.cx;
    if (t.cy < minY) minY = t.cy; if (t.cy > maxY) maxY = t.cy;
    if (t.cz < minZ) minZ = t.cz; if (t.cz > maxZ) maxZ = t.cz;
  }
  const dx = Math.max(1e-4, maxX - minX);
  const dy = Math.max(1e-4, maxY - minY);
  const dz = Math.max(1e-4, maxZ - minZ);
  const mortonKey = (t: RawTri) => {
    const qx = Math.min(1023, Math.max(0, Math.floor(((t.cx - minX) / dx) * 1023)));
    const qy = Math.min(1023, Math.max(0, Math.floor(((t.cy - minY) / dy) * 1023)));
    const qz = Math.min(1023, Math.max(0, Math.floor(((t.cz - minZ) / dz) * 1023)));
    let code = 0;
    for (let bit = 9; bit >= 0; bit--) {
      code = (code * 8) + (((qx >> bit) & 1) << 2) + (((qy >> bit) & 1) << 1) + ((qz >> bit) & 1);
    }
    return code;
  };
  tris.sort((p, q) => mortonKey(p) - mortonKey(q));

  let curVerts = new Set<number>();
  let curTris: RawTri[] = [];
  const flush = () => {
    if (!curTris.length) return;
    const indexOffset = outIndices.length;
    // Bounding sphere around used vertices (centroid + max distance).
    let sx = 0, sy = 0, sz = 0;
    const verts = Array.from(curVerts);
    for (const v of verts) {
      sx += b.pos[v * 3];
      sy += b.pos[v * 3 + 1];
      sz += b.pos[v * 3 + 2];
    }
    const cx = sx / verts.length;
    const cy = sy / verts.length;
    const cz = sz / verts.length;
    let maxR2 = 0;
    for (const v of verts) {
      const rx = b.pos[v * 3] - cx;
      const ry = b.pos[v * 3 + 1] - cy;
      const rz = b.pos[v * 3 + 2] - cz;
      const r2 = rx * rx + ry * ry + rz * rz;
      if (r2 > maxR2) maxR2 = r2;
    }

    // Normal cone axis & exact conservative sin(halfAngle) cutoff.
    let anx = 0, any = 0, anz = 0;
    for (const t of curTris) {
      anx += t.nx; any += t.ny; anz += t.nz;
    }
    const al = Math.hypot(anx, any, anz);
    let cutoff = 2.0; // disabled when normals oppose each other
    if (al > 1e-4) {
      anx /= al; any /= al; anz /= al;
      let minDot = 1;
      for (const t of curTris) {
        const d = t.nx * anx + t.ny * any + t.nz * anz;
        if (d < minDot) minDot = d;
      }
      if (minDot > 0.02) {
        cutoff = Math.sqrt(Math.max(0, 1 - minDot * minDot));
      }
    } else {
      anx = 0; any = 1; anz = 0;
    }

    for (const t of curTris) {
      outIndices.push(vertexBase + t.a, vertexBase + t.b, vertexBase + t.c);
    }

    outMeshlets.push({
      bound: { cx, cy, cz, radius: Math.sqrt(maxR2) },
      cone: { ax: anx, ay: any, az: anz, cutoff },
      indexOffset,
      triCount: curTris.length,
      lodLevel,
      groupId,
      selfError,
      parentError,
      hueSeed: ((seedOffset + outMeshlets.length * 0.6180339887) % 1),
      material: b.mat,
    });
    curVerts = new Set<number>();
    curTris = [];
  };

  for (const t of tris) {
    let added = 0;
    if (!curVerts.has(t.a)) added++;
    if (!curVerts.has(t.b)) added++;
    if (!curVerts.has(t.c)) added++;
    if (curTris.length >= MAX_MESHLET_TRIANGLES || curVerts.size + added > MAX_MESHLET_VERTICES) {
      flush();
    }
    curVerts.add(t.a);
    curVerts.add(t.b);
    curVerts.add(t.c);
    curTris.push(t);
  }
  flush();
}

function buildGroup(
  lodBuilders: [MeshBuilder, MeshBuilder, MeshBuilder],
  groupId: number,
  errorBase: number,
  vertices: number[],
  indices: number[],
  meshlets: MeshletDescriptor[],
) {
  const errors: [[number, number], [number, number], [number, number]] = [
    [0, errorBase],
    [errorBase, errorBase * 3.1],
    [errorBase * 3.1, 1e9],
  ];
  for (let lod = 0; lod < 3; lod++) {
    const b = lodBuilders[lod];
    const vertexBase = vertices.length / 8;
    const vCount = b.pos.length / 3;
    for (let i = 0; i < vCount; i++) {
      vertices.push(
        b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2], b.uv[i * 2],
        b.norm[i * 3], b.norm[i * 3 + 1], b.norm[i * 3 + 2], b.uv[i * 2 + 1],
      );
    }
    clusterBuilder(b, vertexBase, lod, groupId, errors[lod][0], errors[lod][1], groupId * 0.173, indices, meshlets);
  }
}

const COLUMN_PROFILE: [number, number][] = [
  [0.58, 0], [0.58, 0.25], [0.46, 0.35], [0.42, 0.55],
  [0.34, 0.7], [0.338, 1.35], [0.333, 2.05], [0.326, 2.75], [0.318, 3.45], [0.309, 4.15], [0.30, 4.9],
  [0.44, 5.15], [0.52, 5.35], [0.52, 5.6], [0.36, 5.68], [0.02, 5.7],
];

const OBELISK_PROFILE: [number, number][] = [
  [1.45, 0], [1.45, 0.4], [1.22, 0.65], [1.05, 1.4],
  [0.98, 2.2], [0.92, 3.0], [0.84, 3.9], [0.76, 4.8],
  [0.69, 5.7], [0.62, 6.6], [0.55, 7.4], [0.48, 8.2],
  [0.36, 9.4], [0.16, 10.6], [0.02, 11.4],
];

function makeTriplet(fn: (segScale: number, radialSegs: number, tubeSegs: number) => MeshBuilder): [MeshBuilder, MeshBuilder, MeshBuilder] {
  return [
    fn(1.0, 28, 16),
    fn(0.55, 14, 9),
    fn(0.32, 8, 5),
  ];
}

export function buildMeshletScene(preset: MeshletPreset): MeshletSceneData {
  const vertices: number[] = [];
  const indices: number[] = [];
  const meshlets: MeshletDescriptor[] = [];
  let groupId = 0;

  const pushGroup = (errorBase: number, fn: (segScale: number, radialSegs: number, tubeSegs: number) => MeshBuilder) => {
    buildGroup(makeTriplet(fn), groupId++, errorBase, vertices, indices, meshlets);
  };

  if (preset === 'archway') {
    // Stepped plinth platform (higher errorBase prevents mid-plinth LOD crack)
    pushGroup(0.18, s => {
      const b = makeBuilder(0);
      addBox(b, 14.5, 0.48, 10.5, Math.max(2, Math.round(8 * s)), 0, -0.24, 0);
      addBox(b, 12.2, 0.34, 8.4, Math.max(2, Math.round(6 * s)), 0, 0.17, 0);
      return b;
    });
    // Fluted colonnade (10 columns)
    const xs = [-5.0, -2.5, 0, 2.5, 5.0];
    for (const z of [-2.8, 2.8]) {
      for (const x of xs) {
        pushGroup(0.072, (_, r) => {
          const b = makeBuilder(0);
          addLathe(b, COLUMN_PROFILE, r, x, 0.34, z, 0, 12, 0.025);
          return b;
        });
      }
    }
    // Vaulted main arches across the gallery
    for (const x of xs) {
      pushGroup(0.078, (_, r, t) => {
        const b = makeBuilder(1);
        addArch(b, 2.8, 0.42, Math.max(8, Math.round(r * 1.4)), t, 0, Math.PI, 0, 5.95, 0, 0.14);
        // Rotate each arch into YZ plane around Y
        for (let i = 0; i < b.pos.length; i += 3) {
          const px = b.pos[i], pz = b.pos[i + 2];
          b.pos[i] = x + pz;
          b.pos[i + 2] = px;
          const nx = b.norm[i], nz = b.norm[i + 2];
          b.norm[i] = nz;
          b.norm[i + 2] = nx;
        }
        return b;
      });
    }
    // Central ribbed dome + crown rings
    pushGroup(0.075, (_, r, t) => {
      const b = makeBuilder(1);
      addSculptSphere(b, 3.15, Math.max(6, t), Math.max(10, r), 0, 5.95, 0, 0.11, 10, true);
      return b;
    });
    pushGroup(0.068, (_, r, t) => {
      const b = makeBuilder(2);
      addTiltedRing(b, 2.45, 0.17, Math.max(12, r * 2), Math.max(6, t), 0, 3.35, 0, 0.42, 0.3);
      addTiltedRing(b, 1.65, 0.12, Math.max(10, r * 2), Math.max(6, t), 0, 3.35, 0, -0.58, 0.6);
      return b;
    });
    pushGroup(0.062, (_, r, t) => {
      const b = makeBuilder(2);
      addSculptSphere(b, 0.85, Math.max(6, t), Math.max(10, r), 0, 3.35, 0, 0.08, 6, false);
      return b;
    });
  } else if (preset === 'monolith') {
    // Altar base
    pushGroup(0.18, s => {
      const b = makeBuilder(0);
      addBox(b, 10.2, 0.55, 10.2, Math.max(2, Math.round(7 * s)), 0, -0.25, 0);
      addBox(b, 6.8, 0.45, 6.8, Math.max(2, Math.round(5 * s)), 0, 0.24, 0);
      return b;
    });
    // Twisted central monolith spire
    pushGroup(0.075, (_, r) => {
      const b = makeBuilder(1);
      addLathe(b, OBELISK_PROFILE, Math.max(8, r + 4), 0, 0.45, 0, 0.42, 8, 0.07);
      return b;
    });
    // Orbiting rings around the spire
    for (let k = 0; k < 3; k++) {
      const y = 3.2 + k * 2.35;
      const rad = 3.2 - k * 0.55;
      pushGroup(0.065, (_, r, t) => {
        const b = makeBuilder(2);
        addTiltedRing(b, rad, 0.16, Math.max(12, r * 2), Math.max(6, t), 0, y, 0, (k - 1) * 0.45, k * 0.62);
        return b;
      });
    }
    // Surrounding satellite shards
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const dist = 4.5 + (i % 2) * 1.1;
      const height = 1.4 + (i % 3) * 1.15;
      pushGroup(0.070, (_, r, t) => {
        const b = makeBuilder(i % 2 === 0 ? 0 : 2);
        addSculptSphere(b, 0.68 + (i % 3) * 0.12, Math.max(6, t), Math.max(10, r), Math.cos(ang) * dist, height, Math.sin(ang) * dist, 0.14, 5, false);
        return b;
      });
    }
  } else {
    // Floating stepped terrace
    const tiers: [number, number, number][] = [
      [11.5, 0.6, 0],
      [8.2, 0.55, 1.35],
      [5.0, 0.5, 2.7],
    ];
    for (const [size, h, y] of tiers) {
      pushGroup(0.16, s => {
        const b = makeBuilder(0);
        addBox(b, size, h, size, Math.max(2, Math.round(6 * s)), 0, y, 0);
        return b;
      });
    }
    // Ring of sentinel pillars
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const rad = i % 2 === 0 ? 5.1 : 3.6;
      const baseY = i % 2 === 0 ? 0.3 : 1.6;
      pushGroup(0.072, (_, r) => {
        const b = makeBuilder(i % 3 === 0 ? 1 : 0);
        addLathe(b, COLUMN_PROFILE, r, Math.cos(ang) * rad, baseY, Math.sin(ang) * rad, 0.12, 10, 0.02, 0.56);
        return b;
      });
    }
    // Floating crystal heart & orbital arcs
    pushGroup(0.068, (_, r, t) => {
      const b = makeBuilder(2);
      addSculptSphere(b, 1.35, Math.max(6, t), Math.max(10, r), 0, 5.2, 0, 0.18, 6, false);
      return b;
    });
    pushGroup(0.065, (_, r, t) => {
      const b = makeBuilder(1);
      addTiltedRing(b, 2.8, 0.18, Math.max(14, r * 2), Math.max(6, t), 0, 5.2, 0, 0.35, 0.2);
      addTiltedRing(b, 3.6, 0.12, Math.max(14, r * 2), Math.max(6, t), 0, 5.2, 0, -0.42, 0.72);
      return b;
    });
  }

  const descriptors = new Float32Array(meshlets.length * 16);
  const metaView = new Uint32Array(descriptors.buffer);
  const lodCounts: [number, number, number] = [0, 0, 0];
  const lodTriangles: [number, number, number] = [0, 0, 0];
  let totalTriangles = 0;

  for (let i = 0; i < meshlets.length; i++) {
    const m = meshlets[i];
    const base = i * 16;
    descriptors[base + 0] = m.bound.cx;
    descriptors[base + 1] = m.bound.cy;
    descriptors[base + 2] = m.bound.cz;
    descriptors[base + 3] = m.bound.radius;
    descriptors[base + 4] = m.cone.ax;
    descriptors[base + 5] = m.cone.ay;
    descriptors[base + 6] = m.cone.az;
    descriptors[base + 7] = m.cone.cutoff;
    metaView[base + 8] = m.indexOffset;
    metaView[base + 9] = m.triCount;
    metaView[base + 10] = m.lodLevel;
    metaView[base + 11] = m.groupId;
    descriptors[base + 12] = m.selfError;
    descriptors[base + 13] = m.parentError;
    descriptors[base + 14] = m.hueSeed;
    descriptors[base + 15] = m.material;

    lodCounts[m.lodLevel]++;
    lodTriangles[m.lodLevel] += m.triCount;
    totalTriangles += m.triCount;
  }

  return {
    preset,
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    descriptors,
    meshlets,
    lodCounts,
    lodTriangles,
    totalTriangles,
  };
}

/** Extract 6 normalized inward-pointing frustum planes from a WebGPU clip matrix (column-major, z in [0,1]). */
export function extractFrustumPlanes(vp: ArrayLike<number>): Plane[] {
  const m = vp;
  // Row vectors of VP matrix (column-major layout).
  const row = (r: number) => [m[r], m[4 + r], m[8 + r], m[12 + r]] as const;
  const r0 = row(0), r1 = row(1), r2 = row(2), r3 = row(3);
  const raw: [number, number, number, number][] = [
    [r3[0] + r0[0], r3[1] + r0[1], r3[2] + r0[2], r3[3] + r0[3]], // left
    [r3[0] - r0[0], r3[1] - r0[1], r3[2] - r0[2], r3[3] - r0[3]], // right
    [r3[0] + r1[0], r3[1] + r1[1], r3[2] + r1[2], r3[3] + r1[3]], // bottom
    [r3[0] - r1[0], r3[1] - r1[1], r3[2] - r1[2], r3[3] - r1[3]], // top
    [r2[0], r2[1], r2[2], r2[3]],                                 // near (z >= 0)
    [r3[0] - r2[0], r3[1] - r2[1], r3[2] - r2[2], r3[3] - r2[3]], // far
  ];
  return raw.map(([nx, ny, nz, d]) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    return { nx: nx / l, ny: ny / l, nz: nz / l, d: d / l };
  });
}

export interface CullParams {
  planes: readonly Plane[];
  eye: readonly [number, number, number];
  projScale: number;
  errorThreshold: number;
  autoLod: boolean;
  fixedLod: number;
  backfaceCull: boolean;
  frustumCull: boolean;
}

export interface CullResult {
  flags: Uint32Array;
  visibleCount: number;
  visibleTriangles: number;
  frustumCulled: number;
  backfaceCulled: number;
  lodSelected: [number, number, number];
}

/** CPU reference implementation matching the GPU compute culling kernel. */
export function evaluateMeshletCulling(meshlets: readonly MeshletDescriptor[], params: CullParams): CullResult {
  const flags = new Uint32Array(meshlets.length);
  let visibleCount = 0;
  let visibleTriangles = 0;
  let frustumCulled = 0;
  let backfaceCulled = 0;
  const lodSelected: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < meshlets.length; i++) {
    const m = meshlets[i];
    const dx = m.bound.cx - params.eye[0];
    const dy = m.bound.cy - params.eye[1];
    const dz = m.bound.cz - params.eye[2];
    const dist = Math.hypot(dx, dy, dz);

    // 1. Hierarchical LOD cut selection by screen-space error (SSE)
    let active = false;
    if (params.autoLod) {
      const denom = Math.max(0.25, dist - m.bound.radius);
      const selfSse = (m.selfError * params.projScale) / denom;
      const parentSse = (m.parentError * params.projScale) / denom;
      active = selfSse <= params.errorThreshold && parentSse > params.errorThreshold;
    } else {
      active = m.lodLevel === params.fixedLod;
    }
    if (!active) continue;

    // 2. 6-plane frustum culling
    if (params.frustumCull) {
      let outside = false;
      for (const p of params.planes) {
        if (p.nx * m.bound.cx + p.ny * m.bound.cy + p.nz * m.bound.cz + p.d < -m.bound.radius) {
          outside = true;
          break;
        }
      }
      if (outside) {
        frustumCulled++;
        continue;
      }
    }

    // 3. Normal-cone backface culling (conservative with radius/dist)
    if (params.backfaceCull && m.cone.cutoff < 1.5 && dist > m.bound.radius) {
      const inv = 1 / dist;
      const dot = dx * inv * m.cone.ax + dy * inv * m.cone.ay + dz * inv * m.cone.az;
      if (dot >= m.cone.cutoff + m.bound.radius * inv) {
        backfaceCulled++;
        continue;
      }
    }

    flags[i] = 1;
    visibleCount++;
    visibleTriangles += m.triCount;
    lodSelected[m.lodLevel]++;
  }

  return { flags, visibleCount, visibleTriangles, frustumCulled, backfaceCulled, lodSelected };
}
