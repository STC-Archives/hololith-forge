import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  atomicAdd,
  atomicStore,
  clamp,
  color,
  cos,
  dot,
  float,
  hash,
  instanceIndex,
  instancedArray,
  length,
  mix,
  normalLocal,
  positionLocal,
  sin,
  smoothstep,
  storage,
  transformNormalToView,
  uint,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';

export interface CullingParams {
  totalCount: number;
  cullingEnabled: boolean;
  cullDistance: number;
  frustumFov: number;
  sweepFrustum: boolean;
  viewMode: 'overview' | 'cullCam';
}

export const DEFAULT_CULLING_PARAMS: CullingParams = {
  totalCount: 65_536,
  cullingEnabled: true,
  cullDistance: 95,
  frustumFov: 52,
  sweepFrustum: true,
  viewMode: 'overview',
};

export interface IndirectCullingHandle {
  mesh: THREE.InstancedMesh;
  totalCount: number;
  indirectAttr: THREE.IndirectStorageBufferAttribute;
  computeInit: THREE.ComputeNode;
  computeResetIndirect: THREE.ComputeNode;
  computeCull: THREE.ComputeNode;
  updateFrustum: (cullCamera: THREE.PerspectiveCamera, params: CullingParams) => void;
  dispose: () => void;
}

/**
 * WebGPU Compute Shader 视锥剔除与 Indirect Draw 引擎（100% GPU-Driven）：
 *
 * 1. `computeInit`: 在显存并行生成 6.5 万 ~ 10 万座起伏地形上的水晶方尖碑位置、高度与色相。
 * 2. `computeResetIndirect`: 原子清零 `IndirectStorageBufferAttribute[1]`（instanceCount = 0）。
 * 3. `computeCull`: 在 GPU 上将每个实例的包围球与 6 个视锥裁剪平面 + 最大视距求交；
 *    仅可见实例通过 `atomicAdd(indirect[1], 1)` 获取紧凑槽位并写入 `visibleIndices`。
 * 4. `geometry.setIndirect(indirectAttr)`: WebGPU 直接执行 `drawIndexedIndirect`，
 *    视锥外物体零顶点着色开销，CPU 全程无需逐实例遍历或上传矩阵。
 */
export function createIndirectCullingSystem(
  params: CullingParams, time: THREE.Node<'float'>,
): IndirectCullingHandle {
  const totalCount = params.totalCount;
  const gridSide = Math.ceil(Math.sqrt(totalCount));
  const fieldExtent = 210.0;

  // --- 1. 实例几何体（削顶六棱晶柱，索引缓冲驱动 drawIndexedIndirect） ---
  const geometry = new THREE.CylinderGeometry(0.18, 0.42, 1.0, 6, 1);
  // 底部对齐 y = 0，便于按高度向上生长
  geometry.translate(0, 0.5, 0);

  const indexCount = geometry.index ? geometry.index.count : geometry.attributes.position.count;

  // WebGPU drawIndexedIndirect 参数布局: [indexCount, instanceCount, firstIndex, baseVertex, firstInstance]
  const indirectAttr = new THREE.IndirectStorageBufferAttribute(
    new Uint32Array([indexCount, 0, 0, 0, 0]),
    1,
  );
  geometry.setIndirect(indirectAttr);

  // --- 2. GPU Storage Buffers ---
  // positionScale: xyz = 世界底面中心, w = 柱体高度
  const posScaleBuffer = instancedArray(totalCount, 'vec4');
  // metaBuffer: x = 随机色相种子, y = 脉动相位, z = 地形海拔归一化, w = 包围球半径
  const metaBuffer = instancedArray(totalCount, 'vec4');
  const visibleIndices = instancedArray(totalCount, 'uint');
  const indirectStorage = storage(indirectAttr, 'uint', 5).toAtomic();

  // --- 3. 视锥 6 裁剪平面与参数 Uniforms ---
  const uPlane0 = uniform(new THREE.Vector4(0, 0, 1, 100));
  const uPlane1 = uniform(new THREE.Vector4(0, 0, -1, 100));
  const uPlane2 = uniform(new THREE.Vector4(1, 0, 0, 100));
  const uPlane3 = uniform(new THREE.Vector4(-1, 0, 0, 100));
  const uPlane4 = uniform(new THREE.Vector4(0, 1, 0, 100));
  const uPlane5 = uniform(new THREE.Vector4(0, -1, 0, 100));
  const uCamPos = uniform(new THREE.Vector3(0, 14, 55));
  const uMaxDist = uniform(params.cullDistance);
  const uCullingEnabled = uniform(params.cullingEnabled ? 1.0 : 0.0);

  // --- 4. Compute Init: 在 GPU 上生成起伏山谷中的海量晶柱 ---
  const computeInit = Fn(() => {
    const idx = instanceIndex;
    const gx = idx.mod(uint(gridSide)).toFloat();
    const gz = idx.div(uint(gridSide)).toFloat();

    const r1 = hash(idx.add(13));
    const r2 = hash(idx.add(47));
    const r3 = hash(idx.add(89));
    const r4 = hash(idx.add(163));

    const spacingVal = fieldExtent / gridSide;
    const spacing = float(spacingVal);
    const x = gx.sub(float(gridSide * 0.5)).mul(spacing).add(r1.sub(0.5).mul(spacingVal * 0.72));
    const z = gz.sub(float(gridSide * 0.5)).mul(spacing).add(r2.sub(0.5).mul(spacingVal * 0.72));

    // 波浪状山谷地形高度
    const terrainY = sin(x.mul(0.055))
      .mul(cos(z.mul(0.055)))
      .mul(5.2)
      .add(sin(x.mul(0.11).add(z.mul(0.09))).mul(2.1));

    const towerHeight = float(1.1).add(r3.mul(r3).mul(5.8));
    const boundRadius = towerHeight.mul(0.6).add(0.6);
    const elevNorm = clamp(terrainY.add(7.5).div(15.0), 0.0, 1.0);

    posScaleBuffer.element(idx).assign(vec4(x, terrainY, z, towerHeight));
    metaBuffer.element(idx).assign(vec4(r3, r4, elevNorm, boundRadius));
  })().compute(totalCount);

  // --- 5. Pass 1: 重置 Indirect Draw 实例计数 ---
  const computeResetIndirect = Fn(() => {
    atomicStore(indirectStorage.element(uint(1)), uint(0));
  })().compute(1);

  // --- 6. Pass 2: GPU 6 平面视锥剔除 + 紧凑索引追加 ---
  const computeCull = Fn(() => {
    const idx = instanceIndex;
    const ps = posScaleBuffer.element(idx);
    const meta = metaBuffer.element(idx);

    // 柱体几何中心（底面 y + height * 0.5）
    const center = vec3(ps.x, ps.y.add(ps.w.mul(0.5)), ps.z);
    const radius = meta.w;
    const negR = radius.negate();

    const inside = float(1.0).toVar();

    If(uCullingEnabled.greaterThan(0.5), () => {
      const distToCam = length(center.sub(uCamPos));
      If(distToCam.greaterThan(uMaxDist.add(radius)), () => {
        inside.assign(0.0);
      });

      const d0 = dot(vec3(uPlane0.x, uPlane0.y, uPlane0.z), center).add(uPlane0.w);
      const d1 = dot(vec3(uPlane1.x, uPlane1.y, uPlane1.z), center).add(uPlane1.w);
      const d2 = dot(vec3(uPlane2.x, uPlane2.y, uPlane2.z), center).add(uPlane2.w);
      const d3 = dot(vec3(uPlane3.x, uPlane3.y, uPlane3.z), center).add(uPlane3.w);
      const d4 = dot(vec3(uPlane4.x, uPlane4.y, uPlane4.z), center).add(uPlane4.w);
      const d5 = dot(vec3(uPlane5.x, uPlane5.y, uPlane5.z), center).add(uPlane5.w);

      If(
        d0
          .lessThan(negR)
          .or(d1.lessThan(negR))
          .or(d2.lessThan(negR))
          .or(d3.lessThan(negR))
          .or(d4.lessThan(negR))
          .or(d5.lessThan(negR)),
        () => {
          inside.assign(0.0);
        },
      );
    });

    If(inside.greaterThan(0.5), () => {
      const outSlot = atomicAdd(indirectStorage.element(uint(1)), uint(1));
      visibleIndices.element(outSlot).assign(idx);
    });
  })().compute(totalCount);

  // --- 7. TSL 间接索引实例化着色材质 ---
  const material = new THREE.MeshStandardNodeMaterial({
    metalness: 0.42,
    roughness: 0.28,
  });

  const srcIdx = visibleIndices.element(instanceIndex);
  const ps = posScaleBuffer.element(srcIdx);
  const meta = metaBuffer.element(srcIdx);

  const pulse = sin(time.mul(2.2).add(meta.y.mul(6.283))).mul(0.14).add(1.0);
  const scaledPos = vec3(positionLocal.x, positionLocal.y.mul(ps.w).mul(pulse), positionLocal.z);
  material.positionNode = vec3(ps.x, ps.y, ps.z).add(scaledPos);
  material.normalNode = transformNormalToView(normalLocal);

  // 按海拔与柱高着色（深海靛 -> 电光青 -> 晶冠暖金）
  const tipGlow = smoothstep(0.55, 1.0, positionLocal.y);
  const baseTone = mix(color('#1e3a8a'), color('#06b6d4'), meta.z);
  const tipTone = mix(baseTone, color('#fde68a'), tipGlow.mul(0.75).mul(meta.x.mul(0.6).add(0.4)));

  material.colorNode = tipTone;
  material.emissiveNode = tipTone.mul(tipGlow.mul(0.65).add(0.08));

  const mesh = new THREE.InstancedMesh(geometry, material, totalCount);
  mesh.frustumCulled = false;

  const frustum = new THREE.Frustum();
  const projScreenMatrix = new THREE.Matrix4();

  const updateFrustum = (cullCamera: THREE.PerspectiveCamera, next: CullingParams) => {
    cullCamera.updateMatrixWorld();
    projScreenMatrix.multiplyMatrices(
      cullCamera.projectionMatrix,
      cullCamera.matrixWorldInverse,
    );
    frustum.setFromProjectionMatrix(projScreenMatrix);

    const planes = frustum.planes;
    uPlane0.value.set(planes[0].normal.x, planes[0].normal.y, planes[0].normal.z, planes[0].constant);
    uPlane1.value.set(planes[1].normal.x, planes[1].normal.y, planes[1].normal.z, planes[1].constant);
    uPlane2.value.set(planes[2].normal.x, planes[2].normal.y, planes[2].normal.z, planes[2].constant);
    uPlane3.value.set(planes[3].normal.x, planes[3].normal.y, planes[3].normal.z, planes[3].constant);
    uPlane4.value.set(planes[4].normal.x, planes[4].normal.y, planes[4].normal.z, planes[4].constant);
    uPlane5.value.set(planes[5].normal.x, planes[5].normal.y, planes[5].normal.z, planes[5].constant);

    uCamPos.value.copy(cullCamera.position);
    uMaxDist.value = next.cullDistance;
    uCullingEnabled.value = next.cullingEnabled ? 1.0 : 0.0;
  };

  const dispose = () => {
    for (const pass of [computeInit, computeResetIndirect, computeCull]) pass.dispose();
    geometry.dispose();
    material.dispose();
    posScaleBuffer.dispose();
    metaBuffer.dispose();
    visibleIndices.dispose();
  };

  return {
    mesh,
    totalCount,
    indirectAttr,
    computeInit,
    computeResetIndirect,
    computeCull,
    updateFrustum,
    dispose,
  };
}
