/**
 * 确定性 2D 价值噪声与山脊 FBM，用于在 CPU 侧生成桂林/黄山风格的喀斯特水墨山脉网格，
 * 并确保松树、河岸与水深焦散与真实地形高度严丝合缝。
 */
function fract(x: number): number {
  return x - Math.floor(x);
}

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return fract(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, z * freq);
    // 轻微旋转消除轴向晶格感
    const nx = x * 0.8 - z * 0.6;
    const nz = x * 0.6 + z * 0.8;
    x = nx;
    z = nz;
    freq *= 2.04;
    amp *= 0.5;
  }
  return value;
}

function ridgedFbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq);
    const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += amp * ridge * ridge;
    const nx = x * 0.82 - z * 0.57;
    const nz = x * 0.57 + z * 0.82;
    x = nx;
    z = nz;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 曲折江流中心线 X(z)，构造“之”字形中国山水画透视纵深构图
 */
export function getRiverCenterX(z: number): number {
  return Math.sin(z * 0.048) * 7.5 + Math.cos(z * 0.023 + 0.6) * 3.2;
}

/**
 * 江面半宽（近景开阔，远景收束入云深处）
 */
export function getRiverHalfWidth(z: number): number {
  const base = 7.4 + Math.sin(z * 0.07) * 1.4;
  const distantNarrow = smoothstep(-58, 12, z);
  return base * (0.58 + 0.42 * distantNarrow);
}

interface PeakDef {
  x: number;
  z: number;
  radius: number;
  height: number;
  sharpness: number;
}

/**
 * 精选主次分明的喀斯特峰峦布局（遵循国画“三远法”：近景低崖夹岸、中景双峰对峙、远景层峦留白）
 */
const HERO_PEAKS: PeakDef[] = [
  // 近景左右低崖（托底不挡视线，形成画框）
  { x: -20.5, z: 18, radius: 11.0, height: 10.5, sharpness: 1.5 },
  { x: 21.5, z: 16, radius: 10.5, height: 9.8, sharpness: 1.45 },
  // 中近景奇峰（浓墨压阵）
  { x: -17.5, z: 2, radius: 12.5, height: 18.5, sharpness: 1.65 },
  { x: 19.5, z: -2, radius: 12.5, height: 17.5, sharpness: 1.6 },
  // 中景核心双峰（溪山行旅式雄浑主峰，中央留出“之”字烟波江峡与红日空间）
  { x: -14.5, z: -18, radius: 13.0, height: 24.5, sharpness: 1.75 },
  { x: 16.0, z: -20, radius: 13.0, height: 23.0, sharpness: 1.7 },
  { x: -29.0, z: -24, radius: 15.0, height: 27.5, sharpness: 1.55 },
  { x: 30.0, z: -26, radius: 15.0, height: 25.5, sharpness: 1.5 },
  // 远景层峦淡墨剪影（留出正中偏右红日留白口）
  { x: -12.0, z: -44, radius: 16.0, height: 29.0, sharpness: 1.6 },
  { x: 21.0, z: -46, radius: 16.5, height: 27.5, sharpness: 1.5 },
  { x: -30.0, z: -50, radius: 18.0, height: 28.0, sharpness: 1.45 },
  { x: 2.0, z: -64, radius: 20.0, height: 23.0, sharpness: 1.4 },
];

/**
 * 计算任意世界坐标 (x, z) 的水墨山脉高程 y（江面位于 y = 0）
 */
export function sampleMountainHeight(x: number, z: number): number {
  const riverX = getRiverCenterX(z);
  const riverHalfW = getRiverHalfWidth(z);
  const distFromRiver = Math.abs(x - riverX);

  // 江槽平滑下凹，河岸陡峭升起
  const riverMask = smoothstep(riverHalfW * 0.72, riverHalfW + 8.5, distFromRiver);

  // 基础连绵群山脊线
  const ridge = ridgedFbm2D(x * 0.042 + 4.3, z * 0.042 - 2.1, 4);
  const detail = fbm2D(x * 0.11 - 1.7, z * 0.11 + 5.2, 4);
  let h = (ridge * 15.5 + detail * 4.5) * riverMask;

  // 叠加精选喀斯特主峰，形成陡峭挺拔的国画石峰剪影
  for (const peak of HERO_PEAKS) {
    const dx = x - peak.x;
    const dz = z - peak.z;
    const d = Math.hypot(dx, dz);
    if (d < peak.radius * 1.4) {
      const falloff = Math.max(0, 1 - d / (peak.radius * 1.35));
      const spire = Math.pow(falloff, peak.sharpness);
      const rockCarve = 0.78 + 0.35 * ridgedFbm2D(x * 0.09 + peak.x, z * 0.09 + peak.z, 3);
      h += peak.height * spire * rockCarve * (0.25 + 0.75 * riverMask);
    }
  }

  // 河床微凹至 -1.4，确保水面焦散有真实的岸边浅水过渡
  const bedDepth = -1.4 * (1 - riverMask);
  // 相机前方近处稍微压低，确保视野开阔不遮挡
  const frontClear = smoothstep(38, 22, z);
  return bedDepth + h * (0.35 + 0.65 * frontClear);
}
