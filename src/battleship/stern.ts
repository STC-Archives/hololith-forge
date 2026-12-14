import { type Paint, Plates, type Point, section } from './geometry';
import { lights } from './hull';

// x is the aft lip, not the centre of the drum. The smaller drives sit further inboard.
export const drives = [
  { x: 32, y: 0.15, z: 0, r: 1.76 },
  { x: 31.56, y: 0.11, z: 3.31, r: 1.43 },
  { x: 31.1, y: -2.14, z: 1.69, r: 0.84 },
  { x: 30.77, y: -1.93, z: 3.36, r: 0.54 },
];

function drive(m: Plates, { x, y, z, r }: typeof drives[number]) {
  const ring = (a: number, radius: number): Point[] => Array.from({ length: 36 }, (_, i) => {
    const t = i * Math.PI / 18;
    return [x + a * r, y + r * radius * Math.cos(t), z + r * radius * Math.sin(t)];
  });
  const lip = (paint: Paint, a: number, b: number, r0: number, r1 = r0) =>
    m.join(paint, ring(a, r0), ring(b, r1));
  m.rod('iron', [25, y, z], [x - r * 0.51, y, z], r * 1.08, r * 0.88, 24);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    const u = y + r * 0.93 * Math.cos(a), v = z + r * 0.93 * Math.sin(a);
    m.rod('slate', [x - r * 2.4, u, v], [x - r * 0.52, u, v], r * 0.091, r * 0.064, 5);
    const radial = (d: number, t: number): Point => [x + r * d, y + r * t * Math.cos(a), z + r * t * Math.sin(a)];
    m.rod(i % 3 ? 'iron' : 'brass', radial(-0.57, 0.98), radial(-0.08, 0.91), r * 0.042, r * 0.053, 5);
    m.rod('slate', radial(-0.04, 0.79), radial(-0.16, 0.64), r * 0.047, r * 0.035, 5);
    m.rod('iron', radial(-0.22, 0.58), radial(-0.36, 0.45), r * 0.024, r * 0.012, 4);
  }
  for (const a of [-2.03, -1.5, -0.77]) {
    m.rod('steel', [x + a * r, y, z], [x + (a + 0.14) * r, y, z], r * 1.04, r * 1.04, 24);
    m.rod('brass', [x + (a + 0.14) * r, y, z], [x + (a + 0.19) * r, y, z], r * 1.02, r * 1.02, 24);
  }
  lip('slate', -0.56, -0.11, 0.98, 0.91);
  lip('brass', -0.11, 0, 0.91, 0.85);
  lip('iron', 0, -0.08, 0.85, 0.71);
  lip('steel', -0.08, -0.06, 0.71, 0.68);
  lip('recess', -0.06, -0.26, 0.68, 0.6);
  lip('blue', -0.26, -0.29, 0.6, 0.575);
  lip('slate', -0.29, -0.31, 0.575, 0.48);
  lip('iron', -0.31, -0.37, 0.48, 0.42);
  lip('blue', -0.37, -0.41, 0.42, 0.32);
  lip('plasma', -0.41, -0.44, 0.32, 0.21);
  m.face('white', ring(-0.44, 0.21));
}

function transom(core: Plates, m: Plates) {
  core.loft('steel', section(27.81, 1.14, 3.37, 2.23, 0.51), section(29.28, 1.18, 3.12, 2.16, 0.55));
  core.box('recess', 29.34, 2.53, 0, 0.19, 0.79, 3.41);
  for (let i = -7; i <= 7; i++) {
    core.box('slate', 29.47, 2.53, i * 0.215, 0.22, 0.71, 0.099);
    core.box('amber', 29.51, 2.57, i * 0.215 + 0.05, 0.08, 0.075, 0.053);
  }
  core.box('brass', 29.47, 2.96, 0, 0.18, 0.091, 3.61);
  m.rail('gold', [[30.03, 1.63, 2.37], [30.03, 1.74, 1.79], [30.03, 2.56, 0.67], [30.03, 2.73, 0]], 0.074);
  m.rail('iron', [[29.79, 1.61, 2.37], [29.79, 1.72, 1.79], [29.79, 2.54, 0.67], [29.79, 2.71, 0]], 0.25);
  m.box('iron', 29.6, 1.95, 3.36, 1.01, 0.93, 2.13, 0.33);
  m.box('bronze', 29.98, 2.31, 3.36, 0.37, 0.12, 1.68);
  for (let i = 0; i < 8; i++) {
    m.box('steel', 30.09, 1.94, 2.71 + i * 0.19, 0.17, 0.49, 0.11);
    m.box('candle', 30.18, 2.03, 2.71 + i * 0.19, 0.018, 0.065, 0.066);
  }
  for (let i = 0; i < 3; i++) {
    m.rail(i ? 'steel' : 'brass', [[29.3 + i * 0.18, -2.03, 3.96], [29.3 + i * 0.18, -1, 4.81],
      [29.3 + i * 0.18, 0.93, 4.79], [29.3 + i * 0.18, 1.69, 4.18]], 0.09);
    core.box('steel', 29.44, -1.92 + i * 0.13, 0, 1.43, 0.087, 1.47);
  }
  core.box('iron', 29.01, -2.59, 0, 1.47, 1.4, 1.28, 0.29);
  for (let i = 0; i < 6; i++) {
    m.box('brass', 29.84, -2.21 - i * 0.16, 0.29, 0.29, 0.081, 0.43);
    m.box('amber', 30, -2.21 - i * 0.16, 0.29, 0.023, 0.036, 0.12);
  }
}

function nacelle(m: Plates) {
  // Swept leading edge: the central belt is set back from both flared corners.
  const cowl = (x: number, flare: number, rake: number): Point[] => [
    [x, 3.52 + flare, 2.41], [x - rake, 3.65 + flare, 4.27],
    [x - rake, 3.21 + flare, 5.09], [x, 1.44 + flare, 6.13 + flare],
    [x + rake, -0.96 - flare, 6.23 + flare], [x - rake, -2.68 - flare, 4.91],
    [x - rake, -3.13 - flare, 3.99], [x, -3.19 - flare, 2.1],
    [x, -1.65, 1.89], [x, 2.24, 1.98],
  ];
  m.loft('iron', cowl(23.32, -0.12, 0.75), cowl(29.04, -0.09, 0.1));
  for (const sign of [-1, 1]) {
    const x = sign < 0 ? 23.28 : 29.1;
    const rim = (t: number, d: number): Point[] =>
      cowl(x, 0, sign < 0 ? 0.78 : 0).map(([u, y, z]) => [u + sign * d, y * t, 3.08 + (z - 3.08) * t]);
    m.join('brass', rim(1.01, -0.2), rim(1, 0.08));
    m.join('red', rim(1, 0.08), rim(0.82, 0.55));
    m.join('gold', rim(0.82, 0.55), rim(0.785, 0.59));
    m.join('slate', rim(0.785, 0.59), rim(0.74, 0.19));
    m.join('bronze', rim(0.73, 0.19), rim(0.69, 0.31));
    const a = rim(1.01, 0.09), b = rim(0.79, 0.62);
    for (let j = 1; j < 7; j++) m.rod('brass', a[j], b[j], 0.078);
    for (let i = 0; i < 10; i++) {
      m.box('steel', x + sign * 0.26, i * 0.21 - 0.97, 5.04, 0.5, 0.099, 0.48);
    }
  }
  m.join('wine', cowl(23.55, 0, 0.69), cowl(25.16, 0.09, 0.34));
  m.join('red', cowl(25.16, 0.09, 0.34), cowl(28.74, 0, 0.04));
  for (const [x, flare, rake] of [[23.54, 0, 0.69], [25.26, 0.09, 0.31], [28.58, 0.02, 0.05]]) {
    m.join('bronze', cowl(x - 0.12, flare, rake), cowl(x, flare + 0.13, rake));
    m.join('gold', cowl(x, flare + 0.13, rake), cowl(x + 0.13, flare + 0.13, rake));
    m.join('brass', cowl(x + 0.13, flare + 0.13, rake), cowl(x + 0.23, flare, rake));
  }
  const start = cowl(23.48, 0.031, 0.69), mid = cowl(25.22, 0.134, 0.34), end = cowl(28.89, 0.04, 0.04);
  for (let i = 0; i < 8; i++) {
    m.rail('brass', [start[i], mid[i], end[i]], 0.092);
    m.rod('gilt', mid[i], end[i], 0.047);
  }
  m.rail('gold', [[23.66, 1.39, 6.22], [25.45, 0.27, 6.35], [28.54, -0.92, 6.3]], 0.058);
  m.rod('bronze', [25.39, 0.27, 6.31], [25.39, 0.27, 6.54], 0.34, 0.24, 6);
  m.rod('gilt', [25.39, 0.27, 6.54], [25.39, 0.27, 6.61], 0.13);
  for (let i = 0; i < 13; i++) {
    m.box('brass', 25.75 + i * 0.21, 1.26, 6.24 - i * 0.006, 0.064, 0.068, 0.04);
  }
  for (const sign of [-1, 1]) {
    const flange = (x: number, z: number, h: number, thickness: number): Point[] => [
      [x, sign * h, 2.36], [x, sign * (h + 0.34), z - 0.31], [x, sign * h, z],
      [x, sign * (h - thickness), z], [x, sign * (h - thickness - 0.45), 2.36],
    ];
    const a = flange(13.38, 3.65, 2.26, 0.29), b = flange(21.85, 5.72, 2.81, 0.72);
    const c = flange(25.39, 5.58, 2.36, 1.13);
    m.loft(sign === 1 ? 'red' : 'wine', a, b, c);
    for (const i of [0, 1, 2, 3]) m.rail('brass', [a[i], b[i], c[i]], 0.095);
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.35) / 4;
      const band = flange(13.38 + 8.47 * t, 3.65 + 2.07 * t, 2.26 + 0.55 * t, 0.29 + 0.43 * t);
      m.rail(i === 3 ? 'gold' : 'bronze', band, i === 3 ? 0.093 : 0.048);
    }
    m.rod('iron', [14.11, sign * 2.4, 2.85], [21.89, sign * 2.94, 3.54], 0.21, 0.41, 12);
    m.rod('bronze', [14.32, sign * 2.55, 2.73], [21.94, sign * 3.23, 3.39], 0.081);
    for (let i = 0; i < 6; i++) {
      const x = 15.84 + i * 1.18;
      m.box('steel', x, sign * (2.86 + 0.12 * i), 3.02 + 0.11 * i, 0.17, 0.18, 0.52 + i * 0.051);
    }
  }
}

export function buildStern(core: Plates, side: Plates) {
  core.loft('iron', section(18, -2.49, 2.6, 3.36, 0.69), section(24.5, -3.03, 3.16, 5.32, 1.36),
    section(28.34, -3.05, 2.94, 5.16, 1.36));
  for (let i = 0; i < 5; i++) {
    const y = -1.71 + i * 0.83;
    const z = 3.31 + (i % 2) * 0.41;
    side.rod('iron', [12.5, y, z], [25.5, y, z], 0.51, 0.82, 12);
    if (i === 1 || i === 3) {
      for (const t of [-1, 1]) {
        side.rod(t > 0 ? 'slate' : 'iron', [12.6, y + t * 0.17, 3.94], [24.9, y + t * 0.17, 4.68], 0.27, 0.35, 12);
        side.rod('brass', [12.6, y + t * 0.19, 4.2], [24.9, y + t * 0.19, 5], 0.041);
      }
      for (const x of [13.8, 14.24, i === 1 ? 18.4 : 16.3, 21.86, 22.31]) {
        side.box('steel', x, y, 4.23 + (x - 13) * 0.066, 0.21, 0.83, 0.15, 0.045);
      }
      continue;
    }
    for (let j = 0; j < 4; j++) {
      const x = 13.97 + j * 2.71;
      const d = z + 0.41 + j * 0.21;
      side.box('slate', x, y, d, 2.6, 0.67, 0.5, 0.16);
      side.box('recess', x, y, d + 0.26, 2.36, 0.27, 0.063);
      lights(side, x - 1, y - 0.029, d + 0.301, 12, 0.17);
      side.box('bronze', x + 0.94, y, d + 0.34, 0.21, 0.81, 0.15);
      side.rod('silver', [x - 1.3, y + 0.24, d + 0.25], [x + 1.27, y + 0.24, d + 0.25], 0.044);
    }
  }
  side.rail('bronze', [[20.12, -2.45, 4.34], [20.43, -1.52, 4.86], [20.42, 1.9, 4.8], [20.12, 2.62, 4.36]], 0.39, 8);
  side.box('wine', 20.42, 0.18, 4.89, 0.51, 3.13, 0.57, 0.11);
  for (const y of [-1.26, 0.14, 1.6]) side.box('brass', 20.41, y, 4.83, 0.81, 0.11, 0.78, 0.14);
  core.box('slate', 26.07, -3.06, 0, 5.67, 0.43, 3.96, 0.53);
  side.box('recess', 26.32, -3.28, 0.81, 4.43, 0.18, 1.36, 0.21);
  side.rod('brass', [23.69, -3.34, 1.7], [28.23, -3.34, 1.7], 0.079);
  for (let i = 0; i < 11; i++) {
    side.box('steel', 24.47 + i * 0.367, -3.39, 0.85, 0.26, 0.11, 0.91, 0.074);
    side.box('amber', 24.47 + i * 0.367, -3.39, 1.41, 0.14, 0.051, 0.086);
  }
  for (let i = 0; i < 6; i++) {
    const x = 22.3 + i * 1.11;
    core.box('slate', x, 2.78, 0, 1.04, 0.93, 3.88, 0.33);
    side.box('iron', x, 3.29, 1.14, 0.83, 0.24, 1.17, 0.18);
    for (let j = 0; j < 4; j++) side.box('steel', x + 0.17 * j - 0.26, 3.44, 1.11, 0.09, 0.095, 0.76);
  }
  side.rod('brass', [21.4, 3.23, 0.35], [28.24, 3.23, 0.35], 0.13);
  core.rod('slate', [28, 0.15, 0], [29.68, 0.15, 0], 2.54, 2.19, 16);
  side.rod('bronze', [27.38, 0.11, 3.31], [29.2, 0.11, 3.31], 1.85, 1.65, 16);
  for (const engine of drives) drive(engine.z ? side : core, engine);
  transom(core, side);
  nacelle(side);
}
