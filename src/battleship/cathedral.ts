import { type Paint, Plates, type Point } from './geometry';
import { lancet, lights } from './hull';

function pinnacle(m: Plates, x: number, y: number, z: number, height: number) {
  const p = (t: number): Point => [x, y + height * t, z];
  const r = height * 0.094;
  m.rod('steel', p(0), p(0.32), r * 1.33, r);
  m.rod('brass', p(0.32), p(0.37), r * 1.38);
  m.rod('slate', p(0.37), p(0.9), r, r * 0.11);
  for (let i = 0; i < 4; i++) {
    m.rod('gold', [x + r * Math.cos(i * Math.PI / 2), y + height * 0.37, z + r * Math.sin(i * Math.PI / 2)],
      p(0.91), 0.024, 0.009, 5);
  }
  m.rod('gilt', p(0.82), p(1), r * 0.22, 0.006);
  m.rod('gold', p(0.88), p(0.91), r * 0.41);
}

function belfry(m: Plates, x: number, y: number, z: number, s: number) {
  const axis = (h: number): Point => [x, y + h * s, z];
  const drum = (paint: Paint, base: number, top: number, r: number, end = r) =>
    m.rod(paint, axis(base), axis(top), r * s, end * s, 8);
  drum('slate', 0, 1.3, 1.16, 0.91);
  drum('brass', 1.29, 1.4, 1);
  drum('iron', 1.4, 2.67, 0.86, 0.72);
  drum('gold', 2.63, 2.74, 0.84, 0.77);
  drum('slate', 2.74, 3.14, 0.8, 0.58);
  drum('brass', 3.14, 3.21, 0.62);
  drum('iron', 3.2, 5.31, 0.59, 0.045);
  drum('gold', 3.54, 3.595, 0.554, 0.536);
  drum('bronze', 4.3, 4.38, 0.338, 0.319);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const p = (u: number, v: number, d: number): Point =>
      [x + s * (d * Math.cos(a) + u * Math.sin(a)), y + v * s, z + s * (d * Math.sin(a) - u * Math.cos(a))];
    m.face(i % 2 ? 'amber' : 'candle', [p(-0.112, 1.51, 0.81), p(-0.1, 2.23, 0.75),
      p(0, 2.52, 0.7), p(0.1, 2.23, 0.75), p(0.112, 1.51, 0.81)]);
    m.rod('iron', p(0, 1.49, 0.825), p(0, 2.49, 0.73), 0.029 * s);
    m.rod('bronze', p(-0.31, 1.98, 0.77), p(0.31, 1.98, 0.77), 0.037 * s);
    m.rod('gold', p(0.31, 1.38, 0.82), p(0.27, 2.7, 0.71), s * 0.055, s * 0.034, 5);
    m.rail('brass', [p(0.3, 2.68, 0.715), p(0.22, 3.18, 0.55), p(0, 5.32, 0.04)], 0.027 * s);
    if (i % 2) pinnacle(m, ...p(0, 2.36, 0.81), s * 1.34);
  }
  drum('gold', 5.18, 5.77, 0.083, 0.009);
  drum('gilt', 5.36, 5.44, 0.115, 0.095);
  m.rod('gold', [x - s * 0.18, y + 5.6 * s, z], [x + s * 0.18, y + 5.6 * s, z], 0.024 * s);
}

function chapel(core: Plates, side: Plates, x: number, length: number, h: number, w: number, bays: number) {
  const eave = 2.73 + h;
  const apex = eave + w * 0.92;
  core.box('slate', x, 2.58 + h / 2, 0, length, h + 0.3, w * 2, 0.085);
  core.box('brass', x, eave, 0, length + 0.15, 0.1, w * 2 + 0.24);
  core.plate('iron', [[x - length / 2, eave, -w], [x - length / 2, eave, w], [x - length / 2, apex, 0]], [length, 0, 0]);
  const ridge = (u: number): Point => [u, apex, 0];
  const gutter = (u: number): Point => [u, eave, w + 0.15];
  const start = x - length / 2;
  side.plate('wine', [ridge(start), ridge(start + length), gutter(start + length), gutter(start)], [0, -0.12, 0]);
  for (let i = 0; i < 7; i++) {
    const tile = (u: number, t: number): Point => [u, apex - t * w * 0.92 + 0.036, (w + 0.15) * t];
    const a = i / 7, b = (i + 0.91) / 7;
    side.plate(i % 3 === 1 ? 'wine' : 'red', [tile(start, a), tile(start + length, a),
      tile(start + length, b), tile(start, b)], [0, -0.065, 0]);
  }
  core.rod('gold', ridge(start - 0.13), ridge(start + length + 0.13), 0.064);
  side.rod('brass', gutter(start), gutter(start + length), 0.049);
  const step = length / bays;
  for (let i = 0; i <= bays; i++) {
    const u = start + step * i;
    side.rod('brass', ridge(u), gutter(u), 0.061, 0.042);
    side.box('bronze', u, 2.7 + h / 2, w + 0.062, 0.15, h + 0.15, 0.21);
    side.rod('gold', [u, 2.75, w + 0.18], [u, eave, w + 0.18], 0.037);
    if (i === bays) continue;
    const mid = u + step / 2;
    const frame = lancet(mid, 2.85, w + 0.03, step * 0.76, h - 0.14);
    side.face('recess', frame);
    side.rail('brass', frame, 0.048);
    for (const offset of [-1, 0, 1]) {
      const glass = lancet(mid + step * 0.18 * offset, 2.92, w + 0.05, step * 0.086, h - (offset ? 0.52 : 0.33));
      side.face((i + offset) % 3 === 0 ? 'candle' : 'amber', glass);
    }
    side.box('iron', mid, eave - h * 0.56, w + 0.062, step * 0.68, 0.047, 0.042);
  }
  for (const sign of [-1, 1]) {
    const a = x + sign * (length / 2 + 0.095);
    const front = (width: number, height: number): Point[] =>
      lancet(0, 2.83, a, width, height).map(([u, v, d]) => [d, v, u]);
    core.face('recess', front(w * 1.54, h + w * 0.49));
    core.rail('gold', front(w * 1.54, h + w * 0.49), 0.046);
    for (let i = 0; i < 3; i++) {
      const z = w * (0.12 + i * 0.19);
      side.rod('amber', [a, 2.94, z], [a, eave - w * (0.21 + i * 0.06), z], 0.037 * w);
      side.rod('brass', [a, 2.83, z + 0.082], [a, eave - 0.27, z + 0.082], 0.026 * w);
    }
    const rose = (d: number): Point => [a + sign * d, eave + w * 0.09, 0];
    core.rod('brass', rose(0), rose(0.067), 0.33 * w, 0.29 * w, 16);
    core.rod('amber', rose(0.067), rose(0.077), 0.22 * w, 0.22 * w, 16);
    for (let i = 0; i < 8; i++) {
      const theta = i * Math.PI / 4;
      core.rod('iron', rose(0.1), [a + sign * 0.09, eave + w * (0.09 + 0.24 * Math.cos(theta)),
        w * 0.24 * Math.sin(theta)], w * 0.028);
    }
    side.rod('gold', [a, eave, w + 0.15], [a, apex + 0.12, 0], 0.065);
  }
}

export function buildCathedral(core: Plates, side: Plates) {
  core.box('iron', 17.3, 2.44, 0, 12.1, 0.42, 5.22, 0.65);
  core.box('steel', 17.3, 2.7, 0, 11.9, 0.17, 5.34, 0.59);
  side.box('brass', 17.32, 2.82, 2.56, 10.77, 0.085, 0.16);
  chapel(core, side, 12.97, 2.89, 0.97, 0.67, 4);
  chapel(core, side, 18.12, 6.6, 1.87, 1.16, 7);
  belfry(core, 19.02, 3.8, 0, 1.09);
  belfry(side, 17.33, 3.83, 1.08, 0.51);
  belfry(side, 20.36, 3.78, 1.1, 0.43);
  for (const [x, h] of [[11.7, 1.9], [14.1, 2.29], [15, 2.03], [16.72, 2.86], [20.73, 3.52], [22.45, 1.78]]) {
    pinnacle(side, x, 2.79, 1.49, h);
  }
  for (const x of [15.72, 17.46, 19.2, 20.94]) {
    side.box('slate', x, 3.07, 2.16, 0.34, 0.68, 0.35);
    side.rail('bone', [[x, 4.67, 1.07], [x, 4.02, 1.86], [x, 3.43, 2.16]], 0.11);
    side.rail('brass', [[x, 4.74, 1.07], [x, 4.07, 1.93], [x, 3.47, 2.25]], 0.048);
    pinnacle(side, x, 3.29, 2.17, x === 19.2 ? 1.87 : 1.13);
    lights(side, x - 0.14, 3.06, 2.34, 3, 0.12);
  }
  for (const x of [16.59, 18.33, 20.07]) {
    side.box('iron', x, 3.09, 1.72, 1.62, 0.72, 1.07, 0.12);
    side.plate('wine', [[x - 0.84, 3.4, 2.3], [x, 4.03, 2.3], [x + 0.84, 3.4, 2.3]], [0, 0, -1.19]);
    side.rail('gold', [[x - 0.77, 3.31, 2.34], [x, 4.06, 2.34], [x + 0.77, 3.31, 2.34]], 0.053);
    side.rod('brass', [x, 4.04, 1.07], [x, 4.04, 2.34], 0.049);
    side.rod('gilt', [x, 4, 2.3], [x, 4.46, 2.3], 0.066, 0.008);
    for (const offset of [-1, 0, 1]) {
      const frame = lancet(x + offset * 0.36, 2.86, 2.35, 0.27, offset ? 0.58 : 0.87);
      side.rail('brass', frame, 0.026);
      side.box('amber', x + offset * 0.36, 3.07, 2.34, 0.058, offset ? 0.31 : 0.48, 0.036);
    }
  }
  for (let i = 0; i < 6; i++) {
    const x = 20.73 + i * 0.91;
    const top = 5.04 - i * 0.43;
    side.rod('brass', [x, 2.61, 1.58], [x, top, 1.58], 0.066);
    side.rod('gold', [x, top, 1.58], [x + 0.91, top - 0.43, 1.58], 0.04);
  }
  side.rail('gold', [[13.46, 2.8, 1.33], [15, 4.58, 1.36], [16.67, 5.04, 1.42], [19.02, 6.14, 0.81]], 0.043);
}
