import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  cos,
  dot,
  float,
  floor,
  fract,
  max,
  mix,
  mod,
  mx_noise_float,
  mx_worley_noise_float_3d,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';

export type MaterialPresetId =
  | 'brushed-titanium'
  | 'iridescent-pearl'
  | 'jade-sss'
  | 'triplanar-magma'
  | 'carbon-weave'
  | 'hologram-crystal';

export interface MaterialPresetMeta {
  id: MaterialPresetId;
  name: string;
  shortLabel: string;
  english: string;
  summary: string;
  formula: string;
}

export const MATERIAL_PRESET_LIST: MaterialPresetMeta[] = [
  {
    id: 'brushed-titanium',
    name: '各向异性拉丝钛金属',
    shortLabel: '拉丝钛',
    english: 'Anisotropic Brushed Metal',
    summary: '40:1 拉伸高频噪声模拟金属拉丝微划痕 + 各向异性高光拉长',
    formula: 'metalness=0.95 · anisotropy=0.85 · stretched mx_noise_float',
  },
  {
    id: 'iridescent-pearl',
    name: '薄膜干涉液态极光',
    shortLabel: '液态极光',
    english: 'Thin-Film Iridescent Pearl',
    summary: '物理薄膜干涉层 + 视角余弦虹彩偏色 + 1.0 汽车级清漆',
    formula: 'iridescence=1.0 · clearcoat=1.0 · cosine Fresnel shift',
  },
  {
    id: 'jade-sss',
    name: '次表面翠玉 / 冰种玉石',
    shortLabel: '次表面玉',
    english: 'Subsurface Jade',
    summary: '3D 大理石纹内部脉络 + 逆光次表面透射近似 + 润泽包浆清漆',
    formula: '3D FBM veins · wrap-diffuse + backlit SSS glow',
  },
  {
    id: 'triplanar-magma',
    name: '无缝 3D 熔岩玄武岩',
    shortLabel: '3D 熔岩',
    english: '3D Worley Magma Crust',
    summary: '基于局部 3D 坐标的零接缝 Worley 蜂窝裂谷 + 动态脉动熔岩自发光',
    formula: 'mx_worley_noise_float_3d(posLocal) · emissive cracks',
  },
  {
    id: 'carbon-weave',
    name: '程序化 2×2 斜纹碳纤维',
    shortLabel: '斜纹碳纤',
    english: 'Procedural Carbon Fiber',
    summary: '纯数学 UV 棋盘经纬交织算法，正交纤维微高光 + 清漆罩面',
    formula: 'mod(floor(uv*N), 2) twill weave · clearcoat=1.0',
  },
  {
    id: 'hologram-crystal',
    name: '全息扫描棱镜晶体',
    shortLabel: '全息棱镜',
    english: 'Holographic Prism',
    summary: '高对比菲涅尔边缘霓虹 + 动态扫描线 + 晶体能量网格',
    formula: 'pow(1 - N·V, 3.2) Fresnel · animated scanlines',
  },
];

export interface MaterialLabUniforms {
  uScale: { value: number };
  uRoughnessBias: { value: number };
  uEmissiveGain: { value: number };
  uAnimSpeed: { value: number };
}

export interface MaterialStudioBundle {
  materials: Record<MaterialPresetId, THREE.MeshPhysicalNodeMaterial>;
  uniforms: MaterialLabUniforms;
  dispose: () => void;
}

/**
 * 构建 6 种纯 TSL 程序化 PBR 材质（零外部贴图），共享实时可调参数。
 */
export function createMaterialStudioBundle(time: THREE.Node<'float'>): MaterialStudioBundle {
  const uScale = uniform(1.0);
  const uRoughnessBias = uniform(0.0);
  const uEmissiveGain = uniform(1.0);
  const uAnimSpeed = uniform(1.0);

  const ndotv = clamp(dot(normalView, positionViewDirection), 0.0, 1.0);
  const fresnel = pow(float(1.0).sub(ndotv), 3.0);

  // --- 1. 各向异性拉丝钛金属 ---
  const brushedTitanium = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.94,
    anisotropy: 0.85,
    anisotropyRotation: 0.25,
    clearcoat: 0.22,
    clearcoatRoughness: 0.28,
  });
  {
    const p = positionLocal.mul(uScale);
    const brushUV = vec3(p.x.mul(3.5), p.y.mul(58.0), p.z.mul(3.5));
    const streaks = mx_noise_float(brushUV).mul(0.5).add(0.5);
    const fineGrain = mx_noise_float(p.mul(14.0)).mul(0.5).add(0.5);
    const tone = mix(color('#64748b'), color('#cbd5e1'), streaks.mul(0.75).add(fineGrain.mul(0.25)));
    brushedTitanium.colorNode = tone;
    brushedTitanium.roughnessNode = clamp(
      float(0.18).add(streaks.mul(0.24)).add(uRoughnessBias),
      0.06,
      0.85,
    );
  }

  // --- 2. 薄膜干涉液态极光 ---
  const iridescentPearl = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.35,
    iridescence: 1.0,
    iridescenceIOR: 1.48,
    iridescenceThicknessMinimum: 180,
    iridescenceThicknessMaximum: 560,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  {
    const t = time.mul(uAnimSpeed).mul(0.35);
    const ripple = mx_noise_float(positionLocal.mul(2.4).mul(uScale).add(vec3(0.0, t, 0.0)));
    const phase = ndotv.mul(1.3).add(ripple.mul(0.45)).add(t.mul(0.4));
    const iridColor = vec3(0.55, 0.52, 0.62).add(
      vec3(0.45, 0.42, 0.48).mul(cos(vec3(6.28318).mul(phase.add(vec3(0.0, 0.32, 0.62))))),
    );
    iridescentPearl.colorNode = iridColor;
    iridescentPearl.roughnessNode = clamp(float(0.11).add(ripple.abs().mul(0.08)).add(uRoughnessBias), 0.04, 0.65);
    iridescentPearl.emissiveNode = iridColor.mul(fresnel.mul(0.22).mul(uEmissiveGain));
  }

  // --- 3. 次表面翠玉 / 冰种玉石 ---
  const jadeSSS = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.02,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    sheen: 0.35,
    sheenColor: new THREE.Color('#6ee7b7'),
  });
  {
    const p = positionLocal.mul(2.8).mul(uScale);
    const n1 = mx_noise_float(p);
    const n2 = mx_noise_float(p.mul(2.4).add(vec3(n1.mul(1.8))));
    const vein = smoothstep(-0.15, 0.55, n2);
    const jadeBase = mix(color('#064e3b'), color('#10b981'), vein);
    const jadeMist = mix(jadeBase, color('#a7f3d0'), smoothstep(0.55, 0.95, n1.mul(0.5).add(0.5)).mul(0.55));

    // 逆光次表面透射柔和发光近似
    const sssHalo = pow(float(1.0).sub(ndotv), 2.0).mul(0.65).add(0.14);
    jadeSSS.colorNode = jadeMist;
    jadeSSS.roughnessNode = clamp(float(0.2).add(vein.mul(0.12)).add(uRoughnessBias), 0.06, 0.75);
    jadeSSS.emissiveNode = mix(color('#059669'), color('#6ee7b7'), vein).mul(sssHalo.mul(0.45).mul(uEmissiveGain));
  }

  // --- 4. 无缝 3D 熔岩玄武岩 (3D Worley + FBM) ---
  const triplanarMagma = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.08,
    clearcoat: 0.12,
  });
  {
    const t = time.mul(uAnimSpeed);
    const p = positionLocal.mul(2.6).mul(uScale);
    const warp = mx_noise_float(p.mul(1.6)).mul(0.35);
    const cells = mx_worley_noise_float_3d(p.add(vec3(warp)), 0.85, 0);
    const micro = mx_noise_float(p.mul(6.0)).mul(0.5).add(0.5);

    // 蜂窝边界裂隙形成滚烫熔岩通道
    const crackMask = smoothstep(0.52, 0.78, cells);
    const pulse = sin(t.mul(2.2).add(p.y.mul(2.5))).mul(0.22).add(0.88);
    const rockCol = mix(color('#0f172a'), color('#334155'), micro.mul(0.65));
    const lavaCol = mix(color('#ea580c'), color('#fde047'), smoothstep(0.62, 0.92, cells));

    triplanarMagma.colorNode = mix(rockCol, lavaCol, crackMask.mul(0.4));
    triplanarMagma.roughnessNode = clamp(
      mix(float(0.72).sub(micro.mul(0.2)), float(0.18), crackMask).add(uRoughnessBias),
      0.08,
      0.95,
    );
    triplanarMagma.emissiveNode = lavaCol.mul(crackMask.mul(2.2).mul(pulse).mul(uEmissiveGain));
  }

  // --- 5. 程序化 2×2 斜纹碳纤维 ---
  const carbonWeave = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    anisotropy: 0.65,
  });
  {
    const tileUv = uv().mul(vec2(38.0, 22.0)).mul(uScale);
    const cell = floor(tileUv);
    const f = fract(tileUv);
    // 2×2 斜纹交错逻辑：决定当前网格属于经线 (0) 还是纬线 (1)
    const diag = mod(cell.x.add(cell.y), 4.0);
    const isWarp = smoothstep(1.4, 1.6, diag);

    const fiberWarp = sin(f.y.mul(Math.PI)).mul(0.65).add(0.35);
    const fiberWeft = sin(f.x.mul(Math.PI)).mul(0.65).add(0.35);
    const strandProfile = mix(fiberWeft, fiberWarp, isWarp);

    const shade = mix(color('#090d16'), color('#273244'), strandProfile);
    const directionTint = mix(float(0.85), float(1.18), isWarp);

    carbonWeave.colorNode = shade.mul(directionTint);
    carbonWeave.roughnessNode = clamp(
      mix(float(0.42), float(0.2), strandProfile).add(uRoughnessBias),
      0.08,
      0.85,
    );
  }

  // --- 6. 全息扫描棱镜晶体 ---
  const hologramCrystal = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.9,
  });
  {
    const t = time.mul(uAnimSpeed);
    const p = positionLocal.mul(uScale);
    const scanWave = sin(p.y.mul(26.0).sub(t.mul(4.8))).mul(0.5).add(0.5);
    const scanLine = pow(scanWave, 5.0);
    const gridX = smoothstep(0.92, 1.0, abs(sin(p.x.mul(16.0))));
    const gridZ = smoothstep(0.92, 1.0, abs(sin(p.z.mul(16.0))));
    const lattice = max(gridX, gridZ);

    const holoBase = mix(color('#0c1e3e'), color('#06b6d4'), fresnel);
    const holoEdge = mix(color('#38bdf8'), color('#c084fc'), sin(p.y.mul(3.0).add(t)).mul(0.5).add(0.5));

    hologramCrystal.colorNode = holoBase;
    hologramCrystal.roughnessNode = clamp(float(0.08).add(uRoughnessBias), 0.03, 0.5);
    hologramCrystal.emissiveNode = holoEdge
      .mul(fresnel.mul(1.45).add(scanLine.mul(0.65)).add(lattice.mul(0.4)))
      .mul(uEmissiveGain);
  }

  const materials: Record<MaterialPresetId, THREE.MeshPhysicalNodeMaterial> = {
    'brushed-titanium': brushedTitanium,
    'iridescent-pearl': iridescentPearl,
    'jade-sss': jadeSSS,
    'triplanar-magma': triplanarMagma,
    'carbon-weave': carbonWeave,
    'hologram-crystal': hologramCrystal,
  };

  return {
    materials,
    uniforms: {
      uScale,
      uRoughnessBias,
      uEmissiveGain,
      uAnimSpeed,
    },
    dispose: () => {
      Object.values(materials).forEach((m) => m.dispose());
    },
  };
}
