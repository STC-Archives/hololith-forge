import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  float,
  fract,
  length,
  max,
  mix,
  mx_noise_float,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';

export type FaceColorKey = 'U' | 'D' | 'R' | 'L' | 'F' | 'B';

export const FACE_COLORS: Record<FaceColorKey, string> = {
  U: '#f8fafc', // 顶面 白
  D: '#facc15', // 底面 黄
  F: '#22c55e', // 前面 绿
  B: '#3b82f6', // 背面 蓝
  R: '#ef4444', // 右面 红
  L: '#f97316', // 左面 橙
};

export interface RubikMaterials {
  coreMaterial: THREE.MeshPhysicalNodeMaterial;
  stickerMaterials: Record<FaceColorKey, THREE.MeshPhysicalNodeMaterial>;
  floorMaterial: THREE.MeshBasicNodeMaterial;
  solvedGlowUniform: { value: number };
  dispose: () => void;
}

/**
 * 构建基于 TSL 的魔方程序化 PBR 材质：
 * - 核心块：哑光碳纤维/ABS 微纹理（mx_noise_float 调制 roughnessNode）
 * - 贴片：高光泽清漆材质 + TSL 边缘倒角微暗 + 菲涅尔边缘高光 + 还原脉冲辉光
 * - 展台地面：TSL 程序化径向渐隐坐标网格
 */
export function createRubikMaterials(): RubikMaterials {
  const uSolvedGlow = uniform(0.0);

  // --- 1. 魔方黑芯材质 (TSL 微颗粒粗糙度) ---
  const coreMaterial = new THREE.MeshPhysicalNodeMaterial({
    color: new THREE.Color('#0f141e'),
    metalness: 0.14,
    clearcoat: 0.32,
    clearcoatRoughness: 0.28,
  });

  const microGrain = mx_noise_float(positionLocal.mul(26.0));
  coreMaterial.roughnessNode = clamp(float(0.32).add(microGrain.mul(0.08)), 0.22, 0.44);

  // --- 2. 六面彩色贴片材质 (TSL 物理清漆 + 倒角阴影 + 菲涅尔微光) ---
  const stickerMaterials = {} as Record<FaceColorKey, THREE.MeshPhysicalNodeMaterial>;

  (Object.keys(FACE_COLORS) as FaceColorKey[]).forEach((key) => {
    const baseHex = FACE_COLORS[key];
    const mat = new THREE.MeshPhysicalNodeMaterial({
      metalness: 0.04,
      roughness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });

    const baseColor = color(baseHex);
    const centered = uv().sub(0.5).mul(2.0);
    const edgeDist = max(abs(centered.x), abs(centered.y));
    // 贴片边缘微暗以增强圆角凹槽的立体层次
    const edgeShade = mix(float(1.0), float(0.76), smoothstep(0.72, 1.0, edgeDist));

    // 菲涅尔掠射微高光
    const ndotv = clamp(normalView.dot(positionViewDirection), 0.0, 1.0);
    const fresnel = pow(float(1.0).sub(ndotv), 3.2);

    mat.colorNode = baseColor.mul(edgeShade);
    mat.emissiveNode = baseColor
      .mul(uSolvedGlow.mul(0.45))
      .add(vec3(0.95, 0.98, 1.0).mul(fresnel.mul(0.08).add(uSolvedGlow.mul(0.18))));

    stickerMaterials[key] = mat;
  });

  // --- 3. 展台程序化网格地面 (TSL) ---
  const floorMaterial = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  });

  const floorUv = uv().sub(0.5).mul(2.0);
  const radialDist = length(floorUv);
  const radialFade = smoothstep(1.0, 0.12, radialDist);

  const gridCoord = floorUv.mul(14.0);
  const gridFract = abs(fract(gridCoord.sub(0.5)).sub(0.5));
  const lineX = smoothstep(0.045, 0.0, gridFract.x);
  const lineY = smoothstep(0.045, 0.0, gridFract.y);
  const gridLine = max(lineX, lineY);

  const glowRing = smoothstep(0.26, 0.22, abs(radialDist.sub(0.42))).mul(0.28);

  floorMaterial.colorNode = mix(
    color('#0d162a'),
    color('#38bdf8'),
    clamp(gridLine.mul(0.45).add(glowRing).add(uSolvedGlow.mul(0.35)), 0.0, 1.0),
  );
  floorMaterial.opacityNode = radialFade.mul(float(0.24).add(gridLine.mul(0.32)).add(glowRing));

  return {
    coreMaterial,
    stickerMaterials,
    floorMaterial,
    solvedGlowUniform: uSolvedGlow,
    dispose: () => {
      coreMaterial.dispose();
      Object.values(stickerMaterials).forEach((m) => m.dispose());
      floorMaterial.dispose();
    },
  };
}
