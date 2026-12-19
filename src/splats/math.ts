export interface ProjectedEllipse {
  visible: boolean;
  depth: number;
  ndcX: number;
  ndcY: number;
  cov00: number;
  cov01: number;
  cov11: number;
  axisAX: number;
  axisAY: number;
  axisBX: number;
  axisBY: number;
  radius: number;
}

/** Convert a unit quaternion (x, y, z, w) to a row-major 3x3 rotation matrix. */
export function quatToMat3(qx: number, qy: number, qz: number, qw: number): Float32Array {
  const inv = 1 / Math.hypot(qx, qy, qz, qw);
  const x = qx * inv, y = qy * inv, z = qz * inv, w = qw * inv;
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  return new Float32Array([
    1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy),
    2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx),
    2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy),
  ]);
}

/** Symmetric 3D covariance Sigma = R * diag(s^2) * R^T packed as [c00, c01, c02, c11, c12, c22]. */
export function covariance3D(
  qx: number, qy: number, qz: number, qw: number,
  sx: number, sy: number, sz: number,
  anisotropic = true,
): Float32Array {
  if (!anisotropic) {
    const r = Math.cbrt(Math.max(1e-12, sx * sy * sz));
    const v = r * r;
    return new Float32Array([v, 0, 0, v, 0, v]);
  }
  const R = quatToMat3(qx, qy, qz, qw);
  // M = R * S
  const m00 = R[0] * sx, m01 = R[1] * sy, m02 = R[2] * sz;
  const m10 = R[3] * sx, m11 = R[4] * sy, m12 = R[5] * sz;
  const m20 = R[6] * sx, m21 = R[7] * sy, m22 = R[8] * sz;
  return new Float32Array([
    m00 * m00 + m01 * m01 + m02 * m02,
    m00 * m10 + m01 * m11 + m02 * m12,
    m00 * m20 + m01 * m21 + m02 * m22,
    m10 * m10 + m11 * m11 + m12 * m12,
    m10 * m20 + m11 * m21 + m12 * m22,
    m20 * m20 + m21 * m21 + m22 * m22,
  ]);
}

/**
 * EWA splatting projection (Zwicker et al. / Kerbl et al. 3DGS).
 * `view` is a column-major 4x4 Three.js view matrix (right-handed, looking down -Z).
 */
export function projectGaussian2D(
  px: number, py: number, pz: number,
  cov: ArrayLike<number>,
  view: ArrayLike<number>,
  fx: number, fy: number,
  width: number, height: number,
  near = 0.2, far = 40,
): ProjectedEllipse {
  const vx = view[0] * px + view[4] * py + view[8] * pz + view[12];
  const vy = view[1] * px + view[5] * py + view[9] * pz + view[13];
  const vz = view[2] * px + view[6] * py + view[10] * pz + view[14];
  const tz = -vz;
  if (tz <= near || tz >= far) {
    return {
      visible: false, depth: tz, ndcX: 0, ndcY: 0,
      cov00: 0, cov01: 0, cov11: 0, axisAX: 0, axisAY: 0, axisBX: 0, axisBY: 0, radius: 0,
    };
  }
  const ndcX = (vx * fx) / (tz * width * 0.5);
  const ndcY = (vy * fy) / (tz * height * 0.5);

  // Clamp off-frustum x/y before Jacobian to avoid extreme distortion near edges.
  const limX = (width * 0.65) / fx;
  const limY = (height * 0.65) / fy;
  const tx = Math.max(-limX, Math.min(limX, vx / tz)) * tz;
  const ty = Math.max(-limY, Math.min(limY, vy / tz)) * tz;

  // Jacobian of screen-space (x_px, y_px) w.r.t. camera-space (vx, vy, vz), with tz = -vz:
  // x_px = fx * vx / (-vz) => dx/dvx = fx/tz, dx/dvz = fx*vx/tz^2
  // y_px = fy * vy / (-vz) => dy/dvy = fy/tz, dy/dvz = fy*vy/tz^2
  const j00 = fx / tz, j02 = (fx * tx) / (tz * tz);
  const j11 = fy / tz, j12 = (fy * ty) / (tz * tz);

  // T = J * W (2x3), where W is upper-left 3x3 of view (column-major -> row r is view[r], view[4+r], view[8+r])
  const t00 = j00 * view[0] + j02 * view[2];
  const t01 = j00 * view[4] + j02 * view[6];
  const t02 = j00 * view[8] + j02 * view[10];
  const t10 = j11 * view[1] + j12 * view[2];
  const t11 = j11 * view[5] + j12 * view[6];
  const t12 = j11 * view[9] + j12 * view[10];

  // Sigma2D = T * cov * T^T + 0.3 * I
  const c00 = cov[0], c01 = cov[1], c02 = cov[2], c11 = cov[3], c12 = cov[4], c22 = cov[5];
  const tc00 = t00 * c00 + t01 * c01 + t02 * c02;
  const tc01 = t00 * c01 + t01 * c11 + t02 * c12;
  const tc02 = t00 * c02 + t01 * c12 + t02 * c22;
  const tc10 = t10 * c00 + t11 * c01 + t12 * c02;
  const tc11 = t10 * c01 + t11 * c11 + t12 * c12;
  const tc12 = t10 * c02 + t11 * c12 + t12 * c22;

  const a = tc00 * t00 + tc01 * t01 + tc02 * t02 + 0.3;
  const b = tc00 * t10 + tc01 * t11 + tc02 * t12;
  const c = tc10 * t10 + tc11 * t11 + tc12 * t12 + 0.3;

  const mid = 0.5 * (a + c);
  const diff = 0.5 * (a - c);
  const disc = Math.sqrt(Math.max(0, diff * diff + b * b));
  const lam1 = Math.max(0.1, mid + disc);
  const lam2 = Math.max(0.1, mid - disc);
  const std1 = Math.sqrt(lam1);
  const std2 = Math.sqrt(lam2);

  let ex = 1, ey = 0;
  if (Math.abs(b) > 1e-6 || Math.abs(diff) > 1e-6) {
    const vxE = b;
    const vyE = lam1 - a;
    const len = Math.hypot(vxE, vyE);
    if (len > 1e-6) {
      ex = vxE / len;
      ey = vyE / len;
    } else if (c > a) {
      ex = 0;
      ey = 1;
    }
  }
  const radius = Math.ceil(3 * std1);
  const visible = Math.abs(ndcX) < 1.35 && Math.abs(ndcY) < 1.35;
  return {
    visible, depth: tz, ndcX, ndcY,
    cov00: a, cov01: b, cov11: c,
    axisAX: ex * std1, axisAY: ey * std1,
    axisBX: -ey * std2, axisBY: ex * std2,
    radius,
  };
}

/** Map camera-space depth tz in [near, far] into a 16-bit key where 0 = farthest, 65534 = nearest. */
export function depthSortKey(tz: number, near = 0.2, far = 40): number {
  const t = Math.max(0, Math.min(1, (tz - near) / (far - near)));
  // Back-to-front ascending key: larger tz -> smaller key.
  return Math.round((1 - t) * 65534);
}
