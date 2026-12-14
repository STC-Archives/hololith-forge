import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  clamp,
  color,
  dot,
  float,
  floor,
  hash,
  instanceIndex,
  instancedArray,
  int,
  length,
  max,
  mix,
  normalize,
  pow,
  smoothstep,
  uint,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { PALETTE_INDEX, type ReactionParams } from './types';

export const RD_SIZE = 512;
const CELL_COUNT = RD_SIZE * RD_SIZE; // 262,144 cells

export interface ReactionDiffusionHandle {
  material: THREE.MeshBasicNodeMaterial;
  gridSize: number;
  computeInit: THREE.ComputeNode;
  computeBrush: THREE.ComputeNode;
  computeStepAtoB: THREE.ComputeNode;
  computeStepBtoA: THREE.ComputeNode;
  syncParams: (params: ReactionParams) => void;
  setBrush: (u: number, v: number, active: boolean) => void;
  setAspect: (aspect: number) => void;
  dispose: () => void;
}

/**
 * WebGPU Compute Shader Gray-Scott 反应扩散（Reaction-Diffusion）偏微分方程求解器：
 *
 * ∂u/∂t = Du·∇²u − u·v² + F·(1 − u)
 * ∂v/∂t = Dv·∇²v + u·v² − (F + k)·v
 *
 * - 512×512（262,144 格）32 位浮点 Ping-Pong Storage Buffer，避免 8 位量化破坏 PDE 稳定性；
 * - 9 点各向同性拉普拉斯算子（正交 0.2、对角 0.05、中心 -1.0）+ 周期环面边界；
 * - 片元中基于化学浓度场 v(x, y) 实时求有限差分梯度法线，呈现 3D 浮雕金属/陶瓷/生物荧光质感。
 */
export function createReactionDiffusion(
  params: ReactionParams,
): ReactionDiffusionHandle {
  const stateA = instancedArray(CELL_COUNT, 'vec2'); // (u, v)
  const stateB = instancedArray(CELL_COUNT, 'vec2');

  const uFeed = uniform(params.feed);
  const uKill = uniform(params.kill);
  const uDiffU = uniform(params.diffU);
  const uDiffV = uniform(params.diffV);
  const uBrushPos = uniform(new THREE.Vector2(0.5, 0.5));
  const uBrushActive = uniform(0.0);
  const uBrushRadius = uniform(params.brushRadius);
  const uReliefHeight = uniform(params.reliefHeight);
  const uPalette = uniform(PALETTE_INDEX[params.palette]);
  const uAspect = uniform(window.innerWidth / Math.max(1, window.innerHeight));

  // --- 1. Compute Init: 在 GPU 上播撒对称圆环与随机微晶种 ---
  const computeInit = Fn(() => {
    const idx = instanceIndex;
    const x = idx.mod(uint(RD_SIZE)).toFloat().div(RD_SIZE);
    const y = idx.div(uint(RD_SIZE)).toFloat().div(RD_SIZE);

    const uVal = float(1.0).toVar();
    const vVal = float(0.0).toVar();

    // 中心环形晶种 + 若干对称星点，确保启动后迅速盛开成对称有机珊瑚
    const dCenter = length(vec2(x.sub(0.5), y.sub(0.5)));
    const ring = dCenter.sub(0.14).abs();
    const core = dCenter.lessThan(0.032);
    const onRing = ring.lessThan(0.012);

    // 离散随机播种点
    const r = hash(idx.add(31));
    const inMidZone = dCenter.lessThan(0.32).and(r.greaterThan(0.9965));

    If(core.or(onRing).or(inMidZone), () => {
      uVal.assign(0.5);
      vVal.assign(0.25);
    });

    const val = vec2(uVal, vVal);
    stateA.element(idx).assign(val);
    stateB.element(idx).assign(val);
  })().compute(CELL_COUNT);

  const insideBrush = (idx: THREE.Node<'uint'>) => {
    const x = idx.mod(uint(RD_SIZE)).toFloat().div(RD_SIZE);
    const y = idx.div(uint(RD_SIZE)).toFloat().div(RD_SIZE);
    const d = vec2(x, y).sub(uBrushPos);
    return length(d.sub(floor(d.add(0.5)))).lessThan(uBrushRadius);
  };
  // A paused stroke edits only the displayed buffer. The next simulation
  // step reads A and completely rewrites B.
  const computeBrush = Fn(() => {
    If(insideBrush(instanceIndex), () => {
      stateA.element(instanceIndex).assign(vec2(0.48, 0.28));
    });
  })().compute(CELL_COUNT);

  // --- 2. Ping-Pong Gray-Scott 9 点拉普拉斯步进 ---
  const createStepPass = (src: typeof stateA, dst: typeof stateA) =>
    Fn(() => {
      const idx = instanceIndex;
      const ix = idx.mod(uint(RD_SIZE)).toInt();
      const iy = idx.div(uint(RD_SIZE)).toInt();

      const sizeI = int(RD_SIZE);
      const xm = ix.add(sizeI.sub(1)).mod(sizeI);
      const xp = ix.add(1).mod(sizeI);
      const ym = iy.add(sizeI.sub(1)).mod(sizeI);
      const yp = iy.add(1).mod(sizeI);

      const sampleAt = (sx: THREE.Node<'int'>, sy: THREE.Node<'int'>) =>
        src.element(sy.mul(sizeI).add(sx).toUint());

      const c = src.element(idx);
      const n = sampleAt(ix, yp);
      const s = sampleAt(ix, ym);
      const e = sampleAt(xp, iy);
      const w = sampleAt(xm, iy);
      const ne = sampleAt(xp, yp);
      const nw = sampleAt(xm, yp);
      const se = sampleAt(xp, ym);
      const sw = sampleAt(xm, ym);

      // 9 点各向同性拉普拉斯算子 ∇²(u, v)
      const lap = n
        .add(s)
        .add(e)
        .add(w)
        .mul(0.2)
        .add(ne.add(nw).add(se).add(sw).mul(0.05))
        .sub(c);

      const u = c.x;
      const v = c.y;
      const uvv = u.mul(v).mul(v);

      const dt = float(1.0);
      const nextU = u.add(uDiffU.mul(lap.x).sub(uvv).add(uFeed.mul(float(1.0).sub(u))).mul(dt)).toVar();
      const nextV = v.add(uDiffV.mul(lap.y).add(uvv).sub(uFeed.add(uKill).mul(v)).mul(dt)).toVar();

      // 鼠标交互式化学画笔：实时向光标区域注入 V 试剂
      If(uBrushActive.greaterThan(0.5), () => {
        If(insideBrush(idx), () => {
          nextU.assign(0.48);
          nextV.assign(0.28);
        });
      });

      dst.element(idx).assign(vec2(clamp(nextU, 0.0, 1.0), clamp(nextV, 0.0, 1.0)));
    })().compute(CELL_COUNT);

  const computeStepAtoB = createStepPass(stateA, stateB);
  const computeStepBtoA = createStepPass(stateB, stateA);

  // --- 3. TSL 浮雕高度场法线与多色带着色 ---
  const material = new THREE.MeshBasicNodeMaterial();

  const renderFragment = Fn(() => {
    // 保持正方形比例居中平铺，两侧无缝环面延展
    const rawUv = uv();
    const centered = vec2(rawUv.x.sub(0.5).mul(uAspect).add(0.5), rawUv.y);
    const wrapped = centered.sub(floor(centered));

    const gx = clamp(floor(wrapped.x.mul(RD_SIZE)), 0.0, RD_SIZE - 1).toInt();
    const gy = clamp(floor(wrapped.y.mul(RD_SIZE)), 0.0, RD_SIZE - 1).toInt();

    const sizeI = int(RD_SIZE);
    const xm = gx.add(sizeI.sub(1)).mod(sizeI);
    const xp = gx.add(1).mod(sizeI);
    const ym = gy.add(sizeI.sub(1)).mod(sizeI);
    const yp = gy.add(1).mod(sizeI);

    const vC = stateA.element(gy.mul(sizeI).add(gx).toUint()).y;
    const vL = stateA.element(gy.mul(sizeI).add(xm).toUint()).y;
    const vR = stateA.element(gy.mul(sizeI).add(xp).toUint()).y;
    const vD = stateA.element(ym.mul(sizeI).add(gx).toUint()).y;
    const vU = stateA.element(yp.mul(sizeI).add(gx).toUint()).y;

    // 高度场有限差分法线
    const dVx = vR.sub(vL).mul(uReliefHeight);
    const dVy = vU.sub(vD).mul(uReliefHeight);
    const normal = normalize(vec3(dVx.negate(), dVy.negate(), float(1.0)));

    const lightDir = normalize(vec3(0.55, 0.72, 0.65));
    const rimDir = normalize(vec3(-0.65, -0.45, 0.45));
    const diff = max(dot(normal, lightDir), 0.0);
    const rim = max(dot(normal, rimDir), 0.0);
    const halfVec = normalize(lightDir.add(vec3(0.0, 0.0, 1.0)));
    const spec = pow(max(dot(normal, halfVec), 0.0), 42.0);

    const h = smoothstep(0.05, 0.38, vC);
    const crest = smoothstep(0.24, 0.42, vC);

    const baseCol = vec3(0.0).toVar();
    const specTint = vec3(1.0).toVar();

    // 配色 0: 生物荧光 Biocyber（深曜石 -> 靛青 -> 荧光青白）
    If(uPalette.lessThan(0.5), () => {
      const c0 = mix(color('#040814'), color('#0e7490'), h);
      baseCol.assign(mix(c0, color('#5eead4'), crest));
      specTint.assign(color('#e0f2fe'));
    });

    // 配色 1: 机械神教铸造金 Brass（黑铁 -> 暗红铜 -> 炽金）
    If(uPalette.greaterThanEqual(0.5).and(uPalette.lessThan(1.5)), () => {
      const c0 = mix(color('#0a0709'), color('#991b1b'), h);
      baseCol.assign(mix(c0, color('#f59e0b'), crest));
      specTint.assign(color('#fef3c7'));
    });

    // 配色 2: 深海珊瑚 Abyss（深海蓝 -> 紫罗兰 -> 霓虹粉）
    If(uPalette.greaterThanEqual(1.5).and(uPalette.lessThan(2.5)), () => {
      const c0 = mix(color('#050718'), color('#6d28d9'), h);
      baseCol.assign(mix(c0, color('#f472b6'), crest));
      specTint.assign(color('#fce7f3'));
    });

    // 配色 3: 瓷釉雕版 Porcelain（墨石 -> 青瓷白）
    If(uPalette.greaterThanEqual(2.5), () => {
      const c0 = mix(color('#0b0f17'), color('#94a3b8'), h);
      baseCol.assign(mix(c0, color('#f8fafc'), crest));
      specTint.assign(color('#ffffff'));
    });

    const lit = baseCol
      .mul(float(0.35).add(diff.mul(0.85)).add(rim.mul(0.22)))
      .add(specTint.mul(spec.mul(0.65).mul(h.add(0.15))));

    return lit;
  });

  material.colorNode = renderFragment();

  const syncParams = (next: ReactionParams) => {
    uFeed.value = next.feed;
    uKill.value = next.kill;
    uDiffU.value = next.diffU;
    uDiffV.value = next.diffV;
    uBrushRadius.value = next.brushRadius;
    uReliefHeight.value = next.reliefHeight;
    uPalette.value = PALETTE_INDEX[next.palette];
  };

  const setBrush = (u: number, v: number, active: boolean) => {
    uBrushPos.value.set(u, v);
    uBrushActive.value = active ? 1.0 : 0.0;
  };

  const setAspect = (aspect: number) => {
    uAspect.value = aspect;
  };

  const dispose = () => {
    for (const pass of [computeInit, computeBrush, computeStepAtoB, computeStepBtoA]) pass.dispose();
    material.dispose();
    stateA.dispose();
    stateB.dispose();
  };

  return {
    material,
    gridSize: RD_SIZE,
    computeInit,
    computeBrush,
    computeStepAtoB,
    computeStepBtoA,
    syncParams,
    setBrush,
    setAspect,
    dispose,
  };
}
