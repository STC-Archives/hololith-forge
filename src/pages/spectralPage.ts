import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { getGPU } from '../gpu/device';
import { OPTICAL_MATERIALS, PHOTON_COUNT, type SpectralPreset } from '../spectral/optics';
import { createSpectralRenderer } from '../spectral/pipeline';

const presetValues: Record<SpectralPreset, {
  prismAngleDeg: number;
  beamAngleDeg: number;
  dispersionScale: number;
  intensity: number;
  exposure: number;
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
}> = {
  prism: {
    prismAngleDeg: 0, beamAngleDeg: -20, dispersionScale: 1.45, intensity: 1.35, exposure: 1.15,
    eye: [0.65, 3.65, 5.95], target: [0.75, 0.45, 0.0],
  },
  lens: {
    prismAngleDeg: 0, beamAngleDeg: -18, dispersionScale: 1.35, intensity: 1.45, exposure: 1.15,
    eye: [0.45, 3.15, 4.95], target: [0.55, 0.55, 0.0],
  },
  gem: {
    prismAngleDeg: 22, beamAngleDeg: 15, dispersionScale: 1.6, intensity: 1.55, exposure: 1.15,
    eye: [2.35, 3.35, 3.85], target: [0.0, 0.45, 0.0],
  },
};

function defaults(preset: SpectralPreset) {
  const p = presetValues[preset];
  return {
    preset,
    prismAngleDeg: p.prismAngleDeg,
    beamAngleDeg: p.beamAngleDeg,
    dispersionScale: p.dispersionScale,
    intensity: p.intensity,
    exposure: p.exposure,
    dispersion: true,
    beam: true,
  };
}

export default defineDemo({
  title: '光谱焦散',
  subtitle: 'SPECTRAL DISPERSION · CAUSTICS',
  settings: '光学参数',
  requiresGPU: true,
  hint: '拖动环视 · 滚轮缩放 · 关闭色散对比单色折射',
  antialias: false,
  pixelRatio: 1.5,
  minAspect: 1.0,
  resetLabel: '重置视角',
}, (ui, renderer) => {
  const params = defaults('prism');
  const canvas = renderer.domElement;
  const gpu = getGPU(renderer);
  const spectral = createSpectralRenderer(gpu);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 2.6;
  controls.maxDistance = 9.5;
  controls.maxPolarAngle = Math.PI * 0.47;

  function pose(preset: SpectralPreset) {
    const p = presetValues[preset];
    camera.position.set(p.eye[0], p.eye[1], p.eye[2]);
    controls.target.set(p.target[0], p.target[1], p.target[2]);
    controls.update();
    controls.saveState();
  }
  pose(params.preset);
  ui.orbit(controls);

  let needsResetAccum = true;
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();

  function status() {
    const photons = ((spectral.accumFrames || 1) * PHOTON_COUNT / 1000).toFixed(0);
    const state = spectral.converged ? '已收敛' : `累积 ${spectral.accumFrames}/128`;
    ui.metric.textContent = `${photons}K 光子`;
    ui.caption.textContent = `${OPTICAL_MATERIALS[params.preset].label} · ${params.dispersion ? 'Cauchy 色散开' : '单色折射'} · ${state}`;
  }

  const fields = ui.panel.bind(params, key => {
    if (key === 'preset') {
      const next = params.preset;
      Object.assign(params, defaults(next));
      pose(next);
      needsResetAccum = true;
    } else if (
      key === 'prismAngleDeg' || key === 'beamAngleDeg' ||
      key === 'dispersionScale' || key === 'intensity' || key === 'dispersion'
    ) {
      needsResetAccum = true;
    }
    status();
  });

  fields.presets('preset', '光学实验', [
    ['prism', '三棱镜色散', 'mountain'],
    ['lens', '水晶球焦散', 'clear'],
    ['gem', '锆钻星芒', 'spark'],
  ]);
  fields.shortcut('dispersion', '色散光谱', 'wave');
  fields.shortcut('beam', '体积光束', 'light');
  fields.range('prismAngleDeg', '光学体转角', -60, 60, 1, '°');
  fields.range('beamAngleDeg', '入射光角', -45, 45, 1, '°');
  fields.range('dispersionScale', '色散倍率', 0.2, 2.5, 0.05, '×');
  fields.range('intensity', '光源亮度', 0.5, 2.4, 0.05, '×');
  fields.range('exposure', '画面曝光', 0.6, 2.0, 0.05, '×');
  status();

  return {
    animate: () => !spectral.converged,
    resize() {
      spectral.resize(canvas.width, canvas.height);
    },
    defaults() {
      Object.assign(params, defaults(params.preset));
      needsResetAccum = true;
      status();
    },
    reset() {
      pose(params.preset);
      status();
    },
    render() {
      camera.updateMatrixWorld();
      fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      right.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
      up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
      const fovTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));

      const reset = needsResetAccum;
      needsResetAccum = false;
      spectral.render({
        eye: [camera.position.x, camera.position.y, camera.position.z],
        fwd: [fwd.x, fwd.y, fwd.z],
        right: [right.x, right.y, right.z],
        up: [up.x, up.y, up.z],
        fovTan,
        aspect: canvas.width / Math.max(1, canvas.height),
        preset: params.preset,
        dispersionScale: params.dispersion ? params.dispersionScale : 0,
        prismAngleDeg: params.prismAngleDeg,
        beamAngleDeg: params.beamAngleDeg,
        intensity: params.intensity,
        exposure: params.exposure,
        beam: params.beam,
        resetAccum: reset,
      }, canvas.width, canvas.height);
      if (reset || spectral.accumFrames === 1 || spectral.accumFrames % 8 === 0 || spectral.converged) {
        status();
      }
    },
    dispose() {
      spectral.dispose();
      gpu.dispose();
    },
  };
});
