import * as THREE from 'three/webgpu';
import {
  clamp, dot, exp, float, Fn, If, length, mix, pass, screenUV, smoothstep, texture,
  uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { INK_PALETTES, type InkParams, type InkThemeKey } from './types';

export interface InkTransitionFrame {
  fromTheme: InkThemeKey;
  toTheme: InkThemeKey;
  front: number;
  envelope: number;
  originX: number;
  originY: number;
  seedX: number;
  seedY: number;
}

const STAIN_COLORS: Record<InkThemeKey, { edge: string; tint: string }> = {
  classic: { edge: '#2a3638', tint: '#687472' },
  bluegreen: { edge: '#155056', tint: '#468981' },
  moonlit: { edge: '#0c233d', tint: '#3c6386' },
};

export function createInkPostProcess(
  renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
  params: InkParams, paper: THREE.Texture,
) {
  const px = uniform(new THREE.Vector2(1, 1));
  const outline = uniform(params.inkOutline);
  const bleed = uniform(params.inkBleed);
  const grain = uniform(params.paperGrain);
  const ink = uniform(new THREE.Color(INK_PALETTES[params.theme].inkDark));
  const prevInk = uniform(new THREE.Color(INK_PALETTES[params.theme].inkDark));
  const stainEdge = uniform(new THREE.Color(STAIN_COLORS[params.theme].edge));
  const stainTint = uniform(new THREE.Color(STAIN_COLORS[params.theme].tint));
  const active = uniform(0);
  const front = uniform(0);
  const envelope = uniform(0);
  const brighten = uniform(0);
  const origin = uniform(new THREE.Vector2(0.5, 0.88));
  const seed = uniform(new THREE.Vector2(0, 0));

  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const color = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  const prevTarget = new THREE.RenderTarget(1, 1, {
    type: renderer.getOutputBufferType(),
    samples: renderer.samples,
  });
  const prevColor = texture(prevTarget.texture);
  const paperMap = texture(paper);
  const bufferSize = new THREE.Vector2();

  pipeline.outputNode = Fn(() => {
    const paperUV = screenUV.div(px).div(512);
    const pulp = paperMap.sample(paperUV);
    const fiber = paperMap.sample(paperUV.mul(vec2(0.28, 1.7)));
    const jitter = pulp.gb.sub(0.5).mul(px).mul(bleed);
    const uv = screenUV.add(jitter);
    const delta = px.mul(bleed.mul(1.5).add(0.78));
    const dx = vec2(delta.x, 0);
    const dy = vec2(0, delta.y);

    const center = color.sample(uv).rgb.toVar();
    const left = color.sample(uv.sub(dx)).rgb.toVar();
    const right = color.sample(uv.add(dx)).rgb.toVar();
    const top = color.sample(uv.sub(dy)).rgb.toVar();
    const bottom = color.sample(uv.add(dy)).rgb.toVar();
    const activeInk = ink.toVar();
    const localBleed = bleed.toVar();
    const dampShade = float(0).toVar();
    const stainMul = float(0).toVar();
    const stainPigment = float(0).toVar();
    const mistLift = float(0).toVar();

    // Uniform-guarded ink-bleed composite: zero extra texture reads when idle.
    If(active.greaterThan(0.5), () => {
      const aspect = px.y.div(px.x);
      const scaleAspect = vec2(aspect, 1);
      const scaledUV = screenUV.mul(scaleAspect);
      const dist = length(screenUV.sub(origin).mul(scaleAspect));

      // Multi-scale Xuan-paper capillary warp: cohesive organic lobes + feathered
      // fingers + fine paper tooth and vertical fiber wicking.
      const macro = paperMap.sample(scaledUV.mul(1.05).add(seed));
      const midNoise = paperMap.sample(scaledUV.mul(2.85).sub(seed.mul(1.73)));
      const warp = macro.r.sub(0.5).mul(0.25)
        .add(midNoise.g.sub(0.5).mul(0.125))
        .add(pulp.r.sub(0.5).mul(0.055))
        .add(fiber.b.sub(0.5).mul(0.046));
      const lobeScale = smoothstep(0.0, 0.22, dist).mul(0.65).add(0.35);
      const signed = dist.add(warp.mul(lobeScale)).sub(front);

      const edgeWidth = midNoise.r.mul(0.052).add(0.062);
      const reveal = smoothstep(edgeWidth, edgeWidth.negate(), signed);

      center.assign(mix(prevColor.sample(uv).rgb, center, reveal));
      left.assign(mix(prevColor.sample(uv.sub(dx)).rgb, left, reveal));
      right.assign(mix(prevColor.sample(uv.add(dx)).rgb, right, reveal));
      top.assign(mix(prevColor.sample(uv.sub(dy)).rgb, top, reveal));
      bottom.assign(mix(prevColor.sample(uv.add(dy)).rgb, bottom, reveal));
      activeInk.assign(mix(prevInk, ink, reveal));

      // Wet-on-wet capillary softening right along the moving frontier.
      const crestCoord = signed.div(edgeWidth.mul(0.75));
      const crest = exp(crestCoord.mul(crestCoord).negate());
      localBleed.assign(clamp(bleed.add(crest.mul(envelope).mul(0.76)), 0, 1.5));

      // Outer damp water halo ahead of pigment (chromatographic separation).
      const dampCoord = signed.sub(edgeWidth.mul(0.68)).div(edgeWidth.mul(0.92));
      const dampHalo = exp(dampCoord.mul(dampCoord).negate()).mul(fiber.r.mul(0.55).add(0.45));
      dampShade.assign(dampHalo.mul(envelope).mul(0.13));

      // Uneven double water-stain tide-line (deep & shallow variegated 积墨水痕).
      const rim1Coord = signed.add(edgeWidth.mul(0.14)).div(edgeWidth.mul(0.38));
      const rim1 = exp(rim1Coord.mul(rim1Coord).negate());
      const rim2Coord = signed.add(edgeWidth.mul(0.95)).div(edgeWidth.mul(0.36));
      const rim2 = exp(rim2Coord.mul(rim2Coord).negate()).mul(0.58);
      const variegation = smoothstep(
        0.16, 0.88,
        macro.g.mul(0.50).add(midNoise.b.mul(0.32)).add(pulp.a.mul(0.18)),
      );
      const rimStrength = rim1.mul(variegation.mul(0.86).add(0.14))
        .add(rim2.mul(variegation.oneMinus().mul(0.62).add(0.22)))
        .mul(envelope);

      stainMul.assign(clamp(rimStrength.mul(0.72), 0, 0.78));
      stainPigment.assign(clamp(rim1.mul(variegation).mul(envelope).mul(0.52), 0, 0.56));
      // When brightening out of moonlit night, add a subtle misty water sheen
      // so the wet tide-line reads clearly against dark indigo tones.
      mistLift.assign(rim2.mul(variegation.mul(0.55).add(0.45)).mul(envelope).mul(brighten).mul(0.16));
    });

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
    const washed = mix(center, wash, localBleed.mul(0.23));
    const outlined = mix(washed, activeInk, clamp(weight, 0, 0.86));
    const dampened = outlined.mul(float(1).sub(dampShade));
    const tinted = mix(dampened, dampened.mul(mix(vec3(1), stainTint, 0.76)), stainMul);
    const stained = mix(tinted, stainEdge, stainPigment).add(vec3(0.85, 0.88, 0.84).mul(mistLift));

    const tooth = pulp.a.sub(0.5).mul(0.19).add(fiber.b.sub(0.5).mul(0.077))
      .add(pulp.r.sub(0.5).mul(0.085));
    const edges = smoothstep(0.34, 0.81, length(screenUV.sub(0.5)));
    const rgb = stained.mul(float(1).add(tooth.mul(grain)).sub(edges.mul(0.14)));
    return vec4(rgb.max(0), 1);
  })();

  return {
    render() {
      active.value = 0;
      pipeline.render();
    },
    renderTransition(frame: InkTransitionFrame, applyTheme: (theme: InkThemeKey) => void) {
      renderer.getDrawingBufferSize(bufferSize);
      const targetW = Math.max(1, Math.floor(bufferSize.x));
      const targetH = Math.max(1, Math.floor(bufferSize.y));
      if (prevTarget.width !== targetW || prevTarget.height !== targetH) {
        prevTarget.setSize(targetW, targetH);
      }

      active.value = 1;
      front.value = frame.front;
      envelope.value = frame.envelope;
      brighten.value = frame.fromTheme === 'moonlit' && frame.toTheme !== 'moonlit' ? 1 : 0;
      origin.value.set(frame.originX, frame.originY);
      seed.value.set(frame.seedX, frame.seedY);
      prevInk.value.set(INK_PALETTES[frame.fromTheme].inkDark);
      ink.value.set(INK_PALETTES[frame.toTheme].inkDark);
      stainEdge.value.set(STAIN_COLORS[frame.toTheme].edge);
      stainTint.value.set(STAIN_COLORS[frame.toTheme].tint);

      applyTheme(frame.fromTheme);
      renderer.setRenderTarget(prevTarget);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);

      applyTheme(frame.toTheme);
      pipeline.render();
    },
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
      prevTarget.dispose();
      scenePass.dispose();
      pipeline.dispose();
    },
  };
}
