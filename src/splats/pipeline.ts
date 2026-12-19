import { fullscreen, type GPUContext } from '../gpu/device';
import { createRadixSort16 } from './radixSort';
import { SPLAT_COUNT, SPLAT_STRIDE } from './exhibits';

export const projectShader = `
struct Params {
  view: mat4x4f,
  viewport: vec4f,   // width, height, fx, fy
  cameraPos: vec4f,  // cx, cy, cz, scaleMult
  flags: vec4f,      // opacityMult, cutoff, anisotropic, viewMode
  theme: vec4f,      // bgR, bgG, bgB, sorted
};

struct Splat {
  posOpacity: vec4f,
  colorSheen: vec4f,
  scaleTag: vec4f,
  rot: vec4f,
};

struct Projected {
  ndcDepthAlpha: vec4f, // ndcX, ndcY, depthNorm, alpha
  axes: vec4f,          // axisA.xy (NDC), axisB.xy (NDC)
  colorAspect: vec4f,   // r, g, b, aspectRatio
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> splats: array<Splat>;
@group(0) @binding(2) var<storage, read_write> projected: array<Projected>;
@group(0) @binding(3) var<storage, read_write> sortKeys: array<u32>;
@group(0) @binding(4) var<storage, read_write> sortVals: array<u32>;

fn quatToMat3(qIn: vec4f) -> mat3x3f {
  let q = normalize(qIn);
  let x = q.x; let y = q.y; let z = q.z; let w = q.w;
  let xx = x * x; let yy = y * y; let zz = z * z;
  let xy = x * y; let xz = x * z; let yz = y * z;
  let wx = w * x; let wy = w * y; let wz = w * z;
  // Columns of rotation matrix (WGSL mat3x3f takes column vectors)
  return mat3x3f(
    vec3f(1.0 - 2.0 * (yy + zz), 2.0 * (xy + wz), 2.0 * (xz - wy)),
    vec3f(2.0 * (xy - wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz + wx)),
    vec3f(2.0 * (xz + wy), 2.0 * (yz - wx), 1.0 - 2.0 * (xx + yy)),
  );
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  let n = arrayLength(&splats);
  if (i >= n) { return; }

  let s = splats[i];
  let pos = s.posOpacity.xyz;
  let vPos = (params.view * vec4f(pos, 1.0)).xyz;
  let tz = -vPos.z;
  let nearP = 0.2;
  let farP = 40.0;

  if (tz <= nearP || tz >= farP) {
    projected[i] = Projected(vec4f(0.0, 0.0, 1.0, 0.0), vec4f(0.0), vec4f(0.0));
    sortKeys[i] = 0u;
    sortVals[i] = i;
    return;
  }

  let width = params.viewport.x;
  let height = params.viewport.y;
  let fx = params.viewport.z;
  let fy = params.viewport.w;

  let ndcX = (vPos.x * fx) / (tz * width * 0.5);
  let ndcY = (vPos.y * fy) / (tz * height * 0.5);

  if (abs(ndcX) > 1.38 || abs(ndcY) > 1.38) {
    projected[i] = Projected(vec4f(ndcX, ndcY, 1.0, 0.0), vec4f(0.0), vec4f(0.0));
    sortKeys[i] = 0u;
    sortVals[i] = i;
    return;
  }

  let R = quatToMat3(s.rot);
  let sc = s.scaleTag.xyz * params.cameraPos.w;
  var cov00 = 0.0; var cov01 = 0.0; var cov02 = 0.0;
  var cov11 = 0.0; var cov12 = 0.0; var cov22 = 0.0;

  if (params.flags.z > 0.5) {
    let m0 = R[0] * sc.x;
    let m1 = R[1] * sc.y;
    let m2 = R[2] * sc.z;
    // Sigma = M * M^T where M has columns m0, m1, m2
    cov00 = m0.x * m0.x + m1.x * m1.x + m2.x * m2.x;
    cov01 = m0.x * m0.y + m1.x * m1.y + m2.x * m2.y;
    cov02 = m0.x * m0.z + m1.x * m1.z + m2.x * m2.z;
    cov11 = m0.y * m0.y + m1.y * m1.y + m2.y * m2.y;
    cov12 = m0.y * m0.z + m1.y * m1.z + m2.y * m2.z;
    cov22 = m0.z * m0.z + m1.z * m1.z + m2.z * m2.z;
  } else {
    let isoR = pow(max(1e-12, sc.x * sc.y * sc.z), 1.0 / 3.0);
    let v = isoR * isoR;
    cov00 = v; cov11 = v; cov22 = v;
  }

  let limX = (width * 0.65) / fx;
  let limY = (height * 0.65) / fy;
  let tx = clamp(vPos.x / tz, -limX, limX) * tz;
  let ty = clamp(vPos.y / tz, -limY, limY) * tz;

  let j00 = fx / tz;
  let j02 = (fx * tx) / (tz * tz);
  let j11 = fy / tz;
  let j12 = (fy * ty) / (tz * tz);

  // Rows of view upper-left 3x3:
  let r0 = vec3f(params.view[0].x, params.view[1].x, params.view[2].x);
  let r1 = vec3f(params.view[0].y, params.view[1].y, params.view[2].y);
  let r2 = vec3f(params.view[0].z, params.view[1].z, params.view[2].z);

  let t0 = j00 * r0 + j02 * r2;
  let t1 = j11 * r1 + j12 * r2;

  let tc0 = vec3f(
    t0.x * cov00 + t0.y * cov01 + t0.z * cov02,
    t0.x * cov01 + t0.y * cov11 + t0.z * cov12,
    t0.x * cov02 + t0.y * cov12 + t0.z * cov22,
  );
  let tc1 = vec3f(
    t1.x * cov00 + t1.y * cov01 + t1.z * cov02,
    t1.x * cov01 + t1.y * cov11 + t1.z * cov12,
    t1.x * cov02 + t1.y * cov12 + t1.z * cov22,
  );

  let a = dot(tc0, t0) + 0.3;
  let b = dot(tc0, t1);
  let c = dot(tc1, t1) + 0.3;

  let mid = 0.5 * (a + c);
  let diff = 0.5 * (a - c);
  let disc = sqrt(max(0.0, diff * diff + b * b));
  let lam1 = max(0.1, mid + disc);
  let lam2 = max(0.1, mid - disc);
  let std1 = min(sqrt(lam1), 160.0);
  let std2 = min(sqrt(lam2), 160.0);

  var e1 = vec2f(1.0, 0.0);
  if (abs(b) > 1e-6 || abs(diff) > 1e-6) {
    let v = vec2f(b, lam1 - a);
    let l = length(v);
    if (l > 1e-6) {
      e1 = v / l;
    } else if (c > a) {
      e1 = vec2f(0.0, 1.0);
    }
  }
  let e2 = vec2f(-e1.y, e1.x);

  let invHalf = vec2f(2.0 / width, 2.0 / height);
  let axisA = e1 * std1 * invHalf;
  let axisB = e2 * std2 * invHalf;

  // View-dependent SH-like lighting using the splat normal (R[2])
  let normal = normalize(R[2]);
  let viewDir = normalize(params.cameraPos.xyz - pos);
  let keyDir = normalize(vec3f(0.55, 0.78, 0.42));
  let fillDir = normalize(vec3f(-0.65, 0.25, -0.58));
  let facing = select(-normal, normal, dot(normal, viewDir) >= 0.0);
  let ndl = max(0.0, dot(facing, keyDir));
  let ndf = max(0.0, dot(facing, fillDir));
  let halfVec = normalize(keyDir + viewDir);
  let spec = pow(max(0.0, dot(facing, halfVec)), 28.0) * s.colorSheen.w;
  let fresnel = pow(1.0 - max(0.0, dot(facing, viewDir)), 3.0) * s.colorSheen.w * 0.35;
  let isGlow = s.scaleTag.w > 0.5;
  let shade = select(0.46 + 0.62 * ndl + 0.22 * ndf, 0.85 + 0.3 * ndl, isGlow);
  let litColor = s.colorSheen.rgb * shade + vec3f(spec * 0.52) + vec3f(0.75, 0.85, 1.0) * fresnel;

  let alpha = clamp(s.posOpacity.w * params.flags.x, 0.0, 0.99);
  let depthNorm = clamp((tz - nearP) / (farP - nearP), 0.0, 1.0);
  let key = u32(round((1.0 - depthNorm) * 65534.0));

  projected[i] = Projected(
    vec4f(ndcX, ndcY, depthNorm, alpha),
    vec4f(axisA, axisB),
    vec4f(litColor, std1 / max(0.1, std2)),
  );
  sortKeys[i] = key;
  sortVals[i] = i;
}
`;

const backdropFrag = `
struct Params {
  view: mat4x4f,
  viewport: vec4f,
  cameraPos: vec4f,
  flags: vec4f,
  theme: vec4f,
};
@group(0) @binding(0) var<uniform> params: Params;

@fragment fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / params.viewport.xy;
  let centered = (uv - vec2f(0.5, 0.46)) * vec2f(params.viewport.x / params.viewport.y, 1.0);
  let r2 = dot(centered, centered);
  let base = params.theme.rgb;
  let halo = mix(base * 1.95 + vec3f(0.05, 0.06, 0.09), base * 0.32, smoothstep(0.0, 0.95, r2));
  let horizon = smoothstep(0.95, 0.55, uv.y) * 0.05;
  let floorGlow = exp(-pow((uv.y - 0.78) * 5.2, 2.0)) * exp(-pow((uv.x - 0.5) * 2.6, 2.0)) * 0.08;
  return vec4f(halo + vec3f(horizon) + base * floorGlow * 2.5, 1.0);
}
`;

const splatRenderCode = `
struct Params {
  view: mat4x4f,
  viewport: vec4f,
  cameraPos: vec4f,
  flags: vec4f,
  theme: vec4f,
};

struct Projected {
  ndcDepthAlpha: vec4f,
  axes: vec4f,
  colorAspect: vec4f,
};

struct Vary {
  @builtin(position) pos: vec4f,
  @location(0) local: vec2f,
  @location(1) color: vec3f,
  @location(2) info: vec3f, // alpha, depthNorm, aspect
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> projected: array<Projected>;
@group(0) @binding(2) var<storage, read> indices: array<u32>;

@vertex fn vertex(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) iid: u32,
) -> Vary {
  let idx = select(iid, indices[iid], params.theme.w > 0.5);
  let p = projected[idx];
  var out: Vary;
  if (p.ndcDepthAlpha.w <= 0.002) {
    out.pos = vec4f(0.0, 0.0, 2.0, 1.0);
    return out;
  }
  const corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  // Tighten quad radius to where alpha * exp(-0.5*r^2) drops below visibility threshold
  let mode = i32(round(params.flags.w));
  let tight = sqrt(max(0.5, 2.0 * log(max(p.ndcDepthAlpha.w, 0.005) * 250.0)));
  let cutoff = select(min(params.flags.y, tight), params.flags.y, mode == 1);
  let c = corners[vid] * cutoff;
  let offset = c.x * p.axes.xy + c.y * p.axes.zw;
  out.pos = vec4f(p.ndcDepthAlpha.xy + offset, 0.0, 1.0);
  out.local = c;
  out.color = p.colorAspect.rgb;
  out.info = vec3f(p.ndcDepthAlpha.w, p.ndcDepthAlpha.z, p.colorAspect.w);
  return out;
}

@fragment fn fragment(v: Vary) -> @location(0) vec4f {
  let r2 = dot(v.local, v.local);
  let cutoff = params.flags.y;
  if (r2 > cutoff * cutoff) { discard; }
  let g = exp(-0.5 * r2);
  let mode = i32(round(params.flags.w));

  if (mode == 1) {
    // Anisotropy ellipse outline mode: crisp ring at 1.45 sigma + aspect coloring
    let r = sqrt(r2);
    let ring = smoothstep(0.18, 0.0, abs(r - 1.45));
    let fill = g * 0.24;
    let aniso = clamp((v.info.z - 1.0) / 3.0, 0.0, 1.0);
    let tint = mix(vec3f(0.32, 0.72, 1.0), vec3f(1.0, 0.56, 0.34), aniso);
    let col = mix(v.color * 0.65, tint, 0.55 + 0.45 * ring);
    let a = clamp(v.info.x * (fill + ring * 0.85), 0.0, 0.98);
    if (a < 0.006) { discard; }
    return vec4f(col * a, a);
  }

  if (mode == 2) {
    // Depth heatmap mode (warm near -> indigo far)
    let d = clamp(1.0 - v.info.y * 3.8, 0.0, 1.0);
    let col = vec3f(
      smoothstep(0.2, 0.92, d),
      smoothstep(0.05, 0.65, d) * (1.0 - 0.38 * smoothstep(0.7, 1.0, d)),
      0.18 + 0.82 * (1.0 - smoothstep(0.35, 0.95, d)),
    );
    let a = min(0.99, v.info.x * g);
    if (a < 0.004) { discard; }
    return vec4f(col * a, a);
  }

  let a = min(0.99, v.info.x * g);
  if (a < 0.004) { discard; }
  // Tone-softened premultiplied color
  let col = v.color / (1.0 + 0.16 * v.color);
  return vec4f(col * a, a);
}
`;

export function createSplatRenderer(gpu: GPUContext) {
  const { device, context, format } = gpu;
  const paramsBuf = gpu.buffer('splat params', 128, GPUBufferUsage.UNIFORM);
  const splatBuf = gpu.buffer('3d gaussians', SPLAT_COUNT * SPLAT_STRIDE * 4, GPUBufferUsage.STORAGE);
  const projectedBuf = gpu.buffer('projected gaussians', SPLAT_COUNT * 48, GPUBufferUsage.STORAGE);
  const sortKeys = gpu.buffer('splat sort keys', SPLAT_COUNT * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const sortVals = gpu.buffer('splat sort vals', SPLAT_COUNT * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);

  const projectKernel = gpu.kernel('splats · project 3d->2d', projectShader);
  const projectDispatch = projectKernel(
    [paramsBuf, splatBuf, projectedBuf, sortKeys, sortVals],
    Math.ceil(SPLAT_COUNT / 256),
  );
  const sorter = createRadixSort16(gpu, SPLAT_COUNT, sortKeys, sortVals);

  const bgModule = device.createShaderModule({ label: 'splats · backdrop', code: fullscreen + backdropFrag });
  const bgPipeline = device.createRenderPipeline({
    label: 'splats · backdrop',
    layout: 'auto',
    vertex: { module: bgModule, entryPoint: 'vertex' },
    fragment: { module: bgModule, entryPoint: 'fragment', targets: [{ format }] },
  });
  const bgGroup = gpu.group(bgPipeline, [paramsBuf]);

  const splatModule = device.createShaderModule({ label: 'splats · quads', code: splatRenderCode });
  const splatPipeline = device.createRenderPipeline({
    label: 'splats · quads',
    layout: 'auto',
    vertex: { module: splatModule, entryPoint: 'vertex' },
    fragment: {
      module: splatModule,
      entryPoint: 'fragment',
      targets: [{
        format,
        blend: {
          color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        },
      }],
    },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
  });
  const splatGroup = gpu.group(splatPipeline, [paramsBuf, projectedBuf, sortVals]);

  const uniformData = new Float32Array(32);

  return {
    upload(data: Float32Array) {
      device.queue.writeBuffer(splatBuf, 0, data as Float32Array<ArrayBuffer>);
    },
    render(
      viewMatrix: ArrayLike<number>,
      cameraPos: readonly [number, number, number],
      width: number,
      height: number,
      fovDeg: number,
      opts: {
        scale: number;
        opacity: number;
        cutoff: number;
        anisotropic: boolean;
        sorted: boolean;
        viewMode: number;
        bg: readonly [number, number, number];
      },
    ) {
      const fy = (height * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
      const fx = fy;
      uniformData.set(viewMatrix, 0);
      uniformData[16] = width;
      uniformData[17] = height;
      uniformData[18] = fx;
      uniformData[19] = fy;
      uniformData[20] = cameraPos[0];
      uniformData[21] = cameraPos[1];
      uniformData[22] = cameraPos[2];
      uniformData[23] = opts.scale;
      uniformData[24] = opts.opacity;
      uniformData[25] = opts.cutoff;
      uniformData[26] = opts.anisotropic ? 1 : 0;
      uniformData[27] = opts.viewMode;
      uniformData[28] = opts.bg[0];
      uniformData[29] = opts.bg[1];
      uniformData[30] = opts.bg[2];
      uniformData[31] = opts.sorted ? 1 : 0;
      device.queue.writeBuffer(paramsBuf, 0, uniformData);

      const encoder = device.createCommandEncoder();
      const cpass = encoder.beginComputePass();
      projectDispatch(cpass);
      if (opts.sorted) sorter.dispatch(cpass);
      cpass.end();

      const rpass = encoder.beginRenderPass({
        colorAttachments: [{
          view: context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: [0.02, 0.03, 0.06, 1],
        }],
      });
      rpass.setPipeline(bgPipeline);
      rpass.setBindGroup(0, bgGroup);
      rpass.draw(3);
      rpass.setPipeline(splatPipeline);
      rpass.setBindGroup(0, splatGroup);
      rpass.draw(6, SPLAT_COUNT);
      rpass.end();
      device.queue.submit([encoder.finish()]);
    },
  };
}
