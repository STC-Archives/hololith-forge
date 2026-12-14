import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  float,
  fract,
  length,
  mix,
  mx_noise_float,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';

export interface HomeBackdropHandle {
  isWebGPU: boolean;
  dispose: () => void;
}

/**
 * 个性化主页的轻量化 WebGPU + TSL 动态地形等高线氛围背景：
 * 仅使用单个全屏 Plane + TSL 程序化等高线/流光着色器，极低开销且自带图形学质感。
 */
export async function mountHomeBackdrop(
  container: HTMLElement, onFrame: (now: number) => void,
): Promise<HomeBackdropHandle> {
  let disposed = false;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    renderer.dispose();
    return { isWebGPU: false, dispose: () => {} };
  }

  const isWebGPU = Boolean(
    (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend,
  );

  const uResolution = uniform(new THREE.Vector2(window.innerWidth, window.innerHeight));
  const uPointer = uniform(new THREE.Vector2(0.5, 0.5));

  const material = new THREE.MeshBasicNodeMaterial();

  const screenUv = uv();
  const aspect = uResolution.x.div(uResolution.y.max(1.0));
  const p = vec2(screenUv.x.sub(0.5).mul(aspect), screenUv.y.sub(0.5));
  const mouseOffset = uPointer.sub(0.5).mul(0.22);

  // 两层缓慢流动的 TSL 3D 噪声场，用于生成地形等高线与微光云雾
  const sampleA = vec3(p.mul(2.1).add(mouseOffset), time.mul(0.085));
  const sampleB = vec3(p.mul(4.2).sub(mouseOffset.mul(0.6)), time.mul(0.12).add(11.3));
  const field = mx_noise_float(sampleA).mul(0.7).add(mx_noise_float(sampleB).mul(0.3));

  // 等高线线条（类似数学标量场可视化）
  const contourWave = abs(fract(field.mul(6.5)).sub(0.5));
  const contourLine = smoothstep(0.042, 0.0, contourWave);

  // 柔和的鼠标聚光灯与角落暗角
  const distToMouse = length(screenUv.sub(uPointer));
  const mouseGlow = smoothstep(0.55, 0.0, distToMouse);
  const vignette = smoothstep(1.15, 0.15, length(p));

  // 细微极光配色（深曜石底 + 靛蓝 + 赛博青 + 轻微琥珀涟漪）
  const bgBase = color('#04060d');
  const nebulaDeep = color('#0c1732');
  const cyanAccent = color('#22d3ee');
  const amberAccent = color('#f59e0b');

  const waveMix = sin(field.mul(4.0).add(time.mul(0.35))).mul(0.5).add(0.5);
  const lineColor = mix(cyanAccent, amberAccent, waveMix.mul(0.28));

  const baseTone = mix(bgBase, nebulaDeep, clamp(field.mul(0.5).add(0.5), 0.0, 1.0).mul(0.75));
  const withContours = baseTone
    .add(lineColor.mul(contourLine.mul(float(0.14).add(mouseGlow.mul(0.24)))))
    .add(cyanAccent.mul(mouseGlow.mul(0.055)));

  material.colorNode = withContours.mul(float(0.55).add(vignette.mul(0.45)));

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(quadGeo, material);
  scene.add(quad);

  const targetPointer = new THREE.Vector2(0.5, 0.5);
  const smoothPointer = new THREE.Vector2(0.5, 0.5);

  const onPointerMove = (e: PointerEvent) => {
    targetPointer.set(
      e.clientX / Math.max(1, window.innerWidth),
      1 - e.clientY / Math.max(1, window.innerHeight),
    );
  };

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h);
    uResolution.value.set(w, h);
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('resize', onResize);

  renderer.setAnimationLoop(() => {
    if (disposed || document.hidden) return;
    smoothPointer.lerp(targetPointer, 0.06);
    uPointer.value.copy(smoothPointer);
    renderer.render(scene, camera);
    onFrame(performance.now());
  });

  return {
    isWebGPU,
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      quadGeo.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
