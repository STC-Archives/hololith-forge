import type { DemoDefinition } from '../demos/registry';
import { bindFrameMeter, fpsButton, fpsReadout } from './fps';
import { icon, type IconName } from './icons';

type DirectoryEntry = Pick<DemoDefinition, 'number' | 'path' | 'title'>;

export function toolbar(
  prefix: string, demos: readonly DirectoryEntry[], panelTitle: string,
  resetLabel = '重置视角', glass = '',
) {
  const tool = (name: IconName, label: string, attrs = '') =>
    `<button type="button" data-action="${name}" title="${label}" aria-label="${label}" ${attrs}>${icon(name)}</button>`;
  const current = location.pathname.replace(/\/+$/, '');
  return `
    <div class="${prefix}-tools ${glass}" role="group" aria-label="实验工具">
      ${tool('pause', '暂停', 'aria-keyshortcuts="Space"')}
      ${tool('reset', resetLabel)}
      ${tool('settings', panelTitle, `aria-controls="${prefix}-settings" aria-expanded="false"`)}
      ${fpsButton}
      ${tool('index', '实验目录', `popovertarget="${prefix}-directory" aria-controls="${prefix}-directory" aria-expanded="false"`)}
      ${tool('hide', '沉浸观赏', 'aria-keyshortcuts="H"')}
    </div>
    ${fpsReadout}
    <nav id="${prefix}-directory" class="${glass}" popover aria-label="实验目录">
      ${demos.map(d => `<a href="${d.path}" data-route="${d.path}" ${d.path === current ? 'aria-current="page"' : ''}>
        <span>${d.number}</span>${d.title}</a>`).join('')}
    </nav>`;
}

interface ToolbarOptions {
  onPause: (paused: boolean) => void;
  onReset: () => void;
  onDefaults: () => void;
}

export function bindToolbar(view: HTMLElement, options: ToolbarOptions) {
  const action = (name: string) => view.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
  const pause = action('pause'), hide = action('hide'), settings = action('settings');
  const panel = view.querySelector<HTMLElement>('aside[id$="-settings"]')!;
  const directory = view.querySelector<HTMLElement>('nav[popover]')!;
  const canvas = view.querySelector<HTMLElement>('.stage-canvas')!;
  const listeners = new AbortController();
  const { signal } = listeners;
  const meter = bindFrameMeter(view, signal);
  let paused = false;

  function setIcon(button: HTMLButtonElement, name: IconName, title: string) {
    button.innerHTML = icon(name);
    button.setAttribute('aria-label', title);
    button.title = title;
  }
  function setPaused(value: boolean) {
    paused = value;
    meter.pause(value);
    setIcon(pause, value ? 'play' : 'pause', value ? '继续模拟' : '暂停模拟');
    options.onPause(value);
  }
  function setPanel(open: boolean) {
    if (open && directory.matches(':popover-open')) directory.hidePopover();
    if (!open && panel.contains(document.activeElement)) settings.focus({ preventScroll: true });
    panel.hidden = !open;
    settings.setAttribute('aria-expanded', String(open));
  }
  function immersive(active: boolean) {
    if (directory.matches(':popover-open')) directory.hidePopover();
    setPanel(false);
    view.classList.toggle('immersive', active);
    setIcon(hide, active ? 'show' : 'hide', active ? '退出沉浸观赏' : '沉浸观赏');
  }
  pause.onclick = () => setPaused(!paused);
  hide.onclick = () => immersive(!view.classList.contains('immersive'));
  settings.onclick = () => setPanel(Boolean(panel.hidden));
  action('reset').onclick = options.onReset;
  action('defaults').onclick = options.onDefaults;
  directory.onbeforetoggle = event => {
    const open = event.newState === 'open';
    action('index').setAttribute('aria-expanded', String(open));
    if (open) setPanel(false);
  };
  directory.ontoggle = () => {
    if (directory.matches(':popover-open')) {
      directory.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    }
  };
  directory.onclick = e => {
    if ((e.target as Element).closest('a')) directory.hidePopover();
  };
  const closeSettings = () => { if (!panel.hidden) setPanel(false); };
  canvas.addEventListener('pointerdown', closeSettings, { signal, capture: true });
  canvas.addEventListener('wheel', closeSettings, { signal, passive: true });
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (view.classList.contains('immersive')) immersive(false);
      else closeSettings();
      return;
    }
    if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable], a')) return;
    if (e.code === 'KeyH') immersive(!view.classList.contains('immersive'));
    // Space activates a focused button or disclosure without toggling playback.
    if (e.code === 'Space' && !(e.target instanceof Element && e.target.closest('button, summary'))) {
      e.preventDefault();
      setPaused(!paused);
    }
  }, { signal });
  setPaused(matchMedia('(prefers-reduced-motion: reduce)').matches);
  return {
    get paused() { return paused; },
    setPaused,
    frame: meter.frame,
    dispose() { listeners.abort(); },
  };
}
