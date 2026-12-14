import type { GPUContext, Dispatch } from './device';
import { pingPong } from './pingPong.ts';

export function jumpSteps(width: number, height: number) {
  const steps: number[] = [];
  for (let s = 2 ** Math.ceil(Math.log2(Math.max(width, height))) / 2; s >= 1; s /= 2) steps.push(s);
  // JFA+1 repairs narrow features near competing Voronoi boundaries.
  return [...steps, 1];
}

/** The alpha mask marks occupied texels. Output xy holds the nearest
 * occupied pixel centre, or a negative sentinel in an empty image. */
export function jumpFlood(gpu: GPUContext, mask: GPUTexture) {
  const { width, height } = mask;
  const fields = pingPong(i => gpu.texture('JFA ' + i, width, height));
  const x = Math.ceil(width / 8), y = Math.ceil(height / 8);
  const seed = gpu.kernel('JFA seeds', `
    @group(0) @binding(0) var mask: texture_2d<f32>;
    @group(0) @binding(1) var sites: texture_storage_2d<rgba16float,write>;
    @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
      if (any(id.xy >= textureDimensions(mask))) { return; }
      let p = vec2i(id.xy);
      let solid = textureLoad(mask,p,0).a > 0.25;
      textureStore(sites, p, vec4f(select(vec2f(-1.0), vec2f(p)+0.5, solid), 0, 1));
    }
  `);
  const jump = gpu.kernel('JFA propagation', `
    @group(0) @binding(0) var sites: texture_2d<f32>;
    @group(0) @binding(1) var outField: texture_storage_2d<rgba16float,write>;
    @group(0) @binding(2) var<uniform> jump: f32;
    @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
      let dims = vec2i(textureDimensions(sites));
      let p = vec2i(id.xy);
      if (any(p >= dims)) { return; }
      var best = vec2f(-1);
      var minDist = 1e20;
      for (var y=-1; y<=1; y++) {
        for (var x=-1; x<=1; x++) {
          let q = p + vec2i(x,y)*i32(jump);
          if (any(q<vec2i(0)) || any(q>=dims)) { continue; }
          let site = textureLoad(sites,q,0).xy;
          let delta = site - vec2f(p) - 0.5;
          let d = dot(delta,delta);
          if (site.x>=0 && d<minDist) { minDist=d; best=site; }
        }
      }
      textureStore(outField, p, vec4f(best, min(sqrt(minDist), 4096.0), 1));
    }
  `);
  const passes: Dispatch[] = [seed([mask, fields.read], x, y)];
  for (const step of jumpSteps(width, height)) {
    passes.push(jump([fields.read, fields.write, gpu.uniform('Jump size', [step])], x, y));
    fields.swap();
  }
  return {
    nearest: fields.read,
    update(pass: GPUComputePassEncoder) { for (const run of passes) run(pass); },
  };
}
