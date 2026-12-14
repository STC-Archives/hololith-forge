import './fps.css';

const preference = 'hololith.showFPS';
let showFPS = false;
try {
  showFPS = localStorage.getItem(preference) === '1';
} catch { /* Storage can be blocked in embedded pages. Keep session state. */ }

export const fpsButton = `
  <button type="button" data-action="fps" aria-pressed="false" aria-controls="frame-rate"
    aria-label="显示 FPS" aria-keyshortcuts="P" title="显示 FPS 与帧间隔 (P)">FPS</button>`;
export const fpsReadout = '<span id="frame-rate" class="fps-meter" hidden></span>';

/** Observe completed scene draws, never start a second animation loop.
 * The time shown is the average frame interval, not GPU execution time. */
export function bindFrameMeter(view: HTMLElement, signal: AbortSignal) {
  const toggle = view.querySelector<HTMLButtonElement>('[data-action="fps"]')!;
  const readout = view.querySelector<HTMLElement>('#frame-rate')!;
  const panel = view.querySelector<HTMLElement>('aside[id$="-settings"]');
  const stats = panel?.querySelector<HTMLElement>('[data-frame-stats]');
  let start = -1, frames = 0, paused = false, idle = false;

  function display(value: string) {
    if (showFPS && readout.textContent !== value) readout.textContent = value;
    if (stats && stats.textContent !== value) stats.textContent = value;
  }
  function reset() {
    start = -1;
    frames = 0;
    display(paused ? '已暂停' : idle ? '按需渲染' : '… FPS');
  }
  function sync() {
    toggle.setAttribute('aria-pressed', String(showFPS));
    readout.hidden = !showFPS;
    reset();
  }
  function change() {
    showFPS = !showFPS;
    try { localStorage.setItem(preference, showFPS ? '1' : '0'); } catch { /* Session only. */ }
    sync();
  }
  toggle.addEventListener('click', change, { signal });
  window.addEventListener('keydown', e => {
    if (e.code !== 'KeyP' || e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable], a, dialog')) return;
    change();
  }, { signal });
  window.addEventListener('storage', e => {
    if (e.key !== preference && e.key !== null) return;
    showFPS = e.newValue === '1';
    sync();
  }, { signal });
  document.addEventListener('visibilitychange', reset, { signal });
  sync();
  return {
    pause(value: boolean) {
      paused = value;
      idle = false;
      reset();
    },
    frame(now: number, rendered = true) {
      if (paused) return;
      if (!showFPS && (!panel || panel.hidden)) {
        start = -1;
        return;
      }
      if (!rendered) {
        if (!idle && (start < 0 || now - start > 650)) {
          idle = true;
          reset();
        }
        return;
      }
      if (start < 0) {
        idle = false;
        start = now;
        frames = 0;
        return;
      }
      frames++;
      const elapsed = now - start;
      if (elapsed < 500) return;
      display(`${Math.round(frames * 1000 / elapsed)} FPS · ${(elapsed / frames).toFixed(1)} ms`);
      start = now;
      frames = 0;
    },
  };
}
