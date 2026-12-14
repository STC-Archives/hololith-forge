import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  atomicAdd,
  atomicLoad,
  atomicStore,
  clamp,
  color,
  cross,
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
  sin,
  smoothstep,
  uint,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { FluidParams } from './types';

// 3D 水槽边界与空间哈希网格尺寸（cellSize ≈ smoothingRadius = 0.62）
export const TANK_HALF_X = 4.6;
export const TANK_HALF_Y = 3.1;
export const TANK_HALF_Z = 2.8;

const SMOOTHING_RADIUS = 0.62;
const GRID_X = 16;
const GRID_Y = 11;
const GRID_Z = 10;
const TOTAL_CELLS = GRID_X * GRID_Y * GRID_Z; // 1,760 cells
const MAX_PER_CELL = 40;

export interface FluidSystemHandle {
  sprite: THREE.Sprite;
  count: number;
  totalCells: number;
  computeInit: THREE.ComputeNode;
  computeClearGrid: THREE.ComputeNode;
  computeBuildGrid: THREE.ComputeNode;
  computeDensity: THREE.ComputeNode;
  computeIntegrate: THREE.ComputeNode;
  syncUniforms: (params: FluidParams) => void;
  setPointer: (worldPos: THREE.Vector3, active: boolean) => void;
  getWaveWallX: (elapsedSec: number, params: FluidParams) => number;
  dispose: () => void;
}

/**
 * WebGPU Compute Shader 3D SPH（双密度平滑粒子流体动力学）引擎：
 *
 * 1. Pass 1 (`computeClearGrid`): `atomicStore` 清零 3D 空间网格计数。
 * 2. Pass 2 (`computeBuildGrid`): `atomicAdd` 并行写入粒子空间哈希桶。
 * 3. Pass 3 (`computeDensity`): 遍历 27 邻域单元，用 Clavet 双核 (1-q)² 与 (1-q)³ 计算局部密度与近距排斥密度。
 * 4. Pass 4 (`computeIntegrate`): 计算压力梯度、近距不可压缩推力、黏滞阻尼、重力、造浪动壁与鼠标涡流，
 *    采用固定子步长半隐式欧拉积分 + 6 面槽壁弹性碰撞。
 * 5. Sprite 伪 3D 球面法线着色：在片元中重建水滴球面法线，实现高光、菲涅尔与速度泡沫渐变。
 */
export function createFluidSystem(params: FluidParams, time: THREE.Node<'float'>): FluidSystemHandle {
  const count = params.count;

  // --- 1. GPU Storage Buffers ---
  const positionBuffer = instancedArray(count, 'vec3');
  const velocityBuffer = instancedArray(count, 'vec3');
  const densityBuffer = instancedArray(count, 'vec2'); // (density, nearDensity)

  const cellCounts = instancedArray(TOTAL_CELLS, 'uint').toAtomic();
  const cellEntries = instancedArray(TOTAL_CELLS * MAX_PER_CELL, 'uint');

  // --- 2. Uniforms ---
  const uGravity = uniform(params.gravity);
  const uTargetDensity = uniform(params.targetDensity);
  const uStiffness = uniform(params.pressureStiffness);
  const uNearStiffness = uniform(params.nearPressure);
  const uViscosity = uniform(params.viscosity);
  const uWallDamping = uniform(params.damping);
  const uWaveEnabled = uniform(params.waveMaker ? 1.0 : 0.0);
  const uWaveSpeed = uniform(params.waveSpeed);
  const uWaveAmp = uniform(params.waveAmplitude);
  const uDropletSize = uniform(params.dropletSize);

  const uPointerPos = uniform(new THREE.Vector3(0, 0, 0));
  const uPointerActive = uniform(0.0);
  const uPointerMode = uniform(
    params.pointerMode === 'vortex'
      ? 1.0
      : params.pointerMode === 'push'
        ? 2.0
        : params.pointerMode === 'pull'
          ? 3.0
          : 0.0,
  );
  const uPointerRadius = uniform(params.pointerRadius);
  const uPointerStrength = uniform(params.pointerStrength);

  const worldToCellCoord = (pos: THREE.Node<'vec3'>) => {
    const nx = pos.x.add(TANK_HALF_X).div(TANK_HALF_X * 2.0).mul(GRID_X);
    const ny = pos.y.add(TANK_HALF_Y).div(TANK_HALF_Y * 2.0).mul(GRID_Y);
    const nz = pos.z.add(TANK_HALF_Z).div(TANK_HALF_Z * 2.0).mul(GRID_Z);

    const cx = clamp(floor(nx), 0.0, GRID_X - 1).toInt();
    const cy = clamp(floor(ny), 0.0, GRID_Y - 1).toInt();
    const cz = clamp(floor(nz), 0.0, GRID_Z - 1).toInt();
    return { cx, cy, cz };
  };

  // --- 3. Compute Init: 经典“溃坝 (Dam Break)” 初始水柱 ---
  const computeInit = Fn(() => {
    const idx = instanceIndex;
    const r1 = hash(idx.add(23));
    const r2 = hash(idx.add(71));
    const r3 = hash(idx.add(149));

    // 水柱集中在水槽左侧，启动后重力释放形成翻滚浪花
    const px = float(-TANK_HALF_X + 0.35).add(r1.mul(3.8));
    const py = float(-TANK_HALF_Y + 0.35).add(r2.mul(5.1));
    const pz = float(-TANK_HALF_Z + 0.35).add(r3.mul(TANK_HALF_Z * 2.0 - 0.7));

    positionBuffer.element(idx).assign(vec3(px, py, pz));
    velocityBuffer.element(idx).assign(vec3(0.0, 0.0, 0.0));
    densityBuffer.element(idx).assign(vec2(uTargetDensity, 0.0));
  })().compute(count);

  // --- 4. Pass 1: 清零空间哈希表 ---
  const computeClearGrid = Fn(() => {
    atomicStore(cellCounts.element(instanceIndex), uint(0));
  })().compute(TOTAL_CELLS);

  // --- 5. Pass 2: 并行构建 3D 空间哈希表 ---
  const computeBuildGrid = Fn(() => {
    const idx = instanceIndex;
    const pos = positionBuffer.element(idx);
    const { cx, cy, cz } = worldToCellCoord(pos);
    const cellIdx = cx
      .add(cy.mul(int(GRID_X)))
      .add(cz.mul(int(GRID_X * GRID_Y)))
      .toUint();

    const slot = atomicAdd(cellCounts.element(cellIdx), uint(1));
    If(slot.lessThan(uint(MAX_PER_CELL)), () => {
      cellEntries.element(cellIdx.mul(uint(MAX_PER_CELL)).add(slot)).assign(idx);
    });
  })().compute(count);

  // --- 6. Pass 3: SPH 双密度估计 (Clavet Double-Density) ---
  const computeDensity = Fn(() => {
    const idx = instanceIndex;
    const pos = positionBuffer.element(idx);
    const { cx, cy, cz } = worldToCellCoord(pos);

    const h = float(SMOOTHING_RADIUS);
    const hSq = h.mul(h);
    const density = float(1.0).toVar();
    const nearDensity = float(1.0).toVar();

    Loop({ start: -1, end: 2, type: 'int' }, ({ i: dx }) => {
      const nx = cx.add(dx);
      If(nx.greaterThanEqual(0).and(nx.lessThan(GRID_X)), () => {
        Loop({ start: -1, end: 2, type: 'int' }, ({ i: dy }) => {
          const ny = cy.add(dy);
          If(ny.greaterThanEqual(0).and(ny.lessThan(GRID_Y)), () => {
            Loop({ start: -1, end: 2, type: 'int' }, ({ i: dz }) => {
              const nz = cz.add(dz);
              If(nz.greaterThanEqual(0).and(nz.lessThan(GRID_Z)), () => {
                const nCellIdx = nx
                  .add(ny.mul(int(GRID_X)))
                  .add(nz.mul(int(GRID_X * GRID_Y)))
                  .toUint();

                const rawCount = atomicLoad(cellCounts.element(nCellIdx));
                const cellTotal = rawCount.toInt().toVar();
                If(cellTotal.greaterThan(int(MAX_PER_CELL)), () => {
                  cellTotal.assign(int(MAX_PER_CELL));
                });
                const baseSlot = nCellIdx.mul(uint(MAX_PER_CELL));

                Loop({ start: 0, end: cellTotal, type: 'int' }, ({ i: k }) => {
                  const otherIdx = cellEntries.element(baseSlot.add(k.toUint()));
                  If(otherIdx.notEqual(idx), () => {
                    const diff = pos.sub(positionBuffer.element(otherIdx));
                    const distSq = diff.dot(diff);
                    If(distSq.lessThan(hSq), () => {
                      const q = float(1.0).sub(distSq.sqrt().div(h));
                      const q2 = q.mul(q);
                      density.addAssign(q2);
                      nearDensity.addAssign(q2.mul(q));
                    });
                  });
                });
              });
            });
          });
        });
      });
    });

    densityBuffer.element(idx).assign(vec2(density, nearDensity));
  })().compute(count);

  // --- 7. Pass 4: 压力梯度 + 黏滞力 + 外力 + 水槽碰撞积分 ---
  const computeIntegrate = Fn(() => {
    const idx = instanceIndex;
    const pos = positionBuffer.element(idx).toVar();
    const vel = velocityBuffer.element(idx).toVar();
    const myDens = densityBuffer.element(idx);

    const dt = float(0.0085);
    const h = float(SMOOTHING_RADIUS);
    const hSq = h.mul(h);
    const { cx, cy, cz } = worldToCellCoord(pos);

    const myPressure = max(float(0.0), myDens.x.sub(uTargetDensity)).mul(uStiffness);
    const myNearPressure = myDens.y.mul(uNearStiffness);

    const pressureForce = vec3(0.0, 0.0, 0.0).toVar();
    const viscForce = vec3(0.0, 0.0, 0.0).toVar();

    Loop({ start: -1, end: 2, type: 'int' }, ({ i: dx }) => {
      const nx = cx.add(dx);
      If(nx.greaterThanEqual(0).and(nx.lessThan(GRID_X)), () => {
        Loop({ start: -1, end: 2, type: 'int' }, ({ i: dy }) => {
          const ny = cy.add(dy);
          If(ny.greaterThanEqual(0).and(ny.lessThan(GRID_Y)), () => {
            Loop({ start: -1, end: 2, type: 'int' }, ({ i: dz }) => {
              const nz = cz.add(dz);
              If(nz.greaterThanEqual(0).and(nz.lessThan(GRID_Z)), () => {
                const nCellIdx = nx
                  .add(ny.mul(int(GRID_X)))
                  .add(nz.mul(int(GRID_X * GRID_Y)))
                  .toUint();

                const rawCount = atomicLoad(cellCounts.element(nCellIdx));
                const cellTotal = rawCount.toInt().toVar();
                If(cellTotal.greaterThan(int(MAX_PER_CELL)), () => {
                  cellTotal.assign(int(MAX_PER_CELL));
                });
                const baseSlot = nCellIdx.mul(uint(MAX_PER_CELL));

                Loop({ start: 0, end: cellTotal, type: 'int' }, ({ i: k }) => {
                  const otherIdx = cellEntries.element(baseSlot.add(k.toUint()));
                  If(otherIdx.notEqual(idx), () => {
                    const diff = pos.sub(positionBuffer.element(otherIdx));
                    const distSq = diff.dot(diff);

                    If(distSq.greaterThan(0.00004).and(distSq.lessThan(hSq)), () => {
                      const dist = distSq.sqrt();
                      const q = float(1.0).sub(dist.div(h));
                      const dir = diff.div(dist);

                      const otherDens = densityBuffer.element(otherIdx);
                      const otherPressure = max(float(0.0), otherDens.x.sub(uTargetDensity)).mul(uStiffness);
                      const otherNearPressure = otherDens.y.mul(uNearStiffness);

                      const sharedP = myPressure.add(otherPressure).mul(0.5);
                      const sharedNearP = myNearPressure.add(otherNearPressure).mul(0.5);
                      const pushMag = sharedP.mul(q).add(sharedNearP.mul(q).mul(q));

                      pressureForce.addAssign(dir.mul(pushMag).div(max(otherDens.x, 1.0)));

                      const otherVel = velocityBuffer.element(otherIdx);
                      viscForce.addAssign(otherVel.sub(vel).mul(q.mul(q)));
                    });
                  });
                });
              });
            });
          });
        });
      });
    });

    const accel = pressureForce
      .add(viscForce.mul(uViscosity))
      .add(vec3(0.0, uGravity.negate(), 0.0))
      .toVar();

    // 3D 指针搅拌 / 推开 / 吸引
    If(uPointerActive.greaterThan(0.5).and(uPointerMode.greaterThan(0.5)), () => {
      const toPtr = uPointerPos.sub(pos);
      const pDist = length(toPtr);
      If(pDist.lessThan(uPointerRadius), () => {
        const falloff = float(1.0).sub(pDist.div(max(uPointerRadius, 0.25)));
        const pDir = toPtr.div(pDist.add(0.08));
        const strength = uPointerStrength.mul(falloff);

        // 模式 1: 搅拌涡流
        If(uPointerMode.lessThan(1.5), () => {
          const swirl = normalize(cross(vec3(0.0, 1.0, 0.0), pDir).add(vec3(0.0001, 0.0, 0.0)));
          accel.addAssign(swirl.mul(strength).add(vec3(0.0, strength.mul(0.35), 0.0)));
        });
        // 模式 2: 推开
        If(uPointerMode.greaterThanEqual(1.5).and(uPointerMode.lessThan(2.5)), () => {
          accel.addAssign(pDir.negate().mul(strength));
        });
        // 模式 3: 吸引汇聚
        If(uPointerMode.greaterThanEqual(2.5), () => {
          accel.addAssign(pDir.mul(strength));
        });
      });
    });

    vel.addAssign(accel.mul(dt));

    // 限速确保高压力下绝不数值发散
    const speed = length(vel);
    If(speed.greaterThan(15.0), () => {
      vel.assign(vel.div(speed).mul(15.0));
    });

    pos.addAssign(vel.mul(dt));

    // 左侧可选造浪动壁
    const waveShift = sin(time.mul(uWaveSpeed)).mul(0.5).add(0.5).mul(uWaveAmp).mul(uWaveEnabled);
    const minX = float(-TANK_HALF_X + 0.14).add(waveShift);
    const maxX = float(TANK_HALF_X - 0.14);
    const minY = float(-TANK_HALF_Y + 0.14);
    const maxY = float(TANK_HALF_Y - 0.14);
    const minZ = float(-TANK_HALF_Z + 0.14);
    const maxZ = float(TANK_HALF_Z - 0.14);

    const bounce = uWallDamping.negate();

    If(pos.x.lessThan(minX), () => {
      pos.x.assign(minX);
      vel.x.assign(vel.x.mul(bounce).add(uWaveEnabled.mul(uWaveAmp).mul(0.8)));
    });
    If(pos.x.greaterThan(maxX), () => {
      pos.x.assign(maxX);
      vel.x.assign(vel.x.mul(bounce));
    });
    If(pos.y.lessThan(minY), () => {
      pos.y.assign(minY);
      vel.y.assign(vel.y.mul(bounce));
    });
    If(pos.y.greaterThan(maxY), () => {
      pos.y.assign(maxY);
      vel.y.assign(vel.y.mul(bounce));
    });
    If(pos.z.lessThan(minZ), () => {
      pos.z.assign(minZ);
      vel.z.assign(vel.z.mul(bounce));
    });
    If(pos.z.greaterThan(maxZ), () => {
      pos.z.assign(maxZ);
      vel.z.assign(vel.z.mul(bounce));
    });

    positionBuffer.element(idx).assign(pos);
    velocityBuffer.element(idx).assign(vel);
  })().compute(count);

  // --- 8. TSL 伪 3D 球面法线液滴渲染 (1 Draw Call, alphaTest 裁剪方形深度缓冲) ---
  const material = new THREE.SpriteNodeMaterial({
    transparent: false,
    alphaTest: 0.5,
    depthWrite: true,
  });

  const posAttr = positionBuffer.toAttribute();
  const velAttr = velocityBuffer.toAttribute();
  const densAttr = densityBuffer.toAttribute();

  material.positionNode = posAttr;

  const speedVal = length(velAttr);
  const speedT = clamp(speedVal.div(7.5), 0.0, 1.0);
  const densT = clamp(densAttr.x.div(max(uTargetDensity.mul(1.8), 1.0)), 0.0, 1.0);

  material.scaleNode = vec2(uDropletSize.mul(float(0.88).add(speedT.mul(0.24))));

  // 在 Billboard UV 上重建 3D 球体表面法线，模拟水滴高光与深海折射层次
  const p = uv().mul(2.0).sub(1.0);
  const r2 = p.dot(p);
  const z = max(float(0.0), float(1.0).sub(r2)).sqrt();
  const sphereNormal = normalize(vec3(p.x, p.y, z));

  const lightDir = normalize(vec3(0.55, 0.78, 0.65));
  const diff = max(dot(sphereNormal, lightDir), 0.0);
  const halfVec = normalize(lightDir.add(vec3(0.0, 0.0, 1.0)));
  const spec = pow(max(dot(sphereNormal, halfVec), 0.0), 32.0);
  const fresnel = pow(float(1.0).sub(clamp(z, 0.0, 1.0)), 2.5);

  // 深海蓝 -> 碧青涌流 -> 飞溅白沫
  const deepWater = color('#0c4a6e');
  const midCurrent = color('#06b6d4');
  const foamWhite = color('#f0f9ff');

  const fluidTint = mix(deepWater, midCurrent, clamp(speedT.mul(0.85).add(float(1.0).sub(densT).mul(0.35)), 0.0, 1.0));
  const withFoam = mix(fluidTint, foamWhite, smoothstep(0.55, 1.0, speedT));

  const shadedDroplet = withFoam
    .mul(float(0.42).add(diff.mul(0.75)))
    .add(color('#e0f2fe').mul(spec.mul(0.85)))
    .add(color('#38bdf8').mul(fresnel.mul(0.45)));

  material.colorNode = shadedDroplet;
  material.opacityNode = smoothstep(1.0, 0.82, r2);

  const sprite = new THREE.Sprite(material);
  sprite.count = count;
  sprite.frustumCulled = false;

  const syncUniforms = (next: FluidParams) => {
    uGravity.value = next.gravity;
    uTargetDensity.value = next.targetDensity;
    uStiffness.value = next.pressureStiffness;
    uNearStiffness.value = next.nearPressure;
    uViscosity.value = next.viscosity;
    uWallDamping.value = next.damping;
    uWaveEnabled.value = next.waveMaker ? 1.0 : 0.0;
    uWaveSpeed.value = next.waveSpeed;
    uWaveAmp.value = next.waveAmplitude;
    uDropletSize.value = next.dropletSize;
    uPointerMode.value =
      next.pointerMode === 'vortex'
        ? 1.0
        : next.pointerMode === 'push'
          ? 2.0
          : next.pointerMode === 'pull'
            ? 3.0
            : 0.0;
    uPointerRadius.value = next.pointerRadius;
    uPointerStrength.value = next.pointerStrength;
  };

  const setPointer = (worldPos: THREE.Vector3, active: boolean) => {
    uPointerPos.value.copy(worldPos);
    uPointerActive.value = active ? 1.0 : 0.0;
  };

  const getWaveWallX = (elapsedSec: number, pCurrent: FluidParams): number => {
    if (!pCurrent.waveMaker) return -TANK_HALF_X;
    const shift = (Math.sin(elapsedSec * pCurrent.waveSpeed) * 0.5 + 0.5) * pCurrent.waveAmplitude;
    return -TANK_HALF_X + shift;
  };

  const dispose = () => {
    for (const pass of [computeInit, computeClearGrid, computeBuildGrid, computeDensity, computeIntegrate]) pass.dispose();
    material.dispose();
    positionBuffer.dispose();
    velocityBuffer.dispose();
    densityBuffer.dispose();
    cellCounts.dispose();
    cellEntries.dispose();
  };

  return {
    sprite,
    count,
    totalCells: TOTAL_CELLS,
    computeInit,
    computeClearGrid,
    computeBuildGrid,
    computeDensity,
    computeIntegrate,
    syncUniforms,
    setPointer,
    getWaveWallX,
    dispose,
  };
}
