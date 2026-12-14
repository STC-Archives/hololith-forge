import * as THREE from 'three/webgpu';
import {
  abs, cos, exp, float, length, mix, pow, screenSize, screenUV, smoothstep, texture,
  uniform, uv, vec2, vec3,
} from 'three/tsl';
import { drives } from './stern';

function starMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1536;
  const ctx = canvas.getContext('2d')!;
  let seed = 41;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 3900; i++) {
    const x = random() * 1536, y = random() * 1536, r = 0.45 + random() ** 7 * 1.16;
    const tint = i % 7 === 0 ? '#ffddaa' : '#cbe2ff';
    ctx.fillStyle = tint;
    ctx.globalAlpha = 0.28 + random() * 0.72;
    ctx.fillRect(x, y, r, r);
    if (i % 103 === 0) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 11);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.08, tint + 'af');
      glow.addColorStop(0.21, tint + '19');
      glow.addColorStop(0.52, tint + '05');
      glow.addColorStop(1, tint + '00');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 11, y - 11, 22, 22);
      ctx.fillRect(x - 7, y - 0.42, 14, 0.84);
      ctx.fillRect(x - 0.42, y - 7, 0.84, 14);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

export function createSpace(noise: THREE.Texture, time: THREE.Node<'float'>) {
  const stars = starMap();
  const drift = uniform(new THREE.Vector2());
  const aspect = screenSize.x.div(screenSize.y);
  const p = screenUV.sub(0.5).mul(vec2(aspect, 1)).add(drift);
  const grains = texture(stars, p.mul(0.67));
  const dust = texture(noise);
  const q = vec2(p.x, p.y.add(p.x.mul(0.36)));
  const cloud = dust.sample(q.mul(0.31).add(0.68)).r;
  const swirl = dust.sample(q.mul(vec2(0.53, 1.1)).add(cloud.mul(0.16))).r;
  const wisps = dust.sample(q.mul(1.21).add(swirl.mul(0.16))).r;
  const band = exp(abs(q.y.add(swirl.sub(0.5).mul(0.42))).mul(-4.3));
  const veil = pow(cloud.mul(0.41).add(swirl.mul(0.4)).add(wisps.mul(0.26)), 2.8).mul(band);
  const nebula = mix(vec3(0.24, 0.125, 0.068), vec3(0.055, 0.15, 0.29), smoothstep(-0.67, 0.14, p.x));
  const sky = vec3(0.003, 0.007, 0.016).add(nebula.mul(veil)).add(grains.rgb.mul(grains.a).mul(1.45));

  const planet = p.sub(vec2(aspect.mul(-0.41), 1.11));
  const limb = length(planet).sub(0.795);
  const clouds = dust.sample(planet.mul(vec2(0.46, 1.64)).add(cloud.mul(0.15))).r;
  const light = smoothstep(-0.46, 0.29, planet.x.negate());
  const daylight = vec3(0.13, 0.29, 0.53).mul(light);
  const cloudBand = dust.sample(planet.mul(vec2(1.1, 4.2)).add(clouds.mul(0.21))).r;
  const land = smoothstep(0.4, 0.87, clouds.mul(0.6).add(cloudBand.mul(0.48)));
  const surface = vec3(0.004, 0.009, 0.018).add(daylight.mul(land.mul(0.65).add(0.16)).mul(exp(limb.min(0).mul(21))));
  const air = exp(abs(limb).mul(-305)).add(exp(abs(limb).mul(-48)).mul(0.45)).add(exp(abs(limb).mul(-15)).mul(0.17));
  const backdrop = mix(surface, sky, smoothstep(-0.001, 0.001, limb)).add(daylight.mul(air))
    .mul(float(1).sub(smoothstep(0.21, 0.85, length(screenUV.sub(0.5))).mul(0.63)));

  const plume = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  plume.forceSinglePass = true;
  const radius = abs(uv().y.sub(0.5));
  const scintillation = cos(time.mul(7).sub(uv().x.mul(22))).mul(0.05).add(0.95);
  const power = uniform(1);
  plume.colorNode = mix(vec3(0.035, 0.19, 1), vec3(0.35, 0.81, 1.6), exp(radius.mul(-16)));
  plume.opacityNode = pow(uv().x.oneMinus(), 2.3).mul(exp(radius.mul(-11))).mul(scintillation).mul(power);
  const plane = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
  const exhaust = new THREE.Group();
  for (const { x, y, z, r } of drives) {
    for (const offset of z ? [-z, z] : [0]) {
      const jet = new THREE.Mesh(plane, plume);
      jet.position.set(x - 0.28 * r, y, offset);
      jet.scale.set(5.8 * r, 1.98 * r, 1);
      exhaust.add(jet);
    }
  }
  const direction = new THREE.Vector3();
  return {
    backdrop, exhaust, power,
    update(camera: THREE.Camera) {
      camera.getWorldDirection(direction);
      drift.value.set(direction.x - 0.56, -direction.y - 0.3).multiplyScalar(0.094);
      for (const jet of exhaust.children) jet.rotation.x = Math.atan2(direction.y, -direction.z);
    },
    dispose() {
      plume.dispose();
      plane.dispose();
      stars.dispose();
    },
  };
}
