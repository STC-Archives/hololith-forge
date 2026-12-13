export type InkThemeKey = 'classic' | 'bluegreen' | 'moonlit';

export const INK_PALETTES = {
  classic: {
    label: '传统水墨', paperSky: '#ecdfc9', horizonMist: '#fff9e9', mistColor: '#f5f2e8',
    inkDark: '#10191c', inkMid: '#425457', inkLight: '#a2aba4', mineral: '#787560',
    waterDeep: '#62777a', waterShallow: '#e9e8da', sunColor: '#d5482d',
  },
  bluegreen: {
    label: '青绿山水', paperSky: '#e7c993', horizonMist: '#fff3cb', mistColor: '#f3e8c9',
    inkDark: '#082329', inkMid: '#166165', inkLight: '#5cba96', mineral: '#c59c52',
    waterDeep: '#17656c', waterShallow: '#bedbcc', sunColor: '#e04720',
  },
  moonlit: {
    label: '月夜寒江', paperSky: '#0d162f', horizonMist: '#809eb4', mistColor: '#7299b7',
    inkDark: '#040b17', inkMid: '#10243b', inkLight: '#416083', mineral: '#344c73',
    waterDeep: '#0a1e37', waterShallow: '#456981', sunColor: '#fff7de',
  },
};

export interface InkParams {
  theme: InkThemeKey;
  inkOutline: number;
  inkBleed: number;
  paperGrain: number;
  brushStroke: number;
  mistDensity: number;
  rippleStrength: number;
  windSpeed: number;
  boatDrift: boolean;
  autoOrbit: boolean;
}

export const DEFAULT_INK_PARAMS: InkParams = {
  theme: 'classic',
  inkOutline: 0.56,
  inkBleed: 0.32,
  paperGrain: 0.58,
  brushStroke: 0.86,
  mistDensity: 0.8,
  rippleStrength: 0.68,
  windSpeed: 0.55,
  boatDrift: true,
  autoOrbit: false,
};
