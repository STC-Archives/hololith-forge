import { type GPUContext } from '../gpu/device';
import { prefixSum } from '../gpu/prefixSum';
import { sceneTarget } from '../gpu/target';
import {
  MAX_MESHLET_TRIANGLES,
  extractFrustumPlanes,
  type MeshletSceneData,
} from './builder';

export const meshletCullCode = /* wgsl */ `
struct CullUniform {
  planes: array<vec4f, 6>,
  eyeAndProj: vec4f,      // xyz = cullEye, w = projScale
  params: vec4f,          // x = errorThreshold, y = autoLod, z = fixedLod, w = frustumCull
  flags: vec4f,           // x = backfaceCull, y = meshletCount, z = 0, w = 0
}

struct MeshletDesc {
  bound: vec4f,           // xyz = center, w = radius
  cone: vec4f,            // xyz = axis, w = sin(halfAngle) cutoff
  info: vec4u,            // x = indexOffset, y = triCount, z = lodLevel, w = groupId
  errors: vec4f,          // x = selfError, y = parentError, z = hueSeed, w = material
}

@group(0) @binding(0) var<uniform> u: CullUniform;
@group(0) @binding(1) var<storage, read> meshlets: array<MeshletDesc>;
@group(0) @binding(2) var<storage, read_write> visibleFlags: array<u32>;
@group(0) @binding(3) var<storage, read_write> stats: array<atomic<u32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let count = u32(u.flags.y);
  if (i >= count) { return; }

  let m = meshlets[i];
  let center = m.bound.xyz;
  let radius = m.bound.w;
  let delta = center - u.eyeAndProj.xyz;
  let dist = length(delta);

  // 1. Hierarchical LOD cut selection
  var isActive = false;
  if (u.params.y > 0.5) {
    let denom = max(0.25, dist - radius);
    let selfSse = (m.errors.x * u.eyeAndProj.w) / denom;
    let parentSse = (m.errors.y * u.eyeAndProj.w) / denom;
    isActive = selfSse <= u.params.x && parentSse > u.params.x;
  } else {
    isActive = m.info.z == u32(u.params.z);
  }
  if (!isActive) {
    visibleFlags[i] = 0u;
    return;
  }

  // 2. 6-plane frustum culling
  if (u.params.w > 0.5) {
    for (var p = 0u; p < 6u; p++) {
      let plane = u.planes[p];
      if (dot(plane.xyz, center) + plane.w < -radius) {
        visibleFlags[i] = 0u;
        atomicAdd(&stats[4], 1u);
        return;
      }
    }
  }

  // 3. Normal-cone backface culling
  if (u.flags.x > 0.5 && m.cone.w < 1.5 && dist > radius) {
    let inv = 1.0 / dist;
    let d = dot(delta * inv, m.cone.xyz);
    if (d >= m.cone.w + radius * inv) {
      visibleFlags[i] = 0u;
      atomicAdd(&stats[5], 1u);
      return;
    }
  }

  visibleFlags[i] = 1u;
  atomicAdd(&stats[0], 1u);
  atomicAdd(&stats[1 + min(m.info.z, 2u)], 1u);
  atomicAdd(&stats[6], m.info.y);
}
`;

const compactCode = /* wgsl */ `
@group(0) @binding(0) var<storage, read> visibleFlags: array<u32>;
@group(0) @binding(1) var<storage, read> offsets: array<u32>;
@group(0) @binding(2) var<storage, read> total: array<u32>;
@group(0) @binding(3) var<storage, read_write> visibleIds: array<u32>;
@group(0) @binding(4) var<storage, read_write> indirect: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  let n = arrayLength(&visibleFlags);
  if (i == 0u) {
    indirect[0] = ${MAX_MESHLET_TRIANGLES * 3}u;
    indirect[1] = total[0];
    indirect[2] = 0u;
    indirect[3] = 0u;
  }
  if (i < n && visibleFlags[i] == 1u) {
    visibleIds[offsets[i]] = i;
  }
}
`;

const renderMeshletsCode = /* wgsl */ `
struct DrawUniform {
  vp: mat4x4f,
  eye: vec4f,
  lightDir: vec4f,
  mode: vec4f, // x = viewMode (0 PBR, 1 meshlet, 2 LOD, 3 cone), y = time, z = wireEdge
}

struct MeshletDesc {
  bound: vec4f,
  cone: vec4f,
  info: vec4u,
  errors: vec4f,
}

@group(0) @binding(0) var<uniform> u: DrawUniform;
@group(0) @binding(1) var<storage, read> vertices: array<vec4f>;
@group(0) @binding(2) var<storage, read> indices: array<u32>;
@group(0) @binding(3) var<storage, read> meshlets: array<MeshletDesc>;
@group(0) @binding(4) var<storage, read> visibleIds: array<u32>;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) bary: vec3f,
  @location(4) @interpolate(flat) meshletId: u32,
  @location(5) @interpolate(flat) lodLevel: u32,
  @location(6) @interpolate(flat) material: f32,
  @location(7) @interpolate(flat) hueSeed: f32,
  @location(8) @interpolate(flat) coneInfo: vec4f,
}

@vertex
fn vertex(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
  var out: VsOut;
  let mIdx = visibleIds[iid];
  let m = meshlets[mIdx];
  let tri = vid / 3u;
  let corner = vid % 3u;
  if (tri >= m.info.y) {
    out.clip = vec4f(0.0, 0.0, -2.0, 1.0);
    return out;
  }
  let gIdx = indices[m.info.x + vid];
  let pv = vertices[gIdx * 2u];
  let nv = vertices[gIdx * 2u + 1u];
  out.world = pv.xyz;
  out.normal = nv.xyz;
  out.uv = vec2f(pv.w, nv.w);
  out.clip = u.vp * vec4f(pv.xyz, 1.0);
  out.bary = select(select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), corner == 1u), vec3f(1.0, 0.0, 0.0), corner == 0u);
  out.meshletId = mIdx;
  out.lodLevel = m.info.z;
  out.material = m.errors.w;
  out.hueSeed = m.errors.z;
  out.coneInfo = m.cone;
  return out;
}

fn hsv(h: f32, s: f32, v: f32) -> vec3f {
  let k = vec3f(1.0, 2.0 / 3.0, 1.0 / 3.0);
  let p = abs(fract(vec3f(h) + k) * 6.0 - 3.0);
  return v * mix(vec3f(1.0), clamp(p - 1.0, vec3f(0.0), vec3f(1.0)), s);
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fragment(in: VsOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let v = normalize(u.eye.xyz - in.world);
  let l = normalize(u.lightDir.xyz);
  let h = normalize(l + v);
  let ndl = max(dot(n, l), 0.0);
  let ndv = max(dot(n, v), 0.0);
  let ndh = max(dot(n, h), 0.0);

  let skyMix = n.y * 0.5 + 0.5;
  let hemi = mix(vec3f(0.08, 0.09, 0.13), vec3f(0.32, 0.42, 0.56), skyMix);
  let rim = pow(1.0 - ndv, 3.0) * 0.32;
  let wire = 1.0 - smoothstep(0.0, 0.08, min(min(in.bary.x, in.bary.y), in.bary.z));

  var baseColor = vec3f(0.68, 0.63, 0.56);
  var metallic = 0.08;
  var rough = 0.62;
  // Subtle procedural stone/metal micro-grain from UVs
  let grain = sin(in.uv.x * 48.0) * sin(in.uv.y * 48.0) * 0.035;
  if (in.material > 1.5) {
    baseColor = vec3f(0.95, 0.72, 0.36) + vec3f(grain * 0.6);
    metallic = 0.88;
    rough = 0.22;
  } else if (in.material > 0.5) {
    baseColor = vec3f(0.40, 0.45, 0.54) + vec3f(grain * 0.8);
    metallic = 0.38;
    rough = 0.40;
  } else {
    baseColor += vec3f(grain);
  }

  let mode = u32(u.mode.x);
  if (mode == 1u) {
    let hue = fract(f32(in.meshletId) * 0.6180339887 + in.hueSeed * 0.37);
    baseColor = hsv(hue, 0.68, 0.90);
    metallic = 0.14;
    rough = 0.48;
  } else if (mode == 2u) {
    if (in.lodLevel == 0u) {
      baseColor = vec3f(0.22, 0.92, 0.62);
    } else if (in.lodLevel == 1u) {
      baseColor = vec3f(0.98, 0.76, 0.22);
    } else {
      baseColor = vec3f(0.96, 0.36, 0.38);
    }
    metallic = 0.12;
    rough = 0.52;
  } else if (mode == 3u) {
    let facing = dot(v, in.coneInfo.xyz);
    let heat = smoothstep(-0.2, 0.85, facing);
    baseColor = mix(vec3f(0.95, 0.28, 0.38), vec3f(0.24, 0.84, 0.98), heat);
    metallic = 0.1;
    rough = 0.5;
  }

  let f0 = mix(vec3f(0.04), baseColor, metallic);
  let fresnel = f0 + (vec3f(1.0) - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
  let specPow = mix(96.0, 14.0, rough);
  let spec = pow(ndh, specPow) * fresnel * (1.25 - rough * 0.65);
  let diffuse = baseColor * (1.0 - metallic);
  let sunCol = vec3f(1.62, 1.44, 1.20);
  let fillCol = vec3f(0.28, 0.44, 0.66) * max(dot(n, normalize(vec3f(-0.7, 0.4, -0.5))), 0.0);

  // Enhanced height + radial contact ambient occlusion
  let ao = (smoothstep(-0.35, 2.0, in.world.y) * 0.42 + 0.58)
    * (smoothstep(0.0, 5.5, length(in.world.xz)) * 0.18 + 0.82);
  var col = (diffuse * (sunCol * ndl + hemi * 0.82 + fillCol) + spec * sunCol + vec3f(0.45, 0.68, 0.95) * rim * (1.0 - rough * 0.45)) * ao;

  if (u.mode.z > 0.5) {
    col = mix(col, mix(vec3f(0.05, 0.07, 0.11), vec3f(0.95, 0.98, 1.0), select(0.3, 0.8, mode == 2u)), wire * 0.55);
  }

  // Distance fog
  let d = length(in.world - u.eye.xyz);
  let fog = smoothstep(26.0, 72.0, d);
  let fogCol = vec3f(0.05, 0.07, 0.12);
  col = mix(col, fogCol, fog);
  col = aces(col);
  return vec4f(pow(col, vec3f(1.0 / 2.2)), 1.0);
}
`;

const bgCode = /* wgsl */ `
@vertex
fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.9999, 1.0);
}

@fragment
fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let y = clamp(pos.y / 900.0, 0.0, 1.0);
  let top = vec3f(0.025, 0.036, 0.068);
  let bot = vec3f(0.056, 0.072, 0.118);
  return vec4f(mix(top, bot, y), 1.0);
}
`;

const linesCode = /* wgsl */ `
struct LineUniform {
  vp: mat4x4f,
}
@group(0) @binding(0) var<uniform> u: LineUniform;

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) col: vec4f,
}

@vertex
fn vertex(@location(0) pos: vec3f, @location(1) col: vec4f) -> VOut {
  var o: VOut;
  o.clip = u.vp * vec4f(pos, 1.0);
  o.col = col;
  return o;
}

@fragment
fn fragment(in: VOut) -> @location(0) vec4f {
  return in.col;
}
`;

export interface MeshletRenderOptions {
  viewVp: ArrayLike<number>;
  viewEye: readonly [number, number, number];
  cullVp: ArrayLike<number>;
  cullEye: readonly [number, number, number];
  projScale: number;
  errorThreshold: number;
  autoLod: boolean;
  fixedLod: number;
  frustumCull: boolean;
  backfaceCull: boolean;
  viewMode: number;
  wireframe: boolean;
  showFrustum: boolean;
  time: number;
  invCullVp?: ArrayLike<number>;
}

export interface MeshletStats {
  visibleMeshlets: number;
  lod0: number;
  lod1: number;
  lod2: number;
  frustumCulled: number;
  backfaceCulled: number;
  visibleTriangles: number;
}

function unproject(inv: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] {
  const cx = inv[0] * x + inv[4] * y + inv[8] * z + inv[12];
  const cy = inv[1] * x + inv[5] * y + inv[9] * z + inv[13];
  const cz = inv[2] * x + inv[6] * y + inv[10] * z + inv[14];
  const cw = inv[3] * x + inv[7] * y + inv[11] * z + inv[15];
  const w = Math.abs(cw) > 1e-6 ? 1 / cw : 1;
  return [cx * w, cy * w, cz * w];
}

export function createMeshletRenderer(gpu: GPUContext) {
  const target = sceneTarget(gpu, 4);
  const cullUniform = gpu.uniform('meshlet cull uniform', Array(36).fill(0));
  const drawUniform = gpu.uniform('meshlet draw uniform', Array(28).fill(0));
  const lineUniform = gpu.uniform('meshlet line uniform', Array(16).fill(0));
  const statsBuffer = gpu.buffer('meshlet stats', 32, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const statsRead = gpu.buffer('meshlet stats read', 32, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
  const indirectBuffer = gpu.buffer('meshlet indirect', 16, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC);
  const gridVerts = buildGridLines(28, 2);
  const gridBuffer = gpu.buffer('meshlet grid', gridVerts.byteLength, GPUBufferUsage.VERTEX);
  gpu.device.queue.writeBuffer(gridBuffer, 0, gridVerts);

  const frustumVerts = new Float32Array(24 * 7); // 12 edges * 2 verts * (pos3 + col4)
  const frustumBuffer = gpu.buffer('meshlet frustum lines', frustumVerts.byteLength, GPUBufferUsage.VERTEX);

  const cullKernel = gpu.kernel('meshlet · cull', meshletCullCode);
  const compactKernel = gpu.kernel('meshlet · compact', compactCode);
  const drawPipeline = target.pipeline('meshlet · draw', renderMeshletsCode, { depth: 'write', cullMode: 'back' });
  const bgPipeline = target.pipeline('meshlet · bg', bgCode, { depth: 'ignore' });
  const lineModule = gpu.device.createShaderModule({ label: 'meshlet · lines', code: linesCode });
  const linePipeline = gpu.device.createRenderPipeline({
    label: 'meshlet · lines',
    layout: 'auto',
    vertex: {
      module: lineModule,
      entryPoint: 'vertex',
      buffers: [{
        arrayStride: 28,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x4' },
        ],
      }],
    },
    fragment: {
      module: lineModule,
      entryPoint: 'fragment',
      targets: [{
        format: gpu.format,
        blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        },
      }],
    },
    primitive: { topology: 'line-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
    multisample: { count: 4 },
  });

  const lineGroup = gpu.group(linePipeline, [lineUniform]);

  let meshletCount = 0;
  let sceneResources: GPUBuffer[] = [];
  let dispatchCull: ReturnType<typeof cullKernel> | undefined;
  let dispatchScan: ReturnType<typeof prefixSum> | undefined;
  let dispatchCompact: ReturnType<typeof compactKernel> | undefined;
  let drawGroup: GPUBindGroup | undefined;
  let reading = false;
  let disposed = false;
  let frameCounter = 0;
  let lastStats: MeshletStats = {
    visibleMeshlets: 0, lod0: 0, lod1: 0, lod2: 0,
    frustumCulled: 0, backfaceCulled: 0, visibleTriangles: 0,
  };

  function clearScene() {
    for (const b of sceneResources) b.destroy();
    sceneResources = [];
  }

  function allocScene(label: string, data: ArrayBufferView) {
    const b = gpu.device.createBuffer({
      label,
      size: Math.max(16, data.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    gpu.device.queue.writeBuffer(b, 0, data as GPUAllowSharedBufferSource);
    sceneResources.push(b);
    return b;
  }

  function upload(scene: MeshletSceneData) {
    clearScene();
    meshletCount = scene.meshlets.length;
    const vertBuf = allocScene('meshlet vertices', scene.vertices);
    const idxBuf = allocScene('meshlet indices', scene.indices);
    const descBuf = allocScene('meshlet descriptors', scene.descriptors);
    const flagsBuf = gpu.device.createBuffer({
      label: 'meshlet visible flags',
      size: Math.max(16, meshletCount * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    const idsBuf = gpu.device.createBuffer({
      label: 'meshlet visible ids',
      size: Math.max(16, meshletCount * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    sceneResources.push(flagsBuf, idsBuf);

    // Track prefix-sum internal buffers under scene lifecycle by wrapping createCompute?
    // Reuse a dedicated mini context per upload would be cleaner, but here just reuse gpu.buffer only once:
    // Actually create a tiny local allocator so switching presets frees previous scan buffers cleanly.
    const scanCtx = {
      ...gpu,
      buffer(label: string, bytes: number, usage: GPUBufferUsageFlags = GPUBufferUsage.STORAGE) {
        const b = gpu.device.createBuffer({ label, size: bytes, usage: usage | GPUBufferUsage.COPY_DST });
        sceneResources.push(b);
        return b;
      },
    };
    dispatchScan = prefixSum(scanCtx, flagsBuf);
    const groups = Math.ceil(meshletCount / 64);
    dispatchCull = cullKernel([cullUniform, descBuf, flagsBuf, statsBuffer], groups);
    dispatchCompact = compactKernel([flagsBuf, dispatchScan.offsets, dispatchScan.total, idsBuf, indirectBuffer], groups);
    drawGroup = gpu.group(drawPipeline, [drawUniform, vertBuf, idxBuf, descBuf, idsBuf]);
    frameCounter = 0;
    lastCullKey = '';
  }

  function updateFrustumLines(invVp: ArrayLike<number>) {
    const corners: [number, number, number][] = [
      unproject(invVp, -1, -1, 0),
      unproject(invVp, 1, -1, 0),
      unproject(invVp, 1, 1, 0),
      unproject(invVp, -1, 1, 0),
      unproject(invVp, -1, -1, 0.96),
      unproject(invVp, 1, -1, 0.96),
      unproject(invVp, 1, 1, 0.96),
      unproject(invVp, -1, 1, 0.96),
    ];
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    let o = 0;
    for (const [a, b] of edges) {
      const ca = corners[a], cb = corners[b];
      const near = a < 4 && b < 4;
      const r = near ? 1.0 : 0.98;
      const g = near ? 0.85 : 0.72;
      const bl = near ? 0.35 : 0.25;
      const al = near ? 0.95 : 0.72;
      frustumVerts[o++] = ca[0]; frustumVerts[o++] = ca[1]; frustumVerts[o++] = ca[2];
      frustumVerts[o++] = r; frustumVerts[o++] = g; frustumVerts[o++] = bl; frustumVerts[o++] = al;
      frustumVerts[o++] = cb[0]; frustumVerts[o++] = cb[1]; frustumVerts[o++] = cb[2];
      frustumVerts[o++] = r; frustumVerts[o++] = g; frustumVerts[o++] = bl; frustumVerts[o++] = al;
    }
    gpu.device.queue.writeBuffer(frustumBuffer, 0, frustumVerts);
  }

  let cullData = new Float32Array(36);
  const drawData = new Float32Array(28);
  const zeroStats = new Uint32Array(8);
  let lastCullKey = '';

  function render(opts: MeshletRenderOptions, onStats?: (s: MeshletStats) => void) {
    if (!dispatchCull || !dispatchScan || !dispatchCompact || !drawGroup) return;
    const cullKey = `${opts.cullEye[0].toFixed(2)},${opts.cullEye[1].toFixed(2)},${opts.cullEye[2].toFixed(2)},${opts.cullVp[0].toFixed(3)},${opts.cullVp[8].toFixed(3)},${opts.projScale.toFixed(1)},${opts.errorThreshold.toFixed(2)},${opts.autoLod},${opts.fixedLod},${opts.frustumCull},${opts.backfaceCull},${meshletCount}`;
    const needCull = frameCounter === 0 || cullKey !== lastCullKey;
    if (needCull) {
      lastCullKey = cullKey;
      const planes = extractFrustumPlanes(opts.cullVp);
      for (let i = 0; i < 6; i++) {
        cullData[i * 4 + 0] = planes[i].nx;
        cullData[i * 4 + 1] = planes[i].ny;
        cullData[i * 4 + 2] = planes[i].nz;
        cullData[i * 4 + 3] = planes[i].d;
      }
      cullData[24] = opts.cullEye[0];
      cullData[25] = opts.cullEye[1];
      cullData[26] = opts.cullEye[2];
      cullData[27] = opts.projScale;
      cullData[28] = opts.errorThreshold;
      cullData[29] = opts.autoLod ? 1 : 0;
      cullData[30] = opts.fixedLod;
      cullData[31] = opts.frustumCull ? 1 : 0;
      cullData[32] = opts.backfaceCull ? 1 : 0;
      cullData[33] = meshletCount;
      gpu.device.queue.writeBuffer(cullUniform, 0, cullData);
      gpu.device.queue.writeBuffer(statsBuffer, 0, zeroStats);
    }

    drawData.set(opts.viewVp, 0);
    drawData[16] = opts.viewEye[0];
    drawData[17] = opts.viewEye[1];
    drawData[18] = opts.viewEye[2];
    drawData[19] = 1;
    drawData[20] = 0.58;
    drawData[21] = 0.72;
    drawData[22] = 0.42;
    drawData[23] = 0;
    drawData[24] = opts.viewMode;
    drawData[25] = opts.time;
    drawData[26] = opts.wireframe ? 1 : 0;
    drawData[27] = 0;
    gpu.device.queue.writeBuffer(drawUniform, 0, drawData);
    gpu.device.queue.writeBuffer(lineUniform, 0, new Float32Array(opts.viewVp));

    const encoder = gpu.device.createCommandEncoder();
    if (needCull) {
      const cpass = encoder.beginComputePass();
      dispatchCull(cpass);
      dispatchScan.dispatch(cpass);
      dispatchCompact(cpass);
      cpass.end();
    }

    const rpass = target.begin(encoder);
    rpass.setPipeline(bgPipeline);
    rpass.draw(3);

    rpass.setPipeline(linePipeline);
    rpass.setBindGroup(0, lineGroup);
    rpass.setVertexBuffer(0, gridBuffer);
    rpass.draw(gridVerts.length / 7);

    rpass.setPipeline(drawPipeline);
    rpass.setBindGroup(0, drawGroup);
    rpass.drawIndirect(indirectBuffer, 0);

    if (opts.showFrustum && opts.invCullVp) {
      updateFrustumLines(opts.invCullVp);
      rpass.setPipeline(linePipeline);
      rpass.setBindGroup(0, lineGroup);
      rpass.setVertexBuffer(0, frustumBuffer);
      rpass.draw(24);
    }
    rpass.end();

    const shouldRead = needCull && !reading && (frameCounter === 0 || frameCounter % 12 === 0);
    if (shouldRead) {
      encoder.copyBufferToBuffer(statsBuffer, 0, statsRead, 0, 32);
    }
    gpu.device.queue.submit([encoder.finish()]);
    frameCounter++;

    if (shouldRead) {
      reading = true;
      statsRead.mapAsync(GPUMapMode.READ).then(() => {
        if (disposed) return;
        const arr = new Uint32Array(statsRead.getMappedRange());
        lastStats = {
          visibleMeshlets: arr[0],
          lod0: arr[1],
          lod1: arr[2],
          lod2: arr[3],
          frustumCulled: arr[4],
          backfaceCulled: arr[5],
          visibleTriangles: arr[6],
        };
        statsRead.unmap();
        reading = false;
        onStats?.(lastStats);
      }).catch(() => {
        reading = false;
      });
    }
  }

  return {
    upload,
    render,
    get stats() { return lastStats; },
    dispose() {
      disposed = true;
      clearScene();
      target.dispose();
    },
  };
}

function buildGridLines(extent: number, step: number): Float32Array {
  const verts: number[] = [];
  const push = (x1: number, z1: number, x2: number, z2: number, major: boolean) => {
    const c = major ? 0.36 : 0.20;
    const a = major ? 0.42 : 0.22;
    verts.push(x1, -0.49, z1, c, c * 1.15, c * 1.45, a);
    verts.push(x2, -0.49, z2, c, c * 1.15, c * 1.45, a);
  };
  for (let i = -extent; i <= extent; i += step) {
    const major = i === 0 || i % 10 === 0;
    push(i, -extent, i, extent, major);
    push(-extent, i, extent, i, major);
  }
  return new Float32Array(verts);
}
