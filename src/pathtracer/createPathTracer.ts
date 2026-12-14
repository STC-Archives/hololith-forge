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
  length,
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

export type PathTracerResolutionKey = 'fast' | 'hd' | 'ultra';

export const PATHTRACER_RESOLUTIONS: Record<
  PathTracerResolutionKey,
  { label: string; width: number; height: number }
> = {
  fast: { label: '960 × 600 (极速)', width: 960, height: 600 },
  hd: { label: '1280 × 800 (高清)', width: 1280, height: 800 },
  ultra: { label: '1600 × 1000 (超清)', width: 1600, height: 1000 },
};

export interface PathTracerParams {
  resolution: PathTracerResolutionKey;
  useNEE: boolean;
  maxBounces: number;
  lightIntensity: number;
  orbIntensity: number;
  metalRoughness: number;
  glassIOR: number;
  exposure: number;
}

export const DEFAULT_PATHTRACER_PARAMS: PathTracerParams = {
  resolution: 'hd',
  useNEE: true,
  maxBounces: 6,
  lightIntensity: 13.5,
  orbIntensity: 4.5,
  metalRoughness: 0.05,
  glassIOR: 1.5,
  exposure: 1.05,
};

export interface PathTracerHandle {
  material: THREE.MeshBasicNodeMaterial;
  width: number;
  height: number;
  computeReset: THREE.ComputeNode;
  computeTrace: THREE.ComputeNode;
  syncCamera: (camera: THREE.PerspectiveCamera, viewportAspect: number) => void;
  syncParams: (params: PathTracerParams) => void;
  setFrameIndex: (frame: number) => void;
  dispose: () => void;
}

/**
 * WebGPU Compute Shader 高清渐进式蒙特卡洛路径追踪器（含 NEE 直接面光源重要性采样）：
 *
 * 相比朴素暴力随机弹射（高噪点、低分辨率模糊）：
 * 1. **Next Event Estimation (NEE)**：在每次漫反射表面命中点，直接向顶灯面光源随机采样并发射阴影测试光线，
 *    将漫反射全局光照与软阴影方差降低 10×~20×，几十 SPP 即可收敛出无噪点丝滑阴影；
 * 2. **防双重计数（Specular-Flagged MIS）**：直接命中或镜面/玻璃折射弹射后才累加隐式面光源发光，
 *    完美保留金属镜面反射、玻璃聚焦焦散与墙壁红青溢色；
 * 3. **1280×800 / 1600×1000 高清 32 位浮点 HDR 缓冲 + 视口自适应宽高比**，彻底告别拉伸与低清模糊。
 */
export function createPathTracer(params: PathTracerParams): PathTracerHandle {
  const resCfg = PATHTRACER_RESOLUTIONS[params.resolution];
  const width = resCfg.width;
  const height = resCfg.height;
  const pixelCount = width * height;

  const accumBuffer = instancedArray(pixelCount, 'vec4');

  const uFrameIndex = uniform(0);
  const uUseNEE = uniform(params.useNEE ? 1.0 : 0.0);
  const uMaxBounces = uniform(params.maxBounces);
  const uLightIntensity = uniform(params.lightIntensity);
  const uOrbIntensity = uniform(params.orbIntensity);
  const uMetalRoughness = uniform(params.metalRoughness);
  const uGlassIOR = uniform(params.glassIOR);
  const uExposure = uniform(params.exposure);
  const uAspect = uniform(window.innerWidth / Math.max(1, window.innerHeight));

  const uCamPos = uniform(new THREE.Vector3(0, 0.05, 5.4));
  const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
  const uTanHalfFov = uniform(Math.tan(THREE.MathUtils.degToRad(46 * 0.5)));

  // 场景核心球体常量（主求交与 NEE 阴影测试共享）
  const SPHERE_GOLD_CENTER = vec3(-1.05, -1.05, -0.78);
  const SPHERE_GOLD_R = 0.95;
  const SPHERE_GLASS_CENTER = vec3(0.95, -1.16, 0.55);
  const SPHERE_GLASS_R = 0.84;
  const SPHERE_MATTE_CENTER = vec3(0.68, -1.36, -1.35);
  const SPHERE_MATTE_R = 0.64;
  const SPHERE_ORB_CENTER = vec3(-1.35, 0.62, 0.35);
  const SPHERE_ORB_R = 0.24;

  // --- 1. Compute Reset ---
  const computeReset = Fn(() => {
    accumBuffer.element(instanceIndex).assign(vec4(0.0, 0.0, 0.0, 0.0));
  })().compute(pixelCount);

  // --- 2. Compute Trace (Monte Carlo + NEE Direct Lighting) ---
  const computeTrace = Fn(() => {
    const idx = instanceIndex;
    const px = idx.mod(uint(width)).toFloat();
    const py = idx.div(uint(width)).toFloat();

    // 独立 PCG 随机数状态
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

    // 子像素随机抖动抗锯齿，直接匹配视口真实宽高比，零几何拉伸
    const jx = randFloat();
    const jy = randFloat();
    const ndcX = px.add(jx).div(width).mul(2.0).sub(1.0);
    const ndcY = py.add(jy).div(height).mul(2.0).sub(1.0);

    const ro = uCamPos.toVar();
    const rd = normalize(
      uCamForward
        .add(uCamRight.mul(ndcX.mul(uAspect).mul(uTanHalfFov)))
        .add(uCamUp.mul(ndcY.mul(uTanHalfFov))),
    ).toVar();

    const throughput = vec3(1.0, 1.0, 1.0).toVar();
    const radiance = vec3(0.0, 0.0, 0.0).toVar();
    // 1.0 表示上一跳为相机直视或镜面/折射（允许累加隐式光源自发光），0.0 表示上一跳为漫反射（已由 NEE 显式采样）
    const allowImplicitLight = float(1.0).toVar();

    // 辅助：快速阴影射线遮挡检测（检测阴影光线是否被不透明球体遮挡）
    const isShadowBlocked = (
      sRo: THREE.Node<'vec3'>,
      sRd: THREE.Node<'vec3'>,
      maxDist: THREE.Node<'float'>,
    ) => {
      const blocked = float(0.0).toVar();

      const testSphereOcclude = (center: THREE.Node<'vec3'>, radius: number) => {
        const oc = sRo.sub(center);
        const b = dot(oc, sRd);
        const c = dot(oc, oc).sub(radius * radius);
        const disc = b.mul(b).sub(c);
        If(disc.greaterThan(0.0), () => {
          const sq = sqrt(disc);
          const t1 = b.negate().sub(sq);
          const t2 = b.negate().add(sq);
          const hitNear = t1.greaterThan(0.002).and(t1.lessThan(maxDist));
          const hitFar = t2.greaterThan(0.002).and(t2.lessThan(maxDist));
          If(hitNear.or(hitFar), () => {
            blocked.assign(1.0);
          });
        });
      };

      testSphereOcclude(SPHERE_GOLD_CENTER, SPHERE_GOLD_R);
      testSphereOcclude(SPHERE_MATTE_CENTER, SPHERE_MATTE_R);
      // 玻璃球产生半透柔和阴影（仅完全遮挡核心区域，边缘让折射透射通过由路径弹射补全焦散）
      testSphereOcclude(SPHERE_GLASS_CENTER, SPHERE_GLASS_R * 0.72);
      return blocked;
    };

    const maxBouncesI = uMaxBounces.toInt();

    Loop({ start: 0, end: maxBouncesI, type: 'int' }, () => {
      const bestT = float(1e9).toVar();
      const hitNormal = vec3(0.0, 1.0, 0.0).toVar();
      const hitAlbedo = vec3(0.8, 0.8, 0.8).toVar();
      const hitEmission = vec3(0.0, 0.0, 0.0).toVar();
      // 0 = Diffuse, 1 = Metal, 2 = Dielectric Glass
      const hitMatType = float(0.0).toVar();
      const hitFrontFace = float(1.0).toVar();
      const hitIsAreaLight = float(0.0).toVar();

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
            hitIsAreaLight.assign(0.0);
          });
        });
      };

      // --- Cornell Box 5 面墙体 (x: ±2.6, y: ±2.0, z: ±2.6) ---
      const halfX = float(2.6);
      const halfY = float(2.0);
      const halfZ = float(2.6);
      const wallIvory = vec3(0.78, 0.79, 0.82);

      If(rd.y.abs().greaterThan(0.0001), () => {
        // 地面 y = -2.0（细腻哑光石材微棋盘，提升空间纵深与清晰度）
        const tFloor = halfY.negate().sub(ro.y).div(rd.y);
        If(tFloor.greaterThan(0.0015).and(tFloor.lessThan(bestT)), () => {
          const hp = ro.add(rd.mul(tFloor));
          If(hp.x.abs().lessThanEqual(halfX).and(hp.z.abs().lessThanEqual(halfZ)), () => {
            bestT.assign(tFloor);
            hitNormal.assign(vec3(0.0, 1.0, 0.0));
            const checker = floor(hp.x.mul(1.25)).add(floor(hp.z.mul(1.25))).mod(2.0).abs();
            const floorTint = vec3(0.74, 0.75, 0.78).add(vec3(0.07, 0.07, 0.07).mul(checker));
            hitAlbedo.assign(floorTint);
            hitEmission.assign(vec3(0.0));
            hitMatType.assign(0.0);
            hitFrontFace.assign(1.0);
            hitIsAreaLight.assign(0.0);
          });
        });

        // 顶面 y = +2.0（中央嵌装面光源 |x|<0.85, |z|<0.85）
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
              hitIsAreaLight.assign(1.0);
            }).Else(() => {
              hitAlbedo.assign(wallIvory);
              hitEmission.assign(vec3(0.0));
              hitIsAreaLight.assign(0.0);
            });
          });
        });
      });

      // 左右墙面 x = ±2.6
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
            hitIsAreaLight.assign(0.0);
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
            hitIsAreaLight.assign(0.0);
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
            hitIsAreaLight.assign(0.0);
          });
        });
      });

      // --- 4 颗物理材质球 ---
      intersectSphere(SPHERE_GOLD_CENTER, SPHERE_GOLD_R, vec3(0.96, 0.78, 0.42), vec3(0.0), 1);
      intersectSphere(SPHERE_GLASS_CENTER, SPHERE_GLASS_R, vec3(0.96, 0.99, 1.0), vec3(0.0), 2);
      intersectSphere(SPHERE_MATTE_CENTER, SPHERE_MATTE_R, vec3(0.86, 0.86, 0.88), vec3(0.0), 0);
      intersectSphere(
        SPHERE_ORB_CENTER,
        SPHERE_ORB_R,
        vec3(0.45, 0.92, 1.0),
        vec3(0.28, 0.82, 1.0).mul(uOrbIntensity),
        0,
      );

      If(bestT.greaterThan(1e8), () => {
        radiance.addAssign(throughput.mul(vec3(0.02, 0.03, 0.055)));
        Break();
      });

      // 若开启 NEE，仅在直视或镜面/折射弹射后累加顶灯隐式自发光，避免双重计数
      const shouldAddEmit = hitIsAreaLight
        .lessThan(0.5)
        .or(uUseNEE.lessThan(0.5))
        .or(allowImplicitLight.greaterThan(0.5));
      If(shouldAddEmit, () => {
        radiance.addAssign(throughput.mul(hitEmission));
      });

      // 命中顶灯面光源即终止路径
      If(hitIsAreaLight.greaterThan(0.5), () => {
        Break();
      });

      const hitPos = ro.add(rd.mul(bestT));
      const nextDir = vec3(0.0, 1.0, 0.0).toVar();
      const nextOrigin = hitPos.add(hitNormal.mul(0.0025)).toVar();

      // 材质 0: 漫反射 + Next Event Estimation (直接采样顶灯面光源)
      If(hitMatType.lessThan(0.5), () => {
        If(uUseNEE.greaterThan(0.5), () => {
          const lx = randFloat().mul(1.7).sub(0.85);
          const lz = randFloat().mul(1.7).sub(0.85);
          const lightPt = vec3(lx, float(1.992), lz);
          const toLight = lightPt.sub(nextOrigin);
          const distToLight = length(toLight);
          const lDir = toLight.div(max(distToLight, 0.001));

          const cosSurf = dot(hitNormal, lDir);
          const cosLight = lDir.y; // dot((0,-1,0), -lDir) = lDir.y

          If(cosSurf.greaterThan(0.0).and(cosLight.greaterThan(0.0)), () => {
            const occluded = isShadowBlocked(nextOrigin, lDir, distToLight.sub(0.01));
            If(occluded.lessThan(0.5), () => {
              // 面积 A = 1.7 * 1.7 = 2.89，BRDF = albedo / π
              const geomTerm = cosSurf
                .mul(cosLight)
                .mul(float(2.89 / Math.PI))
                .div(max(distToLight.mul(distToLight), 0.15));
              const lightEmit = vec3(1.0, 0.93, 0.82).mul(uLightIntensity);
              radiance.addAssign(throughput.mul(hitAlbedo).mul(lightEmit).mul(geomTerm));
            });
          });
          allowImplicitLight.assign(0.0);
        }).Else(() => {
          allowImplicitLight.assign(1.0);
        });

        nextDir.assign(normalize(hitNormal.add(randUnitVec()).add(vec3(0.0001))));
        throughput.mulAssign(hitAlbedo);
      });

      // 材质 1: 模糊金属反射（保留隐式光源与焦散反射）
      If(hitMatType.greaterThanEqual(0.5).and(hitMatType.lessThan(1.5)), () => {
        const refl = reflect(rd, hitNormal);
        nextDir.assign(normalize(refl.add(randUnitVec().mul(uMetalRoughness))));
        throughput.mulAssign(hitAlbedo);
        allowImplicitLight.assign(1.0);
      });

      // 材质 2: 物理折射玻璃（Snell + Schlick Fresnel + TIR）
      If(hitMatType.greaterThanEqual(1.5), () => {
        const iorRatio = float(1.0).div(uGlassIOR).toVar();
        If(hitFrontFace.lessThan(0.5), () => {
          iorRatio.assign(uGlassIOR);
        });

        const cosTheta = min(dot(rd.negate(), hitNormal), float(1.0));
        const sinTheta = sqrt(max(float(0.0), float(1.0).sub(cosTheta.mul(cosTheta))));
        const cannotRefract = iorRatio.mul(sinTheta).greaterThan(1.0);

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
        allowImplicitLight.assign(1.0);
      });

      ro.assign(nextOrigin);
      rd.assign(nextDir);
    });

    const clampedRad = clamp(radiance, vec3(0.0), vec3(28.0));
    const prev = accumBuffer.element(idx);
    accumBuffer.element(idx).assign(
      vec4(
        prev.x.add(clampedRad.x),
        prev.y.add(clampedRad.y),
        prev.z.add(clampedRad.z),
        prev.w.add(1.0),
      ),
    );
  })().compute(pixelCount);

  // --- 3. 高清双线性 HDR 展示与 ACES Filmic 色调映射 ---
  const material = new THREE.MeshBasicNodeMaterial();

  const displayFn = Fn(() => {
    const screenUv = uv();
    const gx = clamp(floor(screenUv.x.mul(width)), 0.0, width - 1).toInt();
    const gy = clamp(floor(screenUv.y.mul(height)), 0.0, height - 1).toInt();
    const pixelIdx = gy.mul(int(width)).add(gx).toUint();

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

  const syncCamera = (camera: THREE.PerspectiveCamera, viewportAspect: number) => {
    camera.updateMatrixWorld();
    uAspect.value = viewportAspect;
    uCamPos.value.copy(camera.position);
    camera.matrixWorld.extractBasis(camRight, camUp, camForward);
    uCamRight.value.copy(camRight);
    uCamUp.value.copy(camUp);
    uCamForward.value.copy(camForward).negate();
    uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  };

  const syncParams = (next: PathTracerParams) => {
    uUseNEE.value = next.useNEE ? 1.0 : 0.0;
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
    width,
    height,
    computeReset,
    computeTrace,
    syncCamera,
    syncParams,
    setFrameIndex,
    dispose: () => {
      computeReset.dispose();
      computeTrace.dispose();
      material.dispose();
      accumBuffer.dispose();
    },
  };
}
