import { type Paint, type Plane, Plates, type Point, section } from './geometry';

type XY = [number, number];

// Relief is measured from the local armour plane, not a flat decal facing the camera.
function compass(m: Plates, plane: Plane, radius: number) {
  const at: Plane = (u, v, d) => plane(u * radius, v * radius, d * radius);
  const ring = (r: number, d: number) => Array.from({ length: 40 }, (_, i) => {
    const a = i * Math.PI / 20;
    return at(r * Math.cos(a), r * Math.sin(a), d);
  });
  m.loft('iron', ring(0.87, -0.38), ring(1, 0));
  m.join('bronze', ring(1.08, -0.1), ring(1.08, 0.1));
  m.join('gold', ring(1.08, 0.1), ring(1, 0.16));
  m.join('brass', ring(1, 0.16), ring(0.84, 0.16));
  m.join('gilt', ring(0.84, 0.16), ring(0.8, 0.02));
  for (let i = 0; i < 32; i++) {
    const a = i * Math.PI / 16;
    const c = Math.cos(a), s = Math.sin(a);
    m.rod('gilt', at(c * 0.91, s * 0.91, 0.15), at(c * 0.91, s * 0.91, 0.2), 0.033 * radius, 0.023 * radius, 5);
    if (i % 4) continue;
    const length = i % 8 ? 1.28 : 1.86;
    const peak = at(c * length, s * length, 0.2);
    const ridge = at(c * 0.43, s * 0.43, 0.39);
    const root = at(0, 0, 0.32);
    for (const sign of [-1, 1]) {
      const shoulder = at(c * 0.28 - sign * s * 0.19, s * 0.28 + sign * c * 0.19, 0.19);
      m.face(sign > 0 ? 'gilt' : 'brass', [shoulder, peak, ridge, root]);
      m.face('bronze', [shoulder, peak, at(c * length, s * length, 0.02), at(0, 0, 0)]);
    }
  }
  m.loft('gold', ring(0.34, 0.29), ring(0.27, 0.43));
  m.loft('wine', ring(0.2, 0.44), ring(0.13, 0.56));
  m.face('ruby', ring(0.07, 0.565));
}

function wings(m: Plates, at: Plane) {
  function feather(x: number, y: number, u: number, v: number, width: number, depth: number) {
    const root = at(x, y, depth), tip = at(u, v, depth);
    const mid = x + (u - x) * 0.52, bend = y + (v - y) * 0.36;
    const ridge = at(mid, bend, depth + width * 0.67);
    for (const sign of [-1, 1]) {
      const edge = at(mid, bend + width * sign, depth - 0.02);
      const foot = at(mid, bend + width * sign, 0.04);
      m.face(sign > 0 ? 'gold' : 'brass', [root, edge, ridge]);
      m.face(sign > 0 ? 'gilt' : 'bronze', [ridge, edge, tip]);
      m.face('bronze', [root, edge, foot, at(x, y, 0.04)]);
      m.face('bronze', [edge, tip, at(u, v, 0.04), foot]);
    }
  }
  for (let i = 0; i < 8; i++) {
    feather(-20.8 + i * 0.29, 0.34 - i * 0.087, -13.1 - i * 0.64, 1.85 - i * 0.46,
      0.39, 0.13 + i * 0.023);
  }
  for (let i = 0; i < 5; i++) {
    feather(-21.6 + i * 0.26, 0.74, -19.8 + i * 0.86, 2.77 - i * 0.1, 0.33, 0.21 + i * 0.024);
  }
  feather(-21.6, 0.43, -13.5, 2.02, 0.24, 0.37);
  m.rail('bronze', [at(-21.43, 0.51, 0.51), at(-18.2, 0.73, 0.54), at(-16.1, 1.28, 0.52), at(-13.54, 2.03, 0.4)], 0.064);
  m.rail('gilt', [at(-21.4, 0.54, 0.57), at(-18.2, 0.78, 0.58), at(-16, 1.35, 0.55), at(-13.48, 2.03, 0.43)], 0.043);
  feather(-21.4, 0.42, -26.2, 0.27, 0.16, 0.31);
  compass(m, (u, v, d) => at(-21.55 + u, 0.49 + v, 0.39 + d), 1.22);
}

export function buildProw(core: Plates, side: Plates) {
  const width = (x: number) => 0.055 + (x + 33) * 0.155;
  const brow = (x: number) => 1.16 + (x + 33) * 0.087;
  const deck = (x: number) => Math.min(3.12, 1.18 + (x + 33) * 0.124);
  const jaw = (x: number) => 1.08 - (x + 33) * 0.176;
  const skin: Plane = (x, y, d) => [x, y, width(x) + d];
  const crown: Plane = (x, z, d) => [x, deck(x) + d, z];
  const station = (x: number, bottom: number): Point[] => {
    const w = width(x);
    const ridge = deck(x) - Math.min(0.18, (x + 33) * 0.02);
    return [
      [x, ridge, -w * 0.51], [x, ridge, w * 0.51], skin(x, brow(x) - 0.06, 0), skin(x, jaw(x), 0),
      [x, bottom, w * 0.42], [x, bottom, -w * 0.42], [x, jaw(x), -w], [x, brow(x) - 0.06, -w],
    ];
  };
  core.loft('iron', station(-33, 1.04), station(-30, 0.09), station(-27.4, -1.65),
    station(-21, -2.8), station(-17.35, -2.99), station(-12.24, -2.94));

  const panel = (paint: Paint, points: XY[], d = 0.055) =>
    side.plate(paint, points.map(([x, y]) => skin(x, y, d)), [0, 0, -0.068]);
  const trim = (paint: Paint, points: XY[], d: number, r: number) =>
    side.rail(paint, points.map(([x, y]) => skin(x, y, d)), r);
  panel('ivory', [[-32.85, 1.12], [-24.4, 1.3], [-24.37, 1.88], [-12.56, 2.88],
    [-12.56, -1.37], [-15.13, -1.37], [-16, -1.99]]);
  panel('ivory', [[-32.9, 1.15], [-30.75, 1.45], [-24.35, 1.96], [-24.44, 1.64]]);
  panel('recess', [[-31.4, 1.19], [-24.38, 1.61], [-24.38, 1.34]], 0.071);
  panel('bone', [[-32.85, 1.08], [-26.5, -0.4], [-17.18, -2.08], [-15.99, -2.19]], 0.065);
  panel('red', [[-26.13, 0.25], [-20.87, 1.28], [-12.52, 1.02], [-12.52, -0.35], [-21, 0.08]], 0.08);
  panel('wine', [[-26.59, -0.47], [-18.34, -1.95], [-15.61, -2.57], [-19.3, -2.55]], -0.05);
  trim('gold', [[-32.95, 1.15], [-30.86, 1.48], [-21, 2.28], [-12.52, 3]], 0.06, 0.063);
  trim('bronze', [[-32.9, 1.1], [-26.5, -0.4], [-17.1, -2.12], [-16, -2.22]], 0.09, 0.062);
  trim('gold', [[-26.14, 0.23], [-20.8, 1.31], [-12.55, 1.06]], 0.105, 0.042);
  trim('brass', [[-16, -2], [-15.1, -1.35], [-12.5, -1.35]], 0.09, 0.06);
  for (const x of [-29.8, -27.2, -24.31, -19.4, -16.2, -14.82]) {
    const y = 1.12 + (x + 33) * 0.02;
    trim('bone', [[x, y], [x - 0.23, y - 0.44], [x - 0.23, Math.max(-1.31, jaw(x))]], 0.062, 0.019);
  }
  for (let i = 0; i < 48; i++) {
    const x = -31.4 + i * 0.39;
    if (i < 18 && i % 5 !== 1) side.box(i % 4 ? 'amber' : 'blue', x, 1.17 + i * 0.016, width(x) + 0.081, 0.14, 0.041, 0.036);
    if (x > -28.9 && x < -21) side.box('amber', x, jaw(x) - 0.11, width(x) - 0.044, 0.15, 0.045, 0.09);
    side.rod('bronze', skin(x, brow(x) - 0.081, 0.06), skin(x, brow(x) - 0.081, 0.086), 0.034, 0.028, 5);
  }
  wings(side, skin);

  const stations = [-32.88, -30.4, -27.6, -24.8, -22.05, -19.3, -17.35, -14.8, -12.52];
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1], b = stations[i] - 0.026;
    const roof = (x: number) => crown(x, width(x) * 0.51, 0.04);
    side.plate(i % 3 === 1 ? 'bone' : 'ivory', [roof(a), roof(b), skin(b, brow(b), 0.025), skin(a, brow(a), 0.025)], [0, -0.06, 0]);
    side.rod('brass', roof(a), roof(b), 0.055);
    side.plate('ivory', [crown(a, 0, 0.01), roof(a), roof(b), crown(b, 0, 0.01)], [0, -0.035, 0]);
    if (i > 2) {
      const line = (x: number, t: number) => crown(x, width(x) * t, 0.076);
      side.face('wine', [line(a, 0.21), line(b, 0.21), line(b, 0.44), line(a, 0.44)]);
      side.rod('gold', line(a, 0.44), line(b, 0.44), 0.036);
    }
  }
  side.rod('iron', crown(-31.3, 0.08, 0.05), crown(-22, 0.47, 0.06), 0.042, 0.14);
  core.rod('brass', crown(-32.4, 0, 0.02), crown(-17, 0, 0.02), 0.04, 0.116);
  compass(core, (u, v, d) => crown(-21.15 + u, v, 0.2 + d), 0.84);

  core.loft('wine', section(-30.31, 0.05, 0.68, 0.3, 0.09), section(-27.4, -2.22, -0.32, 0.92, 0.21),
    section(-20.6, -3.25, -1.46, 1.81, 0.33), section(-16.8, -3.06, -2, 1.76, 0.17));
  side.rail('gold', [[-30, 0.06, 0.25], [-27.4, -2.12, 0.8], [-20.6, -3.13, 1.72], [-16.8, -3, 1.67]], 0.083);
  side.rail('brass', [[-29, -0.27, 0.6], [-27.4, -1.35, 0.94], [-20, -2.46, 1.84], [-17.3, -2.72, 1.97]], 0.062);
  core.rod('iron', [-27.4, -2.1, 0], [-20.56, -3.22, 0], 0.22, 0.51);
  core.loft('bronze', section(-32.75, 0.89, 1.11, 0.071, 0.028), section(-30.4, -0.134, 0.52, 0.4, 0.079),
    section(-29.16, -1.1, -0.18, 0.59, 0.11));
  compass(core, (u, v, d) => [-30.39 - v * (v > 0 ? 2.36 : 1.2) - d, v - 0.14 - d * 0.27, u * 1.33], 0.51);
  for (let i = 0; i < 7; i++) {
    const x = -27.2 + i * 1.02, y = -2.25 - i * 0.154;
    side.box('iron', x, y, 0.53 + i * 0.065, 0.72, 0.14, 0.25 + i * 0.09);
    side.box('brass', x + 0.32, y - 0.09, 0.49 + i * 0.06, 0.085, 0.11, 0.34 + i * 0.09);
    side.box('amber', x, y - 0.077, 0.53 + i * 0.065, 0.32, 0.025, 0.041);
  }
  side.plate('bone', [[-30, 0.33, 0.49], [-16, -2.09, 2.64], [-17.52, -2.62, 2.13], [-25.74, -1.24, 1.09]], [0, 0.12, -0.11]);
  side.rail('recess', [[-30, 0.32, 0.49], [-25.74, -1.29, 1.09], [-17.5, -2.67, 2.16]], 0.069);
  for (let i = 0; i < 9; i++) {
    const x = -27.17 + i * 0.82, y = -1.95 - i * 0.122, z = 0.974 + i * 0.108;
    side.box('iron', x, y, z, 0.79, 0.21, 0.11);
    side.box(i % 4 ? 'amber' : 'ruby', x - 0.11, y, z + 0.061, 0.23, 0.063, 0.016);
    side.rod('bronze', [x - 0.38, y - 0.21, z - 0.07], [x - 0.53, y + 0.51, z + 0.01], 0.058);
  }
  for (const [x, y, z] of [[-31, 1.37, 0.31], [-27.43, 1.84, 0.68], [-24.19, 2.26, 1.12], [-18.67, 2.98, 1.56]]) {
    side.rod('bronze', [x, y, z], [x + 1.24, y + 0.15, z + 0.18], 0.07);
    side.box('gold', x, y + 0.06, z, 0.38, 0.085, 0.094);
  }
  core.box('iron', -15.25, 3.17, 0, 4.61, 0.18, 2.43, 0.78);
  side.rod('brass', [-16.6, 3.29, 1.05], [-12.94, 3.29, 1.05], 0.074);
  side.rod('gold', [-17.57, 3.23, 0.41], [-16.56, 3.29, 1.06], 0.062);
}
