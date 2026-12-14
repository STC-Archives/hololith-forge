import { createCompute, type Dispatch, type GPUContext } from './device';

const filter = `
@group(0) @binding(0) var src:texture_2d<f32>;
@group(0) @binding(1) var bilinear:sampler;
@group(0) @binding(2) var dst:texture_storage_2d<rgba16float,write>;
fn read(uv:vec2f) -> vec3f { return textureSampleLevel(src,bilinear,uv,0).rgb; }
fn blur(uv:vec2f, size:f32) -> vec3f {
  let d=vec2f(size)/vec2f(textureDimensions(src));
  let a=vec2f(d.x,d.y);
  let b=vec2f(d.x,-d.y);
  return .25*(read(uv+a)+read(uv-a)+read(uv+b)+read(uv-b));
}
`;
const reduce=filter+`
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) p:vec3u) {
  let size=textureDimensions(dst);
  if (any(p.xy>=size)) {return;}
  let uv=(vec2f(p.xy)+.5)/vec2f(size);
  let c=read(uv)*.5+blur(uv,1.0)*.5;
  textureStore(dst,p.xy,vec4f(min(c,vec3f(12)),1));
}
`;
const expand=filter+`
@group(0) @binding(3) var fine:texture_2d<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) p:vec3u) {
  let size=textureDimensions(dst);
  if (any(p.xy>=size)) {return;}
  let uv=(vec2f(p.xy)+.5)/vec2f(size);
  let near=textureLoad(fine,p.xy,0).rgb;
  textureStore(dst,p.xy,vec4f(near*.38+.62*blur(uv,.86),1));
}
`;

/** Dual-filter HDR pyramid. Reuse pipelines on resize and keep every level
 * independent so reads never alias a storage write in the same dispatch. */
export function bloom(gpu:GPUContext) {
  const down=gpu.kernel('bloom · downsample',reduce);
  const up=gpu.kernel('bloom · reconstruct',expand);
  const linear=gpu.device.createSampler({minFilter:'linear',magFilter:'linear'});
  return function allocate(width:number,height:number) {
    const resources=createCompute(gpu.device);
    const source=resources.texture('HDR scene',width,height);
    const levels:GPUTexture[]=[];
    const stages:Dispatch[]=[];
    let input=source;
    for(let i=0;i<7;i++) {
      const w=Math.max(1,input.width>>1), h=Math.max(1,input.height>>1);
      const next=resources.texture('bloom mip',w,h);
      stages.push(down([input,linear,next],Math.ceil(w/8),Math.ceil(h/8)));
      levels.push(next);
      input=next;
      if (Math.min(w,h)<8) break;
    }
    for (let i=levels.length-2;i>=0;i--) {
      const fine=levels[i];
      const target=resources.texture('bloom mix',fine.width,fine.height);
      stages.push(up([input,linear,target,fine],Math.ceil(fine.width/8),Math.ceil(fine.height/8)));
      input=target;
    }
    return {
      source, glow:input, linear,
      dispatch(pass:GPUComputePassEncoder) { for(const stage of stages) stage(pass); },
      dispose:resources.dispose,
    };
  };
}
