import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dot, exp, float, fract, fwidth, int,
  length, max, mix, normalize, positionGeometry, positionWorld, pow, reflect, reflector, refract,
  smoothstep, texture, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { BOTTOM_DEPTH } from './caustics';
import { skyLight } from './sky';
import { LENGTHS } from './spectrum';
import type { Sky } from './weather';

// Concentric, logarithmically spaced rings spend most vertices close to the
// observer. The material coordinates remain fixed in world space as we orbit.
function oceanGrid(segments: number, rings: number) {
  const points = new Float32Array((rings + 1) * segments * 3);
  const index = new Uint32Array(rings * segments * 6);
  for (let i = 0; i <= rings; i++) {
    const radius = 1.9 * Math.expm1(7 * i / rings);
    for (let j = 0; j < segments; j++) {
      const angle = 2 * Math.PI * j / segments;
      const a = i * segments + j, b = i * segments + (j + 1) % segments;
      points[3 * a] = radius * Math.sin(angle);
      points[3 * a + 2] = -radius * Math.cos(angle);
      if (i < rings) index.set([a, b, a + segments, b, b + segments, a + segments], a * 6);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

interface WaveMaps {
  size: number;
  displacement: THREE.Texture;
  surface: THREE.Texture;
}

export function createWater(sky: Sky, waves: WaveMaps, noiseMap: THREE.Texture, causticMap: THREE.Texture) {
  const { sun, light, speed, deep, crest, time, clarity, glint, foam } = sky;
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const noise = texture(noiseMap);
  const coord = positionGeometry.xz.add(cameraPosition.xz);
  const uv = (p: THREE.Node<'vec2'>, layer: number) => p.div(LENGTHS[layer]).add(0.5 / waves.size);
  const offset = (layer: number) =>
    texture(waves.displacement, uv(coord, layer)).depth(int(layer)).level(float(0)).xyz;
  const dist = length(positionGeometry.xz);
  const height = offset(0).mul(smoothstep(325, 1650, dist).oneMinus())
    .add(offset(1).mul(smoothstep(38, 155, dist).oneMinus()))
    .add(offset(2).mul(smoothstep(4, 17, dist).oneMinus()));
  material.positionNode = positionGeometry.add(height);

  const q = varying(coord);
  const eye = cameraPosition.sub(positionWorld);
  const range = length(eye);
  const view = normalize(eye);
  const slope = (layer: number) => texture(waves.surface, uv(q, layer)).depth(int(layer));
  const long = slope(0), mid = slope(1), fine = slope(2);
  const far = smoothstep(38, 175, range).oneMinus();
  const near = smoothstep(7, 36, range).oneMinus();
  const gradients = long.xy.mul(smoothstep(95, 740, range).mul(0.95).oneMinus())
    .add(mid.xy.mul(far)).add(fine.xy.mul(near));
  const normal = normalize(vec3(gradients.x, 1, gradients.y));
  const facing = dot(view, normal).clamp(0.015, 1);
  const fresnel = pow(facing.oneMinus(), 5).mul(0.79).add(0.028)
    .mul(smoothstep(35, 320, range).mul(0.42).oneMinus());
  const reflected = reflect(view.negate(), normal);

  // Project the reflected world ray into the mirrored camera. Above the
  // screen border continue with the same analytic sky and solar aureole.
  const mirror = reflector({ resolutionScale: 0.4, bounces: false, generateMipmaps: true });
  mirror.target.rotation.x = -Math.PI / 2;
  const clip = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(reflected.mul(vec3(1, -1, 1)), 0)));
  const ndc = clip.xy.div(clip.w.max(0.01));
  mirror.uvNode = vec2(0.5).sub(ndc.mul(0.5));
  const inFrame = smoothstep(0.69, 0.992, max(abs(ndc.x), abs(ndc.y))).oneMinus()
    .mul(smoothstep(0.003, 0.088, reflected.y)).mul(0.77);
  const reflectedSky = mix(skyLight(sky, reflected), mirror.rgb, inFrame);
  const indirect = mix(deep.mul(0.8), reflectedSky, smoothstep(-0.2, 0.17, reflected.y));

  // Backlit crests transmit more blue-green light than the body of the wave.
  const toward = dot(view, sun).negate().max(0);
  const relativeHeight = positionWorld.y.div(speed.mul(speed).mul(0.012).add(0.1));
  const peak = smoothstep(-0.23, 1.32, relativeHeight);
  const backlight = dot(normal, sun).negate().add(0.24).clamp(0, 1);
  const scatter = peak.mul(toward.mul(0.68).add(0.32)).mul(backlight.mul(1.13).add(0.09));
  const body = deep.mul(relativeHeight.mul(0.27).add(0.9).max(0.26))
    .add(crest.mul(scatter.mul(glint.mul(0.56).add(0.42))));

  const refracted = refract(view.negate(), normal, 1 / 1.333);
  const bottom = positionWorld.xz.add(refracted.xz.mul(BOTTOM_DEPTH).div(refracted.y.negate().max(0.4)));
  // Integrate a small footprint of the sun instead of a point source.
  const floor = mix(bottom, positionWorld.xz, sky.layer.equal(3).toFloat());
  const causticUV = floor.div(LENGTHS[1]).add(0.5);
  const blur = 0.82 / causticMap.width;
  const lightMap = texture(causticMap);
  const irradiance = lightMap.sample(causticUV.add(vec2(blur, blur))).r
    .add(lightMap.sample(causticUV.add(vec2(blur, -blur))).r)
    .add(lightMap.sample(causticUV.add(vec2(-blur, blur))).r)
    .add(lightMap.sample(causticUV.sub(blur)).r).mul(0.25).min(4.5);
  const sand = noise.sample(bottom.mul(0.055)).r.mul(0.38).add(0.64);
  const lagoon = crest.mul(sand).mul(irradiance.mul(0.35).add(0.34));
  const transmission = mix(body, lagoon, clarity.mul(far).mul(smoothstep(0.015, 0.74, facing)));
  const water = mix(transmission, indirect, fresnel);

  // A narrow lobe for the sun path, broadened where subpixel waves fade.
  const halfVector = normalize(view.add(sun));
  const rough = near.oneMinus().mul(0.0015).add(0.00062);
  const delta = dot(halfVector, normal).clamp(0, 1).oneMinus().div(rough);
  const spec = float(6.5).div(delta.add(1).pow(2)).mul(near.mul(0.72).add(0.28));
  const sparkle = light.mul(glint).mul(spec).mul(smoothstep(0.005, 0.11, facing));

  const textureUV = q.mul(vec2(0.052, 0.123)).add(vec2(time.mul(0.004), 0));
  const patch = noise.sample(textureUV);
  const bubble = noise.sample(q.mul(0.38).add(patch.r.mul(0.032)));
  const froth = noise.sample(q.mul(vec2(0.18, 0.27)).add(bubble.r.mul(0.049)));
  const lines = bubble.b.mul(0.56).add(patch.b.mul(0.24)).add(froth.b.mul(0.2));
  const jacobian = long.z.mul(mix(float(1), mid.z, far)).mul(mix(float(1), fine.z, near));
  const history = max(long.w, mid.w.mul(far).mul(0.75));
  const surfDistance = length(positionWorld.xz.sub(sky.shore.xy).div(sky.shore.z).mul(vec2(0.55, 1)));
  const breaker = smoothstep(14, 23, surfDistance).oneMinus().mul(smoothstep(7, 18, surfDistance));
  const turbulence = patch.r.sub(0.5).mul(0.48).add(froth.r.sub(0.5).mul(0.36));
  const breaking = jacobian.oneMinus().add(history.mul(0.29)).add(turbulence);
  const spray = breaking.mul(foam).add(lines.mul(0.24)).add(breaker.mul(0.81).mul(foam));
  const bubbles = lines.mul(0.46).add(bubble.a.mul(0.13)).add(froth.r.mul(0.37)).add(0.34);
  const lace = smoothstep(0.11, 0.33, lines).oneMinus();
  const caps = smoothstep(0.51, 0.87, spray).mul(bubbles).mul(lace.mul(0.34).add(0.68))
    .mul(smoothstep(0, 0.25, foam)).mul(smoothstep(240, 670, range).oneMinus()).min(1);
  const white = sky.whitecap.mul(dot(normal, sun).mul(0.28).add(0.72)).mul(peak.mul(0.29).add(0.71));
  const shoreOcclusion = smoothstep(8, 26, surfDistance).mul(0.67).add(0.33);
  const color = mix(water.add(sparkle).mul(shoreOcclusion), white, caps);
  const mist = exp(range.mul(sky.haze).mul(-0.0048)).oneMinus();
  const ocean = mix(color, sky.horizon, mist.mul(0.81));

  // Four contour intervals on each side of mean sea level. Fade subpixel
  // contours at grazing angles to keep the distant surface stable.
  const level = positionWorld.y.div(sky.heightLimit);
  const elevation = mix(vec3(0.003, 0.02, 0.09), vec3(0.018, 0.39, 0.5), level.add(1).clamp(0, 1).pow(1.3));
  const relief = mix(elevation, vec3(1, 0.72, 0.24), level.clamp(0, 1));
  const intervals = level.mul(4);
  const width = fwidth(intervals).max(0.0001);
  const edge = abs(fract(intervals.add(0.5)).sub(0.5));
  const contour = smoothstep(0, width.mul(1.2), edge).oneMinus().mul(smoothstep(0.12, 0.48, width).oneMinus());
  const heightView = mix(relief, vec3(0.87, 1, 1), contour.mul(0.6));
  const foamView = mix(vec3(0.009, 0.025, 0.045), vec3(1), caps);
  const causticView = vec3(0.042, 0.36, 0.46).mul(irradiance);
  material.colorNode = mix(mix(ocean, heightView, sky.layer.equal(1).toFloat()), mix(foamView, causticView,
    sky.layer.equal(3).toFloat()), sky.layer.greaterThan(1).toFloat());

  const mesh = new THREE.Mesh(waves.size > 64 ? oceanGrid(880, 400) : oceanGrid(480, 240), material);
  mesh.frustumCulled = false;
  return { mesh, mirror };
}
