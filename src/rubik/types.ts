export type Axis = 'x' | 'y' | 'z';
export type OuterFaceName = 'U' | 'D' | 'L' | 'R' | 'F' | 'B';
export type MoveTurns = 1 | -1 | 2;

export const MIN_CUBE_ORDER = 2;
export const MAX_CUBE_ORDER = 8;
export const DEFAULT_CUBE_ORDER = 3;

/**
 * 通用 N×N×N 魔方单步切片旋转：
 * - axis: 旋转轴 ('x' | 'y' | 'z')
 * - layer: 沿正轴方向的整数层索引 (0 .. order - 1)
 *     - x: 0 = L 外层, order - 1 = R 外层
 *     - y: 0 = D 外层, order - 1 = U 外层
 *     - z: 0 = B 外层, order - 1 = F 外层
 * - turns: 右手法则下绕正坐标轴的 90° 旋转次数 (1 = +90°, -1 = -90°, 2 = 180°)
 */
export interface CubeMove {
  axis: Axis;
  layer: number;
  turns: MoveTurns;
}

export const OUTER_FACES: OuterFaceName[] = ['U', 'D', 'L', 'R', 'F', 'B'];

interface FaceOrientation {
  axis: Axis;
  /** true 表示位于该轴正方向 (layer = order - 1)，false 表示位于负方向 (layer = 0) */
  positiveEnd: boolean;
  /** 面向该外表面顺时针 90° 对应的右手法则符号 (+1 或 -1) */
  cwSign: 1 | -1;
}

export const OUTER_FACE_ORIENTATION: Record<OuterFaceName, FaceOrientation> = {
  R: { axis: 'x', positiveEnd: true, cwSign: -1 },
  L: { axis: 'x', positiveEnd: false, cwSign: 1 },
  U: { axis: 'y', positiveEnd: true, cwSign: -1 },
  D: { axis: 'y', positiveEnd: false, cwSign: 1 },
  F: { axis: 'z', positiveEnd: true, cwSign: -1 },
  B: { axis: 'z', positiveEnd: false, cwSign: 1 },
};

/**
 * 根据外表面名、层深度（1 = 外层, 2 = 第二层 ...）和顺逆时针方向构造标准 CubeMove
 */
export function createFaceMove(
  face: OuterFaceName,
  cw: boolean,
  order: number,
  depth = 1,
): CubeMove {
  const info = OUTER_FACE_ORIENTATION[face];
  const clampedDepth = Math.max(1, Math.min(order, depth));
  const layer = info.positiveEnd ? order - clampedDepth : clampedDepth - 1;
  const turns: MoveTurns = (cw ? info.cwSign : -info.cwSign) as MoveTurns;
  return { axis: info.axis, layer, turns };
}

/**
 * 按标准 WCA / SiGN 记号格式化任意阶魔方单步旋转：
 * - 外层: U / U' / U2 / R / L / F / B / D
 * - 奇数阶正中层: M / E / S
 * - 高阶内层: 2R / 2U' / 3F2 / 2L 等（数字表示距最近外表面的层深）
 */
export function formatMove(move: CubeMove, order: number): string {
  const { axis, layer, turns } = move;
  const mid = (order - 1) / 2;
  const isOddCenter = order % 2 === 1 && layer === mid;

  let label: string;
  let cwSign: 1 | -1;

  if (isOddCenter) {
    if (axis === 'x') {
      label = 'M';
      cwSign = 1;
    } else if (axis === 'y') {
      label = 'E';
      cwSign = 1;
    } else {
      label = 'S';
      cwSign = -1;
    }
  } else if (layer > mid) {
    const depth = order - layer; // 1 = 最外层
    const face = axis === 'x' ? 'R' : axis === 'y' ? 'U' : 'F';
    label = depth === 1 ? face : `${depth}${face}`;
    cwSign = OUTER_FACE_ORIENTATION[face].cwSign;
  } else {
    const depth = layer + 1; // 1 = 最外层
    const face = axis === 'x' ? 'L' : axis === 'y' ? 'D' : 'B';
    label = depth === 1 ? face : `${depth}${face}`;
    cwSign = OUTER_FACE_ORIENTATION[face].cwSign;
  }

  if (turns === 2) return `${label}2`;
  return turns === cwSign ? label : `${label}'`;
}

export function invertMove(move: CubeMove): CubeMove {
  if (move.turns === 2) {
    return { axis: move.axis, layer: move.layer, turns: 2 };
  }
  return {
    axis: move.axis,
    layer: move.layer,
    turns: (move.turns === 1 ? -1 : 1) as MoveTurns,
  };
}

export function recommendedScrambleLength(order: number): number {
  const table: Record<number, number> = {
    2: 11,
    3: 20,
    4: 32,
    5: 44,
    6: 56,
    7: 68,
    8: 78,
  };
  return table[order] ?? Math.min(80, Math.max(12, order * 10));
}

export function recommendedScrambleStepMs(order: number): number {
  if (order <= 2) return 100;
  if (order === 3) return 90;
  if (order === 4) return 72;
  if (order === 5) return 60;
  if (order === 6) return 52;
  return 44;
}

export type CubeActivityMode = 'idle' | 'scrambling' | 'solving';

export interface RubikStateSnapshot {
  order: number;
  cubieCount: number;
  solved: boolean;
  turning: boolean;
  mode: CubeActivityMode;
  moveCount: number;
  remainingSolveSteps: number;
  solvePlan: CubeMove[];
  currentStepIndex: number;
  lastMoveLabel: string;
}
