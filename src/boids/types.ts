export type PointerBehavior = 'predator' | 'food' | 'off';

export interface BoidsParams {
  count: number;
  perceptionRadius: number;
  separationRadius: number;
  separationWeight: number;
  alignmentWeight: number;
  cohesionWeight: number;
  maxSpeed: number;
  minSpeed: number;
  maxForce: number;
  boidScale: number;
  pointerBehavior: PointerBehavior;
  pointerRadius: number;
  pointerStrength: number;
  autoRotate: boolean;
}

export const DEFAULT_BOIDS_PARAMS: BoidsParams = {
  count: 12_000,
  perceptionRadius: 1.55,
  separationRadius: 0.62,
  separationWeight: 2.35,
  alignmentWeight: 1.45,
  cohesionWeight: 1.15,
  maxSpeed: 6.2,
  minSpeed: 2.4,
  maxForce: 9.5,
  boidScale: 0.145,
  pointerBehavior: 'predator',
  pointerRadius: 4.5,
  pointerStrength: 24.0,
  autoRotate: true,
};
