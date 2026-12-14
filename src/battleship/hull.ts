import { type Paint, Plates, type Point, section } from './geometry';

export function lancet(x: number, y: number, z: number, width: number, height: number): Point[] {
  return [
    [-1, 0], [-1, 0.39], [-0.95, 0.54], [-0.8, 0.69], [-0.59, 0.82], [-0.32, 0.92],
    [0, 1], [0.32, 0.92], [0.59, 0.82], [0.8, 0.69], [0.95, 0.54], [1, 0.39], [1, 0],
  ].map(([u, v]) => [x + u * width / 2, y + v * height, z]);
}

export function lights(m: Plates, x: number, y: number, z: number, count: number, pitch = 0.19) {
  for (let i = 0; i < count; i++) {
    const k = Math.floor(Math.abs(x * 25 + i * 11 + y * 23)) % 17;
    if (k < 4) continue;
    const u = x + i * pitch;
    const w = k % 4 === 0 ? pitch * 0.61 : pitch * 0.3;
    const h = k % 3 === 0 ? 0.087 : 0.056;
    m.face(k === 6 ? 'blue' : k > 12 ? 'candle' : 'amber', [[u, y, z], [u + w, y, z], [u + w, y + h, z], [u, y + h, z]]);
  }
}

function bay(m: Plates, x: number) {
  m.box('iron', x, 0.08, 2.89, 4.06, 3.92, 0.32);
  for (const side of [-1, 1]) {
    m.box('slate', x + side * 1.58, -0.37, 3.1, 0.21, 2.3, 0.24);
    m.rod('bronze', [x + side * 1.42, -1.6, 3.19], [x + side * 1.42, 0.8, 3.19], 0.06);
    for (let i = 0; i < 6; i++) m.box('steel', x + side * 1.59, 0.87 + i * 0.16, 3.13, 0.72, 0.073, 0.16);
    m.rod('brass', [x + side * 1.39, 0.72, 3.19], [x + side * 0.38, 1.88, 3.21], 0.055);
  }
  const arch = (t: number, z: number) => lancet(x, -1.57 + t, z, 3.08 - 2 * t, 3.58 - t * 2.28);
  m.face('recess', arch(0, 3.065));
  m.join('bronze', arch(0, 3.09), arch(0.035, 3.34));
  m.join('gold', arch(0.035, 3.34), arch(0.11, 3.4));
  m.join('brass', arch(0.11, 3.4), arch(0.19, 3.33));
  m.join('iron', arch(0.19, 3.33), arch(0.21, 3.19));
  m.join('gold', arch(0.21, 3.19), arch(0.27, 3.25));
  m.join('bronze', arch(0.27, 3.25), arch(0.34, 3.07));
  for (let i = -3; i <= 3; i++) {
    const top = 1.04 - Math.abs(i) * 0.35;
    m.box('iron', x + i * 0.24, (top - 1.22) / 2, 3.093, 0.125, 1.22 + top, 0.055);
  }
  for (const sign of [-1, 1]) {
    const u = x + sign * 0.74;
    m.rail('slate', lancet(u, -1.17, 3.135, 0.51, 1.71), 0.038);
    m.rod('bronze', [u, 0.56, 3.14], [x, 1.22, 3.14], 0.04);
    m.box('wine', x + sign * 1.05, -0.27, 3.16, 0.11, 1.26, 0.09);
    m.box('ruby', x + sign * 0.74, 0.19, 3.15, 0.05, 0.17, 0.045);
    m.box('bronze', x + sign * 1.29, -0.41, 3.31, 0.35, 0.13, 0.26);
  }
  m.rod('brass', [x, 0.96, 3.1], [x, 0.96, 3.15], 0.21);
  m.rod('iron', [x, 0.96, 3.15], [x, 0.96, 3.19], 0.14);
  m.rod('amber', [x, 0.96, 3.19], [x, 0.96, 3.21], 0.061);
  m.box('brass', x, 1.9, 3.31, 0.27, 0.28, 0.34);
  m.box('gold', x, 2.04, 3.33, 0.38, 0.065, 0.39);
  const boss = (paint: Paint, a: number, b: number, r: number, tip = r) =>
    m.rod(paint, [x, -0.38, a], [x, -0.38, b], r, tip, 20);
  boss('slate', 3.08, 3.21, 0.8, 0.73);
  boss('iron', 3.21, 3.52, 0.71, 0.6);
  boss('bronze', 3.52, 3.58, 0.6, 0.56);
  boss('slate', 3.58, 3.72, 0.55, 0.48);
  boss('iron', 3.72, 3.87, 0.48, 0.39);
  boss('brass', 3.87, 3.89, 0.39, 0.36);
  boss('recess', 3.89, 3.91, 0.35);
  m.box('steel', x, -0.31, 3.92, 0.46, 0.096, 0.068);
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5;
    m.box('brass', x + 0.65 * Math.sin(a), -0.38 + 0.65 * Math.cos(a), 3.32, 0.081, 0.081, 0.14);
  }
  lights(m, x - 0.68, -1.17, 3.2, 7, 0.21);
  m.box('steel', x, -1.63, 3.16, 4, 0.13, 0.52);
  m.box('bronze', x, -1.74, 3.17, 4, 0.066, 0.48);
  lights(m, x - 1.66, -1.94, 3.08, 17);
  m.box('iron', x, -2.15, 2.91, 4, 0.28, 0.53);
  for (let i = 0; i < 3; i++) {
    const u = x + (i - 1) * 1.23;
    m.plate(i === 1 ? 'steel' : 'slate', [[u - 0.57, -2.13, 3.2], [u + 0.57, -2.13, 3.2],
      [u + 0.44, -2.69, 2.71], [u - 0.44, -2.69, 2.71]], [0, 0, -0.31]);
    m.box('iron', u, -2.29, 3.08, 0.74, 0.088, 0.09);
  }
  m.box('steel', x, 2.03, 3.04, 4.01, 0.13, 0.52);
  m.box('brass', x, 2.13, 3.08, 4, 0.06, 0.47);
  m.box('recess', x, 2.28, 2.95, 4, 0.23, 0.32);
  lights(m, x - 1.79, 2.22, 3.122, 19);
  m.box('slate', x, 2.47, 2.92, 4, 0.15, 0.69);
  m.box('silver', x, 2.57, 2.86, 4, 0.064, 0.7);
}

function buttress(m: Plates, x: number) {
  const tier = (y: number, w: number, z: number): Point[] => [
    [x - w, y, 2.75], [x - w, y, z - 0.11], [x - w * 0.65, y, z], [x + w * 0.65, y, z],
    [x + w, y, z - 0.11], [x + w, y, 2.75],
  ];
  m.loft('steel', tier(2.69, 0.37, 3.38), tier(1.83, 0.29, 3.65),
    tier(-0.45, 0.24, 3.56), tier(-1.72, 0.46, 3.91), tier(-2.31, 0.34, 3.64), tier(-3.06, 0.096, 3.35));
  m.box('iron', x, 0.58, 3.61, 0.27, 2.08, 0.1);
  m.box('brass', x, 0.58, 3.68, 0.073, 2.01, 0.062);
  m.box('wine', x, -1.12, 3.78, 0.27, 0.79, 0.12);
  m.rod('gold', [x, -0.94, 3.86], [x, -1.66, 3.95], 0.075, 0.012);
  for (const y of [-2.18, -1.36, 0.22, 1.48, 2.34]) {
    m.box('iron', x, y, 3.64, 0.27, 0.25, 0.19);
    m.rod('gold', [x, y, 3.69], [x, y, 3.79], 0.084, 0.046);
  }
  for (const sign of [-1, 1]) {
    m.rail('brass', [[x + sign * 0.25, 2.68, 3.36], [x + sign * 0.21, 1.83, 3.65],
      [x + sign * 0.18, -0.45, 3.56], [x + sign * 0.31, -1.73, 3.92], [x, -3.14, 3.37]], 0.056);
  }
  for (const [y, w, z] of [[2.52, 0.77, 3.48], [1.78, 0.7, 3.68], [0.7, 0.62, 3.69], [-0.47, 0.61, 3.63], [-1.72, 1, 3.95]]) {
    m.box('bronze', x, y, z - 0.235, w, 0.18, 0.55, 0.068);
    m.box('gold', x, y + 0.072, z - 0.23, w + 0.024, 0.045, 0.57);
    m.box('candle', x, y - 0.019, z + 0.05, 0.083, 0.099, 0.02);
  }
  m.rod('gold', [x, -2.95, 3.37], [x, -3.33, 3.37], 0.086, 0.012);
}

function turret(m: Plates, x: number, y: number, z: number, s: number) {
  const p = (u: number, v: number, w: number): Point => [x + u * s, y + v * s, z + w * s];
  m.rod('iron', p(0, 0, 0), p(0, 0.32, 0), 1.06 * s, 0.92 * s, 16);
  m.rod('brass', p(0, 0.32, 0), p(0, 0.39, 0), 0.98 * s, 0.97 * s, 16);
  m.rod('steel', p(0, 0.39, 0), p(0, 0.96, 0), 0.91 * s, 0.67 * s, 8);
  m.box('slate', ...p(-0.16, 0.87, 0), 1.66 * s, 0.47 * s, 1.42 * s, 0.23 * s);
  m.box('silver', ...p(-0.07, 1.12, 0), 1.48 * s, 0.073 * s, 1.42 * s, 0.18 * s);
  m.box('iron', ...p(0.22, 1.19, 0), 0.71 * s, 0.09 * s, 1.05 * s);
  m.rod('steel', p(0.34, 1.18, 0), p(0.34, 1.27, 0), 0.39 * s, 0.32 * s, 10);
  m.rod('bronze', p(0.34, 1.27, 0), p(0.34, 1.3, 0), 0.23 * s);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    m.rod('slate', p(Math.cos(a), 0.11, Math.sin(a)), p(0.73 * Math.cos(a), 0.78, 0.73 * Math.sin(a)), 0.089 * s, 0.05 * s, 4);
  }
  for (const sign of [-1, 1]) {
    const t = sign * 0.37;
    m.box('iron', ...p(-0.38, 1.03, t), 1.47 * s, 0.25 * s, 0.49 * s, 0.11 * s);
    m.box('brass', ...p(-0.71, 1.17, t), 0.1 * s, 0.065 * s, 0.47 * s);
    m.rod('steel', p(-0.93, 1.06, t), p(-1.69, 1.1, t), 0.18 * s, 0.135 * s);
    m.rod('iron', p(-1.67, 1.1, t), p(-2.72, 1.16, t), 0.103 * s, 0.084 * s);
    m.rod('brass', p(-2.73, 1.16, t), p(-2.61, 1.16, t), 0.113 * s);
    m.box('amber', ...p(0, 0.78, sign * 0.72), 0.26 * s, 0.06 * s, 0.027 * s);
    m.box('steel', ...p(-0.38, 0.82, sign * 0.76), 0.42 * s, 0.32 * s, 0.15 * s);
    m.rod('brass', p(0.19, 0.78, sign * 0.73), p(0.19, 0.78, sign * 0.82), 0.11 * s);
  }
}

function keel(core: Plates, side: Plates) {
  core.loft('iron', section(-18, -2.94, -1.91, 1.72, 0.26), section(-10, -3.22, -2, 2.38, 0.48),
    section(12.8, -3.41, -1.97, 2.38, 0.46), section(23.1, -3.14, -1.73, 2, 0.29));
  for (let i = 0; i < 19; i++) {
    const x = -15.2 + i * 2;
    const y = Math.abs(x - 4) > 14 ? -3.14 : -3.31;
    side.box(i % 3 ? 'slate' : 'steel', x, y, 1.11, 1.94, 0.29, 1.45, 0.19);
    if (i % 4 < 2) {
      side.box('iron', x, y - 0.16, 1.02, 1.45, 0.15, 0.79, 0.09);
      for (let j = 0; j < 5; j++) side.box('steel', x - 0.51 + j * 0.253, y - 0.25, 1.01, 0.115, 0.066, 0.62);
    } else {
      side.box('iron', x, y - 0.13, 1.19, 1.57, 0.45, 1.22, 0.24);
      side.box('slate', x, y - 0.39, 1.19, 1.33, 0.077, 0.96, 0.16);
      side.box('bronze', x, y - 0.45, 1.19, 0.15, 0.13, 0.94);
      side.box('amber', x - 0.39, y - 0.44, 1.19, 0.041, 0.04, 0.37);
    }
    side.box('brass', x + 0.79, y - 0.17, 1.47, 0.065, 0.082, 0.86);
    side.box('iron', x, -2.89, 2.27, 1.91, 0.49, 0.43, 0.099);
    lights(side, x - 0.72, -2.94, 2.493, 8);
  }
  side.rod('bronze', [-13.1, -3.36, 0.31], [20.1, -3.36, 0.31], 0.12);
  side.rod('iron', [-14.1, -3.29, 1.95], [21.5, -3.29, 1.95], 0.15);
  for (const [x, h] of [[-8.2, 0.76], [0, 1.46], [4.1, 0.86], [8.2, 1.14], [12.3, 2.65], [21.3, 1.59]]) {
    const tier = (t: number): Point => [x, -2.6 - h * t, 2.57 - t * 0.31];
    side.rod('slate', tier(0), tier(0.49), 0.82, 0.46);
    side.rod('bronze', tier(0.46), tier(0.53), 0.51, 0.49);
    side.rod('iron', tier(0.53), tier(0.86), 0.38, 0.16);
    side.rod('gold', tier(0.85), tier(1), 0.17, 0.012);
    for (const sign of [-1, 1]) {
      side.rail('brass', [[x + sign * 0.49, -2.57, 3.08], [x + sign * 0.26, -2.6 - h * 0.5, 2.82],
        [x, -2.6 - h * 0.92, 2.33]], 0.042);
    }
    for (let i = 0; i < 4; i++) {
      side.box(i === 3 ? 'candle' : 'amber', x, -2.72 - i * h * 0.15, 3.32 - i * 0.16, 0.09, 0.061, 0.13);
    }
  }
  for (const x of [-12.34, -4.12, 4.12, 12.34, 20.53]) {
    core.box('iron', x, -3.28, 0, 0.94, 0.6, 4.7, 0.28);
    core.box('bronze', x, -3.61, 0, 0.32, 0.14, 4.27);
    if (x === 12.34) continue;
    core.rod('steel', [x, -3.49, 0], [x, -3.87, 0], 0.69, 0.55, 12);
    core.rod('brass', [x, -3.87, 0], [x, -3.93, 0], 0.48, 0.43, 12);
    core.rod('recess', [x, -3.93, 0], [x, -3.95, 0], 0.34, 0.34, 12);
    core.rod('blue', [x, -3.95, 0], [x, -3.98, 0], 0.14);
  }
  core.box('slate', 4, -3.28, 0, 35, 0.51, 0.4);
  for (const [x, s] of [[-9, 0.42], [0, 0.78], [8.42, 0.38], [12.34, 1.22], [16.7, 0.53], [22.9, 0.84]]) {
    core.rod('steel', [x, -3.1, 0], [x, -3.38 - s, 0], s * 1.13, s * 0.41);
    core.rod('brass', [x, -3.35 - s, 0], [x, -3.49 - s, 0], 0.42 * s);
    core.rod('iron', [x, -3.49 - s, 0], [x, -3.56 - 1.74 * s, 0], 0.36 * s, 0.023);
    side.rod('gold', [x, -3.36, s], [x, -3.53 - 1.69 * s, 0.04], 0.055, 0.02);
    side.box('candle', x, -3.49 - s, 0.4 * s, 0.08, 0.075, 0.05);
  }
}

export function buildHull(core: Plates, side: Plates) {
  core.loft('slate', section(-18.5, -2.11, 2.71, 2.1, 0.49), section(-12.7, -2.72, 2.73, 2.96, 0.41),
    section(12.8, -2.72, 2.73, 2.96, 0.41), section(24, -2.37, 2.53, 2.82, 0.63));
  for (const x of [-12.73, 12.73]) {
    core.loft('iron', section(x - 0.39, -2.79, 2.88, 3.25, 0.6), section(x + 0.39, -2.79, 2.88, 3.25, 0.6));
    side.box('brass', x, 0.12, 3.28, 0.42, 4.48, 0.15);
  }
  for (let i = 0; i <= 6; i++) {
    buttress(side, (i - 3) * 4.1);
    if (i < 6) bay(side, (i - 2.5) * 4.1);
  }
  core.box('iron', -0.6, 2.74, 0, 34, 0.42, 3.46, 0.77);
  side.rod('bronze', [-15.4, 2.91, 1.33], [13, 2.91, 1.33], 0.094);
  for (let i = 0; i < 19; i++) {
    const x = -15.2 + i * 1.5;
    core.box('slate', x, 2.99, 0, 1.45, 0.18, 1.79, 0.14);
    side.box('steel', x, 2.86, 1.1, 1.46, 0.27, 0.23);
    if (i < 2) continue;
    side.box(i % 3 ? 'slate' : 'iron', x, 2.67, 2.39, 1.46, 0.23, 1.22, 0.15);
    if (i % 4 === 0 || i % 4 === 3) {
      for (let j = 0; j < 6; j++) side.box('steel', x - 0.53 + 0.21 * j, 2.83, 2.28, 0.1, 0.12, 0.7);
    } else {
      side.box('recess', x, 2.81, 2.21, 1.41, 0.09, 0.74, 0.12);
      for (let j = 0; j < 3; j++) {
        const z = 1.92 + j * 0.28;
        side.rod(j === 1 ? 'bronze' : 'steel', [x - 0.71, 2.91, z], [x + 0.71, 2.91, z], 0.092);
      }
      side.box('slate', x - 0.33, 2.98, 2.21, 0.17, 0.12, 0.88);
    }
    side.box('brass', x + 0.45, 2.84, 2.89, 0.09, 0.18, 0.2);
    side.box('amber', x + 0.45, 2.96, 2.89, 0.06, 0.06, 0.08);
  }
  side.rod('iron', [-12.77, 2.84, 1.6], [12.62, 2.84, 1.6], 0.135);
  for (const x of [-12.07, -5.33, 1.55, 7.66]) {
    core.box('iron', x, 3.12, 0, 2.54, 0.18, 1.77, 0.29);
    side.box('steel', x, 3.24, 0.6, 2.29, 0.17, 0.41, 0.14);
    side.rod('bronze', [x - 1.05, 3.27, 0.33], [x + 1.16, 3.27, 0.33], 0.091);
    for (let j = 0; j < 7; j++) core.box('slate', x + 0.27 * (j - 3), 3.24, 0, 0.179, 0.18, 0.43);
    side.box('brass', x, 3.2, 1.03, 0.12, 0.19, 0.39);
    side.box('candle', x + 0.63, 3.38, 0.6, 0.08, 0.091, 0.092);
    side.rail('brass', [[x - 1.8, 2.91, 1.6], [x - 1.21, 3.14, 1.26],
      [x + 1.21, 3.14, 1.26], [x + 1.8, 2.91, 1.6]], 0.051);
    for (const sign of [-1, 1]) {
      side.box('slate', x + sign * 1.21, 3.02, 1.26, 0.25, 0.36, 0.5, 0.071);
      side.box('gold', x + sign * 1.21, 3.21, 1.26, 0.1, 0.058, 0.31);
    }
  }
  for (const x of [-15.2, -8.48, -1.69, 5.2, 10]) turret(core, x, x < -12 ? 3.26 : 3.04, 0, x < -3 ? 1.02 : 0.82);
  for (const x of [-10.8, -4.7, 1.45, 7.6, 20.2]) turret(side, x, x > 14 ? 2.48 : 2.85, 2.11, 0.58);
  keel(core, side);
}
