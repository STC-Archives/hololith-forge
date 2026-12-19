export const EARTH_RADIUS_KM = 6371;
export const AURORA_BASE_KM = 95;
export const AURORA_TOP_KM = 305;
export const AIRGLOW_ALT_KM = 91;

export type AuroraPreset = 'substorm' | 'corona' | 'airglow';

export interface AuroraParams {
  preset: AuroraPreset;
  azimuth: number;
  elevation: number;
  fov: number;
  intensity: number;
  activity: number;
  speed: number;
  curtains: number;
  airglow: boolean;
  airglowPower: number;
  reflection: boolean;
  glare: number;
  stars: number;
  steps: number;
  palette: number;
}

export const presetValues: Record<
  AuroraPreset,
  Pick<AuroraParams, 'elevation' | 'azimuth' | 'fov' | 'intensity' | 'activity' | 'speed' | 'curtains' | 'airglowPower' | 'glare' | 'palette'>
> = {
  substorm: {
    elevation: 16, azimuth: 0, fov: 56,
    intensity: 1.35, activity: 1.15, speed: 1.0, curtains: 1.0,
    airglowPower: 0.65, glare: 0.34, palette: 0,
  },
  corona: {
    elevation: 62, azimuth: 0.25, fov: 66,
    intensity: 1.5, activity: 1.45, speed: 1.25, curtains: 1.2,
    airglowPower: 0.45, glare: 0.38, palette: 0,
  },
  airglow: {
    elevation: 10, azimuth: -0.35, fov: 60,
    intensity: 0.72, activity: 0.65, speed: 0.75, curtains: 0.75,
    airglowPower: 1.55, glare: 0.28, palette: 2,
  },
};

export function defaults(preset: AuroraPreset): AuroraParams {
  return {
    preset,
    ...presetValues[preset],
    airglow: true,
    reflection: true,
    stars: 1.0,
    steps: 36,
  };
}

/**
 * Exact distance (km) from a sea-level observer on a spherical Earth to an
 * atmospheric shell at `altitudeKm` along a ray with vertical component `sinElev >= 0`.
 */
export function shellDistance(sinElev: number, altitudeKm: number, radiusKm = EARTH_RADIUS_KM): number {
  const s = Math.max(0, Math.min(1, sinElev));
  const rs = radiusKm * s;
  return -rs + Math.sqrt(rs * rs + 2 * radiusKm * altitudeKm + altitudeKm * altitudeKm);
}

/**
 * Relative optical path length (van Rhijn factor) through a thin spherical shell
 * compared to looking straight at zenith (sinElev = 1).
 */
export function limbPathFactor(sinElev: number, baseKm = AURORA_BASE_KM, topKm = AURORA_TOP_KM): number {
  const path = shellDistance(sinElev, topKm) - shellDistance(sinElev, baseKm);
  return path / (topKm - baseKm);
}

/**
 * Physically inspired vertical emission weights for the three primary auroral transitions:
 * - n2: N2+ 427.8 nm violet-magenta lower border (~98 km)
 * - oGreen: O(1S) 557.7 nm emerald green main curtain (~122 km)
 * - oRed: O(1D) 630.0 nm crimson upper canopy (~215 km)
 */
export function spectralWeights(altitudeKm: number): { n2: number; oGreen: number; oRed: number } {
  const gauss = (h: number, mu: number, sigma: number) => {
    const z = (h - mu) / sigma;
    return Math.exp(-0.5 * z * z);
  };
  // Asymmetric sharper bottom cutoff (collisional quenching below ~95 km)
  const quench = altitudeKm <= 92 ? 0 : Math.min(1, (altitudeKm - 92) / 14);
  const n2 = quench * gauss(altitudeKm, 102, 10);
  const oGreen = quench * (gauss(altitudeKm, 124, 24) + 0.35 * gauss(altitudeKm, 152, 34));
  const oRed = quench * gauss(altitudeKm, 218, 48);
  return { n2, oGreen, oRed };
}
