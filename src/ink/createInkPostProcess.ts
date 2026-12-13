import * as THREE from 'three/webgpu';
import { clamp, dot, float, length, mix, pass, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { INK_PALETTES, type InkParams } from './types';

export function createInkPostProcess(
  renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
  params: InkParams, paper: THREE.Texture,
) {
  const px = uniform(new THREE.Vector2());
  const outline = uniform(params.inkOutline);
  const bleed = uniform(params.inkBleed);
  const grain = uniform(params.paperGrain);
  const ink = uniform(new THREE.Color(INK_PALETTES[params.theme].inkDark));
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const color = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  const paperMap = texture(paper);
  const paperUV = screenUV.div(px).div(512);
  const pulp = paperMap.sample(paperUV);
  const fiber = paperMap.sample(paperUV.mul(vec2(0.28, 1.7)));
  const jitter = pulp.gb.sub(0.5).mul(px).mul(bleed);
  const uv = screenUV.add(jitter);
  const delta = px.mul(bleed.mul(1.5).add(0.78));
  const dx = vec2(delta.x, 0), dy = vec2(0, delta.y);
  const center = color.sample(uv).rgb;
  const left = color.sample(uv.sub(dx)).rgb;
  const right = color.sample(uv.add(dx)).rgb;
  const top = color.sample(uv.sub(dy)).rgb;
  const bottom = color.sample(uv.add(dy)).rgb;
  const wash = left.add(right).add(top).add(bottom).mul(0.25);
  const gradient = left.sub(right).abs().add(top.sub(bottom).abs());
  const luma = dot(gradient, vec3(0.299, 0.587, 0.114));
  const depthDiff = depth.sample(uv.sub(dx)).r.sub(depth.sample(uv.add(dx)).r).abs()
    .add(depth.sample(uv.sub(dy)).r.sub(depth.sample(uv.add(dy)).r).abs());
  // Fade contours with range and preserve the thin, lit edges of the boat.
  const mask = smoothstep(0.00038, 0.0045, depthDiff).mul(0.77)
    .add(smoothstep(0.14, 0.52, luma).mul(0.36));
  const weight = mask.mul(pulp.r.mul(0.85).add(0.28)).mul(outline).mul(
    smoothstep(0.993, 0.9999, depth.sample(uv).r).oneMinus(),
  );
  const washed = mix(center, wash, bleed.mul(0.23));
  const outlined = mix(washed, ink, clamp(weight, 0, 0.86));
  const tooth = pulp.a.sub(0.5).mul(0.19).add(fiber.b.sub(0.5).mul(0.077))
    .add(pulp.r.sub(0.5).mul(0.085));
  const edges = smoothstep(0.34, 0.81, length(screenUV.sub(0.5)));
  const rgb = outlined.mul(float(1).add(tooth.mul(grain)).sub(edges.mul(0.14)));
  pipeline.outputNode = vec4(rgb.max(0), 1);

  return {
    render: () => pipeline.render(),
    syncParams(next: InkParams) {
      outline.value = next.inkOutline;
      bleed.value = next.inkBleed;
      grain.value = next.paperGrain;
      ink.value.set(INK_PALETTES[next.theme].inkDark);
    },
    setResolution(width: number, height: number) {
      px.value.set(1 / width, 1 / height);
    },
    dispose() {
      scenePass.dispose();
      pipeline.dispose();
    },
  };
}
