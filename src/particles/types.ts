export type FieldMode = 'curl' | 'galaxy' | 'torus';

export type PointerMode = 'attract' | 'repel' | 'off';

export const FIELD_MODE_INDEX: Record<FieldMode, number> = {
  curl: 0,
  galaxy: 1,
  torus: 2,
};

export const POINTER_MODE_SIGN: Record<PointerMode, number> = {
  attract: 1,
  repel: -1,
  off: 0,
};

export interface ParticleParams {
  count: number;
  fieldMode: FieldMode;
  timeScale: number;
  fieldStrength: number;
  noiseScale: number;
  flowSpeed: number;
  centerGravity: number;
  damping: number;
  boundsRadius: number;
  particleSize: number;
  colorSlow: string;
  colorMid: string;
  colorFast: string;
  pointerMode: PointerMode;
  pointerRadius: number;
  pointerStrength: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
}

export const DEFAULT_PARTICLE_PARAMS: ParticleParams = {
  count: 300_000,
  fieldMode: 'curl',
  timeScale: 1.0,
  fieldStrength: 2.8,
  noiseScale: 0.36,
  flowSpeed: 0.18,
  centerGravity: 0.72,
  damping: 0.965,
  boundsRadius: 9.5,
  particleSize: 0.036,
  colorSlow: '#1d4ed8',
  colorMid: '#06b6d4',
  colorFast: '#fbbf24',
  pointerMode: 'attract',
  pointerRadius: 3.2,
  pointerStrength: 18.0,
  bloomEnabled: true,
  bloomStrength: 0.34,
  bloomRadius: 0.45,
  bloomThreshold: 0.32,
};
