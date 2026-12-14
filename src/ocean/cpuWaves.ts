import * as THREE from 'three/webgpu';
import { LENGTHS, makeSpectrum, windVector, type SeaState } from './spectrum';

// WebGL2 fallback. Same complex packing and Fourier series as the WebGPU path,
// on smaller tiles, with a reusable radix-2 plan and no per-texel allocations.
export function createCpuWaves() {
  const size = 64, area = size * size, count = area * LENGTHS.length;
  const { modes, seeds } = makeSpectrum(size);
  const field = new Float32Array(count * 4);
  const tmp = new Float32Array(count * 4);
  const history = new Float32Array(count);
  const cs = new Float32Array(size / 2), sn = new Float32Array(size / 2);
  for (let i = 0; i < size / 2; i++) {
    cs[i] = Math.cos(2 * Math.PI * i / size);
    sn[i] = Math.sin(2 * Math.PI * i / size);
  }

  function inverseRows() {
    let src = field, dst = tmp;
    for (let span = 1; span < size; span *= 2) {
      for (let row = 0; row < count; row += size) {
        for (let lane = 0; lane < size / 2; lane++) {
          const j = lane % span, phase = j * size / (2 * span);
          const a = 4 * (row + lane), b = a + 2 * size;
          const i = 4 * (row + lane * 2 - j), k = i + 4 * span;
          for (let c = 0; c < 4; c += 2) {
            const re = cs[phase] * src[b + c] - sn[phase] * src[b + c + 1];
            const im = cs[phase] * src[b + c + 1] + sn[phase] * src[b + c];
            dst[i + c] = src[a + c] + re;
            dst[i + c + 1] = src[a + c + 1] + im;
            dst[k + c] = src[a + c] - re;
            dst[k + c + 1] = src[a + c + 1] - im;
          }
        }
      }
      [src, dst] = [dst, src];
    }
    // Transpose in place, independently for each frequency band.
    for (let start = 0; start < count; start += area) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < y; x++) {
          const a = 4 * (start + y * size + x), b = 4 * (start + x * size + y);
          for (let j = 0; j < 4; j++) {
            const value = src[a + j];
            src[a + j] = src[b + j];
            src[b + j] = value;
          }
        }
      }
    }
    if (src !== field) field.set(src);
  }

  const offsets = new Uint16Array(count * 4), normals = new Uint16Array(count * 4);
  const displacement = new THREE.DataArrayTexture(offsets, size, size, LENGTHS.length);
  const surface = new THREE.DataArrayTexture(normals, size, size, LENGTHS.length);
  for (const map of [displacement, surface]) {
    map.type = THREE.HalfFloatType;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.minFilter = map.magFilter = THREE.LinearFilter;
  }
  const half = THREE.DataUtils.toHalfFloat;

  return {
    size, displacement, surface,
    update(seconds: number, persistence: number, state: SeaState) {
      const wind = windVector(state.direction);
      const invSpeed4 = 1 / state.speed ** 4;
      for (let i = 0; i < field.length; i += 4) {
        const kx = modes[i], kz = modes[i + 1];
        const align = wind.x * kx + wind.z * kz;
        const amplitude = Math.exp(modes[i + 3] * invSpeed4) * Math.abs(align);
        const a = (align > 0 ? 1 : 0.22) * amplitude, b = (align < 0 ? 1 : 0.22) * amplitude;
        const angle = modes[i + 2] * seconds, c = Math.cos(angle), s = Math.sin(angle);
        const re = a * (seeds[i] * c + seeds[i + 1] * s) + b * (seeds[i + 2] * c - seeds[i + 3] * s);
        const im = a * (seeds[i + 1] * c - seeds[i] * s) + b * (seeds[i + 3] * c + seeds[i + 2] * s);
        field[i] = re;
        field[i + 1] = im;
        field[i + 2] = (-kx * im - kz * re) * state.chop;
        field[i + 3] = (kx * re - kz * im) * state.chop;
      }
      inverseRows();
      inverseRows();

      for (let j = 0; j < count; j++) {
        const x = j % size, y = Math.floor(j / size) % size;
        const i = 4 * j, step = size / (2 * LENGTHS[Math.floor(j / area)]);
        const r = i + 4 * (x === size - 1 ? 1 - size : 1);
        const l = i - 4 * (x === 0 ? 1 - size : 1);
        const u = i + 4 * size * (y === size - 1 ? 1 - size : 1);
        const d = i - 4 * size * (y === 0 ? 1 - size : 1);
        const xx = 1 + (field[r + 2] - field[l + 2]) * step;
        const xz = (field[r + 3] - field[l + 3]) * step;
        const zx = (field[u + 2] - field[d + 2]) * step;
        const zz = 1 + (field[u + 3] - field[d + 3]) * step;
        const xy = (field[r] - field[l]) * step, zy = (field[u] - field[d]) * step;
        const jac = xx * zz - xz * zx;
        history[j] = Math.max(history[j] * persistence, 1 - THREE.MathUtils.smoothstep(jac, 0.26, 0.66));
        offsets[i] = half(field[i + 2]);
        offsets[i + 1] = half(field[i]);
        offsets[i + 2] = half(field[i + 3]);
        normals[i] = half((zy * xz - zz * xy) / Math.max(0.4, jac));
        normals[i + 1] = half((zx * xy - zy * xx) / Math.max(0.4, jac));
        normals[i + 2] = half(jac);
        normals[i + 3] = half(history[j]);
      }
      displacement.needsUpdate = surface.needsUpdate = true;
    },
    dispose() {
      displacement.dispose();
      surface.dispose();
    },
  };
}
