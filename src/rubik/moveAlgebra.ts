import {
  invertMove,
  recommendedScrambleLength,
  type Axis,
  type CubeMove,
  type MoveTurns,
} from './types';

function normalizeQuarterTurns(total: number): MoveTurns | 0 {
  const mod = ((total % 4) + 4) % 4;
  if (mod === 0) return 0;
  if (mod === 1) return 1;
  if (mod === 2) return 2;
  return -1;
}

/**
 * 任意 N×N×N 魔方旋转历史代数化简：
 * - 同一旋转轴上的所有层 (0 .. N-1) 彼此可交换；
 * - 合并同轴同层的连续转动（模 4：0 抵消，2 为 180°，3 为 -90°）；
 * - 若同一轴的全部 N 层同步旋转了相同角度（等价于整体旋转），在化简后保持无冗余；
 * - 迭代化简直至不动点，确保逐步还原序列紧凑无往返。
 */
export function reduceMoves(moves: readonly CubeMove[], order: number): CubeMove[] {
  let current = moves.map((m) => ({ ...m }));

  let changed = true;
  while (changed) {
    changed = false;
    const next: CubeMove[] = [];

    let i = 0;
    while (i < current.length) {
      const axis = current[i].axis;
      const runStart = i;
      const acc = new Map<number, number>();

      while (i < current.length && current[i].axis === axis) {
        const move = current[i];
        acc.set(move.layer, (acc.get(move.layer) ?? 0) + move.turns);
        i++;
      }

      const runLength = i - runStart;
      const simplifiedRun: CubeMove[] = [];
      for (let layer = order - 1; layer >= 0; layer--) {
        const raw = acc.get(layer);
        if (raw === undefined) continue;
        const norm = normalizeQuarterTurns(raw);
        if (norm !== 0) {
          simplifiedRun.push({ axis, layer, turns: norm });
        }
      }

      if (simplifiedRun.length !== runLength) {
        changed = true;
      } else {
        for (let k = 0; k < runLength; k++) {
          if (
            simplifiedRun[k].layer !== current[runStart + k].layer ||
            simplifiedRun[k].turns !== current[runStart + k].turns
          ) {
            changed = true;
            break;
          }
        }
      }

      next.push(...simplifiedRun);
    }

    current = next;
  }

  return current;
}

/**
 * 基于化简后的历史生成逐步还原队列
 */
export function buildSolveQueue(history: readonly CubeMove[], order: number): CubeMove[] {
  const reduced = reduceMoves(history, order);
  const plan: CubeMove[] = [];
  for (let i = reduced.length - 1; i >= 0; i--) {
    plan.push(invertMove(reduced[i]));
  }
  return plan;
}

/**
 * 通用 N×N×N 随机打乱器：
 * - 2×2 按 WCA 惯例仅拧正半轴三面 (R/U/F)，避免两层同轴互抵等价于整体旋转；
 * - 3×3 及以上随机覆盖全部外层与内层，避免连续重复同轴同层或同轴连续三步。
 */
export function generateScramble(order: number, length = recommendedScrambleLength(order)): CubeMove[] {
  const axes: Axis[] = ['x', 'y', 'z'];
  const turnsOptions: MoveTurns[] = [1, -1, 2];
  const result: CubeMove[] = [];

  for (let i = 0; i < length; i++) {
    const prev = result[i - 1];
    const prev2 = result[i - 2];

    let candidates: Array<{ axis: Axis; layer: number }> = [];

    if (order === 2) {
      // 2×2 仅需 R/U/F (layer = 1) 即可遍历全部可达状态且无冗余轴切换
      candidates = axes
        .filter((axis) => !prev || prev.axis !== axis)
        .map((axis) => ({ axis, layer: 1 }));
    } else {
      for (const axis of axes) {
        // 避免同轴连续三步以上
        if (prev && prev2 && prev.axis === axis && prev2.axis === axis) {
          continue;
        }
        for (let layer = 0; layer < order; layer++) {
          // 避免紧邻一步重复同一层
          if (prev && prev.axis === axis && prev.layer === layer) {
            continue;
          }
          // 奇数阶适当降低纯中层在打乱中的占比（仍保留高阶内层打乱）
          if (order === 3 && layer === 1) {
            continue;
          }
          candidates.push({ axis, layer });
        }
      }
    }

    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const turns = turnsOptions[Math.floor(Math.random() * turnsOptions.length)];
    result.push({ axis: pick.axis, layer: pick.layer, turns });
  }

  return result;
}
