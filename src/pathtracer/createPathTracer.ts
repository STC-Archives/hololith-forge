import * as THREE from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  clamp,
  cos,
  dot,
  float,
  floor,
  hash,
  instanceIndex,
  instancedArray,
  int,
  max,
  min,
  normalize,
  pow,
  reflect,
  sin,
  sqrt,
  uint,
  uniform,
  uv,
  vec3,
  vec4,
} from 'three/tsl';

export const PT_WIDTH = 800;
export const PT_HEIGHT = 500;
const PIXEL_COUNT = PT_WIDTH * PT_HEIGHT;

export interface PathTracerParams {
  maxBounces: number;
  lightIntensity: number;
  orbIntensity: number;
  metalRoughness: number;
  glassIOR: number;
  exposure: number;
}

export const DEFAULT_PATHTRACER_PARAMS: PathTracerParams = {
  maxBounces: 6,
  lightIntensity: 14.0,
  orbIntensity: 6.5,
  metalRoughness: 0.08,
  glassIOR: 1.5,
  exposure: 1.05,
};

export interface PathTracerHandle {
  material: THREE.MeshBasicNodeMaterial;
  width: number;
  height: number;
  computeReset: THREE.ComputeNode;
  computeTrace: THREE.ComputeNode;
  syncCamera: (camera: THREE.PerspectiveCamera) => void;
  syncParams: (params: PathTracerParams) => void;
  setFrameIndex: (frame: number) => void;
  dispose: () => void;
}

/**
 * WebGPU Compute Shader 渐进式蒙特卡洛路径追踪器（Cornell Box + 全局光照）：
 *
 * - 800×500（400,000 像素）32 位浮点 HDR 累积缓冲 `accumBuffer (sumRGB, sampleCount)`；
 * - 每帧执行子像素抖动抗锯齿 + 最多 8 次光线弹射（漫反射余弦半球采样、模糊镜面金属反射、
 *   Snell 折射定律 + Schlick 菲涅尔电介质玻璃球 + 全内反射）；
 * - 真实模拟红/青墙面色彩溢色（Color Bleeding）、顶灯面光源软阴影与球面焦散透射；
 * - 相机静止时逐帧无偏累积降噪，拖动相机时自动清零重聚。
 */
export function createPathTracer(params: PathTracerParams): PathTracerHandle {
  const accumBuffer = instancedArray(PIXEL_COUNT, 'vec4');

  const uFrameIndex = uniform(0);
  const uMaxBounces = uniform(params.maxBounces);
  const uLightIntensity = uniform(params.lightIntensity);
  const uOrbIntensity = uniform(params.orbIntensity);
  const uMetalRoughness = uniform(params.metalRoughness);
  const uGlassIOR = uniform(params.glassIOR);
  const uExposure = uniform(params.exposure);

  const uCamPos = uniform(new THREE.Vector3(0, 0.05, 5.4));
  const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
  const uTanHalfFov = uniform(Math.tan(THREE.MathUtils.degToRad(46 * 0.5)));

  // --- 1. Compute Reset: 清零累积帧缓冲 ---
  const computeReset = Fn(() => {
    accumBuffer.element(instanceIndex).assign(vec4(0.0, 0.0, 0.0, 0.0));
  })().compute(PIXEL_COUNT);

  // --- 2. Compute Trace: 蒙特卡洛路径追踪主核 ---
  const computeTrace = Fn(() => {
    const idx = instanceIndex;
    const px = idx.mod(uint(PT_WIDTH)).toFloat();
    const py = idx.div(uint(PT_WIDTH)).toFloat();

    // 像素独立 PCG 状态机
    const rng = idx
      .mul(uint(1973))
      .add(uFrameIndex.toUint().mul(uint(9277)))
      .add(uint(26699))
      .toVar();

    const randFloat = () => {
      rng.assign(rng.mul(uint(747796405)).add(uint(2891336453)));
      return hash(rng);
    };

    const randUnitVec = () => {
      const z = randFloat().mul(2.0).sub(1.0);
      const a = randFloat().mul(Math.PI * 2.0);
      const r = sqrt(max(float(0.0), float(1.0).sub(z.mul(z))));
      return vec3(r.mul(cos(a)), r.mul(sin(a)), z);
    };

    // 子像素随机抖动抗锯齿
    const jx = randFloat();
    const jy = randFloat();
    const ndcX = px.add(jx).div(PT_WIDTH).mul(2.0).sub(1.0);
    const ndcY = py.add(jy).div(PT_HEIGHT).mul(2.0).sub(1.0);
    const aspect = float(PT_WIDTH / PT_HEIGHT);

    const ro = uCamPos.toVar();
    const rd = normalize(
      uCamForward
        .add(uCamRight.mul(ndcX.mul(aspect).mul(uTanHalfFov)))
        .add(uCamUp.mul(ndcY.mul(uTanHalfFov))),
    ).toVar();

    const throughput = vec3(1.0, 1.0, 1.0).toVar();
    const radiance = vec3(0.0, 0.0, 0.0).toVar();

    const maxBouncesI = uMaxBounces.toInt();

    Loop({ start: 0, end: maxBouncesI, type: 'int' }, () => {
      const bestT = float(1e9).toVar();
      const hitNormal = vec3(0.0, 1.0, 0.0).toVar();
      const hitAlbedo = vec3(0.8, 0.8, 0.8).toVar();
      const hitEmission = vec3(0.0, 0.0, 0.0).toVar();
      // 0 = Diffuse, 1 = Metal, 2 = Dielectric Glass
      const hitMatType = float(0.0).toVar();
      const hitFrontFace = float(1.0).toVar();

      // 辅助：解析球体求交
      const intersectSphere = (
        center: THREE.Node<'vec3'>,
        radius: number,
        albedo: THREE.Node<'vec3'>,
        emission: THREE.Node<'vec3'>,
        matType: number,
      ) => {
        const oc = ro.sub(center);
        const b = dot(oc, rd);
        const c = dot(oc, oc).sub(radius * radius);
        const disc = b.mul(b).sub(c);

        If(disc.greaterThan(0.0), () => {
          const sq = sqrt(disc);
          const tCand = b.negate().sub(sq).toVar();
          If(tCand.lessThan(0.0015), () => {
            tCand.assign(b.negate().add(sq));
          });
          If(tCand.greaterThan(0.0015).and(tCand.lessThan(bestT)), () => {
            bestT.assign(tCand);
            const pHit = ro.add(rd.mul(tCand));
            const outwardN = pHit.sub(center).div(radius);
            const front = dot(rd, outwardN).lessThan(0.0);
            If(front, () => {
              hitNormal.assign(outwardN);
              hitFrontFace.assign(1.0);
            }).Else(() => {
              hitNormal.assign(outwardN.negate());
              hitFrontFace.assign(0.0);
            });
            hitAlbedo.assign(albedo);
            hitEmission.assign(emission);
            hitMatType.assign(matType);
          });
        });
      };

      // --- Cornell Box 5 面墙体求交 (范围 x: ±2.6, y: ±2.0, z: ±2.6) ---
      const halfX = float(2.6);
      const halfY = float(2.0);
      const halfZ = float(2.6);
      const wallIvory = vec3(0.78, 0.79, 0.82);

      // 地面 y = -2.0
      If(rd.y.abs().greaterThan(0.0001), () => {
        const tFloor = halfY.negate().sub(ro.y).div(rd.y);
        If(tFloor.greaterThan(0.0015).and(tFloor.lessThan(bestT)), () => {
          const hp = ro.add(rd.mul(tFloor));
          If(hp.x.abs().lessThanEqual(halfX).and(hp.z.abs().lessThanEqual(halfZ)), () => {
            bestT.assign(tFloor);
            hitNormal.assign(vec3(0.0, 1.0, 0.0));
            hitAlbedo.assign(wallIvory);
            hitEmission.assign(vec3(0.0));
            hitMatType.assign(0.0);
            hitFrontFace.assign(1.0);
          });
        });

        // 顶面 y = +2.0（中央含面光源面板 |x|<0.85, |z|<0.85）
        const tCeil = halfY.sub(ro.y).div(rd.y);
        If(tCeil.greaterThan(0.0015).and(tCeil.lessThan(bestT)), () => {
          const hp = ro.add(rd.mul(tCeil));
          If(hp.x.abs().lessThanEqual(halfX).and(hp.z.abs().lessThanEqual(halfZ)), () => {
            bestT.assign(tCeil);
            hitNormal.assign(vec3(0.0, -1.0, 0.0));
            hitFrontFace.assign(1.0);
            hitMatType.assign(0.0);
            If(hp.x.abs().lessThan(0.85).and(hp.z.abs().lessThan(0.85)), () => {
              hitAlbedo.assign(vec3(1.0, 0.96, 0.9));
              hitEmission.assign(vec3(1.0, 0.93, 0.82).mul(uLightIntensity));
            }).Else(() => {
              hitAlbedo.assign(wallIvory);
              hitEmission.assign(vec3(0.0));
            });
          });
        });
      });

      // 左右墙面 x = ±2.6（左红右青，展现经典色彩溢色 Color Bleeding）
      If(rd.x.abs().greaterThan(0.0001), () => {
        const tLeft = halfX.negate().sub(ro.x).div(rd.x);
        If(tLeft.greaterThan(0.0015).and(tLeft.lessThan(bestT)), () => {
          const hp = ro.add(rd.mul(tLeft));
          If(hp.y.abs().lessThanEqual(halfY).and(hp.z.abs().lessThanEqual(halfZ)), () => {
            bestT.assign(tLeft);
            hitNormal.assign(vec3(1.0, 0.0, 0.0));
            hitAlbedo.assign(vec3(0.82, 0.14, 0.14));
            hitEmission.assign(vec3(0.0));
            hitMatType.assign(0.0);
            hitFrontFace.assign(1.0);
          });
        });

        const tRight = halfX.sub(ro.x).div(rd.x);
        If(tRight.greaterThan(0.0015).and(tRight.lessThan(bestT)), () => {
          const hp = ro.add(rd.mul(tRight));
          If(hp.y.abs().lessThanEqual(halfY).and(hp.z.abs().lessThanEqual(halfZ)), () => {
            bestT.assign(tRight);
            hitNormal.assign(vec3(-1.0, 0.0, 0.0));
            hitAlbedo.assign(vec3(0.08, 0.68, 0.65));
            hitEmission.assign(vec3(0.0));
            hitMatType.assign(0.0);
            hitFrontFace.assign(1.0);
          });
        });
      });

      // 后墙面 z = -2.6
      If(rd.z.abs().greaterThan(0.0001), () => {
        const tBack = halfZ.negate().sub(ro.z).div(rd.z);
        If(tBack.greaterThan(0.0015).and(tBack.lessThan(bestT)), () => {
          const hp = ro.add(rd.mul(tBack));
          If(hp.x.abs().lessThanEqual(halfX).and(hp.y.abs().lessThanEqual(halfY)), () => {
            bestT.assign(tBack);
            hitNormal.assign(vec3(0.0, 0.0, 1.0));
            hitAlbedo.assign(wallIvory);
            hitEmission.assign(vec3(0.0));
            hitMatType.assign(0.0);
            hitFrontFace.assign(1.0);
          });
        });
      });

      // --- 4 颗物理材质球 ---
      // 1. 左后方：拉丝黄金金属镜面球
      intersectSphere(vec3(-1.05, -1.05, -0.78), 0.95, vec3(0.96, 0.78, 0.42), vec3(0.0), 1);
      // 2. 右前方：高折射电介质水晶玻璃球
      intersectSphere(vec3(0.95, -1.16, 0.55), 0.84, vec3(0.95, 0.99, 1.0), vec3(0.0), 2);
      // 3. 中后方：哑光陶瓷白球（承接红/青漫反射溢色）
      intersectSphere(vec3(0.68, -1.36, -1.35), 0.64, vec3(0.86, 0.86, 0.88), vec3(0.0), 0);
      // 4. 左上方悬浮：青蓝自发光能源球
      intersectSphere(
        vec3(-1.35, 0.62, 0.35),
        0.26,
        vec3(0.4, 0.9, 1.0),
        vec3(0.32, 0.82, 1.0).mul(uOrbIntensity),
        0,
      );

      // 未击中任何物体：叠加微弱环境背光后终止路径
      If(bestT.greaterThan(1e8), () => {
        radiance.addAssign(throughput.mul(vec3(0.025, 0.035, 0.06)));
        Break();
      });

      // 累加命中面自发光
      radiance.addAssign(throughput.mul(hitEmission));

      const hitPos = ro.add(rd.mul(bestT));
      const nextDir = vec3(0.0, 1.0, 0.0).toVar();
      const nextOrigin = hitPos.add(hitNormal.mul(0.0025)).toVar();

      // 材质 0: 漫反射余弦权重半球采样
      If(hitMatType.lessThan(0.5), () => {
        nextDir.assign(normalize(hitNormal.add(randUnitVec()).add(vec3(0.0001))));
        throughput.mulAssign(hitAlbedo);
      });

      // 材质 1: 模糊金属反射
      If(hitMatType.greaterThanEqual(0.5).and(hitMatType.lessThan(1.5)), () => {
        const refl = reflect(rd, hitNormal);
        nextDir.assign(normalize(refl.add(randUnitVec().mul(uMetalRoughness))));
        throughput.mulAssign(hitAlbedo);
      });

      // 材质 2: 物理折射玻璃（Snell 定律 + Schlick 菲涅尔 + 全内反射）
      If(hitMatType.greaterThanEqual(1.5), () => {
        const iorRatio = float(1.0).div(uGlassIOR).toVar();
        If(hitFrontFace.lessThan(0.5), () => {
          iorRatio.assign(uGlassIOR);
        });

        const cosTheta = min(dot(rd.negate(), hitNormal), float(1.0));
        const sinTheta = sqrt(max(float(0.0), float(1.0).sub(cosTheta.mul(cosTheta))));
        const cannotRefract = iorRatio.mul(sinTheta).greaterThan(1.0);

        // Schlick 菲涅尔反射率近似
        const r0Sqrt = float(1.0).sub(iorRatio).div(float(1.0).add(iorRatio));
        const r0 = r0Sqrt.mul(r0Sqrt);
        const fresnel = r0.add(float(1.0).sub(r0).mul(pow(float(1.0).sub(cosTheta), 5.0)));

        If(cannotRefract.or(fresnel.greaterThan(randFloat())), () => {
          nextDir.assign(normalize(reflect(rd, hitNormal)));
          nextOrigin.assign(hitPos.add(hitNormal.mul(0.0025)));
        }).Else(() => {
          const rOutPerp = rd.add(hitNormal.mul(cosTheta)).mul(iorRatio);
          const rOutParallel = hitNormal.mul(
            sqrt(max(float(0.0), float(1.0).sub(dot(rOutPerp, rOutPerp)))).negate(),
          );
          nextDir.assign(normalize(rOutPerp.add(rOutParallel)));
          nextOrigin.assign(hitPos.sub(hitNormal.mul(0.0025)));
          throughput.mulAssign(hitAlbedo);
        });
      });

      ro.assign(nextOrigin);
      rd.assign(nextDir);
    });

    // 抑制偶发极端萤火虫噪点并累加至 HDR 帧缓冲
    const clampedRad = clamp(radiance, vec3(0.0), vec3(24.0));
    const prev = accumBuffer.element(idx);
    accumBuffer.element(idx).assign(
      vec4(prev.x.add(clampedRad.x), prev.y.add(clampedRad.y), prev.z.add(clampedRad.z), prev.w.add(1.0)),
    );
  })().compute(PIXEL_COUNT);

  // --- 3. 渐进式 HDR 显示着色器（ACES Filmic 色调映射） ---
  const material = new THREE.MeshBasicNodeMaterial();

  const displayFn = Fn(() => {
    const screenUv = uv();
    const gx = clamp(floor(screenUv.x.mul(PT_WIDTH)), 0.0, PT_WIDTH - 1).toInt();
    const gy = clamp(floor(screenUv.y.mul(PT_HEIGHT)), 0.0, PT_HEIGHT - 1).toInt();
    const pixelIdx = gy.mul(int(PT_WIDTH)).add(gx).toUint();

    const accum = accumBuffer.element(pixelIdx);
    const avg = vec3(accum.x, accum.y, accum.z).div(max(accum.w, 1.0)).mul(uExposure);

    // Narkowicz ACES Filmic 色调映射
    const a = float(2.51);
    const b = float(0.03);
    const c = float(2.43);
    const d = float(0.59);
    const e = float(0.14);
    const mapped = clamp(
      avg.mul(avg.mul(a).add(b)).div(avg.mul(avg.mul(c).add(d)).add(e)),
      vec3(0.0),
      vec3(1.0),
    );
    return mapped;
  });

  material.colorNode = displayFn();

  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const camForward = new THREE.Vector3();

  const syncCamera = (camera: THREE.PerspectiveCamera) => {
    camera.updateMatrixWorld();
    uCamPos.value.copy(camera.position);
    camera.matrixWorld.extractBasis(camRight, camUp, camForward);
    uCamRight.value.copy(camRight);
    uCamUp.value.copy(camUp);
    uCamForward.value.copy(camForward).negate();
    uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  };

  const syncParams = (next: PathTracerParams) => {
    uMaxBounces.value = next.maxBounces;
    uLightIntensity.value = next.lightIntensity;
    uOrbIntensity.value = next.orbIntensity;
    uMetalRoughness.value = next.metalRoughness;
    uGlassIOR.value = next.glassIOR;
    uExposure.value = next.exposure;
  };

  const setFrameIndex = (frame: number) => {
    uFrameIndex.value = frame;
  };

  return {
    material,
    width: PT_WIDTH,
    height: PT_HEIGHT,
    computeReset,
    computeTrace,
    syncCamera,
    syncParams,
    setFrameIndex,
    dispose: () => {
      material.dispose();
      accumBuffer.dispose();
    },
  };
}
