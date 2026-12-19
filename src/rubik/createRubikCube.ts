import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  DEFAULT_CUBE_ORDER,
  MAX_CUBE_ORDER,
  MIN_CUBE_ORDER,
  formatMove,
  invertMove,
  recommendedScrambleLength,
  recommendedScrambleStepMs,
  type Axis,
  type CubeActivityMode,
  type CubeMove,
  type RubikStateSnapshot,
} from './types';
import {
  buildSolveQueue,
  generateScramble,
  reduceMoves,
} from './moveAlgebra';
import {
  createRubikMaterials,
  type FaceColorKey,
  type RubikMaterials,
} from './materials';

export interface CubieEntity {
  group: THREE.Group;
  /** 0 .. order - 1 的整数网格索引 */
  gx: number;
  gy: number;
  gz: number;
  /** 初始位置（用于瞬时重置） */
  initGx: number;
  initGy: number;
  initGz: number;
  stickers: StickerMeta[];
}

export interface StickerMeta {
  mesh: THREE.Mesh;
  cubie: CubieEntity;
  colorKey: FaceColorKey;
  localNormal: THREE.Vector3;
}

export interface MoveAudioHooks {
  onTurnStart?: (
    move: CubeMove,
    source: QueuedMove['source'],
    stepIndex: number,
    totalSteps: number,
  ) => void;
  onSolved?: () => void;
  onStateChange?: (snapshot: RubikStateSnapshot) => void;
}

interface QueuedMove {
  move: CubeMove;
  durationMs: number;
  source: 'manual' | 'scramble' | 'auto' | 'undo';
  recordHistory: boolean;
  stepIndex: number;
  totalSteps: number;
}

interface ActiveTurn {
  item: QueuedMove;
  cubies: CubieEntity[];
  axis: Axis;
  targetAngle: number;
  elapsedMs: number;
}

const TOTAL_CUBE_SPAN = 3.06;

/**
 * 将旋转矩阵的三个基向量精确对齐到最接近的正交轴 (±X, ±Y, ±Z)，
 * 彻底消除任意阶魔方连续旋转后的浮点累计漂移。
 */
function snapQuaternionTo90Deg(quat: THREE.Quaternion): void {
  const m = new THREE.Matrix4().makeRotationFromQuaternion(quat);
  const ex = new THREE.Vector3();
  const ey = new THREE.Vector3();
  const ez = new THREE.Vector3();
  m.extractBasis(ex, ey, ez);

  const snapAxis = (v: THREE.Vector3) => {
    const ax = Math.abs(v.x);
    const ay = Math.abs(v.y);
    const az = Math.abs(v.z);
    if (ax >= ay && ax >= az) {
      v.set(Math.sign(v.x) || 1, 0, 0);
    } else if (ay >= ax && ay >= az) {
      v.set(0, Math.sign(v.y) || 1, 0);
    } else {
      v.set(0, 0, Math.sign(v.z) || 1);
    }
  };

  snapAxis(ex);
  snapAxis(ey);
  ez.crossVectors(ex, ey);
  m.makeBasis(ex, ey, ez);
  quat.setFromRotationMatrix(m);
}

export interface RubikCubeController {
  root: THREE.Group;
  order: number;
  materials: RubikMaterials;
  interactiveMeshes: THREE.Mesh[];
  lookupCubieByMesh: (mesh: THREE.Object3D) => CubieEntity | null;
  manualMove: (move: CubeMove) => void;
  scramble: (length?: number) => void;
  startAutoSolve: (stepDurationMs?: number) => void;
  pauseAutoSolve: () => void;
  stepSolveOnce: () => void;
  undo: () => void;
  reset: () => void;
  setSolveSpeed: (stepDurationMs: number) => void;
  update: (dtSeconds: number) => void;
  getSnapshot: () => RubikStateSnapshot;
  isActive: () => boolean;
  dispose: () => void;
}

/**
 * 构建支持任意 N×N×N（2阶 ~ 8阶）的 WebGPU + TSL 魔方引擎：
 * - 固定整体物理尺寸 (TOTAL_CUBE_SPAN)，按阶数自动缩放子块、圆角与贴片；
 * - 仅实例化可见外壳块 (N³ - (N-2)³)，大幅减少高阶魔方的几何与渲染开销；
 * - 0 .. N-1 统一离散整数网格坐标，同时无缝兼容奇数阶与偶数阶。
 */
export function createRubikCube(
  rawOrder = DEFAULT_CUBE_ORDER,
  hooks: MoveAudioHooks = {},
): RubikCubeController {
  const order = Math.max(MIN_CUBE_ORDER, Math.min(MAX_CUBE_ORDER, Math.round(rawOrder)));
  const spacing = TOTAL_CUBE_SPAN / order;
  const halfOffset = (order - 1) * 0.5;
  const cubieSize = spacing * (order >= 6 ? 0.935 : 0.945);
  const bevelRadius = cubieSize * (order >= 6 ? 0.11 : 0.095);
  const bevelSegments = order >= 6 ? 2 : 4;
  const stickerSize = cubieSize * 0.81;
  const stickerThickness = cubieSize * 0.038;
  const stickerOffset = cubieSize * 0.5 + stickerThickness * 0.34;

  const gridToWorld = (index: number) => (index - halfOffset) * spacing;
  const worldToGrid = (coord: number) => {
    const idx = Math.round(coord / spacing + halfOffset);
    return Math.max(0, Math.min(order - 1, idx));
  };

  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);

  const materials = createRubikMaterials();
  const coreGeo = new RoundedBoxGeometry(
    cubieSize,
    cubieSize,
    cubieSize,
    bevelSegments,
    bevelRadius,
  );
  const stickerGeo = new RoundedBoxGeometry(
    stickerSize,
    stickerSize,
    stickerThickness,
    order >= 6 ? 2 : 3,
    stickerThickness * 0.4,
  );

  const cubies: CubieEntity[] = [];
  const allStickers: StickerMeta[] = [];
  const interactiveMeshes: THREE.Mesh[] = [];
  const meshToCubie = new Map<THREE.Object3D, CubieEntity>();

  const buildSticker = (
    cubie: CubieEntity,
    colorKey: FaceColorKey,
    normal: THREE.Vector3,
  ) => {
    const mesh = new THREE.Mesh(stickerGeo, materials.stickerMaterials[colorKey]);
    mesh.position.copy(normal).multiplyScalar(stickerOffset);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    cubie.group.add(mesh);

    const meta: StickerMeta = {
      mesh,
      cubie,
      colorKey,
      localNormal: normal.clone(),
    };
    cubie.stickers.push(meta);
    allStickers.push(meta);
    interactiveMeshes.push(mesh);
    meshToCubie.set(mesh, cubie);
  };

  const maxIdx = order - 1;
  for (let gx = 0; gx < order; gx++) {
    for (let gy = 0; gy < order; gy++) {
      for (let gz = 0; gz < order; gz++) {
        // 外壳剔除：跳过完全不可见的内部核块
        const isShell =
          gx === 0 || gx === maxIdx ||
          gy === 0 || gy === maxIdx ||
          gz === 0 || gz === maxIdx;
        if (!isShell) continue;

        const group = new THREE.Group();
        group.position.set(gridToWorld(gx), gridToWorld(gy), gridToWorld(gz));

        const coreMesh = new THREE.Mesh(coreGeo, materials.coreMaterial);
        group.add(coreMesh);
        interactiveMeshes.push(coreMesh);

        const cubie: CubieEntity = {
          group,
          gx,
          gy,
          gz,
          initGx: gx,
          initGy: gy,
          initGz: gz,
          stickers: [],
        };
        meshToCubie.set(coreMesh, cubie);

        if (gy === maxIdx) buildSticker(cubie, 'U', new THREE.Vector3(0, 1, 0));
        if (gy === 0) buildSticker(cubie, 'D', new THREE.Vector3(0, -1, 0));
        if (gx === maxIdx) buildSticker(cubie, 'R', new THREE.Vector3(1, 0, 0));
        if (gx === 0) buildSticker(cubie, 'L', new THREE.Vector3(-1, 0, 0));
        if (gz === maxIdx) buildSticker(cubie, 'F', new THREE.Vector3(0, 0, 1));
        if (gz === 0) buildSticker(cubie, 'B', new THREE.Vector3(0, 0, -1));

        root.add(group);
        cubies.push(cubie);
      }
    }
  }

  // --- 状态与动画队列 ---
  let history: CubeMove[] = [];
  let queue: QueuedMove[] = [];
  let activeTurn: ActiveTurn | null = null;
  let mode: CubeActivityMode = 'idle';
  let solvePlan: CubeMove[] = [];
  let currentStepIndex = 0;
  let autoSolveStepMs = 300;
  let lastMoveLabel = '—';
  let solvedPulse = 0;
  let wasSolved = true;

  const tempNormal = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();

  const checkSolved = (): boolean => {
    const faceDirections: Array<{ dir: THREE.Vector3; expectedColor: FaceColorKey | null }> = [
      { dir: new THREE.Vector3(0, 1, 0), expectedColor: null },
      { dir: new THREE.Vector3(0, -1, 0), expectedColor: null },
      { dir: new THREE.Vector3(1, 0, 0), expectedColor: null },
      { dir: new THREE.Vector3(-1, 0, 0), expectedColor: null },
      { dir: new THREE.Vector3(0, 0, 1), expectedColor: null },
      { dir: new THREE.Vector3(0, 0, -1), expectedColor: null },
    ];

    for (const sticker of allStickers) {
      sticker.cubie.group.getWorldQuaternion(tempQuat);
      tempNormal.copy(sticker.localNormal).applyQuaternion(tempQuat);

      for (const face of faceDirections) {
        if (tempNormal.dot(face.dir) > 0.9) {
          if (face.expectedColor === null) {
            face.expectedColor = sticker.colorKey;
          } else if (face.expectedColor !== sticker.colorKey) {
            return false;
          }
          break;
        }
      }
    }

    return true;
  };

  const getSnapshot = (): RubikStateSnapshot => {
    const turning = activeTurn !== null || queue.length > 0;
    const solved = !turning && checkSolved();
    const plan = mode === 'solving' ? solvePlan : buildSolveQueue(history, order);
    const remaining =
      mode === 'solving'
        ? Math.max(0, solvePlan.length - currentStepIndex)
        : plan.length;

    return {
      order,
      cubieCount: cubies.length,
      solved,
      turning,
      mode,
      moveCount: history.length,
      remainingSolveSteps: remaining,
      solvePlan: plan,
      currentStepIndex: mode === 'solving' ? currentStepIndex : 0,
      lastMoveLabel,
    };
  };

  const emitState = () => {
    hooks.onStateChange?.(getSnapshot());
  };

  const beginNextTurn = () => {
    if (activeTurn || queue.length === 0) return;

    const item = queue.shift()!;
    const { axis, layer, turns } = item.move;

    const sliceCubies = cubies.filter((c) => {
      if (axis === 'x') return c.gx === layer;
      if (axis === 'y') return c.gy === layer;
      return c.gz === layer;
    });

    pivot.rotation.set(0, 0, 0);
    pivot.updateMatrixWorld();

    for (const c of sliceCubies) {
      pivot.attach(c.group);
    }

    const targetAngle = turns * (Math.PI * 0.5);
    activeTurn = {
      item,
      cubies: sliceCubies,
      axis,
      targetAngle,
      elapsedMs: 0,
    };

    lastMoveLabel = formatMove(item.move, order);
    if (item.source === 'auto') {
      currentStepIndex = item.stepIndex;
    }

    hooks.onTurnStart?.(item.move, item.source, item.stepIndex, item.totalSteps);
    emitState();
  };

  const finishActiveTurn = () => {
    if (!activeTurn) return;
    const { item, cubies: sliceCubies, axis, targetAngle } = activeTurn;

    pivot.rotation[axis] = targetAngle;
    pivot.updateMatrixWorld();

    for (const c of sliceCubies) {
      root.attach(c.group);
      c.gx = worldToGrid(c.group.position.x);
      c.gy = worldToGrid(c.group.position.y);
      c.gz = worldToGrid(c.group.position.z);
      c.group.position.set(gridToWorld(c.gx), gridToWorld(c.gy), gridToWorld(c.gz));
      snapQuaternionTo90Deg(c.group.quaternion);
    }

    pivot.rotation.set(0, 0, 0);
    activeTurn = null;

    if (item.recordHistory) {
      history.push(item.move);
      history = reduceMoves(history, order);
    }

    if (item.source === 'auto') {
      currentStepIndex = item.stepIndex + 1;
    }

    const nowSolved = checkSolved();
    if (nowSolved) {
      history = [];
      if (mode === 'solving') {
        queue = [];
        solvePlan = [];
        currentStepIndex = 0;
        mode = 'idle';
      }
      if (!wasSolved && item.source !== 'scramble') {
        solvedPulse = 1.0;
        hooks.onSolved?.();
      }
    }
    wasSolved = nowSolved;

    if (queue.length === 0) {
      if (mode === 'scrambling' || mode === 'solving') {
        mode = 'idle';
      }
      if (mode === 'idle') {
        solvePlan = buildSolveQueue(history, order);
        currentStepIndex = 0;
      }
    }

    emitState();
    beginNextTurn();
  };

  const cancelPendingAuto = () => {
    if (mode === 'solving') {
      queue = [];
      mode = 'idle';
      solvePlan = buildSolveQueue(history, order);
      currentStepIndex = 0;
    }
  };

  const manualMove = (move: CubeMove) => {
    if (mode === 'scrambling') return;
    if (move.layer < 0 || move.layer >= order) return;
    cancelPendingAuto();
    if (queue.length >= 4) return;
    queue.push({
      move,
      durationMs: move.turns === 2 ? 235 : 180,
      source: 'manual',
      recordHistory: true,
      stepIndex: 0,
      totalSteps: 1,
    });
    beginNextTurn();
  };

  const scramble = (length = recommendedScrambleLength(order)) => {
    if (activeTurn || queue.length > 0) {
      if (mode === 'solving') {
        queue = [];
        mode = 'idle';
      } else {
        return;
      }
    }
    const moves = generateScramble(order, length);
    const stepMs = recommendedScrambleStepMs(order);
    mode = 'scrambling';
    solvePlan = [];
    currentStepIndex = 0;
    moves.forEach((move, idx) => {
      queue.push({
        move,
        durationMs: stepMs,
        source: 'scramble',
        recordHistory: true,
        stepIndex: idx,
        totalSteps: moves.length,
      });
    });
    emitState();
    beginNextTurn();
  };

  const solveDuration = (move: CubeMove) =>
    move.turns === 2 ? Math.round(autoSolveStepMs * 1.2) : autoSolveStepMs;

  const startAutoSolve = (stepDurationMs?: number) => {
    if (stepDurationMs !== undefined) {
      autoSolveStepMs = stepDurationMs;
    }
    if (mode === 'scrambling' || mode === 'solving' || activeTurn) return;

    const plan = buildSolveQueue(history, order);
    if (plan.length === 0) {
      emitState();
      return;
    }

    mode = 'solving';
    solvePlan = plan;
    currentStepIndex = 0;
    queue = plan.map((move, idx) => ({
      move,
      durationMs: solveDuration(move),
      source: 'auto',
      recordHistory: true,
      stepIndex: idx,
      totalSteps: plan.length,
    }));
    emitState();
    beginNextTurn();
  };

  const pauseAutoSolve = () => {
    if (mode !== 'solving') return;
    queue = [];
    mode = 'idle';
    emitState();
  };

  const stepSolveOnce = () => {
    if (mode === 'scrambling') return;
    if (mode === 'solving') {
      pauseAutoSolve();
      return;
    }
    if (activeTurn || queue.length > 0) return;

    const plan = buildSolveQueue(history, order);
    if (plan.length === 0) return;

    const nextMove = plan[0];
    solvePlan = plan;
    currentStepIndex = 0;
    queue.push({
      move: nextMove,
      durationMs: solveDuration(nextMove),
      source: 'auto',
      recordHistory: true,
      stepIndex: 0,
      totalSteps: plan.length,
    });
    emitState();
    beginNextTurn();
  };

  const undo = () => {
    if (mode === 'scrambling' || activeTurn || queue.length > 0) return;
    cancelPendingAuto();
    if (history.length === 0) return;
    const last = history[history.length - 1];
    queue.push({
      move: invertMove(last),
      durationMs: 180,
      source: 'undo',
      recordHistory: true,
      stepIndex: 0,
      totalSteps: 1,
    });
    beginNextTurn();
  };

  const reset = () => {
    if (activeTurn) {
      for (const c of activeTurn.cubies) {
        root.attach(c.group);
      }
      pivot.rotation.set(0, 0, 0);
      activeTurn = null;
    }

    queue = [];
    history = [];
    solvePlan = [];
    currentStepIndex = 0;
    mode = 'idle';
    lastMoveLabel = '—';
    wasSolved = true;
    solvedPulse = 0.45;

    for (const c of cubies) {
      c.gx = c.initGx;
      c.gy = c.initGy;
      c.gz = c.initGz;
      c.group.position.set(gridToWorld(c.gx), gridToWorld(c.gy), gridToWorld(c.gz));
      c.group.quaternion.identity();
    }

    emitState();
  };

  const setSolveSpeed = (stepDurationMs: number) => {
    autoSolveStepMs = stepDurationMs;
    // Finish the current rotation smoothly, then apply the new speed.
    for (const item of queue) {
      if (item.source === 'auto') item.durationMs = solveDuration(item.move);
    }
  };

  const update = (dtSeconds: number) => {
    const dtMs = Math.min(dtSeconds * 1000, 50);

    if (activeTurn) {
      activeTurn.elapsedMs += dtMs;
      const t = Math.min(1, activeTurn.elapsedMs / activeTurn.item.durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      pivot.rotation[activeTurn.axis] = activeTurn.targetAngle * eased;

      if (t >= 1) {
        finishActiveTurn();
      }
    }

    if (solvedPulse > 0.001) {
      solvedPulse = Math.max(0, solvedPulse - dtSeconds * 0.95);
      materials.solvedGlowUniform.value = Math.sin(solvedPulse * Math.PI);
    } else if (materials.solvedGlowUniform.value !== 0) {
      materials.solvedGlowUniform.value = 0;
    }
  };

  const dispose = () => {
    coreGeo.dispose();
    stickerGeo.dispose();
    materials.dispose();
  };

  return {
    root,
    order,
    materials,
    interactiveMeshes,
    lookupCubieByMesh: (mesh) => meshToCubie.get(mesh) ?? null,
    manualMove,
    scramble,
    startAutoSolve,
    pauseAutoSolve,
    stepSolveOnce,
    undo,
    reset,
    setSolveSpeed,
    update,
    getSnapshot,
    isActive: () => Boolean(activeTurn || queue.length > 0 || solvedPulse > 0.001 || mode !== 'idle'),
    dispose,
  };
}
