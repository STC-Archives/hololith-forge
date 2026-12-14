import * as THREE from 'three/webgpu';

// A single seamless, mip-filtered tile for cloud density, distortion, the
// cellular breakup of foam and fine spray. Generated once, not per frame.
export function makeNoise() {
  const size = 512;
  const pixels = new Uint8Array(size * size * 4);
  const noise = new Float32Array(size * size);
  let seed = 24;
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    noise[i] = seed / 4294967296;
  }
  const fade = (x: number) => x * x * (3 - 2 * x);
  const { lerp, clamp } = THREE.MathUtils;
  const index = (x: number, y: number, n: number) => ((x + n) % n) + ((y + n) % n) * size;

  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let fbm = 0;
      for (let n = 8, weight = 0.47; n <= 256; n *= 2, weight *= 0.55) {
        const u = (i + 0.5) * n / size, v = (j + 0.5) * n / size;
        const x = Math.floor(u), y = Math.floor(v), ax = fade(u - x), ay = fade(v - y);
        const bottom = lerp(noise[index(x, y, n)], noise[index(x + 1, y, n)], ax);
        const top = lerp(noise[index(x, y + 1, n)], noise[index(x + 1, y + 1, n)], ax);
        fbm += weight * (lerp(bottom, top, ay) - 0.5);
      }
      const u = i / 8, v = j / 8;
      let first = 3, second = 3;
      for (let y = Math.floor(v) - 1; y <= Math.floor(v) + 1; y++) {
        for (let x = Math.floor(u) - 1; x <= Math.floor(u) + 1; x++) {
          const p = index(x, y, 64);
          const d = (x + noise[p] - u) ** 2 + (y + noise[p + 77] - v) ** 2;
          second = Math.min(second, Math.max(first, d));
          first = Math.min(first, d);
        }
      }
      const p = 4 * (j * size + i);
      pixels[p] = clamp(0.5 + fbm * 1.19, 0, 1) * 255;
      pixels[p + 1] = clamp(Math.sqrt(first), 0, 1) * 255;
      pixels[p + 2] = clamp((Math.sqrt(second) - Math.sqrt(first)) * 1.5, 0, 1) * 255;
      pixels[p + 3] = noise[p / 4] * 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
