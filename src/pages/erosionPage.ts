import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import {
  defaults,
  GRID_SIZE,
  PRESET_CONFIGS,
  raycastHeightfield,
  SIM_DT,
  type ErosionPreset,
} from '../erosion/terrain';
import { createErosionSim, type BrushInput } from '../erosion/solver';

export default defineDemo({
  title: '水力侵蚀',
  subtitle: 'HYDRAULIC EROSION',
  settings: '地貌参数',
  requiresGPU: true,
  hint: '拖动环视 · 滚轮缩放 · Shift 拖动或切换笔刷在地形降雨/塑形',
  antialias: false,
  pixelRatio: 1.5,
  minAspect: 1.0,
  resetLabel: '重置视角与地形',
}, (ui, renderer) => {
  const params = defaults('alpine');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const sim = createErosionSim(gpu, GRID_SIZE, GRID_SIZE);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.25, 140);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.45;
  controls.minDistance = 8.5;
  controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI * 0.47;

  function pose(preset: ErosionPreset) {
    const cfg = PRESET_CONFIGS[preset];
    camera.position.set(cfg.eye[0], cfg.eye[1], cfg.eye[2]);
    controls.target.set(cfg.target[0], cfg.target[1], cfg.target[2]);
    controls.update();
    controls.saveState();
  }

  pose(params.preset);
  ui.orbit(controls, params);

  // Pre-allocated camera/ray math objects (zero per-frame allocations)
  const vp = new THREE.Matrix4();
  const invVp = new THREE.Matrix4();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const eyePos: [number, number, number] = [0, 0, 0];
  const rayOrigin: [number, number, number] = [0, 0, 0];
  const rayDir: [number, number, number] = [0, 0, 0];

  const brush: BrushInput = {
    u: 0.5,
    v: 0.5,
    radius: params.brushRadius,
    mode: 0,
    active: false,
    hover: false,
  };

  let clock = 0;
  let dryRemaining = 5.0;
  let burstTimer = 0;
  let lastCaptionSteps = -1;
  let pointerPainting = false;
  let downX = 0;
  let downY = 0;

  function isSimActive() {
    return (params.raining && params.rainRate > 0) || brush.active || burstTimer > 0 || dryRemaining > 0;
  }

  function updateMetric(force = false) {
    const steps = sim.totalSteps;
    if (!force && Math.abs(steps - lastCaptionSteps) < 24) return;
    lastCaptionSteps = steps;
    const ka = (steps * SIM_DT * 0.05).toFixed(1);
    const cfg = PRESET_CONFIGS[params.preset];
    const state = ui.paused ? '已暂停'
      : params.raining && params.rainRate > 0 ? `降雨 ${params.rainRate.toFixed(2)}×`
      : dryRemaining > 0 ? '径流消退中' : '流域稳定';
    ui.metric.textContent = `${sim.nx} × ${sim.ny}`;
    ui.caption.textContent = `${cfg.label} · 演化 ${ka} ka · ${state}`;
  }

  function rebuildTerrain() {
    sim.reset(params.preset, params);
    dryRemaining = 5.0;
    burstTimer = 0;
    updateMetric(true);
    ui.invalidate();
  }

  rebuildTerrain();

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      const next = params.preset;
      Object.assign(params, defaults(next));
      pose(next);
      rebuildTerrain();
    } else if (key === 'raining' || key === 'rainRate' || key === 'erosionStrength' || key === 'thermalRate') {
      if (params.raining && params.rainRate > 0) {
        dryRemaining = 5.0;
      } else {
        dryRemaining = Math.min(dryRemaining, 4.0);
      }
    } else if (key === 'brushRadius') {
      brush.radius = params.brushRadius;
    } else if (key === 'brushMode') {
      canvas.style.cursor = params.brushMode > 0 ? 'crosshair' : '';
      if (params.brushMode === 0) {
        brush.hover = false;
        brush.active = false;
      }
    }
    updateMetric(true);
  });

  fields.presets('preset', '初始地貌', [
    ['alpine', '冰川峰脊', 'mountain'],
    ['caldera', '火山破口', 'ring'],
    ['plateau', '黄土峡谷', 'aerial'],
  ]);
  fields.shortcut('raining', '持续降雨', 'drops');
  fields.shortcut('flowOverlay', '径流叠层', 'wave');

  fields.range('rainRate', '降雨强度', 0.0, 2.5, 0.05, '×');
  fields.range('erosionStrength', '侵蚀速率', 0.2, 2.5, 0.05, '×');
  fields.range('thermalRate', '热滑坡率', 0.0, 1.2, 0.05);
  fields.range('evaporation', '蒸发速率', 0.005, 0.10, 0.005);
  fields.range('substeps', '计算子步', 1, 8, 1);
  fields.select('viewMode', '观察模式', [
    [0, '地形地貌'],
    [1, '流域径流'],
    [2, '侵蚀沉积图'],
    [3, '坡度等高线'],
  ]);
  fields.select('brushMode', '交互模式', [
    [0, '环视 (Shift 降雨)'],
    [1, '降雨冲刷'],
    [2, '抬升山脊'],
    [3, '开凿河道'],
  ]);
  fields.range('brushRadius', '笔刷半径', 0.03, 0.16, 0.005);
  fields.toggle('autoRotate', '自动环视');
  ui.panel.button('重建地形', rebuildTerrain, 'reset');

  function pickTerrain(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);
    rayOrigin[0] = raycaster.ray.origin.x;
    rayOrigin[1] = raycaster.ray.origin.y;
    rayOrigin[2] = raycaster.ray.origin.z;
    rayDir[0] = raycaster.ray.direction.x;
    rayDir[1] = raycaster.ray.direction.y;
    rayDir[2] = raycaster.ray.direction.z;
    return raycastHeightfield(rayOrigin, rayDir, sim.cpuHeight, sim.nx, sim.ny);
  }

  const { signal } = ui;
  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    downX = e.clientX;
    downY = e.clientY;
    const effectiveMode = e.shiftKey ? (params.brushMode > 0 ? params.brushMode : 1) : params.brushMode;
    if (effectiveMode > 0) {
      const hit = pickTerrain(e);
      if (hit) {
        pointerPainting = true;
        controls.enabled = false;
        canvas.setPointerCapture(e.pointerId);
        brush.u = hit.u;
        brush.v = hit.v;
        brush.radius = params.brushRadius;
        brush.mode = effectiveMode;
        brush.active = true;
        brush.hover = true;
        dryRemaining = 5.0;
        ui.invalidate();
      }
    }
  }, { signal });

  canvas.addEventListener('pointermove', e => {
    if (!e.isPrimary) return;
    const effectiveMode = e.shiftKey ? (params.brushMode > 0 ? params.brushMode : 1) : params.brushMode;
    if (pointerPainting) {
      const hit = pickTerrain(e);
      if (hit) {
        brush.u = hit.u;
        brush.v = hit.v;
        brush.radius = params.brushRadius;
        brush.mode = effectiveMode > 0 ? effectiveMode : 1;
        brush.active = true;
        dryRemaining = 5.0;
      } else {
        brush.active = false;
      }
      ui.invalidate();
    } else if (effectiveMode > 0) {
      const hit = pickTerrain(e);
      brush.hover = Boolean(hit);
      if (hit) {
        brush.u = hit.u;
        brush.v = hit.v;
        brush.radius = params.brushRadius;
        brush.mode = effectiveMode;
      }
      ui.invalidate();
    } else if (brush.hover) {
      brush.hover = false;
      ui.invalidate();
    }
  }, { signal });

  const stopPaint = (e: PointerEvent) => {
    if (pointerPainting) {
      pointerPainting = false;
      brush.active = false;
      controls.enabled = true;
      ui.invalidate();
      return;
    }
    // In orbit mode, a crisp single click on the terrain triggers a localized rain cloudburst
    if (e.type === 'pointerup' && e.button === 0 && params.brushMode === 0) {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved < 5) {
        const hit = pickTerrain(e);
        if (hit) {
          brush.u = hit.u;
          brush.v = hit.v;
          brush.radius = params.brushRadius * 1.15;
          brush.mode = 1;
          brush.active = true;
          burstTimer = 0.22;
          dryRemaining = 5.0;
          ui.invalidate();
        }
      }
    }
  };
  canvas.addEventListener('pointerup', stopPaint, { signal });
  canvas.addEventListener('lostpointercapture', stopPaint, { signal });
  canvas.addEventListener('pointerleave', () => {
    if (!pointerPainting && brush.hover) {
      brush.hover = false;
      ui.invalidate();
    }
  }, { signal });

  return {
    animate: () => isSimActive() || params.autoRotate,
    defaults() {
      Object.assign(params, defaults(params.preset));
      brush.radius = params.brushRadius;
      canvas.style.cursor = params.brushMode > 0 ? 'crosshair' : '';
      dryRemaining = 5.0;
      updateMetric(true);
    },
    reset() {
      pose(params.preset);
      rebuildTerrain();
    },
    pause() {
      updateMetric(true);
    },
    render(dt, dirty) {
      if (dt > 0) {
        clock += dt;
        if (burstTimer > 0) {
          burstTimer = Math.max(0, burstTimer - dt);
          if (burstTimer === 0 && !pointerPainting) {
            brush.active = false;
          }
        }
        if (params.raining && params.rainRate > 0) {
          dryRemaining = 5.0;
        } else if (!brush.active && dryRemaining > 0) {
          const evapFactor = Math.max(0.4, params.evaporation / 0.02);
          dryRemaining = Math.max(0, dryRemaining - dt * evapFactor);
        }
      }

      const simRunning = dt > 0 && isSimActive();
      if (!simRunning && !dirty && !params.autoRotate) return false;

      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      invVp.copy(vp).invert();
      eyePos[0] = camera.position.x;
      eyePos[1] = camera.position.y;
      eyePos[2] = camera.position.z;

      sim.stepAndRender({
        vp: vp.elements,
        invVp: invVp.elements,
        eye: eyePos,
        params,
        brush,
        substeps: simRunning ? params.substeps : 0,
        time: clock,
      });
      updateMetric(dryRemaining === 0 && !params.raining);
      return true;
    },
    dispose() {
      sim.dispose();
      gpu.dispose();
    },
  };
});
