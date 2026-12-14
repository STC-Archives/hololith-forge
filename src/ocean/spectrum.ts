// World units are metres and seconds. The three tiles overlap in *frequency*,
// with complementary power weights, so no band of waves is counted twice.
export const LENGTHS = [228, 33, 4.8] as const;
export const GRAVITY = 9.81;
const TAU = 2 * Math.PI;

/** Precompute the time- and wind-independent part of the Phillips spectrum. */
export function makeSpectrum(size: number) {
  const count = size * size * LENGTHS.length;
  const modes = new Float32Array(count * 4);
  const seeds = new Float32Array(count * 4);
  // A stable sea state when changing weather, resetting or comparing solvers.
  let seed = 137;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const cutoff = (k: number, length: number) => {
    const x = Math.min(1, Math.max(0, (k * length / (Math.PI * size) - 0.36) / 0.48));
    return 1 - x * x * (3 - 2 * x);
  };

  LENGTHS.forEach((length, layer) => {
    const dk = TAU / length;
    const offset = layer * size * size;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const kx = (x < size / 2 ? x : x - size) * dk;
        const kz = (y < size / 2 ? y : y - size) * dk;
        const k = Math.hypot(kx, kz);
        if (k === 0 || x === size / 2 || y === size / 2) continue;
        const power = cutoff(k, length) * (layer === 0 ? 1 : 1 - cutoff(k, LENGTHS[layer - 1]));
        if (power <= 0) continue;
        const i = 4 * (offset + y * size + x);
        const neg = 4 * (offset + (size - y) % size * size + (size - x) % size);
        modes[i] = kx / k;
        modes[i + 1] = kz / k;
        modes[i + 2] = Math.sqrt(GRAVITY * k);
        modes[i + 3] = -0.5 * (GRAVITY / k) ** 2;

        // Box–Muller Gaussian × sqrt(P(k)/2) Δk. Coefficients already have
        // Fourier-series units, so the inverse butterflies are unnormalised.
        const amplitude = Math.sqrt(-0.00245 * power * Math.log(random())) * dk
          * Math.exp(-0.5 * (k * 0.042) ** 2) / (k * k);
        const phi = TAU * random();
        seeds[i] = amplitude * Math.cos(phi);
        seeds[i + 1] = amplitude * Math.sin(phi);
        // Put conj(h₀(-k)) beside h₀(k) to avoid a scattered read every frame.
        seeds[neg + 2] = seeds[i];
        seeds[neg + 3] = -seeds[i + 1];
      }
    }
  });
  return { modes, seeds };
}

export interface SeaState {
  speed: number;
  direction: number;
  chop: number;
}

export function windVector(degrees: number) {
  const angle = degrees * Math.PI / 180;
  return { x: Math.sin(angle), z: -Math.cos(angle) };
}
