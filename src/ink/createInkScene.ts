import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  cos,
  dot,
  exp,
  float,
  hash,
  instanceIndex,
  instancedArray,
  length,
  max,
  mix,
  mx_noise_float,
  mx_worley_noise_float_3d,
  normalLocal,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import {
  getRiverCenterX,
  getRiverHalfWidth,
  sampleMountainHeight,
} from './terrainMath';
import { INK_PALETTES, type InkParams } from './types';

export interface InkSceneHandle {
  group: THREE.Group;
  syncParams: (params: InkParams) => void;
  update: (elapsedSec: number, params: InkParams) => void;
  dispose: () => void;
}

/**
 * 构建写意中国古松几何（虬曲斜干 + 横枝 + 7 团错落有机云片松针团），
 * 告别呆板几何圆锥，呈现出黄山迎客松般的国画点苔剪影。
 */
function createPineGeometry(): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [];

  // 1. 虬曲双段斜干 + 横伸探枝
  const trunkLower = new THREE.CylinderGeometry(0.052, 0.085, 0.92, 6);
  trunkLower.rotateZ(-0.14);
  trunkLower.translate(0.05, 0.44, 0);
  pieces.push(trunkLower);

  const trunkUpper = new THREE.CylinderGeometry(0.032, 0.054, 0.86, 6);
  trunkUpper.rotateZ(0.2);
  trunkUpper.translate(0.06, 1.24, 0.02);
  pieces.push(trunkUpper);

  const branchRight = new THREE.CylinderGeometry(0.018, 0.034, 0.78, 5);
  branchRight.rotateZ(-1.18);
  branchRight.translate(0.38, 1.12, 0.05);
  pieces.push(branchRight);

  const branchLeft = new THREE.CylinderGeometry(0.018, 0.03, 0.65, 5);
  branchLeft.rotateZ(1.12);
  branchLeft.translate(-0.28, 1.42, -0.04);
  pieces.push(branchLeft);

  // 2. 7 团扁平不规则云朵松针团（带细微顶点有机噪点扰动，模拟国画“点叶”笔意）
  const foliageSpecs: Array<[number, number, number, number, number, number]> = [
    // [x, y, z, rx, ry, rz]
    [0.64, 1.26, 0.08, 0.62, 0.17, 0.48],
    [0.24, 1.36, -0.14, 0.52, 0.16, 0.44],
    [-0.52, 1.56, -0.05, 0.58, 0.17, 0.46],
    [-0.08, 1.72, 0.14, 0.64, 0.19, 0.5],
    [0.34, 1.78, -0.06, 0.48, 0.16, 0.42],
    [-0.24, 1.94, -0.1, 0.45, 0.16, 0.4],
    [0.08, 2.06, 0.04, 0.52, 0.18, 0.44],
  ];

  foliageSpecs.forEach(([cx, cy, cz, rx, ry, rz], idx) => {
    const pad = new THREE.IcosahedronGeometry(1.0, 1);
    const pos = pad.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      // 下底略平、顶面蓬松且边缘带有自然锯齿松针感
      const jitter = 0.84 + 0.3 * Math.sin(vx * 5.2 + idx * 1.7) * Math.cos(vz * 4.8 + idx);
      const flatBottom = vy < 0 ? vy * 0.45 : vy;
      pos.setXYZ(i, vx * rx * jitter + cx, flatBottom * ry * jitter + cy, vz * rz * jitter + cz);
    }
    pad.computeVertexNormals();
    pieces.push(pad);
  });

  const nonIndexed = pieces.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) totalVerts += g.attributes.position.count;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let cursor = 0;

  for (const g of nonIndexed) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      positions[cursor * 3] = pos.getX(i);
      positions[cursor * 3 + 1] = pos.getY(i);
      positions[cursor * 3 + 2] = pos.getZ(i);
      normals[cursor * 3] = norm.getX(i);
      normals[cursor * 3 + 1] = norm.getY(i);
      normals[cursor * 3 + 2] = norm.getZ(i);
      cursor++;
    }
    g.dispose();
  }
  pieces.forEach((p) => p.dispose());

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 构建一叶扁舟 + 乌篷 + 蓑笠渔翁 + 船头暖灯（纯程序化低模剪影，极具宋元山水意境）
 */
function createSampanBoat(
  inkMat: THREE.Material,
  lanternMat: THREE.Material,
): { group: THREE.Group; geometries: THREE.BufferGeometry[] } {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];

  // 1. 船体（两端上翘的细长弯月舟身）
  const hullGeo = new THREE.CylinderGeometry(0.18, 0.36, 3.2, 8, 6);
  hullGeo.rotateZ(Math.PI * 0.5);
  const hullPos = hullGeo.attributes.position;
  for (let i = 0; i < hullPos.count; i++) {
    const x = hullPos.getX(i);
    const y = hullPos.getY(i);
    const z = hullPos.getZ(i);
    const t = x / 1.6; // -1..1
    const taper = Math.max(0.08, 1 - t * t * 0.88);
    const sheer = t * t * 0.34; // 两端微微翘起
    hullPos.setXYZ(i, x, y * 0.52 * taper + sheer + 0.14, z * taper);
  }
  hullGeo.computeVertexNormals();
  geometries.push(hullGeo);
  group.add(new THREE.Mesh(hullGeo, inkMat));

  // 2. 乌篷船舱
  const canopyGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.05, 10, 1, false, 0, Math.PI);
  canopyGeo.rotateZ(Math.PI * 0.5);
  canopyGeo.rotateX(Math.PI * 0.5);
  canopyGeo.translate(-0.12, 0.24, 0);
  geometries.push(canopyGeo);
  group.add(new THREE.Mesh(canopyGeo, inkMat));

  // 3. 船尾蓑笠渔翁（身躯 + 斗笠 + 船桨）
  const bodyGeo = new THREE.ConeGeometry(0.18, 0.52, 7);
  bodyGeo.translate(-0.92, 0.44, 0);
  geometries.push(bodyGeo);
  group.add(new THREE.Mesh(bodyGeo, inkMat));

  const hatGeo = new THREE.ConeGeometry(0.28, 0.14, 10);
  hatGeo.translate(-0.92, 0.74, 0);
  geometries.push(hatGeo);
  group.add(new THREE.Mesh(hatGeo, inkMat));

  const oarGeo = new THREE.CylinderGeometry(0.016, 0.022, 1.65, 5);
  oarGeo.rotateZ(-0.55);
  oarGeo.rotateX(0.32);
  oarGeo.translate(-1.05, 0.32, 0.28);
  geometries.push(oarGeo);
  group.add(new THREE.Mesh(oarGeo, inkMat));

  // 4. 船头挑竿与暖光灯笼
  const poleGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.88, 5);
  poleGeo.rotateZ(-0.42);
  poleGeo.translate(1.22, 0.52, 0);
  geometries.push(poleGeo);
  group.add(new THREE.Mesh(poleGeo, inkMat));

  const lanternGeo = new THREE.SphereGeometry(0.11, 14, 12);
  lanternGeo.scale(0.85, 1.15, 0.85);
  lanternGeo.translate(1.42, 0.78, 0);
  geometries.push(lanternGeo);
  group.add(new THREE.Mesh(lanternGeo, lanternMat));

  return { group, geometries };
}

/**
 * 构建轻量双翼飞鸟几何（用于单 Draw Call 渲染山谷归雁群）
 */
function createBirdGeometry(): THREE.BufferGeometry {
  const verts = new Float32Array([
    // 左翼
    0, 0, 0.26, -0.75, 0.04, -0.14, 0, 0, -0.18,
    // 右翼
    0, 0, 0.26, 0, 0, -0.18, 0.75, 0.04, -0.14,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * 构建完整的 3D WebGPU + TSL 水墨山水画卷世界：
 * 1. 桂林/黄山喀斯特山脉网格 + TSL 皴法笔触（披麻皴）+ 墨分五色 + 轮廓焦墨勾勒 + 山腰留白雾
 * 2. 曲折烟波江面 + TSL 双层 Worley 焦散波纹 + 倒影晕染 + 船头灯影
 * 3. 一叶孤舟与蓑笠渔翁 + 船头暖灯（随水波微漾慢行）
 * 4. 90 棵实例化岸崖古松（单 Draw Call）
 * 5. 42 只 GPU 振翅归雁（单 Draw Call）
 * 6. 2,800 枚山谷飘渺游雾精灵（单 Draw Call）
 * 7. 朱砂落日 / 寒江冷月晕染天穹
 */
export function createInkScene(params: InkParams): InkSceneHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const pal = INK_PALETTES[params.theme];

  // --- 共享动态色盘与参数 Uniforms ---
  const uPaperSky = uniform(new THREE.Color(pal.paperSky));
  const uHorizonMist = uniform(new THREE.Color(pal.horizonMist));
  const uInkDark = uniform(new THREE.Color(pal.inkDark));
  const uInkMid = uniform(new THREE.Color(pal.inkMid));
  const uInkLight = uniform(new THREE.Color(pal.inkLight));
  const uAccentMineral = uniform(new THREE.Color(pal.accentMineral));
  const uWaterDeep = uniform(new THREE.Color(pal.waterDeep));
  const uWaterShallow = uniform(new THREE.Color(pal.waterShallow));
  const uCausticColor = uniform(new THREE.Color(pal.causticColor));
  const uSunColor = uniform(new THREE.Color(pal.sunColor));
  const uLanternColor = uniform(new THREE.Color(pal.lanternColor));
  const uMistColor = uniform(new THREE.Color(pal.mistColor));

  const uBrushStroke = uniform(params.brushStroke);
  const uMistDensity = uniform(params.mistDensity);
  const uCausticStrength = uniform(params.causticStrength);
  const uWindSpeed = uniform(params.windSpeed);
  const uBoatPos = uniform(new THREE.Vector3(-1.2, 0.0, 14.0));

  // --- 1. 宣纸水墨天空穹顶 + 朱砂落日 / 寒江明月 ---
  const skyGeo = new THREE.SphereGeometry(145, 36, 24);
  const skyMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
  });
  {
    const dir = normalize(positionLocal);
    const elev = clamp(dir.y, 0.0, 1.0);

    // 柔和宣纸天光渐变 + 极淡云气墨晕
    const skyWashNoise = mx_noise_float(vec3(dir.x.mul(3.2).add(time.mul(uWindSpeed).mul(0.03)), dir.y.mul(4.5), dir.z.mul(2.8)))
      .mul(0.5)
      .add(0.5);
    const skyBase = mix(uHorizonMist, uPaperSky, pow(elev, 0.65));
    const skyWithCloud = mix(skyBase, uMistColor, skyWashNoise.mul(0.18).mul(smoothstep(0.0, 0.35, elev)));

    // 悬于远山谷口留白黄金分割处的朱砂红日 / 清冷明月（带生宣晕染边缘）
    const sunDir = normalize(vec3(0.06, 0.165, -0.985));
    const sunDot = dot(dir, sunDir);
    const paperBleedNoise = mx_noise_float(dir.mul(48.0)).mul(0.00055);
    const sunCore = smoothstep(0.9974, 0.9983, sunDot.add(paperBleedNoise));
    const sunHalo = pow(max(sunDot, 0.0), 36.0).mul(0.32);

    const sunComposite = mix(skyWithCloud.add(uSunColor.mul(sunHalo)), uSunColor, sunCore.mul(0.9));
    skyMat.colorNode = sunComposite;
  }
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // --- 2. 桂林/黄山喀斯特水墨群山网格 + TSL 皴法与墨分五色 ---
  const terrainW = 136;
  const terrainD = 128;
  const segX = 200;
  const segZ = 180;
  const terrainGeo = new THREE.PlaneGeometry(terrainW, terrainD, segX, segZ);
  terrainGeo.rotateX(-Math.PI * 0.5);
  // 向远景平移，使 z 覆盖 [-86, +42]
  terrainGeo.translate(0, 0, -22);

  const tPos = terrainGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    tPos.setY(i, sampleMountainHeight(x, z));
  }
  terrainGeo.computeVertexNormals();

  const mountainMat = new THREE.MeshBasicNodeMaterial();
  {
    const wp = positionWorld;
    const wn = normalize(normalWorld);
    const camPos = uniform(new THREE.Vector3(0, 5.2, 34));
    // 使用相机空间视线方向计算山脊轮廓墨线
    const viewDir = normalize(camPos.sub(wp));
    // 兼容动态相机：利用内置 cameraPosition 更精准
    void viewDir;

    const sunDir = normalize(vec3(0.45, 0.55, -0.7));
    const ndotl = clamp(dot(wn, sunDir), 0.0, 1.0);
    const slope = float(1.0).sub(clamp(wn.y, 0.0, 1.0)); // 陡崖 = 1，平缓 = 0

    // 披麻皴 / 斧劈皴：沿垂直方向拉伸的各向异性笔触噪声 + 浓墨石纹裂隙
    const cunLarge = mx_noise_float(vec3(wp.x.mul(0.55), wp.y.mul(0.12), wp.z.mul(0.55)))
      .mul(0.5)
      .add(0.5);
    const cunFine = mx_noise_float(vec3(wp.x.mul(2.4), wp.y.mul(0.34), wp.z.mul(2.4)))
      .mul(0.5)
      .add(0.5);
    const dryBrush = smoothstep(0.22, 0.82, cunLarge.mul(0.52).add(cunFine.mul(0.48)));
    const creviceStroke = smoothstep(0.55, 0.18, cunFine).mul(slope).mul(uBrushStroke);

    // 墨分五色：增强山顶积墨、崖壁皴纹与受光面反差，避免中景山体灰平
    const shadeRaw = clamp(
      ndotl.mul(0.58).add(float(1.0).sub(slope).mul(0.26)).add(dryBrush.mul(uBrushStroke).mul(0.34)).sub(creviceStroke.mul(0.38)),
      0.0,
      1.0,
    );
    const inkBand = mix(shadeRaw, shadeRaw.mul(5.0).floor().div(5.0), 0.24);

    // 山顶染焦墨/青绿，山腰渐变为淡墨/赭石
    const heightNorm = clamp(wp.y.div(26.0), 0.0, 1.0);
    const darkToMid = mix(uInkDark, uInkMid, smoothstep(0.14, 0.56, inkBand));
    const midToLight = mix(darkToMid, uInkLight, smoothstep(0.5, 0.9, inkBand));
    const withMineral = mix(
      midToLight,
      uAccentMineral,
      smoothstep(0.06, 0.45, heightNorm).mul(smoothstep(0.88, 0.35, heightNorm)).mul(0.46),
    );

    // 峰顶积墨加重（国画“山顶浓墨点苔，山腰虚白入云”）
    const peakInk = mix(withMineral, uInkDark, smoothstep(0.42, 0.92, heightNorm).mul(slope.mul(0.65).add(0.2)));

    // 山脚留白云雾与三远法层次透视（保留中景浓重墨韵，仅在山腰与极远景化入云烟）
    const distZ = clamp(float(34.0).sub(wp.z).div(115.0), 0.0, 1.0);
    const mistNoise = mx_noise_float(
      vec3(wp.x.mul(0.065).add(time.mul(uWindSpeed).mul(0.08)), wp.y.mul(0.12), wp.z.mul(0.065)),
    )
      .mul(0.5)
      .add(0.5);

    // 山腰留白带（y 在 0.5 ~ 9.0 间浮云缠绕，让中远山峰浮现凌空感）
    const valleyFog = smoothstep(9.8, 0.8, wp.y)
      .mul(smoothstep(0.12, 0.58, distZ))
      .mul(float(0.52).add(mistNoise.mul(0.48)))
      .mul(uMistDensity);

    // 远山逐层淡入宣纸天色（推后起始距离，让中景峰峦层次分明）
    const aerialWash = smoothstep(0.24, 0.98, distZ).mul(0.74);
    const totalFog = clamp(max(valleyFog.mul(0.78), aerialWash), 0.0, 0.9);

    // 岸边水际线微湿浓墨
    const wetBank = smoothstep(1.3, 0.0, wp.y);
    const bankShaded = mix(peakInk, uInkDark, wetBank.mul(0.48));

    mountainMat.colorNode = mix(bankShaded, uHorizonMist, totalFog);
  }
  const terrainMesh = new THREE.Mesh(terrainGeo, mountainMat);
  group.add(terrainMesh);
  disposables.push(terrainGeo, mountainMat);

  // --- 3. 烟波江水 + 实时双层焦散波纹 + 岸边留白 + 船灯倒影 ---
  const waterGeo = new THREE.PlaneGeometry(132, 130, 1, 1);
  waterGeo.rotateX(-Math.PI * 0.5);
  waterGeo.translate(0, 0.02, -22);

  const waterMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });
  {
    const wp = positionWorld;
    const t = time.mul(uWindSpeed);

    // 实时双层 3D Worley 屏幕/世界空间水下焦散网纹
    const c1 = mx_worley_noise_float_3d(
      vec3(wp.x.mul(0.42).add(t.mul(0.28)), t.mul(0.22), wp.z.mul(0.42).sub(t.mul(0.18))),
      0.88,
      0,
    );
    const c2 = mx_worley_noise_float_3d(
      vec3(wp.x.mul(0.68).sub(t.mul(0.22)), t.mul(-0.19), wp.z.mul(0.68).add(t.mul(0.26))),
      0.85,
      0,
    );
    const causticNet = pow(clamp(c1.mul(c2).mul(1.75), 0.0, 1.0), 2.8);

    // 传统国画水平细密水波墨纹（网巾水 / 远水无波）
    const rippleNoise = mx_noise_float(vec3(wp.x.mul(0.18), t.mul(0.35), wp.z.mul(0.35)));
    const inkRipples = smoothstep(
      0.72,
      0.98,
      sin(wp.z.mul(2.8).add(rippleNoise.mul(5.5)).add(t.mul(1.8))).mul(0.5).add(0.5),
    );

    // 水面倒影模拟：靠近江岸处呈现深沉山影墨色，江心映出清亮宣纸天色
    const riverCenter = sin(wp.z.mul(0.048)).mul(7.5).add(cos(wp.z.mul(0.023).add(0.6)).mul(3.2));
    const bankDist = abs(wp.x.sub(riverCenter));
    const centerFactor = smoothstep(8.2, 1.2, bankDist);
    const mountainShadow = smoothstep(2.0, 9.5, bankDist);

    const baseWater = mix(uWaterDeep, uWaterShallow, centerFactor.mul(0.72));
    const withMountainRefl = mix(baseWater, uInkMid, mountainShadow.mul(0.48));

    // 叠加实时焦散光网与水墨波纹
    const distFade = smoothstep(82.0, 6.0, float(34.0).sub(wp.z));
    const withCaustics = withMountainRefl
      .add(uCausticColor.mul(causticNet.mul(uCausticStrength).mul(0.55).mul(distFade)))
      .add(uInkLight.mul(inkRipples.mul(0.09).mul(distFade)));

    // 孤舟水波涟漪与船头灯笼倒影微光
    const boatDiff = vec2(wp.x.sub(uBoatPos.x), wp.z.sub(uBoatPos.z));
    const boatDist = length(boatDiff);
    const boatRipple = sin(boatDist.mul(5.5).sub(time.mul(3.2)))
      .mul(0.5)
      .add(0.5)
      .mul(exp(boatDist.mul(-0.42)));
    const lanternPos = vec2(uBoatPos.x.add(0.95), uBoatPos.z);
    const lanternDist = length(vec2(wp.x.sub(lanternPos.x), wp.z.sub(lanternPos.y)));
    const lanternGlow = exp(lanternDist.mul(-0.45)).mul(0.62);

    const withBoatFX = withCaustics
      .add(uCausticColor.mul(boatRipple.mul(0.18)))
      .add(uLanternColor.mul(lanternGlow));

    // 远江渐隐于水天一色宣纸烟岚
    const horizonFade = smoothstep(10.0, 95.0, float(34.0).sub(wp.z));
    waterMat.colorNode = mix(withBoatFX, uHorizonMist, clamp(horizonFade.mul(0.92), 0.0, 0.95));
    waterMat.opacityNode = float(0.96);
  }
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  group.add(waterMesh);
  disposables.push(waterGeo, waterMat);

  // --- 4. 90 棵岸边与悬崖古松（单 Draw Call InstancedMesh） ---
  const pineGeo = createPineGeometry();
  const pineMat = new THREE.MeshBasicNodeMaterial();
  {
    const wp = positionWorld;
    const wn = normalize(normalWorld);
    const topLight = clamp(wn.y.mul(0.6).add(0.4), 0.0, 1.0);
    const pineInk = mix(uInkDark, uInkMid, topLight.mul(0.48));
    const distFog = clamp(smoothstep(12.0, 88.0, float(34.0).sub(wp.z)).mul(0.88), 0.0, 0.9);
    pineMat.colorNode = mix(pineInk, uHorizonMist, distFog);
  }

  const pineTransforms: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  // 确定性伪随机散布在视野可见的近中景河岸与山崖台地上
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let attempt = 0; attempt < 900 && pineTransforms.length < 96; attempt++) {
    const z = 24 - nextRand() * 68; // [-44, +24]
    const riverX = getRiverCenterX(z);
    const halfW = getRiverHalfWidth(z);
    const side = nextRand() > 0.5 ? 1 : -1;
    const x = riverX + side * (halfW + 1.2 + nextRand() * 20);
    const y = sampleMountainHeight(x, z);

    // 仅生于河岸上方与中低山崖（避免淹入水下或插到极高尖峰外）
    if (y > 0.8 && y < 14.5) {
      const s = 0.65 + nextRand() * 0.95;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set((nextRand() - 0.5) * 0.14, nextRand() * Math.PI * 2, (nextRand() - 0.5) * 0.14);
      dummy.scale.set(s, s * (0.85 + nextRand() * 0.35), s);
      dummy.updateMatrix();
      pineTransforms.push(dummy.matrix.clone());
    }
  }

  const pineInstanced = new THREE.InstancedMesh(pineGeo, pineMat, pineTransforms.length);
  pineTransforms.forEach((m, i) => pineInstanced.setMatrixAt(i, m));
  pineInstanced.instanceMatrix.needsUpdate = true;
  group.add(pineInstanced);
  disposables.push(pineGeo, pineMat);

  // --- 5. 一叶孤舟 + 蓑笠渔翁 + 船头暖光灯笼 ---
  const boatInkMat = new THREE.MeshBasicNodeMaterial();
  boatInkMat.colorNode = mix(uInkDark, uInkMid, clamp(normalLocal.y.mul(0.5).add(0.5), 0.0, 1.0).mul(0.28));

  const lanternMat = new THREE.MeshBasicNodeMaterial();
  lanternMat.colorNode = uLanternColor.mul(1.65);

  const sampan = createSampanBoat(boatInkMat, lanternMat);
  sampan.group.scale.setScalar(1.05);
  group.add(sampan.group);
  disposables.push(boatInkMat, lanternMat, ...sampan.geometries);

  // --- 6. 山谷飘渺游雾（2,400 枚柔光宣纸烟岚精灵，单 Draw Call） ---
  const mistCount = 2400;
  const mistPositions = instancedArray(mistCount, 'vec4'); // xyz + size
  const mistData = new Float32Array(mistCount * 4);
  for (let i = 0; i < mistCount; i++) {
    const z = 18 - nextRand() * 88; // [-70, +18]
    const x = (nextRand() - 0.5) * 96;
    const y = 1.2 + Math.pow(nextRand(), 1.35) * 11.5;
    const size = 4.2 + nextRand() * 7.8;
    mistData[i * 4] = x;
    mistData[i * 4 + 1] = y;
    mistData[i * 4 + 2] = z;
    mistData[i * 4 + 3] = size;
  }
  mistPositions.value.array.set(mistData);
  mistPositions.value.needsUpdate = true;

  const mistMat = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
  });
  {
    const mAttr = mistPositions.toAttribute();
    const driftX = sin(time.mul(uWindSpeed).mul(0.18).add(mAttr.z.mul(0.12))).mul(3.5);
    const driftY = cos(time.mul(uWindSpeed).mul(0.14).add(mAttr.x.mul(0.1))).mul(0.45);
    mistMat.positionNode = vec3(mAttr.x.add(driftX), mAttr.y.add(driftY), mAttr.z);
    mistMat.scaleNode = vec2(mAttr.w.mul(1.65), mAttr.w.mul(0.58));

    const cUv = uv().sub(0.5).mul(2.0);
    const r2 = cUv.dot(cUv);
    const softPuff = exp(r2.mul(-3.2)).mul(smoothstep(1.0, 0.15, r2));

    mistMat.colorNode = uMistColor;
    mistMat.opacityNode = softPuff.mul(0.058).mul(uMistDensity);
  }
  const mistSprite = new THREE.Sprite(mistMat);
  mistSprite.count = mistCount;
  mistSprite.frustumCulled = false;
  group.add(mistSprite);
  disposables.push(mistMat, mistPositions);

  // --- 7. GPU 振翅归雁群（42 只水墨飞鸟，单 Draw Call，TSL 实时航迹与翼扑） ---
  const birdCount = 42;
  const birdGeo = createBirdGeometry();
  const birdMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  {
    const idx = instanceIndex;
    const r1 = hash(idx.add(7));
    const r2 = hash(idx.add(29));
    const r3 = hash(idx.add(61));

    // 沿大椭圆航线缓慢滑翔于远中山谷上空
    const angle = time.mul(uWindSpeed.mul(0.16).add(0.06)).add(r1.mul(Math.PI * 2.0));
    const orbitR = float(16.0).add(r2.mul(18.0));
    const bx = cos(angle).mul(orbitR).add(r3.sub(0.5).mul(10.0));
    const by = float(12.5).add(r3.mul(7.5)).add(sin(angle.mul(2.0).add(r1.mul(6.28))).mul(1.2));
    const bz = sin(angle).mul(orbitR.mul(0.65)).sub(18.0);

    // 切向朝向 + 翼尖优雅扇动
    const flap = sin(time.mul(7.5).add(r1.mul(24.0))).mul(abs(positionLocal.x)).mul(0.52);
    const localB = vec3(positionLocal.x, positionLocal.y.add(flap), positionLocal.z).mul(
      float(0.45).add(r2.mul(0.35)),
    );

    const dirX = sin(angle).negate();
    const dirZ = cos(angle);
    const rotPos = vec3(
      localB.x.mul(dirZ).add(localB.z.mul(dirX)),
      localB.y,
      localB.z.mul(dirZ).sub(localB.x.mul(dirX)),
    );

    birdMat.positionNode = vec3(bx, by, bz).add(rotPos);
    birdMat.colorNode = mix(uInkDark, uInkMid, 0.35);
  }
  const birdsMesh = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birdsMesh.frustumCulled = false;
  group.add(birdsMesh);
  disposables.push(birdGeo, birdMat);

  // --- 同步与每帧动画 ---
  const syncParams = (next: InkParams) => {
    const p = INK_PALETTES[next.theme];
    uPaperSky.value.set(p.paperSky);
    uHorizonMist.value.set(p.horizonMist);
    uInkDark.value.set(p.inkDark);
    uInkMid.value.set(p.inkMid);
    uInkLight.value.set(p.inkLight);
    uAccentMineral.value.set(p.accentMineral);
    uWaterDeep.value.set(p.waterDeep);
    uWaterShallow.value.set(p.waterShallow);
    uCausticColor.value.set(p.causticColor);
    uSunColor.value.set(p.sunColor);
    uLanternColor.value.set(p.lanternColor);
    uMistColor.value.set(p.mistColor);

    uBrushStroke.value = next.brushStroke;
    uMistDensity.value = next.mistDensity;
    uCausticStrength.value = next.causticStrength;
    uWindSpeed.value = next.windSpeed;
  };

  let boatProgress = 0;

  const update = (elapsedSec: number, current: InkParams) => {
    if (current.boatDrift) {
      boatProgress += 0.008 * Math.max(0.25, current.windSpeed);
    }
    // 孤舟沿曲江中近景缓缓行进并随波轻晃
    const z = 16.5 - ((boatProgress * 2.4) % 24);
    const x = getRiverCenterX(z) - 1.35 + Math.sin(elapsedSec * 0.45) * 0.4;
    const zAhead = z - 0.8;
    const xAhead = getRiverCenterX(zAhead) - 1.35 + Math.sin(elapsedSec * 0.45) * 0.4;
    const heading = Math.atan2(xAhead - x, zAhead - z);

    sampan.group.position.set(x, 0.04 + Math.sin(elapsedSec * 1.9) * 0.045, z);
    // 船头默认沿 +X，需要旋转对齐航向
    sampan.group.rotation.set(
      Math.sin(elapsedSec * 1.4) * 0.028,
      heading - Math.PI * 0.5,
      Math.cos(elapsedSec * 1.7) * 0.032,
    );

    uBoatPos.value.copy(sampan.group.position);
  };

  // 初始化孤舟位置
  update(0, params);

  return {
    group,
    syncParams,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
