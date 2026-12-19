import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CubeAudio } from '../audio/cubeAudio';
import {
  createRubikCube,
  type CubieEntity,
  type RubikCubeController,
} from '../rubik/createRubikCube';
import {
  DEFAULT_CUBE_ORDER,
  MAX_CUBE_ORDER,
  MIN_CUBE_ORDER,
  OUTER_FACES,
  createFaceMove,
  formatMove,
  recommendedScrambleLength,
  type Axis,
  type CubeMove,
  type MoveTurns,
  type OuterFaceName,
  type RubikStateSnapshot,
} from '../rubik/types';
import { defineDemo } from '../ui/demoPage';
import { icon } from '../ui/icons';

interface DragSession {
  pointerId: number;
  cubie: CubieEntity;
  worldNormal: THREE.Vector3;
  hitPoint: THREE.Vector3;
  startX: number;
  startY: number;
  committed: boolean;
}

function snapToCardinalNormal(v: THREE.Vector3): THREE.Vector3 {
  const ax = Math.abs(v.x);
  const ay = Math.abs(v.y);
  const az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return new THREE.Vector3(Math.sign(v.x) || 1, 0, 0);
  if (ay >= ax && ay >= az) return new THREE.Vector3(0, Math.sign(v.y) || 1, 0);
  return new THREE.Vector3(0, 0, Math.sign(v.z) || 1);
}

function projectToScreen(
  point: THREE.Vector3,
  camera: THREE.Camera,
  width: number,
  height: number,
): THREE.Vector2 {
  const ndc = point.clone().project(camera);
  return new THREE.Vector2((ndc.x * 0.5 + 0.5) * width, (-ndc.y * 0.5 + 0.5) * height);
}

/**
 * 任意 N×N×N 魔方 3D 面拖拽解析：
 * 根据点击法线 n 与屏幕拖拽投影出的 3D 切向方向 d，由右手法则 ω = n × d 直接得出
 * 旋转轴、旋转方向 (turns) 及被点击子块所在的精确切片索引 (0 .. N-1)。
 */
function resolveDragToMove(
  session: DragSession,
  endX: number,
  endY: number,
  camera: THREE.Camera,
  width: number,
  height: number,
): CubeMove | null {
  const drag2D = new THREE.Vector2(endX - session.startX, endY - session.startY);
  if (drag2D.length() < 14) return null;
  drag2D.normalize();

  const n = session.worldNormal;
  const tangents: THREE.Vector3[] = [];
  if (Math.abs(n.x) < 0.5) tangents.push(new THREE.Vector3(1, 0, 0));
  if (Math.abs(n.y) < 0.5) tangents.push(new THREE.Vector3(0, 1, 0));
  if (Math.abs(n.z) < 0.5) tangents.push(new THREE.Vector3(0, 0, 1));

  const origin2D = projectToScreen(session.hitPoint, camera, width, height);

  let bestTangent: THREE.Vector3 | null = null;
  let bestSign = 1;
  let bestScore = -1;

  for (const t of tangents) {
    const tip2D = projectToScreen(session.hitPoint.clone().add(t), camera, width, height);
    const screenDir = tip2D.sub(origin2D);
    if (screenDir.lengthSq() < 1e-4) continue;
    screenDir.normalize();
    const dot = drag2D.dot(screenDir);
    if (Math.abs(dot) > bestScore) {
      bestScore = Math.abs(dot);
      bestTangent = t;
      bestSign = dot >= 0 ? 1 : -1;
    }
  }

  if (!bestTangent || bestScore < 0.35) return null;

  const dragDir3D = bestTangent.clone().multiplyScalar(bestSign);
  const omega = new THREE.Vector3().crossVectors(n, dragDir3D);

  let axis: Axis;
  let turns: MoveTurns;
  let layer: number;

  if (Math.abs(omega.x) > 0.5) {
    axis = 'x';
    turns = omega.x > 0 ? 1 : -1;
    layer = session.cubie.gx;
  } else if (Math.abs(omega.y) > 0.5) {
    axis = 'y';
    turns = omega.y > 0 ? 1 : -1;
    layer = session.cubie.gy;
  } else {
    axis = 'z';
    turns = omega.z > 0 ? 1 : -1;
    layer = session.cubie.gz;
  }

  return { axis, layer, turns };
}

export const mountRubikPage = defineDemo({
  title: '高阶魔方', subtitle: 'RUBIK’S CUBE', settings: '魔方调节',
  hint: '拖动贴片转层 · 拖动空白环视', exposure: 1.15,
  minAspect: 0.87,
}, (ui, renderer) => {
  const audio = new CubeAudio();
  const params = { order: DEFAULT_CUBE_ORDER, speed: 300, sound: true };
  let manualDepth = 1;
  let cube: RubikCubeController;
  let dragSession: DragSession | null = null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#060913');

  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  camera.position.set(5.4, 4.4, 6.2);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRoom = new RoomEnvironment();
  const envRT = pmrem.fromScene(envRoom, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.85;
  envRoom.dispose();

  const keyLight = new THREE.DirectionalLight('#ffffff', 1.8);
  keyLight.position.set(6, 10, 8);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#60a5fa', 1.1);
  rimLight.position.set(-7, 4, -6);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight('#fbbf24', 0.45);
  fillLight.position.set(-4, -5, 5);
  scene.add(fillLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 4.6;
  controls.maxDistance = 14;
  controls.target.set(0, -0.1, 0);
  ui.orbit(controls);

  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.2, 0.4, 0.72);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  const floorGeo = new THREE.PlaneGeometry(14, 14);
  const floorMesh = new THREE.Mesh(floorGeo);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.y = -2.45;
  scene.add(floorMesh);

  const { panel } = ui;
  panel.dock.setAttribute('aria-label', '魔方操作');
  const scramble = panel.button('打乱', () => {
    ui.resume();
    audio.playUiTick();
    cube.scramble(recommendedScrambleLength(params.order));
  }, 'dice', panel.dock);
  const solve = panel.button('自动还原', () => {
    audio.playUiTick();
    if (cube.getSnapshot().mode === 'solving' && !ui.paused) {
      ui.pause();
      return;
    }
    ui.resume();
    cube.startAutoSolve(params.speed);
  }, 'play', panel.dock);
  const step = panel.button('单步还原', () => {
    ui.resume();
    cube.stepSolveOnce();
  }, 'step', panel.dock);
  const undo = panel.button('撤销', () => { ui.resume(); cube.undo(); }, 'undo', panel.dock);
  const fields = panel.bind(params, key => {
    if (key === 'order') {
      audio.playUiTick();
      rebuildCube();
    } else if (key === 'speed') cube.setSolveSpeed(params.speed);
    else audio.setMuted(!params.sound);
  });
  const orders = Array.from({ length: MAX_CUBE_ORDER - MIN_CUBE_ORDER + 1 }, (_, i) => MIN_CUBE_ORDER + i);
  fields.select('order', '魔方阶数', orders.map(n => [n, `${n} × ${n} × ${n}`]), ['降低阶数', '提高阶数']);
  fields.range('speed', '每步时长', 120, 680, 20, ' ms');
  fields.toggle('sound', '机械音效');
  fields.shortcut('sound', '音效', 'sound');

  const manual = document.createElement('div');
  manual.className = 'cube-manual';
  manual.innerHTML = `
    <div class="lab-row" id="layer-depth-wrap" hidden>转动层深<div id="layer-depth-pills"></div></div>
    <div class="cube-pad" role="group" aria-label="手动转面"></div>
    <p>U D L R F B 转面，按住 Shift 反转</p>
    <p>X 打乱 · N 单步 · Z 撤销 · M 音效</p>
    <h3>还原序列</h3><div class="solve-queue"></div>`;
  panel.body.append(manual);
  const depthWrap = manual.querySelector<HTMLElement>('#layer-depth-wrap')!;
  const depthPillsEl = manual.querySelector<HTMLElement>('#layer-depth-pills')!;
  const manualPad = manual.querySelector<HTMLElement>('.cube-pad')!;
  const queueEl = manual.querySelector<HTMLElement>('.solve-queue')!;
  panel.button('重置魔方', () => { audio.playUiTick(); cube.reset(); }, 'reset');

  function renderSnapshot(snap: RubikStateSnapshot, paused = ui.paused) {
    const busy = snap.mode === 'scrambling';
    const solving = snap.mode === 'solving';
    const turning = snap.turning && !busy && !solving;
    const status = paused && snap.turning ? '已暂停' : busy ? '打乱中' : solving ? '还原中'
      : turning ? '转动中' : snap.solved ? '已还原' : '待还原';
    ui.metric.textContent = `${snap.order} 阶 · ${status}`;
    if (snap.solved) ui.caption.textContent = `外壳 ${snap.cubieCount} 块`;
    else if (busy || turning) ui.caption.textContent = `当前 ${snap.lastMoveLabel}`;
    else ui.caption.textContent = `当前 ${snap.lastMoveLabel} · 剩余 ${snap.remainingSolveSteps} 步`;
    scramble.disabled = busy || turning;
    scramble.title = `随机打乱 ${recommendedScrambleLength(snap.order)} 步`;
    solve.disabled = busy || turning || snap.solved;
    solve.innerHTML = solving && !paused ? icon('pause') + '暂停还原'
      : icon('play') + (solving ? '继续还原' : '自动还原');
    solve.setAttribute('aria-pressed', String(solving));
    step.disabled = busy || turning || snap.solved;
    undo.disabled = snap.turning || snap.moveCount === 0;
    for (const btn of manualPad.querySelectorAll('button')) btn.disabled = busy;
    if (snap.solvePlan.length === 0) {
      queueEl.textContent = busy ? '正在打乱…' : snap.solved ? '已还原' : '正在转动…';
    } else {
      const start = Math.max(0, snap.currentStepIndex - 2);
      const visible = snap.solvePlan.slice(start, start + 14);
      const pills = visible
        .map((m, idx) => {
          const absIdx = start + idx;
          const cls =
            absIdx < snap.currentStepIndex
              ? 'move-chip done'
              : absIdx === snap.currentStepIndex && snap.mode === 'solving'
                ? 'move-chip active'
                : absIdx === snap.currentStepIndex
                  ? 'move-chip next'
                  : 'move-chip';
          return `<span class="${cls}">${formatMove(m, snap.order)}</span>`;
        })
        .join('');
      const moreCount = snap.solvePlan.length - (start + visible.length);
      const moreTag = moreCount > 0 ? `<span class="queue-more">+${moreCount}</span>` : '';
      queueEl.innerHTML = pills + moreTag;
    }
  }

  function turn(move: CubeMove) {
    if (cube.getSnapshot().mode === 'scrambling') return;
    ui.resume();
    cube.manualMove(move);
  }
  function renderManualControls() {
    const maxDepth = Math.floor(params.order / 2);
    depthWrap.hidden = maxDepth < 2;
    depthPillsEl.replaceChildren();
    for (let d = 1; d <= maxDepth; d++) {
      const pill = panel.button(d === 1 ? '外层' : `${d} 层`, () => {
        manualDepth = d;
        audio.playUiTick();
        renderManualControls();
        depthPillsEl.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      }, undefined, depthPillsEl);
      pill.setAttribute('aria-pressed', String(d === manualDepth));
    }
    manualPad.replaceChildren();
    const busy = cube.getSnapshot().mode === 'scrambling';
    const prefix = manualDepth > 1 ? String(manualDepth) : '';
    for (const clockwise of [true, false]) {
      for (const face of OUTER_FACES) {
        const label = prefix + face + (clockwise ? '' : '′');
        const btn = panel.button(label, () => {
          turn(createFaceMove(face, clockwise, params.order, manualDepth));
        }, undefined, manualPad);
        btn.disabled = busy;
        btn.title = label + (clockwise ? ' 顺时针 90°' : ' 逆时针 90°');
      }
    }
  }

  function rebuildCube() {
    dragSession = null;
    controls.enabled = true;
    if (cube) {
      scene.remove(cube.root);
      cube.dispose();
    }
    manualDepth = 1;
    cube = createRubikCube(params.order, {
      onTurnStart: (_move, source, stepIndex, totalSteps) => {
        if (source === 'scramble') {
          audio.playScrambleTick();
        } else if (source === 'auto') {
          audio.playAutoStep(stepIndex, totalSteps);
        } else {
          audio.playTurn(1.0);
        }
      },
      onSolved: () => {
        audio.playSolvedChime();
      },
      onStateChange: renderSnapshot,
    });

    cube.setSolveSpeed(params.speed);
    scene.add(cube.root);
    floorMesh.material = cube.materials.floorMaterial;

    renderManualControls();
    renderSnapshot(cube.getSnapshot());
  }
  rebuildCube();

  // Pick the slice before OrbitControls starts a camera drag.
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const setPointerFromEvent = (e: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    setPointerFromEvent(e);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(cube.interactiveMeshes, false);

    if (hits.length === 0) return;

    const hit = hits[0];
    const cubie = cube.lookupCubieByMesh(hit.object);
    if (!cubie || !hit.face) return;

    const normalMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
    const worldNormal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();

    controls.enabled = false;
    renderer.domElement.setPointerCapture(e.pointerId);

    dragSession = {
      pointerId: e.pointerId,
      cubie,
      worldNormal: snapToCardinalNormal(worldNormal),
      hitPoint: hit.point.clone(),
      startX: e.clientX,
      startY: e.clientY,
      committed: false,
    };
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragSession || dragSession.pointerId !== e.pointerId) {
      setPointerFromEvent(e);
      raycaster.setFromCamera(pointerNdc, camera);
      const hovering = raycaster.intersectObjects(cube.interactiveMeshes, false).length > 0;
      renderer.domElement.style.cursor = hovering ? 'grab' : 'default';
      return;
    }

    if (dragSession.committed) return;

    const move = resolveDragToMove(
      dragSession,
      e.clientX,
      e.clientY,
      camera,
      window.innerWidth,
      window.innerHeight,
    );

    if (move) {
      dragSession.committed = true;
      turn(move);
    }
  };

  const endDrag = (e: PointerEvent) => {
    if (!dragSession || dragSession.pointerId !== e.pointerId) return;
    if (renderer.domElement.hasPointerCapture(e.pointerId)) {
      renderer.domElement.releasePointerCapture(e.pointerId);
    }
    dragSession = null;
    controls.enabled = true;
  };

  const { signal } = ui;
  renderer.domElement.addEventListener('pointerdown', onPointerDown, { capture: true, signal });
  renderer.domElement.addEventListener('pointermove', onPointerMove, { signal });
  renderer.domElement.addEventListener('pointerup', endDrag, { signal });
  renderer.domElement.addEventListener('pointercancel', endDrag, { signal });
  renderer.domElement.addEventListener('lostpointercapture', endDrag, { signal });

  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.isComposing) return;
    if (event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable], a')) return;
    const key = event.key.toUpperCase();
    if (OUTER_FACES.includes(key as OuterFaceName)) {
      event.preventDefault();
      turn(createFaceMove(key as OuterFaceName, !event.shiftKey, params.order, manualDepth));
    } else if (key === 'N') step.click();
    else if (key === 'X') scramble.click();
    else if (key === 'Z') undo.click();
    else if (key === 'M') {
      params.sound = !params.sound;
      audio.setMuted(!params.sound);
      panel.refresh();
    }
  }, { signal });

  return {
    defaults() {
      // Changing order rebuilds the cube. Restoring settings must preserve a
      // scramble, including the selected order and its move history.
      params.speed = 300;
      params.sound = true;
      manualDepth = 1;
      cube.setSolveSpeed(params.speed);
      audio.setMuted(false);
      renderManualControls();
    },
    pause(paused) { renderSnapshot(cube.getSnapshot(), paused); },
    animate: () => Boolean(dragSession) || cube.isActive(),
    render(dt) {
      if (dt > 0) cube.update(dt);
      renderPipeline.render();
    },
    dispose() {
      renderPipeline.dispose();
      floorGeo.dispose();
      cube.dispose();
      envRT.dispose();
      pmrem.dispose();
      audio.dispose();
    },
  };
});
