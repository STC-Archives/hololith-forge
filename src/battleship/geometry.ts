import * as THREE from 'three/webgpu';

export type Point = [number, number, number];
export type Plane = (u: number, v: number, relief: number) => Point;

// The fourth channel stores metalness, or negative radiance for lit surfaces.
function finish(hex: number, metal: number) {
  const { r, g, b } = new THREE.Color(hex);
  return [r, g, b, metal];
}
const finishes = {
  recess: finish(0x10131a, 0.28), iron: finish(0x292e37, 0.62),
  slate: finish(0x424955, 0.58), steel: finish(0x656b71, 0.6), silver: finish(0x9da2a4, 0.74),
  bronze: finish(0x795032, 0.64), brass: finish(0xb37e43, 0.68),
  gold: finish(0xe2ac5d, 0.72), gilt: finish(0xffdc91, 0.72),
  wine: finish(0x4d141c, 0.37), red: finish(0x88222b, 0.35),
  bone: finish(0xc1a888, 0.29), ivory: finish(0xe9dac1, 0.23),
  amber: finish(0xff972d, -2.8), candle: finish(0xffc36a, -4.5), ruby: finish(0xff280e, -3),
  blue: finish(0x0647d8, -2.4), plasma: finish(0x48acff, -4.8), white: finish(0xb3edff, -9),
};
export type Paint = keyof typeof finishes;

/** One indexed batch per assembly. Adjacent facets keep separate normals at the folds. */
export class Plates {
  private positions: number[] = [];
  private indices: number[] = [];
  private alloys: number[] = [];

  face(paint: Paint, points: Point[]) {
    const base = this.positions.length / 3;
    const color = finishes[paint];
    for (const point of points) {
      this.positions.push(...point);
      this.alloys.push(...color);
    }
    for (let i = 2; i < points.length; i++) this.indices.push(base, base + i - 1, base + i);
  }

  join(paint: Paint, a: Point[], b: Point[]) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      this.face(paint, [a[i], a[j], b[j], b[i]]);
    }
  }

  loft(paint: Paint, ...rings: Point[][]) {
    this.face(paint, rings[0]);
    for (let i = 1; i < rings.length; i++) this.join(paint, rings[i - 1], rings[i]);
    this.face(paint, rings[rings.length - 1]);
  }

  plate(paint: Paint, face: Point[], [dx, dy, dz]: Point) {
    this.loft(paint, face, face.map(([x, y, z]) => [x + dx, y + dy, z + dz]));
  }

  box(paint: Paint, x: number, y: number, z: number, l: number, h: number, w: number, cut = 0) {
    const a = l / 2, b = w / 2, base = y - h / 2;
    const outline = cut === 0
      ? [[-a, -b], [a, -b], [a, b], [-a, b]]
      : [[-a + cut, -b], [a - cut, -b], [a, -b + cut], [a, b - cut],
        [a - cut, b], [-a + cut, b], [-a, b - cut], [-a, -b + cut]];
    this.plate(paint, outline.map(([u, v]) => [x + u, base, z + v]), [0, h, 0]);
  }

  rod(paint: Paint, start: Point, end: Point, r: number, tip = r, n = 8) {
    const axis = new THREE.Vector3().fromArray(end).sub(new THREE.Vector3(...start)).normalize();
    const u = Math.abs(axis.y) > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3().crossVectors(axis, u).normalize();
    u.crossVectors(v, axis);
    const ring = ([x, y, z]: Point, radius: number): Point[] =>
      Array.from({ length: n }, (_, i) => {
        const a = (i + 0.5) * Math.PI * 2 / n;
        const c = Math.cos(a) * radius, s = Math.sin(a) * radius;
        return [x + u.x * c + v.x * s, y + u.y * c + v.y * s, z + u.z * c + v.z * s];
      });
    this.loft(paint, ring(start, r), ring(end, tip));
  }

  rail(paint: Paint, path: Point[], r: number, sides = 5) {
    for (let i = 1; i < path.length; i++) this.rod(paint, path[i - 1], path[i], r, r, sides);
  }

  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('alloy', new THREE.Float32BufferAttribute(this.alloys, 4));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}

export function section(x: number, bottom: number, top: number, width: number, cut: number): Point[] {
  return [
    [x, top, -width + cut], [x, top, width - cut], [x, top - cut, width], [x, bottom + cut, width],
    [x, bottom, width - cut], [x, bottom, -width + cut], [x, bottom + cut, -width], [x, top - cut, -width],
  ];
}
