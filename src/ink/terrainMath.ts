import * as THREE from 'three/webgpu';

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Periodic noise allows the same small texture to be used for pigment, mist and
// water at different world scales, without a procedural noise loop per pixel.
export function createWashTexture() {
  const size = 512;
  const pixels = new Uint8Array(size * size * 4);
  const rng = randomStream(5319);
  const field = new Float32Array(size * size);
  const fade = (x: number) => x * x * (3 - 2 * x);
  const byte = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255);
  for (let octave = 0; octave < 7; octave++) {
    const n = 8 << octave;
    const noise = Float32Array.from({ length: n * n }, () => rng() - 0.5);
    const mask = n - 1;
    const weight = 0.66 * 0.68 ** octave;
    for (let y = 0; y < size; y++) {
      const v = y * n / size;
      const j = Math.floor(v) * n;
      const k = (j + n) % (n * n);
      const fy = fade(v % 1);
      for (let x = 0; x < size; x++) {
        const u = x * n / size;
        const a = Math.floor(u);
        const b = (a + 1) & mask;
        const fx = fade(u % 1);
        const lo = noise[j + a] * (1 - fx) + noise[j + b] * fx;
        const hi = noise[k + a] * (1 - fx) + noise[k + b] * fx;
        const value = lo * (1 - fy) + hi * fy;
        const i = y * size + x;
        field[i] += value * weight;
        if (octave === 1) pixels[i * 4 + 1] = byte(0.5 + value);
        if (octave === 4) pixels[i * 4 + 2] = byte(0.5 + value);
        if (octave === 6) {
          pixels[i * 4] = byte(0.5 + field[i]);
          pixels[i * 4 + 3] = byte(0.5 + value);
        }
      }
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export interface TreeSite {
  x: number;
  y: number;
  z: number;
  size: number;
}

type Peak = [x: number, z: number, height: number, width: number, depth: number, lean: number];

// Separate overlapping spurs keep the valley open. Width and depth are radii.
// The main massif rises off centre, with a much lower saddle under the sun.
const massifs: Peak[] = [
  [-19, -40, 22.6, 9, 9, 1.9], [-25, -38, 19.7, 6.2, 7, 0.1],
  [-14.6, -36, 17.9, 5, 6, -1.1], [-12.1, -34, 14.1, 4.9, 5, 1.7],
  [-8.1, -32, 11.3, 3.4, 4.4, 0.3], [-5.6, -35, 8, 3.7, 5, -0.8],
  [-30, -33, 14.5, 9, 6, -2.6], [-38, -43, 18.3, 8, 10, 3.7],
  [-19, -26, 12.4, 7.7, 7, 2.2], [-14.7, -22, 9.6, 5.2, 5.5, 1.9],
  [-21.8, -15, 11, 6.5, 6.7, -1.8], [-31, -15, 8.5, 9, 6, 0.6],
  [32, -45, 20.7, 9.3, 8.3, -1], [40, -42, 23, 9.6, 7.5, 0.7],
  [25.5, -43, 15.9, 7.4, 9, 0.2], [21, -47, 12.9, 5, 6.7, -1.5],
  [17, -50, 9.4, 6.5, 5.2, -1.6], [11, -53, 7.7, 6.5, 8, -2.3],
  [29, -31, 13.8, 8.5, 7, -0.2], [23, -28, 10.8, 6.4, 5, -1.7],
  [19, -22, 7.8, 6.8, 5.7, 0.9], [34, -12, 16, 8.4, 7, 2],
  [25.8, -10, 11.6, 8.6, 8, 2.3], [21.3, -6, 7.8, 5.8, 5, -0.6],
  [-36, 1, 12, 10, 9, 1], [-24, 0, 7.6, 5.5, 5.5, -1.3],
  [-17, -4, 6.5, 6.8, 5.3, -2.3], [-10.4, -8, 3.3, 7.8, 4.1, -2.4],
  [-7.4, -15, 2.2, 5.1, 3.3, 0.5], [3.7, -34, 2.6, 6.5, 5, 0.5],
];

export function buildLandscape() {
  const rng = randomStream(3105);
  const trees: TreeSite[] = [];
  const grass: TreeSite[] = [];
  const botany = randomStream(951);
  const positions: number[] = [];
  const indices: number[] = [];
  const grooves: number[] = [];

  // A cliff is lofted along its own leaning spine. Low frequency folds run
  // the full height, small shelves break across them. Close the top with a
  // single apex rather than a degenerate ring of coincident vertices.
  function rock([x, z, h, rx, rz, lean]: Peak, sides: number, rows: number, kind: 'peak' | 'bank' | 'stone', plant = false) {
    const start = grooves.length;
    const a = rng() * 6.28, b = rng() * 6.28, c = rng() * 6.28;
    const cliff = kind === 'peak';
    const crown = cliff ? 0.24 + 0.39 * rng() : 0.29 + 0.29 * rng();
    const taper = cliff ? 0.25 + 0.5 * rng() : kind === 'bank' ? 0.43 : 0.13;
    const bottom = Math.min(h * 0.65, 0.95);
    const roughness = kind === 'bank' ? 0.86 : 1.07;

    for (let i = 0; i < rows; i++) {
      const t = Math.sin(i / rows * Math.PI * 0.5);
      const cx = x + t * lean + Math.sin(t * 8 + c) * rx * 0.042;
      const cz = z + Math.sin(t * 5 + a) * rz * 0.08;
      const profile = (1 - taper * t) * (1 - t ** (cliff ? 3 : 2)) ** crown;
      const summit = cliff ? 1 + 0.11 * Math.sin(15 * t + b) + 0.046 * Math.sin(31 * t + a) : 1;
      const ledge = 0.029 * Math.sin(t * 34 + a) + 0.014 * Math.cos(t * 94 + b);
      for (let j = 0; j < sides; j++) {
        const phi = 2 * Math.PI * j / sides;
        const u = phi + 0.17 * t + Math.sin(t * 9 + phi * 4) * 0.025;
        const fold = 0.14 * Math.sin(3 * u + b) + 0.104 * Math.cos(5 * u + a + t * 3)
          + 0.085 * Math.sin(9 * u + c - t * 2) - 0.09 * Math.abs(Math.cos(13 * u + a));
        const crack = Math.max(0, Math.cos(17 * u + b + Math.sin(t * 11 + c))) ** 4;
        const cut = (fold + ledge - 0.068 * crack + (rng() - 0.5) * 0.055) * roughness;
        const radius = profile * (1 + cut) * summit;
        const px = cx + rx * radius * Math.cos(phi);
        const pz = cz + rz * radius * Math.sin(phi);
        const py = t * (h + bottom) - bottom + h * (0.08 * fold + (rng() - 0.5) * 0.015) * profile;
        positions.push(px, py, pz);
        grooves.push(Math.min(1, Math.max(0, 0.45 + 1.7 * fold - 0.35 * crack + rng() * 0.16)));
        const index = start + i * sides + j;
        const next = start + i * sides + (j + 1) % sides;
        if (i > 0) indices.push(index - sides, index, next, index - sides, next, next - sides);

        if (!cliff && py > 0.04 && pz > -10 && t > 0.4 && t < 0.94 && botany() < 0.038) {
          grass.push({ x: px, y: py - 0.04, z: pz, size: 0.09 + botany() ** 2 * 0.36 });
        }

        // Plant directly on generated vertices so roots follow individual crags.
        if (plant && py > 0.15 && Math.sin(phi) > -0.45 && rng() < (cliff ? 0.005 : 0.032)) {
          const size = (cliff ? 0.24 : 0.44) + rng() ** 2 * (cliff ? 0.78 : 1.08);
          // Embed the base slightly towards the spine, especially on steep faces.
          const inset = Math.min(0.085, size * 0.082 / rx);
          trees.push({ x: px + (cx - px) * inset, y: py - size * 0.14, z: pz + (cz - pz) * inset, size });
        }
      }
    }
    const tip = grooves.length;
    positions.push(x + lean, h, z + Math.sin(5 + a) * rz * 0.08);
    grooves.push(0.58);
    for (let j = 0; j < sides; j++) {
      indices.push(tip - sides + j, tip, tip - sides + (j + 1) % sides);
    }
  }

  // Progressively coarser geometry in the two most distant washes.
  for (let layer = 0; layer < 2; layer++) {
    for (let x = -145; x <= 145; x += 6 + rng() * 7) {
      const z = -68 - layer * 47 - rng() * 16;
      const saddle = Math.min(1, Math.abs(x - 7) / 35);
      const h = 5 + layer * 3 + rng() * 9 + saddle * (10 + rng() * 10);
      rock([x, z, h, 7 + rng() * 12, 8 + rng() * 10, rng() * 10 - 5], 22, 13, 'peak');
    }
  }

  for (const p of massifs) {
    const [x, z, h, rx, rz, lean] = p;
    const tall = h > 7;
    rock(p, 68, 39, tall ? 'peak' : 'bank', true);
    if (tall) {
      // Buttresses share the parent peak's direction, without identical tops.
      for (let j = 0; j < 4; j++) {
        const angle = 0.19 + j * 0.88 + rng() * 0.4;
        const scale = 0.28 + rng() * 0.58;
        rock([x + Math.cos(angle) * rx * 0.69, z + Math.sin(angle) * rz * 0.63,
          h * scale, rx * (0.2 + rng() * 0.28), rz * 0.44, lean * scale], 28, 21, 'peak', true);
      }
    }
  }

  // Broken summits and narrow columns silhouetted against the saddle.
  for (const peak of [
    [-17.9, -39, 21.8, 3.2, 3.6, 2.8], [-22.1, -40, 21.1, 3, 4, 1.1],
    [-13.2, -37, 18.7, 2.2, 3.1, -1.5], [-7.3, -34, 12.9, 2.7, 3, -0.8],
    [19.7, -42, 12.6, 2.9, 4.4, -1.3], [28.3, -44, 19.5, 3.1, 4, 2.1],
    [6.3, -68, 6.5, 5.4, 6, 0.4], [-3, -68, 10.1, 7, 6, 1.3],
  ] satisfies Peak[]) rock(peak, 31, 24, 'peak', true);

  const bankStart = indices.length;
  // River bends and a rock plinth for the pagoda, followed by the near banks.
  rock([13.4, -8.6, 2.55, 8.1, 5.0, -1.5], 54, 18, 'bank', true);
  rock([10.9, -8, 2.72, 2.85, 2.5, 0.1], 36, 14, 'bank');
  rock([17, -1.5, 3.3, 5.8, 4.3, 0.2], 46, 19, 'bank', true);
  rock([-10.8, 3, 2.1, 5.2, 3.4, -0.2], 40, 15, 'bank', true);
  rock([-10.6, 15.8, 1.85, 6.1, 3.6, -0.4], 52, 18, 'bank');
  rock([12.6, 14.7, 1.4, 5.8, 3.5, 0.2], 46, 16, 'bank');
  for (const [x, z, width, depth, size] of [
    [-8.8, 17, 4.2, 2.3, 1.1], [10.2, 15, 4.1, 2, 0.83],
    [-11, 4, 6.3, 2.5, 0.73], [11.9, -5.8, 7.5, 2.3, 0.8],
    [-7.6, -7, 6.2, 2, 0.43], [3.5, -31, 5.6, 2, 0.54],
  ]) {
    for (let i = 0; i < 50; i++) {
      const s = (0.08 + rng() ** 2 * 0.95) * size;
      const px = x + (rng() * 2 - 1) * width;
      const pz = z + (rng() * 2 - 1) * depth;
      rock([px, pz, s * (0.35 + rng() * 0.8), s * (0.75 + rng()), s, rng() * s * 0.4], 12, 6, 'stone');
    }
  }
  rock([-6.75, 16.55, 1.4, 1.8, 1.55, 0.1], 29, 12, 'stone');

  // Outcrops just below the temple interrupt the long bank and make a
  // stepped transition down to the water.
  for (const ledge of [
    [7.4, -5.7, 1.48, 1.53, 1.36, -0.3], [8.7, -5.1, 1.77, 1.7, 1.5, 0.32],
    [10.7, -4.3, 1.38, 2.1, 1.4, 0.19], [12.4, -4.1, 1.18, 1.56, 1.41, 0.22],
    [5.9, -5.5, 0.65, 1.39, 1.1, 0.2], [6.6, -4.3, 0.47, 1.3, 1, 0.1],
    [-6.9, 5.3, 0.92, 1.32, 1, -0.4], [-6.1, 5.6, 0.54, 1.1, 1, 0.16],
  ] satisfies Peak[]) rock(ledge, 20, 10, 'stone');

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('groove', new THREE.Float32BufferAttribute(grooves, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Only the near-bank triangles are relevant for these chosen landmarks.
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const point = new THREE.Vector3();
  function onBank(x: number, z: number, size: number): TreeSite {
    ray.origin.set(x, 10, z);
    let y = 0;
    for (let i = bankStart; i < indices.length; i += 3) {
      const ax = positions[indices[i] * 3], bx = positions[indices[i + 1] * 3], cx = positions[indices[i + 2] * 3];
      if (x < Math.min(ax, bx, cx) || x > Math.max(ax, bx, cx)) continue;
      a.fromArray(positions, indices[i] * 3);
      b.fromArray(positions, indices[i + 1] * 3);
      c.fromArray(positions, indices[i + 2] * 3);
      if (ray.intersectTriangle(a, b, c, true, point)) y = Math.max(y, point.y);
    }
    return { x, z, y: y - size * 0.04, size };
  }
  const hero = onBank(-6.65, 16.45, 4.45);
  for (const [x, z, h] of [
    [-7.9, 15.3, 2.9], [9.4, 14.7, 2.4], [8.05, -7.9, 2.12], [13.4, -8, 2.84],
    [7.1, -7.5, 1.74], [-7.7, 2.9, 2.25], [7.22, -5.7, 1.15], [8.66, -5.3, 1.24],
    [14.3, -6.9, 2.04], [12.9, -5.63, 1.7], [-7.06, 5.04, 1.34],
  ]) trees.push(onBank(x, z, h));
  // Fringe the shallow water near both edges rather than covering the channel.
  for (const [x, z, size] of [
    [-5.4, 18.3, 1.12], [-4.35, 17.1, 0.78], [6.65, 16.36, 1.16],
    [5.91, 15.47, 0.56], [6.6, -2.7, 0.55], [-6.0, 6.28, 0.46],
  ]) {
    for (let i = 0; i < 9; i++) {
      grass.push({ x: x + botany() * 0.98 - 0.49, y: -0.02, z: z + botany() * 0.55,
        size: size * (0.52 + 0.72 * botany()) });
    }
  }
  return { geometry, trees, hero, grass };
}
