import * as THREE from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  abs,
  clamp,
  color,
  cos,
  dot,
  exp,
  float,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  pow,
  reflect,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import {
  rot2D,
  sdGyroid,
  sdRoundBox,
  sdSphere,
  sdTorus,
  smax,
  smin,
} from './sdfPrimitives';

export type RaymarchSceneMode = 'metaballs' | 'gyroid' | 'csg';

export const RAYMARCH_MODE_INDEX: Record<RaymarchSceneMode, number> = {
  metaballs: 0,
  gyroid: 1,
  csg: 2,
};

export interface RaymarchParams {
  sceneMode: RaymarchSceneMode;
  smoothK: number;
  animSpeed: number;
  shadowSoftness: number;
  aoStrength: number;
  glowIntensity: number;
  iridescence: number;
  autoRotate: boolean;
}

export const DEFAULT_RAYMARCH_PARAMS: RaymarchParams = {
  sceneMode: 'metaballs',
  smoothK: 0.58,
  animSpeed: 0.75,
  shadowSoftness: 10.0,
  aoStrength: 0.85,
  glowIntensity: 0.55,
  iridescence: 0.75,
  autoRotate: true,
};

export interface RaymarchMaterialHandle {
  material: THREE.MeshBasicNodeMaterial;
  syncParams: (params: RaymarchParams) => void;
  syncCamera: (camera: THREE.PerspectiveCamera, width: number, height: number) => void;
  dispose: () => void;
}

/**
 * 纯 TSL 编写的全屏 3D SDF 光线步进（Raymarching）着色器材质：
 * - 支持 3 种经典图形学隐式曲面场景（平滑融球 / Gyroid 极小曲面晶格 / CSG 布尔雕刻）
 * - 四面体 4 点 SDF 梯度法线估计
 * - 半影软阴影（Soft Shadow Raymarching）+ 5 采样 SDF 环境光遮蔽（AO）
 * - 薄膜干涉菲涅尔（Iridescent Fresnel）+ 高光反射 + 步进体积辉光
 */
export function createRaymarchMaterial(params: RaymarchParams, time: THREE.Node<'float'>): RaymarchMaterialHandle {
  const uResolution = uniform(new THREE.Vector2(window.innerWidth, window.innerHeight));
  const uCamPos = uniform(new THREE.Vector3(0, 1.8, 5.4));
  const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
  const uTanHalfFov = uniform(Math.tan(THREE.MathUtils.degToRad(45 * 0.5)));

  const uSceneMode = uniform(RAYMARCH_MODE_INDEX[params.sceneMode]);
  const uSmoothK = uniform(params.smoothK);
  const uAnimSpeed = uniform(params.animSpeed);
  const uShadowSoftness = uniform(params.shadowSoftness);
  const uAoStrength = uniform(params.aoStrength);
  const uGlowIntensity = uniform(params.glowIntensity);
  const uIridescence = uniform(params.iridescence);

  // 返回 vec2(signedDistance, materialId)，其中 0 = 地面，1 = 主雕像，2 = 发光核心
  const mapScene = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const t = time.mul(uAnimSpeed);
    const groundD = p.y.add(1.75);
    const resultD = groundD.toVar();
    const matId = float(0.0).toVar();

    const objD = float(100.0).toVar();
    const coreD = float(100.0).toVar();

    // 场景 0: Organic Metaball Fusion (液态融球 + 悬浮环)
    If(uSceneMode.lessThan(0.5), () => {
      const xzRot = rot2D(vec2(p.x, p.z), t.mul(0.55));
      const rp = vec3(xzRot.x, p.y, xzRot.y);
      const xyRot = rot2D(vec2(rp.x, rp.y), t.mul(0.35));
      const rp2 = vec3(xyRot.x, xyRot.y, rp.z);

      const torus = sdTorus(rp2, vec2(1.18, 0.34));
      const s1 = sdSphere(p.sub(vec3(sin(t.mul(1.1)).mul(1.15), cos(t.mul(0.9)).mul(0.65), cos(t.mul(1.3)).mul(0.85))), float(0.62));
      const s2 = sdSphere(p.sub(vec3(cos(t.mul(0.85)).mul(-1.05), sin(t.mul(1.25)).mul(0.75), sin(t.mul(0.7)).mul(1.0))), float(0.54));
      const s3 = sdSphere(p.sub(vec3(sin(t.mul(0.7).add(2.1)).mul(0.85), sin(t.mul(1.4)).mul(-0.7), cos(t.mul(1.05)).mul(-0.95))), float(0.48));

      const fused = smin(smin(torus, s1, uSmoothK), smin(s2, s3, uSmoothK), uSmoothK);
      objD.assign(fused);
      coreD.assign(sdSphere(p, float(0.36).add(sin(t.mul(2.5)).mul(0.04))));
    });

    // 场景 1: Gyroid Crystal Lattice (极小曲面晶格雕塑)
    If(uSceneMode.greaterThanEqual(0.5).and(uSceneMode.lessThan(1.5)), () => {
      const r1 = rot2D(vec2(p.x, p.z), t.mul(0.38));
      const p1 = vec3(r1.x, p.y, r1.y);
      const r2 = rot2D(vec2(p1.y, p1.z), t.mul(0.24));
      const rp = vec3(p1.x, r2.x, r2.y);

      const shell = abs(sdSphere(rp, float(1.45))).sub(0.36);
      const gyroid = sdGyroid(rp.add(vec3(0.0, t.mul(0.3), 0.0)), float(4.2), float(0.085));
      const carved = smax(shell, gyroid, float(0.06).add(uSmoothK.mul(0.08)));

      objD.assign(carved);
      coreD.assign(sdSphere(rp, float(0.55).add(sin(t.mul(2.2)).mul(0.05))));
    });

    // 场景 2: Boolean CSG Sculpture (平滑布尔雕刻魔盒 + 内部光核)
    If(uSceneMode.greaterThanEqual(1.5), () => {
      const r1 = rot2D(vec2(p.x, p.z), t.mul(0.42));
      const p1 = vec3(r1.x, p.y, r1.y);
      const r2 = rot2D(vec2(p1.x, p1.y), sin(t.mul(0.5)).mul(0.4));
      const rp = vec3(r2.x, r2.y, p1.z);

      const box = sdRoundBox(rp, vec3(1.12, 1.12, 1.12), float(0.18));
      const cutSphere = sdSphere(rp, float(1.42));
      const hollowFrame = smax(box, cutSphere.negate(), float(0.1).add(uSmoothK.mul(0.16)));

      const ring = sdTorus(vec3(rp.x, rp.z, rp.y), vec2(1.48, 0.14));
      objD.assign(smin(hollowFrame, ring, uSmoothK.mul(0.45)));
      coreD.assign(sdSphere(rp, float(0.52).add(cos(t.mul(2.4)).mul(0.05))));
    });

    If(objD.lessThan(resultD), () => {
      resultD.assign(objD);
      matId.assign(1.0);
    });

    If(coreD.lessThan(resultD), () => {
      resultD.assign(coreD);
      matId.assign(2.0);
    });

    return vec2(resultD, matId);
  });

  // 四面体 4 点 SDF 梯度法线估计
  const calcNormal = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const e = float(0.0015);
    const k1 = vec3(1.0, -1.0, -1.0);
    const k2 = vec3(-1.0, -1.0, 1.0);
    const k3 = vec3(-1.0, 1.0, -1.0);
    const k4 = vec3(1.0, 1.0, 1.0);

    const n = k1
      .mul(mapScene(p.add(k1.mul(e))).x)
      .add(k2.mul(mapScene(p.add(k2.mul(e))).x))
      .add(k3.mul(mapScene(p.add(k3.mul(e))).x))
      .add(k4.mul(mapScene(p.add(k4.mul(e))).x));
    return normalize(n);
  });

  // 半影软阴影光线步进
  const calcSoftShadow = Fn(([ro, rd, k]: [THREE.Node<'vec3'>, THREE.Node<'vec3'>, THREE.Node<'float'>]) => {
    const res = float(1.0).toVar();
    const t = float(0.06).toVar();

    Loop(28, () => {
      const h = mapScene(ro.add(rd.mul(t))).x;
      If(h.lessThan(0.001), () => {
        res.assign(0.0);
        Break();
      });
      res.assign(min(res, k.mul(h).div(t)));
      t.addAssign(clamp(h, 0.03, 0.35));
      If(t.greaterThan(12.0), () => {
        Break();
      });
    });

    return clamp(res, 0.0, 1.0);
  });

  // 5 采样 SDF 环境光遮蔽 (AO)
  const calcAO = Fn(([p, n]: [THREE.Node<'vec3'>, THREE.Node<'vec3'>]) => {
    const occ = float(0.0).toVar();
    const sca = float(1.0).toVar();
    Loop(5, ({ i }) => {
      const h = float(0.04).add(float(0.14).mul(i.toFloat()));
      const d = mapScene(p.add(n.mul(h))).x;
      occ.addAssign(h.sub(d).mul(sca));
      sca.mulAssign(0.72);
    });
    return clamp(float(1.0).sub(occ.mul(2.4).mul(uAoStrength)), 0.08, 1.0);
  });

  // 余弦薄膜干涉色带 (IQ Cosine Palette)
  const iridescencePalette = Fn(([x]: [THREE.Node<'float'>]) => {
    const a = vec3(0.5, 0.52, 0.6);
    const b = vec3(0.45, 0.42, 0.48);
    const c = vec3(1.0, 1.0, 1.0);
    const d = vec3(0.02, 0.28, 0.58);
    return a.add(b.mul(cos(vec3(6.28318).mul(c.mul(x).add(d)))));
  });

  // 主片元光线步进程序
  const mainRaymarch = Fn(() => {
    const screenUv = uv().mul(2.0).sub(1.0);
    const aspect = uResolution.x.div(max(uResolution.y, 1.0));
    const px = screenUv.x.mul(aspect).mul(uTanHalfFov);
    const py = screenUv.y.mul(uTanHalfFov);

    const ro = uCamPos;
    const rd = normalize(uCamForward.add(uCamRight.mul(px)).add(uCamUp.mul(py)));

    const totalT = float(0.0).toVar();
    const hitMat = float(-1.0).toVar();
    const glowAcc = float(0.0).toVar();

    // 96 步主光线步进 + 体积光晕累积
    Loop(96, () => {
      const p = ro.add(rd.mul(totalT));
      const res = mapScene(p);
      const d = res.x;

      // 靠近核心或主雕塑边缘时累积柔和体积光晕
      glowAcc.addAssign(exp(d.abs().mul(-5.5)).mul(0.018));

      If(d.lessThan(0.0012), () => {
        hitMat.assign(res.y);
        Break();
      });

      totalT.addAssign(d.mul(0.92));

      If(totalT.greaterThan(28.0), () => {
        Break();
      });
    });

    // 深空背景渐变
    const skyMix = clamp(rd.y.mul(0.5).add(0.5), 0.0, 1.0);
    const bgCol = mix(color('#040712'), color('#0f1d3a'), pow(skyMix, 1.5));
    const finalCol = bgCol.toVar();

    If(hitMat.greaterThanEqual(0.0), () => {
      const hitPos = ro.add(rd.mul(totalT));
      const n = calcNormal(hitPos);
      const viewDir = rd.negate();

      const keyDir = normalize(vec3(0.62, 0.78, 0.45));
      const rimDir = normalize(vec3(-0.7, 0.35, -0.6));

      const diff = max(dot(n, keyDir), 0.0);
      const rimDiff = max(dot(n, rimDir), 0.0);
      const shadow = calcSoftShadow(hitPos.add(n.mul(0.01)), keyDir, uShadowSoftness);
      const ao = calcAO(hitPos, n);

      const halfVec = normalize(keyDir.add(viewDir));
      const spec = pow(max(dot(n, halfVec), 0.0), 48.0);
      const ndotv = clamp(dot(n, viewDir), 0.0, 1.0);
      const fresnel = pow(float(1.0).sub(ndotv), 3.4);

      const surfCol = vec3(0.0).toVar();

      // 材质 0: 程序化暗色反射网格地面
      If(hitMat.lessThan(0.5), () => {
        const gridCoord = vec2(hitPos.x, hitPos.z).mul(1.25);
        const gFrac = fract(gridCoord.sub(0.5)).sub(0.5);
        const line = max(
          smoothstep(0.035, 0.0, gFrac.x.abs()),
          smoothstep(0.035, 0.0, gFrac.y.abs()),
        );
        const radial = smoothstep(14.0, 1.5, length(vec2(hitPos.x, hitPos.z)));
        const baseFloor = mix(color('#060a16'), color('#172544'), line.mul(0.65).mul(radial));
        const litFloor = baseFloor
          .mul(float(0.28).add(diff.mul(shadow).mul(0.85)))
          .mul(ao)
          .add(color('#38bdf8').mul(line.mul(radial).mul(0.18)))
          .add(vec3(0.25, 0.55, 0.85).mul(spec.mul(shadow).mul(0.25)));
        surfCol.assign(litFloor);
      });

      // 材质 1: 薄膜干涉金属雕塑
      If(hitMat.greaterThanEqual(0.5).and(hitMat.lessThan(1.5)), () => {
        const refl = reflect(rd, n);
        const envBounce = mix(color('#0b132b'), color('#38bdf8'), clamp(refl.y.mul(0.5).add(0.5), 0.0, 1.0));
        const irid = iridescencePalette(ndotv.mul(1.2).add(time.mul(0.08)));
        const albedo = mix(color('#334155'), irid, uIridescence);

        const keyLit = albedo.mul(diff.mul(shadow).mul(1.15).add(0.16)).mul(ao);
        const rimLit = color('#60a5fa').mul(rimDiff.mul(0.45)).mul(ao);
        const specLit = mix(vec3(1.0), irid, 0.35).mul(spec.mul(shadow).mul(1.35));
        const fresLit = mix(envBounce, color('#5eead4'), 0.45).mul(fresnel.mul(0.95));

        surfCol.assign(keyLit.add(rimLit).add(specLit).add(fresLit));
      });

      // 材质 2: 内部高能自发光核心
      If(hitMat.greaterThanEqual(1.5), () => {
        const hotCore = mix(color('#f59e0b'), color('#fef08a'), pow(ndotv, 1.4));
        surfCol.assign(hotCore.mul(float(1.65).add(fresnel.mul(0.9))));
      });

      // 距离指数雾
      const fog = float(1.0).sub(exp(totalT.mul(totalT).mul(-0.0045)));
      finalCol.assign(mix(surfCol, bgCol, clamp(fog, 0.0, 1.0)));
    });

    // 叠加步进体积光晕
    const glowTint = mix(color('#22d3ee'), color('#f59e0b'), uSceneMode.div(2.0).mul(0.5));
    return finalCol.add(glowTint.mul(glowAcc.mul(uGlowIntensity)));
  });

  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = mainRaymarch();

  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const camForward = new THREE.Vector3();

  const syncCamera = (camera: THREE.PerspectiveCamera, width: number, height: number) => {
    camera.updateMatrixWorld();
    uResolution.value.set(width, height);
    uCamPos.value.copy(camera.position);
    camera.matrixWorld.extractBasis(camRight, camUp, camForward);
    uCamRight.value.copy(camRight);
    uCamUp.value.copy(camUp);
    uCamForward.value.copy(camForward).negate();
    uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  };

  const syncParams = (next: RaymarchParams) => {
    uSceneMode.value = RAYMARCH_MODE_INDEX[next.sceneMode];
    uSmoothK.value = next.smoothK;
    uAnimSpeed.value = next.animSpeed;
    uShadowSoftness.value = next.shadowSoftness;
    uAoStrength.value = next.aoStrength;
    uGlowIntensity.value = next.glowIntensity;
    uIridescence.value = next.iridescence;
  };

  return {
    material,
    syncParams,
    syncCamera,
    dispose: () => {
      material.dispose();
    },
  };
}
