import * as THREE from 'three/webgpu';
import {
  Fn,
  clamp,
  dot,
  float,
  length,
  max,
  mix,
  mx_noise_float,
  pass,
  pow,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { INK_PALETTES, type InkParams } from './types';

export interface InkPostProcessHandle {
  renderPipeline: THREE.RenderPipeline;
  syncParams: (params: InkParams) => void;
  setResolution: (width: number, height: number) => void;
  dispose: () => void;
}

/**
 * 纯 TSL 屏幕空间水墨后处理管线（WebGPU RenderPipeline）：
 *
 * 1. **毛笔抖动深度 + 亮度 Sobel 勾线**：同时对场景深度缓冲与亮度场做边缘检测，
 *    叠加轻微毛笔顿挫 UV 扰动与宣纸“飞白”干笔调制，呈现近浓远淡的手绘焦墨轮廓；
 * 2. **生宣水墨晕染（Pigment Bleed）**：对邻域色值做柔和方向性渗透混合，消除硬朗 CG 边缘；
 * 3. **生宣纸纤维肌理（Xuan Paper Fiber）**：多尺度纸浆颗粒 + 桑皮长纤维 + 古卷四角微暗角。
 */
export function createInkPostProcess(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  params: InkParams,
): InkPostProcessHandle {
  const pal = INK_PALETTES[params.theme];

  const uTexelSize = uniform(
    new THREE.Vector2(1 / Math.max(1, window.innerWidth), 1 / Math.max(1, window.innerHeight)),
  );
  const uInkOutline = uniform(params.inkOutline);
  const uInkBleed = uniform(params.inkBleed);
  const uPaperGrain = uniform(params.paperGrain);
  const uInkEdgeColor = uniform(new THREE.Color(pal.inkDark));
  const uPaperTint = uniform(new THREE.Color(pal.paperSky));
  const uIsDark = uniform(pal.isDarkTheme ? 1.0 : 0.0);

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const colorTex = scenePass.getTextureNode('output');
  const depthTex = scenePass.getTextureNode('depth');

  const inkFilter = Fn(() => {
    const uvCoord = screenUV;

    // 1. 轻微毛笔抖动（仅影响勾线与水墨晕染采样，保持主体清晰度）
    const wobbleX = mx_noise_float(vec3(uvCoord.mul(22.0), float(1.7)));
    const wobbleY = mx_noise_float(vec3(uvCoord.mul(22.0), float(8.3)));
    const brushOffset = vec2(wobbleX, wobbleY).mul(uTexelSize).mul(1.35);

    const sampleUV = clamp(uvCoord.add(brushOffset.mul(0.35)), vec2(0.001), vec2(0.999));
    const centerCol = colorTex.sample(sampleUV).rgb;

    // 2. 4 邻域水墨晕染（Pigment Wash Diffusion）
    const bleedStep = uTexelSize.mul(float(1.2).add(uInkBleed.mul(2.4)));
    const cL = colorTex.sample(clamp(sampleUV.sub(vec2(bleedStep.x, 0.0)), vec2(0.001), vec2(0.999))).rgb;
    const cR = colorTex.sample(clamp(sampleUV.add(vec2(bleedStep.x, 0.0)), vec2(0.001), vec2(0.999))).rgb;
    const cU = colorTex.sample(clamp(sampleUV.add(vec2(0.0, bleedStep.y)), vec2(0.001), vec2(0.999))).rgb;
    const cD = colorTex.sample(clamp(sampleUV.sub(vec2(0.0, bleedStep.y)), vec2(0.001), vec2(0.999))).rgb;

    const avgBleed = cL.add(cR).add(cU).add(cD).mul(0.25);
    // 暗部墨色向周围轻度渗透（模仿水墨在生宣上的“洇墨”效果）
    const washedCol = mix(centerCol, avgBleed, uInkBleed.mul(0.45));

    // 3. 深度 + 亮度联合 Sobel 焦墨勾线
    const edgeStep = uTexelSize.mul(1.45);
    const eUV = clamp(uvCoord.add(brushOffset.mul(0.55)), vec2(0.002), vec2(0.998));

    const dC = depthTex.sample(eUV).r;
    const dL = depthTex.sample(clamp(eUV.sub(vec2(edgeStep.x, 0.0)), vec2(0.001), vec2(0.999))).r;
    const dR = depthTex.sample(clamp(eUV.add(vec2(edgeStep.x, 0.0)), vec2(0.001), vec2(0.999))).r;
    const dU = depthTex.sample(clamp(eUV.add(vec2(0.0, edgeStep.y)), vec2(0.001), vec2(0.999))).r;
    const dD = depthTex.sample(clamp(eUV.sub(vec2(0.0, edgeStep.y)), vec2(0.001), vec2(0.999))).r;

    // 透视深度反向线性近似：近景山体深度梯度大，远景自然衰减（近浓远淡）
    const invDepthDiff = dL.sub(dR).abs().add(dU.sub(dD).abs()).mul(65.0);
    const depthEdge = smoothstep(0.035, 0.24, invDepthDiff);

    const lumaWeight = vec3(0.299, 0.587, 0.114);
    const lL = dot(cL, lumaWeight);
    const lR = dot(cR, lumaWeight);
    const lU = dot(cU, lumaWeight);
    const lD = dot(cD, lumaWeight);
    const lumaGrad = lL.sub(lR).abs().add(lU.sub(lD).abs());
    const lumaEdge = smoothstep(0.075, 0.28, lumaGrad);

    // 干笔飞白调制，避免线条像塑料卡通描边一样呆板
    const dryTooth = mx_noise_float(vec3(uvCoord.mul(vec2(130.0, 95.0)), float(4.2)))
      .mul(0.42)
      .add(0.68);
    // 跳过天空最远背景（dC ≈ 1.0）
    const notSky = smoothstep(0.9998, 0.997, dC);
    const edgeMask = clamp(max(depthEdge, lumaEdge.mul(0.75)).mul(dryTooth).mul(notSky).mul(uInkOutline), 0.0, 0.85);

    const outlined = mix(washedCol, uInkEdgeColor, edgeMask);

    // 4. 程序化生宣纸纤维肌理（细纸浆 + 横向桑皮长纤维 + 微妙古卷暗角）
    const pulpFine = mx_noise_float(vec3(uvCoord.mul(vec2(280.0, 190.0)), float(2.1)));
    const fiberHoriz = mx_noise_float(vec3(uvCoord.mul(vec2(26.0, 240.0)), float(5.4)));
    const fiberVert = mx_noise_float(vec3(uvCoord.mul(vec2(220.0, 28.0)), float(9.2)));
    const paperTexture = pulpFine.mul(0.5).add(fiberHoriz.mul(0.32)).add(fiberVert.mul(0.18));

    const paperFactor = float(1.0).add(paperTexture.mul(0.095).mul(uPaperGrain));
    const withPaper = outlined.mul(paperFactor);

    // 极克制的古画卷边微暗角（浅色宣纸压暖褐微暗，月夜压深蓝）
    const vigDist = length(uvCoord.sub(0.5).mul(vec2(1.15, 1.0)));
    const vig = smoothstep(0.45, 0.95, vigDist);
    const edgeTint = mix(uPaperTint.mul(0.82), uInkEdgeColor.mul(0.65), uIsDark);
    const finalRgb = mix(withPaper, edgeTint, pow(vig, 1.6).mul(0.28));

    return vec4(clamp(finalRgb, vec3(0.0), vec3(1.0)), float(1.0));
  });

  renderPipeline.outputNode = inkFilter();

  const syncParams = (next: InkParams) => {
    const p = INK_PALETTES[next.theme];
    uInkOutline.value = next.inkOutline;
    uInkBleed.value = next.inkBleed;
    uPaperGrain.value = next.paperGrain;
    uInkEdgeColor.value.set(p.inkDark);
    uPaperTint.value.set(p.paperSky);
    uIsDark.value = p.isDarkTheme ? 1.0 : 0.0;
  };

  const setResolution = (width: number, height: number) => {
    uTexelSize.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  };

  return {
    renderPipeline,
    syncParams,
    setResolution,
    dispose: () => {
      renderPipeline.dispose();
    },
  };
}
