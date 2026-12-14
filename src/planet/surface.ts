import * as THREE from 'three/webgpu';
import {
  cameraPosition, cross, dFdx, dFdy, dot, float, fwidth, length, max, min, mix, normalize,
  positionWorld, smoothstep, varying, vec3,
} from 'three/tsl';
import { atmosphere } from './atmosphere';
import { cloudField, terrainField, type Noise } from './field';
import { patchVertex } from './tiles';
import type { PlanetUniforms } from './worlds';

export function createSurface(state: PlanetUniforms, noise: Noise) {
  const material = new THREE.MeshBasicNodeMaterial();
  const { sun, offset, sea, relief, coverage, drift, pixelAngle, water, lava } = state;
  const tile = patchVertex(state.split);
  const vertex = tile.direction;
  const displacement = terrainField(noise, vertex, offset,
    length(cameraPosition.sub(vertex)).mul(pixelAngle), sea, relief);
  material.positionNode = vertex.mul(displacement.height.add(1));

  // Re-evaluate the continuous field per fragment for coasts and sub-grid
  // relief. A screen-space footprint suppresses unresolved high octaves.
  const range = length(cameraPosition.sub(positionWorld));
  const view = normalize(cameraPosition.sub(positionWorld));
  const n = normalize(positionWorld);
  const field = terrainField(noise, n, offset, range.mul(pixelAngle), sea, relief);
  const { height, elevation, mountains, rock } = field;
  const lifted = n.mul(height.mul(0.69).add(1));
  const gradient = normalize(cross(dFdx(lifted), dFdy(lifted)));
  const outward = gradient.mul(dot(gradient, n).sign());
  const geometry = normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
  const face = geometry.mul(dot(geometry, n).sign());
  const normal = normalize(mix(outward, face, float(0.22)));
  const facing = dot(n, sun);
  const day = smoothstep(-0.09, 0.15, facing);
  const light = dot(normal, sun).max(0).mul(day);
  const shoreWidth = max(fwidth(elevation).mul(0.75), 0.002);
  const land = smoothstep(shoreWidth.negate(), shoreWidth, elevation);
  // Surface-space detail remains legible on steep and near-vertical cliffs.
  const nearby = smoothstep(0.08, 0.48, range).oneMinus();
  const detail = noise(positionWorld.mul(184).add(offset));
  const grains = noise(positionWorld.mul(731).add(offset));
  const fine = noise(positionWorld.mul(3430).add(grains.rgb.mul(1.3)));
  const strata = height.mul(11800).add(detail.a.mul(2.8)).add(grains.r).sin();
  const patina = fine.r.mul(0.29).add(grains.b.mul(0.18)).add(strata.mul(0.078)).sub(0.235);
  const aridity = rock.mul(0.68).add(n.y.abs().mul(9.5).sin().mul(0.18))
    .add(detail.g.mul(0.15)).add(elevation.mul(0.24)).sub(0.04);
  const plains = mix(state.plain.rgb, state.dry.rgb, smoothstep(0.28, 0.76, aridity));
  const shore = smoothstep(0, 0.034, elevation);
  const uplands = mix(state.shore.rgb, plains, shore);
  const high = smoothstep(0.016, 0.4, mountains.add(height.mul(13)));
  const bedrock = mix(uplands, state.ridge.rgb, high);
  const chill = height.mul(55).add(n.y.abs().pow(4).mul(0.92)).add(detail.x.mul(0.085));
  const ice = smoothstep(state.snow.sub(0.055), state.snow.add(0.08), chill);
  const continent = mix(bedrock, state.peak.rgb, ice)
    .mul(detail.r.mul(0.34).add(grains.x.mul(0.17)).add(0.75))
    .mul(patina.mul(nearby).add(1));

  const shallows = smoothstep(-0.094, 0.006, elevation).pow(1.85);
  const ripples = noise(n.mul(4700).add(vec3(state.time.mul(0.48), 0, state.time.mul(0.22))));
  const fresnel = dot(view, n).clamp(0, 1).oneMinus().pow(3).mul(water).mul(nearby);
  const seaColor = mix(state.deep.rgb, state.shelf.rgb, shallows)
    .mul(detail.a.mul(0.16).add(0.92))
    .add(state.air.rgb.mul(fresnel).mul(ripples.a.mul(0.65).add(0.39)));
  const albedo = mix(seaColor, continent, land);
  const half = normalize(view.add(sun));
  const sheen = dot(half, n).clamp(0, 1);
  const reflection = sheen.pow(190).mul(1.2).add(sheen.pow(29).mul(0.21))
    .mul(grains.y.mul(0.58).add(0.7)).mul(day).mul(land.oneMinus()).mul(water);
  const lightColor = mix(vec3(1.2, 0.34, 0.12), vec3(1, 0.99, 0.98), smoothstep(-0.09, 0.24, facing));
  const diffuse = albedo.mul(light.mul(1.08).add(day.mul(0.19))).mul(lightColor);
  const direct = diffuse.add(lightColor.mul(reflection));

  // Ground projected shadows are offset toward the light. Intersecting the
  // view ray with a higher shell gives the clouds their own parallax.
  const altitude = length(cameraPosition).sub(1);
  const amount = coverage.mul(smoothstep(0.055, 0.32, altitude));
  const projection = dot(cameraPosition, view);
  const span = max(0, projection.mul(projection).sub(dot(cameraPosition, cameraPosition)).add(1.023 ** 2)).sqrt();
  const cloudNormal = normalize(cameraPosition.sub(view.mul(projection.sub(span))));
  const shadowNormal = normalize(n.add(sun.mul(float(0.014).div(facing.max(0.3)))));
  const sky = cloudField(noise, cloudNormal, drift, amount);
  const shadow = cloudField(noise, shadowNormal, drift, amount);
  const cloudColor = vec3(0.9, 0.95, 1).mul(dot(cloudNormal, sun).add(0.12).clamp(0, 1).pow(0.63))
    .mul(lightColor).mul(shadow.mul(0.32).oneMinus()).add(vec3(0.002, 0.004, 0.008));
  const nightside = albedo.mul(vec3(0.018, 0.028, 0.054));
  const city = smoothstep(0.57, 0.78, noise(n.mul(59)).r).mul(smoothstep(0.62, 0.9, grains.g))
    .mul(land).mul(smoothstep(0.015, 0.21, elevation).oneMinus()).mul(water)
    .mul(day.oneMinus()).mul(1.8);
  // Veins follow fractures in the crust, with a slow thermal pulse.
  const faults = noise(positionWorld.mul(65).add(detail.rgb.mul(0.49)).add(grains.rgb.mul(0.13)));
  const cracks = faults.g.sub(0.49).abs().mul(-86).exp().mul(smoothstep(0.28, 0.74, faults.r));
  const heat = state.time.mul(1.4).add(detail.b.mul(7)).sin().mul(0.2).add(0.85);
  const magma = elevation.abs().mul(-44).exp().add(cracks.mul(heat)).add(
    smoothstep(0.12, 0.38, elevation.negate()).mul(detail.y.mul(0.6).add(0.17)),
  ).mul(lava);
  const emission = vec3(1, 0.48, 0.12).mul(city).add(vec3(3.5, 0.34, 0.012).mul(magma.pow(1.85)))
    .add(vec3(0.52, 0.02, 0.004).mul(magma));
  const ground = direct.mul(shadow.mul(0.74).oneMinus()).add(nightside).add(emission);
  const globe = atmosphere(mix(ground, cloudColor, sky), view.negate(), range, state);

  const uv = varying(tile.local), lod = varying(tile.level);
  const border = min(uv, uv.oneMinus()).div(fwidth(uv).max(0.00001));
  const line = smoothstep(0.18, 1.18, min(border.x, border.y)).oneMinus();
  const guide = mix(vec3(0.05, 1.35, 1.1), vec3(1.8, 0.56, 0.11), lod.div(9).clamp(0, 1));
  material.colorNode = mix(globe, guide, state.boundaries.mul(line.mul(0.9).add(0.07)));
  return material;
}
