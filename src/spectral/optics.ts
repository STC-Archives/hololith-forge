export type SpectralPreset = 'prism' | 'lens' | 'gem';

export const CAUSTIC_RES = 512;
export const PHOTON_COUNT = 32768;
export const BEAM_WAVELENGTHS = 28;
export const CAUSTIC_SCALE = 1024;
export const TABLE_HALF_X = 4.2;
export const TABLE_HALF_Z = 2.8;

export interface OpticalMaterial {
  baseIor: number;
  dispersionB: number;
  label: string;
}

export const OPTICAL_MATERIALS: Record<SpectralPreset, OpticalMaterial> = {
  prism: { baseIor: 1.52, dispersionB: 0.026, label: 'SF11 燧石棱镜' },
  lens: { baseIor: 1.50, dispersionB: 0.022, label: '色散水晶球' },
  gem: { baseIor: 2.12, dispersionB: 0.036, label: '高色散锆钻' },
};

/** Cauchy dispersion formula n(lambda) = A + B * scale / (lambda_um^2). */
export function cauchyIOR(lambdaNm: number, baseA: number, dispersionB: number, scale = 1.0): number {
  const um = Math.max(0.32, lambdaNm * 0.001);
  return baseA + (dispersionB * scale) / (um * um);
}

/** Wyman et al. (2013) analytic fit to CIE 1931 color matching functions -> linear sRGB. */
export function wavelengthToLinearRGB(lambdaNm: number): [number, number, number] {
  const w = lambdaNm;
  const x1 = (w - 442.0) * (w < 442.0 ? 0.0624 : 0.0374);
  const x2 = (w - 599.8) * (w < 599.8 ? 0.0264 : 0.0323);
  const x3 = (w - 501.1) * (w < 501.1 ? 0.0490 : 0.0382);
  const x = 0.362 * Math.exp(-0.5 * x1 * x1) + 1.056 * Math.exp(-0.5 * x2 * x2) - 0.065 * Math.exp(-0.5 * x3 * x3);

  const y1 = (w - 568.8) * (w < 568.8 ? 0.0213 : 0.0247);
  const y2 = (w - 530.9) * (w < 530.9 ? 0.0613 : 0.0322);
  const y = 0.821 * Math.exp(-0.5 * y1 * y1) + 0.286 * Math.exp(-0.5 * y2 * y2);

  const z1 = (w - 437.0) * (w < 437.0 ? 0.0845 : 0.0278);
  const z2 = (w - 459.0) * (w < 459.0 ? 0.0385 : 0.0725);
  const z = 1.217 * Math.exp(-0.5 * z1 * z1) + 0.681 * Math.exp(-0.5 * z2 * z2);

  // XYZ to linear sRGB (D65)
  const r = Math.max(0, 3.2406 * x - 1.5372 * y - 0.4986 * z);
  const g = Math.max(0, -0.9689 * x + 1.8758 * y + 0.0415 * z);
  const b = Math.max(0, 0.0557 * x - 0.2040 * y + 1.0570 * z);
  return [r, g, b];
}

export function normalize3(v: readonly [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Exact Snell refraction. Returns null on total internal reflection (TIR). */
export function snellRefract(
  dir: readonly [number, number, number],
  normal: readonly [number, number, number],
  eta: number,
): [number, number, number] | null {
  const cosI = -dot3(normal, dir);
  const sin2T = eta * eta * (1 - cosI * cosI);
  if (sin2T > 1) return null;
  const cosT = Math.sqrt(1 - sin2T);
  const k = eta * cosI - cosT;
  return normalize3([
    eta * dir[0] + k * normal[0],
    eta * dir[1] + k * normal[1],
    eta * dir[2] + k * normal[2],
  ]);
}

/** Exact unpolarized dielectric Fresnel reflectance. */
export function fresnelDielectric(cosI: number, etaI: number, etaT: number): number {
  const ci = Math.min(1, Math.max(0, Math.abs(cosI)));
  const sinT = (etaI / etaT) * Math.sqrt(Math.max(0, 1 - ci * ci));
  if (sinT >= 1) return 1;
  const ct = Math.sqrt(Math.max(0, 1 - sinT * sinT));
  const rs = (etaI * ci - etaT * ct) / (etaI * ci + etaT * ct);
  const rp = (etaT * ci - etaI * ct) / (etaT * ci + etaI * ct);
  return 0.5 * (rs * rs + rp * rp);
}

/** Analytic deviation angle through a triangular prism of apex angle A (radians). */
export function prismDeviationAngle(apexRad: number, incRad: number, ior: number): number | null {
  const sinR1 = Math.sin(incRad) / ior;
  if (Math.abs(sinR1) >= 1) return null;
  const r1 = Math.asin(sinR1);
  const r2 = apexRad - r1;
  const sinT2 = ior * Math.sin(r2);
  if (Math.abs(sinT2) >= 1) return null;
  const t2 = Math.asin(sinT2);
  return incRad + t2 - apexRad;
}
