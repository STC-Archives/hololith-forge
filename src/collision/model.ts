export const HALF_BOX = 4.8;
export const CEILING = 11;
export const REST = 0.46;
export const RADIUS = (1 - REST) / 2;
export const STEP = 1 / 100;
export const SIZES = [4, 6, 8] as const;
export const MAX_BODIES = Math.max(...SIZES) ** 3;

export type Formation = 'drop' | 'impact' | 'float';

export function defaults(formation: Formation) {
  return {
    formation, size: 8, gravity: formation === 'float' ? 0 : formation === 'impact' ? 7 : 15,
    softPercent: formation === 'impact' ? 50 : formation === 'float' ? 80 : 65,
    softness: 0.65, friction: 0.48,
    bounce: formation === 'float' ? 0.9 : 0.32, speed: 1, iterations: 5,
    strength: 1, autoRotate: false, strain: false,
  };
}

export type BoxParams = ReturnType<typeof defaults>;

export function softCount(params: BoxParams) {
  return Math.round(params.size ** 3 * params.softPercent / 100);
}
