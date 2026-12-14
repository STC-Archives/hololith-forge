import type { DemoDefinition } from '../demos/registry';
import { DEFAULT_WEATHER, WEATHER, type WeatherKey } from './weather';
import { icon } from '../ui/icons';
import { toolbar } from '../ui/toolbar';

export const sliders = [
  ['speed', '风速', 2, 18, 0.1, ' m/s'], ['direction', '风向', 0, 360, 1, '°'],
  ['chop', '浪峰陡度', 0, 2.1, 0.01, ''], ['foam', '白沫', 0, 1.6, 0.01, ''],
  ['clarity', '海水透光', 0, 1, 0.01, ''], ['elevation', '光源仰角', 1, 62, 1, '°'],
  ['rate', '时间倍率', 0.1, 2, 0.1, '×'],
] as const;

export function oceanInterface(demos: readonly DemoDefinition[]) {
  return `
    <div class="stage-canvas" aria-label="海面，拖动环视，滚轮或双指缩放"></div>
    <div class="sea-loading" role="status">正在生成海浪…</div>
    <header class="sea-title">
      <a class="sea-glass" href="/" data-route="/" aria-label="返回全息锻炉" title="返回全息锻炉">${icon('back')}</a>
      <div><h1>频谱海洋</h1><span>STC-13 &nbsp;/&nbsp; FFT OCEAN</span></div>
    </header>
    ${toolbar('sea', demos, '海况调节', '重置视角', 'sea-glass')}
    <aside class="sea-glass" id="sea-settings" aria-label="海况调节" hidden>
      <div class="sea-panel-head"><h2>海况调节</h2><button data-action="defaults">恢复默认</button></div>
      ${sliders.map(([id, label, min, max, step]) =>
        `<label>${label}<input type="range" aria-label="${label}" data-param="${id}" min="${min}" max="${max}" step="${step}"><output></output></label>`).join('')}
      <div class="sea-diagnostic" role="group" aria-label="查看计算结果">
        ${['海面', '波高', '白沫', '焦散'].map((label, i) =>
          `<button data-layer="${i}" aria-pressed="${i === 0}">${label}</button>`).join('')}
      </div>
      <div id="sea-height-scale" hidden><span></span><span>海平面</span><span></span></div>
      <div class="sea-stats"><span id="sea-backend"></span><span id="sea-fps" data-frame-stats></span></div>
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
