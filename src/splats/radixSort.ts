import type { ComputeContext, Dispatch } from '../gpu/device';
import { prefixSum } from '../gpu/prefixSum';

const BLOCK_SIZE = 256;
const RADIX = 16;

const countCode = `
struct SortConfig { count: u32, numBlocks: u32, shift: u32, _pad: u32 };
@group(0) @binding(0) var<uniform> cfg: SortConfig;
@group(0) @binding(1) var<storage, read> keysIn: array<u32>;
@group(0) @binding(2) var<storage, read_write> hist: array<u32>;
var<workgroup> localHist: array<atomic<u32>, 16>;

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) tid: u32) {
  if (tid < 16u) { atomicStore(&localHist[tid], 0u); }
  workgroupBarrier();
  let idx = wg.x * 256u + tid;
  if (idx < cfg.count) {
    let digit = (keysIn[idx] >> cfg.shift) & 15u;
    atomicAdd(&localHist[digit], 1u);
  }
  workgroupBarrier();
  if (tid < 16u) {
    hist[tid * cfg.numBlocks + wg.x] = atomicLoad(&localHist[tid]);
  }
}
`;

const scatterCode = `
struct SortConfig { count: u32, numBlocks: u32, shift: u32, _pad: u32 };
@group(0) @binding(0) var<uniform> cfg: SortConfig;
@group(0) @binding(1) var<storage, read> keysIn: array<u32>;
@group(0) @binding(2) var<storage, read> valsIn: array<u32>;
@group(0) @binding(3) var<storage, read> offsets: array<u32>;
@group(0) @binding(4) var<storage, read_write> keysOut: array<u32>;
@group(0) @binding(5) var<storage, read_write> valsOut: array<u32>;
var<workgroup> digits: array<u32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) tid: u32) {
  let idx = wg.x * 256u + tid;
  let valid = idx < cfg.count;
  var key = 0u;
  var val = 0u;
  var d = 16u;
  if (valid) {
    key = keysIn[idx];
    val = valsIn[idx];
    d = (key >> cfg.shift) & 15u;
  }
  digits[tid] = d;
  workgroupBarrier();
  if (!valid) { return; }
  var rank = 0u;
  for (var j = 0u; j < tid; j++) {
    rank += u32(digits[j] == d);
  }
  let dst = offsets[d * cfg.numBlocks + wg.x] + rank;
  keysOut[dst] = key;
  valsOut[dst] = val;
}
`;

/**
 * Stable 16-bit GPU radix sort (4 passes of 4-bit radix) backed by shared prefixSum.
 * Sorts (keys, values) ascending in-place into keysA / valsA with zero CPU round trips.
 */
export function createRadixSort16(
  gpu: ComputeContext,
  count: number,
  keysA: GPUBuffer,
  valsA: GPUBuffer,
) {
  const numBlocks = Math.ceil(count / BLOCK_SIZE);
  const keysB = gpu.buffer('radix keys ping', count * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const valsB = gpu.buffer('radix vals ping', count * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const hist = gpu.buffer('radix histogram', RADIX * numBlocks * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const scan = prefixSum(gpu, hist);

  const countKernel = gpu.kernel('radix · count', countCode);
  const scatterKernel = gpu.kernel('radix · scatter', scatterCode);

  const passes: Dispatch[] = [];
  for (let pass = 0; pass < 4; pass++) {
    const shift = pass * 4;
    const cfg = gpu.buffer(`radix cfg ${shift}`, 16, GPUBufferUsage.UNIFORM);
    gpu.device.queue.writeBuffer(cfg, 0, new Uint32Array([count, numBlocks, shift, 0]));
    const srcK = pass % 2 === 0 ? keysA : keysB;
    const srcV = pass % 2 === 0 ? valsA : valsB;
    const dstK = pass % 2 === 0 ? keysB : keysA;
    const dstV = pass % 2 === 0 ? valsB : valsA;
    passes.push(countKernel([cfg, srcK, hist], numBlocks));
    passes.push(scan.dispatch);
    passes.push(scatterKernel([cfg, srcK, srcV, scan.offsets, dstK, dstV], numBlocks));
  }

  return {
    dispatch(pass: GPUComputePassEncoder) {
      for (const step of passes) step(pass);
    },
  };
}
