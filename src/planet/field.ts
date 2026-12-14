import * as THREE from 'three/webgpu';
import { float, mix, smoothstep, texture3D, vec3 } from 'three/tsl';
import { MAX_HEIGHT } from './tiles';

export type Scalar = THREE.Node<'float'>;
export type Vector = THREE.Node<'vec3'>;

// A repeatable volume of independent lattice values. Hardware trilinear
// interpolation supplies 3D value noise on both render backends.
export function createLattice() {
  const size = 64;
  const pixels = new Uint8Array(size ** 3 * 4);
  let bits = 0x57a71e;
  for (let i = 0; i < pixels.length; i++) {
    bits ^= bits << 13;
    bits ^= bits >>> 17;
    bits ^= bits << 5;
    pixels[i] = bits >>> 24;
  }
  const volume = new THREE.Data3DTexture(pixels, size, size, size);
  volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
  volume.magFilter = volume.minFilter = THREE.LinearFilter;
  volume.needsUpdate = true;
  return {
    sample: (p: Vector) => texture3D(volume, p.add(0.5).div(size), 0),
    dispose: () => volume.dispose(),
  };
}

export type Noise = ReturnType<typeof createLattice>['sample'];

// Orthonormal octave rotation keeps lattice axes out of long mountain ranges.
function rotate(p: Vector) {
  return vec3(p.dot(vec3(0, 0.8, 0.6)), p.dot(vec3(-0.8, 0.36, -0.48)), p.dot(vec3(-0.6, -0.48, 0.64)));
}

// Low-frequency domain warps amplify even small errors in the hardware's
// interpolation weights. Interpolate their eight corners in shader precision.
function continuous(noise: Noise, p: Vector) {
  const cell = p.floor(), f = smoothstep(0, 1, p.fract());
  const slice = (z: number) => {
    const row = (y: number) => mix(
      noise(cell.add(vec3(0, y, z))), noise(cell.add(vec3(1, y, z))), f.x,
    );
    return mix(row(0), row(1), f.y);
  };
  return mix(slice(0), slice(1), f.z);
}

export function terrainField(
  noise: Noise, normal: Vector, offset: Vector, footprint: Scalar, sea: Scalar, relief: Scalar,
) {
  const base = normal.mul(2.38).add(offset);
  const warped = base.add(continuous(noise, base.mul(1.32)).xyz.sub(0.5).mul(0.79));
  const p = warped.add(continuous(noise, warped.mul(3.1)).xyz.sub(0.5).mul(0.32))
    .add(continuous(noise, warped.mul(8.7)).xyz.sub(0.5).mul(0.096));
  const continental = continuous(noise, p);
  let coast = continental.x.sub(0.5);
  let ridge: Scalar = float(0), weight: Scalar = float(1);
  let q = p;
  for (let i = 1; i <= 10; i++) {
    q = rotate(q).mul(2.03).add(vec3(3.3, 7.1, 1.7));
    const layer = i < 7 ? continuous(noise, q) : noise(q);
    const visible = smoothstep(0.32, 1.65, footprint.mul(2.38 * 2.03 ** i)).oneMinus();
    coast = coast.add(layer.r.sub(0.5).mul(0.56 ** i).mul(visible));
    // Successive ridges live mainly on the shoulders of larger ones.
    const spine = layer.g.sub(0.5).abs().mul(2.75).oneMinus().max(0).pow(2.4);
    if (i >= 2) {
      const fold = spine.mul(weight);
      ridge = ridge.add(fold.mul(0.49 ** (i - 2)).mul(visible));
      weight = fold.mul(1.5).add(0.2).min(1);
    }
  }
  const elevation = coast.sub(sea);
  const range = smoothstep(0.28, 0.72, continental.b.add(ridge.mul(0.08)));
  const mountains = ridge.mul(range.mul(0.74).add(0.15)).mul(smoothstep(0, 0.16, elevation));
  const h = elevation.max(0).mul(0.4).add(mountains.mul(0.54));
  const height = h.mul(relief).clamp(0, 1).mul(MAX_HEIGHT);
  return { height, elevation, mountains, rock: continental.g };
}

export function cloudField(noise: Noise, n: Vector, seconds: Scalar, coverage: Scalar) {
  const phase = seconds.mul(0.017);
  const p = vec3(n.x.mul(phase.cos()).add(n.z.mul(phase.sin())), n.y,
    n.z.mul(phase.cos()).sub(n.x.mul(phase.sin()))).mul(vec3(3.1, 4.7, 3.1));
  const wind = vec3(phase.mul(0.61), phase.mul(0.21), 0);
  const current = noise(p.mul(0.68).add(wind));
  // Curl the flow around a moving pressure centre to form spiral cloud bands.
  const center = vec3(-1.38, 0.78, 2.71);
  const d = p.sub(center);
  const angle = d.dot(d).mul(-1.8).exp().mul(4.2);
  const swirl = vec3(d.x.mul(angle.cos()).sub(d.y.mul(angle.sin())),
    d.y.mul(angle.cos()).add(d.x.mul(angle.sin())), d.z).add(center);
  const warp = swirl.add(current.xyz.sub(0.5).mul(1.15));
  const fine = warp.add(noise(warp.mul(3.4)).xyz.sub(0.5).mul(0.27));
  let density = noise(fine).a.sub(0.5);
  for (let i = 1; i <= 7; i++) {
    density = density.add(noise(fine.mul(2.07 ** i)).b.sub(0.5).mul(0.63 ** i));
  }
  const weather = density.add(coverage.sub(0.5).mul(0.83));
  const wisps = smoothstep(-0.1, 0.35, weather).mul(0.38);
  return mix(wisps, float(1), smoothstep(0.1, 0.42, weather)).mul(coverage.mul(5).min(1));
}
