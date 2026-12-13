export type ClothPinMode = 'corners' | 'topEdge' | 'fourCorners' | 'free';

export const CLOTH_PIN_INDEX: Record<ClothPinMode, number> = {
  corners: 0,
  topEdge: 1,
  fourCorners: 2,
  free: 3,
};

export interface ClothParams {
  pinMode: ClothPinMode;
  gravity: number;
  windStrength: number;
  windTurbulence: number;
  stiffness: number;
  damping: number;
  sphereEnabled: boolean;
  sphereAutoOrbit: boolean;
  sphereRadius: number;
  wireframe: boolean;
  colorPrimary: string;
  colorSecondary: string;
}

export const DEFAULT_CLOTH_PARAMS: ClothParams = {
  pinMode: 'corners',
  gravity: 7.2,
  windStrength: 4.5,
  windTurbulence: 0.75,
  stiffness: 0.96,
  damping: 0.988,
  sphereEnabled: true,
  sphereAutoOrbit: true,
  sphereRadius: 1.35,
  wireframe: false,
  colorPrimary: '#0ea5e9',
  colorSecondary: '#a855f7',
};
