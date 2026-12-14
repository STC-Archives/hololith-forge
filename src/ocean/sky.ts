import * as THREE from 'three/webgpu';
import {
  atan, cameraPosition, clamp, dot, exp, float, fract, length, mix, normalize, positionWorld,
  pow, smoothstep, texture, vec2, vec3,
} from 'three/tsl';
import type { Sky } from './weather';

export function skyLight(sky: Sky, ray: THREE.Node<'vec3'>) {
  const cosAngle = dot(ray, sky.sun).clamp(0, 1);
  const elevation = exp(ray.y.max(0).mul(-8.3));
  const towardSun = pow(cosAngle, 6);
  const air = mix(sky.zenith, sky.horizon, elevation.mul(towardSun.mul(0.36).add(0.64)));
  const aureole = pow(cosAngle, 18).mul(0.18).add(pow(cosAngle, 120).mul(0.47));
  return air.add(sky.light.mul(aureole).mul(sky.glint));
}

export function createSky(sky: Sky, map: THREE.Texture) {
  const { sun, light, drift, coverage, night, glint } = sky;
  const noise = texture(map);
  const ray = normalize(positionWorld.sub(cameraPosition));
  const distance = length(ray.sub(sun));
  const base = skyLight(sky, ray);
  const y = ray.y.max(0);
  // Integer wraps around the horizon, with a compressed vertical scale
  // in the distance. This avoids projecting through a singularity at y=0.
  const azimuth = atan(ray.x, ray.z.negate()).div(2 * Math.PI);
  const plane = vec2(azimuth, y.add(0.002).sqrt());
  const high = plane.mul(vec2(3, 1.63)).add(vec2(drift, 0.17));
  const warp = noise.sample(high).r;
  const wisps = noise.sample(high.mul(2).add(warp.mul(0.08))).r.mul(0.63)
    .add(noise.sample(high.mul(5).sub(warp.mul(0.12))).r.mul(0.37));
  const skyColor = mix(base, sky.cloud, smoothstep(0.42, 0.77, wisps).mul(0.22));

  const uv = plane.mul(vec2(3, 0.78)).add(vec2(drift.add(0.15), 0.22));
  const layer = noise.sample(uv).r;
  const wispUV = uv.mul(3).add(vec2(layer, warp).mul(0.14));
  const edge = noise.sample(wispUV).r;
  const billows = noise.sample(uv.mul(9).add(edge.mul(0.17))).r;
  const detail = noise.sample(uv.mul(23).add(billows.mul(0.09))).r;
  const density = layer.mul(0.55).add(edge.mul(0.26)).add(billows.mul(0.13)).add(detail.mul(0.06));
  const storm = smoothstep(0.55, 0.83, coverage);
  const deck = density.add(coverage).sub(1.05).add(smoothstep(0.26, 0.5, y).mul(0.042))
    .sub(storm.mul(smoothstep(0.03, 0.21, y).oneMinus()).mul(0.15));
  const cutout = smoothstep(0.025, 0.24, distance).oneMinus().mul(glint).mul(0.26);
  const weather = deck.sub(cutout);
  const opacity = smoothstep(-0.027, 0.055, weather).mul(smoothstep(0.003, 0.064, y));
  const sunward = noise.sample(uv.add(vec2(0.012, 0.014))).r;
  const shadows = layer.sub(sunward).mul(1.12).add(edge.sub(0.5).mul(0.62));
  const direct = clamp(shadows.add(0.54).sub(weather.mul(1.54)).add(billows.sub(0.5).mul(0.48)),
    0, 1).mul(storm.mul(0.61).oneMinus());
  const silver = exp(distance.mul(-3.1)).mul(glint).mul(exp(weather.max(0).mul(-18)));
  const clouds = mix(sky.shadow, sky.cloud, direct)
    .add(light.mul(silver.mul(0.95))).add(light.mul(0.10).mul(detail).mul(glint));

  const moon = noise.sample(ray.xy.mul(9.2)).r.mul(0.4).add(0.72);
  const body = mix(vec3(1, 0.91, 0.61), vec3(0.76, 0.91, 1).mul(moon), night);
  const disc = smoothstep(0.0205, 0.0219, distance).oneMinus();
  const halo = exp(distance.mul(-22)).mul(1.13).add(exp(distance.mul(-68)).mul(1.9));
  const solar = body.mul(disc).mul(mix(float(2.35), float(1.27), night)).add(light.mul(halo).mul(night.mul(0.61).oneMinus())).mul(glint);
  const starUV = ray.xy.div(ray.z.abs().add(0.45)).mul(420);
  const star = noise.sample(starUV.floor().add(0.5).div(512)).level(float(0)).a;
  const radius = length(fract(starUV).sub(0.5));
  const stars = smoothstep(0.991, 1, star).mul(smoothstep(0.02, 0.32, radius).oneMinus())
    .mul(night).mul(smoothstep(0.075, 0.36, y));
  const painted = mix(skyColor.add(solar).add(stars), clouds, opacity);
  const horizon = mix(sky.horizon, base, float(0.38));
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  material.colorNode = mix(horizon, painted, smoothstep(-0.035, 0.015, ray.y));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 32), material);
  dome.renderOrder = 8;
  dome.frustumCulled = false;
  return dome;
}
