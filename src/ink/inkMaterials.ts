import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, dot, exp, instanceIndex, length, mix, normalWorld,
  normalize, positionLocal, positionWorld, reflector, screenUV, sin, smoothstep, texture,
  uniform, vec2, vec3,
} from 'three/tsl';
import { INK_PALETTES, type InkParams, type InkThemeKey } from './types';

export function createInkMaterials(params: InkParams, paper: THREE.Texture) {
  const palette = INK_PALETTES[params.theme];
  const colors = {
    sky: uniform(new THREE.Color(palette.paperSky)),
    horizon: uniform(new THREE.Color(palette.horizonMist)),
    mist: uniform(new THREE.Color(palette.mistColor)),
    ink: uniform(new THREE.Color(palette.inkDark)),
    mid: uniform(new THREE.Color(palette.inkMid)),
    light: uniform(new THREE.Color(palette.inkLight)),
    mineral: uniform(new THREE.Color(palette.mineral)),
    deep: uniform(new THREE.Color(palette.waterDeep)),
    shallow: uniform(new THREE.Color(palette.waterShallow)),
    sun: uniform(new THREE.Color(palette.sunColor)),
  };
  const { sky, horizon, mist, ink, mid, light, mineral, deep, shallow, sun } = colors;
  const night = uniform(0);
  const brush = uniform(params.brushStroke);
  const fog = uniform(params.mistDensity);
  const ripple = uniform(params.rippleStrength);
  const clock = uniform(0);
  const wind = uniform(0);
  const boat = uniform(new THREE.Vector3());
  const lamp = uniform(new THREE.Vector3());
  const sunX = uniform(0.091);
  const p = positionWorld;
  const dir = normalize(p.sub(cameraPosition));
  const range = length(p.xz.sub(cameraPosition.xz));
  const skyDir = normalize(vec3(sunX, 0.205, -1));
  const grain = texture(paper);

  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  {
    const plane = dir.xy.div(dir.z.abs().max(0.3));
    const cloudUV = plane.mul(vec2(0.49, 2.35)).add(vec2(wind.mul(0.002), 0));
    const clouds = grain.sample(cloudUV).r.mul(0.7).add(grain.sample(cloudUV.mul(2.36)).r.mul(0.3));
    const elevation = smoothstep(0.02, 0.47, dir.y.add(clouds.sub(0.5).mul(0.16)));
    const paperSky = mix(horizon, sky, elevation.sqrt());
    const r = length(dir.sub(skyDir));
    const uneven = grain.sample(plane.mul(3.9)).r.sub(0.5);
    const disc = smoothstep(0.037, 0.039, r.add(uneven.mul(0.0026))).oneMinus();
    const halo = exp(r.mul(-11)).mul(night.mul(0.45).add(0.11));
    const wash = mix(paperSky, sun, halo).mul(clouds.mul(0.12).add(0.94));
    const streaks = smoothstep(0.57, 0.86, grain.sample(cloudUV.mul(vec2(1.6, 4))).r);
    const pigment = sun.mul(uneven.mul(0.21).add(1)).add(vec3(0.054, 0.027, 0.008)
      .mul(smoothstep(0.16, 0.24, dir.y).oneMinus()));
    skyMat.colorNode = mix(wash, pigment, disc.mul(streaks.mul(0.23).oneMinus()));
  }

  // Both trees and cliffs must disappear into the same patches of fog.
  const fogUV = vec2(p.x.mul(0.005).add(p.z.mul(0.006)).add(wind.mul(0.003)), p.y.mul(0.038));
  const vaporUV = fogUV.add(grain.sample(fogUV.mul(1.38)).rg.sub(0.5).mul(0.065));
  const vapor = grain.sample(vaporUV).r.mul(0.66).add(grain.sample(vaporUV.mul(2.41)).r.mul(0.34));
  const fogTop = vapor.mul(9.8).add(2.7);
  const cloudBelt = smoothstep(0, 1, p.y.div(fogTop)).oneMinus()
    .add(smoothstep(0.47, 0.82, vapor).mul(0.62)).mul(smoothstep(29, 55, range));
  const haze = smoothstep(23, 141, range).mul(0.79)
    .add(smoothstep(21, 55, range).mul(0.13));
  const valleyMist = clamp(cloudBelt.mul(fog).mul(0.91), 0, 0.96);
  const terrainMat = new THREE.MeshBasicNodeMaterial();
  {
    const n = normalize(normalWorld);
    const fold = attribute('groove', 'float');
    const face = dot(n, normalize(vec3(0.76, 0.49, 0.34)));
    const lightness = face.mul(0.32).add(0.34).add(fold.mul(0.32));
    // Vertical dry strokes follow the carved spurs. A slower wash breaks long
    // strokes into groups, while the fine grain leaves pinholes of bare paper.
    const stone = grain.sample(vec2(p.x.add(p.z.mul(0.51)), p.y).mul(0.062));
    const axis = p.x.mul(0.14).add(p.z.mul(0.065)).add(stone.r.mul(0.042));
    const streak = grain.sample(vec2(axis, p.y.mul(0.024).add(p.z.mul(0.027))));
    const lines = grain.sample(vec2(axis.mul(3.05).add(streak.g.mul(0.022)), p.y.mul(0.055)));
    const fissure = smoothstep(0.14, 0.48, streak.r.mul(0.71).add(lines.r.mul(0.29))).oneMinus();
    const textureValue = stone.r.sub(0.5).mul(0.54).add(lines.r.sub(0.5).mul(0.46))
      .add(stone.b.sub(0.5).mul(0.28)).sub(fissure.mul(0.38));
    const bank = smoothstep(14, 49, range).oneMinus();
    const dry = grain.sample(p.xz.mul(0.37).add(p.y.mul(0.06))).r.sub(0.5);
    const value = clamp(lightness.sub(bank.mul(0.16)).add(textureValue.add(dry.mul(bank).mul(0.57)).mul(brush)), 0, 1);
    const rock = mix(ink, mid, smoothstep(0.12, 0.68, value));
    const pale = mix(rock, light, smoothstep(0.58, 1, value).mul(0.86));
    const moss = smoothstep(0.52, 0.82, stone.g).mul(smoothstep(0.32, 0.9, n.y));
    const accent = mix(pale, mineral, moss.mul(0.65));
    const darkFoot = mix(ink, accent, smoothstep(0, 0.32, p.y).mul(0.62).add(0.38));
    // Mix in approximate perceptual space to keep crisp, dark foreground silhouettes.
    const faded = mix(darkFoot.sqrt(), horizon.rgb.sqrt(), haze);
    const washed = mix(faded, mist.rgb.sqrt(), valleyMist);
    terrainMat.colorNode = washed.mul(washed);
  }
  const pineMat = new THREE.MeshBasicNodeMaterial();
  const pineShade = attribute('wash', 'float');
  const leaf = mix(ink, mid, pineShade.mul(pineShade).mul(0.85));
  const treeFog = mix(mix(leaf.sqrt(), horizon.rgb.sqrt(), haze), mist.rgb.sqrt(), valleyMist);
  pineMat.colorNode = treeFog.mul(treeFog);

  const grassMat = new THREE.MeshBasicNodeMaterial();
  const bend = sin(wind.mul(2.7).add(instanceIndex.toFloat().mul(0.32))).mul(0.09);
  grassMat.positionNode = positionLocal.add(vec3(positionLocal.y.mul(positionLocal.y).mul(bend), 0, 0));
  grassMat.colorNode = pineMat.colorNode;

  // Planar reflection renders the actual scene from a mirrored camera. Only
  // the sample coordinates are perturbed, keeping the shoreline watertight.
  const mirror = reflector({ resolutionScale: 0.5, bounces: false });
  mirror.reflector.updateBeforeType = THREE.NodeUpdateType.RENDER;
  const waterMat = new THREE.MeshBasicNodeMaterial();
  {
    const waves = grain.sample(p.xz.mul(vec2(0.053, 0.33)).add(vec2(wind.mul(0.017), wind.mul(-0.048))));
    const detail = grain.sample(p.xz.mul(vec2(0.16, 0.64)).add(vec2(wind.mul(-0.025), wind.mul(0.067))));
    const close = smoothstep(12, 64, range).oneMinus();
    const current = waves.r.sub(0.5).add(detail.g.sub(0.5).mul(0.31));
    const delta = p.xz.sub(boat.xz);
    const radius = length(delta.mul(vec2(0.48, 1)));
    const ring = sin(radius.mul(17).sub(clock.mul(3)).add(waves.r));
    const wake = ring.mul(exp(radius.mul(-0.95)));
    const displacement = vec2(waves.g.sub(0.5).mul(0.009), current.mul(0.084).add(wake.mul(0.022)))
      .mul(close.mul(0.87).add(0.13)).mul(ripple);
    mirror.uvNode = screenUV.flipX().add(displacement);
    const reflected = mirror.rgb.max(0).sqrt();
    const river = mix(deep, shallow, smoothstep(7, 50, range).mul(0.69).add(0.26));
    const amount = close.mul(0.19).add(0.5).add(current.mul(0.11));
    const reflection = mix(river.sqrt(), reflected, amount);
    const lampRay = normalize(vec3(lamp.x, lamp.y.negate(), lamp.z).sub(cameraPosition));
    const lampDistance = length(dir.sub(lampRay).xy.mul(vec2(66, 19)));
    const streak = exp(lampDistance.mul(-1.8)).mul(detail.g.mul(0.91).add(0.09));
    const sunPath = exp(abs(dir.x.sub(skyDir.x)).mul(-28));
    const glitter = smoothstep(0.62, 0.86, waves.r.mul(0.65).add(detail.g.mul(0.35)));
    const lightPath = sun.mul(sunPath).mul(glitter.add(0.055)).mul(night.mul(0.32).add(0.22));
    const curl = smoothstep(0.82, 1, ring).mul(exp(radius.mul(-0.88)));
    const highlights = mist.mul(glitter.mul(0.23).add(current.mul(0.045)).add(curl.mul(0.26)).mul(close).mul(ripple));
    const wet = reflection.mul(reflection).add(highlights).add(lightPath)
      .add(vec3(1, 0.28, 0.036).mul(streak).mul(night.mul(0.83).add(0.33)));
    waterMat.colorNode = wet.mul(exp(radius.mul(-1.52)).mul(0.83).oneMinus());
  }

  function applyTheme(theme: InkThemeKey) {
    const pal = INK_PALETTES[theme];
    sky.value.set(pal.paperSky);
    horizon.value.set(pal.horizonMist);
    mist.value.set(pal.mistColor);
    ink.value.set(pal.inkDark);
    mid.value.set(pal.inkMid);
    light.value.set(pal.inkLight);
    mineral.value.set(pal.mineral);
    deep.value.set(pal.waterDeep);
    shallow.value.set(pal.waterShallow);
    sun.value.set(pal.sunColor);
    night.value = theme === 'moonlit' ? 1 : 0;
  }

  function syncParams(next: InkParams) {
    applyTheme(next.theme);
    brush.value = next.brushStroke;
    fog.value = next.mistDensity;
    ripple.value = next.rippleStrength;
  }

  return {
    skyMat, terrainMat, waterMat, pineMat, grassMat, mirror, clock, wind, boat, lamp, sunX, ink, mid,
    applyTheme, syncParams,
    dispose() {
      [skyMat, terrainMat, waterMat, pineMat, grassMat, mirror].forEach(resource => resource.dispose());
    },
  };
}
