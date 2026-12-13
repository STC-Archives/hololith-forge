export type InkThemeKey = 'classic' | 'bluegreen' | 'moonlit';

export interface InkPalette {
  label: string;
  paperSky: string;
  horizonMist: string;
  inkDark: string;
  inkMid: string;
  inkLight: string;
  accentMineral: string;
  waterDeep: string;
  waterShallow: string;
  causticColor: string;
  sunColor: string;
  lanternColor: string;
  mistColor: string;
  isDarkTheme: boolean;
}

export const INK_PALETTES: Record<InkThemeKey, InkPalette> = {
  classic: {
    label: '传统水墨 (Pure Ink)',
    paperSky: '#ece4d3',
    horizonMist: '#dfd6c2',
    inkDark: '#12171c',
    inkMid: '#37454f',
    inkLight: '#76868f',
    accentMineral: '#5a6b73',
    waterDeep: '#95a3a8',
    waterShallow: '#d8d2c1',
    causticColor: '#f8f4e8',
    sunColor: '#c83e2b',
    lanternColor: '#f59e0b',
    mistColor: '#f3ede0',
    isDarkTheme: false,
  },
  bluegreen: {
    label: '青绿山水 (千里江山)',
    paperSky: '#eadec2',
    horizonMist: '#dccca8',
    inkDark: '#132426',
    inkMid: '#1f5a5e',
    inkLight: '#4e8c7a',
    accentMineral: '#b88b4a',
    waterDeep: '#3d7074',
    waterShallow: '#c7c9b3',
    causticColor: '#f5eed6',
    sunColor: '#cf4830',
    lanternColor: '#fbbf24',
    mistColor: '#f2e8cf',
    isDarkTheme: false,
  },
  moonlit: {
    label: '月夜寒江 (Moonlit)',
    paperSky: '#0e1726',
    horizonMist: '#1b2b42',
    inkDark: '#05080f',
    inkMid: '#1c2f45',
    inkLight: '#486684',
    accentMineral: '#6c8dab',
    waterDeep: '#0a1424',
    waterShallow: '#284361',
    causticColor: '#9ec5e6',
    sunColor: '#eef5ff',
    lanternColor: '#fb923c',
    mistColor: '#567596',
    isDarkTheme: true,
  },
};

export interface InkParams {
  theme: InkThemeKey;
  inkOutline: number;
  inkBleed: number;
  paperGrain: number;
  brushStroke: number;
  mistDensity: number;
  causticStrength: number;
  windSpeed: number;
  boatDrift: boolean;
  autoOrbit: boolean;
}

export const DEFAULT_INK_PARAMS: InkParams = {
  theme: 'classic',
  inkOutline: 0.85,
  inkBleed: 0.42,
  paperGrain: 0.48,
  brushStroke: 0.78,
  mistDensity: 0.72,
  causticStrength: 0.65,
  windSpeed: 0.55,
  boatDrift: true,
  autoOrbit: false,
};
