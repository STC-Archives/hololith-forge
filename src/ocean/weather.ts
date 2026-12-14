import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { SeaState } from './spectrum';

const colors = ['zenith', 'horizon', 'cloud', 'shadow', 'light', 'deep', 'crest', 'whitecap'] as const;
type Palette = Record<(typeof colors)[number], string>;
export interface OceanParams extends SeaState {
  foam: number;
  clarity: number;
  elevation: number;
  rate: number;
}

interface Weather extends Palette {
  label: string;
  coverage: number;
  night: number;
  haze: number;
  glint: number;
  params: OceanParams;
}

export const WEATHER = {
  clear: {
    label: '晴海', zenith: '#1561a3', horizon: '#c8e7f7', cloud: '#fffffa', shadow: '#86aaca',
    light: '#fff8dd', deep: '#025476', crest: '#19dbc8', whitecap: '#f4ffff',
    coverage: 0.44, night: 0, haze: 0.19, glint: 0.86,
    params: { speed: 6, direction: 142, chop: 1.25, foam: 0.64, clarity: 0.94, elevation: 11, rate: 1 },
  },
  dusk: {
    label: '夕照', zenith: '#163e69', horizon: '#ffa775', cloud: '#ffcb99', shadow: '#503f64',
    light: '#ff9a3a', deep: '#07324b', crest: '#23bbb0', whitecap: '#ffebd7',
    coverage: 0.52, night: 0, haze: 0.27, glint: 1.25,
    params: { speed: 10, direction: 153, chop: 1.56, foam: 0.92, clarity: 0.09, elevation: 7, rate: 1 },
  },
  gale: {
    label: '风暴', zenith: '#182d42', horizon: '#90b5be', cloud: '#bbd3d3', shadow: '#1b2c41',
    light: '#c6e8f1', deep: '#071d2d', crest: '#52b7a9', whitecap: '#d7edf1',
    coverage: 0.83, night: 0, haze: 0.54, glint: 0.18,
    params: { speed: 16, direction: 206, chop: 1.85, foam: 1.28, clarity: 0, elevation: 12, rate: 1 },
  },
  moon: {
    label: '月夜', zenith: '#050f31', horizon: '#436685', cloud: '#537196', shadow: '#111a38',
    light: '#addbff', deep: '#020e26', crest: '#108ba5', whitecap: '#87cbe3',
    coverage: 0.46, night: 1, haze: 0.24, glint: 0.54,
    params: { speed: 8, direction: 133, chop: 1.45, foam: 1, clarity: 0.1, elevation: 9, rate: 1 },
  },
} satisfies Record<string, Weather>;
export type WeatherKey = keyof typeof WEATHER;
export const DEFAULT_WEATHER: WeatherKey = 'dusk';

// The range follows the wind speed so gentle ripples remain legible too.
export function heightRange(speed: number) {
  return 0.01 * speed ** 2;
}

export function createWeather() {
  const initial = WEATHER[DEFAULT_WEATHER];
  const palette = Object.fromEntries(colors.map(key => [key, colorUniform(initial[key])])) as
    Record<keyof Palette, ReturnType<typeof colorUniform>>;
  function colorUniform(value: string) { return uniform(new THREE.Color(value)); }
  const coverage = uniform(initial.coverage), night = uniform(initial.night), haze = uniform(initial.haze);
  const glint = uniform(initial.glint), sun = uniform(new THREE.Vector3());
  const foam = uniform(1), clarity = uniform(0), time = uniform(0), speed = uniform(1);
  const layer = uniform(0), shore = uniform(new THREE.Vector3()), heightLimit = uniform(1);
  const drift = uniform(0);
  const target = new THREE.Color();

  function sync(key: WeatherKey, params: OceanParams, seconds: number, aspect: number, blend: number) {
    const w = WEATHER[key];
    for (const id of colors) palette[id].value.lerp(target.set(w[id]), blend);
    coverage.value = THREE.MathUtils.lerp(coverage.value, w.coverage, blend);
    night.value = THREE.MathUtils.lerp(night.value, w.night, blend);
    haze.value = THREE.MathUtils.lerp(haze.value, w.haze, blend);
    glint.value = THREE.MathUtils.lerp(glint.value, w.glint, blend);
    foam.value = params.foam;
    speed.value = params.speed;
    heightLimit.value = heightRange(params.speed);
    clarity.value = params.clarity;
    // Integrate wind travel so editing the speed never jumps the cloud map.
    drift.value += (seconds - time.value) * params.speed * 0.000052;
    time.value = seconds;
    shore.value.set(-Math.min(74, 49 * aspect), -198, Math.min(1, 0.52 + 0.62 * aspect));
    const azimuth = Math.min(0.245, 0.194 * aspect);
    sun.value.setFromSphericalCoords(1, Math.PI / 2 - params.elevation * Math.PI / 180, Math.PI - azimuth);
  }

  return { ...palette, sun, coverage, night, haze, glint, time, drift, foam, clarity, speed, shore, layer, heightLimit, sync };
}
export type Sky = ReturnType<typeof createWeather>;
