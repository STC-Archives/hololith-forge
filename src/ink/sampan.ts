import * as THREE from 'three/webgpu';
import { exp, uniform, uv } from 'three/tsl';

type Point = [number, number, number];
const ink = 0x11191b;
const wood = 0x392e25;
const bamboo = 0x99744a;

// 每部分共用一组顶点色。各道篾条、船板和衣褶在造型时直接分出明暗。
class BrushMesh {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  private tint = new THREE.Color();

  quad(a: Point, b: Point, c: Point, d: Point, color: number, light = 1) {
    const first = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c, ...d);
    this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    const { r, g, b: blue } = this.tint.setHex(color).multiplyScalar(light);
    for (let i = 0; i < 4; i++) this.colors.push(r, g, blue);
  }

  strip(a: Point[], b: Point[], color: number, shade?: (i: number) => number) {
    for (let i = 1; i < a.length; i++) {
      this.quad(a[i - 1], a[i], b[i], b[i - 1], color, shade?.(i - 1));
    }
  }

  rod(a: Point, b: Point, radius: number, color: number, tip = radius) {
    const axis = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
    const u = new THREE.Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, 1, 0).cross(axis).normalize();
    const v = new THREE.Vector3().crossVectors(axis, u);
    const section = (p: Point, r: number) => Array.from({ length: 9 }, (_, i): Point => {
      const t = i * Math.PI / 4;
      return new THREE.Vector3(...p)
        .addScaledVector(u, r * Math.cos(t)).addScaledVector(v, r * Math.sin(t)).toArray();
    });
    const base = section(a, radius);
    const end = section(b, tip);
    this.strip(base, end, color, i => 0.84 + 0.35 * Math.sin(i * Math.PI / 4));
    for (const cap of [base, end]) {
      for (let i = 1; i < 7; i += 2) this.quad(cap[0], cap[i], cap[i + 1], cap[i + 2], color);
    }
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(this.indices);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  }
}

function ring(x: number, y: number, z: number, rx: number, rz = rx, tilt = 0) {
  return Array.from({ length: 25 }, (_, i): Point => {
    const t = i * Math.PI / 12;
    return [x + rx * Math.cos(t), y + tilt * Math.cos(t), z + rz * Math.sin(t)];
  });
}

function buildHull(hull: BrushMesh) {
  // 分站放样。水线以下向龙骨收束，两端向上、向外挑出。
  const chine = (side: number, depth: number) => Array.from({ length: 41 }, (_, i): Point => {
    const t = i / 20 - 1;
    const width = 0.59 * (1 - 0.95 * Math.abs(t) ** 2.5);
    const rim = 0.26 + (0.31 + 0.06 * t) * Math.abs(t) ** 3;
    return [2.7 * t - 0.21 * depth * t ** 5, rim - depth * (0.51 - 0.31 * t ** 4), side * width];
  });
  for (const s of [-1, 1]) {
    const plank: [number, number, number][] = [
      [0, 1, ink], [0.055, 1.01, bamboo], [0.095, 1, ink],
      [0.18, 0.99, 0x533e2f], [0.35, 0.9, wood], [0.58, 0.8, 0x1b2121], [1, 0.55, ink],
    ];
    let edge = chine(0.89 * s, 0.035);
    for (const [depth, width, color] of plank) {
      const next = chine(width * s, depth);
      hull.strip(edge, next, color);
      edge = next;
    }
    hull.strip(chine(0.89 * s, 0.035), chine(0.84 * s, 0.24), wood);
    for (let i = 0; i < 4; i++) {
      hull.strip(chine(i * 0.21 * s, 0.24), chine((i + 1) * 0.21 * s, 0.24), i % 2 ? 0x69503a : 0x524030);
    }
  }
  hull.strip(chine(-0.55, 1), chine(0.55, 1), ink);
  for (const end of [0, 40]) {
    hull.quad(chine(-1, 0)[end], chine(1, 0)[end], chine(0.55, 1)[end], chine(-0.55, 1)[end], ink);
  }
  for (const x of [-2.16, 1.66, 2.13]) {
    const w = Math.abs(x) > 2 ? 0.26 : 0.4;
    const y = w < 0.3 ? 0.38 : 0.286;
    hull.rod([x, y, -w], [x, y, w], 0.048, wood);
  }
}

function buildCanopy(hull: BrushMesh) {
  // 乌篷两端出檐。半椭圆截面上的分段明暗表现弧面、竹箍和纵向编篾。
  const arch = (x: number, offset = 0) => Array.from({ length: 29 }, (_, i): Point => {
    const t = i * Math.PI / 28;
    const eave = 0.055 * (x - 0.28) ** 6;
    return [x, 0.55 + eave + (0.57 + offset) * Math.sin(t), (0.575 + offset) * Math.cos(t)];
  });
  const light = (i: number) => 0.4 + 0.75 * Math.sin((i + 0.5) * Math.PI / 28);
  const bows = [-0.76, -0.53, -0.13, 0.3, 0.73, 1.13, 1.34];
  const arches = bows.map(x => arch(x));
  bows.forEach((x, i) => {
    if (i > 0) {
      hull.strip(arches[i - 1], arches[i], 0x344041, j => light(j) * (j % 2 ? 0.82 : 1));
      for (const edge of [0, 28]) hull.rod(arches[i - 1][edge], arches[i][edge], 0.033, ink);
    }
    hull.strip(arch(x - 0.033, 0.012), arch(x + 0.033, 0.012), ink);
    hull.strip(arch(x - 0.012, 0.017), arch(x + 0.012, 0.017), bamboo, light);
    const inner = arch(x, -0.048);
    hull.strip(arches[i], inner, wood);
    hull.strip(inner, arch(x + (x < 0 ? 0.032 : -0.032), -0.048), ink);
  });
  for (const s of [-1, 1]) {
    const z = s * 0.48;
    hull.quad([-0.58, 0.22, z], [1.16, 0.22, z], [1.16, 0.65, z], [-0.58, 0.65, z], 0x292523);
    for (let i = 0; i < 4; i++) {
      const x = -0.48 + i * 0.407;
      const pane = z * 1.025;
      hull.quad([x, 0.32, pane], [x + 0.35, 0.32, pane], [x + 0.35, 0.55, pane],
        [x, 0.55, pane], i === 2 ? 0xffad4f : 0xb86a34);
      hull.rod([x + 0.17, 0.32, z * 1.04], [x + 0.17, 0.56, z * 1.04], 0.014, wood);
    }
    for (const x of [-0.55, 1.15]) hull.rod([x, 0.16, z], [x, 0.84, z], 0.032, wood);
    hull.rod([-0.62, 0.31, z * 1.06], [1.2, 0.31, z * 1.06], 0.029, bamboo);
  }
  for (const x of [-0.4, -0.3, 0.94, 1.04]) hull.rod([x, 0.352, -0.48], [x, 0.352, 0.48], 0.052, wood);
}

function buildFisherman(hull: BrushMesh, torso: BrushMesh) {
  // 两脚一前一后踏在艉板上，手掌和撑篙共用一条轴线。
  for (const s of [-1, 1]) {
    const x = -1.65 + s * 0.225;
    hull.rod([x - 0.075, 0.29, s * 0.105], [x + 0.15, 0.28, s * 0.105], 0.067, ink);
    hull.rod([x, 0.29, s * 0.105], [-1.65 + s * 0.13, 0.79, s * 0.09], 0.064, ink, 0.116);
  }
  const waist = ring(-1.65, 0.89, 0, 0.13, 0.17);
  torso.strip(ring(-1.67, 0.55, 0, 0.39, 0.273, 0.055), waist, 0x223032, i => 0.8 + 0.4 * (i % 2));
  torso.strip(waist, ring(-1.57, 1.24, 0, 0.145, 0.19), 0x202629);
  const poleFoot = new THREE.Vector3(-3.55, -0.19, 0.91);
  const poleTop = new THREE.Vector3(-0.68, 1.58, 0.16);
  torso.rod(poleFoot.toArray(), poleTop.toArray(), 0.022, wood, 0.014);
  for (const s of [-1, 1]) {
    const elbow: Point = [-1.49 - 0.2 * s, 1.04 + 0.05 * s, 0.23 * s];
    const hand = poleFoot.clone().lerp(poleTop, s === 1 ? 0.66 : 0.825);
    torso.rod([-1.58, 1.2, 0.16 * s], elbow, 0.103, ink, 0.079);
    torso.rod(elbow, hand.toArray(), 0.08, 0x222827, 0.049);
    torso.rod(hand.toArray(), hand.addScalar(0.025).toArray(), 0.049, 0x936347);
  }
  // 蓑衣向身后散开，分两层错落收边。
  const collar = ring(-1.53, 1.31, 0, 0.108, 0.152);
  for (let layer = 0; layer < 2; layer++) {
    const fringe = ring(-1.74, 0.882 + layer * 0.14, 0, 0.365, 0.298, 0.175);
    fringe.forEach((p, i) => { p[1] += Math.sin(i % 24 * 4.45) * 0.052; });
    torso.strip(collar, fringe, layer ? 0x60503b : 0x41382e, i => 0.7 + (i % 3) * 0.26);
  }
  torso.strip(ring(-1.47, 1.29, 0, 0.081), ring(-1.48, 1.52, 0, 0.126), 0x392b24);
  torso.rod([-1.375, 1.423, 0], [-1.323, 1.4, 0], 0.03, 0x76503a, 0.012);
  torso.strip(ring(-1.362, 1.37, 0, 0.058), ring(-1.341, 1.19, 0, 0.01), ink);
  const brim = ring(-1.51, 1.51, 0, 0.34, 0.32, -0.053);
  torso.strip(ring(-1.51, 1.476, 0, 0.333, 0.308, -0.053), brim, ink);
  torso.strip(brim, ring(-1.49, 1.655, 0, 0.062), 0x92683a, i => 0.66 + 0.27 * (i % 2));
  torso.strip(ring(-1.49, 1.655, 0, 0.064), ring(-1.49, 1.68, 0, 0.006), wood);
}

function buildLamp(hull: BrushMesh) {
  hull.rod([1.66, 0.23, 0], [1.73, 1.38, 0], 0.032, wood, 0.018);
  hull.rod([1.59, 1.29, 0], [2.37, 1.48, 0], 0.026, wood, 0.013);
  hull.rod([1.71, 1.08, 0], [1.98, 1.39, 0], 0.015, wood);
  const lamp = new BrushMesh();
  lamp.rod([0, 0, 0], [0, -0.215, 0], 0.01, ink);
  const profile: [number, number, number][] = [
    [0.215, 0.08, wood], [0.24, 0.088, wood], [0.28, 0.128, 0xe63711],
    [0.34, 0.148, 0xff6a14], [0.455, 0.148, 0xffbd48], [0.518, 0.125, 0xff7314],
    [0.556, 0.081, 0xdc3512], [0.59, 0.079, wood], [0.61, 0.02, bamboo],
  ];
  let last = ring(0, -0.212, 0, 0.01);
  for (const [drop, radius, color] of profile) {
    const next = ring(0, -drop, 0, radius);
    lamp.strip(last, next, color, i => i % 4 === 0 ? 0.7 : 1);
    last = next;
  }
  lamp.rod([0, -0.6, 0], [0, -0.765, 0], 0.016, 0xb7230c, 0.039);
  const mesh = lamp.build();
  mesh.position.set(2.275, 1.457, 0);
  return mesh;
}

export function createSampan() {
  const group = new THREE.Group();
  const hull = new BrushMesh();
  const torso = new BrushMesh();
  buildHull(hull);
  buildCanopy(hull);
  buildFisherman(hull, torso);
  const lamp = buildLamp(hull);
  const boat = hull.build();
  const fisherman = torso.build();
  fisherman.position.set(-1.65, 0.79, 0);
  fisherman.geometry.translate(1.65, -0.79, 0);
  group.add(boat, fisherman, lamp);

  const glow = new THREE.SpriteNodeMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const brightness = uniform(0.22);
  const p = uv().sub(0.5);
  glow.color.setHex(0xff7725);
  glow.opacityNode = exp(p.dot(p).mul(-34)).mul(brightness);
  const halo = new THREE.Sprite(glow);
  halo.position.y = -0.4;
  halo.scale.setScalar(1.65);
  lamp.add(halo);
  const lantern = lamp.position.clone().add(halo.position);

  return {
    group,
    lantern,
    update(seconds: number, night: boolean) {
      fisherman.rotation.z = Math.sin(seconds * 1.37) * 0.059;
      lamp.rotation.z = Math.sin(seconds * 2.2) * 0.092;
      lantern.copy(halo.position).applyQuaternion(lamp.quaternion).add(lamp.position);
      const flicker = 1 + 0.06 * Math.sin(7 * seconds) + 0.045 * Math.sin(11.8 * seconds);
      brightness.value = (night ? 0.61 : 0.205) * flicker;
      lamp.material.color.setScalar(flicker * (night ? 1.55 : 1));
      boat.material.color.setScalar(night ? 0.66 : 1);
      fisherman.material.color.setScalar(night ? 0.55 : 1);
    },
    dispose() {
      for (const mesh of [boat, fisherman, lamp]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      glow.dispose();
    },
  };
}
