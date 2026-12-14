import type { ComputeContext, Dispatch } from './device';

/** Exclusive u32 scan (Blelloch). The original values are retained for
 * consumers that need both offsets and counts. No atomics or CPU round trip. */
export function prefixSum(gpu: ComputeContext, counts: GPUBuffer) {
  const scan = gpu.kernel('scan · block totals', blockScan);
  const propagate = gpu.kernel('scan · offset blocks', addOffsets);
  const steps: Dispatch[] = [];
  function level(input: GPUBuffer): { offsets: GPUBuffer, total: GPUBuffer } {
    const blocks = Math.ceil(input.size / (256*4));
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
    const offsets = gpu.buffer('exclusive offsets',input.size,usage);
    const sums = gpu.buffer('block sums',blocks*4,usage);
    steps.push(scan([input,offsets,sums],blocks));
    if (blocks===1) return { offsets,total:sums };
    const parent = level(sums);
    steps.push(propagate([offsets,parent.offsets],blocks));
    return { offsets,total:parent.total };
  }
  const { offsets,total } = level(counts);
  return {
    offsets, total,
    dispatch(pass: GPUComputePassEncoder) {
      for (const run of steps) run(pass);
    },
  };
}

const blockScan = `
@group(0) @binding(0) var<storage,read> values: array<u32>;
@group(0) @binding(1) var<storage,read_write> offsets: array<u32>;
@group(0) @binding(2) var<storage,read_write> sums: array<u32>;
var<workgroup> tmp: array<u32,256>;

@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) block: vec3u, @builtin(local_invocation_index) i: u32) {
  let start = block.x * 256u;
  let n = arrayLength(&values);
  for (var j = i; j < 256u; j += 128u) {
    tmp[j] = 0u;
    if (start+j<n) { tmp[j] = values[start+j]; }
  }
  workgroupBarrier();
  for (var stride=1u; stride<256u; stride*=2u) {
    let r = (i+1u)*2u*stride-1u;
    if (r<256u) { tmp[r] += tmp[r-stride]; }
    workgroupBarrier();
  }
  if (i==0u) {
    sums[block.x] = tmp[255];
    tmp[255] = 0u;
  }
  workgroupBarrier();
  for (var stride=128u; stride>0u; stride/=2u) {
    let r = (i+1u)*2u*stride-1u;
    if (r<256u) {
      let before = tmp[r-stride];
      tmp[r-stride] = tmp[r];
      tmp[r] += before;
    }
    workgroupBarrier();
  }
  for (var j = i; j < 256u; j += 128u) {
    if (start+j<n) { offsets[start+j] = tmp[j]; }
  }
}
`;

const addOffsets = `
@group(0) @binding(0) var<storage,read_write> offsets: array<u32>;
@group(0) @binding(1) var<storage,read> base: array<u32>;
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x<arrayLength(&offsets)) { offsets[id.x] += base[id.x/256u]; }
}
`;
