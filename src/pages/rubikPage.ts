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
import type { PageInstance } from '../router/createRouter';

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

export async function mountRubikPage(root: HTMLElement): Promise<PageInstance> {
  const orderOptionsHtml = Array.from(
    { length: MAX_CUBE_ORDER - MIN_CUBE_ORDER + 1 },
    (_, i) => {
      const n = MIN_CUBE_ORDER + i;
      const selected = n === DEFAULT_CUBE_ORDER ? 'selected' : '';
      return `<option value="${n}" ${selected}>${n}×${n}×${n} (${n}阶)</option>`;
    },
  ).join('');

  root.innerHTML = `
    <div class="stage-canvas" id="rubik-canvas-host"></div>

    <aside class="hud hud-rubik" aria-label="魔方状态面板">
      <div class="hud-header">
        <span class="badge" id="rubik-backend-badge">INIT</span>
        <h1 id="rubik-title">WebGPU · TSL Rubik's Cube (3×3)</h1>
      </div>
      <div class="hud-metrics hud-metrics-4">
        <div><span class="label">阶数</span><strong id="rubik-order-metric">3×3×3</strong></div>
        <div><span class="label">状态</span><strong id="rubik-status">已还原</strong></div>
        <div><span class="label">当前步</span><strong id="rubik-last-move">—</strong></div>
        <div><span class="label">待还原</span><strong id="rubik-remaining">0</strong></div>
      </div>
      <div class="solve-queue-wrap" id="solve-queue-wrap">
        <span class="queue-label">还原序列</span>
        <div class="solve-queue" id="solve-queue">魔方已处于完整还原状态</div>
      </div>
      <p class="hud-hint">拖拽任意贴片即可拧动外层或内层 · 拖拽空白处旋转视角 · 快捷键 U/D/L/R/F/B（Shift 逆时针）</p>
    </aside>

    <section class="rubik-dock" aria-label="魔方控制栏">
      <div class="dock-row dock-primary">
        <div class="order-control" aria-label="魔方阶数选择">
          <span class="control-tag">阶数</span>
          <button type="button" class="step-mini-btn" id="btn-order-dec" title="降低阶数">−</button>
          <select id="cube-order-select" aria-label="选择魔方阶数">${orderOptionsHtml}</select>
          <button type="button" class="step-mini-btn" id="btn-order-inc" title="提高阶数">+</button>
        </div>
        <button type="button" class="dock-btn accent" id="btn-scramble">打乱 (20步)</button>
        <button type="button" class="dock-btn primary" id="btn-auto-solve">自动逐步还原</button>
        <button type="button" class="dock-btn" id="btn-step-solve">单步还原</button>
        <button type="button" class="dock-btn" id="btn-undo">撤销</button>
        <button type="button" class="dock-btn" id="btn-reset">重置</button>
        <button type="button" class="dock-btn sound-btn" id="btn-sound" aria-pressed="false">音效: 开</button>
        <label class="speed-control" title="自动还原每步速度">
          <span>步速</span>
          <input id="solve-speed" type="range" min="120" max="680" step="20" value="300" />
          <span id="solve-speed-label">300ms</span>
        </label>
      </div>
      <div class="dock-row dock-manual">
        <div class="depth-picker" id="layer-depth-wrap" hidden>
          <span class="control-tag">层深</span>
          <div class="depth-pills" id="layer-depth-pills"></div>
        </div>
        <div class="face-btn-group" id="manual-face-pad" aria-label="手动面旋转快捷按钮"></div>
      </div>
    </section>
  `;

  const container = root.querySelector<HTMLElement>('#rubik-canvas-host')!;
  const badgeEl = root.querySelector<HTMLElement>('#rubik-backend-badge')!;
  const titleEl = root.querySelector<HTMLElement>('#rubik-title')!;
  const orderMetricEl = root.querySelector<HTMLElement>('#rubik-order-metric')!;
  const statusEl = root.querySelector<HTMLElement>('#rubik-status')!;
  const lastMoveEl = root.querySelector<HTMLElement>('#rubik-last-move')!;
  const remainingEl = root.querySelector<HTMLElement>('#rubik-remaining')!;
  const queueEl = root.querySelector<HTMLElement>('#solve-queue')!;

  const orderSelect = root.querySelector<HTMLSelectElement>('#cube-order-select')!;
  const btnOrderDec = root.querySelector<HTMLButtonElement>('#btn-order-dec')!;
  const btnOrderInc = root.querySelector<HTMLButtonElement>('#btn-order-inc')!;
  const btnScramble = root.querySelector<HTMLButtonElement>('#btn-scramble')!;
  const btnAutoSolve = root.querySelector<HTMLButtonElement>('#btn-auto-solve')!;
  const btnStepSolve = root.querySelector<HTMLButtonElement>('#btn-step-solve')!;
  const btnUndo = root.querySelector<HTMLButtonElement>('#btn-undo')!;
  const btnReset = root.querySelector<HTMLButtonElement>('#btn-reset')!;
  const btnSound = root.querySelector<HTMLButtonElement>('#btn-sound')!;
  const speedInput = root.querySelector<HTMLInputElement>('#solve-speed')!;
  const speedLabel = root.querySelector<HTMLElement>('#solve-speed-label')!;
  const depthWrap = root.querySelector<HTMLElement>('#layer-depth-wrap')!;
  const depthPillsEl = root.querySelector<HTMLElement>('#layer-depth-pills')!;
  const manualPad = root.querySelector<HTMLElement>('#manual-face-pad')!;

  let disposed = false;
  let currentOrder = DEFAULT_CUBE_ORDER;
  let manualDepth = 1;
  const audio = new CubeAudio();

  // --- 1. Scene & Camera ---
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#060913');

  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  camera.position.set(5.4, 4.4, 6.2);

  // --- 2. WebGPURenderer ---
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);

  await renderer.init();
  if (disposed) {
    audio.dispose();
    renderer.dispose();
    return { dispose: () => {} };
  }

  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  badgeEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL Fallback';
  badgeEl.classList.toggle('fallback', !isWebGPU);

  // --- 3. Studio IBL & Lights ---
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

  // --- 4. OrbitControls ---
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 4.6;
  controls.maxDistance = 14;
  controls.target.set(0, -0.1, 0);

  // --- 5. RenderPipeline + HDR Bloom ---
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.2, 0.4, 0.72);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  // --- 6. TSL 程序化展台地面 ---
  const floorGeo = new THREE.PlaneGeometry(14, 14);
  const floorMesh = new THREE.Mesh(floorGeo);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.y = -2.45;
  scene.add(floorMesh);

  // --- 7. 状态渲染与手动面按钮构建 ---
  let cube!: RubikCubeController;
  let dragSession: DragSession | null = null;

  const renderSnapshot = (snap: RubikStateSnapshot) => {
    titleEl.textContent = `WebGPU · TSL Rubik's Cube (${snap.order}×${snap.order})`;
    orderMetricEl.textContent = `${snap.order}×${snap.order}×${snap.order}`;

    if (snap.mode === 'scrambling') {
      statusEl.textContent = '打乱中…';
      statusEl.className = 'status-busy';
    } else if (snap.mode === 'solving') {
      statusEl.textContent = '逐步还原中…';
      statusEl.className = 'status-solving';
    } else if (snap.solved) {
      statusEl.textContent = '已还原';
      statusEl.className = 'status-solved';
    } else {
      statusEl.textContent = '待还原';
      statusEl.className = 'status-mixed';
    }

    lastMoveEl.textContent = snap.lastMoveLabel;
    remainingEl.textContent = String(snap.remainingSolveSteps);

    const busyScramble = snap.mode === 'scrambling';
    btnScramble.disabled = busyScramble;
    btnScramble.textContent = `打乱 (${recommendedScrambleLength(snap.order)}步)`;
    btnAutoSolve.disabled = busyScramble || (snap.solved && snap.mode !== 'solving');
    btnAutoSolve.textContent = snap.mode === 'solving' ? '暂停还原' : '自动逐步还原';
    btnStepSolve.disabled = busyScramble || snap.solved;
    btnUndo.disabled = snap.mode !== 'idle' || snap.moveCount === 0;
    btnOrderDec.disabled = snap.order <= MIN_CUBE_ORDER;
    btnOrderInc.disabled = snap.order >= MAX_CUBE_ORDER;

    if (snap.solvePlan.length === 0) {
      queueEl.innerHTML = `<span class="queue-empty">${
        snap.mode === 'scrambling'
          ? `正在生成 ${snap.order} 阶随机打乱状态…`
          : `魔方已处于完整还原状态（外壳 ${snap.cubieCount} 块）`
      }</span>`;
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
  };

  const renderManualControls = () => {
    const maxDepth = Math.floor(currentOrder / 2);
    if (manualDepth > maxDepth) {
      manualDepth = 1;
    }

    // 4 阶及以上开放层深切换（1 = 外层, 2 = 第二层, ...）
    if (maxDepth >= 2) {
      depthWrap.hidden = false;
      depthPillsEl.replaceChildren();
      for (let d = 1; d <= maxDepth; d++) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `depth-pill${d === manualDepth ? ' active' : ''}`;
        pill.textContent = d === 1 ? '1外' : `${d}层`;
        pill.title = d === 1 ? '外层旋转' : `距外表面第 ${d} 层内切片`;
        pill.addEventListener('click', () => {
          manualDepth = d;
          audio.playUiTick();
          renderManualControls();
        });
        depthPillsEl.appendChild(pill);
      }
    } else {
      depthWrap.hidden = true;
    }

    manualPad.replaceChildren();
    const prefix = manualDepth > 1 ? String(manualDepth) : '';

    OUTER_FACES.forEach((face: OuterFaceName) => {
      const cwBtn = document.createElement('button');
      cwBtn.type = 'button';
      cwBtn.className = 'face-btn';
      cwBtn.textContent = `${prefix}${face}`;
      cwBtn.title = `${prefix}${face} 顺时针 90°`;
      cwBtn.addEventListener('click', () => {
        cube.manualMove(createFaceMove(face, true, currentOrder, manualDepth));
      });

      const ccwBtn = document.createElement('button');
      ccwBtn.type = 'button';
      ccwBtn.className = 'face-btn ccw';
      ccwBtn.textContent = `${prefix}${face}'`;
      ccwBtn.title = `${prefix}${face}' 逆时针 90°`;
      ccwBtn.addEventListener('click', () => {
        cube.manualMove(createFaceMove(face, false, currentOrder, manualDepth));
      });

      manualPad.append(cwBtn, ccwBtn);
    });
  };

  const rebuildCube = (nextOrder: number) => {
    const clamped = Math.max(MIN_CUBE_ORDER, Math.min(MAX_CUBE_ORDER, Math.round(nextOrder)));
    dragSession = null;
    controls.enabled = true;

    if (cube) {
      scene.remove(cube.root);
      cube.dispose();
    }

    currentOrder = clamped;
    manualDepth = 1;
    orderSelect.value = String(clamped);

    cube = createRubikCube(clamped, {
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

    cube.setSolveSpeed(Number(speedInput.value));
    scene.add(cube.root);
    floorMesh.material = cube.materials.floorMaterial;

    renderManualControls();
    renderSnapshot(cube.getSnapshot());
  };

  rebuildCube(DEFAULT_CUBE_ORDER);

  // --- 8. 控件事件 ---
  orderSelect.addEventListener('change', () => {
    audio.playUiTick();
    rebuildCube(Number(orderSelect.value));
  });

  btnOrderDec.addEventListener('click', () => {
    if (currentOrder <= MIN_CUBE_ORDER) return;
    audio.playUiTick();
    rebuildCube(currentOrder - 1);
  });

  btnOrderInc.addEventListener('click', () => {
    if (currentOrder >= MAX_CUBE_ORDER) return;
    audio.playUiTick();
    rebuildCube(currentOrder + 1);
  });

  btnScramble.addEventListener('click', () => {
    audio.playUiTick();
    cube.scramble(recommendedScrambleLength(currentOrder));
  });

  btnAutoSolve.addEventListener('click', () => {
    audio.playUiTick();
    const snap = cube.getSnapshot();
    if (snap.mode === 'solving') {
      cube.pauseAutoSolve();
    } else {
      cube.startAutoSolve(Number(speedInput.value));
    }
  });

  btnStepSolve.addEventListener('click', () => {
    cube.stepSolveOnce();
  });

  btnUndo.addEventListener('click', () => {
    cube.undo();
  });

  btnReset.addEventListener('click', () => {
    audio.playUiTick();
    cube.reset();
  });

  btnSound.addEventListener('click', () => {
    const muted = audio.toggleMute();
    btnSound.textContent = muted ? '音效: 关' : '音效: 开';
    btnSound.classList.toggle('muted', muted);
    btnSound.setAttribute('aria-pressed', String(muted));
  });

  speedInput.addEventListener('input', () => {
    const val = Number(speedInput.value);
    speedLabel.textContent = `${val}ms`;
    cube.setSolveSpeed(val);
  });

  // --- 9. 3D 魔方面直接拖拽拧动 ---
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
      cube.manualMove(move);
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

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerup', endDrag);
  renderer.domElement.addEventListener('pointercancel', endDrag);

  // --- 10. 键盘快捷键 ---
  const onKeyDown = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    ) {
      return;
    }

    const key = e.key.toUpperCase();

    if (OUTER_FACES.includes(key as OuterFaceName)) {
      e.preventDefault();
      cube.manualMove(createFaceMove(key as OuterFaceName, !e.shiftKey, currentOrder, manualDepth));
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      const snap = cube.getSnapshot();
      if (snap.mode === 'solving') {
        cube.pauseAutoSolve();
      } else {
        cube.startAutoSolve(Number(speedInput.value));
      }
    } else if (key === 'N') {
      cube.stepSolveOnce();
    } else if (key === 'X') {
      cube.scramble(recommendedScrambleLength(currentOrder));
    } else if (key === 'Z') {
      cube.undo();
    } else if (key === 'M') {
      const muted = audio.toggleMute();
      btnSound.textContent = muted ? '音效: 关' : '音效: 开';
      btnSound.classList.toggle('muted', muted);
      btnSound.setAttribute('aria-pressed', String(muted));
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // --- 11. Resize ---
  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // --- 12. 渲染循环 ---
  let lastTime = performance.now();

  renderer.setAnimationLoop(() => {
    if (disposed) return;
    const now = performance.now();
    const dt = (now - lastTime) / 1000;
    lastTime = now;

    controls.update();
    cube.update(dt);
    renderPipeline.render();
  });

  return {
    dispose: () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', endDrag);
      renderer.domElement.removeEventListener('pointercancel', endDrag);
      controls.dispose();
      renderPipeline.dispose();
      floorGeo.dispose();
      cube.dispose();
      envRT.dispose();
      pmrem.dispose();
      audio.dispose();
      renderer.dispose();
    },
  };
}
