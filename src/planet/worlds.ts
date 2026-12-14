import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

const colors = ['deep', 'shelf', 'shore', 'plain', 'dry', 'ridge', 'peak', 'air'] as const;
interface Biome extends Record<typeof colors[number], string> {
  label: string;
  seed: number;
  sea: number;
  relief: number;
  coverage: number;
  density: number;
  snow: number;
}

export const WORLDS = {
  pelagic: {
    label: '苍蓝群岛', seed: 17, sea: 0.04, relief: 1, coverage: 0.43, density: 1, snow: 0.68,
    deep: '#052753', shelf: '#0bacae', shore: '#d9c691', plain: '#1c6938',
    dry: '#ae953e', ridge: '#615f4d', peak: '#f4fbff', air: '#478af5',
  },
  ochre: {
    label: '赤岩沙海', seed: 52, sea: -0.14, relief: 1.25, coverage: 0.13, density: 0.65, snow: 2.9,
    deep: '#b35834', shelf: '#cd703b', shore: '#df994d', plain: '#a64a2e',
    dry: '#ebaa61', ridge: '#70342a', peak: '#ffd6a1', air: '#fc9958',
  },
  glacier: {
    label: '极地冰原', seed: 91, sea: -0.04, relief: 0.9, coverage: 0.29, density: 1.15, snow: 0.27,
    deep: '#102860', shelf: '#2cb4cd', shore: '#91f0f5', plain: '#8ab6d0',
    dry: '#cce5ef', ridge: '#6f8299', peak: '#fffafe', air: '#6ceaf5',
  },
  caldera: {
    label: '熔火地表', seed: 73, sea: -0.09, relief: 1.45, coverage: 0.18, density: 0.52, snow: 2.9,
    deep: '#350906', shelf: '#ab2a0e', shore: '#ef5523', plain: '#382629',
    dry: '#79402a', ridge: '#241d23', peak: '#9d7765', air: '#fe582a',
  },
} satisfies Record<string, Biome>;

export type World = keyof typeof WORLDS;
export function defaults(world: World) {
  const { seed, sea, relief, coverage, density } = WORLDS[world];
  return {
    world, seed, sea, relief, coverage, density, sunAngle: -64, sunHeight: 26, speed: 1,
    autoRotate: true, boundaries: false, detail: 5,
  };
}

export function createUniforms() {
  const color = () => uniform(new THREE.Color());
  const palette = Object.fromEntries(colors.map(key => [key, color()])) as Record<
    typeof colors[number], ReturnType<typeof color>
  >;
  const sun = uniform(new THREE.Vector3()), offset = uniform(new THREE.Vector3());
  const sea = uniform(0), relief = uniform(1), coverage = uniform(0), density = uniform(1);
  const time = uniform(0), drift = uniform(0), snow = uniform(1), lava = uniform(0), water = uniform(0);
  const split = uniform(5), boundaries = uniform(0), pixelAngle = uniform(0.001);
  function sync(params: ReturnType<typeof defaults>) {
    const biome = WORLDS[params.world];
    for (const key of colors) palette[key].value.set(biome[key]);
    sun.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - params.sunHeight),
      THREE.MathUtils.degToRad(params.sunAngle));
    const s = params.seed;
    offset.value.set(s * 1.83 % 59, s * 3.47 % 51, s * 7.13 % 43);
    sea.value = params.sea;
    relief.value = params.relief;
    density.value = params.density;
    coverage.value = params.coverage;
    snow.value = biome.snow;
    lava.value = params.world === 'caldera' ? 1 : 0;
    water.value = params.world === 'pelagic' || params.world === 'glacier' ? 1 : 0;
    boundaries.value = Number(params.boundaries);
    split.value = params.detail;
  }
  return {
    ...palette, sun, offset, sea, relief, coverage, density, time, drift, snow,
    lava, water, split, boundaries, pixelAngle, sync,
  };
}
export type PlanetUniforms = ReturnType<typeof createUniforms>;
