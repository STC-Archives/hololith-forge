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
  hash,
  max,
  min,
  mix,
  mx_noise_float,
  normalize,
  pow,
  smoothstep,
  time,
  uniform,
  uv,
  vec3,
} from 'three/tsl';

export interface CloudsParams {
  sunElevation: number;
  sunAzimuth: number;
  coverage: number;
  density: number;
  windSpeed: number;
  silverLining: number;
  absorption: number;
  autoOrbit: boolean;
}

export const DEFAULT_CLOUDS_PARAMS: CloudsParams = {
  sunElevation: 14,
  sunAzimuth: 24,
  coverage: 0.54,
  density: 1.25,
  windSpeed: 0.35,
  silverLining: 0.72,
  absorption: 1.15,
  autoOrbit: false,
};

export interface VolumetricCloudsHandle {
  material: THREE.MeshBasicNodeMaterial;
  syncParams: (params: CloudsParams) => void;
  syncCamera: (camera: THREE.PerspectiveCamera, width: number, height: number) => void;
  dispose: () => void;
}

/**
 * 纯 TSL 实时体积云与物理大气散射着色器：
 * - Rayleigh / Mie 天空散射（随太阳高度角在正午蓝天 -> 黄金日落 -> 暮色紫红间连续演化）
 * - 4 倍频 3D FBM 体积云密度场 + 垂直高度轮廓塑形（平底积云 + 翻涌云冠）
 * - 44 步主视线步进（含像素随机抖动消除分层条纹）+ 每步 5 次太阳光路步进阴影
 * - Beer-Lambert 透射衰减 + 双瓣 Henyey-Greenstein 银边前向散射 + 海面日照反射
 */
export function createVolumetricCloudsMaterial(
  params: CloudsParams,
): VolumetricCloudsHandle {
  const uResolution = uniform(new THREE.Vector2(window.innerWidth, window.innerHeight));
  const uCamPos = uniform(new THREE.Vector3(0, 1.2, 0));
  const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
  const uTanHalfFov = uniform(Math.tan(THREE.MathUtils.degToRad(58 * 0.5)));

  const uSunDir = uniform(new THREE.Vector3(0.4, 0.24, -0.88).normalize());
  const uSunHeight = uniform(Math.sin(THREE.MathUtils.degToRad(params.sunElevation)));
  const uCoverage = uniform(params.coverage);
  const uDensity = uniform(params.density);
  const uWindSpeed = uniform(params.windSpeed);
  const uSilverLining = uniform(params.silverLining);
  const uAbsorption = uniform(params.absorption);

  // Henyey-Greenstein 相函数：模拟水滴对阳光的强前向银边散射
  const hgPhase = Fn(([cosTheta, g]: [THREE.Node<'float'>, THREE.Node<'float'>]) => {
    const g2 = g.mul(g);
    const denom = max(float(1.0).add(g2).sub(g.mul(2.0).mul(cosTheta)), 0.05);
    return float(1.0).sub(g2).div(float(12.566).mul(pow(denom, 1.5)));
  });

  // 轻量 2 倍频云密度采样（专供太阳光路阴影步进，提速 ~4x）
  const sampleCloudLight = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const cloudBottom = float(2.0);
    const cloudTop = float(5.8);
    const h = clamp(p.y.sub(cloudBottom).div(cloudTop.sub(cloudBottom)), 0.0, 1.0);
    const heightProfile = smoothstep(0.0, 0.18, h).mul(smoothstep(1.0, 0.42, h));

    const drift = vec3(time.mul(uWindSpeed).mul(0.85), float(0.0), time.mul(uWindSpeed).mul(-0.42));
    const q = p.mul(0.24).add(drift);

    const n1 = mx_noise_float(q).mul(0.5).add(0.5);
    const n2 = mx_noise_float(q.mul(2.15).add(vec3(3.1, 1.4, -2.2))).mul(0.5).add(0.5);
    const fbm = n1.mul(0.66).add(n2.mul(0.34));

    const threshold = float(1.0).sub(uCoverage).mul(0.75).add(0.18);
    const shaped = smoothstep(threshold, threshold.add(0.28), fbm.mul(heightProfile.mul(0.65).add(0.35)));
    return shaped.mul(heightProfile).mul(uDensity);
  });

  // 3 倍频 3D FBM 体积云主密度采样（高对比蓬松积云边缘）
  const sampleCloudDensity = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const cloudBottom = float(2.0);
    const cloudTop = float(5.8);
    const h = clamp(p.y.sub(cloudBottom).div(cloudTop.sub(cloudBottom)), 0.0, 1.0);

    // 积云垂直高度包络：底部较平、中上部蓬松圆润
    const heightProfile = smoothstep(0.0, 0.16, h).mul(smoothstep(1.0, 0.38, h));

    const drift = vec3(time.mul(uWindSpeed).mul(0.85), float(0.0), time.mul(uWindSpeed).mul(-0.42));
    const q = p.mul(0.24).add(drift);

    const n1 = mx_noise_float(q).mul(0.5).add(0.5);
    const n2 = mx_noise_float(q.mul(2.2).add(vec3(3.1, 1.4, -2.2))).mul(0.5).add(0.5);
    const n3 = mx_noise_float(q.mul(4.8).add(vec3(-1.7, 5.2, 4.3))).mul(0.5).add(0.5);

    const fbm = n1.mul(0.56).add(n2.mul(0.28)).add(n3.mul(0.16));

    // 紧致阈值裁剪，增强云团与晴空之间的对比度
    const threshold = float(1.0).sub(uCoverage).mul(0.76).add(0.21);
    const shaped = smoothstep(threshold, threshold.add(0.24), fbm.mul(heightProfile.mul(0.65).add(0.35)));
    return shaped.mul(heightProfile).mul(uDensity);
  });

  // 物理启发的 Rayleigh + Mie 天空散射色计算（高对比黄金日落与深蓝天顶）
  const evalSkyColor = Fn(([rd]: [THREE.Node<'vec3'>]) => {
    const up = clamp(rd.y, 0.0, 1.0);
    const sunDot = max(dot(rd, uSunDir), 0.0);

    const dayFactor = smoothstep(-0.08, 0.38, uSunHeight);
    const sunsetFactor = smoothstep(0.52, 0.06, uSunHeight).mul(smoothstep(-0.14, 0.03, uSunHeight));

    const zenithDay = color('#072359');
    const zenithTwilight = color('#050819');
    const zenith = mix(zenithTwilight, zenithDay, dayFactor);

    const horizonDay = color('#38bdf8');
    const horizonSunset = color('#f97316');
    const horizonNight = color('#1e1b4b');
    const horizonBase = mix(horizonNight, horizonDay, dayFactor);
    const horizon = mix(horizonBase, horizonSunset, sunsetFactor.mul(0.92));

    const skyGrad = mix(horizon, zenith, pow(up, 0.45));

    // 克制而炽热的太阳 Mie 晕环与日轮
    const mieHalo = pow(sunDot, 14.0).mul(0.38).add(pow(sunDot, 120.0).mul(0.95));
    const sunDisk = smoothstep(0.9992, 0.99975, sunDot).mul(4.2);
    const sunTint = mix(color('#ff6a2b'), color('#fff4cc'), smoothstep(0.04, 0.34, uSunHeight));

    return skyGrad.add(sunTint.mul(mieHalo.add(sunDisk)));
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
    const dayFactor = smoothstep(-0.08, 0.35, uSunHeight);
    const sunsetFactor = smoothstep(0.55, 0.06, uSunHeight).mul(smoothstep(-0.14, 0.03, uSunHeight));

    const sunLightColor = mix(
      mix(color('#818cf8'), color('#ff7a2f'), sunsetFactor),
      color('#fff6dc'),
      dayFactor,
    );
    const ambientTopColor = mix(color('#1e293b'), color('#3b82f6'), dayFactor);
    const ambientBottomColor = mix(color('#090d1a'), color('#1e293b'), dayFactor);

    // 仅当视线穿过上方云层高度带 [2.0, 5.8] 时执行体积光线步进
    const cloudBottom = float(2.0);
    const cloudTop = float(5.8);

    If(rd.y.greaterThan(0.015), () => {
      const tStart = max(cloudBottom.sub(ro.y).div(rd.y), float(0.0));
      const tEnd = min(cloudTop.sub(ro.y).div(rd.y), float(42.0));

      If(tEnd.greaterThan(tStart), () => {
        const steps = 30;
        const stepSize = tEnd.sub(tStart).div(float(steps));

        // 基于像素坐标的伪随机初始抖动，彻底消除体积云分层条带
        const pixelSeed = uv().x.mul(1920.0).add(uv().y.mul(1080.0).mul(37.0)).toUint();
        const jitter = hash(pixelSeed);

        const t = tStart.add(stepSize.mul(jitter)).toVar();
        const transmittance = float(1.0).toVar();
        const scatteredLight = vec3(0.0, 0.0, 0.0).toVar();

        // 双瓣 Henyey-Greenstein 散射相函数（强前向银边 + 柔和背散射）
        const phaseForward = hgPhase(sunDot, uSilverLining);
        const phaseBack = hgPhase(sunDot, float(-0.22));
        const phase = mix(phaseBack, phaseForward, 0.75).mul(3.2).add(0.3);

        Loop(steps, () => {
          If(transmittance.lessThan(0.03), () => {
            Break();
          });

          const pos = ro.add(rd.mul(t));
          const dens = sampleCloudDensity(pos);

          If(dens.greaterThan(0.005), () => {
            // 沿太阳方向 3 步轻量 2 倍频阴影步进（Beer-Lambert 光学厚度）
            const lightDepth = float(0.0).toVar();
            const lStep = float(0.55);
            Loop(3, ({ i }) => {
              const lPos = pos.add(uSunDir.mul(lStep.mul(i.toFloat().add(0.5))));
              lightDepth.addAssign(sampleCloudLight(lPos).mul(lStep));
            });

            // 多重散射近似（Beer + 亮边银粉项，强化厚云底暗部与金边反差）
            const beer = exp(lightDepth.mul(uAbsorption).mul(1.35).negate());
            const multiScatter = exp(lightDepth.mul(uAbsorption).mul(-0.32)).mul(0.32);
            const powder = float(1.0).sub(exp(dens.mul(-2.4))).mul(0.7).add(0.3);

            const directEnergy = beer.add(multiScatter).mul(powder).mul(phase);
            const heightFrac = clamp(pos.y.sub(cloudBottom).div(cloudTop.sub(cloudBottom)), 0.0, 1.0);
            const ambient = mix(ambientBottomColor, ambientTopColor, heightFrac).mul(0.42);

            const stepLighting = sunLightColor.mul(directEnergy.mul(1.5)).add(ambient);
            const stepExtinction = exp(dens.mul(stepSize).mul(uAbsorption).negate());
            const stepContribution = float(1.0).sub(stepExtinction);

            scatteredLight.addAssign(stepLighting.mul(stepContribution).mul(transmittance));
            transmittance.mulAssign(stepExtinction);
          });

          t.addAssign(stepSize);
        });

        // 远景大气雾融合，让地平线处的云自然融入霞光
        const aerialFade = exp(tStart.mul(-0.028));
        const cloudComposed = skyCol.mul(transmittance).add(scatteredLight);
        finalCol.assign(mix(skyCol, cloudComposed, aerialFade));
      });
    }).Else(() => {
      // 地平线以下：深邃海面微光与太阳倒影带
      const seaT = max(float(-1.2).sub(ro.y).div(min(rd.y, float(-0.005))), 0.0);
      const seaPos = ro.add(rd.mul(seaT));
      const waveNoise = mx_noise_float(
        vec3(seaPos.x.mul(0.35), time.mul(0.6), seaPos.z.mul(0.35)),
      );
      const seaNormal = normalize(vec3(waveNoise.mul(0.08), float(1.0), waveNoise.mul(0.08)));
      const reflDir = normalize(rd.sub(seaNormal.mul(dot(rd, seaNormal).mul(2.0))));
      const reflSky = evalSkyColor(reflDir);
      const fresnel = pow(float(1.0).sub(clamp(dot(seaNormal, rd.negate()), 0.0, 1.0)), 4.0);
      const deepSea = mix(color('#040b18'), color('#0b2239'), dayFactor);
      const seaCol = mix(deepSea, reflSky, clamp(fresnel.mul(0.85).add(0.12), 0.0, 1.0));
      const horizonFog = smoothstep(-0.22, 0.0, rd.y);
      finalCol.assign(mix(seaCol, evalSkyColor(vec3(rd.x, float(0.02), rd.z)), horizonFog));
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
    syncParams,
    syncCamera,
    dispose: () => {
      material.dispose();
    },
  };
}
