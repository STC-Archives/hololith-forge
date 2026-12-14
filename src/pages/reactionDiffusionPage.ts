import * as THREE from 'three/webgpu';
import {
  DEFAULT_REACTION_PARAMS,
  REACTION_PRESETS,
  type ReactionParams,
} from '../reaction/types';
import { createReactionDiffusion } from '../reaction/createReactionDiffusion';
import { defineDemo } from '../ui/demoPage';

export const mountReactionDiffusionPage = defineDemo({
  title: '反应扩散', subtitle: 'GRAY–SCOTT', settings: '反应调节', resetLabel: '重新播种',
  hint: '按住画布涂抹播种', antialias: false, requiresGPU: true,
}, (ui, renderer) => {
  const params: ReactionParams = { ...DEFAULT_REACTION_PARAMS };
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const rd = createReactionDiffusion(params);
  const geometry = new THREE.PlaneGeometry(2, 2);
  scene.add(new THREE.Mesh(geometry, rd.material));
  const pair = [rd.computeStepAtoB, rd.computeStepBtoA];
  const reseed = () => {
    renderer.compute(rd.computeInit);
    // Pre-warm in pairs so the display always reads from the same buffer.
    for (let i = 0; i < 40; i++) renderer.compute(pair);
  };

  const sync = (key?: keyof ReactionParams) => {
    if (key === 'preset') {
      const preset = REACTION_PRESETS[params.preset];
      params.feed = preset.feed;
      params.kill = preset.kill;
    }
    rd.syncParams(params);
    ui.metric.textContent = `${rd.gridSize} × ${rd.gridSize}`;
    ui.caption.textContent = `F ${params.feed.toFixed(4)} · k ${params.kill.toFixed(4)}`;
  };
  const fields = ui.panel.bind(params, sync);
  fields.presets('preset', '反应图案', [
    ['coral', '珊瑚'], ['labyrinth', '迷宫'], ['mitosis', '分裂'], ['fingerprint', '指纹'], ['chaos', '混沌'],
  ]);
  fields.range('feed', '补给率 F', 0.01, 0.09, 0.0001);
  fields.range('kill', '消亡率 k', 0.03, 0.075, 0.0001);
  fields.range('stepsPerFrame', '每帧步数', 2, 24, 2);
  fields.range('brushRadius', '画笔半径', 0.012, 0.09, 0.002);
  fields.range('reliefHeight', '浮雕强度', 1, 14, 0.1);
  fields.select('palette', '浮雕配色', [
    ['biocyber', '生物荧光'], ['mechanicus', '机械神教金'], ['abyss', '深海珊瑚'], ['porcelain', '青瓷雕版'],
  ]);
  ui.panel.button('重新播种', reseed, 'spark', ui.panel.quick);
  sync();
  reseed();

  const canvas = renderer.domElement;
  canvas.style.cursor = 'crosshair';
  let pointer: number | null = null;
  const paint = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    const u = (event.clientX - window.innerWidth * 0.5) / window.innerHeight + 0.5;
    const v = 1 - event.clientY / window.innerHeight;
    rd.setBrush(u - Math.floor(u), v, true);
    if (ui.paused) {
      // Apply the brush without advancing the surrounding pattern.
      renderer.compute(rd.computeBrush);
      ui.invalidate();
    }
  };
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    rd.setBrush(0.5, 0.5, false);
  };
  const { signal } = ui;
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointer !== null) return;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    paint(event);
  }, { signal });
  canvas.addEventListener('pointermove', paint, { signal });
  canvas.addEventListener('lostpointercapture', end, { signal });
  canvas.addEventListener('pointerup', end, { signal });
  canvas.addEventListener('pointercancel', end, { signal });

  return {
    reset: reseed,
    defaults() {
      Object.assign(params, DEFAULT_REACTION_PARAMS, { preset: params.preset });
      sync('preset');
    },
    resize(w, h) { rd.setAspect(w / h); },
    render(dt) {
      if (dt > 0) {
        for (let i = 0; i < params.stepsPerFrame / 2; i++) renderer.compute(pair);
      }
      renderer.render(scene, camera);
    },
    dispose() {
      geometry.dispose();
      rd.dispose();
    },
  };
});
