import * as THREE from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  clamp,
  color,
  dot,
  exp,
  float,
  fract,
  max,
  min,
  mix,
  normalize,
  pow,
  smoothstep,
  texture3D,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import {
  createCloudVolumeTexture,
  type CloudVolumeHandle,
} from './createCloudVolumeTexture';

export interface CloudsParams {
  sunElevation: number;
  sunAzimuth: number;
  coverage: number;
  density: number;
  detailErosion: number;
  windSpeed: number;
  silverLining: number;
  absorption: number;
  autoOrbit: boolean;
}

export const DEFAULT_CLOUDS_PARAMS: CloudsParams = {
  sunElevation: 12,
  sunAzimuth: 20,
  coverage: 0.56,
  density: 1.55,
  detailErosion: 0.36,
  windSpeed: 0.25,
  silverLining: 0.78,
  absorption: 1.45,
  autoOrbit: false,
};

export interface VolumetricCloudsHandle {
  material: THREE.MeshBasicNodeMaterial;
  volume: CloudVolumeHandle;
  syncParams: (params: CloudsParams) => void;
  syncCamera: (camera: THREE.PerspectiveCamera, width: number, height: number) => void;
  dispose: () => void;
}

/**
 * 基于 GPU 预烘焙 3D Worley 体积纹理的实时体积云与大气散射着色器（Nubis 风格）：
 *
 * - 硬件三线性 `texture3D` 采样替代每步高开销 3D 噪声 ALU，可在全 Retina 分辨率下以 56×5 步流畅运行；
 * - 两级采样（宏大云团骨架 + 高频花椰菜胞体雕蚀 Erosion），塑造锐利立体的积云轮廓与深邃云底阴影；
 * - Interleaved Gradient Noise (IGN) 像素步进抖动，消除条带的同时保持丝滑干净边缘；
 * - Rayleigh/Mie 物理天光 + 双瓣 Henyey-Greenstein 银边前向散射 + 波光海面反射。
 */
export function createVolumetricCloudsMaterial(
  params: CloudsParams, time: THREE.Node<'float'>,
): VolumetricCloudsHandle {
  const volume = createCloudVolumeTexture();

  const uResolution = uniform(new THREE.Vector2(window.innerWidth, window.innerHeight));
  const uCamPos = uniform(new THREE.Vector3(0, 0.35, 3.2));
  const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
  const uTanHalfFov = uniform(Math.tan(THREE.MathUtils.degToRad(56 * 0.5)));

  const uSunDir = uniform(new THREE.Vector3(0.35, 0.2, -0.9).normalize());
  const uSunHeight = uniform(Math.sin(THREE.MathUtils.degToRad(params.sunElevation)));
  const uCoverage = uniform(params.coverage);
  const uDensity = uniform(params.density);
  const uDetailErosion = uniform(params.detailErosion);
  const uWindSpeed = uniform(params.windSpeed);
  const uSilverLining = uniform(params.silverLining);
  const uAbsorption = uniform(params.absorption);

  const cloudBottom = float(2.8);
  const cloudTop = float(7.4);

  // Henyey-Greenstein 前向散射相函数
  const hgPhase = Fn(([cosTheta, g]: [THREE.Node<'float'>, THREE.Node<'float'>]) => {
    const g2 = g.mul(g);
    const denom = max(float(1.0).add(g2).sub(g.mul(2.0).mul(cosTheta)), 0.04);
    return float(1.0).sub(g2).div(float(12.566).mul(pow(denom, 1.5)));
  });

  // 硬件三线性 3D 体积纹理采样：宏大骨架 + 高频花椰菜边缘雕蚀（Nubis Erosion）
  const sampleCloudFull = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const h = clamp(p.y.sub(cloudBottom).div(cloudTop.sub(cloudBottom)), 0.0, 1.0);
    // 经典积云高度包络：底平顶圆
    const heightGrad = smoothstep(0.0, 0.14, h).mul(smoothstep(1.0, 0.32, h));

    const wind = vec3(time.mul(uWindSpeed).mul(0.024), float(0.0), time.mul(uWindSpeed).mul(-0.014));
    const baseUvw = p.mul(vec3(0.026, 0.048, 0.026)).add(wind);
    const baseTex = texture3D(volume.texture, baseUvw);

    // 宏大云团骨架（R 骨架 + G/B 翻涌瓣）
    const baseShape = baseTex.r.mul(0.62).add(baseTex.g.mul(0.26)).add(baseTex.b.mul(0.12));
    const macro = baseShape.mul(heightGrad);

    const covThreshold = float(1.0).sub(uCoverage).mul(0.52).add(0.16);
    const baseDensity = clamp(macro.sub(covThreshold).div(max(float(1.0).sub(covThreshold), 0.12)), 0.0, 1.0);

    const result = float(0.0).toVar();
    If(baseDensity.greaterThan(0.001), () => {
      // 仅在非空云体内采样高频细节纹理进行锐利边缘雕蚀（Skip Empty Space 优化）
      const detailUvw = p.mul(vec3(0.115, 0.145, 0.115)).add(wind.mul(2.4));
      const detailTex = texture3D(volume.texture, detailUvw);
      const detailFbm = detailTex.g.mul(0.58).add(detailTex.b.mul(0.28)).add(detailTex.a.mul(0.14));

      // 云底轻度柔化、云冠强雕蚀出花椰菜般的锐利轮廓
      const detailMod = mix(detailFbm, float(1.0).sub(detailFbm), smoothstep(0.0, 0.55, h));
      const eroded = clamp(
        baseDensity.sub(detailMod.mul(uDetailErosion)).div(max(float(1.0).sub(uDetailErosion), 0.2)),
        0.0,
        1.0,
      );
      result.assign(smoothstep(0.02, 0.62, eroded).mul(uDensity));
    });

    return result;
  });

  // 太阳阴影光路专用单次采样（超轻量 1 texture3D/步）
  const sampleCloudShadow = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const h = clamp(p.y.sub(cloudBottom).div(cloudTop.sub(cloudBottom)), 0.0, 1.0);
    const heightGrad = smoothstep(0.0, 0.14, h).mul(smoothstep(1.0, 0.32, h));
    const wind = vec3(time.mul(uWindSpeed).mul(0.024), float(0.0), time.mul(uWindSpeed).mul(-0.014));
    const baseUvw = p.mul(vec3(0.026, 0.048, 0.026)).add(wind);
    const baseTex = texture3D(volume.texture, baseUvw);
    const macro = baseTex.r.mul(0.66).add(baseTex.g.mul(0.34)).mul(heightGrad);
    const covThreshold = float(1.0).sub(uCoverage).mul(0.52).add(0.16);
    const baseDensity = clamp(macro.sub(covThreshold).div(max(float(1.0).sub(covThreshold), 0.12)), 0.0, 1.0);
    return baseDensity.mul(uDensity);
  });

  // 锐利通透的 Rayleigh + Mie 大气散射天穹
  const evalSkyColor = Fn(([rd]: [THREE.Node<'vec3'>]) => {
    const up = clamp(rd.y, 0.0, 1.0);
    const sunDot = max(dot(rd, uSunDir), 0.0);

    const dayFactor = smoothstep(-0.06, 0.42, uSunHeight);
    const sunsetFactor = smoothstep(0.48, 0.05, uSunHeight).mul(smoothstep(-0.14, 0.02, uSunHeight));

    const zenithDay = color('#052052');
    const zenithTwilight = color('#040718');
    const zenith = mix(zenithTwilight, zenithDay, dayFactor);

    const horizonDay = color('#38bdf8');
    const horizonSunset = color('#f97316');
    const horizonNight = color('#1e1b4b');
    const horizonBase = mix(horizonNight, horizonDay, dayFactor);
    const horizon = mix(horizonBase, horizonSunset, sunsetFactor.mul(0.95));

    // 清澈的天空色阶渐变，避免地平线过曝泛白
    const skyGrad = mix(horizon, zenith, pow(up, 0.42));

    // 紧致的 Mie 太阳辉光与清晰太阳盘面
    const mieGlow = pow(sunDot, 16.0).mul(0.34).add(pow(sunDot, 180.0).mul(0.9));
    const sunDisk = smoothstep(0.99935, 0.99982, sunDot).mul(5.5);
    const sunTint = mix(color('#ff6a26'), color('#fff7dc'), smoothstep(0.04, 0.35, uSunHeight));

    return skyGrad.add(sunTint.mul(mieGlow.add(sunDisk)));
  });

  const mainClouds = Fn(() => {
    const screenUv = uv().mul(2.0).sub(1.0);
    const aspect = uResolution.x.div(max(uResolution.y, 1.0));
    const px = screenUv.x.mul(aspect).mul(uTanHalfFov);
    const py = screenUv.y.mul(uTanHalfFov);

    const ro = uCamPos;
    const rd = normalize(uCamForward.add(uCamRight.mul(px)).add(uCamUp.mul(py)));

    const skyCol = evalSkyColor(rd);
    const finalCol = skyCol.toVar();

    const sunDot = dot(rd, uSunDir);
    const dayFactor = smoothstep(-0.06, 0.42, uSunHeight);
    const sunsetFactor = smoothstep(0.48, 0.05, uSunHeight).mul(smoothstep(-0.14, 0.02, uSunHeight));

    const sunLightColor = mix(
      mix(color('#818cf8'), color('#ff7e33'), sunsetFactor),
      color('#fff8e6'),
      dayFactor,
    );
    const ambientTop = mix(color('#1e293b'), color('#60a5fa'), dayFactor);
    const ambientBottom = mix(color('#080c1a'), color('#1b2a47'), dayFactor);

    If(rd.y.greaterThan(0.012), () => {
      const tStart = max(cloudBottom.sub(ro.y).div(rd.y), float(0.0));
      const tEnd = min(cloudTop.sub(ro.y).div(rd.y), float(96.0));

      If(tEnd.greaterThan(tStart), () => {
        const steps = 68;
        const stepSize = tEnd.sub(tStart).div(float(steps));

        // 标准 Jorge Jimenez Interleaved Gradient Noise (IGN) 高频蓝噪声抖动，无波纹条带
        const fragCoordX = uv().x.mul(uResolution.x);
        const fragCoordY = uv().y.mul(uResolution.y);
        const ign = fract(
          fract(fragCoordX.mul(0.06711056).add(fragCoordY.mul(0.00583715))).mul(52.9829189),
        );

        const t = tStart.add(stepSize.mul(ign)).toVar();
        const transmittance = float(1.0).toVar();
        const scatteredLight = vec3(0.0, 0.0, 0.0).toVar();

        // 双瓣 Henyey-Greenstein（锐利前向银边 + 柔和背向散射）
        const phaseFwd = hgPhase(sunDot, uSilverLining);
        const phaseBack = hgPhase(sunDot, float(-0.25));
        const phase = mix(phaseBack, phaseFwd, 0.78).mul(3.4).add(0.32);

        Loop(steps, () => {
          If(transmittance.lessThan(0.02), () => {
            Break();
          });

          const pos = ro.add(rd.mul(t));
          // 远端平滑淡出，彻底消除 tEnd 截断硬边
          const distFade = smoothstep(95.0, 62.0, t);
          const dens = sampleCloudFull(pos).mul(distFade);

          If(dens.greaterThan(0.004), () => {
            // 5 步非均匀步长太阳阴影步进（近密远疏，同时捕捉细节阴影与厚云自阴影）
            const lightDepth = float(0.0).toVar();
            const lStep = float(0.38).toVar();
            const lDist = float(0.22).toVar();
            Loop(5, () => {
              const lPos = pos.add(uSunDir.mul(lDist));
              lightDepth.addAssign(sampleCloudShadow(lPos).mul(lStep));
              lDist.addAssign(lStep);
              lStep.mulAssign(1.45);
            });

            // 双倍频 Beer-Lambert 多重散射 + 糖粉暗缝（Powder Effect）
            const beerDirect = exp(lightDepth.mul(uAbsorption).mul(1.25).negate());
            const beerMulti = exp(lightDepth.mul(uAbsorption).mul(-0.28)).mul(0.36);
            const powder = float(1.0).sub(exp(dens.mul(-2.8))).mul(0.72).add(0.28);

            const directLight = beerDirect.add(beerMulti).mul(powder).mul(phase);
            const heightFrac = clamp(pos.y.sub(cloudBottom).div(cloudTop.sub(cloudBottom)), 0.0, 1.0);
            const ambient = mix(ambientBottom, ambientTop, pow(heightFrac, 0.75)).mul(0.45);

            const stepColor = sunLightColor.mul(directLight.mul(1.65)).add(ambient);
            const stepExtinction = exp(dens.mul(stepSize).mul(uAbsorption).negate());
            const energy = float(1.0).sub(stepExtinction);

            scatteredLight.addAssign(stepColor.mul(energy).mul(transmittance));
            transmittance.mulAssign(stepExtinction);
          });

          t.addAssign(stepSize);
        });

        // 柔和的远距空气透视（仅在极远地平线融入霞光，中近景保持 100% 清晰锐利）
        const aerialFade = exp(tStart.mul(-0.016));
        const composed = skyCol.mul(transmittance).add(scatteredLight);
        finalCol.assign(mix(skyCol, composed, aerialFade));
      });
    }).Else(() => {
      // 地平线以下：高清晰波光海面（使用 3D 纹理的高频波纹法线）
      const seaT = max(float(-1.4).sub(ro.y).div(min(rd.y, float(-0.004))), 0.0);
      const seaPos = ro.add(rd.mul(seaT));
      const w1 = texture3D(
        volume.texture,
        vec3(seaPos.x.mul(0.06), time.mul(0.025), seaPos.z.mul(0.06)),
      );
      const w2 = texture3D(
        volume.texture,
        vec3(seaPos.x.mul(0.18).add(0.2), time.mul(-0.03), seaPos.z.mul(0.18)),
      );
      const nx = w1.g.sub(0.5).mul(0.12).add(w2.b.sub(0.5).mul(0.07));
      const nz = w1.b.sub(0.5).mul(0.12).add(w2.a.sub(0.5).mul(0.07));
      const seaNormal = normalize(vec3(nx, float(1.0), nz));

      const reflDir = normalize(rd.sub(seaNormal.mul(dot(rd, seaNormal).mul(2.0))));
      const reflSky = evalSkyColor(reflDir);
      const fresnel = pow(float(1.0).sub(clamp(dot(seaNormal, rd.negate()), 0.0, 1.0)), 4.5);
      const deepSea = mix(color('#030915'), color('#071d36'), dayFactor);

      // 海面太阳碎金高光带
      const sunGlint = pow(max(dot(reflDir, uSunDir), 0.0), 140.0).mul(3.2);
      const seaCol = mix(deepSea, reflSky, clamp(fresnel.mul(0.85).add(0.08), 0.0, 1.0)).add(
        sunLightColor.mul(sunGlint),
      );
      const horizonBlend = smoothstep(-0.08, 0.0, rd.y);
      finalCol.assign(mix(seaCol, evalSkyColor(vec3(rd.x, float(0.01), rd.z)), horizonBlend));
    });

    return finalCol;
  });

  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = mainClouds();

  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const camForward = new THREE.Vector3();

  const syncParams = (next: CloudsParams) => {
    const elevRad = THREE.MathUtils.degToRad(next.sunElevation);
    const azimRad = THREE.MathUtils.degToRad(next.sunAzimuth);
    const cosE = Math.cos(elevRad);
    uSunDir.value
      .set(Math.sin(azimRad) * cosE, Math.sin(elevRad), -Math.cos(azimRad) * cosE)
      .normalize();
    uSunHeight.value = Math.sin(elevRad);
    uCoverage.value = next.coverage;
    uDensity.value = next.density;
    uDetailErosion.value = next.detailErosion;
    uWindSpeed.value = next.windSpeed;
    uSilverLining.value = next.silverLining;
    uAbsorption.value = next.absorption;
  };
  syncParams(params);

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

  return {
    material,
    volume,
    syncParams,
    syncCamera,
    dispose: () => {
      material.dispose();
      volume.dispose();
    },
  };
}
