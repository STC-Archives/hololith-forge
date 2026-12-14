import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  clamp,
  color,
  cos,
  cross,
  deltaTime,
  exp,
  float,
  hash,
  instanceIndex,
  instancedArray,
  length,
  max,
  mix,
  normalize,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { curlNoise3D } from './curlNoise';
import {
  FIELD_MODE_INDEX,
  POINTER_MODE_SIGN,
  type ParticleParams,
} from './types';

export interface ParticleSystemHandle {
  sprite: THREE.Sprite;
  count: number;
  computeInit: THREE.ComputeNode;
  computeUpdate: THREE.ComputeNode;
  syncUniforms: (params: ParticleParams) => void;
  setPointer: (worldPos: THREE.Vector3, active: boolean) => void;
  dispose: () => void;
}

/**
 * 构建基于 WebGPU Compute Shader + TSL 的大规模 GPU 粒子系统。
 *
 * 渲染管线概览：
 * 1. GPU Storage Buffers (`instancedArray`):
 *    - positionBuffer (vec3): 每个粒子的世界坐标
 *    - velocityBuffer (vec3): 每个粒子的速度向量
 *    - seedBuffer (vec4): 每个粒子的静态随机属性 (sizeSeed, tintSeed, armSeed, phaseSeed)
 * 2. Compute Init Pass (`computeInit`):
 *    - 完全在 GPU 上使用 hash(instanceIndex) 生成初始星云/螺旋分布，无 CPU 循环开销
 * 3. Compute Update Pass (`computeUpdate`):
 *    - 每帧在 GPU 上执行力场计算 (Curl Flow / Galaxy Vortex / Torus Attractor) + 3D 鼠标交互 + 半隐式欧拉积分
 * 4. Instanced Sprite Render Pass (`SpriteNodeMaterial` + `sprite.count = N`):
 *    - 单次 Draw Call 绘制几十万~百万级面向相机的柔光粒子，位置与速度直接从 Storage Buffer 读取（零 CPU 回读）
 */
export function createParticleSystem(params: ParticleParams, time: THREE.Node<'float'>): ParticleSystemHandle {
  const count = params.count;

  // --- 1. GPU Storage Buffers ---
  const positionBuffer = instancedArray(count, 'vec3');
  const velocityBuffer = instancedArray(count, 'vec3');
  const seedBuffer = instancedArray(count, 'vec4');

  // --- 2. TSL Uniforms (可实时由 GUI 和交互驱动) ---
  const uFieldMode = uniform(FIELD_MODE_INDEX[params.fieldMode]);
  const uTimeScale = uniform(params.timeScale);
  const uFieldStrength = uniform(params.fieldStrength);
  const uNoiseScale = uniform(params.noiseScale);
  const uFlowSpeed = uniform(params.flowSpeed);
  const uCenterGravity = uniform(params.centerGravity);
  const uDamping = uniform(params.damping);
  const uBoundsRadius = uniform(params.boundsRadius);
  const uParticleSize = uniform(params.particleSize);

  const uColorSlow = uniform(new THREE.Color(params.colorSlow));
  const uColorMid = uniform(new THREE.Color(params.colorMid));
  const uColorFast = uniform(new THREE.Color(params.colorFast));

  const uPointerPos = uniform(new THREE.Vector3(0, 0, 0));
  const uPointerActive = uniform(0.0);
  const uPointerSign = uniform(POINTER_MODE_SIGN[params.pointerMode]);
  const uPointerRadius = uniform(params.pointerRadius);
  const uPointerStrength = uniform(params.pointerStrength);

  // --- 3. Compute Shader: GPU 粒子初始化 ---
  const computeInit = Fn(() => {
    const idx = instanceIndex;
    const position = positionBuffer.element(idx);
    const velocity = velocityBuffer.element(idx);
    const seed = seedBuffer.element(idx);

    const r1 = hash(idx.add(11));
    const r2 = hash(idx.add(37));
    const r3 = hash(idx.add(73));
    const r4 = hash(idx.add(131));

    // 在半径 [0.35, 5.8] 的三维球壳/星云体积中均匀+向心偏置分布
    const theta = r1.mul(Math.PI * 2.0);
    const cosPhi = r2.mul(2.0).sub(1.0);
    const sinPhi = max(float(0.0), float(1.0).sub(cosPhi.mul(cosPhi))).sqrt();
    const radius = pow(r3, 0.58).mul(5.4).add(0.35);

    const initPos = vec3(
      sinPhi.mul(cos(theta)).mul(radius),
      cosPhi.mul(radius).mul(0.68),
      sinPhi.mul(sin(theta)).mul(radius),
    );

    // 赋予轻微切向初始速度，启动即有流动感
    const tangent = normalize(vec3(initPos.z.negate(), float(0.0), initPos.x).add(vec3(0.0001, 0.0, 0.0)));
    const initVel = tangent.mul(r4.mul(0.6).add(0.2));

    position.assign(initPos);
    velocity.assign(initVel);
    seed.assign(vec4(r1, r2, r3, r4));
  })().compute(count);

  // --- 4. Compute Shader: 每帧物理与力场推进 ---
  const computeUpdate = Fn(() => {
    const idx = instanceIndex;
    const position = positionBuffer.element(idx);
    const velocity = velocityBuffer.element(idx);
    const seed = seedBuffer.element(idx);

    // 限制单帧 dt，避免切后台恢复时数值爆炸
    const dt = clamp(deltaTime, 0.001, 0.033).mul(uTimeScale);
    const pos = position.toVar();
    const vel = velocity.toVar();
    const accel = vec3(0.0, 0.0, 0.0).toVar();

    const dist = length(pos);
    const dirToCenter = pos.negate().div(dist.add(0.001));

    // 模式 0: Curl Flow (无散旋度流场)
    If(uFieldMode.lessThan(0.5), () => {
      const samplePos = pos.mul(uNoiseScale).add(vec3(0.0, time.mul(uFlowSpeed), time.mul(uFlowSpeed).mul(0.45)));
      const curl = curlNoise3D(samplePos);
      // 柔和的向心势阱，使粒子在中心区域不断翻涌而不散逸
      const pull = dirToCenter.mul(uCenterGravity).mul(smoothstep(0.6, 5.5, dist));
      accel.addAssign(curl.mul(uFieldStrength).add(pull));
    });

    // 模式 1: Galaxy Vortex (螺旋星系引力盘)
    If(uFieldMode.greaterThanEqual(0.5).and(uFieldMode.lessThan(1.5)), () => {
      const flatPos = vec3(pos.x, 0.0, pos.z);
      const radialDist = length(flatPos).add(0.15);
      const swirlDir = normalize(cross(vec3(0.0, 1.0, 0.0), flatPos).add(vec3(0.0001, 0.0, 0.0)));

      // 轨道切向驱动 + 软化牛顿引力 + 银盘垂直回复力 + 轻微旋度湍流
      const orbitalSpeed = uFieldStrength.mul(1.25).div(radialDist.sqrt().add(0.35));
      const gravityPull = flatPos.negate().div(radialDist.mul(radialDist).add(0.65)).mul(uCenterGravity.mul(5.2));
      const diskRestore = vec3(0.0, pos.y.negate().mul(2.4), 0.0);
      const microCurl = curlNoise3D(pos.mul(uNoiseScale.mul(1.1)).add(time.mul(uFlowSpeed))).mul(0.55);

      accel.addAssign(swirlDir.mul(orbitalSpeed).add(gravityPull).add(diskRestore).add(microCurl));
    });

    // 模式 2: Torus Attractor (环形磁流吸引子)
    If(uFieldMode.greaterThanEqual(1.5), () => {
      const majorRadius = float(3.4);
      const flatPos = vec3(pos.x, 0.0, pos.z);
      const flatLen = length(flatPos).add(0.0001);
      const ringCenter = flatPos.div(flatLen).mul(majorRadius);
      const toTube = pos.sub(ringCenter);
      const tubeDist = length(toTube).add(0.001);

      // 将粒子吸引到环面附近，并叠加环向(toroidal)与极向(poloidal)双螺旋流
      const targetTubeRadius = float(1.05).add(seed.z.mul(0.55));
      const radialSpring = toTube.div(tubeDist).mul(targetTubeRadius.sub(tubeDist)).mul(uCenterGravity.mul(3.4));
      const toroidalDir = normalize(cross(vec3(0.0, 1.0, 0.0), ringCenter).add(vec3(0.0001, 0.0, 0.0)));
      const poloidalDir = normalize(cross(toroidalDir, toTube).add(vec3(0.0, 0.0001, 0.0)));
      const plasmaCurl = curlNoise3D(pos.mul(uNoiseScale).add(time.mul(uFlowSpeed))).mul(uFieldStrength.mul(0.45));

      accel.addAssign(
        radialSpring
          .add(toroidalDir.mul(uFieldStrength.mul(0.95)))
          .add(poloidalDir.mul(uFieldStrength.mul(0.75)))
          .add(plasmaCurl),
      );
    });

    // 3D 鼠标交互力场（吸引或排斥 + 轻微切向旋涡）
    If(uPointerActive.greaterThan(0.5).and(uPointerSign.abs().greaterThan(0.5)), () => {
      const toPointer = uPointerPos.sub(pos);
      const pDist = length(toPointer);
      const normalizedDist = pDist.div(max(uPointerRadius, 0.25));
      const falloff = exp(normalizedDist.mul(normalizedDist).mul(-1.6));
      const pDir = toPointer.div(pDist.add(0.08));
      const pSwirl = normalize(cross(vec3(0.0, 1.0, 0.0), pDir).add(vec3(0.0001, 0.0, 0.0)));

      accel.addAssign(
        pDir.mul(uPointerStrength).mul(uPointerSign).mul(falloff).add(pSwirl.mul(uPointerStrength.mul(0.28)).mul(falloff)),
      );
    });

    // 半隐式欧拉积分 (Semi-Implicit Euler) + 帧率无关指数阻尼
    vel.addAssign(accel.mul(dt));
    const frameDamping = pow(clamp(uDamping, 0.8, 0.999), dt.mul(60.0));
    vel.mulAssign(frameDamping);

    // 限速以防止奇异点穿透
    const speed = length(vel);
    If(speed.greaterThan(12.0), () => {
      vel.assign(vel.div(speed).mul(12.0));
    });

    pos.addAssign(vel.mul(dt));

    // 柔和球形边界回收：粒子越界时轻柔折返或回迁核心
    const newDist = length(pos);
    If(newDist.greaterThan(uBoundsRadius), () => {
      const rA = hash(idx.add(time.mul(17.0).toUint()));
      const rB = hash(idx.add(time.mul(31.0).toUint()).add(5));
      const theta = rA.mul(Math.PI * 2.0);
      const zVal = rB.mul(2.0).sub(1.0);
      const xy = max(float(0.0), float(1.0).sub(zVal.mul(zVal))).sqrt();
      const respawnRadius = seed.w.mul(2.6).add(0.4);

      pos.assign(vec3(xy.mul(cos(theta)), zVal, xy.mul(sin(theta))).mul(respawnRadius));
      vel.mulAssign(0.25);
    });

    position.assign(pos);
    velocity.assign(vel);
  })().compute(count);

  // --- 5. TSL Node Material (零纹理程序化柔光粒子) ---
  const material = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const posAttr = positionBuffer.toAttribute();
  const velAttr = velocityBuffer.toAttribute();
  const seedAttr = seedBuffer.toAttribute();

  const speedNode = length(velAttr);
  const energy = clamp(speedNode.div(6.5), 0.0, 1.0);

  // 粒子世界坐标直接来自 Compute Shader 写入的 Storage Buffer
  material.positionNode = posAttr;

  // 基于个体随机系数 + 速度能量动态缩放粒子尺寸
  const sizeVariation = float(0.45).add(seedAttr.x.mul(1.0));
  const speedBoost = float(1.0).add(energy.mul(0.45));
  material.scaleNode = vec2(uParticleSize.mul(sizeVariation).mul(speedBoost));

  // 程序化径向高斯辉光（避免方形边界，比贴图采样更快且无限清晰）
  const centeredUv = uv().sub(0.5).mul(2.0);
  const distSq = centeredUv.dot(centeredUv);
  const radialGlow = exp(distSq.mul(-5.2)).mul(smoothstep(1.0, 0.12, distSq));

  // 三段式速度-能量色带（低速深靛 -> 中速电光青 -> 高速炽热金橙）
  const baseGradient = mix(
    uColorSlow,
    uColorMid,
    smoothstep(0.05, 0.52, energy),
  );
  const energyColor = mix(
    baseGradient,
    uColorFast,
    smoothstep(0.45, 0.95, energy),
  );

  // 叠加轻微个体亮度变化与克制的高光核心，防止 30 万+ 粒子加色混合过曝
  const sparkle = float(0.72).add(seedAttr.y.mul(0.48));
  const coreHotspot = color(0xffffff).mul(pow(radialGlow, 3.5).mul(0.16));

  material.colorNode = energyColor.mul(sparkle).add(coreHotspot);
  material.opacityNode = radialGlow.mul(float(0.055).add(energy.mul(0.11)));

  // 单一 Instanced Sprite 对象渲染全部 N 个粒子（1 Draw Call）
  const sprite = new THREE.Sprite(material);
  sprite.count = count;
  sprite.frustumCulled = false;

  const syncUniforms = (next: ParticleParams) => {
    uFieldMode.value = FIELD_MODE_INDEX[next.fieldMode];
    uTimeScale.value = next.timeScale;
    uFieldStrength.value = next.fieldStrength;
    uNoiseScale.value = next.noiseScale;
    uFlowSpeed.value = next.flowSpeed;
    uCenterGravity.value = next.centerGravity;
    uDamping.value = next.damping;
    uBoundsRadius.value = next.boundsRadius;
    uParticleSize.value = next.particleSize;
    uColorSlow.value.set(next.colorSlow);
    uColorMid.value.set(next.colorMid);
    uColorFast.value.set(next.colorFast);
    uPointerSign.value = POINTER_MODE_SIGN[next.pointerMode];
    uPointerRadius.value = next.pointerRadius;
    uPointerStrength.value = next.pointerStrength;
  };

  const setPointer = (worldPos: THREE.Vector3, active: boolean) => {
    uPointerPos.value.copy(worldPos);
    uPointerActive.value = active ? 1.0 : 0.0;
  };

  const dispose = () => {
    computeInit.dispose();
    computeUpdate.dispose();
    material.dispose();
    positionBuffer.dispose();
    velocityBuffer.dispose();
    seedBuffer.dispose();
  };

  return {
    sprite,
    count,
    computeInit,
    computeUpdate,
    syncUniforms,
    setPointer,
    dispose,
  };
}
