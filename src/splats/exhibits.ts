export type ExhibitId = 'armillary' | 'bonsai' | 'coral';

/** 16 floats (64 bytes) per 3D Gaussian:
 * [0..3]  pos.xyz, opacity
 * [4..7]  color.rgb, specSheen
 * [8..11] scale.xyz, tag
 * [12..15] quat.xyzw
 */
export const SPLAT_COUNT = 32768;
export const SPLAT_STRIDE = 16;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Build a quaternion whose local +X aligns with tangent, +Y with bitangent, +Z with normal. */
function basisToQuat(
  tx: number, ty: number, tz: number,
  nx: number, ny: number, nz: number,
): [number, number, number, number] {
  // Normalize normal (Z)
  let nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-6) { nx = 0; ny = 1; nz = 0; nl = 1; }
  const zx = nx / nl, zy = ny / nl, zz = nz / nl;
  // Orthogonalize tangent (X) against Z
  const d = tx * zx + ty * zy + tz * zz;
  let xx = tx - d * zx, xy = ty - d * zy, xz = tz - d * zz;
  let xl = Math.hypot(xx, xy, xz);
  if (xl < 1e-5) {
    // Pick fallback axis not parallel to Z
    const ax = Math.abs(zx) < 0.8 ? 1 : 0;
    const ay = Math.abs(zx) < 0.8 ? 0 : 1;
    xx = ay * zz; xy = -ax * zz; xz = ax * zy - ay * zx;
    xl = Math.hypot(xx, xy, xz) || 1;
  }
  xx /= xl; xy /= xl; xz /= xl;
  // Y = Z x X
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  // Rotation matrix columns are X, Y, Z:
  const m00 = xx, m01 = yx, m02 = zx;
  const m10 = xy, m11 = yy, m12 = zy;
  const m20 = xz, m21 = yz, m22 = zz;
  const trace = m00 + m11 + m22;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  const qlen = Math.hypot(qx, qy, qz, qw) || 1;
  return [qx / qlen, qy / qlen, qz / qlen, qw / qlen];
}

function rotateAxis(
  x: number, y: number, z: number,
  ax: number, ay: number, az: number, angle: number,
): [number, number, number] {
  const c = Math.cos(angle), s = Math.sin(angle);
  const dot = x * ax + y * ay + z * az;
  const cx = ay * z - az * y, cy = az * x - ax * z, cz = ax * y - ay * x;
  return [
    x * c + cx * s + ax * dot * (1 - c),
    y * c + cy * s + ay * dot * (1 - c),
    z * c + cz * s + az * dot * (1 - c),
  ];
}

class SplatWriter {
  readonly data = new Float32Array(SPLAT_COUNT * SPLAT_STRIDE);
  count = 0;

  push(
    x: number, y: number, z: number, opacity: number,
    r: number, g: number, b: number, sheen: number,
    sx: number, sy: number, sz: number,
    tx: number, ty: number, tz: number,
    nx: number, ny: number, nz: number,
    tag = 0,
  ) {
    if (this.count >= SPLAT_COUNT) return;
    const o = this.count * SPLAT_STRIDE;
    const [qx, qy, qz, qw] = basisToQuat(tx, ty, tz, nx, ny, nz);
    this.data[o + 0] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = z;
    this.data[o + 3] = opacity;
    this.data[o + 4] = r;
    this.data[o + 5] = g;
    this.data[o + 6] = b;
    this.data[o + 7] = sheen;
    this.data[o + 8] = sx;
    this.data[o + 9] = sy;
    this.data[o + 10] = sz;
    this.data[o + 11] = tag;
    this.data[o + 12] = qx;
    this.data[o + 13] = qy;
    this.data[o + 14] = qz;
    this.data[o + 15] = qw;
    this.count++;
  }

  /** Fisher-Yates shuffle so unsorted mode truly reflects scrambled memory order. */
  shuffle(rng: () => number) {
    const tmp = new Float32Array(SPLAT_STRIDE);
    for (let i = this.count - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const a = i * SPLAT_STRIDE, b = j * SPLAT_STRIDE;
      for (let k = 0; k < SPLAT_STRIDE; k++) {
        tmp[k] = this.data[a + k];
        this.data[a + k] = this.data[b + k];
        this.data[b + k] = tmp[k];
      }
    }
  }
}

function buildArmillary(w: SplatWriter, rng: () => number) {
  // 1. Stepped obsidian & brass museum plinth
  const plinthCount = 4600;
  for (let i = 0; i < plinthCount; i++) {
    const tier = i < 2400 ? 0 : i < 3800 ? 1 : 2;
    const rad = tier === 0 ? 1.55 : tier === 1 ? 1.18 : 0.78;
    const y0 = tier === 0 ? -1.78 : tier === 1 ? -1.56 : -1.36;
    const h = tier === 0 ? 0.22 : tier === 1 ? 0.20 : 0.16;
    const a = rng() * Math.PI * 2;
    const isTop = rng() < 0.52;
    if (isTop) {
      const r = Math.sqrt(rng()) * rad;
      const rim = r > rad * 0.91;
      const c = rim ? [0.85, 0.67, 0.34] : [0.15 + 0.04 * rng(), 0.17 + 0.04 * rng(), 0.22 + 0.05 * rng()];
      w.push(
        Math.cos(a) * r, y0 + h, Math.sin(a) * r, 0.94,
        c[0], c[1], c[2], rim ? 0.9 : 0.25,
        0.055, 0.055, 0.009,
        -Math.sin(a), 0, Math.cos(a), 0, 1, 0,
      );
    } else {
      const yy = y0 + rng() * h;
      const band = Math.abs(yy - (y0 + h * 0.85)) < 0.025;
      const c = band ? [0.88, 0.69, 0.35] : [0.13, 0.15, 0.20];
      w.push(
        Math.cos(a) * rad, yy, Math.sin(a) * rad, 0.95,
        c[0], c[1], c[2], band ? 0.95 : 0.22,
        0.048, 0.032, 0.008,
        -Math.sin(a), 0, Math.cos(a), Math.cos(a), 0, Math.sin(a),
      );
    }
  }

  // 2. Curved bronze cradle legs supporting the outer meridian
  for (let leg = 0; leg < 3; leg++) {
    const baseAngle = (leg * Math.PI * 2) / 3 + 0.35;
    for (let i = 0; i < 650; i++) {
      const t = rng();
      const r = 0.68 * (1 - t) + 1.48 * Math.sin(t * Math.PI * 0.55);
      const y = -1.24 + t * 1.15 - Math.pow(1 - t, 2) * 0.15;
      const thick = 0.065 * (1 - 0.35 * t);
      const phi = rng() * Math.PI * 2;
      const ca = Math.cos(baseAngle), sa = Math.sin(baseAngle);
      const ox = Math.cos(phi) * thick, oy = Math.sin(phi) * thick;
      const px = ca * (r + ox * 0.7) - sa * oy;
      const pz = sa * (r + ox * 0.7) + ca * oy;
      const shade = 0.65 + 0.3 * Math.sin(t * 9 + phi);
      w.push(
        px, y + ox * 0.3, pz, 0.95,
        0.74 * shade, 0.54 * shade, 0.25 * shade, 0.85,
        0.052, 0.022, 0.007,
        ca * 0.4, 0.9, sa * 0.4, ca * Math.cos(phi) - sa * Math.sin(phi), 0.2, sa * Math.cos(phi) + ca * Math.sin(phi),
      );
    }
  }

  // 3. Engraved concentric bronze armillary rings (strong anisotropic ribbon splats!)
  const rings = [
    { R: 1.56, width: 0.13, thick: 0.032, ax: 1, ay: 0, az: 0, ang: 0.05, count: 3600, gold: 1.0 },
    { R: 1.42, width: 0.11, thick: 0.028, ax: 0, ay: 0, az: 1, ang: 0.42, count: 3300, gold: 0.92 },
    { R: 1.26, width: 0.14, thick: 0.026, ax: 0.6, ay: 0.2, az: 0.77, ang: 1.12, count: 3100, gold: 1.08 },
    { R: 1.08, width: 0.09, thick: 0.024, ax: -0.7, ay: 0.3, az: 0.64, ang: 0.88, count: 2700, gold: 0.86 },
    { R: 0.88, width: 0.075, thick: 0.02, ax: 0.25, ay: -0.8, az: 0.54, ang: 1.45, count: 2200, gold: 1.12 },
  ];
  for (const ring of rings) {
    const al = Math.hypot(ring.ax, ring.ay, ring.az);
    const ax = ring.ax / al, ay = ring.ay / al, az = ring.az / al;
    for (let i = 0; i < ring.count; i++) {
      const theta = rng() * Math.PI * 2;
      const side = rng();
      const s = (rng() - 0.5) * ring.width;
      const radialSign = side < 0.4 ? 1 : side < 0.8 ? -1 : 0;
      const dr = radialSign !== 0 ? radialSign * ring.thick : (rng() - 0.5) * 2 * ring.thick;
      const r = ring.R + dr;
      const lx = Math.cos(theta) * r;
      const ly = radialSign === 0 ? (rng() < 0.5 ? 0.5 : -0.5) * ring.width : s;
      const lz = Math.sin(theta) * r;
      const [px, py, pz] = rotateAxis(lx, ly, lz, ax, ay, az, ring.ang);
      const [tx, ty, tz] = rotateAxis(-Math.sin(theta), 0, Math.cos(theta), ax, ay, az, ring.ang);
      const [nx, ny, nz] = radialSign !== 0
        ? rotateAxis(Math.cos(theta) * radialSign, 0, Math.sin(theta) * radialSign, ax, ay, az, ring.ang)
        : rotateAxis(0, ly >= 0 ? 1 : -1, 0, ax, ay, az, ring.ang);
      // Engraved degree ticks along the ribbon
      const tick = Math.abs(Math.sin(theta * 36)) > 0.94 && Math.abs(s) > ring.width * 0.18;
      const patina = 0.5 + 0.5 * Math.sin(theta * 7 + ring.R * 5);
      const cr = tick ? 1.0 : Math.min(1, (0.78 + 0.16 * patina) * ring.gold);
      const cg = tick ? 0.92 : Math.min(1, (0.58 + 0.14 * patina) * ring.gold);
      const cb = tick ? 0.65 : (0.24 + 0.08 * (1 - patina));
      w.push(
        px, py + 0.18, pz, 0.96,
        cr, cg, cb, tick ? 1.0 : 0.88,
        0.056, 0.024, 0.0045,
        tx, ty, tz, nx, ny, nz,
      );
    }
  }

  // 4. Central ecliptic axis spire
  for (let i = 0; i < 900; i++) {
    const t = rng() * 2 - 1;
    const a = rng() * Math.PI * 2;
    const r = 0.024 * (1 - 0.35 * Math.abs(t));
    const [px, py, pz] = rotateAxis(Math.cos(a) * r, t * 1.65, Math.sin(a) * r, 0, 0, 1, 0.41);
    const [tx, ty, tz] = rotateAxis(0, 1, 0, 0, 0, 1, 0.41);
    const [nx, ny, nz] = rotateAxis(Math.cos(a), 0, Math.sin(a), 0, 0, 1, 0.41);
    w.push(px, py + 0.18, pz, 0.94, 0.92, 0.78, 0.48, 0.95, 0.055, 0.015, 0.006, tx, ty, tz, nx, ny, nz);
  }

  // 5. Inner glowing star-core & translucent celestial nebula shell (crucial for transparent sorting demo!)
  for (let i = 0; i < 2400; i++) {
    const u = rng(), v = rng();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const shell = i < 1100;
    const r = shell ? 0.56 + (rng() - 0.5) * 0.03 : Math.pow(rng(), 0.75) * 0.44;
    const nx = Math.sin(phi) * Math.cos(theta);
    const ny = Math.cos(phi);
    const nz = Math.sin(phi) * Math.sin(theta);
    if (shell) {
      // Translucent glass celestial globe
      w.push(
        nx * r, ny * r + 0.18, nz * r, 0.24,
        0.38, 0.78, 1.0, 0.95,
        0.072, 0.072, 0.008,
        -Math.sin(theta), 0, Math.cos(theta), nx, ny, nz, 1,
      );
    } else {
      // Luminous inner solar/nebula ribbons
      const hot = 1 - r / 0.44;
      w.push(
        nx * r, ny * r + 0.18, nz * r, 0.35 + 0.45 * hot,
        0.55 + 0.45 * hot, 0.38 + 0.52 * hot, 0.98 - 0.2 * hot, 0.4,
        0.075 * (0.6 + 0.7 * (1 - hot)), 0.028, 0.012,
        -nz, 0.35, nx, nx, ny, nz, 1,
      );
    }
  }

  // 6. Floating translucent orbital dust wisps
  while (w.count < SPLAT_COUNT) {
    const a = rng() * Math.PI * 2;
    const r = 0.95 + rng() * 1.15;
    const y = (rng() - 0.5) * 1.35 + 0.18;
    const hue = rng();
    w.push(
      Math.cos(a) * r, y, Math.sin(a) * r, 0.14 + 0.16 * rng(),
      hue < 0.5 ? 0.45 : 0.95, hue < 0.5 ? 0.78 : 0.68, hue < 0.5 ? 1.0 : 0.38, 0.3,
      0.095, 0.026, 0.009,
      -Math.sin(a), 0.15, Math.cos(a), Math.cos(a), 0.4, Math.sin(a), 1,
    );
  }
}

function buildBonsai(w: SplatWriter, rng: () => number) {
  // 1. Celadon ceramic oval pot + dark rosewood tray
  for (let i = 0; i < 6000; i++) {
    const a = rng() * Math.PI * 2;
    const rx = 1.38, rz = 0.96;
    if (i < 1300) {
      // Rosewood stand
      const r = Math.sqrt(rng());
      w.push(
        Math.cos(a) * rx * 1.08 * r, -1.48 + (rng() - 0.5) * 0.06, Math.sin(a) * rz * 1.08 * r, 0.95,
        0.18, 0.10, 0.08, 0.35,
        0.062, 0.062, 0.011,
        -Math.sin(a), 0, Math.cos(a), 0, 1, 0,
      );
    } else if (i < 4900) {
      // Curved celadon pot wall
      const t = rng();
      const bulge = 0.84 + 0.20 * Math.sin(t * Math.PI * 0.85) + (t > 0.9 ? 0.06 : 0);
      const y = -1.42 + t * 0.56;
      const x = Math.cos(a) * rx * bulge;
      const z = Math.sin(a) * rz * bulge;
      const glaze = 0.82 + 0.16 * t + 0.05 * Math.sin(a * 6);
      w.push(
        x, y, z, 0.96,
        0.34 * glaze, 0.64 * glaze, 0.62 * glaze, 0.85,
        0.055, 0.042, 0.006,
        -Math.sin(a), 0, Math.cos(a), Math.cos(a) / rx, 0.18, Math.sin(a) / rz,
      );
    } else {
      // Mossy soil mound inside pot
      const r = Math.sqrt(rng());
      const x = Math.cos(a) * rx * 0.94 * r;
      const z = Math.sin(a) * rz * 0.94 * r;
      const y = -0.89 + 0.14 * (1 - r * r) + 0.04 * Math.sin(x * 4) * Math.cos(z * 4);
      const mossy = rng() < 0.72;
      w.push(
        x, y, z, 0.95,
        mossy ? 0.24 + 0.12 * rng() : 0.26, mossy ? 0.46 + 0.16 * rng() : 0.21, mossy ? 0.22 : 0.17, 0.15,
        0.058, 0.048, 0.011,
        -Math.sin(a), 0, Math.cos(a), 0, 1, 0,
      );
    }
  }

  // 2. Sculpted twisted bonsai trunk & primary branches
  const tips: [number, number, number, number][] = [];
  const drawBranch = (
    p0: [number, number, number], p1: [number, number, number], p2: [number, number, number],
    r0: number, r1: number, count: number,
  ) => {
    for (let i = 0; i < count; i++) {
      const t = rng();
      const mt = 1 - t;
      const cx = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
      const cy = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
      const cz = mt * mt * p0[2] + 2 * mt * t * p1[2] + t * t * p2[2];
      const tx = 2 * mt * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
      const ty = 2 * mt * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
      const tz = 2 * mt * (p1[2] - p0[2]) + 2 * t * (p2[2] - p1[2]);
      const tl = Math.hypot(tx, ty, tz) || 1;
      const ux = tx / tl, uy = ty / tl, uz = tz / tl;
      // Perpendicular basis
      let bx = -uz, by = 0, bz = ux;
      let bl = Math.hypot(bx, by, bz);
      if (bl < 1e-4) { bx = 1; by = 0; bz = 0; bl = 1; }
      bx /= bl; bz /= bl;
      const cx2 = uy * bz - uz * by, cy2 = uz * bx - ux * bz, cz2 = ux * by - uy * bx;
      const phi = rng() * Math.PI * 2;
      const rad = (r0 * (1 - t) + r1 * t) * (0.9 + 0.18 * Math.sin(t * 28 + phi * 3));
      const nx = Math.cos(phi) * bx + Math.sin(phi) * cx2;
      const ny = Math.cos(phi) * by + Math.sin(phi) * cy2;
      const nz = Math.cos(phi) * bz + Math.sin(phi) * cz2;
      const bark = 0.72 + 0.35 * Math.sin(t * 40 + phi * 4);
      w.push(
        cx + nx * rad, cy + ny * rad, cz + nz * rad, 0.97,
        0.34 * bark, 0.23 * bark, 0.17 * bark, 0.18,
        0.056, 0.022, 0.006,
        ux, uy, uz, nx, ny, nz,
      );
    }
    tips.push([p2[0], p2[1], p2[2], Math.max(0.45, r1 * 8.5)]);
  };

  drawBranch([-0.22, -0.84, 0.08], [-0.62, -0.15, -0.18], [-0.05, 0.56, 0.02], 0.23, 0.11, 3200);
  drawBranch([-0.05, 0.56, 0.02], [0.46, 0.96, 0.18], [0.76, 1.24, 0.08], 0.11, 0.055, 1600);
  drawBranch([-0.34, 0.06, -0.08], [-0.95, 0.32, 0.12], [-1.32, 0.52, 0.18], 0.12, 0.05, 1500);
  drawBranch([-0.14, 0.42, 0.0], [0.48, 0.48, -0.45], [0.96, 0.56, -0.62], 0.095, 0.045, 1300);
  drawBranch([0.16, 0.78, 0.08], [-0.42, 1.12, -0.35], [-0.76, 1.28, -0.42], 0.08, 0.04, 1200);
  drawBranch([-0.22, 0.28, -0.04], [0.22, 0.24, 0.58], [0.68, 0.34, 0.74], 0.085, 0.04, 1100);
  drawBranch([0.38, 1.02, 0.12], [0.12, 1.38, 0.32], [-0.14, 1.56, 0.18], 0.065, 0.035, 1000);

  // 3. Layered flat anisotropic jade leaves & sakura-ivory petals (huge anisotropy & sorting payoff!)
  const foliageBudget = SPLAT_COUNT - w.count - 2200;
  for (let i = 0; i < foliageBudget; i++) {
    const tip = tips[i % tips.length];
    const spread = tip[3];
    const a = rng() * Math.PI * 2;
    const rad = Math.pow(rng(), 0.55) * spread;
    const yOff = (rng() - 0.35) * spread * 0.48;
    const px = tip[0] + Math.cos(a) * rad;
    const py = tip[1] + yOff;
    const pz = tip[2] + Math.sin(a) * rad;
    const isBlossom = (i % 5) < 2;
    // Flat leaf/petal tangent oriented outward from canopy cluster
    const tilt = (rng() - 0.5) * 0.7;
    const nx = Math.cos(a) * 0.35 + (rng() - 0.5) * 0.3;
    const ny = 0.85 + tilt * 0.2;
    const nz = Math.sin(a) * 0.35 + (rng() - 0.5) * 0.3;
    if (isBlossom) {
      const blush = rng();
      w.push(
        px, py, pz, 0.68 + 0.24 * rng(),
        0.98, 0.72 + 0.24 * blush, 0.82 + 0.16 * blush, 0.55,
        0.066, 0.034, 0.004,
        Math.cos(a + tilt), 0.2, Math.sin(a + tilt), nx, ny, nz, 1,
      );
    } else {
      const sunlit = Math.max(0, Math.min(1, 0.5 + yOff * 1.4));
      w.push(
        px, py, pz, 0.78 + 0.18 * rng(),
        0.14 + 0.16 * sunlit, 0.48 + 0.32 * sunlit, 0.34 + 0.18 * sunlit, 0.4,
        0.072, 0.028, 0.004,
        -Math.sin(a + tilt), 0.15, Math.cos(a + tilt), nx, ny, nz,
      );
    }
  }

  // 4. Translucent floating dew mist & drifting petals around the canopy
  while (w.count < SPLAT_COUNT) {
    const a = rng() * Math.PI * 2;
    const r = 0.4 + rng() * 1.7;
    const y = -0.9 + rng() * 2.5;
    const petal = rng() < 0.45;
    w.push(
      Math.cos(a) * r, y, Math.sin(a) * r, petal ? 0.62 : 0.14,
      petal ? 0.99 : 0.68, petal ? 0.78 : 0.92, petal ? 0.88 : 0.96, 0.35,
      petal ? 0.048 : 0.16, petal ? 0.022 : 0.09, petal ? 0.004 : 0.02,
      Math.cos(a), 0.3, Math.sin(a), -Math.sin(a), 0.8, Math.cos(a), 1,
    );
  }
}

function buildCoral(w: SplatWriter, rng: () => number) {
  // 1. Undulating basalt reef seabed with caustic dapples
  for (let i = 0; i < 6500; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 1.95;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = -1.35 + 0.24 * Math.exp(-r * r * 0.55) + 0.09 * Math.sin(x * 2.8) * Math.cos(z * 2.5);
    const caustic = Math.pow(0.5 + 0.5 * Math.sin(x * 5.5 + z * 4.2) * Math.cos(x * 3.8 - z * 5.1), 3);
    w.push(
      x, y, z, 0.95,
      0.11 + 0.22 * caustic, 0.19 + 0.42 * caustic, 0.27 + 0.48 * caustic, 0.25,
      0.068, 0.056, 0.009,
      -Math.sin(a), 0, Math.cos(a), 0, 1, 0,
    );
  }

  // 2. Paper-thin fluted sea fans (vivid anisotropic plates!)
  const fans = [
    { cx: -0.78, cz: -0.35, yaw: 0.45, h: 1.45, spread: 0.95, col: [0.95, 0.28, 0.58] },
    { cx: 0.72, cz: -0.45, yaw: -0.62, h: 1.32, spread: 0.88, col: [0.98, 0.52, 0.24] },
    { cx: -0.05, cz: -0.78, yaw: 0.12, h: 1.62, spread: 1.05, col: [0.22, 0.88, 0.82] },
  ];
  for (const fan of fans) {
    const cy = Math.cos(fan.yaw), sy = Math.sin(fan.yaw);
    for (let i = 0; i < 3400; i++) {
      const u = rng(); // height along fan
      const v = (rng() - 0.5) * 2; // span
      const width = fan.spread * Math.pow(u, 0.65) * (1 - 0.18 * u * u);
      const lx = v * width;
      const ly = u * fan.h;
      const wave = 0.13 * Math.sin(v * 6.5 + u * 3.0) * u;
      // Ribbed vein pattern
      const vein = Math.pow(0.5 + 0.5 * Math.cos(v * 18 * Math.PI * 0.25), 2);
      const px = fan.cx + lx * cy - wave * sy;
      const pz = fan.cz + lx * sy + wave * cy;
      const py = -1.16 + ly;
      const tipGlow = Math.pow(u, 1.5);
      w.push(
        px, py, pz, 0.76 + 0.2 * vein,
        Math.min(1, fan.col[0] * (0.65 + 0.55 * tipGlow)),
        Math.min(1, fan.col[1] * (0.65 + 0.55 * tipGlow) + 0.15 * vein),
        Math.min(1, fan.col[2] * (0.65 + 0.55 * tipGlow) + 0.12 * vein),
        0.5,
        0.055, 0.022, 0.0038,
        cy * v * 0.4, 0.92, sy * v * 0.4, -sy, 0.1, cy,
      );
    }
  }

  // 3. Branching staghorn coral clusters
  const stalks = [
    { x: -0.25, z: 0.35, dx: -0.35, dz: 0.25, h: 1.15, col: [0.22, 0.85, 0.95] },
    { x: 0.32, z: 0.42, dx: 0.38, dz: 0.18, h: 1.05, col: [0.98, 0.44, 0.62] },
    { x: 0.02, z: 0.08, dx: 0.08, dz: 0.32, h: 1.28, col: [0.98, 0.76, 0.28] },
    { x: -0.68, z: 0.58, dx: -0.22, dz: 0.35, h: 0.86, col: [0.58, 0.48, 1.0] },
    { x: 0.78, z: 0.25, dx: 0.28, dz: -0.18, h: 0.95, col: [0.34, 0.96, 0.68] },
  ];
  for (const s of stalks) {
    for (let i = 0; i < 1600; i++) {
      const t = rng();
      const fork = t > 0.45 && (i & 1) ? 1 : -1;
      const ft = Math.max(0, t - 0.45);
      const cx = s.x + s.dx * t + fork * ft * 0.48;
      const cy = -1.16 + s.h * t;
      const cz = s.z + s.dz * t + fork * ft * 0.28;
      const phi = rng() * Math.PI * 2;
      const rad = 0.085 * (1 - 0.58 * t);
      const nx = Math.cos(phi), nz = Math.sin(phi);
      const glow = 0.6 + 0.5 * t;
      w.push(
        cx + nx * rad, cy, cz + nz * rad, 0.94,
        Math.min(1, s.col[0] * glow), Math.min(1, s.col[1] * glow), Math.min(1, s.col[2] * glow), 0.6,
        0.048, 0.024, 0.006,
        s.dx * 0.5, 1, s.dz * 0.5, nx, 0.15, nz,
      );
    }
  }

  // 4. Translucent bioluminescent jellyfish bells + trailing ribbons (showcases alpha sorting!)
  const jellies = [
    { x: -0.12, y: 0.82, z: 0.35, r: 0.42, col: [0.42, 0.88, 1.0] },
    { x: 0.68, y: 0.52, z: 0.58, r: 0.29, col: [0.95, 0.46, 0.98] },
    { x: -0.78, y: 0.68, z: 0.42, r: 0.26, col: [0.48, 1.0, 0.78] },
  ];
  for (const j of jellies) {
    for (let i = 0; i < 2000; i++) {
      if (i < 1300) {
        // Translucent bell dome
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(rng()); // upper hemisphere
        const rr = j.r * (1 + 0.08 * Math.sin(theta * 8) * Math.sin(phi));
        const nx = Math.sin(phi) * Math.cos(theta);
        const ny = Math.cos(phi);
        const nz = Math.sin(phi) * Math.sin(theta);
        const rim = Math.pow(Math.sin(phi), 2);
        w.push(
          j.x + nx * rr, j.y + ny * rr * 0.78, j.z + nz * rr, 0.24 + 0.34 * rim,
          j.col[0] + 0.2 * rim, j.col[1] + 0.15 * rim, j.col[2], 0.9,
          0.056, 0.044, 0.005,
          -Math.sin(theta), 0, Math.cos(theta), nx, ny, nz, 1,
        );
      } else {
        // Trailing translucent tentacles
        const strand = i % 10;
        const ta = (strand * Math.PI * 2) / 10;
        const t = rng();
        const sway = Math.sin(t * 7 + strand) * 0.09 * t;
        const px = j.x + Math.cos(ta) * j.r * 0.55 + sway;
        const pz = j.z + Math.sin(ta) * j.r * 0.55 + Math.cos(t * 6 + strand) * 0.07 * t;
        const py = j.y - t * j.r * 2.1;
        w.push(
          px, py, pz, 0.42 * (1 - 0.55 * t),
          j.col[0], j.col[1], j.col[2], 0.5,
          0.052, 0.012, 0.004,
          0, -1, 0, Math.cos(ta), 0, Math.sin(ta), 1,
        );
      }
    }
  }

  // 5. Drifting underwater plankton & caustic motes
  while (w.count < SPLAT_COUNT) {
    const a = rng() * Math.PI * 2;
    const r = 0.2 + rng() * 1.9;
    const y = -1.1 + rng() * 2.6;
    w.push(
      Math.cos(a) * r, y, Math.sin(a) * r, 0.16 + 0.24 * rng(),
      0.42, 0.92, 0.98, 0.4,
      0.042, 0.018, 0.008,
      -Math.sin(a), 0.2, Math.cos(a), 0, 1, 0, 1,
    );
  }
}

export function generateExhibit(id: ExhibitId): Float32Array {
  const seed = id === 'armillary' ? 2301 : id === 'bonsai' ? 2302 : 2303;
  const rng = mulberry32(seed);
  const writer = new SplatWriter();
  if (id === 'armillary') buildArmillary(writer, rng);
  else if (id === 'bonsai') buildBonsai(writer, rng);
  else buildCoral(writer, rng);
  writer.shuffle(rng);
  return writer.data;
}
