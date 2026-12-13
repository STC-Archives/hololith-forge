export type FluidPointerMode = 'vortex' | 'push' | 'pull' | 'off';

export interface FluidParams {
  count: number;
  gravity: number;
  targetDensity: number;
  pressureStiffness: number;
  nearPressure: number;
  viscosity: number;
  damping: number;
  waveMaker: boolean;
  waveSpeed: number;
  waveAmplitude: number;
  dropletSize: number;
  pointerMode: FluidPointerMode;
  pointerRadius: number;
  pointerStrength: number;
}

export const DEFAULT_FLUID_PARAMS: FluidParams = {
  count: 12_000,
  gravity: 14.5,
  targetDensity: 12.0,
  pressureStiffness: 24.0,
  nearPressure: 36.0,
  viscosity: 0.42,
  damping: 0.45,
  waveMaker: true,
  waveSpeed: 1.8,
  waveAmplitude: 1.15,
  dropletSize: 0.28,
  pointerMode: 'vortex',
  pointerRadius: 2.2,
  pointerStrength: 34.0,
};
