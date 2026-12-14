import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  attributeArray,
  clamp,
  color,
  cross,
  float,
  instanceIndex,
  int,
  length,
  max,
  mix,
  mx_noise_vec3,
  normalize,
  sin,
  smoothstep,
  transformNormalToView,
  uint,
  uniform,
  uv,
  varying,
  vec3,
  vertexIndex,
} from 'three/tsl';
import { CLOTH_PIN_INDEX, type ClothParams } from './types';

export const CLOTH_GRID_X = 36;
export const CLOTH_GRID_Y = 36;
const VERTEX_COUNT = CLOTH_GRID_X * CLOTH_GRID_Y; // 1,296 vertices
const CLOTH_WIDTH = 5.6;
const CLOTH_HEIGHT = 5.6;
const REST_X = CLOTH_WIDTH / (CLOTH_GRID_X - 1);
const REST_Y = CLOTH_HEIGHT / (CLOTH_GRID_Y - 1);
const REST_DIAG = Math.hypot(REST_X, REST_Y);

export interface ClothSystemHandle {
  mesh: THREE.Mesh;
  vertexCount: number;
  triangleCount: number;
  computeInit: THREE.ComputeNode;
  computeVerlet: THREE.ComputeNode;
  computeSolveAtoB: THREE.ComputeNode;
  computeSolveBtoA: THREE.ComputeNode;
  computeNormals: THREE.ComputeNode;
  syncUniforms: (params: ClothParams) => void;
  setSpherePosition: (pos: THREE.Vector3) => void;
  dispose: () => void;
}

/**
 * WebGPU Compute Shader PBD/Verlet 织物与柔体模拟引擎（64×64 = 4,096 质点）：
 *
 * 1. `computeInit`: 在显存初始化布料网格位置（悬挂于空中或平铺）。
 * 2. `computeVerlet`: 执行 Verlet 位置积分（重力 + 3D 旋度湍流风场 + 速度阻尼）。
 * 3. `computeSolveAtoB` / `computeSolveBtoA`: Ping-Pong Jacobi PBD 距离约束求解（结构+剪切 8 邻域），
 *    无写竞争且数值无条件稳定，并实时投影 3D 碰撞球体与地面约束。
 * 4. `computeNormals`: 在 GPU 上由相邻质点有限差分实时重建平滑顶点法线。
 * 5. `MeshPhysicalNodeMaterial`: 零 CPU 顶点回传，直接由 `vertexIndex` 绑定位置与法线，叠加 TSL 织物斜纹与丝绸光泽。
 */
export function createClothSystem(params: ClothParams, time: THREE.Node<'float'>): ClothSystemHandle {
  // --- 1. GPU Storage Buffers ---
  const posA = attributeArray(VERTEX_COUNT, 'vec3');
  const posB = attributeArray(VERTEX_COUNT, 'vec3');
  const prevPos = attributeArray(VERTEX_COUNT, 'vec3');
  const normalBuffer = attributeArray(VERTEX_COUNT, 'vec3');

  // --- 2. TSL Uniforms ---
  const uPinMode = uniform(CLOTH_PIN_INDEX[params.pinMode]);
  const uGravity = uniform(params.gravity);
  const uWindStrength = uniform(params.windStrength);
  const uWindTurb = uniform(params.windTurbulence);
  const uStiffness = uniform(params.stiffness);
  const uDamping = uniform(params.damping);
  const uSphereEnabled = uniform(params.sphereEnabled ? 1.0 : 0.0);
  const uSpherePos = uniform(new THREE.Vector3(0, 0.1, 0));
  const uSphereRadius = uniform(params.sphereRadius);
  const uColorPrimary = uniform(new THREE.Color(params.colorPrimary));
  const uColorSecondary = uniform(new THREE.Color(params.colorSecondary));

  const isPinnedExpr = (ix: THREE.Node<'int'>, iy: THREE.Node<'int'>) => {
    const pinned = float(0.0).toVar();
    const lastX = int(CLOTH_GRID_X - 1);
    const lastY = int(CLOTH_GRID_Y - 1);

    // 0: 顶部两端悬挂（各固定 3 个相邻顶点更真实且防撕扯）
    If(uPinMode.lessThan(0.5), () => {
      const topRow = iy.equal(0);
      const nearLeft = ix.lessThanEqual(2);
      const nearRight = ix.greaterThanEqual(lastX.sub(2));
      If(topRow.and(nearLeft.or(nearRight)), () => {
        pinned.assign(1.0);
      });
    });

    // 1: 顶部全边旗帜悬挂
    If(uPinMode.greaterThanEqual(0.5).and(uPinMode.lessThan(1.5)), () => {
      If(iy.equal(0), () => {
        pinned.assign(1.0);
      });
    });

    // 2: 四角吊床悬挂
    If(uPinMode.greaterThanEqual(1.5).and(uPinMode.lessThan(2.5)), () => {
      const isCornerX = ix.lessThanEqual(1).or(ix.greaterThanEqual(lastX.sub(1)));
      const isCornerY = iy.lessThanEqual(1).or(iy.greaterThanEqual(lastY.sub(1)));
      If(isCornerX.and(isCornerY), () => {
        pinned.assign(1.0);
      });
    });

    // 3: 自由坠落到球体上（无固定点）
    return pinned;
  };

  // --- 3. Compute Init ---
  const computeInit = Fn(() => {
    const idx = instanceIndex;
    const iy = idx.div(uint(CLOTH_GRID_X)).toInt();
    const ix = idx.mod(uint(CLOTH_GRID_X)).toInt();

    const u = ix.toFloat().div(CLOTH_GRID_X - 1);
    const v = iy.toFloat().div(CLOTH_GRID_Y - 1);

    const x = u.sub(0.5).mul(CLOTH_WIDTH);
    const initPos = vec3(0.0).toVar();

    // 吊床或自由坠落模式：水平铺在碰撞球上方；垂挂模式：竖直悬挂
    If(uPinMode.greaterThanEqual(1.5), () => {
      const y = float(2.9);
      const z = v.sub(0.5).mul(CLOTH_HEIGHT);
      initPos.assign(vec3(x, y, z));
    }).Else(() => {
      const y = float(3.1).sub(v.mul(CLOTH_HEIGHT));
      const z = float(0.0);
      initPos.assign(vec3(x, y, z));
    });

    posA.element(idx).assign(initPos);
    posB.element(idx).assign(initPos);
    prevPos.element(idx).assign(initPos);
    normalBuffer.element(idx).assign(vec3(0.0, 0.0, 1.0));
  })().compute(VERTEX_COUNT);

  // --- 4. Verlet 位置积分（重力 + 3D 湍流风场） ---
  const computeVerlet = Fn(() => {
    const idx = instanceIndex;
    const iy = idx.div(uint(CLOTH_GRID_X)).toInt();
    const ix = idx.mod(uint(CLOTH_GRID_X)).toInt();

    const p = posA.element(idx).toVar();
    const pPrev = prevPos.element(idx).toVar();
    const pinned = isPinnedExpr(ix, iy);

    If(pinned.lessThan(0.5), () => {
      const dt = float(0.015);
      const vel = p.sub(pPrev).mul(uDamping);

      // 3D 湍流阵风：基础 +Z 风向叠加时空 3D 噪声
      const windSample = p.mul(0.38).add(vec3(time.mul(0.8), time.mul(0.35), time.mul(-1.2)));
      const windNoise = mx_noise_vec3(windSample).mul(uWindTurb);
      const gust = sin(time.mul(1.7).add(p.x.mul(0.45))).mul(0.4).add(0.8);
      const windForce = vec3(windNoise.x.mul(0.8), windNoise.y.mul(0.45), gust.add(windNoise.z))
        .mul(uWindStrength);

      const accel = vec3(0.0, uGravity.negate(), 0.0).add(windForce);
      const nextP = p.add(vel).add(accel.mul(dt.mul(dt)));

      prevPos.element(idx).assign(p);
      posA.element(idx).assign(nextP);
    });
  })().compute(VERTEX_COUNT);

  // --- 5. Ping-Pong Jacobi PBD 约束求解器 ---
  const createSolvePass = (
    srcBuf: typeof posA,
    dstBuf: typeof posA,
  ) =>
    Fn(() => {
      const idx = instanceIndex;
      const iy = idx.div(uint(CLOTH_GRID_X)).toInt();
      const ix = idx.mod(uint(CLOTH_GRID_X)).toInt();

      const p = srcBuf.element(idx).toVar();
      const pinned = isPinnedExpr(ix, iy);

      If(pinned.greaterThan(0.5), () => {
        dstBuf.element(idx).assign(p);
      }).Else(() => {
        const corrSum = vec3(0.0, 0.0, 0.0).toVar();
        const corrWeight = float(0.0).toVar();

        const accumulateConstraint = (
          nx: THREE.Node<'int'>,
          ny: THREE.Node<'int'>,
          restLen: number,
          weight: number,
        ) => {
          const valid = nx
            .greaterThanEqual(0)
            .and(nx.lessThan(CLOTH_GRID_X))
            .and(ny.greaterThanEqual(0))
            .and(ny.lessThan(CLOTH_GRID_Y));

          If(valid, () => {
            const nIdx = ny.mul(int(CLOTH_GRID_X)).add(nx).toUint();
            const np = srcBuf.element(nIdx);
            const diff = p.sub(np);
            const dist = length(diff).add(0.00001);
            const delta = diff.mul(float(restLen).sub(dist).div(dist)).mul(0.5);
            corrSum.addAssign(delta.mul(weight));
            corrWeight.addAssign(weight);
          });
        };

        // 4 个结构约束 + 4 个斜向剪切约束（抗褶皱与拉伸）
        accumulateConstraint(ix.sub(1), iy, REST_X, 1.0);
        accumulateConstraint(ix.add(1), iy, REST_X, 1.0);
        accumulateConstraint(ix, iy.sub(1), REST_Y, 1.0);
        accumulateConstraint(ix, iy.add(1), REST_Y, 1.0);

        accumulateConstraint(ix.sub(1), iy.sub(1), REST_DIAG, 0.55);
        accumulateConstraint(ix.add(1), iy.sub(1), REST_DIAG, 0.55);
        accumulateConstraint(ix.sub(1), iy.add(1), REST_DIAG, 0.55);
        accumulateConstraint(ix.add(1), iy.add(1), REST_DIAG, 0.55);

        const nextP = p.toVar();
        If(corrWeight.greaterThan(0.0), () => {
          nextP.addAssign(corrSum.div(corrWeight).mul(uStiffness));
        });

        // 3D 球体刚体碰撞投影
        If(uSphereEnabled.greaterThan(0.5), () => {
          const fromCenter = nextP.sub(uSpherePos);
          const dist = length(fromCenter);
          const minDist = uSphereRadius.add(0.075);
          If(dist.lessThan(minDist), () => {
            const pushDir = fromCenter.div(max(dist, 0.0001));
            nextP.assign(uSpherePos.add(pushDir.mul(minDist)));
          });
        });

        // 展台地面碰撞
        const floorY = float(-3.15);
        If(nextP.y.lessThan(floorY), () => {
          nextP.y.assign(floorY);
        });

        dstBuf.element(idx).assign(nextP);
      });
    })().compute(VERTEX_COUNT);

  const computeSolveAtoB = createSolvePass(posA, posB);
  const computeSolveBtoA = createSolvePass(posB, posA);

  // --- 6. GPU 实时平滑法线重建 ---
  const computeNormals = Fn(() => {
    const idx = instanceIndex;
    const iy = idx.div(uint(CLOTH_GRID_X)).toInt();
    const ix = idx.mod(uint(CLOTH_GRID_X)).toInt();

    const ixL = max(ix.sub(1).toFloat(), 0.0).toInt();
    const ixR = clamp(ix.add(1).toFloat(), 0.0, CLOTH_GRID_X - 1).toInt();
    const iyU = max(iy.sub(1).toFloat(), 0.0).toInt();
    const iyD = clamp(iy.add(1).toFloat(), 0.0, CLOTH_GRID_Y - 1).toInt();

    const pL = posA.element(iy.mul(int(CLOTH_GRID_X)).add(ixL).toUint());
    const pR = posA.element(iy.mul(int(CLOTH_GRID_X)).add(ixR).toUint());
    const pU = posA.element(iyU.mul(int(CLOTH_GRID_X)).add(ix).toUint());
    const pD = posA.element(iyD.mul(int(CLOTH_GRID_X)).add(ix).toUint());

    const tangentX = pR.sub(pL);
    const tangentY = pU.sub(pD);
    const n = normalize(cross(tangentX, tangentY).add(vec3(0.0, 0.0, 0.0001)));

    normalBuffer.element(idx).assign(n);
  })().compute(VERTEX_COUNT);

  // --- 7. 网格与 TSL 丝绸织物 PBR 材质 ---
  const geometry = new THREE.PlaneGeometry(
    CLOTH_WIDTH,
    CLOTH_HEIGHT,
    CLOTH_GRID_X - 1,
    CLOTH_GRID_Y - 1,
  );

  const material = new THREE.MeshPhysicalNodeMaterial({
    side: THREE.DoubleSide,
    metalness: 0.12,
    sheen: 0.92,
    sheenRoughness: 0.34,
    sheenColor: new THREE.Color('#c4b5fd'),
    clearcoat: 0.18,
    clearcoatRoughness: 0.35,
    wireframe: params.wireframe,
  });

  // 直接按 vertexIndex 绑定 GPU Storage Buffer，并用 varying 平滑插值顶点法线（消除面片折痕）
  material.positionNode = posA.element(vertexIndex);
  const smoothWorldNormal = varying(normalBuffer.element(vertexIndex), 'vClothNormal');
  material.normalNode = transformNormalToView(normalize(smoothWorldNormal));

  // TSL 程序化斜纹织布纹理与渐变染色
  const clothUv = uv();
  const weaveA = sin(clothUv.x.mul(360.0)).mul(sin(clothUv.y.mul(360.0))).mul(0.5).add(0.5);
  const weaveStripe = sin(clothUv.x.add(clothUv.y).mul(220.0)).mul(0.5).add(0.5);
  const weave = mix(weaveA, weaveStripe, 0.45);

  const borderDist = max(clothUv.x.sub(0.5).abs(), clothUv.y.sub(0.5).abs()).mul(2.0);
  const goldTrim = smoothstep(0.92, 0.96, borderDist);

  const fabricGrad = mix(uColorPrimary, uColorSecondary, clothUv.y.mul(0.85).add(clothUv.x.mul(0.15)));
  const withWeave = fabricGrad.mul(float(0.84).add(weave.mul(0.24)));

  material.colorNode = mix(withWeave, color('#fbbf24'), goldTrim.mul(0.75));
  material.roughnessNode = clamp(float(0.46).sub(weave.mul(0.12)).sub(goldTrim.mul(0.24)), 0.18, 0.65);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const syncUniforms = (next: ClothParams) => {
    uPinMode.value = CLOTH_PIN_INDEX[next.pinMode];
    uGravity.value = next.gravity;
    uWindStrength.value = next.windStrength;
    uWindTurb.value = next.windTurbulence;
    uStiffness.value = next.stiffness;
    uDamping.value = next.damping;
    uSphereEnabled.value = next.sphereEnabled ? 1.0 : 0.0;
    uSphereRadius.value = next.sphereRadius;
    uColorPrimary.value.set(next.colorPrimary);
    uColorSecondary.value.set(next.colorSecondary);
    material.wireframe = next.wireframe;
  };

  const setSpherePosition = (pos: THREE.Vector3) => {
    uSpherePos.value.copy(pos);
  };

  const dispose = () => {
    for (const pass of [computeInit, computeVerlet, computeSolveAtoB, computeSolveBtoA, computeNormals]) pass.dispose();
    geometry.dispose();
    material.dispose();
    posA.dispose();
    posB.dispose();
    prevPos.dispose();
    normalBuffer.dispose();
  };

  return {
    mesh,
    vertexCount: VERTEX_COUNT,
    triangleCount: (CLOTH_GRID_X - 1) * (CLOTH_GRID_Y - 1) * 2,
    computeInit,
    computeVerlet,
    computeSolveAtoB,
    computeSolveBtoA,
    computeNormals,
    syncUniforms,
    setSpherePosition,
    dispose,
  };
}
