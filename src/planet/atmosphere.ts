import * as THREE from 'three/webgpu';
import {
  cameraPosition, dot, exp, float, length, max, mix, normalize, positionGeometry, positionWorld,
  smoothstep, vec3,
} from 'three/tsl';
import type { Noise, Scalar, Vector } from './field';
import type { PlanetUniforms } from './worlds';

// Integrate the same shell along rays ending at terrain and rays missing it.
// Distances are in planet radii. The scale height is exaggerated for the demo.
export function atmosphere(color: Vector, ray: Vector, distance: Scalar, state: PlanetUniforms) {
  const { sun, density, air } = state;
  const b = dot(cameraPosition, ray);
  const impact = dot(cameraPosition, cameraPosition).sub(b.mul(b));
  const chord = max(float(1.085 ** 2).sub(impact), 0).sqrt();
  const start = max(0, b.negate().sub(chord));
  const end = b.negate().add(chord).min(distance);
  const segment = end.sub(start).max(0);
  const step = segment.div(8);
  let depth: Scalar = float(0), daylight: Scalar = float(0);
  for (let i = 0; i < 8; i++) {
    const p = cameraPosition.add(ray.mul(start.add(step.mul(i + 0.5))));
    const altitude = length(p).sub(1).max(0);
    const particles = exp(altitude.mul(-83));
    const lit = smoothstep(-0.16, 0.18, dot(p, sun).add(altitude.mul(1.5).sqrt()));
    depth = depth.add(particles);
    daylight = daylight.add(particles.mul(lit));
  }
  const light = daylight.div(depth.add(0.0001));
  const optical = depth.mul(step).mul(density).mul(12);
  const forward = dot(ray, sun).clamp(0, 1);
  const phase = forward.pow(7).mul(0.43).add(0.87);
  const haze = exp(air.rgb.mul(optical).negate()).oneMinus();
  const edge = smoothstep(0.96, 1.011, impact);
  const warm = vec3(1, 0.52, 0.26).mul(forward.pow(90).mul(2.7).add(forward.pow(15).mul(0.18)));
  const scattering = haze.mul(air.rgb.mul(0.48).add(0.54)).mul(phase)
    .add(haze.zxy.mul(haze).mul(edge).mul(0.85))
    .add(warm.mul(exp(optical.negate()).oneMinus()));
  return color.mul(haze.oneMinus()).add(scattering.mul(light.mul(0.985).add(0.015)));
}

export function createSpace(state: PlanetUniforms, noise: Noise) {
  const ray = normalize(positionWorld.sub(cameraPosition));
  function stars(scale: number, threshold: number, radius: number) {
    // Spherical cells avoid longitude seams and compressed polar stars.
    const p = ray.mul(scale);
    const cell = noise(p.floor());
    const distance = length(p.fract().sub(cell.xyz.mul(0.66).add(0.17)));
    const magnitude = smoothstep(threshold, 1, cell.w);
    const width = magnitude.mul(0.68).add(0.32).mul(radius);
    const spot = smoothstep(float(0), width, distance).oneMinus();
    const tint = mix(vec3(0.46, 0.66, 1), vec3(1, 0.78, 0.55), cell.x);
    return tint.mul(spot.mul(magnitude).mul(1.7));
  }
  const cloud = noise(ray.mul(3.4));
  const dust = ray.add(cloud.xyz.sub(0.5).mul(0.08));
  const band = dot(ray, vec3(-0.42, 0.9, 0.08)).add(cloud.x.sub(0.5).mul(0.16)).abs();
  const nebula = noise(dust.mul(11)).r.mul(0.55).add(noise(dust.mul(27)).g.mul(0.25))
    .add(noise(dust.mul(75)).b.mul(0.14)).add(noise(dust.mul(210)).r.mul(0.06));
  const glow = exp(band.mul(-10)).mul(nebula.pow(3)).mul(0.19);
  const tint = mix(vec3(0.26, 0.58, 1), vec3(0.96, 0.4, 0.51), cloud.b);
  const base = vec3(0.0014, 0.0027, 0.0075).add(tint.mul(glow));
  const daylight = smoothstep(-0.22, 0.18, dot(normalize(cameraPosition), state.sun))
    .mul(smoothstep(1.05, 1.24, length(cameraPosition)).oneMinus()).mul(state.density.mul(2).min(1));
  const galaxy = base.add(stars(117, 0.936, 0.185)).add(stars(274, 0.91, 0.235).mul(0.55))
    .mul(daylight.oneMinus());
  const angle = length(ray.sub(state.sun));
  const light = exp(angle.mul(-12)).mul(0.3).add(exp(angle.mul(-54)).mul(3.4))
    .add(smoothstep(0.017, 0.018, angle).oneMinus().mul(14));
  const space = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  space.colorNode = atmosphere(galaxy.add(vec3(1, 0.81, 0.62).mul(light)), ray, float(50), state);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(30, 48, 32), space);
  dome.frustumCulled = false;
  dome.renderOrder = 5;

  const stone = new THREE.MeshBasicNodeMaterial();
  const n = normalize(positionGeometry);
  const rock = noise(n.mul(4)).r.mul(0.55).add(noise(n.mul(13)).g.mul(0.3))
    .add(noise(n.mul(56)).a.mul(0.15));
  const incidence = dot(n, state.sun).max(0);
  stone.colorNode = vec3(0.58, 0.57, 0.55).mul(rock.pow(1.4)).mul(incidence)
    .add(vec3(0.005, 0.009, 0.019));
  const moon = new THREE.Mesh(new THREE.SphereGeometry(0.37, 64, 40), stone);
  moon.position.set(-4.83, 0.84, -8.9);
  return { dome, moon };
}
