// Each level trades a 2× coarser probe lattice for 4× more directions.
// A texel averages four rays. All atlases therefore have the same dimensions.
export const LEVELS = 5;

export function cascadeLayout(width: number, height: number) {
  if (width % (1 << LEVELS) || height % (1 << LEVELS)) throw new Error('Misaligned probe grid');
  return Array.from({ length: LEVELS }, (_, level) => {
    const side = 1 << level;
    const bins = side ** 2;
    return {
      side, bins, probesX: width / (2 * side), probesY: height / (2 * side),
      near: (bins - 1) * 4 / 3, far: (4 * bins - 1) * 4 / 3,
    };
  });
}

export function mapSize(width: number, height: number, resolution: number) {
  const scale = resolution / Math.max(width, height);
  const align = (n: number) => Math.max(64, Math.round(n * scale / 32) * 32);
  return [align(width), align(height)] as const;
}

// The maximum diffuse albedo in the shader is 0.78. Bound the last
// bounce's relative contribution before retiring a stationary light field.
export function feedbackSteps(bounce: number) {
  return bounce<=0 ? 1 : 1+Math.ceil(Math.log(.0003)/Math.log(.78*bounce));
}
