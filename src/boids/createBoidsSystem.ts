import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  abs,
  atomicAdd,
  atomicLoad,
  atomicStore,
  clamp,
  color,
  cos,
  cross,
  deltaTime,
  float,
  floor,
  hash,
  instanceIndex,
  instancedArray,
  int,
  length,
  max,
  mix,
  normalLocal,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  transformNormalToView,
  uint,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { createBoidGeometry } from './createBoidGeometry';
import type { BoidsParams } from './types';

// 3D Uniform Spatial Hash Grid 配置：覆盖 [-14, 14] × [-10, 10] × [-14, 14]
const GRID_X = 20;
const GRID_Y = 14;
const GRID_Z = 20;
const TOTAL_CELLS = GRID_X * GRID_Y * GRID_Z; // 5,600 cells
const MAX_PER_CELL = 24; // 每格最多索引 24 个个体，总表仅 ~537 KB

const BOUND_X = 13.5;
const BOUND_Y = 9.2;
const BOUND_Z = 13.5;

export interface BoidsSystemHandle {
  mesh: THREE.InstancedMesh;
  count: number;
  totalCells: number;
  computeInit: THREE.ComputeNode;
  computeClearGrid: THREE.ComputeNode;
  computeBuildGrid: THREE.ComputeNode;
  computeUpdate: THREE.ComputeNode;
  syncUniforms: (params: BoidsParams) => void;
  setPointer: (worldPos: THREE.Vector3, active: boolean) => void;
  dispose: () => void;
}

/**
 * WebGPU Compute Shader 空间哈希 3D Boids 群集引擎：
 *
 * 1. Pass 1 (`computeClearGrid`): `atomicStore` 清零 5,600 个 3D 网格单元计数。
 * 2. Pass 2 (`computeBuildGrid`): `atomicAdd` 并行将所有个体写入所在网格桶，O(N) 建表。
 * 3. Pass 3 (`computeUpdate`): 仅遍历所在网格及周围 3×3×3=27 邻域单元，计算 Craig Reynolds
 *    分离 (Separation) / 对齐 (Alignment) / 凝聚 (Cohesion) + 3D 捕食者/食饵交互 + 软边界转向。
 * 4. Instanced Rendering: 单次 Draw Call 渲染上万个 3D 翼形体，顶点着色器按速度向量构建正交朝向矩阵。
 */
export function createBoidsSystem(params: BoidsParams, time: THREE.Node<'float'>): BoidsSystemHandle {
  const count = params.count;

  // --- 1. GPU Storage Buffers ---
  const positionBuffer = instancedArray(count, 'vec3');
  const velocityBuffer = instancedArray(count, 'vec3');
  const seedBuffer = instancedArray(count, 'vec4');

  const cellCounts = instancedArray(TOTAL_CELLS, 'uint').toAtomic();
  const cellEntries = instancedArray(TOTAL_CELLS * MAX_PER_CELL, 'uint');

  // --- 2. TSL Uniforms ---
  const uPerception = uniform(params.perceptionRadius);
  const uSeparation = uniform(params.separationRadius);
  const uSepWeight = uniform(params.separationWeight);
  const uAliWeight = uniform(params.alignmentWeight);
  const uCohWeight = uniform(params.cohesionWeight);
  const uMaxSpeed = uniform(params.maxSpeed);
  const uMinSpeed = uniform(params.minSpeed);
  const uMaxForce = uniform(params.maxForce);
  const uBoidScale = uniform(params.boidScale);

  const uPointerPos = uniform(new THREE.Vector3(0, 0, 0));
  const uPointerActive = uniform(0.0);
  const uPointerSign = uniform(
    params.pointerBehavior === 'predator' ? -1.0 : params.pointerBehavior === 'food' ? 1.0 : 0.0,
  );
  const uPointerRadius = uniform(params.pointerRadius);
  const uPointerStrength = uniform(params.pointerStrength);

  // 世界坐标 -> 3D 网格坐标 (0..GRID-1)
  const worldToCellCoord = (pos: THREE.Node<'vec3'>) => {
    const nx = pos.x.add(BOUND_X).div(BOUND_X * 2.0).mul(GRID_X);
    const ny = pos.y.add(BOUND_Y).div(BOUND_Y * 2.0).mul(GRID_Y);
    const nz = pos.z.add(BOUND_Z).div(BOUND_Z * 2.0).mul(GRID_Z);

    const cx = clamp(floor(nx), 0.0, GRID_X - 1).toInt();
    const cy = clamp(floor(ny), 0.0, GRID_Y - 1).toInt();
    const cz = clamp(floor(nz), 0.0, GRID_Z - 1).toInt();
    return { cx, cy, cz };
  };

  // --- 3. Compute Init: GPU 并行初始化群集位置与切向初速度 ---
  const computeInit = Fn(() => {
    const idx = instanceIndex;
    const r1 = hash(idx.add(17));
    const r2 = hash(idx.add(53));
    const r3 = hash(idx.add(97));
    const r4 = hash(idx.add(193));

    const theta = r1.mul(Math.PI * 2.0);
    const cosPhi = r2.mul(2.0).sub(1.0);
    const sinPhi = max(float(0.0), float(1.0).sub(cosPhi.mul(cosPhi))).sqrt();
    const radius = pow(r3, 0.5).mul(8.5).add(1.2);

    const initPos = vec3(
      sinPhi.mul(cos(theta)).mul(radius),
      cosPhi.mul(radius).mul(0.78),
      sinPhi.mul(sin(theta)).mul(radius),
    );

    const swirl = normalize(
      vec3(
        initPos.z.negate(),
        r4.sub(0.5).mul(2.4),
        initPos.x,
      ).add(0.0001),
    );
    const initVel = swirl.mul(float(3.2).add(r4.mul(2.2)));

    positionBuffer.element(idx).assign(initPos);
    velocityBuffer.element(idx).assign(initVel);
    seedBuffer.element(idx).assign(vec4(r1, r2, r3, r4));
  })().compute(count);

  // --- 4. Compute Pass 1: 清零空间哈希网格 ---
  const computeClearGrid = Fn(() => {
    atomicStore(cellCounts.element(instanceIndex), uint(0));
  })().compute(TOTAL_CELLS);

  // --- 5. Compute Pass 2: 原子插入构建 O(N) 空间哈希表 ---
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

  // --- 6. Compute Pass 3: 27 邻域 Boids 集群动力学积分 ---
  const computeUpdate = Fn(() => {
    const idx = instanceIndex;
    const pos = positionBuffer.element(idx).toVar();
    const vel = velocityBuffer.element(idx).toVar();

    const dt = clamp(deltaTime, 0.001, 0.033);
    const { cx, cy, cz } = worldToCellCoord(pos);

    const sepForce = vec3(0.0, 0.0, 0.0).toVar();
    const aliSum = vec3(0.0, 0.0, 0.0).toVar();
    const cohSum = vec3(0.0, 0.0, 0.0).toVar();
    const neighborCount = float(0.0).toVar();
    const sepCount = float(0.0).toVar();

    const percSq = uPerception.mul(uPerception);
    const sepSq = uSeparation.mul(uSeparation);

    // 遍历周围 3×3×3 空间哈希网格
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
                    const otherPos = positionBuffer.element(otherIdx);
                    const diff = pos.sub(otherPos);
                    const distSq = diff.dot(diff);

                    If(distSq.greaterThan(0.0001).and(distSq.lessThan(percSq)), () => {
                      const otherVel = velocityBuffer.element(otherIdx);
                      aliSum.addAssign(otherVel);
                      cohSum.addAssign(otherPos);
                      neighborCount.addAssign(1.0);

                      If(distSq.lessThan(sepSq), () => {
                        const invDist = float(1.0).div(distSq.sqrt().add(0.05));
                        sepForce.addAssign(diff.mul(invDist));
                        sepCount.addAssign(1.0);
                      });
                    });
                  });
                });
              });
            });
          });
        });
      });
    });

    const steer = vec3(0.0, 0.0, 0.0).toVar();

    If(sepCount.greaterThan(0.0), () => {
      const sepAvg = sepForce.div(sepCount);
      const sepLen = length(sepAvg);
      If(sepLen.greaterThan(0.001), () => {
        steer.addAssign(sepAvg.div(sepLen).mul(uMaxSpeed).sub(vel).mul(uSepWeight));
      });
    });

    If(neighborCount.greaterThan(0.0), () => {
      const avgVel = aliSum.div(neighborCount);
      const aliLen = length(avgVel);
      If(aliLen.greaterThan(0.001), () => {
        steer.addAssign(avgVel.div(aliLen).mul(uMaxSpeed).sub(vel).mul(uAliWeight));
      });

      const center = cohSum.div(neighborCount);
      const toCenter = center.sub(pos);
      const cohLen = length(toCenter);
      If(cohLen.greaterThan(0.001), () => {
        steer.addAssign(toCenter.div(cohLen).mul(uMaxSpeed).sub(vel).mul(uCohWeight));
      });
    });

    // 柔和 3D 气流扰动，保持群集立体起伏而非扁平圆盘
    const thermalY = sin(pos.x.mul(0.28).add(time.mul(0.85)))
      .mul(cos(pos.z.mul(0.25).sub(time.mul(0.65))))
      .mul(2.8);
    steer.addAssign(vec3(0.0, thermalY, 0.0));

    // 柔和椭球边界转向，让群集在视野中央自然回旋成环流
    const normBoundary = vec3(
      pos.x.div(BOUND_X * 0.85),
      pos.y.div(BOUND_Y * 0.85),
      pos.z.div(BOUND_Z * 0.85),
    );
    const bDist = length(normBoundary);
    If(bDist.greaterThan(0.75), () => {
      const pullStrength = bDist.sub(0.75).mul(16.0);
      steer.addAssign(normalize(pos.negate().add(0.0001)).mul(pullStrength));
    });

    // 3D 鼠标捕食者惊散 / 食饵吸引交互
    If(uPointerActive.greaterThan(0.5).and(uPointerSign.abs().greaterThan(0.5)), () => {
      const toPtr = uPointerPos.sub(pos);
      const pDist = length(toPtr);
      If(pDist.lessThan(uPointerRadius), () => {
        const falloff = float(1.0).sub(pDist.div(max(uPointerRadius, 0.25)));
        const pDir = toPtr.div(pDist.add(0.08));
        steer.addAssign(pDir.mul(uPointerSign).mul(uPointerStrength).mul(falloff.mul(falloff)));
      });
    });

    // 限制最大转向加速度
    const steerLen = length(steer);
    If(steerLen.greaterThan(uMaxForce), () => {
      steer.assign(steer.div(steerLen).mul(uMaxForce));
    });

    vel.addAssign(steer.mul(dt));

    // 速度限幅在 [minSpeed, maxSpeed]
    const speed = length(vel).add(0.0001);
    const clampedSpeed = clamp(speed, uMinSpeed, uMaxSpeed);
    vel.assign(vel.div(speed).mul(clampedSpeed));

    pos.addAssign(vel.mul(dt));

    // 硬边界安全护栏
    pos.x.assign(clamp(pos.x, -(BOUND_X - 0.3), BOUND_X - 0.3));
    pos.y.assign(clamp(pos.y, -(BOUND_Y - 0.3), BOUND_Y - 0.3));
    pos.z.assign(clamp(pos.z, -(BOUND_Z - 0.3), BOUND_Z - 0.3));

    positionBuffer.element(idx).assign(pos);
    velocityBuffer.element(idx).assign(vel);
  })().compute(count);

  // --- 7. TSL 朝向实例化 PBR 材质 (零 CPU instanceMatrix 更新) ---
  const geometry = createBoidGeometry();
  const material = new THREE.MeshStandardNodeMaterial({
    metalness: 0.45,
    roughness: 0.28,
  });

  const posAttr = positionBuffer.toAttribute();
  const velAttr = velocityBuffer.toAttribute();
  const seedAttr = seedBuffer.toAttribute();

  // 由速度构造正交朝向基 (fwd, right, up)
  const fwd = normalize(velAttr.add(vec3(0.0001, 0.0, 0.0)));
  const worldUp = vec3(0.0, 1.0, 0.0);
  const right = normalize(cross(worldUp, fwd).add(vec3(0.0001, 0.0, 0.0)));
  const up = cross(fwd, right);

  // 程序化翼尖扑动动画
  const flapPhase = time.mul(11.0).add(seedAttr.x.mul(Math.PI * 2.0));
  const wingFlap = sin(flapPhase).mul(abs(positionLocal.x)).mul(0.28);
  const localAnimated = vec3(positionLocal.x, positionLocal.y.add(wingFlap), positionLocal.z);

  const scaleFactor = uBoidScale.mul(float(0.75).add(seedAttr.y.mul(0.5)));
  const rotatedLocal = right
    .mul(localAnimated.x)
    .add(up.mul(localAnimated.y))
    .add(fwd.mul(localAnimated.z));

  material.positionNode = posAttr.add(rotatedLocal.mul(scaleFactor));

  const rotatedNormal = normalize(
    right
      .mul(normalLocal.x)
      .add(up.mul(normalLocal.y))
      .add(fwd.mul(normalLocal.z)),
  );
  material.normalNode = transformNormalToView(rotatedNormal);

  // 基于飞行速度与朝向的流光渐变着色（深靛蓝 -> 霓虹青 -> 温暖金翼尖）
  const speedNorm = clamp(length(velAttr).sub(uMinSpeed).div(max(uMaxSpeed.sub(uMinSpeed), 0.5)), 0.0, 1.0);
  const wingTipMask = smoothstep(0.3, 0.9, abs(positionLocal.x));
  const headingHue = fwd.y.mul(0.5).add(0.5);

  const bodyColor = mix(color('#1e3a8a'), color('#0891b2'), headingHue);
  const fastColor = mix(bodyColor, color('#7c3aed'), seedAttr.z.mul(0.45));
  const finalColor = mix(fastColor, color('#fbbf24'), speedNorm.mul(0.42).add(wingTipMask.mul(0.32)));

  material.colorNode = finalColor;
  material.emissiveNode = finalColor.mul(float(0.06).add(wingTipMask.mul(0.16)).add(speedNorm.mul(0.08)));

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;

  const syncUniforms = (next: BoidsParams) => {
    uPerception.value = next.perceptionRadius;
    uSeparation.value = next.separationRadius;
    uSepWeight.value = next.separationWeight;
    uAliWeight.value = next.alignmentWeight;
    uCohWeight.value = next.cohesionWeight;
    uMaxSpeed.value = next.maxSpeed;
    uMinSpeed.value = next.minSpeed;
    uMaxForce.value = next.maxForce;
    uBoidScale.value = next.boidScale;
    uPointerSign.value =
      next.pointerBehavior === 'predator' ? -1.0 : next.pointerBehavior === 'food' ? 1.0 : 0.0;
    uPointerRadius.value = next.pointerRadius;
    uPointerStrength.value = next.pointerStrength;
  };

  const setPointer = (worldPos: THREE.Vector3, active: boolean) => {
    uPointerPos.value.copy(worldPos);
    uPointerActive.value = active ? 1.0 : 0.0;
  };

  const dispose = () => {
    for (const pass of [computeInit, computeClearGrid, computeBuildGrid, computeUpdate]) pass.dispose();
    geometry.dispose();
    material.dispose();
    positionBuffer.dispose();
    velocityBuffer.dispose();
    seedBuffer.dispose();
    cellCounts.dispose();
    cellEntries.dispose();
  };

  return {
    mesh,
    count,
    totalCells: TOTAL_CELLS,
    computeInit,
    computeClearGrid,
    computeBuildGrid,
    computeUpdate,
    syncUniforms,
    setPointer,
    dispose,
  };
}
