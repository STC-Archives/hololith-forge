import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import {
  createParticleSystem,
  type ParticleSystemHandle,
} from '../particles/createParticleSystem';
import {
  DEFAULT_PARTICLE_PARAMS,
  type ParticleParams,
} from '../particles/types';
import type { PageInstance } from '../router/createRouter';

export async function mountParticlesPage(root: HTMLElement): Promise<PageInstance> {
  root.innerHTML = `
    <div class="stage-canvas" id="particles-canvas-host"></div>
    <aside class="hud" aria-label="粒子状态面板">
      <div class="hud-header">
        <span class="badge" id="backend-badge">INIT</span>
        <h1>WebGPU · TSL Particle Lab</h1>
      </div>
      <div class="hud-metrics">
        <div><span class="label">Particles</span><strong id="metric-count">-</strong></div>
        <div><span class="label">FPS</span><strong id="metric-fps">-</strong></div>
        <div><span class="label">Frame</span><strong id="metric-ms">-</strong></div>
      </div>
      <p class="hud-hint">左键旋转 · 滚轮缩放 · 移动鼠标施加 3D 电磁/引力扰动</p>
    </aside>
  `;

  const container = root.querySelector<HTMLElement>('#particles-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#backend-badge');
  const countEl = root.querySelector<HTMLElement>('#metric-count');
  const fpsEl = root.querySelector<HTMLElement>('#metric-fps');
  const msEl = root.querySelector<HTMLElement>('#metric-ms');

  const params: ParticleParams = { ...DEFAULT_PARTICLE_PARAMS };
  let disposed = false;

  // --- 1. Scene & Camera ---
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#04060d');

  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    120,
  );
  camera.position.set(0, 2.8, 13.5);

  // --- 2. WebGPURenderer ---
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    renderer.dispose();
    return { dispose: () => {} };
  }

  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  if (badgeEl) {
    badgeEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL Fallback';
    badgeEl.classList.toggle('fallback', !isWebGPU);
  }

  // --- 3. OrbitControls ---
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 2.2;
  controls.maxDistance = 30;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.35;

  // --- 4. RenderPipeline + TSL Bloom ---
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(
    scenePassColor,
    params.bloomStrength,
    params.bloomRadius,
    params.bloomThreshold,
  );

  const updatePipelineOutput = () => {
    renderPipeline.outputNode = params.bloomEnabled
      ? scenePassColor.add(bloomPass)
      : scenePassColor;
    renderPipeline.needsUpdate = true;
  };
  updatePipelineOutput();

  // --- 5. 大规模 GPU 粒子系统 ---
  let particles: ParticleSystemHandle | null = null;

  const rebuildParticles = async () => {
    if (disposed) return;
    if (particles) {
      scene.remove(particles.sprite);
      particles.dispose();
      particles = null;
    }

    const next = createParticleSystem(params);
    scene.add(next.sprite);
    await renderer.computeAsync(next.computeInit);
    if (disposed) {
      scene.remove(next.sprite);
      next.dispose();
      return;
    }
    particles = next;

    if (countEl) {
      countEl.textContent = next.count.toLocaleString('en-US');
    }
  };

  await rebuildParticles();

  // --- 6. 3D 指针交互 ---
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const interactionPlane = new THREE.Plane();
  const planeNormal = new THREE.Vector3();
  const hitPoint = new THREE.Vector3();
  let pointerInside = false;

  const updatePointerWorld = (clientX: number, clientY: number) => {
    pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    camera.getWorldDirection(planeNormal);
    interactionPlane.setFromNormalAndCoplanarPoint(planeNormal, new THREE.Vector3(0, 0, 0));
    raycaster.setFromCamera(pointerNdc, camera);
    if (raycaster.ray.intersectPlane(interactionPlane, hitPoint)) {
      particles?.setPointer(hitPoint, pointerInside);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    pointerInside = true;
    updatePointerWorld(e.clientX, e.clientY);
  };
  const onPointerLeave = () => {
    pointerInside = false;
    particles?.setPointer(hitPoint, false);
  };

  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerleave', onPointerLeave);

  // --- 7. lil-gui 面板 ---
  const gui = new GUI({ title: 'TSL · WebGPU Controls', width: 290 });
  const syncAll = () => particles?.syncUniforms(params);

  const scaleFolder = gui.addFolder('规模与力场 (Scale & Field)');
  scaleFolder
    .add(params, 'count', {
      '50,000': 50_000,
      '200,000': 200_000,
      '300,000': 300_000,
      '500,000': 500_000,
      '1,000,000': 1_000_000,
    })
    .name('粒子数量')
    .onChange(() => {
      void rebuildParticles();
    });
  scaleFolder
    .add(params, 'fieldMode', {
      'Curl Flow (旋度流场)': 'curl',
      'Galaxy Vortex (螺旋星系)': 'galaxy',
      'Torus Attractor (环形磁流)': 'torus',
    })
    .name('力场模式')
    .onChange(syncAll);
  scaleFolder
    .add(
      {
        reset: () => {
          if (particles) {
            void renderer.computeAsync(particles.computeInit);
          }
        },
      },
      'reset',
    )
    .name('重置粒子分布 (GPU Init)');

  const physicsFolder = gui.addFolder('动力学参数 (Physics)');
  physicsFolder.add(params, 'fieldStrength', 0.2, 8.0, 0.05).name('力场强度').onChange(syncAll);
  physicsFolder.add(params, 'noiseScale', 0.08, 1.2, 0.01).name('噪声频率').onChange(syncAll);
  physicsFolder.add(params, 'flowSpeed', 0.0, 0.8, 0.01).name('场演进速度').onChange(syncAll);
  physicsFolder.add(params, 'centerGravity', 0.0, 3.0, 0.02).name('向心约束').onChange(syncAll);
  physicsFolder.add(params, 'damping', 0.88, 0.995, 0.001).name('速度阻尼').onChange(syncAll);
  physicsFolder.add(params, 'timeScale', 0.0, 2.5, 0.05).name('时间倍率').onChange(syncAll);

  const interactFolder = gui.addFolder('3D 指针交互 (Interaction)');
  interactFolder
    .add(params, 'pointerMode', {
      'Attract (吸引)': 'attract',
      'Repel (排斥)': 'repel',
      'Off (关闭)': 'off',
    })
    .name('鼠标作用')
    .onChange(syncAll);
  interactFolder.add(params, 'pointerRadius', 0.8, 6.0, 0.1).name('作用半径').onChange(syncAll);
  interactFolder.add(params, 'pointerStrength', 2.0, 40.0, 0.5).name('作用力度').onChange(syncAll);
  interactFolder.add(controls, 'autoRotate').name('相机自动旋转');

  const visualFolder = gui.addFolder('着色与后处理 (Shading & Bloom)');
  visualFolder.add(params, 'particleSize', 0.012, 0.12, 0.002).name('粒子尺寸').onChange(syncAll);
  visualFolder.addColor(params, 'colorSlow').name('低速颜色').onChange(syncAll);
  visualFolder.addColor(params, 'colorMid').name('中速颜色').onChange(syncAll);
  visualFolder.addColor(params, 'colorFast').name('高速颜色').onChange(syncAll);
  visualFolder
    .add(params, 'bloomEnabled')
    .name('启用 Bloom')
    .onChange(updatePipelineOutput);
  visualFolder
    .add(params, 'bloomStrength', 0.0, 1.6, 0.02)
    .name('Bloom 强度')
    .onChange((v: number) => {
      bloomPass.strength.value = v;
    });
  visualFolder
    .add(params, 'bloomRadius', 0.0, 1.0, 0.02)
    .name('Bloom 半径')
    .onChange((v: number) => {
      bloomPass.radius.value = v;
    });
  visualFolder.close();

  // --- 8. Resize ---
  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // --- 9. Render Loop ---
  let frames = 0;
  let lastMetricTime = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;
    controls.update();

    if (particles) {
      renderer.compute(particles.computeUpdate);
    }

    renderPipeline.render();

    frames++;
    const now = performance.now();
    const elapsed = now - lastMetricTime;
    if (elapsed >= 400) {
      const fps = (frames * 1000) / elapsed;
      const ms = elapsed / frames;
      if (fpsEl) fpsEl.textContent = fps.toFixed(0);
      if (msEl) msEl.textContent = `${ms.toFixed(1)} ms`;
      frames = 0;
      lastMetricTime = now;
    }
  });

  return {
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      gui.destroy();
      controls.dispose();
      renderPipeline.dispose();
      if (particles) {
        scene.remove(particles.sprite);
        particles.dispose();
        particles = null;
      }
      renderer.dispose();
    },
  };
}
