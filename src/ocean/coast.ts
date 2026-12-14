import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  attribute, cameraPosition, cos, dot, exp, length, mix, normalWorld, normalize, positionWorld,
  pow, smoothstep, texture, uv, vec2, vec3,
} from 'three/tsl';
import type { Sky } from './weather';

const TAU = Math.PI * 2;
type Point = [number, number, number];

// Keep the static headland, masonry, windows and gallery in one draw call.
function lighthouse() {
  const parts: THREE.BufferGeometry[] = [];
  let seed = 311;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }

  function add(shape: THREE.BufferGeometry, color: number, center: Point, kind = 0) {
    const geo = shape.index ? shape.toNonIndexed() : shape;
    geo.deleteAttribute('uv');
    geo.translate(...center);
    const tint = new THREE.Color(color);
    const rgba = new Float32Array(geo.attributes.position.count * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = tint.r;
      rgba[i + 1] = tint.g;
      rgba[i + 2] = tint.b;
      rgba[i + 3] = kind;
    }
    geo.setAttribute('tint', new THREE.BufferAttribute(rgba, 4));
    parts.push(geo);
  }

  const iron = 0x292d37, red = 0xb33221, lime = 0xf6f0dd, lamp = 0xffbc61;
  function box(dims: Point, center: Point, color: number, tilt = 0, kind = 0) {
    add(new THREE.BoxGeometry(...dims).rotateZ(tilt), color, center, kind);
  }
  function ring(y: number, h: number, base: number, top: number, color: number, kind = 0) {
    add(new THREE.CylinderGeometry(top, base, h, 36), color, [0, y + h / 2, 0], kind);
  }
  function crag(center: Point, scale: Point, color: number) {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const r = 1 + 0.25 * Math.sin(x * 3 + y * 8 + center[0]) * Math.cos(z * 6 + center[2]);
      p.setXYZ(i, (x - 0.28 * y) * r, Math.min(y * r, 0.77), z * r);
    }
    geo.computeVertexNormals();
    geo.scale(...scale).rotateY(random() * 0.64 - 0.32);
    add(geo, color, center, -1);
  }

  crag([0, -5, 0], [28, 17.5, 16], 0x56545a);
  crag([-12, -1, 2], [17, 11.4, 11], 0x555640);
  const stone = [0x38343a, 0x4a4441, 0x565454, 0x38393d, 0x57524c];
  for (let i = 0; i < 225; i++) {
    const angle = random() * TAU, r = 0.42 + random() * 0.8;
    const x = Math.sin(angle) * r * 32, z = Math.cos(angle) * r * 17;
    const s = 1.2 + random() ** 2 * 3.9;
    const y = 8.1 - 8.5 * r ** 1.5 - s * 0.55 + random() * 2;
    crag([x, y, z], [s, s * (0.8 + random()), s * 0.85], stone[i % stone.length]);
  }
  for (let i = 0; i < 50; i++) {
    const x = (random() - 0.5) * 125, s = 0.7 + random() * 5;
    crag([x, -s * 0.27, random() * 19 - 6], [s * 1.35, s * random(), s], stone[i % stone.length]);
  }

  // Low scrub on the sheltered ledges.
  for (let i = 0; i < 128; i++) {
    const a = random() * TAU, r = 0.57 + random() * 0.42;
    const x = Math.cos(a) * r * 22, z = Math.sin(a) * r * 11;
    const y = 8.2 - 4.6 * r ** 2 + random() * 1.3;
    const scale = 0.7 + random() ** 1.8 * 2.2;
    crag([x, y, z], [scale * 1.37, scale, scale], i % 2 === 0 ? 0x516437 : 0x333a2c);
  }
  // Tapered limewashed tower, two vermilion daymarks and a glazed lantern.
  ring(6, 3.4, 5.1, 4.75, 0x746456);
  ring(9.4, 0.48, 4.86, 4.86, lime);
  for (let band = 0; band < 5; band++) {
    ring(9.88 + band * 3.65, 3.65, 3.86 - band * 0.26, 3.6 - band * 0.26, band % 2 ? red : lime);
    const r = 3.81 - band * 0.26;
    box([0.78, 1.5, 0.34], [0, 11.52 + band * 3.65, r], iron);
    box([0.46, 1.21, 0.36], [0, 11.52 + band * 3.65, r], lamp, 0, 0.45);
  }
  ring(28.1, 0.92, 2.7, 3.52, lime);
  ring(29, 0.44, 3.72, 3.72, iron);
  ring(29.42, 1.3, 2.34, 2.28, red);
  ring(30.72, 0.29, 2.53, 2.53, iron);
  ring(31, 2.65, 2.07, 2.07, lamp, 1);
  for (let i = 0; i < 18; i++) {
    const a = i * TAU / 18;
    box([0.096, 1.2, 0.096], [3.52 * Math.cos(a), 29.98, 3.52 * Math.sin(a)], iron);
    if (i % 2 === 0) box([0.17, 2.78, 0.17], [2.09 * Math.cos(a), 32.35, 2.09 * Math.sin(a)], iron);
  }
  for (const y of [30.11, 30.61]) {
    add(new THREE.TorusGeometry(3.52, 0.067, 4, 36).rotateX(Math.PI / 2), iron, [0, y, 0]);
  }
  ring(33.61, 0.38, 2.54, 2.54, iron);
  ring(33.98, 2, 2.62, 0.38, red);
  ring(35.96, 0.68, 0.45, 0.34, iron);
  ring(36.6, 1.95, 0.085, 0.055, iron);

  // Keeper's cottage.
  box([9.5, 5.8, 6.7], [-9.3, 9.25, 0], lime);
  add(new THREE.CylinderGeometry(1, 1, 6.7, 3).rotateX(Math.PI / 2).scale(5.47, 1.54, 1),
    lime, [-9.3, 12.53, 0]);
  for (const sign of [-1, 1]) {
    box([5.9, 0.62, 7.8], [-9.3 + 2.56 * sign, 13.03, 0], red, -sign * 0.46);
  }
  for (let j = 0; j < 3; j++) box([1.15, 1.64, 0.15], [-12.7 + 3.1 * j, 10.44, 3.38], lamp, 0, 0.92);
  box([1.2, 3.2, 1.2], [-12.3, 13.3, -0.68], iron);

  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function headland(radius: number, phase: number, sky: Sky, map: THREE.Texture) {
  const points: number[] = [], indices: number[] = [];
  const count = 1536, rows = 10;
  const distant = radius > 1000;
  for (let row = 0; row <= rows; row++) {
    const u = row / rows;
    for (let i = 0; i < count; i++) {
      const a = i * TAU / count;
      let ridge = 0;
      for (let octave = 1; octave < 128; octave *= 2) {
        const bend = 0.15 * u * Math.sin(a * 9 + phase);
        const v = (a + bend) * octave;
        ridge += (Math.sin(11 * v + phase) * Math.cos(6 * v - u) +
          0.32 * Math.sin(33 * v + phase * octave)) / octave ** 0.91;
      }
      const gap = 1 - Math.cos(a - 0.06);
      const open = THREE.MathUtils.smoothstep(gap, distant ? 0.013 : 0.042, distant ? 0.116 : 0.18);
      const height = (0.049 + 0.027 * Math.cos(a * 5 + phase) + 0.034 * ridge) * open;
      const r = radius * (1 - u * 0.135);
      points.push(Math.sin(a) * r, radius * (height * (1 - u ** 1.2) - 0.005 * u), -Math.cos(a) * r);
      if (row === rows) continue;
      const x = row * count + i, y = row * count + (i + 1) % count;
      indices.push(x, x + count, y, y, x + count, y + count);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const elevation = positionWorld.y.div(radius);
  const rock = texture(map, positionWorld.xz.mul(0.009).add(positionWorld.y.mul(0.013))).r;
  const mist = exp(elevation.max(0).mul(-31));
  const shade = dot(normalize(normalWorld), sky.sun).abs().mul(0.69).add(rock.mul(0.28));
  const veil = sky.haze.mul(0.24).add(distant ? 0.3 : 0.088).add(mist.mul(0.28)).add(shade.mul(0.076));
  const land = mix(sky.zenith, sky.shadow, shade).mul(0.41);
  material.colorNode = mix(land, sky.horizon, veil);
  return new THREE.Mesh(geo, material);
}

export function createCoast(sky: Sky, map: THREE.Texture) {
  const material = new THREE.MeshBasicNodeMaterial();
  const tint = attribute('tint', 'vec4');
  const n = normalize(normalWorld);
  const wet = smoothstep(0.5, 3.2, positionWorld.y).mul(0.47).add(0.53);
  const grain = texture(map, positionWorld.xy.add(positionWorld.z.mul(0.26)).mul(0.12)).r;
  const rock = tint.w.negate().max(0);
  const detail = mix(vec3(1), vec3(grain.mul(1.28).add(0.34)), rock);
  const ambient = mix(sky.shadow, sky.cloud, 0.38).add(sky.zenith.mul(0.24));
  const shadow = n.y.mul(0.4).add(0.72).mul(ambient);
  const diffuse = dot(n, sky.sun).max(0).mul(sky.light).mul(sky.glint).mul(1.75);
  const paint = tint.xyz.mul(detail).mul(shadow.add(diffuse)).mul(wet);
  const blink = pow(cos(sky.time.mul(1.6)).mul(0.5).add(0.5), 12);
  const glow = tint.w.max(0).mul(sky.night.mul(0.68).add(0.45).add(blink.mul(2)));
  const haze = length(cameraPosition.sub(positionWorld)).mul(sky.haze).mul(0.0004)
    .add(exp(positionWorld.y.max(0).mul(-0.69)).mul(0.07));
  material.colorNode = mix(paint, sky.horizon, haze).add(vec3(1, 0.44, 0.11).mul(glow));
  const tower = new THREE.Mesh(lighthouse(), material);

  const flare = new THREE.SpriteNodeMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const r = length(uv().sub(vec2(0.5)));
  flare.colorNode = vec3(1, 0.48, 0.13).mul(exp(r.mul(-13))).mul(blink.mul(3.5).add(sky.night).add(0.26));
  const lantern = new THREE.Sprite(flare);
  lantern.position.set(0, 32.38, 2.24);
  lantern.scale.setScalar(25);
  tower.add(lantern);
  const distant = headland(1450, 4, sky, map), near = headland(780, 2, sky, map);
  return {
    tower, distant, near,
    update() {
      const { x, y, z } = sky.shore.value;
      tower.position.set(x, 0, y);
      tower.scale.setScalar(z);
    },
    dispose() {
      for (const mesh of [tower, near, distant]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      flare.dispose();
    },
  };
}
