import type { DemoDefinition } from '../demos/registry';
import { DEFAULT_WEATHER, WEATHER, type WeatherKey } from './weather';

const icons = {
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  pause: '<path stroke-width="3.1" d="M8 5v14m8-14v14"/>',
  play: '<path fill="currentColor" d="M7 4.7 19 12 7 19.3z"/>',
  reset: '<path d="M3.6 9.5a8.6 8.6 0 1 1 1.5 7.8M3.6 4.2v5.6h5.6"/>',
  settings: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/>',
  index: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  hide: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  show: '<path d="M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5"/>',
  aerial: '<path d="m2 9 10-5 10 5-10 5zM2 14l10 5 10-5"/>',
  surface: '<path d="M2 8c4 0 5-4 10 0s6 0 10 0M2 15c4 0 5-4 10 0s6 0 10 0"/>',
  clear: '<circle cx="12" cy="12" r="4.2"/><path d="M12 1.5v2.4m0 16.2v2.4M1.5 12h2.4m16.2 0h2.4M4.5 4.5l1.8 1.8m11.4 11.4 1.8 1.8m0-15-1.8 1.8M6.3 17.7l-1.8 1.8"/>',
  dusk: '<path d="M3 15h18M7 19h10M6.5 13a5.5 5.5 0 0 1 11 0M12 2v2M2 11h1.7m16.6 0H22M4 4.5l1.7 1.7m12.6 0L20 4.5"/>',
  gale: '<path d="M6.2 15.5A4.6 4.6 0 0 1 6.5 6.4 6.5 6.5 0 0 1 19 8a3.9 3.9 0 0 1-.4 7.5M13.3 10.5l-4.5 6H14l-3.1 5"/>',
  moon: '<path d="M20.7 14.1A9 9 0 0 1 10 3.2a9 9 0 1 0 10.7 10.9ZM17.5 3v5m-2.5-2.5h5"/>',
};

export function icon(name: keyof typeof icons) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7">${icons[name]}</svg>`;
}

export const sliders = [
  ['speed', '风速', 2, 18, 0.1, ' m/s'], ['direction', '风向', 0, 360, 1, '°'],
  ['chop', '浪峰陡度', 0, 2.1, 0.01, ''], ['foam', '白沫', 0, 1.6, 0.01, ''],
  ['clarity', '海水透光', 0, 1, 0.01, ''], ['elevation', '光源仰角', 1, 62, 1, '°'],
  ['rate', '时间倍率', 0.1, 2, 0.1, '×'],
] as const;

function tool(id: keyof typeof icons, name: string, extra = '') {
  return `<button type="button" data-action="${id}" aria-label="${name}" title="${name}" ${extra}>${icon(id)}</button>`;
}

export function oceanInterface(demos: readonly DemoDefinition[]) {
  return `
    <div class="stage-canvas" aria-label="海面，拖动环视，滚轮或双指缩放"></div>
    <div class="sea-loading" role="status">正在生成海浪…</div>
    <header class="sea-title">
      <a class="sea-glass" href="/" data-route="/" aria-label="返回全息锻炉" title="返回全息锻炉">${icon('back')}</a>
      <div><h1>频谱海洋</h1><span>STC-13 &nbsp;/&nbsp; FFT OCEAN</span></div>
    </header>
    <div class="sea-tools sea-glass">
      ${tool('pause', '暂停模拟')}${tool('reset', '重置视角')}
      ${tool('settings', '海况调节', 'aria-controls="sea-settings" aria-expanded="false"')}
      ${tool('index', '实验目录', 'popovertarget="sea-directory"')}
      ${tool('hide', '沉浸观赏')}
    </div>
    <nav id="sea-directory" class="sea-glass" popover aria-label="实验目录">
      ${demos.map(d => `<a href="${d.path}" data-route="${d.path}" ${d.id === 'ocean' ? 'aria-current="page"' : ''}>
        <span>${d.number}</span>${d.title}</a>`).join('')}
    </nav>
    <aside class="sea-glass" id="sea-settings" aria-label="海况调节" hidden>
      <div class="sea-panel-head"><h2>海况调节</h2><button data-action="defaults">恢复预设</button></div>
      ${sliders.map(([id, label, min, max, step]) =>
        `<label>${label}<input type="range" aria-label="${label}" data-param="${id}" min="${min}" max="${max}" step="${step}"><output></output></label>`).join('')}
      <div class="sea-diagnostic" role="group" aria-label="查看计算结果">
        ${['海面', '波高', '白沫', '焦散'].map((label, i) =>
          `<button data-layer="${i}" aria-pressed="${i === 0}">${label}</button>`).join('')}
      </div>
      <div id="sea-height-scale" hidden><span></span><span>海平面</span><span></span></div>
      <div class="sea-stats"><span id="sea-backend"></span><span id="sea-fps"></span></div>
    </aside>
    <section class="sea-weather sea-glass" aria-label="海况预设">
      ${(Object.keys(WEATHER) as WeatherKey[]).map(key => `
        <button data-sea="${key}" aria-pressed="${key === DEFAULT_WEATHER}">${icon(key)}${WEATHER[key].label}</button>
      `).join('')}
    </section>
    <div class="sea-instrument">
      <svg viewBox="-28 -28 56 56" fill="none" aria-hidden="true">
        <circle r="26" stroke="currentColor" stroke-opacity=".28"/>
        ${Array.from({ length: 36 }, (_, i) =>
          `<path d="M0 -24v${i % 9 === 0 ? 5 : 2}" transform="rotate(${10 * i})" stroke="currentColor" opacity="${i % 9 === 0 ? 1 : 0.56}"/>`).join('')}
        <g id="sea-needle"><path d="M0-17 7 12 0 7Z" fill="currentColor"/><path d="M0-17-7 12 0 7Z" fill="currentColor" opacity=".55"/></g>
      </svg>
      <div><strong id="sea-speed"></strong> m/s <span id="sea-direction"></span></div>
    </div>
    <div class="sea-camera">
      <button data-action="aerial" class="sea-glass">${icon('aerial')}俯瞰海面</button>
      <span>拖动环视 · 滚轮缩放</span>
    </div>
  `;
}
