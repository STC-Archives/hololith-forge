import * as THREE from 'three/webgpu';
import {
  Fn, cos, exp, float, instanceIndex, instancedArray, invocationLocalIndex, max, select,
  sin, smoothstep, storageTexture, uint, uniform, uvec2, vec2, vec3, vec4,
  workgroupArray, workgroupBarrier, workgroupId,
} from 'three/tsl';
import { LENGTHS, makeSpectrum, windVector, type SeaState } from './spectrum';

type Index = THREE.Node<'uint'>;
type Pair = THREE.Node<'vec4'>;
type Buffer = THREE.StorageBufferNode<'vec4'>;

// @types/three omits the typed element accessor of WorkgroupInfoNode.
function sharedPairs(size: number) {
  return workgroupArray('vec4', size) as unknown as { element(index: Index): Pair };
}

/**
 * Stockham autosort. One workgroup transforms two packed complex rows, with
 * all intermediate stages in workgroup memory. The transpose on store makes
 * the second pass identical and restores the original orientation.
 */
export function inverseRows(src: Buffer, dst: Buffer, size: number, rows: number) {
  const ping = sharedPairs(size), pong = sharedPairs(size);
  const half = size / 2;
  const pass = Fn(() => {
    const row = workgroupId.x;
    const lane = invocationLocalIndex;
    const base = row.mul(uint(size));
    const out = row.div(uint(size)).mul(uint(size * size)).add(row.mod(uint(size)));
    let read = ping, write = pong;
    for (let span = 1; span <= half; span *= 2) {
      const j = lane.mod(uint(span));
      const i = lane.mul(uint(2)).sub(j);
      const a = (span === 1 ? src.element(base.add(lane)) : read.element(lane)).toVar();
      const upper = lane.add(uint(half));
      const b = (span === 1 ? src.element(base.add(upper)) : read.element(upper)).toVar();
      const phase = j.toFloat().mul(Math.PI / span);
      const rotated = b.mul(cos(phase)).add(vec4(b.y.negate(), b.x, b.w.negate(), b.z).mul(sin(phase)));
      if (span === half) {
        dst.element(out.add(i.mul(uint(size)))).assign(a.add(rotated));
        dst.element(out.add(i.add(uint(span)).mul(uint(size)))).assign(a.sub(rotated));
      } else {
        write.element(i).assign(a.add(rotated));
        write.element(i.add(uint(span))).assign(a.sub(rotated));
        workgroupBarrier();
        [read, write] = [write, read];
      }
    }
  })().computeKernel([half]);
  // An explicit workgroup count avoids a divergent bounds check before barriers.
  pass.dispatchSize = [rows, 1, 1];
  return pass;
}

export function createGpuWaves(renderer: THREE.WebGPURenderer) {
  const size = 256;
  const area = size * size, count = area * LENGTHS.length;
  const spectrum = makeSpectrum(size);
  const modes = instancedArray(spectrum.modes, 'vec4').toReadOnly();
  const seeds = instancedArray(spectrum.seeds, 'vec4').toReadOnly();
  const field = instancedArray(count, 'vec4');
  const scratch = instancedArray(count, 'vec4');
  const history = instancedArray(count, 'float');
  const time = uniform(0), wind = uniform(new THREE.Vector2());
  const invSpeed4 = uniform(0), chop = uniform(1), decay = uniform(0);

  const evolve = Fn(() => {
    const m = modes.element(instanceIndex);
    const seed = seeds.element(instanceIndex);
    const alignment = m.xy.dot(wind);
    const amplitude = exp(m.w.mul(invSpeed4)).mul(alignment.abs());
    const forward = select(alignment.greaterThan(0), 1, 0.22);
    const backward = select(alignment.lessThan(0), 1, 0.22);
    const a = seed.xy.mul(forward);
    const b = seed.zw.mul(backward);
    const phase = m.z.mul(time);
    // h₀(k)e⁻ⁱʷᵗ + conj(h₀(-k))eⁱʷᵗ, Hermitian at every instant.
    const h = a.add(b).mul(cos(phase)).add(vec2(a.y.sub(b.y), b.x.sub(a.x)).mul(sin(phase))).mul(amplitude);
    // Pack two real-valued horizontal fields into the second complex IFFT.
    const horizontal = vec2(h.y.negate(), h.x).mul(m.x).sub(h.mul(m.y)).mul(chop);
    field.element(instanceIndex).assign(vec4(h, horizontal));
  })().compute(count);

  const displacement = new THREE.StorageArrayTexture(size, size, LENGTHS.length);
  const surface = new THREE.StorageArrayTexture(size, size, LENGTHS.length);
  for (const map of [displacement, surface]) {
    map.type = THREE.HalfFloatType;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.generateMipmaps = false;
  }
  surface.generateMipmaps = surface.mipmapsAutoUpdate = true;
  surface.minFilter = THREE.LinearMipmapLinearFilter;
  const resolve = Fn(() => {
    const i = instanceIndex;
    const layer = i.div(uint(area));
    const x = i.mod(uint(size)), y = i.div(uint(size)).mod(uint(size));
    const sample = (xx: Index, yy: Index) =>
      field.element(layer.mul(uint(area)).add(yy.mul(uint(size))).add(xx)).zxw;
    const next = (p: Index) => p.add(uint(1)).mod(uint(size));
    const prev = (p: Index) => p.add(uint(size - 1)).mod(uint(size));
    const length = select(layer.equal(uint(0)), float(LENGTHS[0]),
      select(layer.equal(uint(1)), float(LENGTHS[1]), float(LENGTHS[2])));
    const invStep = float(size / 2).div(length);
    const dx = sample(next(x), y).sub(sample(prev(x), y)).mul(invStep).add(vec3(1, 0, 0));
    const dz = sample(x, next(y)).sub(sample(x, prev(y))).mul(invStep).add(vec3(0, 0, 1));
    const n = dz.cross(dx);
    // n.y is the horizontal Jacobian. Keep dissipating whitecaps in the
    // material coordinates of the wave, even after the crest stops folding.
    const foam = max(history.element(i).mul(decay), smoothstep(0.26, 0.66, n.y).oneMinus()).toVar();
    history.element(i).assign(foam);
    storageTexture(displacement).depth(layer).store(uvec2(x, y), vec4(field.element(i).zxw, 0));
    storageTexture(surface).depth(layer).store(uvec2(x, y), vec4(n.xz.div(max(0.4, n.y)), n.y, foam));
  })().compute(count);

  const passes = [evolve, inverseRows(field, scratch, size, count / size),
    inverseRows(scratch, field, size, count / size), resolve];

  return {
    size, displacement, surface,
    update(seconds: number, persistence: number, state: SeaState) {
      const dir = windVector(state.direction);
      wind.value.set(dir.x, dir.z);
      time.value = seconds;
      invSpeed4.value = 1 / state.speed ** 4;
      chop.value = state.chop;
      decay.value = persistence;
      renderer.compute(passes);
    },
    dispose() {
      for (const resource of [...passes, modes, seeds, field, scratch, history, displacement, surface]) resource.dispose();
    },
  };
}
