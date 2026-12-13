import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Vector3 } from 'three/webgpu';

type Point = [number, number, number];
type Detail = 'hero' | 'grove' | 'distant';

// The trunk doubles back under the crown. Each limb forks from an actual
// knot, so the main gesture survives even in the smallest silhouette.
const trunk: Point[] = [
  [0, -0.04, 0], [0.018, 0.08, 0.012], [-0.012, 0.15, -0.008],
  [0.047, 0.21, -0.022], [0.158, 0.29, -0.004], [0.19, 0.35, 0.012],
  [0.165, 0.43, 0.026], [0.139, 0.49, 0.01], [0.166, 0.57, -0.014],
  [0.25, 0.626, -0.032], [0.322, 0.669, -0.016], [0.344, 0.73, 0.012],
  [0.321, 0.79, 0.019], [0.326, 0.837, 0.006], [0.394, 0.89, -0.008],
];
const limbs: [knot: number, thickness: number, spread: number, path: Point[]][] = [
  [5, 0.017, 0.204, [[0.287, 0.404, 0.005], [0.413, 0.391, -0.014], [0.532, 0.429, -0.04], [0.683, 0.419, -0.062], [0.76, 0.468, -0.05], [0.825, 0.492, -0.022]]],
  [7, 0.013, 0.171, [[0.055, 0.535, 0.031], [-0.04, 0.526, 0.05], [-0.129, 0.582, 0.02], [-0.181, 0.606, 0.039]]],
  [6, 0.011, 0.13, [[0.214, 0.476, -0.095], [0.26, 0.479, -0.224], [0.25, 0.525, -0.289]]],
  [9, 0.012, 0.169, [[0.387, 0.616, 0.011], [0.472, 0.641, 0.053], [0.532, 0.635, 0.09], [0.627, 0.682, 0.119]]],
  [8, 0.01, 0.111, [[0.174, 0.628, 0.114], [0.113, 0.639, 0.208], [0.106, 0.682, 0.253]]],
  [11, 0.009, 0.147, [[0.235, 0.742, -0.047], [0.164, 0.782, -0.082], [0.085, 0.799, -0.071]]],
  [12, 0.008, 0.137, [[0.384, 0.816, -0.061], [0.497, 0.806, -0.09], [0.561, 0.846, -0.107]]],
  [13, 0.006, 0.104, [[0.296, 0.865, 0.105], [0.314, 0.888, 0.184]]],
];

export function createPineGeometry(seed: number, detail: Detail): BufferGeometry {
  const hero = detail === 'hero';
  const distant = detail === 'distant';
  const positions: number[] = [];
  const washes: number[] = [];
  const indices: number[] = [];
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const jitter = () => random() * 2 - 1;
  const tau = 2 * Math.PI;
  const lean = hero ? jitter() * 0.045 : -0.18 + jitter() * 0.23;
  const spread = hero ? 1 : 0.62 + random() * 0.45;
  const twist = jitter() * (hero ? 0.06 : 0.31);
  function point([x, y, z]: Point): Vector3 {
    return new Vector3(x * spread + y * lean, y, z + twist * x);
  }
  function vertex(p: Vector3, wash: number) {
    positions.push(p.x, p.y, p.z);
    washes.push(wash);
  }

  // Transport the ring frame along the centre line. Longitudinal grooves
  // stay continuous as the trunk changes direction.
  function wood(knots: Vector3[], radius: number, tip: number, sides: number) {
    const smooth = hero ? knots.length > 2 && radius > 0.005 : !distant && radius > 0.03;
    const path = smooth
      ? new CatmullRomCurve3(knots).getPoints((knots.length - 1) * (hero ? 4 : 2))
      : knots;
    const u = new Vector3(0, 0, 1);
    const v = new Vector3();
    const tangent = new Vector3();
    const p = new Vector3();
    const grooves = Array.from({ length: sides }, () => jitter());
    for (let k = 0; k < path.length; k++) {
      tangent.subVectors(path[Math.min(k + 1, path.length - 1)], path[Math.max(0, k - 1)]).normalize();
      if (Math.abs(tangent.dot(u)) > 0.99) u.set(1, 0, 0);
      v.crossVectors(tangent, u).normalize();
      u.crossVectors(v, tangent);
      const r = tip + (radius - tip) * (1 - k / (path.length - 1)) ** 1.46;
      const start = washes.length;
      for (let j = 0; j < sides; j++) {
        const a = tau * j / sides + k * 0.109;
        const size = r * (1 + 0.15 * grooves[j] + 0.09 * jitter());
        p.copy(path[k]).addScaledVector(u, size * Math.cos(a)).addScaledVector(v, size * Math.sin(a));
        vertex(p, 0.17 + 0.14 * grooves[j] + 0.14 * random());
        if (k === 0) continue;
        const i = start + j;
        const next = start + (j + 1) % sides;
        indices.push(i - sides, next - sides, i, i, next - sides, next);
      }
    }
  }

  // A radial spray of tapered needles. The triangular cross section keeps
  // the tips legible from either side of the river without alpha cards.
  function spray(origin: Vector3, radius: number, wash: number, edge = false) {
    const p = new Vector3();
    const phase = random() * tau;
    for (let i = 0; i < (edge ? 6 : 10); i++) {
      const a = phase + i * 2.4;
      const span = radius * (0.41 + random() * 0.57);
      const w = radius * (0.026 + random() * 0.044);
      const c = Math.cos(a), s = Math.sin(a);
      const n = washes.length;
      vertex(p.set(origin.x + s * w, origin.y, origin.z - c * w), wash);
      vertex(p.set(origin.x - s * w, origin.y, origin.z + c * w), wash);
      vertex(p.set(origin.x - c * w, origin.y + w, origin.z - s * w), wash);
      const rise = edge ? jitter() * 0.44 : 0.09 + 0.65 * random();
      vertex(p.set(origin.x + c * span, origin.y + radius * rise, origin.z + s * span), wash + random() * 0.21);
      indices.push(n + 1, n, n + 3, n + 2, n + 1, n + 3, n, n + 2, n + 3);
    }
  }

  function tuft(center: Vector3, r: number) {
    const ring = distant ? 6 : 10;
    const start = washes.length;
    const wash = 0.08 + random() * 0.35;
    const tilt = jitter() * 0.13;
    const phase = random() * tau;
    vertex(new Vector3(center.x, center.y - 0.14 * r, center.z), wash * 0.24);
    vertex(new Vector3(center.x, center.y + 0.52 * r, center.z), wash + 0.34);
    for (let j = 0; j < ring; j++) {
      const a = phase + j * tau / ring;
      const ext = r * (0.98 + (hero || distant ? 0.28 : 0.38) * jitter());
      const x = ext * Math.cos(a);
      const p = new Vector3(center.x + x, center.y + r * (0.12 + jitter() * 0.12) + x * tilt, center.z - ext * 0.83 * Math.sin(a));
      vertex(p, wash * (0.31 + random()));
      const i = start + 2 + j;
      const next = start + 2 + (j + 1) % ring;
      indices.push(start + 1, i, next, start, next, i);
    }
    if (!hero) return;
    for (let j = 0; j < ring; j += 2) {
      const p = new Vector3().fromArray(positions, 3 * (start + 2 + j));
      spray(p, r * 0.42, wash * 0.65, true);
    }
    for (let j = 0; j < 9; j++) {
      const a = phase + j * tau / 9;
      const d = r * (0.69 + 0.22 * jitter());
      const p = new Vector3(center.x + d * Math.cos(a), center.y + r * 0.16, center.z - d * Math.sin(a));
      spray(p, r * 0.65, wash * (0.54 + 0.64 * random()));
    }
    spray(new Vector3(center.x, center.y + r * 0.43, center.z), r * 0.54, wash + 0.14);
  }

  // Alternate compact and open fans, never a uniform tier of discs.
  function crown(base: Vector3, radius: number) {
    const r = radius * spread * (0.96 + jitter() * 0.1);
    if (distant) return tuft(base, r);
    const phase = tau * random();
    const count = hero ? 6 : 4;
    for (let j = 0; j < count; j++) {
      const a = phase + tau * j / (count - 1);
      const d = j === 0 ? 0 : r * (0.61 + jitter() * 0.15);
      const p = new Vector3(base.x + Math.cos(a) * d, base.y + r * (j === 0 ? 0.37 : 0.21 + jitter() * 0.14), base.z - 0.87 * Math.sin(a) * d);
      const elbow = new Vector3().lerpVectors(base, p, 0.65);
      elbow.y -= 0.12 * d;
      wood(hero ? [base, elbow, p] : [base, p], r * 0.029, r * 0.01, hero ? 4 : 3);
      tuft(p, r * (hero ? 0.39 : 0.55) * (1 + 0.14 * jitter()));
    }
  }

  const stem = trunk.map(point);
  const bole = distant ? [0, 2, 5, 6, 7, 8, 9, 11, 12, 13, 14].map(k => stem[k]) : stem;
  wood(bole, hero ? 0.04 : 0.035, 0.005, hero ? 15 : distant ? 3 : 6);
  crown(stem[14], 0.163);
  for (const [index, radius, size, knots] of limbs) {
    const path = [stem[index], ...knots.map(point)];
    const tip = path[path.length - 1];
    tip.y += jitter() * (hero ? 0.015 : 0.038);
    if (distant) {
      wood([path[0], tip], radius * 1.3, radius * 0.4, 3);
    } else {
      wood(path, radius, radius * 0.24, hero ? 7 : 4);
      if (knots.length >= 4) {
        const start = path[2];
        const end = start.clone().add(new Vector3(size * spread * 0.33, 0.097 + 0.025 * jitter(), 0.087 * jitter()));
        const bend = new Vector3().lerpVectors(start, end, 0.53);
        bend.x -= size * 0.16;
        wood([start, bend, end], radius * 0.51, radius * 0.16, hero ? 5 : 3);
        crown(end, size * 0.68);
      }
    }
    crown(tip, size);
  }
  if (hero) {
    for (let i = 0; i < 8; i++) {
      const a = tau * (i + random() * 0.52) / 8;
      const root = (d: number, y: number) => new Vector3(d * Math.cos(a) + jitter() * 0.01, y, d * Math.sin(a));
      wood([stem[1], root(0.036, 0.027), root(0.075, 0.012), root(0.117, 0.007), root(0.166, -0.064)], 0.022, 0.002, 7);
    }
    for (const k of [3, 6, 8, 11]) {
      const dir = k % 2 === 0 ? 1 : -1;
      const fork = stem[k].clone().add(new Vector3(dir * 0.054, 0.041, 0.057));
      const twig = (x: number, y: number) => fork.clone().add(new Vector3(dir * x, y, 0.018));
      wood([stem[k], fork, twig(0.036, -0.005), twig(0.061, 0.014)], 0.005, 0.0006, 5);
      wood([fork, twig(0.012, 0.032), twig(0.023, 0.042)], 0.003, 0.0005, 4);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('wash', new Float32BufferAttribute(washes, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// Curved blades with a triangular cross section share the pine shader.
export function createGrassGeometry(): BufferGeometry {
  const positions: number[] = [], wash: number[] = [], indices: number[] = [];
  for (let i = 0; i < 11; i++) {
    const phase = 2.39996 * i;
    const x = Math.cos(phase), z = Math.sin(phase);
    const height = 0.6 + 0.38 * Math.cos(3.83 * i);
    const bend = 0.23 + 0.36 * Math.sin(4.61 * i) ** 2;
    for (let j = 0; j <= 3; j++) {
      const t = j / 3;
      const w = (1 - t * t) * 0.021;
      const r = 0.056 + bend * t * (0.25 + 0.75 * t);
      const y = height * t - bend * t ** 4 * 0.24 - 0.04;
      const k = wash.length;
      positions.push(x * r - z * w, y, z * r + x * w);
      wash.push(0.16 + t * 0.72);
      if (j < 3) {
        positions.push(x * r + z * w, y, z * r - x * w, x * (r + w), y, z * (r + w));
        wash.push(0.12 + t * 0.5, 0.11 + t * 0.25);
      }
      if (j === 0) continue;
      for (let s = 0; s < 3; s++) {
        const next = (s + 1) % 3;
        indices.push(k - 3 + next, k - 3 + s, j < 3 ? k + s : k);
        if (j < 3) indices.push(k - 3 + next, k + s, k + next);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('wash', new Float32BufferAttribute(wash, 1));
  geometry.computeVertexNormals();
  return geometry;
}
