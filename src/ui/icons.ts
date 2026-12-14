const icons = {
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  pause: '<path stroke-width="3.1" d="M8 5v14m8-14v14"/>',
  play: '<path fill="currentColor" d="M7 4.7 19 12 7 19.3z"/>',
  reset: '<path d="M3.6 9.5a8.6 8.6 0 1 1 1.5 7.8M3.6 4.2v5.6h5.6"/>',
  settings: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/>',
  index: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  hide: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  show: '<path d="M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5"/>',
  arrow: '<path d="m9 5 7 7-7 7"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8h.01m8 0h.01M12 12h.01M8 16h.01m8 0h.01" stroke-width="2.8"/>',
  step: '<path d="m5 5 10 7-10 7zM19 5v14"/>',
  sound: '<path d="M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
  undo: '<path d="M9 4 3 10l6 6M4 10h9a7 7 0 0 1 7 7v2"/>',
  spark: '<path d="M11 3c0 6-3 9-9 9 6 0 9 3 9 9 0-6 3-9 9-9-6 0-9-3-9-9Z"/><path d="M19 2v6m-3-3h6"/>',
  swirl: '<path d="M10 4C5 5 2 10 4 15c2 6 10 7 14 3 5-5 2-12-4-12-5 0-7 6-4 9 3 2 6 0 5-3"/>',
  orbit: '<ellipse cx="12" cy="12" rx="11" ry="4.7" transform="rotate(-35 12 12)"/><circle cx="12" cy="12" r="2"/><path d="M7 7a7 7 0 1 1 10 10"/>',
  ring: '<ellipse cx="12" cy="12" rx="10" ry="7"/><ellipse cx="12" cy="11" rx="5" ry="2.5"/>',
  repel: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5M4 4l6 6m4 0 6-6M4 20l6-6m4 0 6 6"/>',
  attract: '<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5M4 4l5 5m6 0 5-5M4 20l5-5m6 0 5 5"/>',
  off: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  drops: '<circle cx="8" cy="14" r="5"/><circle cx="16" cy="8" r="4"/><circle cx="18" cy="17" r="2"/>',
  grid: '<path d="M3 3h18v18H3zM3 9h18m-18 6h18M9 3v18m6-18v18"/>',
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zm0 20V12L3 7m9 5 9-5"/>',
  wave: '<path d="M2 8c4 0 5-5 10 0s6 0 10 0M2 14c4 0 5-5 10 0s6 0 10 0m-20 5c4 0 5-5 10 0s6 0 10 0"/>',
  mountain: '<path d="M2 20 12 3l10 17H2ZM8 10l3 2 2-2 4 2"/>',
  fire: '<path d="M12 2c1 6-6 7-6 12a6 6 0 0 0 12 0c0-3-1-5-3-7v5c-2-2 0-6-3-10ZM10 19c-1-2 1-3 2-5 1 2 3 3 2 5"/>',
  corners: '<path d="M7 4h10M4 7v13h16V7"/><circle cx="4" cy="4" r="2"/><circle cx="20" cy="4" r="2"/>',
  edge: '<path d="M2 4h20M4 8v12h16V8M9 8v6m6-6v6"/>',
  free: '<path d="M3 7c8 0 8-5 18-4v14c-9-1-11 4-18 4z"/>',
  aerial: '<path d="m2 9 10-5 10 5-10 5zM2 14l10 5 10-5"/>',
  camera: '<path d="M3 6h12v12H3zm12 4 6-4v12l-6-4"/>',
  light: '<path d="M9 17c0-3-4-4-4-9a7 7 0 1 1 14 0c0 5-4 6-4 9zM10 21h4"/>',
  clear: '<circle cx="12" cy="12" r="4.2"/><path d="M12 1.5v2.4m0 16.2v2.4M1.5 12h2.4m16.2 0h2.4M4.5 4.5l1.8 1.8m11.4 11.4 1.8 1.8m0-15-1.8 1.8M6.3 17.7l-1.8 1.8"/>',
  dusk: '<path d="M3 15h18M7 19h10M6.5 13a5.5 5.5 0 0 1 11 0M12 2v2M2 11h1.7m16.6 0H22M4 4.5l1.7 1.7m12.6 0L20 4.5"/>',
  gale: '<path d="M6.2 15.5A4.6 4.6 0 0 1 6.5 6.4 6.5 6.5 0 0 1 19 8a3.9 3.9 0 0 1-.4 7.5M13.3 10.5l-4.5 6H14l-3.1 5"/>',
  moon: '<path d="M20.7 14.1A9 9 0 0 1 10 3.2a9 9 0 1 0 10.7 10.9ZM17.5 3v5m-2.5-2.5h5"/>',
};

export type IconName = keyof typeof icons;
export function icon(name: IconName) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7">${icons[name]}</svg>`;
}
